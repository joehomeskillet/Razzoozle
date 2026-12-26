use std::collections::HashMap;
use std::net::IpAddr;
use std::sync::Mutex;

use super::{
    get_now_ms, ASSIGNMENT_MISS_RATE_MAX_PER_CLIENT, AUTH_RATE_MAX_PER_CLIENT,
    GAME_CREATE_RATE_MAX_PER_USER, GAME_CREATE_RATE_WINDOW_MS, KLASSEN_PIN_RATE_MAX,
    KLASSEN_PIN_RATE_WINDOW_MS, PIN_CHECK_RATE_MAX_PER_CLIENT, PIN_RATE_MAX_KEYS,
    PIN_RATE_MAX_PER_CLIENT, PIN_RATE_WINDOW_MS, SOLO_RATE_MAX_PER_CLIENT, SOLO_RATE_WINDOW_MS,
    SUBMISSION_GLOBAL_MAX, SUBMISSION_GLOBAL_WINDOW_MS, SUBMISSION_RATE_MAX_PER_CLIENT,
    SUBMISSION_RATE_WINDOW_MS,
};

#[derive(Debug, Clone)]
pub struct RateState {
    pub count: i32,
    pub window_start_ms: u64,
}

impl RateState {
    pub fn new() -> Self {
        Self {
            count: 0,
            window_start_ms: get_now_ms(),
        }
    }

    /// Reset the window if it has expired
    pub fn maybe_reset(&mut self, now_ms: u64) {
        if now_ms.saturating_sub(self.window_start_ms) > SOLO_RATE_WINDOW_MS {
            self.count = 0;
            self.window_start_ms = now_ms;
        }
    }
}

/// Reclaims expired entries and then the oldest non-blocked entries. Reserving
/// up to a tenth of capacity avoids scanning again for each new key.
fn make_room(map: &mut HashMap<String, RateState>, now: u64, blocked_at: i32) -> bool {
    if map.len() < PIN_RATE_MAX_KEYS {
        return true;
    }
    map.retain(|_, state| now.saturating_sub(state.window_start_ms) <= PIN_RATE_WINDOW_MS);
    let mut excess = map
        .len()
        .saturating_sub(PIN_RATE_MAX_KEYS - PIN_RATE_MAX_KEYS / 10);
    if excess == 0 {
        return true;
    }
    let mut starts: Vec<u64> = map
        .values()
        .filter(|state| state.count < blocked_at)
        .map(|state| state.window_start_ms)
        .collect();
    excess = excess.min(starts.len());
    if excess == 0 {
        return map.len() < PIN_RATE_MAX_KEYS;
    }
    let cutoff = *starts.select_nth_unstable(excess - 1).1;
    map.retain(|_, state| {
        let evict = excess > 0 && state.count < blocked_at && state.window_start_ms <= cutoff;
        excess -= usize::from(evict);
        !evict
    });
    true
}

/// Rate limiter for solo API, auth attempts, and public question submissions
/// per-IP (or per-client-ID for socket handlers)
pub struct RateLimiter {
    solo_by_key: Mutex<HashMap<String, RateState>>,
    assignment_miss_by_key: Mutex<HashMap<String, RateState>>,
    auth_by_key: Mutex<HashMap<String, RateState>>,
    submission_by_key: Mutex<HashMap<String, RateState>>,
    submission_global: Mutex<RateState>,
    pin_by_key: Mutex<HashMap<String, RateState>>,
    pin_check_by_client: Mutex<HashMap<String, RateState>>,
    /// A9: per-(game, client_ip) 5 fails / 5 min for klassen live-join.
    klassen_pin_by_key: Mutex<HashMap<String, RateState>>,
    /// A9: per-(game, student_id) 5 fails / 5 min for klassen live-join (per-student throttle).
    student_pin_by_key: Mutex<HashMap<String, RateState>>,
    game_create_by_key: Mutex<HashMap<String, RateState>>,
}

