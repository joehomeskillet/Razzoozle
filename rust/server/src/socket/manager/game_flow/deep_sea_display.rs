//! DeepSea fish-race display projection (design: tiefsee-fischrennen-design.md §2).
//!
//! Stateless: every emit derives the full race state from the authoritative
//! quiz state — no persisted DeepSea state exists (phase-0 audit §1).
//! Content-free: no question/answer/solution data.

use std::collections::{HashMap, HashSet};

use crate::socket::status_emit::display_player_id;
use crate::state::Game;
use razzoozle_engine::scoring::is_final_stretch;
use razzoozle_engine::state::GamePhase;
use razzoozle_protocol::experience::{
    DeepSeaBackground, DeepSeaPayload, DeepSeaPlayerState, DeepSeaPlayerStatus, ExperiencePayload,
    DEEP_SEA_RECIPE_VERSION,
};
use razzoozle_protocol::game::ExperienceMode;
use razzoozle_protocol::player::Player;

use super::projection::in_post_reveal_window;

/// Pure projection core — unit-testable without a `Game`.
/// `standings` must already be in canonical order (`sorted_leaderboard()`).
/// `last_correct` must be EMPTY outside the post-reveal window — the caller
/// owns reveal discipline, this function just maps.
fn project_players(
    scope: &str,
    standings: &[Player],
    answered: &HashSet<String>,
    last_correct: &HashMap<String, bool>,
) -> Vec<DeepSeaPlayerState> {
    let leader_points = standings.first().map(|p| p.points).unwrap_or(0);
    let ranks = razzoozle_engine::scoring::competition_ranks(standings.iter().map(|p| p.points));
    standings
        .iter()
        .zip(ranks)
        .map(|(p, rank)| DeepSeaPlayerState {
            player_id: display_player_id(scope, &p.client_id),
            name: p.username.clone(),
            // The trench never draws this field. Omitting it keeps uploaded
            // photos off the beamer, live and on reconnect.
            avatar: None,
            team_id: p.team_id.clone(),
            rank,
            score: p.points,
            streak: p.streak,
            answered: answered.contains(&p.client_id),
            last_correct: last_correct.get(&p.client_id).copied(),
            progress: if leader_points > 0 {
                (f64::from(p.points) / f64::from(leader_points)).clamp(0.0, 1.0)
            } else {
                0.0
            },
        })
        .collect()
}

/// Per-player race rows for the current live state — the shared core behind
/// both the room broadcast (`build_deep_sea_payload_from_game`) and the
/// personalized reconnect status (`player_status_for_reconnect`). One
/// projection, so both callers can never disagree (pattern:
/// `pyramid_display::build_team_steps`).
fn build_player_states(game: &Game) -> Vec<DeepSeaPlayerState> {
    let mut standings = game.engine.sorted_leaderboard();
    if game.engine.phase == GamePhase::Finished {
        standings.retain(|player| player.is_bot != Some(true));
    }
    let answered: HashSet<String> = game.engine.current_answers.keys().cloned().collect();
    let last_correct: HashMap<String, bool> = if in_post_reveal_window(&game.engine.phase) {
        standings
            .iter()
            .filter_map(|p| {
                game.engine
                    .result_for(&p.client_id)
                    .map(|r| (p.client_id.clone(), r.correct))
            })
            .collect()
    } else {
        HashMap::new()
    };
    project_players(&game.host_token, &standings, &answered, &last_correct)
}

/// Build the race payload from live game state (pattern: flower_battle_display).
pub fn build_deep_sea_payload_from_game(game: &Game) -> ExperiencePayload {
    let total_questions = game.engine.quiz.questions.len() as u32;
    let is_final = is_final_stretch(game.engine.current_question_index as u32, total_questions);
    ExperiencePayload::DeepSea(DeepSeaPayload {
        players: build_player_states(game),
        background: DeepSeaBackground {
            // WP #939A precedent: the persisted per-session CSPRNG seed —
            // stable across reconnect + snapshot restore, NOT game_id.
            seed: game.flower_battle_seed.to_string(),
            recipe_version: DEEP_SEA_RECIPE_VERSION,
        },
        is_final_stretch: is_final,
    })
}

/// True when this game is DeepSeaEscape experience mode.
#[inline]
fn is_deep_sea_escape(game: &Game) -> bool {
    game.selected_modes.experience_mode == Some(ExperienceMode::DeepSeaEscape)
}

