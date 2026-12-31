//! DeepSea lifecycle tick (WP #897) — early-finish check for failed games.
//!
//! # Hook contract (mode-agnostic name, deepSea-specific body)
//!
//! Experience early-finish hooks share [`razzoozle_engine::state::ModeOutcome`]:
//! - **#884 Pyramid** / **#892 DeepSea** / **#933 FlowerBattle** all plug the same post-reveal site.
//! - This module is the DeepSea implementation of that contract.
#![allow(clippy::all)]

use crate::socket::manager::game_flow::deep_sea_display::connected_player_statuses;
use crate::state::{Game, GameRegistry};
use razzoozle_engine::state::ModeOutcome;
use razzoozle_protocol::constants;
use razzoozle_protocol::game::ExperienceMode;
use socketioxide::SocketIo;
use std::sync::{Arc, Mutex};
use tokio::sync::RwLock;
use tracing::info;

use super::{finish_with, registered_game};

/// Owner-decision 2026-08-13: disable DeepSea GameFailed trigger.
/// Codepath remains for future re-enable. When false, game continues despite low performance.
const DEEP_SEA_GAME_FAILED_ENABLED: bool = false;

/// Check if DeepSea game should end with failure.
///
/// Stateless: derives outcome from current game state only.
/// MVP Trigger: if average player score < leader_score * 0.1 (90% gap), game failed.
/// Owner-tuning of this threshold is pending.
pub fn check_deep_sea_outcome(game: &Game) -> ModeOutcome {
    let standings = game.engine.sorted_leaderboard();
    if standings.is_empty() {
        return ModeOutcome::Ongoing;
    }

    let leader_points = standings.first().map(|p| p.points).unwrap_or(0);

    // MVP Trigger (Owner-tuning pending): if average team score < leader * 0.1 (90% gap)
    let avg_points: i32 = standings.iter().map(|p| p.points).sum::<i32>() / standings.len() as i32;
    if leader_points > 0 && avg_points < (leader_points / 10) {
        return ModeOutcome::Completed {
            winner_team_ids: vec![],
        }; // Empty winners = failure
    }

    ModeOutcome::Ongoing
}

/// After reveal: bring every phone HUD level with the beamer, then check if the
/// game should end early (GameFailed). Runs once per resolution; the later repeat
/// of the display resolution is for Pyramid wagers and items only.
///
/// Returns `true` if the game finished early (caller must `return` from loop).
pub async fn after_reveal_tick(
    io: &SocketIo,
    game_ref: &Arc<Mutex<Game>>,
    game_id: &str,
    registry: Option<&RwLock<GameRegistry>>,
) -> bool {
    let outcome = {
        let _active = if let Some(registry) = registry {
            let Some(active) = registered_game(registry, game_ref, game_id).await else {
                return false;
            };
            Some(active)
        } else {
            None
        };
        let game = game_ref.lock().unwrap();
        if game.selected_modes.experience_mode != Some(ExperienceMode::DeepSeaEscape) {
            return false;
        }
        emit_deep_sea_player_statuses(io, game_id, &game);
        check_deep_sea_outcome(&game)
    };

    // Gate on DEEP_SEA_GAME_FAILED_ENABLED: if disabled, skip GameFailed path
    if DEEP_SEA_GAME_FAILED_ENABLED {
        match outcome {
            ModeOutcome::Completed { .. } => {
                // GameFailed: save, then emit experience phase + results
                finish_with(io, game_ref, game_id, registry, true, || {
                    emit_deep_sea_game_failed(io, game_id);
                })
                .await;
                info!("DeepSea GameFailed: gameId={}", game_id);
                true
            }
            ModeOutcome::Ongoing => false,
        }
    } else {
        false
    }
}

/// Push `player:deepSeaStatus` to every connected player's own socket.
/// No-op outside DeepSeaEscape. Players never get the display's
/// `game:experience`, so this is what keeps their HUD level with the beamer.
/// Callers hold the Game guard (pattern: `emit_pyramid_player_statuses`).
fn emit_deep_sea_player_statuses(io: &SocketIo, game_id: &str, game: &Game) {
    for (player, status) in connected_player_statuses(game_id, game) {
        if let Some(socket) = player.id.parse().ok().and_then(|sid| io.get_socket(sid)) {
            socket
                .emit(constants::player::DEEP_SEA_STATUS, &status)
                .ok();
        }
    }
}

/// Emit DeepSea GameFailed experience transition to all players.
fn emit_deep_sea_game_failed(io: &SocketIo, game_id: &str) {
    let payload = serde_json::json!({
        "gameId": game_id,
        "phase": "game_failed",
        "mode": "deepSeaEscape",
    });

    io.to(game_id.to_string())
        .emit("game:experience", &payload)
        .ok();
}

#[cfg(test)]
mod tests {
    use super::*;
    use razzoozle_protocol::quizz::Quizz;

    fn deep_sea_game() -> Game {
        let mut game = Game::new(
            "deep-sea-1".into(),
            "ABCD".into(),
            "manager".into(),
            "quiz".into(),
            Quizz {
                subject: "DeepSeaEscape".into(),
                questions: vec![],
                archived: None,
                theme_id: None,
                cover: None,
            },
        );
        game.selected_modes.experience_mode = Some(ExperienceMode::DeepSeaEscape);
        game
    }

    #[test]
    fn test_check_deep_sea_outcome_empty_leaderboard() {
        let game = deep_sea_game();
        let outcome = check_deep_sea_outcome(&game);
        // Empty standings = no failure, continue game
        assert!(matches!(outcome, ModeOutcome::Ongoing));
    }

    #[test]
    fn test_check_deep_sea_outcome_with_zero_leader() {
        let game = deep_sea_game();
        let outcome = check_deep_sea_outcome(&game);
        // No players means no leader, continue game
        assert!(matches!(outcome, ModeOutcome::Ongoing));
    }

    #[test]
    fn test_game_failed_disabled_by_default() {
        // Verify Owner-decision 2026-08-13: GameFailed trigger disabled
        // When false, after_reveal_tick skips the GameFailed match entirely
        assert!(
            !DEEP_SEA_GAME_FAILED_ENABLED,
            "DEEP_SEA_GAME_FAILED_ENABLED must remain false per Owner decision 2026-08-13"
        );
    }

    #[tokio::test]
    async fn failed_deep_sea_result_survives_a_restart_before_broadcast() {
        use crate::state::snapshot::{game_from_snapshot, game_to_snapshot};

        let (_layer, io) = SocketIo::new_layer();
        io.ns("/", |_socket: socketioxide::extract::SocketRef| {});
        let mut game = deep_sea_game();
        game.deep_sea_failed = true;
        game.engine.phase = razzoozle_engine::state::GamePhase::Finished;
        let snapshot = game_to_snapshot(&game);
        let restored = Arc::new(Mutex::new(game_from_snapshot(&snapshot).unwrap()));
        super::super::finish_and_broadcast(&io, &restored, &game.game_id, None).await;

        let restored = restored.lock().unwrap();
        let result = restored.final_results_projection.as_ref().unwrap();
        assert!(matches!(result.winner_team_ids.as_deref(), Some([])));
    }
}