impl RateLimiter {
    pub fn new() -> Self {
        Self {
            solo_by_key: Mutex::new(HashMap::new()),
            assignment_miss_by_key: Mutex::new(HashMap::new()),
            auth_by_key: Mutex::new(HashMap::new()),
            submission_by_key: Mutex::new(HashMap::new()),
            submission_global: Mutex::new(RateState::new()),
            pin_by_key: Mutex::new(HashMap::new()),
            pin_check_by_client: Mutex::new(HashMap::new()),
            klassen_pin_by_key: Mutex::new(HashMap::new()),
            student_pin_by_key: Mutex::new(HashMap::new()),
            game_create_by_key: Mutex::new(HashMap::new()),
        }
    }

    /// Check if a solo call is allowed for the given key (IP address or client ID).
    /// Returns true if allowed, false if rate-limited.
    pub fn check_solo_rate(&self, key: &str) -> bool {
        let now = get_now_ms();
        if let Ok(mut map) = self.solo_by_key.lock() {
            let entry = map.entry(key.to_string()).or_insert_with(RateState::new);
            entry.maybe_reset(now);

            let is_limited = entry.count >= SOLO_RATE_MAX_PER_CLIENT;
            if !is_limited {
                entry.count += 1;
            }

            // Evict stale keys to prevent unbounded growth
            if map.len() > 10000 {
                let now = get_now_ms();
                map.retain(|_, state| {
                    now.saturating_sub(state.window_start_ms) <= SOLO_RATE_WINDOW_MS
                });
            }

            !is_limited
        } else {
            true // lock failed, allow in fail-open mode
        }
    }

    /// Charge one unknown assignment ID, returning the remaining wait in milliseconds if limited.
    pub fn check_assignment_miss(&self, key: &str) -> Result<(), u64> {
        let Ok(mut map) = self.assignment_miss_by_key.lock() else {
            return Err(SOLO_RATE_WINDOW_MS);
        };
        let now = get_now_ms();
        if !map.contains_key(key) && !make_room(&mut map, now, ASSIGNMENT_MISS_RATE_MAX_PER_CLIENT)
        {
            return Err(SOLO_RATE_WINDOW_MS);
        }
        let entry = map.entry(key.to_string()).or_insert_with(RateState::new);
        entry.maybe_reset(now);
        if entry.count >= ASSIGNMENT_MISS_RATE_MAX_PER_CLIENT {
            return Err(
                SOLO_RATE_WINDOW_MS.saturating_sub(now.saturating_sub(entry.window_start_ms))
            );
        }
        entry.count += 1;
        Ok(())
    }

    // ── Login throttle (per-client, issue #705/#706) ──────────────────────────
    // Node's submissionRateLimit.ts keeps isAuthThrottled() (pure read) and
    // recordAuthFailure() (increments ONLY on an actual failed compare) as two
    // separate primitives, so a throttled window rejects even a would-be-correct
    // password without ever counting that rejection as a new failure. The two
    // methods below restore that split. Unlike an earlier version of this
    // limiter, the key is caller-supplied (client IP, or X-Forwarded-For/
    // X-Real-IP behind a *trusted* proxy — see `client_throttle_key` below)
    // instead of a hardcoded "global" bucket: a single hardcoded key let one
    // attacker's failed attempts throttle every other client (DoS).

    /// Peek whether the given client's auth-failure window has already crossed
    /// the throttle threshold, WITHOUT recording a new failure. Mirrors Node's
    /// isAuthThrottled().
    pub fn is_auth_throttled_per_client(&self, key: &str) -> bool {
        let now = get_now_ms();
        if let Ok(map) = self.auth_by_key.lock() {
            if let Some(entry) = map.get(key) {
                return now.saturating_sub(entry.window_start_ms) <= SOLO_RATE_WINDOW_MS
                    && entry.count >= AUTH_RATE_MAX_PER_CLIENT;
            }
        }
        false
    }