/// Optional DeepSeaEscape status for `player:successReconnect` (WP-1307/dsws-1).
///
/// - Non-DeepSeaEscape experience modes → `None` (field omitted on the wire).
/// - DeepSeaEscape → `Some`, built from the SAME stateless race projection
///   the room broadcast uses, keyed by the reconnecting player's own
///   game-scoped display ID — never the first standings row (pattern:
///   `pyramid_display::player_status_for_reconnect`). If
///   no matching standings row exists yet, `rank`/`score`/`streak`/`progress`
///   zero out — never a guess.
pub fn player_status_for_reconnect(
    game_id: &str,
    game: &Game,
    player: &Player,
) -> Option<DeepSeaPlayerStatus> {
    if !is_deep_sea_escape(game) {
        return None;
    }

    Some(own_status(
        game_id,
        game,
        player,
        &build_player_states(game),
    ))
}

/// The same status for every connected player, live after each resolution.
/// Empty outside DeepSeaEscape. The standings are sorted once for all of them.
pub fn connected_player_statuses<'a>(
    game_id: &str,
    game: &'a Game,
) -> Vec<(&'a Player, DeepSeaPlayerStatus)> {
    if !is_deep_sea_escape(game) {
        return Vec::new();
    }

    let player_states = build_player_states(game);
    game.players
        .iter()
        .filter(|player| player.connected)
        .map(|player| (player, own_status(game_id, game, player, &player_states)))
        .collect()
}

