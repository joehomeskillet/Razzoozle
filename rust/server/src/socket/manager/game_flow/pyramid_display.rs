//! PyramidClimb team-step display projection
//! (design: pyramid-maya-design.md §2; contract: wire-contract.md §2–§3).
//!
//! Stateless: every emit derives climb state from the authoritative quiz
//! state — no persisted Pyramid state exists. Content-free: no
//! question/answer/solution data.

use crate::state::Game;
use razzoozle_engine::scoring::MAX_POINTS;
use razzoozle_engine::team_vote::compute_team_standings;
use razzoozle_protocol::experience::{
    ExperiencePayload, PyramidBackground, PyramidPayload, PyramidTeamState, PYRAMID_RECIPE_VERSION,
    PYRAMID_STEP_COUNT,
};

use super::experience::is_experience_scored_question;
use super::projection::in_post_reveal_window;

/// One aggregated input row per team, already in canonical rank order.
pub(crate) struct TeamAggregate {
    pub team_id: String,
    pub name: String,
    pub score: i32,
    pub member_count: i32,
    pub answered_count: i32,
    /// 0 outside the post-reveal window.
    pub round_points: i32,
    /// Only meaningful post-reveal.
    pub correct_members: i32,
    pub eligible_members: i32,
}

/// Step height 0..=step_count from cumulative per-member average
/// (wire-contract.md §2 — verbatim formula).
fn calculate_step(
    score: i32,
    member_count: i32,
    scored_questions_total: i32,
    step_count: i32,
) -> i32 {
    let team_avg = score as f64 / f64::from(member_count.max(1));
    let target = f64::from(scored_questions_total) * f64::from(MAX_POINTS);
    let raw = if target > 0.0 { team_avg / target } else { 0.0 };
    let step = (raw * f64::from(step_count)).round() as i32;
    step.clamp(0, step_count)
}

/// Pure projection core — unit-testable without a `Game`.
/// `aggregates` must already be in canonical rank order (score desc, team_id asc).
fn project_teams(
    aggregates: &[TeamAggregate],
    scored_questions_total: i32,
    post_reveal: bool,
) -> Vec<PyramidTeamState> {
    aggregates
        .iter()
        .enumerate()
        .map(|(idx, agg)| {
            let step = calculate_step(
                agg.score,
                agg.member_count,
                scored_questions_total,
                PYRAMID_STEP_COUNT,
            );
            let delta = if post_reveal {
                let old_score = agg.score - agg.round_points;
                let old_step = calculate_step(
                    old_score,
                    agg.member_count,
                    scored_questions_total,
                    PYRAMID_STEP_COUNT,
                );
                // Monotonic score ⇒ delta ≥ 0; clamp defensively (contract §2).
                (step - old_step).max(0)
            } else {
                0
            };
            let last_ratio = if post_reveal {
                if agg.eligible_members <= 0 {
                    Some(0.0)
                } else {
                    Some(f64::from(agg.correct_members) / f64::from(agg.eligible_members.max(1)))
                }
            } else {
                None
            };
            PyramidTeamState {
                team_id: agg.team_id.clone(),
                name: agg.name.clone(),
                rank: (idx as i32) + 1,
                score: agg.score,
                step,
                delta,
                answered_count: agg.answered_count,
                member_count: agg.member_count,
                last_ratio,
            }
        })
        .collect()
}

/// Build team aggregates from live game state, sorted score desc / team_id asc.
fn aggregate_teams(game: &Game, post_reveal: bool) -> Vec<TeamAggregate> {
    // P0-A: reuse compute_team_standings for score + member_count (no
    // leaderboard-duplicate aggregation). Ranking order is applied locally
    // (score desc, team_id asc) — standings itself sorts team_id-only.
    let standings = compute_team_standings(&game.engine.players);
    let answered = &game.engine.current_answers;

    let mut aggregates: Vec<TeamAggregate> = standings
        .into_iter()
        .filter(|s| !s.team_id.trim().is_empty())
        .map(|s| {
            let members: Vec<_> = game
                .engine
                .players
                .iter()
                .filter(|p| p.team_id.as_deref() == Some(s.team_id.as_str()))
                .collect();
            let answered_count = members
                .iter()
                .filter(|p| answered.contains_key(&p.client_id))
                .count() as i32;

            let (round_points, correct_members, eligible_members) = if post_reveal {
                let mut round_points = 0_i32;
                let mut correct_members = 0_i32;
                let mut eligible_members = 0_i32;
                for p in &members {
                    if let Some(r) = game.engine.result_for(&p.client_id) {
                        eligible_members += 1;
                        round_points += r.points;
                        if r.correct {
                            correct_members += 1;
                        }
                    }
                }
                (round_points, correct_members, eligible_members)
            } else {
                (0, 0, 0)
            };

            TeamAggregate {
                // No separate display-name store — mirror FLB: team_id is the name.
                name: s.team_id.clone(),
                team_id: s.team_id,
                score: s.points,
                member_count: s.player_count,
                answered_count,
                round_points,
                correct_members,
                eligible_members,
            }
        })
        .collect();

    aggregates.sort_by(|a, b| {
        b.score
            .cmp(&a.score)
            .then_with(|| a.team_id.cmp(&b.team_id))
    });
    aggregates
}