    /// Record a failed login attempt for the given client key WITHOUT checking
    /// throttle. Mirrors Node's recordAuthFailure() — call ONLY after an actual
    /// failed password compare, never on success.
    pub fn record_auth_failure_per_client(&self, key: &str) {
        let now = get_now_ms();
        if let Ok(mut map) = self.auth_by_key.lock() {
            let entry = map.entry(key.to_string()).or_insert_with(RateState::new);
            entry.maybe_reset(now);
            entry.count += 1;

            // Evict stale keys to prevent unbounded growth
            if map.len() > 10000 {
                let now = get_now_ms();
                map.retain(|_, state| {
                    now.saturating_sub(state.window_start_ms) <= SOLO_RATE_WINDOW_MS
                });
            }
        }
    }

    /// Check if a submission is allowed for the given client (per-client throttle).
    /// The key is "client:<durable client ID>" or "ip:<address>", never the bare ID.
    /// Returns true if allowed, false if rate-limited.
    /// Mirrors Node's checkRateLimit(): MAX_COUNT=3 per WINDOW_MS=60s per durable client.
    pub fn check_submission_rate(&self, key: &str) -> bool {
        let now = get_now_ms();
        if let Ok(mut map) = self.submission_by_key.lock() {
            // The caller chooses the socket key, so the table needs a hard bound.
            if !map.contains_key(key)
                && !make_room(&mut map, now, SUBMISSION_RATE_MAX_PER_CLIENT)
            {
                return false;
            }
            let entry = map.entry(key.to_string()).or_insert_with(RateState::new);

            // Reset if window expired
            if now.saturating_sub(entry.window_start_ms) > SUBMISSION_RATE_WINDOW_MS {
                entry.count = 0;
                entry.window_start_ms = now;
            }

            let is_limited = entry.count >= SUBMISSION_RATE_MAX_PER_CLIENT;
            if !is_limited {
                entry.count += 1;
            }

            !is_limited
        } else {
            true // lock failed, allow in fail-open mode
        }
    }

    /// Check if a submission is allowed against the global server-wide ceiling.
    /// Returns true if allowed, false if rate-limited.
    /// Mirrors Node's checkGlobalSubmissionRate(): MAX_COUNT=60 per GLOBAL_WINDOW_MS=60s.
    pub fn check_global_submission_rate(&self) -> bool {
        let now = get_now_ms();
        if let Ok(mut global) = self.submission_global.lock() {
            if now.saturating_sub(global.window_start_ms) > SUBMISSION_GLOBAL_WINDOW_MS {
                global.window_start_ms = now;
                global.count = 1;
                return true;
            }

            if global.count >= SUBMISSION_GLOBAL_MAX {
                return false;
            }

            global.count += 1;
            true
        } else {
            true // lock failed, allow in fail-open mode
        }
    }

    /// The one budget of the public question form, over the socket and over REST.
    /// The client comes first: its refused requests must not use up the ceiling
    /// that all clients share.
    pub fn check_public_submission_rate(&self, key: &str) -> bool {
        self.check_submission_rate(key) && self.check_global_submission_rate()
    }

    /// Check if another PIN check is allowed for the given client, whatever its result.
    /// Returns true if allowed, false if rate-limited.
    pub fn check_pin_client_rate(&self, key: &str) -> bool {
        let now = get_now_ms();
        if let Ok(mut map) = self.pin_check_by_client.lock() {
            if !map.contains_key(key) && !make_room(&mut map, now, PIN_CHECK_RATE_MAX_PER_CLIENT) {
                return false;
            }
            let entry = map.entry(key.to_string()).or_insert_with(RateState::new);
            if now.saturating_sub(entry.window_start_ms) > PIN_RATE_WINDOW_MS {
                entry.count = 0;
                entry.window_start_ms = now;
            }

            let is_limited = entry.count >= PIN_CHECK_RATE_MAX_PER_CLIENT;
            if !is_limited {
                entry.count += 1;
            }
            !is_limited
        } else {
            true // lock failed, allow in fail-open mode
        }
    }

