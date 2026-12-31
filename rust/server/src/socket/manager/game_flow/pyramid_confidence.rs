//! PyramidClimb confidence-wager resolve (WP conf-1).
//!
//! Votes are collected during `GamePhase::SelectAnswer` via
//! `player:selectConfidence`. Resolution runs once when leaving that window
//! (result dwell end → recap/leaderboard/finish) so the stake is in before
//! the climb re-projects (scene-quality-direction §7.2).

use crate::game::modes::pyramid_climb::{ClimbResolutionPolicy, ProgressionMatrix};
use crate::state::Game;
use razzoozle_engine::team_vote::{
    resolve_team_confidence, tally_confidence_votes, team_majority_correct, ConfidenceLevel,
};
use razzoozle_protocol::experience::PyramidConfidenceOutcome;
use razzoozle_protocol::game::ExperienceMode;
use razzoozle_protocol::player::PyramidConfidenceLevel;
use std::collections::HashMap;

fn to_engine(level: PyramidConfidenceLevel) -> ConfidenceLevel {
    match level {
        PyramidConfidenceLevel::Low => ConfidenceLevel::Low,
        PyramidConfidenceLevel::Medium => ConfidenceLevel::Medium,
        PyramidConfidenceLevel::High => ConfidenceLevel::High,
    }
}

fn from_engine(level: ConfidenceLevel) -> PyramidConfidenceLevel {
    match level {
        ConfidenceLevel::Low => PyramidConfidenceLevel::Low,
        ConfidenceLevel::Medium => PyramidConfidenceLevel::Medium,
        ConfidenceLevel::High => PyramidConfidenceLevel::High,
    }
}

/// Clear per-round vote state when a new question opens. Cumulative
/// `pyramid_confidence_points` are kept for the whole session.
pub fn begin_confidence_round(game: &mut Game) {
    game.pyramid_confidence_votes.clear();
    game.pyramid_confidence_results.clear();
    game.pyramid_confidence_resolved = false;
}

/// Resolve pending confidence wagers into per-team climb deltas.
///
/// Idempotent: a second call in the same ShowResult window is a no-op.
/// Non-PyramidClimb games are no-ops. Teams with no votes, or no answered
/// members, get no outcome entry.
pub fn resolve_pyramid_confidence(game: &mut Game) {
    if game.pyramid_confidence_resolved {
        return;
    }
    if game.selected_modes.experience_mode != Some(ExperienceMode::PyramidClimb) {
        game.pyramid_confidence_resolved = true;
        return;
    }

    game.pyramid_confidence_resolved = true;
    game.pyramid_confidence_results.clear();

    if game.pyramid_confidence_votes.is_empty() {
        return;
    }

    // Timestamp order is stable for logging / future first-wins policies;
    // majority tally only needs the latest level per client.
    let mut ordered: Vec<(&String, PyramidConfidenceLevel, u64)> = game
        .pyramid_confidence_votes
        .iter()
        .map(|(cid, (level, ts))| (cid, *level, *ts))
        .collect();
    ordered.sort_by(|a, b| a.2.cmp(&b.2).then_with(|| a.0.cmp(b.0)));

    let votes: HashMap<String, ConfidenceLevel> = ordered
        .into_iter()
        .map(|(cid, level, _)| (cid.clone(), to_engine(level)))
        .collect();

    let tallies = tally_confidence_votes(&game.engine.players, &votes);
    let resolved = resolve_team_confidence(tallies);

    let correctness: HashMap<String, bool> = game
        .engine
        .last_round_results
        .iter()
        .filter(|r| r.answered)
        .map(|r| (r.client_id.clone(), r.correct))
        .collect();

    for (team_id, level_opt) in resolved {
        let Some(level) = level_opt else {
            continue;
        };
        let Some(team_correct) =
            team_majority_correct(&game.engine.players, &team_id, &correctness)
        else {
            // Nobody on the team answered — nothing to wager against.
            continue;
        };
        let confidence_matrix = ProgressionMatrix {
            correct_low: 100,
            correct_medium: 300,
            correct_high: 500,
            incorrect_low: 0,
            incorrect_medium: -150,
            incorrect_high: -250,
        };
        let policy = ClimbResolutionPolicy::new(confidence_matrix, 12);
        let delta = policy.delta_for(team_correct, Some(level)).0;
        *game
            .pyramid_confidence_points
            .entry(team_id.clone())
            .or_insert(0) += delta;
        game.pyramid_confidence_results.insert(
            team_id,
            PyramidConfidenceOutcome {
                level: from_engine(level),
                correct: team_correct,
                delta,
            },
        );
    }

    // Round votes are spent; keep cumulative points + results for emit.
    game.pyramid_confidence_votes.clear();

    tracing::debug!(
        "pyramid confidence resolved: game={}, outcomes={}",
        game.game_id,
        game.pyramid_confidence_results.len()
    );
}