/// Build the climb payload from live game state (pattern: deep_sea_display).
pub fn build_pyramid_payload_from_game(game: &Game) -> ExperiencePayload {
    let post_reveal = in_post_reveal_window(&game.engine.phase);
    let scored_questions_total = game
        .engine
        .quiz
        .questions
        .iter()
        .filter(|q| is_experience_scored_question(q))
        .count() as i32;
    let aggregates = aggregate_teams(game, post_reveal);
    ExperiencePayload::Pyramid(PyramidPayload {
        team_steps: project_teams(&aggregates, scored_questions_total, post_reveal),
        step_count: PYRAMID_STEP_COUNT,
        background: PyramidBackground {
            // WP #939A precedent: the persisted per-session CSPRNG seed —
            // stable across reconnect + snapshot restore, NOT game_id.
            seed: game.flower_battle_seed.to_string(),
            recipe_version: PYRAMID_RECIPE_VERSION,
        },
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn agg(
        team_id: &str,
        score: i32,
        member_count: i32,
        answered_count: i32,
        round_points: i32,
        correct_members: i32,
        eligible_members: i32,
    ) -> TeamAggregate {
        TeamAggregate {
            team_id: team_id.into(),
            name: team_id.into(),
            score,
            member_count,
            answered_count,
            round_points,
            correct_members,
            eligible_members,
        }
    }

    #[test]
    fn pre_reveal_forces_delta_zero_and_omits_last_ratio() {
        let teams = vec![agg("rot", 300, 2, 1, 50, 1, 2)];
        let out = project_teams(&teams, 10, false);
        assert_eq!(out[0].delta, 0);
        assert_eq!(out[0].last_ratio, None);
        assert_eq!(out[0].rank, 1);
    }

    #[test]
    fn post_reveal_sets_delta_and_last_ratio() {
        // score 1000 / 1 member / 1 scored Q / MAX_POINTS 1000 → raw=1 → step=9
        // round_points 1000 → old_score 0 → old_step 0 → delta 9
        let teams = vec![agg("rot", 1000, 1, 1, 1000, 1, 1)];
        let out = project_teams(&teams, 1, true);
        assert_eq!(out[0].step, PYRAMID_STEP_COUNT);
        assert_eq!(out[0].delta, PYRAMID_STEP_COUNT);
        assert_eq!(out[0].last_ratio, Some(1.0));
    }

    #[test]
    fn fairness_equal_per_member_average_same_step() {
        // A: 600/2=300, B: 900/3=300 — same avg ⇒ same step
        let teams = vec![agg("a", 600, 2, 0, 0, 0, 0), agg("b", 900, 3, 0, 0, 0, 0)];
        let out = project_teams(&teams, 10, false);
        assert_eq!(out[0].step, out[1].step);
    }

    #[test]
    fn zero_scored_questions_yields_step_zero() {
        let teams = vec![agg("rot", 9999, 2, 0, 0, 0, 0)];
        let out = project_teams(&teams, 0, false);
        assert_eq!(out[0].step, 0);
    }

    #[test]
    fn step_clamps_to_step_count() {
        let teams = vec![agg("rot", 1_000_000, 1, 0, 0, 0, 0)];
        let out = project_teams(&teams, 1, false);
        assert_eq!(out[0].step, PYRAMID_STEP_COUNT);
    }

    #[test]
    fn eligible_zero_last_ratio_is_zero() {
        let teams = vec![agg("rot", 0, 2, 0, 0, 0, 0)];
        let out = project_teams(&teams, 5, true);
        assert_eq!(out[0].last_ratio, Some(0.0));
    }
}