    /// Check a caller-provided assignment/student, class game/client, or display source key.
    /// Only failures are stored and counted. The fourth failure within 60 seconds
    /// trips the limit. New keys are denied if the table is full and no entry can be evicted.
    pub fn check_pin_rate(&self, key: &str, failed: bool) -> bool {
        let now = get_now_ms();
        if let Ok(mut map) = self.pin_by_key.lock() {
            let entry = map.get(key);
            if !failed {
                if let Some(entry) = entry {
                    return now.saturating_sub(entry.window_start_ms) > PIN_RATE_WINDOW_MS
                        || entry.count <= PIN_RATE_MAX_PER_CLIENT;
                }
                return map.len() < PIN_RATE_MAX_KEYS
                    || map.values().any(|entry| {
                        now.saturating_sub(entry.window_start_ms) > PIN_RATE_WINDOW_MS
                            || entry.count <= PIN_RATE_MAX_PER_CLIENT
                    });
            }
            if entry.is_none() && !make_room(&mut map, now, PIN_RATE_MAX_PER_CLIENT + 1) {
                return false;
            }
            let entry = map.entry(key.to_string()).or_insert_with(RateState::new);

            // Reset if window expired
            if now.saturating_sub(entry.window_start_ms) > PIN_RATE_WINDOW_MS {
                entry.count = 0;
                entry.window_start_ms = now;
            }

            entry.count += 1;
            entry.count <= PIN_RATE_MAX_PER_CLIENT
        } else {
            true // lock failed, allow in fail-open mode
        }
    }

    /// A9 dual throttle (game-scoped): 5 failed PIN attempts / 5 min per (game, client_ip).
    /// Same semantics as `check_pin_rate`: increments only when `failed=true`.
    /// Returns false if rate-limited, true if allowed.
    pub fn check_klassen_pin_rate(&self, key: &str, failed: bool) -> bool {
        let now = get_now_ms();
        if let Ok(mut map) = self.klassen_pin_by_key.lock() {
            let entry = map.entry(key.to_string()).or_insert_with(RateState::new);

            if now.saturating_sub(entry.window_start_ms) > KLASSEN_PIN_RATE_WINDOW_MS {
                entry.count = 0;
                entry.window_start_ms = now;
            }

            if failed {
                entry.count += 1;
            }

            // A9: 5 fails/5min → blocked (count >= max after the 5th fail).
            let is_limited = entry.count >= KLASSEN_PIN_RATE_MAX;

            if map.len() > 10000 {
                let now = get_now_ms();
                map.retain(|_, state| {
                    now.saturating_sub(state.window_start_ms) <= KLASSEN_PIN_RATE_WINDOW_MS
                });
            }

            !is_limited
        } else {
            true
        }
    }

    /// A9 per-student throttle: 5 failed PIN attempts / 5 min per (game, student_id).
    /// Same semantics as `check_klassen_pin_rate`: increments only when `failed=true`.
    /// Returns false if rate-limited, true if allowed.
    /// Key format from caller: `klassen:{game_id}:{student_id}`.
    pub fn check_student_pin_rate(&self, key: &str, failed: bool) -> bool {
        let now = get_now_ms();
        if let Ok(mut map) = self.student_pin_by_key.lock() {
            let entry = map.entry(key.to_string()).or_insert_with(RateState::new);

            if now.saturating_sub(entry.window_start_ms) > KLASSEN_PIN_RATE_WINDOW_MS {
                entry.count = 0;
                entry.window_start_ms = now;
            }

            if failed {
                entry.count += 1;
            }

            // A9: 5 fails/5min → blocked (count >= max after the 5th fail).
            let is_limited = entry.count >= KLASSEN_PIN_RATE_MAX;

            if map.len() > 10000 {
                let now = get_now_ms();
                map.retain(|_, state| {
                    now.saturating_sub(state.window_start_ms) <= KLASSEN_PIN_RATE_WINDOW_MS
                });
            }

            !is_limited
        } else {
            true
        }
    }

