//! Rate limits for text generation per client and global provider tests per account.

use std::collections::BTreeMap;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use razzoozle_protocol::constants::AI;

const TEXT_GEN_GC_MS: u64 = 3_600_000; // 1 hour

#[derive(Clone)]
struct TextGenState {
    last: u64,  // last call timestamp (ms)
    total: u64, // cumulative call count
}

#[derive(PartialEq, Eq, PartialOrd, Ord)]
enum TextGenKey {
    Client(String),
    ProviderTestAccount(i64),
}

/// Get the current time in milliseconds since Unix epoch.
fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

/// Check if text generation is allowed for this client. Updates and returns true if allowed.
/// Returns false if rate-limited (cooldown or lifetime exhausted).
pub fn allow_text_gen(client_id: &str, cooldown_ms: u64, max_per_socket: u64) -> bool {
    allow(
        TextGenKey::Client(client_id.to_string()),
        cooldown_ms,
        max_per_socket,
    )
}

pub fn allow_provider_test(account_id: i64) -> bool {
    allow(
        TextGenKey::ProviderTestAccount(account_id),
        AI::TEXT_GEN_COOLDOWN_MS,
        AI::TEXT_GEN_MAX_PER_SOCKET,
    )
}

fn allow(key: TextGenKey, cooldown_ms: u64, max_requests: u64) -> bool {
    static STORE: Mutex<BTreeMap<TextGenKey, TextGenState>> = Mutex::new(BTreeMap::new());
    let mut store = STORE.lock().unwrap();
    let now = now_ms();
    // Sweep and remove old entries (lazy GC). Entries older than TEXT_GEN_GC_MS are deleted.
    store.retain(|_, state| now.saturating_sub(state.last) <= TEXT_GEN_GC_MS);

    if let Some(state) = store.get_mut(&key) {
        if now.saturating_sub(state.last) < cooldown_ms {
            return false; // Cooldown not elapsed
        }

        if state.total >= max_requests {
            return false; // Lifetime cap exhausted
        }

        state.last = now;
        state.total += 1;
        true
    } else {
        store.insert(
            key,
            TextGenState {
                last: now,
                total: 1,
            },
        );
        true
    }
}
