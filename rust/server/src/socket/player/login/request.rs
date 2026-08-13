use crate::state::client_throttle_key;
use socketioxide::extract::SocketRef;
use tracing::warn;

/// Constant-shape error for all pre-dedup klassen failures (A7 oracle prevention).
const INVALID_CREDENTIALS: &str = "errors:game.invalidCredentials";
/// Distinct error after PIN proven — student already has an active session (A6).
const ALREADY_JOINED: &str = "errors:game.alreadyJoined";
/// Free-text join: another connected player already uses this display name.
const DUPLICATE_NAME: &str = "errors:game.duplicateName";

/// Best-effort client IP for rate limiting (A9). Derives peer IP from axum ConnectInfo.
/// SECURITY: Only trusts proxy headers (x-forwarded-for/x-real-ip) when the peer
/// is a trusted proxy (loopback or private IP range) — see
/// `crate::state::client_throttle_key` (shared with the HTTP login throttle,
/// issue #705/#706). Untrusted peers: falls back to peer IP directly.
pub(crate) fn client_ip_key(socket: &SocketRef, client_id: &str) -> String {
    let parts = socket.req_parts();

    // Check if we have a peer IP from axum ConnectInfo
    if let Some(addr) = parts
        .extensions
        .get::<axum::extract::ConnectInfo<std::net::SocketAddr>>()
    {
        let xff = parts
            .headers
            .get("x-forwarded-for")
            .and_then(|v| v.to_str().ok());
        let real_ip = parts.headers.get("x-real-ip").and_then(|v| v.to_str().ok());
        return client_throttle_key(addr.0.ip(), xff, real_ip);
    }

    // No peer addr available: fall back to durable client_id so throttle still binds something stable
    format!("cid:{}", client_id)
}

/// Pure klassen-login decision used by the handler and unit tests.
/// SECURITY: never takes/log raw PIN beyond comparison; callers must not trace student_id/PIN.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum KlassenLoginDecision {
    Allow { display_name: String },
    InvalidCredentials,
    AlreadyJoined,
}

/// Evaluate class-mode login against roster + pin + active set (no I/O).
/// `emoji_pin_joined` is the client array joined into the stored plaintext form.
/// `roster` is (student_id, display_name, stored_pin, student_active).
/// `active_student_ids` are student_ids of currently connected players.
pub(crate) fn decide_klassen_login(
    student_id: Option<i64>,
    emoji_pin_joined: Option<&str>,
    roster: &[(i64, String, String, bool)],
    active_student_ids: &[i64],
    throttle_blocked: bool,
) -> KlassenLoginDecision {
    if throttle_blocked {
        return KlassenLoginDecision::InvalidCredentials;
    }
    let Some(sid) = student_id else {
        return KlassenLoginDecision::InvalidCredentials;
    };
    let Some(pin) = emoji_pin_joined else {
        return KlassenLoginDecision::InvalidCredentials;
    };
    if pin.is_empty() {
        return KlassenLoginDecision::InvalidCredentials;
    }

    let member = roster.iter().find(|(id, _, _, _)| *id == sid);
    let Some((_, display_name, stored_pin, student_active)) = member else {
        // Non-rostered — same shape as wrong PIN (A7).
        return KlassenLoginDecision::InvalidCredentials;
    };
    if stored_pin != pin {
        return KlassenLoginDecision::InvalidCredentials;
    }
    // WP-F1: inactive student — same client error as wrong PIN (no info leak).
    // Audit trail only: server-side warn with student id.
    if !*student_active {
        warn!("login denied: check=student_inactive student={}", sid);
        return KlassenLoginDecision::InvalidCredentials;
    }
    // A6: post-PIN dedup — active session for this student.
    if active_student_ids.contains(&sid) {
        return KlassenLoginDecision::AlreadyJoined;
    }
    KlassenLoginDecision::Allow {
        display_name: display_name.clone(),
    }
}

/// Join four emoji symbols (client wire shape A2) into stored PIN form.
pub(crate) fn join_emoji_pin(symbols: &[String]) -> Option<String> {
    if symbols.len() != 4 {
        return None;
    }
    if symbols.iter().any(|s| s.is_empty()) {
        return None;
    }
    Some(symbols.join(""))
}

/// Free-text join: true if a connected player already uses `username`
/// (case-insensitive). Pure helper for the in-lock check + unit tests.
pub(crate) fn free_text_name_taken<'a, I>(connected_usernames: I, username: &str) -> bool
where
    I: IntoIterator<Item = &'a str>,
{
    connected_usernames
        .into_iter()
        .any(|n| n.to_lowercase() == username.to_lowercase())
}