#[cfg(test)]
mod tests {
    use super::*;
    use razzoozle_engine::state::RoundResult;
    use razzoozle_protocol::player::Player;
    use razzoozle_protocol::quizz::Quizz;

    fn player(client_id: &str, team_id: &str) -> Player {
        Player {
            id: format!("sock-{client_id}"),
            client_id: client_id.into(),
            connected: true,
            username: client_id.into(),
            points: 0,
            streak: 0,
            player_token: Some(format!("tok-{client_id}")),
            is_bot: None,
            avatar: None,
            achievements: None,
            team_id: Some(team_id.into()),
            identifier_hash: None,
        }
    }

    fn result(client_id: &str, correct: bool) -> RoundResult {
        RoundResult {
            client_id: client_id.into(),
            correct,
            points: if correct { 500 } else { 0 },
            streak: 0,
            partial: false,
            first_correct: false,
            first_correct_bonus: None,
            response_time_ms: 100,
            answered: true,
            achievements: vec![],
            bonus_points: 0,
        }
    }

    fn pyramid_game() -> Game {
        let mut game = Game::new(
            "g1".into(),
            "ABCD".into(),
            "mgr".into(),
            "quiz".into(),
            Quizz {
                subject: "t".into(),
                questions: vec![],
                archived: None,
                theme_id: None,
                cover: None,
            },
        );
        game.selected_modes.experience_mode = Some(ExperienceMode::PyramidClimb);
        game.engine.players = vec![player("a", "rot"), player("b", "rot"), player("c", "blau")];
        game.engine.phase = razzoozle_engine::state::GamePhase::ShowResult;
        game.engine.last_round_results =
            vec![result("a", true), result("b", true), result("c", false)];
        game
    }

    #[test]
    fn resolve_applies_high_correct_bonus_to_team_points() {
        let mut game = pyramid_game();
        game.pyramid_confidence_votes
            .insert("a".into(), (PyramidConfidenceLevel::High, 1));
        game.pyramid_confidence_votes
            .insert("b".into(), (PyramidConfidenceLevel::High, 2));

        resolve_pyramid_confidence(&mut game);

        assert!(game.pyramid_confidence_resolved);
        assert_eq!(
            game.pyramid_confidence_points.get("rot").copied(),
            Some(500)
        );
        let outcome = game.pyramid_confidence_results.get("rot").unwrap();
        assert_eq!(outcome.level, PyramidConfidenceLevel::High);
        assert!(outcome.correct);
        assert_eq!(outcome.delta, 500);
        assert!(game.pyramid_confidence_votes.is_empty());
    }

    #[test]
    fn resolve_is_idempotent() {
        let mut game = pyramid_game();
        game.pyramid_confidence_votes
            .insert("a".into(), (PyramidConfidenceLevel::Low, 1));
        resolve_pyramid_confidence(&mut game);
        let first = game.pyramid_confidence_points.clone();
        resolve_pyramid_confidence(&mut game);
        assert_eq!(game.pyramid_confidence_points, first);
    }

    #[test]
    fn begin_round_clears_votes_keeps_points() {
        let mut game = pyramid_game();
        game.pyramid_confidence_points.insert("rot".into(), 150);
        game.pyramid_confidence_votes
            .insert("a".into(), (PyramidConfidenceLevel::Medium, 1));
        game.pyramid_confidence_resolved = true;
        game.pyramid_confidence_results.insert(
            "rot".into(),
            PyramidConfidenceOutcome {
                level: PyramidConfidenceLevel::Medium,
                correct: true,
                delta: 300,
            },
        );

        begin_confidence_round(&mut game);

        assert!(game.pyramid_confidence_votes.is_empty());
        assert!(game.pyramid_confidence_results.is_empty());
        assert!(!game.pyramid_confidence_resolved);
        assert_eq!(
            game.pyramid_confidence_points.get("rot").copied(),
            Some(150)
        );
    }

    #[test]
    fn non_pyramid_mode_is_noop() {
        let mut game = pyramid_game();
        game.selected_modes.experience_mode = Some(ExperienceMode::Classic);
        game.pyramid_confidence_votes
            .insert("a".into(), (PyramidConfidenceLevel::High, 1));
        resolve_pyramid_confidence(&mut game);
        assert!(game.pyramid_confidence_points.is_empty());
        assert!(game.pyramid_confidence_resolved);
    }
}
