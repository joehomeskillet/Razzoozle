//! Class-mode (klassen) login validation and decision handling.

use super::request::{client_ip_key, decide_klassen_login, join_emoji_pin, KlassenLoginDecision};
use crate::state::Game;
use razzoozle_engine::state::GamePhase;
use razzoozle_protocol::player::Player;
use socketioxide::extract::SocketRef;
use sqlx::PgPool;
use tracing::warn;

/// Klassen login validation result.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum KlassenValidationResult {
    /// Success: player allowed with given display_name and optional student_id.
    Allow {
        display_name: String,
        student_id: Option<i64>,
    },
    /// Invalid credentials (wrong PIN, non-rostered, already joined, etc).
    InvalidCredentials,
    /// Player already joined from this student_id.
    AlreadyJoined,
    /// Game configuration error (no class_id/owner_id).
    MissingClassConfig,
    /// The roster could not be read. Says nothing about the PIN, so no attempt counts.
    Unavailable,
}

pub(super) fn resume_class_slot(
    game: &mut Game,
    student_id: Option<i64>,
    client_id: &str,
    socket_id: &str,
    join_open: bool,
    old_socket_ids: &mut Vec<String>,
) -> Option<(Player, String)> {
    let student_id = student_id?;
    if let Some(resumed) = game.resume_student_slot(student_id, client_id, socket_id) {
        return Some(resumed);
    }
    if game.engine.phase != GamePhase::ShowRoom {
        return None;
    }
    // A ghost for another student on this browser can block the transfer.
    if join_open {
        old_socket_ids.push(game.take_over_ghost_slot(client_id)?);
    } else {
        // The other student could not join again, so their slot has to survive.
        let identifier = student_id.to_string();
        let has_own_slot = game.players.iter().any(|player| {
            !player.connected && player.identifier_hash.as_deref() == Some(identifier.as_str())
        });
        if !has_own_slot || !game.park_ghost_slot(client_id) {
            return None;
        }
    }
    game.resume_student_slot(student_id, client_id, socket_id)
}