    /// SEC-03: Check if a game-create is allowed for the given user.
    /// Returns the wait in milliseconds if rate-limited (60 per hour per user).
    /// Note: window reset is inlined (not via maybe_reset) to use the 1-hour window.
    pub fn check_game_create_rate(&self, key: &str) -> Result<(), u64> {
        let now = get_now_ms();
        if let Ok(mut map) = self.game_create_by_key.lock() {
            let entry = map.entry(key.to_string()).or_insert_with(RateState::new);

            // Reset if window expired (1 hour)
            if now.saturating_sub(entry.window_start_ms) > GAME_CREATE_RATE_WINDOW_MS {
                entry.count = 0;
                entry.window_start_ms = now;
            }

            if entry.count >= GAME_CREATE_RATE_MAX_PER_USER {
                let elapsed = now.saturating_sub(entry.window_start_ms);
                return Err(GAME_CREATE_RATE_WINDOW_MS.saturating_sub(elapsed));
            }
            entry.count += 1;

            // Evict stale keys to prevent unbounded growth
            if map.len() > 10000 {
                let now = get_now_ms();
                map.retain(|_, state| {
                    now.saturating_sub(state.window_start_ms) <= GAME_CREATE_RATE_WINDOW_MS
                });
            }
        }
        Ok(()) // also when the lock failed: fail-open mode
    }
}

// ── Trusted-proxy client-key derivation (issue #705/#706) ────────────────────
//
// The server sits behind Caddy (reverse-proxying 127.0.0.1 -> the container),
// so every request's *direct* peer address is the proxy, not the real client.
// Caddy is configured to forward the real client IP via X-Real-IP (and adds
// X-Forwarded-For itself); trusting those headers unconditionally would let
// any attacker set them to a fresh value on every request, making a per-client
// throttle worthless. These headers are therefore only consulted when the
// direct peer is itself trustworthy (loopback or private-range) — i.e. when
// the request plausibly came through the proxy rather than straight from the
// internet. Reused by both the HTTP login handler and the klassen socket-join
// PIN throttle (which had already solved this independently for its own key).

/// Check if an IP address is a trusted proxy (loopback or private range).
pub fn is_trusted_proxy(ip: IpAddr) -> bool {
    if ip.is_loopback() {
        return true;
    }
    match ip {
        IpAddr::V4(ipv4) => ipv4.is_private(),
        IpAddr::V6(_ipv6) => false,
    }
}