fn own_status(
    game_id: &str,
    game: &Game,
    player: &Player,
    player_states: &[DeepSeaPlayerState],
) -> DeepSeaPlayerStatus {
    let player_id = display_player_id(&game.host_token, &player.client_id);
    let own = player_states.iter().find(|p| p.player_id == player_id);

    DeepSeaPlayerStatus {
        game_id: game_id.to_string(),
        player_id,
        rank: own.map_or(0, |p| p.rank),
        score: own.map_or(0, |p| p.score),
        streak: own.map_or(0, |p| p.streak),
        progress: own.map_or(0.0, |p| p.progress),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn player(client_id: &str, username: &str, points: i32, streak: i32) -> Player {
        Player {
            id: format!("sock-{client_id}"),
            client_id: client_id.into(),
            connected: true,
            username: username.into(),
            points,
            streak,
            player_token: None,
            is_bot: None,
            avatar: None,
            achievements: None,
            team_id: None,
            identifier_hash: None,
        }
    }

    #[test]
    fn ranks_follow_input_order_and_progress_normalizes_to_leader() {
        let standings = vec![
            player("c1", "ada", 300, 3),
            player("c2", "zoe", 150, 0),
            player("c3", "mid", 0, 0),
        ];
        let out = project_players("scope", &standings, &HashSet::new(), &HashMap::new());
        assert_eq!(out[0].rank, 1);
        assert_eq!(out[0].progress, 1.0);
        assert_eq!(out[1].rank, 2);
        assert!((out[1].progress - 0.5).abs() < 1e-9);
        assert_eq!(out[2].progress, 0.0);
        assert_ne!(out[0].player_id, "c1");
        assert_ne!(out[0].player_id, out[1].player_id);
    }

    #[test]
    fn all_zero_scores_mean_zero_progress_everywhere() {
        let standings = vec![player("c1", "ada", 0, 0), player("c2", "zoe", 0, 0)];
        let out = project_players("scope", &standings, &HashSet::new(), &HashMap::new());
        assert!(out.iter().all(|p| p.progress == 0.0));
    }

    #[test]
    fn negative_scores_clamp_to_zero_progress() {
        let standings = vec![player("c1", "ada", 100, 0), player("c2", "zoe", -50, 0)];
        let out = project_players("scope", &standings, &HashSet::new(), &HashMap::new());
        assert_eq!(out[1].progress, 0.0);
    }

    #[test]
    fn answered_and_last_correct_map_by_client_id() {
        let standings = vec![player("c1", "ada", 10, 1), player("c2", "zoe", 5, 0)];
        let answered: HashSet<String> = ["c1".to_string()].into_iter().collect();
        let last_correct: HashMap<String, bool> = [("c1".to_string(), true)].into_iter().collect();
        let out = project_players("scope", &standings, &answered, &last_correct);
        assert!(out[0].answered);
        assert_eq!(out[0].last_correct, Some(true));
        assert!(!out[1].answered);
        assert_eq!(out[1].last_correct, None);
    }

    #[test]
    fn post_reveal_window_matches_design() {
        assert!(!in_post_reveal_window(&GamePhase::ShowQuestion));
        assert!(!in_post_reveal_window(&GamePhase::SelectAnswer));
        assert!(in_post_reveal_window(&GamePhase::ShowResult));
        assert!(in_post_reveal_window(&GamePhase::ShowRoundRecap));
        assert!(in_post_reveal_window(&GamePhase::ShowLeaderboard));
        assert!(in_post_reveal_window(&GamePhase::Finished));
    }

    // ------------------------------------------------------------------
    // player_status_for_reconnect (WP-1307/dsws-1)
    // ------------------------------------------------------------------

    fn game_with_players() -> Game {
        use razzoozle_protocol::quizz::Quizz;

        // Empty questions (pattern: pyramid_display.rs's `game_with_teams`
        // fixture) — DeepSea's rank/progress formula only needs points, not
        // question counts, so this doesn't affect what's under test.
        let mut game = Game::new(
            "game-1".into(),
            "ABCD".into(),
            "manager".into(),
            "quiz".into(),
            Quizz {
                subject: "DeepSea".into(),
                questions: vec![],
                archived: None,
                theme_id: None,
                cover: None,
            },
        );
        game.selected_modes.experience_mode = Some(ExperienceMode::DeepSeaEscape);
        game.engine.players = vec![
            player("c-leader", "zoe", 300, 0),
            player("c-second", "ada", 100, 0),
        ];
        game
    }

    #[test]
    fn r93z_final_race_ranks_only_human_players() {
        let mut game = game_with_players();
        let mut bot = player("c-bot", "Bot", 900, 0);
        bot.is_bot = Some(true);
        game.engine.players.push(bot);
        let ExperiencePayload::DeepSea(live) = build_deep_sea_payload_from_game(&game) else {
            panic!("DeepSea payload");
        };
        assert_eq!(live.players[0].name, "Bot");

        game.engine.phase = GamePhase::Finished;
        let ExperiencePayload::DeepSea(finale) = build_deep_sea_payload_from_game(&game) else {
            panic!("DeepSea payload");
        };
        assert_eq!(finale.players.len(), 2);
        assert_eq!(finale.players[0].name, "zoe");
        assert_eq!(finale.players[0].rank, 1);
        assert_eq!(finale.players[0].progress, 1.0);
    }

    #[test]
    fn display_projection_omits_player_avatars() {
        let mut game = game_with_players();
        game.engine.players[0].avatar = Some("data:image/png;base64,AAAA".into());
        game.engine.players[1].avatar = Some("dicebear:people:ada-seed".into());

        let ExperiencePayload::DeepSea(payload) = build_deep_sea_payload_from_game(&game) else {
            panic!("DeepSea payload");
        };
        assert!(payload.players.iter().all(|player| player.avatar.is_none()));
        let wire = serde_json::to_string(&payload).expect("payload serializes");
        assert!(!wire.contains("data:image"), "{wire}");
        assert!(!wire.contains("dicebear:"), "{wire}");
        assert!(wire.contains("zoe"));
        assert!(wire.contains("ada"));
    }

    #[test]
    fn reconnect_resolves_own_row_not_first_standings() {
        let game = game_with_players();
        // "zoe" leads (300 > 100), so a naive "first row" read would wrongly
        // hand the reconnecting second-place player the leader's stats.
        let reconnecting = player("c-second", "ada", 100, 0);

        let status = player_status_for_reconnect("game-1", &game, &reconnecting)
            .expect("DeepSeaEscape reconnect status");

        assert_eq!(status.player_id, build_player_states(&game)[1].player_id);
        assert_ne!(status.player_id, "c-second");
        assert_eq!(status.rank, 2);
        assert_eq!(status.score, 100);
        assert!((status.progress - (100.0 / 300.0)).abs() < 1e-9);
    }

    #[test]
    fn reconnect_missing_row_zeroes_without_guessing() {
        let game = game_with_players();
        // Player known to the caller (has its own client_id) but not yet
        // present in engine.players — must not fall back to any other row.
        let reconnecting = player("c-unlisted", "newcomer", 0, 0);

        let status = player_status_for_reconnect("game-1", &game, &reconnecting)
            .expect("DeepSeaEscape reconnect status");

        assert_ne!(status.player_id, "c-unlisted");
        assert_eq!(status.rank, 0);
        assert_eq!(status.score, 0);
        assert_eq!(status.streak, 0);
        assert_eq!(status.progress, 0.0);
    }

    #[test]
    fn reconnect_non_deep_sea_mode_returns_none() {
        let mut game = game_with_players();
        game.selected_modes.experience_mode = Some(ExperienceMode::Classic);
        let reconnecting = player("c-second", "ada", 100, 0);

        assert!(player_status_for_reconnect("game-1", &game, &reconnecting).is_none());

        game.selected_modes.experience_mode = None;
        assert!(player_status_for_reconnect("game-1", &game, &reconnecting).is_none());
    }
}