/// Perform klassen login validation and decision against roster.
///
/// This function:
/// 1. Performs rate-limit checks (game, PIN, per-student)
/// 2. Joins emoji PIN symbols and validates format
/// 3. Queries students_with_pins from the database
/// 4. Calls decide_klassen_login to evaluate credentials
/// 5. Returns allow/deny/error decision
///
/// SECURITY: Rate limiting is consulted but NOT consumed here; the caller must
/// call the rate limiter again with the result to actually record the attempt.
pub(super) async fn validate_klassen_login(
    socket: &SocketRef,
    client_id: &str,
    game_id: &str,
    db_pool: &Option<PgPool>,
    class_id: Option<i64>,
    owner_id: Option<i64>,
    student_id: Option<i64>,
    emoji_pin_symbols: Option<Vec<String>>,
    active_student_ids: &[i64],
) -> KlassenValidationResult {
    // Rate limit check: game + client IP
    let client_ip = client_ip_key(socket, client_id);
    let game_rate_key = format!("{}:{}", game_id, client_ip);
    let pin_rate_key = format!("klassen:{}:{}", game_id, client_ip);

    let throttled = !crate::http::RATE_LIMITER.check_klassen_pin_rate(&game_rate_key, false)
        || !crate::http::RATE_LIMITER.check_pin_rate(&pin_rate_key, false);

    if throttled {
        return KlassenValidationResult::InvalidCredentials;
    }

    // Join emoji PIN from client symbols
    let joined_pin = emoji_pin_symbols
        .as_ref()
        .and_then(|syms| join_emoji_pin(syms));

    // Validate class_id and owner_id are present
    let (cid, oid) = match (class_id, owner_id) {
        (Some(c), Some(o)) => (c, o),
        _ => {
            // Record failed attempt
            crate::http::RATE_LIMITER.check_klassen_pin_rate(&game_rate_key, true);
            crate::http::RATE_LIMITER.check_pin_rate(&pin_rate_key, true);
            return KlassenValidationResult::MissingClassConfig;
        }
    };

    // Query students with PINs from database
    let students_with_pins = match crate::db::pins::students_with_pins(db_pool, cid, oid).await {
        Ok(students) => students,
        Err(error) => {
            warn!("klassen login unavailable: roster read failed: {}", error);
            return KlassenValidationResult::Unavailable;
        }
    };

    // Per-student rate limiting
    let student_rate_key = if let Some(sid) = student_id {
        format!("klassen:{}:{}", game_id, sid)
    } else {
        format!("klassen:{}:none", game_id)
    };

    let student_throttled =
        !crate::http::RATE_LIMITER.check_student_pin_rate(&student_rate_key, false);

    if student_throttled {
        return KlassenValidationResult::InvalidCredentials;
    }

    // Evaluate credentials against roster
    let credentials_decision = decide_klassen_login(
        student_id,
        joined_pin.as_deref(),
        &students_with_pins,
        active_student_ids,
        false,
    );

    match credentials_decision {
        KlassenLoginDecision::Allow { display_name } => KlassenValidationResult::Allow {
            display_name,
            student_id,
        },
        KlassenLoginDecision::InvalidCredentials => {
            // Record failed attempt
            crate::http::RATE_LIMITER.check_klassen_pin_rate(&game_rate_key, true);
            crate::http::RATE_LIMITER.check_pin_rate(&pin_rate_key, true);
            crate::http::RATE_LIMITER.check_student_pin_rate(&student_rate_key, true);
            KlassenValidationResult::InvalidCredentials
        }
        KlassenLoginDecision::AlreadyJoined => KlassenValidationResult::AlreadyJoined,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::state::QuizFixture;

    #[test]
    fn same_browser_student_keeps_lobby_slot_and_team() {
        let mut game = Game::new(
            "game".into(),
            "123456".into(),
            "manager".into(),
            "quiz".into(),
            QuizFixture::load().unwrap(),
        );
        game.add_player("old-socket".into(), "tablet".into(), "Alice".into(), None)
            .unwrap();
        let old_token = game.players[0].player_token.clone();
        for player in game.players.iter_mut().chain(&mut game.engine.players) {
            player.connected = false;
            player.identifier_hash = Some("7".into());
            player.team_id = Some("red".into());
        }

        let mut removed = Vec::new();
        let (player, old_socket) = resume_class_slot(
            &mut game,
            Some(7),
            "tablet",
            "new-socket",
            true,
            &mut removed,
        )
        .expect("validated student should resume the existing lobby slot");

        assert!(removed.is_empty());
        assert_eq!(old_socket, "old-socket");
        assert_eq!(game.players.len(), 1);
        assert_eq!(player.id, "new-socket");
        assert_eq!(player.team_id.as_deref(), Some("red"));
        assert_ne!(player.player_token, old_token);
    }

    #[test]
    fn locked_lobby_resumes_own_slot_when_tablet_holds_another_students_ghost() {
        let mut game = Game::new(
            "game".into(),
            "123456".into(),
            "manager".into(),
            "quiz".into(),
            QuizFixture::load().unwrap(),
        );
        for (socket, client, name, student) in [
            ("alice-old", "alice-phone", "Alice", "7"),
            ("bob-old", "tablet", "Bob", "8"),
        ] {
            game.add_player(socket.into(), client.into(), name.into(), None)
                .unwrap();
            for player in game.players.iter_mut().chain(&mut game.engine.players) {
                if player.id == socket {
                    player.identifier_hash = Some(student.into());
                    player.team_id = Some("red".into());
                    player.points = 300;
                    player.connected = false;
                }
            }
        }

        let mut removed = Vec::new();
        assert!(
            resume_class_slot(&mut game, Some(9), "tablet", "new", false, &mut removed).is_none()
        );
        assert!(removed.is_empty());
        let (player, old_socket) =
            resume_class_slot(&mut game, Some(7), "tablet", "new", false, &mut removed)
                .expect("the returning student has their own slot");
        assert_eq!(old_socket, "alice-old");
        assert_eq!(player.username, "Alice");
        assert_eq!(player.client_id, "tablet");
        assert!(removed.is_empty(), "Bob stays on the roster: {removed:?}");
        assert_eq!(game.players.len(), 2);

        // Nobody else may add a player now, so Bob needs the slot he had.
        let (bob, old_socket) = resume_class_slot(
            &mut game,
            Some(8),
            "bob-phone",
            "bob-new",
            false,
            &mut removed,
        )
        .expect("Bob returns on another device");
        assert_eq!(old_socket, "bob-old");
        assert_eq!(
            (bob.username.as_str(), bob.points, bob.team_id.as_deref()),
            ("Bob", 300, Some("red"))
        );
        assert!(game.player_item_inventories.contains_key("bob-phone"));
        for players in [&game.players, &game.engine.players] {
            let slots: Vec<_> = players
                .iter()
                .map(|p| (p.username.as_str(), p.client_id.as_str(), p.connected))
                .collect();
            assert_eq!(
                slots,
                [("Alice", "tablet", true), ("Bob", "bob-phone", true)]
            );
        }
    }

    #[test]
    fn klassen_validation_result_variants() {
        let allow_result = KlassenValidationResult::Allow {
            display_name: "Alice".into(),
            student_id: Some(1),
        };
        assert_eq!(allow_result, allow_result.clone());

        let invalid = KlassenValidationResult::InvalidCredentials;
        assert_eq!(invalid, invalid.clone());

        let already_joined = KlassenValidationResult::AlreadyJoined;
        assert_eq!(already_joined, already_joined.clone());

        let missing_config = KlassenValidationResult::MissingClassConfig;
        assert_eq!(missing_config, missing_config.clone());
    }
}