/// Derive a per-client throttle key from the connection's direct peer IP and
/// (already-extracted) proxy header values.
///
/// SECURITY: `x_forwarded_for`/`x_real_ip` are only trusted when `peer_ip` is
/// itself a trusted proxy; an untrusted peer's headers are attacker-controlled
/// and must never be allowed to pick the throttle key.
pub fn client_throttle_key(
    peer_ip: IpAddr,
    x_forwarded_for: Option<&str>,
    x_real_ip: Option<&str>,
) -> String {
    if is_trusted_proxy(peer_ip) {
        // X-Forwarded-For can carry a chain of IPs; the first is the original client.
        if let Some(xff) = x_forwarded_for {
            if let Some(first) = xff.split(',').next() {
                let ip = first.trim();
                if !ip.is_empty() {
                    return ip.to_string();
                }
            }
        }
        if let Some(real) = x_real_ip {
            let ip = real.trim();
            if !ip.is_empty() {
                return ip.to_string();
            }
        }
    }
    // Untrusted peer, or trusted peer without a usable header: bind to the peer IP.
    peer_ip.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_game_create_rate_limit_denies_the_create_after_the_maximum() {
        let limiter = RateLimiter::new();
        let key = "test_user:create_max_allowed";

        for i in 0..GAME_CREATE_RATE_MAX_PER_USER {
            assert_eq!(
                limiter.check_game_create_rate(key),
                Ok(()),
                "Create {} should be allowed",
                i + 1
            );
        }

        // 50 minutes later the same window still blocks for the last 10.
        limiter
            .game_create_by_key
            .lock()
            .unwrap()
            .get_mut(key)
            .unwrap()
            .window_start_ms -= 50 * 60_000;
        let wait_ms = limiter.check_game_create_rate(key).unwrap_err();
        assert!((590_000..=600_000).contains(&wait_ms), "wait: {wait_ms} ms");
    }

    #[test]
    fn a_flood_of_fresh_keys_neither_grows_the_pin_table_nor_lifts_a_block() {
        let limiter = RateLimiter::new();
        let stored = || limiter.pin_by_key.lock().unwrap().len();

        assert!(limiter.check_pin_rate("only-asked", false));
        assert_eq!(stored(), 0, "asking must not store a key");

        for i in 0..PIN_RATE_MAX_KEYS {
            limiter.check_pin_rate(&format!("old-{i}"), true);
        }
        assert_eq!(stored(), PIN_RATE_MAX_KEYS);
        // Older than what follows, but still inside the window.
        for state in limiter.pin_by_key.lock().unwrap().values_mut() {
            state.window_start_ms -= PIN_RATE_WINDOW_MS / 2;
        }

        // A full table still counts the failures of a new key.
        for _ in 0..=PIN_RATE_MAX_PER_CLIENT {
            assert!(limiter.check_pin_rate("student", false));
            limiter.check_pin_rate("student", true);
        }
        for i in 0..PIN_RATE_MAX_KEYS / 2 {
            limiter.check_pin_rate(&format!("new-{i}"), true);
            assert!(stored() <= PIN_RATE_MAX_KEYS);
        }
        assert!(!limiter.check_pin_rate("student", false));
    }

    #[test]
    fn a_full_pin_table_preserves_its_oldest_active_block() {
        let limiter = RateLimiter::new();
        for _ in 0..=PIN_RATE_MAX_PER_CLIENT {
            limiter.check_pin_rate("blocked", true);
        }
        limiter
            .pin_by_key
            .lock()
            .unwrap()
            .get_mut("blocked")
            .unwrap()
            .window_start_ms -= PIN_RATE_WINDOW_MS / 2;
        for i in 1..PIN_RATE_MAX_KEYS {
            assert!(limiter.check_pin_rate(&format!("pin-{i}"), true));
        }

        assert!(limiter.check_pin_rate("new", true));
        assert!(!limiter.check_pin_rate("blocked", false));
    }

    #[test]
    fn pin_tables_refuse_new_keys_when_every_entry_is_actively_blocked() {
        let limiter = RateLimiter::new();
        for (table, blocked_count) in [
            (&limiter.pin_by_key, PIN_RATE_MAX_PER_CLIENT + 1),
            (&limiter.pin_check_by_client, PIN_CHECK_RATE_MAX_PER_CLIENT),
        ] {
            let now = get_now_ms();
            table.lock().unwrap().extend((0..PIN_RATE_MAX_KEYS).map(|i| {
                (
                    i.to_string(),
                    RateState { count: blocked_count, window_start_ms: now },
                )
            }));
        }

        assert!(!limiter.check_pin_rate("new", false));
        assert!(!limiter.check_pin_rate("new", true));
        assert!(!limiter.check_pin_client_rate("new"));
        for table in [&limiter.pin_by_key, &limiter.pin_check_by_client] {
            let mut entries = table.lock().unwrap();
            assert_eq!(entries.len(), PIN_RATE_MAX_KEYS);
            entries.get_mut("0").unwrap().window_start_ms -= PIN_RATE_WINDOW_MS + 1;
        }
        assert!(limiter.check_pin_rate("new", false));
        assert!(limiter.check_pin_rate("new", true));
        assert!(limiter.check_pin_client_rate("new"));
    }

    #[test]
    fn the_pin_client_table_is_bounded() {
        let limiter = RateLimiter::new();
        for i in 0..=PIN_RATE_MAX_KEYS {
            assert!(limiter.check_pin_client_rate(&format!("client-{i}")));
        }
        assert!(limiter.pin_check_by_client.lock().unwrap().len() <= PIN_RATE_MAX_KEYS);
    }

    #[test]
    fn test_klassen_pin_rate_5_fails_then_blocked() {
        let limiter = RateLimiter::new();
        let key = "game-abc:10.0.0.1";

        // Peek allowed while under threshold
        assert!(limiter.check_klassen_pin_rate(key, false));

        // Record 4 fails — still under lockout (peek still allowed)
        for i in 0..4 {
            let _ = limiter.check_klassen_pin_rate(key, true);
            assert!(
                limiter.check_klassen_pin_rate(key, false),
                "after {} fails, peek should still be allowed",
                i + 1
            );
        }
        // 5th fail reaches the cap
        let _ = limiter.check_klassen_pin_rate(key, true);
        assert!(
            !limiter.check_klassen_pin_rate(key, false),
            "after 5 fails, further attempts must be blocked"
        );
    }

    #[test]
    fn test_student_pin_rate_5_fails_then_blocked() {
        let limiter = RateLimiter::new();
        let key = "klassen:game-abc:99";

        // Peek allowed while under threshold
        assert!(limiter.check_student_pin_rate(key, false));

        // Record 4 fails — still under lockout (peek still allowed)
        for i in 0..4 {
            let _ = limiter.check_student_pin_rate(key, true);
            assert!(
                limiter.check_student_pin_rate(key, false),
                "after {} fails, peek should still be allowed",
                i + 1
            );
        }
        // 5th fail reaches the cap
        let _ = limiter.check_student_pin_rate(key, true);
        assert!(
            !limiter.check_student_pin_rate(key, false),
            "after 5 fails, further attempts must be blocked"
        );
    }

    #[test]
    fn test_game_create_rate_independent_keys() {
        let limiter = RateLimiter::new();

        // Different keys should be independent
        for _ in 0..GAME_CREATE_RATE_MAX_PER_USER {
            assert!(limiter.check_game_create_rate("user:alice").is_ok());
        }
        assert!(limiter.check_game_create_rate("user:alice").is_err());

        // Bob should still have full quota
        for _ in 0..GAME_CREATE_RATE_MAX_PER_USER {
            assert!(
                limiter.check_game_create_rate("user:bob").is_ok(),
                "Bob's quota should be independent from Alice"
            );
        }
        assert!(limiter.check_game_create_rate("user:bob").is_err());
    }

    #[test]
    fn assignment_miss_budget_is_per_client_and_separate_from_solo() {
        let limiter = RateLimiter::new();
        for _ in 0..ASSIGNMENT_MISS_RATE_MAX_PER_CLIENT {
            assert!(limiter.check_assignment_miss("school").is_ok());
        }
        let wait = limiter.check_assignment_miss("school").unwrap_err();
        assert!((1..=SOLO_RATE_WINDOW_MS).contains(&wait));
        assert!(limiter.check_assignment_miss("other").is_ok());
        assert!(limiter.check_solo_rate("school"));
    }

    #[test]
    fn test_game_create_rate_window_reset() {
        let limiter = RateLimiter::new();
        let key = "test_user:window_reset";

        // Fill the window
        for _ in 0..GAME_CREATE_RATE_MAX_PER_USER {
            assert!(limiter.check_game_create_rate(key).is_ok());
        }
        assert!(limiter.check_game_create_rate(key).is_err()); // Rate limited

        // Manually advance time by more than 1 hour by manipulating the state directly
        // (This test verifies the window reset logic works correctly)
        if let Ok(mut map) = limiter.game_create_by_key.lock() {
            if let Some(entry) = map.get_mut(key) {
                // Simulate time passage: set window_start_ms to >1hr ago
                entry.window_start_ms = entry
                    .window_start_ms
                    .saturating_sub(GAME_CREATE_RATE_WINDOW_MS + 1000);
            }
        }

        // After window reset, should be allowed again
        assert!(
            limiter.check_game_create_rate(key).is_ok(),
            "Should allow after window expires"
        );
    }

    #[test]
    fn refused_submissions_of_one_client_leave_the_shared_ceiling_to_others() {
        let limiter = RateLimiter::new();
        let allowed = (0..SUBMISSION_GLOBAL_MAX * 2)
            .filter(|_| limiter.check_public_submission_rate("flood"))
            .count();
        assert_eq!(allowed, SUBMISSION_RATE_MAX_PER_CLIENT as usize);
        assert!(limiter.check_public_submission_rate("someone-else"));

        let total = (0..SUBMISSION_GLOBAL_MAX * 2)
            .filter(|n| limiter.check_public_submission_rate(&format!("client-{n}")))
            .count();
        assert_eq!(total as i32 + allowed as i32 + 1, SUBMISSION_GLOBAL_MAX);
    }

    #[test]
    fn changing_client_ids_cannot_grow_the_submission_table_without_bound() {
        let limiter = RateLimiter::new();
        for n in 0..PIN_RATE_MAX_KEYS + 50 {
            limiter.check_submission_rate(&format!("client:{n}"));
        }
        assert!(limiter.submission_by_key.lock().unwrap().len() <= PIN_RATE_MAX_KEYS);
    }

    // ── Trusted-proxy client-key derivation (issue #705/#706) ────────────────

    #[test]
    fn test_is_trusted_proxy_loopback_and_private() {
        assert!(is_trusted_proxy("127.0.0.1".parse().unwrap()));
        assert!(is_trusted_proxy("::1".parse().unwrap()));
        assert!(is_trusted_proxy("10.0.0.5".parse().unwrap()));
        assert!(is_trusted_proxy("172.23.0.1".parse().unwrap())); // docker bridge range
        assert!(is_trusted_proxy("192.168.1.1".parse().unwrap()));

        assert!(!is_trusted_proxy("203.0.113.5".parse().unwrap())); // public IPv4
        assert!(!is_trusted_proxy("2001:db8::1".parse().unwrap())); // public IPv6
    }

    #[test]
    fn test_client_throttle_key_trusts_headers_only_from_trusted_peer() {
        let trusted_peer: IpAddr = "127.0.0.1".parse().unwrap();
        let untrusted_peer: IpAddr = "203.0.113.5".parse().unwrap();

        // Trusted peer (e.g. Caddy on loopback): X-Forwarded-For wins.
        assert_eq!(
            client_throttle_key(trusted_peer, Some("198.51.100.9, 10.0.0.1"), None),
            "198.51.100.9"
        );
        // Trusted peer, no XFF: falls back to X-Real-IP.
        assert_eq!(
            client_throttle_key(trusted_peer, None, Some("198.51.100.9")),
            "198.51.100.9"
        );
        // Trusted peer, no headers at all: falls back to the peer IP itself.
        assert_eq!(client_throttle_key(trusted_peer, None, None), "127.0.0.1");

        // SECURITY: an untrusted (public) peer's headers are attacker-controlled
        // and must be ignored — always key on the real peer IP.
        assert_eq!(
            client_throttle_key(untrusted_peer, Some("1.2.3.4"), Some("5.6.7.8")),
            "203.0.113.5"
        );
    }

    #[test]
    fn test_auth_throttle_keyed_per_client_not_global() {
        // Regression guard for issue #705/#706: attacker traffic on one key
        // must never affect the throttle state of a different key.
        let limiter = RateLimiter::new();
        let attacker_key = client_throttle_key("198.51.100.9".parse().unwrap(), None, None);
        let victim_key = client_throttle_key("203.0.113.42".parse().unwrap(), None, None);

        for _ in 0..(AUTH_RATE_MAX_PER_CLIENT + 1) {
            limiter.record_auth_failure_per_client(&attacker_key);
        }
        assert!(
            limiter.is_auth_throttled_per_client(&attacker_key),
            "attacker should be throttled after exceeding the cap"
        );
        assert!(
            !limiter.is_auth_throttled_per_client(&victim_key),
            "victim's key must be unaffected by the attacker's failures"
        );
    }
}
