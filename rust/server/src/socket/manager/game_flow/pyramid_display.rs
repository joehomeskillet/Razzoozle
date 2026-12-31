//! PyramidClimb team-step display projection
//! (design: pyramid-maya-design.md §2; contract: wire-contract.md §2–§3).
//!
//! Stateless: every emit derives climb state from the authoritative quiz
//! state — no persisted Pyramid state exists. Content-free: no
//! question/answer/solution data.

use crate::state::Game;
use razzoozle_engine::scoring::{competition_ranks, is_final_stretch, MAX_POINTS};
use razzoozle_engine::team_vote::compute_team_standings;
use razzoozle_protocol::experience::{
    ExperiencePayload, PyramidBackground, PyramidItemSpawn, PyramidPayload, PyramidPlayerStatus,
    PyramidTeamState, PYRAMID_RECIPE_VERSION, PYRAMID_STEP_COUNT,
};
use razzoozle_protocol::game::ExperienceMode;
use razzoozle_protocol::player::Player;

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
    /// Cumulative PyramidClimb confidence-wager balance (WP conf-1).
    /// Never folded into `score` (that stays pure Player.points).
    pub confidence_points: i32,
    /// Persistent item knockback in rendered Pyramid steps.
    pub push_down_steps: i32,
    /// This-round resolved wager, if any (post-resolve only).
    pub confidence_result: Option<razzoozle_protocol::experience::PyramidConfidenceOutcome>,
}

/// Step height 0..=step_count from cumulative per-member average
/// (wire-contract.md §2 — verbatim formula).
///
/// `score` is quiz points; `confidence_points` is the PyramidClimb-only
/// wager balance (WP conf-1). Both contribute to step so a bad high-stakes
/// bet can knock a team back down without touching `Player.points`.
fn calculate_step(
    score: i32,
    confidence_points: i32,
    member_count: i32,
    scored_questions_total: i32,
    step_count: i32,
) -> i32 {
    let climb_score = score.saturating_add(confidence_points);
    let team_avg = climb_score as f64 / f64::from(member_count.max(1));
    let target = f64::from(scored_questions_total) * f64::from(MAX_POINTS);
    let raw = if target > 0.0 { team_avg / target } else { 0.0 };
    let step = (raw * f64::from(step_count)).round() as i32;
    step.clamp(0, step_count)
}

/// Proportional step based on correct answers and total questions.
/// Formula: round(correctAnswers * stepCount / totalQuestions)
fn calculate_proportional_step(score: i32, scored_questions_total: i32, step_count: i32) -> i32 {
    let correct_answers = score / MAX_POINTS;
    let raw = if scored_questions_total > 0 {
        (correct_answers as f64) * (step_count as f64) / (scored_questions_total as f64)
    } else {
        0.0
    };
    (raw.round() as i32).clamp(0, step_count)
}

