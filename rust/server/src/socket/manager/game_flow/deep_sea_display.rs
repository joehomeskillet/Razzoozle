//! DeepSea fish-race display projection (design: tiefsee-fischrennen-design.md §2).
//!
//! Stateless: every emit derives the full race state from the authoritative
//! quiz state — no persisted DeepSea state exists (phase-0 audit §1).
//! Content-free: no question/answer/solution data.

use std::collections::{HashMap, HashSet};

use crate::state::Game;
use razzoozle_engine::state::GamePhase;
use razzoozle_protocol::experience::{
    DeepSeaBackground, DeepSeaPayload, DeepSeaPlayerState, ExperiencePayload,
    DEEP_SEA_RECIPE_VERSION,
};
use razzoozle_protocol::player::Player;

/// Pure projection core — unit-testable without a `Game`.
/// `standings` must already be in canonical order (`sorted_leaderboard()`).
/// `last_correct` must be EMPTY outside the post-reveal window — the caller
/// owns reveal discipline, this function just maps.
fn project_players(
    standings: &[Player],
    answered: &HashSet<String>,
    last_correct: &HashMap<String, bool>,
) -> Vec<DeepSeaPlayerState> {
    let leader_points = standings.first().map(|p| p.points).unwrap_or(0);
    standings
        .iter()
        .enumerate()
        .map(|(idx, p)| DeepSeaPlayerState {
            player_id: p.client_id.clone(),
            name: p.username.clone(),
            avatar: p.avatar.clone(),
            team_id: p.team_id.clone(),
            rank: (idx as i32) + 1,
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

/// Post-reveal window: the only phases in which `last_correct` may be filled
/// (reveal discipline, design §2 + §5.3).
fn in_post_reveal_window(phase: &GamePhase) -> bool {
    matches!(
        phase,
        GamePhase::ShowResult
            | GamePhase::ShowRoundRecap
            | GamePhase::ShowLeaderboard
            | GamePhase::Finished
    )
}

/// Build the race payload from live game state (pattern: flower_battle_display).
pub fn build_deep_sea_payload_from_game(game: &Game) -> ExperiencePayload {
    let standings = game.engine.sorted_leaderboard();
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
    ExperiencePayload::DeepSea(DeepSeaPayload {
        players: project_players(&standings, &answered, &last_correct),
        background: DeepSeaBackground {
            // WP #939A precedent: the persisted per-session CSPRNG seed —
            // stable across reconnect + snapshot restore, NOT game_id.
            seed: game.flower_battle_seed.to_string(),
            recipe_version: DEEP_SEA_RECIPE_VERSION,
        },
    })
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
        let out = project_players(&standings, &HashSet::new(), &HashMap::new());
        assert_eq!(out[0].rank, 1);
        assert_eq!(out[0].progress, 1.0);
        assert_eq!(out[1].rank, 2);
        assert!((out[1].progress - 0.5).abs() < 1e-9);
        assert_eq!(out[2].progress, 0.0);
        assert_eq!(out[0].player_id, "c1", "player_id must be client_id");
    }

    #[test]
    fn all_zero_scores_mean_zero_progress_everywhere() {
        let standings = vec![player("c1", "ada", 0, 0), player("c2", "zoe", 0, 0)];
        let out = project_players(&standings, &HashSet::new(), &HashMap::new());
        assert!(out.iter().all(|p| p.progress == 0.0));
    }

    #[test]
    fn negative_scores_clamp_to_zero_progress() {
        let standings = vec![player("c1", "ada", 100, 0), player("c2", "zoe", -50, 0)];
        let out = project_players(&standings, &HashSet::new(), &HashMap::new());
        assert_eq!(out[1].progress, 0.0);
    }

    #[test]
    fn answered_and_last_correct_map_by_client_id() {
        let standings = vec![player("c1", "ada", 10, 1), player("c2", "zoe", 5, 0)];
        let answered: HashSet<String> = ["c1".to_string()].into_iter().collect();
        let last_correct: HashMap<String, bool> = [("c1".to_string(), true)].into_iter().collect();
        let out = project_players(&standings, &answered, &last_correct);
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
}