/// Parse student_id stored on a player for klassen dedup (identifier_hash).
pub(crate) fn student_id_from_player(p: &razzoozle_protocol::player::Player) -> Option<i64> {
    p.identifier_hash
        .as_ref()
        .and_then(|s| s.parse::<i64>().ok())
}

/// #952 SelfAssign late-join gap: should this teamless login be auto-assigned
/// to the smallest team instead of joining without one?
///
/// `team_mode && team_assignment_auto` is the pre-existing Auto path
/// (unchanged). The gap this closes is `team_assignment: self` (the
/// default) — once an Experience team-mode game (PyramidClimb/FlowerBattle)
/// has left ShowRoom there is no team-picker UI left for the player to reach
/// (PlayerSelectTeam only renders pre-start), so a SelfAssign late joiner
/// would otherwise stay teamless for the rest of the game. That fallback
/// fires regardless of the `team_mode` toggle: both experience modes score
/// per-team in the engine, so a connected player without one breaks the
/// round either way. Pre-start SelfAssign joiners are unaffected — they can
/// still pick their own team in the lobby (or get swept up by the
/// `game_flow::mod::register_start_game` fill at start).
pub(crate) fn should_auto_assign_team(
    team_mode: bool,
    already_has_team: bool,
    team_assignment_auto: bool,
    is_experience_team_mode: bool,
    game_already_started: bool,
) -> bool {
    if already_has_team {
        return false;
    }
    (team_mode && team_assignment_auto) || (is_experience_team_mode && game_already_started)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn roster() -> Vec<(i64, String, String, bool)> {
        vec![
            (1, "Anna".into(), "🐱🐶🐭🐹".into(), true),
            (2, "Ben".into(), "🍕📚🎮🌸".into(), true),
            (3, "Clara".into(), "🍎🍌🍇🍊".into(), false), // inactive
        ]
    }

    #[test]
    fn klassen_login_rostered_correct_pin_success() {
        let d = decide_klassen_login(Some(1), Some("🐱🐶🐭🐹"), &roster(), &[], false);
        assert_eq!(
            d,
            KlassenLoginDecision::Allow {
                display_name: "Anna".into()
            }
        );
    }

    #[test]
    fn klassen_login_wrong_pin_invalid_credentials() {
        let d = decide_klassen_login(Some(1), Some("🍕📚🎮🌸"), &roster(), &[], false);
        assert_eq!(d, KlassenLoginDecision::InvalidCredentials);
    }

    #[test]
    fn klassen_login_inactive_student_invalid_credentials_no_oracle() {
        // Correct PIN but inactive → same shape as wrong PIN (WP-F1, no info leak).
        let d = decide_klassen_login(Some(3), Some("🍎🍌🍇🍊"), &roster(), &[], false);
        assert_eq!(d, KlassenLoginDecision::InvalidCredentials);
    }

    #[test]
    fn klassen_login_non_rostered_invalid_credentials_no_oracle() {
        // Unknown student_id → same shape as wrong PIN (A7).
        let d = decide_klassen_login(Some(99), Some("🐱🐶🐭🐹"), &roster(), &[], false);
        assert_eq!(d, KlassenLoginDecision::InvalidCredentials);

        // Missing student_id
        let d2 = decide_klassen_login(None, Some("🐱🐶🐭🐹"), &roster(), &[], false);
        assert_eq!(d2, KlassenLoginDecision::InvalidCredentials);
    }

    #[test]
    fn klassen_login_second_active_session_already_joined() {
        let d = decide_klassen_login(Some(1), Some("🐱🐶🐭🐹"), &roster(), &[1], false);
        assert_eq!(d, KlassenLoginDecision::AlreadyJoined);
    }

    #[test]
    fn klassen_login_throttle_lockout_invalid_credentials() {
        let d = decide_klassen_login(Some(1), Some("🐱🐶🐭🐹"), &roster(), &[], true);
        assert_eq!(d, KlassenLoginDecision::InvalidCredentials);
    }

    #[test]
    fn join_emoji_pin_requires_four_symbols() {
        assert!(join_emoji_pin(&["a".into(), "b".into(), "c".into(), "d".into()]).is_some());
        assert!(join_emoji_pin(&["a".into(), "b".into()]).is_none());
        assert!(join_emoji_pin(&["a".into(), "b".into(), "c".into(), "".into()]).is_none());
    }

    #[test]
    fn klassen_login_dedup_race_two_concurrent_calls() {
        // Simulate two concurrent login attempts for the same student.
        // First call: no active sessions → Allow
        let d1 = decide_klassen_login(
            Some(1),
            Some("🐱🐶🐭🐹"),
            &roster(),
            &[], // empty active_student_ids initially
            false,
        );
        assert_eq!(
            d1,
            KlassenLoginDecision::Allow {
                display_name: "Anna".into()
            }
        );

        // Second call: student 1 is now active → AlreadyJoined
        let d2 = decide_klassen_login(
            Some(1),
            Some("🐱🐶🐭🐹"),
            &roster(),
            &[1], // student 1 added to active
            false,
        );
        assert_eq!(d2, KlassenLoginDecision::AlreadyJoined);
    }

    #[test]
    fn klassen_login_per_student_throttle_behavior() {
        // This test verifies that the per-student rate limiter is properly called.
        // In production, the handler calls check_student_pin_rate() with key `klassen:{game_id}:{student_id}`.
        // The rate limiter itself is tested in rate_limit.rs tests.
        // Here we just verify decide_klassen_login accepts the throttle flag.

        // Throttle not blocked → credentials checked normally
        let d1 = decide_klassen_login(
            Some(1),
            Some("🐱🐶🐭🐹"),
            &roster(),
            &[],
            false, // throttle_blocked = false
        );
        assert_eq!(
            d1,
            KlassenLoginDecision::Allow {
                display_name: "Anna".into()
            }
        );

        // Throttle blocked → credentials rejected regardless
        let d2 = decide_klassen_login(
            Some(1),
            Some("🐱🐶🐭🐹"),
            &roster(),
            &[],
            true, // throttle_blocked = true
        );
        assert_eq!(d2, KlassenLoginDecision::InvalidCredentials);
    }

    #[test]
    fn test_free_text_duplicate_name_rejected() {
        // Two players, same name (different cases) → second rejected.
        assert!(free_text_name_taken(["Alice"], "alice"));
        assert!(free_text_name_taken(["alice"], "ALICE"));
        assert!(free_text_name_taken(["Alice", "Bob"], "ALICE"));

        // Unicode case-insensitivity (German umlauts): "München" vs "münchen"
        assert!(free_text_name_taken(["München"], "münchen"));
        assert!(free_text_name_taken(["münchen"], "MÜNCHEN"));
        assert!(free_text_name_taken(["Äpfel"], "äpfel"));

        // Different names → ok.
        assert!(!free_text_name_taken(["Alice"], "Bob"));
        assert!(!free_text_name_taken(["Alice", "Bob"], "Carol"));

        // Empty room / only disconnected names not passed in → ok.
        assert!(!free_text_name_taken([], "Alice"));
    }

    // ── should_auto_assign_team (#952 SelfAssign late-join gap) ─────────────

    #[test]
    fn auto_assign_team_off_when_already_has_team() {
        // Rejoin/reconnect guard: never re-assign an already-teamed player,
        // even inside the Experience-started fallback window.
        assert!(!should_auto_assign_team(true, true, true, true, true));
    }

    #[test]
    fn auto_assign_team_classic_auto_path_requires_team_mode_on() {
        // Pre-existing #952 Auto path for Classic games: unchanged — still
        // gated on team_mode, works in ShowRoom and mid-game alike.
        assert!(should_auto_assign_team(true, false, true, false, false));
        assert!(should_auto_assign_team(true, false, true, false, true));
        // team_mode off → Auto is moot for Classic (nothing to auto-join).
        assert!(!should_auto_assign_team(false, false, true, false, true));
    }

    #[test]
    fn auto_assign_team_classic_selfassign_never_falls_back() {
        // Classic team_mode (non-Experience) is unaffected by this WP — the
        // existing SelfAssign contract for Classic games is unchanged,
        // regardless of phase.
        assert!(!should_auto_assign_team(true, false, false, false, false));
        assert!(!should_auto_assign_team(true, false, false, false, true));
    }

    #[test]
    fn auto_assign_team_experience_selfassign_lobby_join_stays_teamless() {
        // SelfAssign + still in ShowRoom: player can reach the picker — no
        // fallback needed yet, they choose their own team (or get swept up
        // by the start-time fill in game_flow::mod).
        assert!(!should_auto_assign_team(true, false, false, true, false));
    }

    #[test]
    fn auto_assign_team_experience_selfassign_late_join_falls_back_to_smallest() {
        // The gap this WP closes: SelfAssign + Experience team mode + game
        // already started (no picker reachable) → auto-assign instead of
        // leaving the late joiner teamless.
        assert!(should_auto_assign_team(true, false, false, true, true));
    }

    #[test]
    fn auto_assign_team_experience_late_join_fallback_ignores_team_mode_toggle() {
        // PyramidClimb/FlowerBattle score per-team in the engine regardless
        // of the `team_mode` toggle (the start gate soft-warns on
        // team_mode=false for these modes too) — the fallback must fire even
        // when team_mode is off.
        assert!(should_auto_assign_team(false, false, false, true, true));
    }
}