/// Pure projection core — unit-testable without a `Game`.
/// `aggregates` must already be in canonical rank order (score desc, team_id asc).
fn project_teams(
    aggregates: &[TeamAggregate],
    scored_questions_total: i32,
    post_reveal: bool,
) -> Vec<PyramidTeamState> {
    let ranks = competition_ranks(aggregates.iter().map(|team| team.score));
    aggregates
        .iter()
        .zip(ranks)
        .map(|(agg, rank)| {
            let step = (calculate_step(
                agg.score,
                agg.confidence_points,
                agg.member_count,
                scored_questions_total,
                PYRAMID_STEP_COUNT,
            ) - agg.push_down_steps)
                .clamp(0, PYRAMID_STEP_COUNT);
            let proportional_step =
                calculate_proportional_step(agg.score, scored_questions_total, PYRAMID_STEP_COUNT);
            let delta = if post_reveal {
                // Pre-round climb excludes this round's quiz points AND any
                // just-resolved confidence delta (so delta can go negative
                // when a high-stakes wager fails — WP conf-1).
                let confidence_delta = agg.confidence_result.map(|o| o.delta).unwrap_or(0);
                let old_score = agg.score - agg.round_points;
                let old_confidence = agg.confidence_points - confidence_delta;
                let old_step = (calculate_step(
                    old_score,
                    old_confidence,
                    agg.member_count,
                    scored_questions_total,
                    PYRAMID_STEP_COUNT,
                ) - agg.push_down_steps)
                    .clamp(0, PYRAMID_STEP_COUNT);
                step - old_step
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
                rank,
                score: agg.score,
                step,
                proportional_step,
                delta,
                answered_count: agg.answered_count,
                member_count: agg.member_count,
                last_ratio,
                // Only surface after resolve so pre-resolve ShowResult
                // envelopes stay free of a half-applied wager.
                confidence_result: if post_reveal {
                    agg.confidence_result
                } else {
                    None
                },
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
                .filter(|p| {
                    answered.contains_key(&p.client_id)
                        || game.has_skipped_current_question(&p.client_id)
                })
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

            let confidence_points = game
                .pyramid_confidence_points
                .get(&s.team_id)
                .copied()
                .unwrap_or(0);
            let confidence_result = game.pyramid_confidence_results.get(&s.team_id).copied();
            let push_down_steps = game
                .pyramid_push_down_steps
                .get(&s.team_id)
                .copied()
                .unwrap_or(0)
                .max(0);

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
                confidence_points,
                push_down_steps,
                confidence_result,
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

/// Team-step rows for the current live state — the shared core behind both
/// the room broadcast (`build_pyramid_payload_from_game`) and the
/// personalized reconnect status (`player_status_for_reconnect`). One
/// projection, so both callers can never disagree.
pub(crate) fn build_team_steps(game: &Game) -> Vec<PyramidTeamState> {
    let post_reveal = in_post_reveal_window(&game.engine.phase);
    let scored_questions_total = game
        .engine
        .quiz
        .questions
        .iter()
        .filter(|q| is_experience_scored_question(q))
        .count() as i32;
    let aggregates = aggregate_teams(game, post_reveal);
    project_teams(&aggregates, scored_questions_total, post_reveal)
}

/// Current rendered step from the same projection used by Display/reconnect.
pub(crate) fn current_team_step(game: &Game, team_id: &str) -> Option<i32> {
    build_team_steps(game)
        .into_iter()
        .find(|team| team.team_id == team_id)
        .map(|team| team.step)
}

/// Build the climb payload from live game state (pattern: deep_sea_display).
pub fn build_pyramid_payload_from_game(game: &Game) -> ExperiencePayload {
    let scored_questions_total = game
        .engine
        .quiz
        .questions
        .iter()
        .filter(|q| is_experience_scored_question(q))
        .count() as i32;
    let is_final = is_final_stretch(
        game.engine.current_question_index as u32,
        scored_questions_total as u32,
    );

    // W1-C: Project item spawns from server state to wire format (PyramidItemSpawn).
    let item_spawns: Vec<PyramidItemSpawn> = game
        .pyramid_item_spawns
        .iter()
        .map(|s| PyramidItemSpawn {
            slot_index: s.slot_index,
            step: s.step,
            item_id: s.item_id,
            spawn_seq: s.spawn_seq,
        })
        .collect();

    ExperiencePayload::Pyramid(PyramidPayload {
        team_steps: build_team_steps(game),
        step_count: PYRAMID_STEP_COUNT,
        background: PyramidBackground {
            // WP #939A precedent: the persisted per-session CSPRNG seed —
            // stable across reconnect + snapshot restore, NOT game_id.
            seed: game.flower_battle_seed.to_string(),
            recipe_version: PYRAMID_RECIPE_VERSION,
        },
        is_final_stretch: is_final,
        item_spawns,
    })
}

/// True when this game is PyramidClimb experience mode.
#[inline]
pub(crate) fn is_pyramid_climb(game: &Game) -> bool {
    game.selected_modes.experience_mode == Some(ExperienceMode::PyramidClimb)
}

/// Optional PyramidClimb status for one player: `player:successReconnect`
/// (WP-1306/pyws-1) and the live `player:pyramidStatus`.
///
/// - Non-PyramidClimb experience modes → `None` (field omitted on the wire).
/// - PyramidClimb → `Some`, built from the SAME stateless team-step
///   projection the room broadcast uses, keyed by the reconnecting player's
///   own `team_id` — never the first aggregate row / a guessed team
///   (pattern: `flower_battle_emit::player_status_for_reconnect`). Missing
///   team_id, or a team_id with no matching aggregate row, yields
///   `team_id: None` and zeroed climb values — never a guess.
pub fn player_status_for_reconnect(
    game_id: &str,
    game: &Game,
    player: &Player,
) -> Option<PyramidPlayerStatus> {
    if !is_pyramid_climb(game) {
        return None;
    }

    Some(player_status_for_steps(
        game_id,
        game,
        player,
        &build_team_steps(game),
    ))
}

pub(crate) fn player_status_for_steps(
    game_id: &str,
    game: &Game,
    player: &Player,
    team_steps: &[PyramidTeamState],
) -> PyramidPlayerStatus {
    let team_id = player
        .team_id
        .as_deref()
        .map(str::trim)
        .filter(|team| !team.is_empty())
        .map(str::to_owned);

    let own_team = team_id
        .as_deref()
        .and_then(|tid| team_steps.iter().find(|t| t.team_id == tid));

    // Same rule as `player:item:apply`: a team on step 0 cannot fall further.
    let mut target_team_ids: Vec<String> = team_steps
        .iter()
        .filter(|team| {
            team.step > 0
                && team_id
                    .as_deref()
                    .is_some_and(|own_team_id| own_team_id != team.team_id)
        })
        .map(|team| team.team_id.clone())
        .collect();
    target_team_ids.sort();

    // W1-C: Project item counts from player_item_inventories (R-6 reconnect resync).
    let item_counts = if let Some(inventory) = game.player_item_inventories.get(&player.client_id) {
        razzoozle_protocol::experience::PyramidItemCounts {
            skip: inventory.skip as i32,
            push_down: inventory.push_down as i32,
        }
    } else {
        // Default to the initial skeleton (mirrors PlayerItemInventory::default()).
        razzoozle_protocol::experience::PyramidItemCounts {
            skip: 1,
            push_down: 1,
        }
    };

    PyramidPlayerStatus {
        game_id: game_id.to_string(),
        team_id,
        step_count: PYRAMID_STEP_COUNT,
        rank: own_team.map_or(0, |t| t.rank),
        score: own_team.map_or(0, |t| t.score),
        step: own_team.map_or(0, |t| t.step),
        delta: own_team.map_or(0, |t| t.delta),
        answered_count: own_team.map_or(0, |t| t.answered_count),
        member_count: own_team.map_or(0, |t| t.member_count),
        item_counts,
        target_team_ids,
    }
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
            confidence_points: 0,
            push_down_steps: 0,
            confidence_result: None,
        }
    }

    #[test]
    fn equal_scores_share_ranks_even_at_different_steps() {
        let teams = [
            agg("blue", 2000, 1, 0, 0, 0, 0),
            agg("green", 2000, 2, 0, 0, 0, 0),
            agg("red", 1000, 1, 0, 0, 0, 0),
            agg("yellow", 1000, 2, 0, 0, 0, 0),
        ];
        let out = project_teams(&teams, 4, false);
        assert_ne!(out[0].step, out[1].step);
        let ranks: Vec<_> = out
            .iter()
            .map(|team| (team.team_id.as_str(), team.rank))
            .collect();
        assert_eq!(
            ranks,
            [("blue", 1), ("green", 1), ("red", 3), ("yellow", 3)]
        );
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
    fn final_stretch_delta_matches_steps_actually_climbed() {
        let previous = project_teams(&[agg("red", 1300, 1, 1, 0, 1, 1)], 3, false);
        let current = project_teams(&[agg("red", 2000, 1, 1, 700, 1, 1)], 3, true);
        assert_eq!((previous[0].step, current[0].step), (4, 6));
        assert_eq!(current[0].delta, current[0].step - previous[0].step);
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

    /// WP conf-1: failed high-stakes wager can pull step down (negative delta)
    /// and surfaces `confidence_result` only in the post-reveal window.
    #[test]
    fn confidence_wager_can_drive_negative_delta_post_reveal() {
        use razzoozle_protocol::experience::PyramidConfidenceOutcome;
        use razzoozle_protocol::player::PyramidConfidenceLevel;

        // Quiz score fixed; confidence balance just took a −750 hit.
        // With 1 member / 1 scored Q / MAX_POINTS 1000:
        //   climb 1000 → step 9; old climb 1750 would clamp to 9 as well
        // so force a mid-range case: score 0, confidence −750 → step 0;
        // old confidence 0 → still 0. Use score that moves with the stake.
        // score 500 + conf −250 = 250 → raw 0.25 → step ~2
        // old: score 500 + conf 0 = 500 → raw 0.5 → step ~5 → delta negative.
        let mut team = agg("rot", 500, 1, 1, 0, 0, 1);
        team.confidence_points = -250;
        team.confidence_result = Some(PyramidConfidenceOutcome {
            level: PyramidConfidenceLevel::High,
            correct: false,
            delta: -250,
        });
        let out = project_teams(&[team], 1, true);
        assert!(
            out[0].delta < 0,
            "expected negative step delta from failed stake, got {}",
            out[0].delta
        );
        let outcome = out[0]
            .confidence_result
            .expect("post-reveal surfaces outcome");
        assert_eq!(outcome.level, PyramidConfidenceLevel::High);
        assert!(!outcome.correct);
        assert_eq!(outcome.delta, -250);

        // Pre-reveal must not leak a half-applied wager.
        let mut pre = agg("rot", 500, 1, 1, 0, 0, 1);
        pre.confidence_points = -250;
        pre.confidence_result = Some(PyramidConfidenceOutcome {
            level: PyramidConfidenceLevel::High,
            correct: false,
            delta: -250,
        });
        let pre_out = project_teams(&[pre], 1, false);
        assert_eq!(pre_out[0].confidence_result, None);
        assert_eq!(pre_out[0].delta, 0);
    }

    // ------------------------------------------------------------------
    // proportionalStep calculation (P0-3)
    // ------------------------------------------------------------------

    #[test]
    fn proportional_step_all_correct_7_of_7() {
        // 7 correct answers in 7 questions with PYRAMID_STEP_COUNT=9
        // proportional_step = round(7 * 9 / 7) = round(9) = 9
        let score = 7 * 1000; // MAX_POINTS = 1000
        let proportional_step_val = calculate_proportional_step(score, 7, 9);
        assert_eq!(proportional_step_val, 9);
    }

    #[test]
    fn proportional_step_half_correct_3_of_7() {
        // 3 correct answers in 7 questions
        // proportional_step = round(3 * 9 / 7) = round(3.857) = 4
        let score = 3 * 1000; // MAX_POINTS = 1000
        let proportional_step_val = calculate_proportional_step(score, 7, 9);
        assert_eq!(proportional_step_val, 4);
    }

    #[test]
    fn proportional_step_no_correct_0_of_7() {
        // 0 correct answers in 7 questions
        // proportional_step = round(0 * 9 / 7) = 0
        let score = 0;
        let proportional_step_val = calculate_proportional_step(score, 7, 9);
        assert_eq!(proportional_step_val, 0);
    }

    #[test]
    fn proportional_step_zero_questions() {
        // 0 questions should yield step 0
        let score = 5000;
        let proportional_step_val = calculate_proportional_step(score, 0, 9);
        assert_eq!(proportional_step_val, 0);
    }

    #[test]
    fn proportional_step_monotonic_increasing() {
        // Proportional step should be monotonically non-decreasing with score
        let mut prev_step = -1;
        for score in (0..=7000).step_by(1000) {
            let current_step = calculate_proportional_step(score, 7, 9);
            assert!(
                current_step >= prev_step,
                "step decreased: prev={}, current={}, score={}",
                prev_step,
                current_step,
                score
            );
            prev_step = current_step;
        }
    }

    #[test]
    fn proportional_step_clamped_to_max() {
        // Very high score should be clamped to step_count
        let score = 1_000_000; // Artificially high
        let proportional_step_val = calculate_proportional_step(score, 7, 9);
        assert_eq!(proportional_step_val, 9);
    }

    #[test]
    fn proportional_step_in_project_teams() {
        // Verify proportional_step is set in project_teams output
        let teams = vec![agg("rot", 7000, 1, 1, 7000, 7, 7)];
        let out = project_teams(&teams, 7, true);
        // 7 correct / 7 total * 9 = 9
        assert_eq!(out[0].proportional_step, 9);
    }

    #[test]
    fn proportional_step_with_partial_correct() {
        // 3 correct in 7 question quiz
        let teams = vec![agg("rot", 3000, 1, 1, 3000, 3, 3)];
        let out = project_teams(&teams, 7, true);
        // 3 * 9 / 7 ≈ 3.857, rounds to 4
        assert_eq!(out[0].proportional_step, 4);
    }

    // ------------------------------------------------------------------
    // player_status_for_reconnect (WP-1306/pyws-1)
    // ------------------------------------------------------------------

    fn game_with_teams() -> Game {
        use razzoozle_protocol::quizz::Quizz;

        // One scored question: blue (400) and green (100) stand above step 0,
        // red (0) does not. The step formula itself is covered above.
        let question = serde_json::from_value(serde_json::json!({
            "question": "One?",
            "type": "choice",
            "answers": ["A", "B"],
            "solutions": [0],
            "cooldown": 0,
            "time": 20
        }))
        .unwrap();
        let mut game = Game::new(
            "game-1".into(),
            "ABCD".into(),
            "manager".into(),
            "quiz".into(),
            Quizz {
                subject: "Pyramid".into(),
                questions: vec![question],
                archived: None,
                theme_id: None,
                cover: None,
            },
        );
        game.selected_modes.experience_mode = Some(ExperienceMode::PyramidClimb);
        game.engine.players = vec![
            player_fixture("blue", "p-first", 400),
            player_fixture("green", "p-second", 100),
            player_fixture("red", "p-fourth", 0),
        ];
        game
    }

    fn player_fixture(team_id: &str, client_id: &str, points: i32) -> Player {
        Player {
            id: format!("socket-{client_id}"),
            client_id: client_id.into(),
            connected: true,
            username: client_id.into(),
            points,
            streak: 0,
            player_token: None,
            is_bot: None,
            avatar: None,
            achievements: None,
            team_id: Some(team_id.into()),
            identifier_hash: None,
        }
    }

    #[test]
    fn reconnect_resolves_own_team_not_first_aggregate() {
        let game = game_with_teams();
        // "blue" outranks "green" (400 > 100), so a naive "first row" read
        // would wrongly hand green's reconnecting player blue's team.
        let reconnecting = player_fixture("green", "p-second", 100);

        let status = player_status_for_reconnect("game-1", &game, &reconnecting)
            .expect("PyramidClimb reconnect status");

        assert_eq!(status.team_id.as_deref(), Some("green"));
        assert_ne!(status.team_id.as_deref(), Some("blue"));
        assert_eq!(status.score, 100);
        assert_eq!(status.rank, 2);
        assert_eq!(status.step_count, PYRAMID_STEP_COUNT);
        // Neither the own team nor red, which the server would refuse.
        assert_eq!(status.target_team_ids, ["blue"]);
    }

    #[test]
    fn reconnect_missing_team_zeroes_without_guessing() {
        let game = game_with_teams();
        let mut reconnecting = player_fixture("blue", "p-third", 0);
        reconnecting.team_id = None;

        let status = player_status_for_reconnect("game-1", &game, &reconnecting)
            .expect("PyramidClimb reconnect status");

        assert_eq!(status.team_id, None);
        assert_eq!(status.rank, 0);
        assert_eq!(status.score, 0);
        assert_eq!(status.step, 0);
        assert_eq!(status.delta, 0);
        assert_eq!(status.answered_count, 0);
        assert_eq!(status.member_count, 0);
        assert!(status.target_team_ids.is_empty());
    }

    #[test]
    fn reconnect_non_pyramid_mode_returns_none() {
        let mut game = game_with_teams();
        game.selected_modes.experience_mode = Some(ExperienceMode::Classic);
        let reconnecting = player_fixture("green", "p-second", 100);

        assert!(player_status_for_reconnect("game-1", &game, &reconnecting).is_none());

        game.selected_modes.experience_mode = None;
        assert!(player_status_for_reconnect("game-1", &game, &reconnecting).is_none());
    }
}
