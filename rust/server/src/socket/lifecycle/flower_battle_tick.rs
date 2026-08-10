//! FlowerBattle lifecycle tick (WP #933) — votes, scoring, offers, early finish.
//!
//! # Hook contract (mode-agnostic name, flower-specific body)
//!
//! Experience early-finish hooks share [`razzoozle_engine::state::ModeOutcome`]:
//! - **#884 Pyramid** / **#892 DeepSea** will plug the same post-reveal site.
//! - This module is the FlowerBattle implementation of that contract.
//!
//! # Order (binding)
//! 1. **Before reveal:** `VoteState::evaluate_at` → apply selected power-ups
//!    (all five [`VotingResult`] arms). No new offers after victory starts.
//! 2. **Reveal** (caller: `perform_reveal_and_broadcast`).
//! 3. **After reveal:** growth pipeline from real answers → sun points → offers
//!    (only if not completed) → `check_mode_outcome` → optional early finish.
//!
//! # Determinism / expires_at (L-06)
//! Offer `expires_at` = `phase_anchor_ms + POWERUP_VOTE_TIMEOUT_MS` where
//! `phase_anchor_ms` is the server clock at offer creation (`get_now_ms()`).
//! Seed itself never includes wall clock (`powerups/mod.rs` determinism contract);
//! only the deadline uses wall time so clients share one vote window.

use crate::state::{get_now_ms, Game};
use razzoozle_engine::eval;
use razzoozle_engine::flower_battle::{
    accumulate_dormant_growth, advance_season_weather, apply_finale_dormant_growth,
    apply_growth_pipeline, apply_question_growth, base_growth_to_sunpoints, check_mode_outcome,
    consume_and_excess, existing_offer_or_create, is_eligible_for_team, is_finale_night,
    mark_victory_resolved, offer_seed, parse_offer_options, ratio_to_base_growth, season_for_index,
    should_trigger_offer, team_round_ratio, time_factor, PlayerRoundContribution, SeasonKind,
    SeasonMode, VoteState, POWERUP_VOTE_TIMEOUT_MS,
};
use razzoozle_engine::state::{GamePhase, ModeOutcome};
use razzoozle_engine::team_vote::compute_team_standings;
use socketioxide::SocketIo;
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use tracing::{info, warn};

use super::flower_battle_emit::{
    emit_flb_snapshot, emit_game_completed, emit_player_statuses, emit_powerup_offered,
    emit_round_resolved, is_flower_battle,
};

// Vote resolve lives in flower_battle_votes_tick (L-03/L-04).
pub use super::flower_battle_votes_tick::resolve_votes_before_reveal;
/// WP #1369 — Owner directive (2026-08-10): disable early finish.
/// Game must run until the final question is answered, regardless of max stage.
const EARLY_FINISH_ENABLED: bool = false;


/// After reveal: growth from answers, offers, early-finish check.
///
/// Returns `true` if the game finished early (caller must `return` from loop).
pub async fn after_reveal_tick(
    io: &SocketIo,
    game_ref: &Arc<Mutex<Game>>,
    game_id: &str,
    db_pool: &Option<sqlx::PgPool>,
) -> bool {
    let outcome = {
        let mut game = game_ref.lock().unwrap();
        if !is_flower_battle(&game) {
            return false;
        }
        if game.flower_battle_effects.victory_resolved || game.finish_broadcast_done {
            // Already finished — never double-finish.
            return false;
        }

        let autumn_reward_teams = apply_growth_from_answers(&mut game);
        emit_round_resolved(io, game_id, &game);
        emit_flb_snapshot(io, game_id, &game);

        // Build team scores from current standings (existing rank logic).
        let standings = compute_team_standings(&game.engine.players);
        let mut team_scores = HashMap::new();
        for s in &standings {
            team_scores.insert(s.team_id.clone(), s.points);
        }
        // Also fold player points without team standings edge cases.
        for p in &game.engine.players {
            if let Some(ref tid) = p.team_id {
                let t = tid.trim();
                if !t.is_empty() {
                    *team_scores.entry(t.to_string()).or_insert(0) += 0; // ensure key
                }
            }
        }

        let outcome = check_mode_outcome(&game.flower_battle_effects, &team_scores);

        match &outcome {
            ModeOutcome::Ongoing => {
                // Offers only when not entering victory resolution.
                generate_offers_after_growth(io, &mut game, game_id, &autumn_reward_teams);
                emit_flb_snapshot(io, game_id, &game);
            }
            ModeOutcome::Completed { winner_team_ids } => {
                // WP #1369: Only mark victory as resolved if early finish enabled OR
                // we're answering the final question. Otherwise, let the game continue
                // until the last question is answered.
                let current_idx = game.engine.current_question_index as usize;
                let total_questions = game.engine.quiz.questions.len();
                let is_last_question = current_idx + 1 >= total_questions;
                let should_finish = EARLY_FINISH_ENABLED || is_last_question;

                if should_finish {
                    mark_victory_resolved(&mut game.flower_battle_effects);
                    game.flower_battle_winner_team_ids = Some(winner_team_ids.clone());
                    game.engine.phase = GamePhase::Finished;
                    emit_game_completed(io, game_id, winner_team_ids);
                    emit_flb_snapshot(io, game_id, &game);
                    info!(
                        "FLB early finish: gameId={} winners={:?}",
                        game_id, winner_team_ids
                    );
                }
            }
        }
        // Emit only after the full outcome mutation. The payload must observe
        // consumed sun, current effects, victory, and every tied winner.
        emit_player_statuses(io, game_id, &mut game);
        outcome
    };

    // Only actually finish the game if victory was marked as resolved (early finish enabled OR last question).
    if let ModeOutcome::Completed { .. } = outcome {
        let should_finish_now = {
            let game_locked = game_ref.lock().unwrap();
            game_locked.flower_battle_effects.victory_resolved
        }; // Lock released here before await
        
        if should_finish_now {
            finish_once(io, game_ref, game_id, db_pool).await;
            return true;
        }
    }
    false
}

/// Growth + sun points from real answer data (L-05). Uses eval base_factor.
fn apply_growth_from_answers(game: &mut Game) -> Vec<String> {
    if game.flower_battle_effects.victory_resolved {
        return Vec::new();
    }

    if game.season_state.mode != SeasonMode::Off {
        let idx = game.engine.current_question_index as u32;
        let total = game.engine.quiz.questions.len() as u32;
        game.season_state.current = season_for_index(idx, &game.season_state.schedule);
        let next_ordinal = idx + 1;
        game.season_state.completed_eligible_scored_round_ordinal = if total > 0 {
            next_ordinal.min(total)
        } else {
            next_ordinal
        };
        game.season_state.finale_night = is_finale_night(idx, total);
        advance_season_weather(&mut game.season_state, game.flower_battle_seed, idx);
    }

    let mut autumn_reward_teams = Vec::new();

    let q_idx = game.engine.current_question_index as i32;
    let question = game
        .engine
        .quiz
        .questions
        .get(game.engine.current_question_index);
    let q_time = question.map(|q| q.time).unwrap_or(10);

    // Team roster + contributions from engine players + current_answers.
    let mut team_ids = std::collections::BTreeSet::new();
    let mut contributions = Vec::new();

    for player in &game.engine.players {
        let team_id = player.team_id.clone();
        if let Some(ref tid) = team_id {
            let t = tid.trim();
            if !t.is_empty() {
                team_ids.insert(t.to_string());
            }
        }
        let answer = game.engine.current_answers.get(&player.client_id);
        let base_factor = match (question, answer) {
            (Some(q), Some(a)) => eval::evaluate_answer(q, &a.answer_input).base,
            _ => 0.0,
        };
        let response_time_ms = answer
            .map(|a| a.response_time_ms)
            .unwrap_or(i64::from(q_time) * 1000);
        contributions.push(PlayerRoundContribution {
            is_bot: player.is_bot == Some(true),
            connected: player.connected,
            team_id,
            base_factor,
            response_time_ms,
        });
    }

    for team_id in team_ids {
        // L-05 call-sites (each helper grepped in rust/server):
        // - team_round_ratio / time_factor / ratio_to_base_growth / base_growth_to_sunpoints
        // - apply_growth_pipeline (base-only preview; full pos/neg inside apply_question_growth)
        let ratio = team_round_ratio(&contributions, &team_id, q_time);
        for c in &contributions {
            if c.team_id.as_deref() == Some(team_id.as_str()) {
                let _ = time_factor(c.response_time_ms, q_time);
            }
        }
        let base_growth = ratio_to_base_growth(ratio);
        let _base_capped = apply_growth_pipeline(
            base_growth,
            0,
            0,
            game.flower_battle_effects.max_growth_stage,
        );
        let _round = apply_question_growth(
            &mut game.flower_battle_effects,
            &game.season_state,
            &team_id,
            base_growth,
            q_idx,
        );
        if _round.autumn_reward_eligible {
            game.season_state
                .autumn_offer_granted
                .insert(team_id.clone());
            autumn_reward_teams.push(team_id.clone());
        }
        if _round.spring_bonus_applied {
            game.season_state
                .spring_bonus_granted
                .insert(team_id.clone());
        }
        if _round.winter_dormant_suppressed {
            accumulate_dormant_growth(&mut game.season_state, &team_id);
        }

        // SDD §5 Schritt 9 — Summer sun-point bonus: team's round is "perfect"
        // when every eligible (non-bot, connected) contribution for this team
        // reached full correctness (`base_factor >= 1.0`, same signal
        // `team_round_ratio` already reads — no new perfect definition). Fires
        // at most once per team per round because this loop body itself runs
        // exactly once per question (idempotent by construction, no extra set).
        let season_mechanically_active = matches!(
            game.season_state.mode,
            SeasonMode::Balanced | SeasonMode::Chaotic
        );
        if season_mechanically_active && game.season_state.current == SeasonKind::Summer {
            let mut eligible_count = 0usize;
            let mut all_perfect = true;
            for c in &contributions {
                if !is_eligible_for_team(c, &team_id) {
                    continue;
                }
                eligible_count += 1;
                if c.base_factor < 1.0 {
                    all_perfect = false;
                }
            }
            if eligible_count > 0 && all_perfect {
                let entry = game
                    .flower_battle_sun_points
                    .entry(team_id.clone())
                    .or_insert(0);
                *entry = entry.saturating_add(1);
            }
        }

        let sun = base_growth_to_sunpoints(base_growth);
        let entry = game.flower_battle_sun_points.entry(team_id).or_insert(0);
        *entry = entry.saturating_add(sun);
    }

    apply_finale_dormant_growth(&mut game.flower_battle_effects, &mut game.season_state);

    autumn_reward_teams
}

fn offer_and_open_vote(
    io: &SocketIo,
    game: &mut Game,
    game_id: &str,
    team_id: &str,
    q_idx: i32,
    expires_at: i64,
    has_multiple_teams: bool,
) -> bool {
    if game.flower_battle_votes.contains_key(team_id) {
        return false;
    }

    let active = game.flower_battle_effects.effects_for(team_id).to_vec();
    let offer = match existing_offer_or_create(
        &mut game.flower_battle_offers,
        game_id,
        team_id,
        q_idx,
        &active,
        expires_at,
        has_multiple_teams,
    ) {
        Ok(o) => o,
        Err(e) => {
            warn!(
                "FLB offer generation failed: gameId={} team={} err={:?}",
                game_id, team_id, e
            );
            return false;
        }
    };

    let options: Vec<String> = parse_offer_options(&offer.offer_type)
        .into_iter()
        .map(|s| s.to_string())
        .collect();
    let seed = offer_seed(game_id, team_id, q_idx);
    let vote = VoteState::new_powerup(expires_at, seed, options, team_id.to_string());
    game.flower_battle_votes.insert(team_id.to_string(), vote);

    emit_powerup_offered(io, game_id, team_id, &offer);
    true
}

fn generate_offers_after_growth(
    io: &SocketIo,
    game: &mut Game,
    game_id: &str,
    autumn_reward_teams: &[String],
) {
    if game.flower_battle_effects.victory_resolved {
        return;
    }
    let q_idx = game.engine.current_question_index as i32;
    let now = get_now_ms() as i64;
    // Deadline source (L-06 contract): wall clock at offer creation + vote window.
    // Seed remains (gameId, teamId, questionIndex) only — no clock in seed.
    let expires_at = now + POWERUP_VOTE_TIMEOUT_MS;

    let team_ids: Vec<String> = game.flower_battle_sun_points.keys().cloned().collect();
    let has_multiple_teams = {
        let mut teams = std::collections::BTreeSet::new();
        for p in &game.engine.players {
            if let Some(ref t) = p.team_id {
                let tt = t.trim();
                if !tt.is_empty() {
                    teams.insert(tt.to_string());
                }
            }
        }
        teams.len() >= 2
    };

    for team_id in team_ids {
        let sun = *game.flower_battle_sun_points.get(&team_id).unwrap_or(&0);
        if !should_trigger_offer(sun) {
            continue;
        }
        let (triggered, remaining) = consume_and_excess(sun);
        if !triggered {
            continue;
        }
        game.flower_battle_sun_points
            .insert(team_id.clone(), remaining);
        let _ = offer_and_open_vote(
            io,
            game,
            game_id,
            &team_id,
            q_idx,
            expires_at,
            has_multiple_teams,
        );
    }

    for team_id in autumn_reward_teams {
        let _ = offer_and_open_vote(
            io,
            game,
            game_id,
            team_id,
            q_idx,
            expires_at,
            has_multiple_teams,
        );
    }
}

/// Idempotent finish: delegates to `finish_and_broadcast` which owns the gate.
pub async fn finish_once(
    io: &SocketIo,
    game_ref: &Arc<Mutex<Game>>,
    game_id: &str,
    db_pool: &Option<sqlx::PgPool>,
) {
    super::finish_and_broadcast(io, game_ref, game_id, db_pool).await;
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::socket::lifecycle::flower_battle_emit::build_player_status;
    use razzoozle_protocol::experience::FlowerBattleEffect;
    use razzoozle_protocol::game::ExperienceMode;
    use razzoozle_protocol::player::Player;
    use razzoozle_protocol::quizz::{Question, QuestionType, Quizz};
    use razzoozle_protocol::status::ScoringMode;

    fn make_io() -> SocketIo {
        let (_layer, io) = SocketIo::builder().build_layer();
        // Room emits need the default namespace (main.rs / lifecycle tests).
        io.ns("/", |_socket: socketioxide::extract::SocketRef| {});
        io
    }

    fn flb_game() -> Game {
        let mut game = Game::new(
            "flb-win".into(),
            "ABCD".into(),
            "manager".into(),
            "quiz".into(),
            Quizz {
                subject: "FlowerBattle".into(),
                questions: vec![],
                archived: None,
                theme_id: None,
            },
        );
        game.selected_modes.experience_mode = Some(ExperienceMode::FlowerBattle);
        game
    }

    /// Minimal scored single-choice question (solution index 0), 10s window.
    fn choice_question() -> Question {
        Question {
            question: "Test?".to_string(),
            r#type: Some(QuestionType::Choice),
            media: None,
            answers: None,
            solutions: Some(vec![0]),
            min: None,
            max: None,
            correct: None,
            step: None,
            unit: None,
            chunks: None,
            cooldown: 1,
            time: 10,
            practice: None,
            bonus: None,
            submitted_by: None,
            accepted_answers: None,
            match_mode: None,
            tolerance: None,
            decimals: None,
            sentence: None,
            tokens: None,
            pos_set: None,
            disabled_tokens: None,
            items: None,
            correct_order: None,
            segments: None,
            slots: None,
            left_items: None,
            hotspots: None,
        }
    }

    fn mk_player(socket_id: &str, client_id: &str, team_id: &str, points: i32) -> Player {
        Player {
            id: socket_id.into(),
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

    /// Stage-10 multi-team finish with unequal engine scores → sole max-score winner.
    ///
    /// `game.players` is deliberately stale/inverted so ranking must read
    /// `game.engine.players` (reveal awards points only on the engine list).
    #[tokio::test]
    async fn after_reveal_unequal_engine_scores_single_winner() {
        let io = make_io();
        let mut game = flb_game();
        game.flower_battle_effects.set_stage("blue", 10);
        game.flower_battle_effects.set_stage("red", 10);
        game.flower_battle_effects.set_stage("green", 7);

        // Authoritative scores (engine): blue wins on points among stage-10 teams.
        game.engine.players = vec![
            mk_player("s-blue", "c-blue", "blue", 120),
            mk_player("s-red", "c-red", "red", 40),
            mk_player("s-green", "c-green", "green", 999), // not at stage 10
        ];
        // Stale lobby mirror: would wrongly pick red if used for ranking.
        game.players = vec![
            mk_player("s-blue", "c-blue", "blue", 0),
            mk_player("s-red", "c-red", "red", 500),
            mk_player("s-green", "c-green", "green", 999),
        ];

        let game_id = game.game_id.clone();
        let game_ref = Arc::new(Mutex::new(game));

        let early = after_reveal_tick(&io, &game_ref, &game_id, &None).await;
        assert!(early, "stage-10 finish must short-circuit lifecycle");

        let game = game_ref.lock().unwrap();
        assert!(game.flower_battle_effects.victory_resolved);
        assert_eq!(game.engine.phase, GamePhase::Finished);
        assert_eq!(
            game.flower_battle_winner_team_ids.as_deref(),
            Some(vec!["blue".to_string()].as_slice()),
            "only max-score stage-10 team wins"
        );

        let blue = build_player_status(
            &game_id,
            &game,
            &mk_player("s-blue", "c-blue", "blue", 120),
            0,
        );
        let red = build_player_status(&game_id, &game, &mk_player("s-red", "c-red", "red", 40), 0);
        let green = build_player_status(
            &game_id,
            &game,
            &mk_player("s-green", "c-green", "green", 999),
            0,
        );
        assert!(blue.is_winner, "blue is sole winner");
        assert!(!red.is_winner, "red at stage 10 but lower score");
        assert!(!green.is_winner, "green not at stage 10");
        assert_eq!(blue.winner_team_ids, vec!["blue"]);
        assert_eq!(red.winner_team_ids, vec!["blue"]);
    }

    /// Equal engine scores among stage-10 teams → shared winners (lexicographic wire order).
    #[tokio::test]
    async fn after_reveal_equal_engine_scores_shared_winners() {
        let io = make_io();
        let mut game = flb_game();
        game.flower_battle_effects.set_stage("blue", 10);
        game.flower_battle_effects.set_stage("red", 10);
        game.flower_battle_effects.set_stage("green", 3);

        game.engine.players = vec![
            mk_player("s-blue", "c-blue", "blue", 80),
            mk_player("s-red", "c-red", "red", 80),
            mk_player("s-green", "c-green", "green", 500),
        ];
        // Stale zeros on the lobby list must not force a wrong sole winner.
        game.players = vec![
            mk_player("s-blue", "c-blue", "blue", 0),
            mk_player("s-red", "c-red", "red", 0),
            mk_player("s-green", "c-green", "green", 0),
        ];

        let game_id = game.game_id.clone();
        let game_ref = Arc::new(Mutex::new(game));

        let early = after_reveal_tick(&io, &game_ref, &game_id, &None).await;
        assert!(early);

        let game = game_ref.lock().unwrap();
        assert!(game.flower_battle_effects.victory_resolved);
        assert_eq!(
            game.flower_battle_winner_team_ids.as_deref(),
            Some(vec!["blue".to_string(), "red".to_string()].as_slice()),
            "equal top scores among stage-10 teams share the win"
        );

        let blue = build_player_status(
            &game_id,
            &game,
            &mk_player("s-blue", "c-blue", "blue", 80),
            0,
        );
        let red = build_player_status(&game_id, &game, &mk_player("s-red", "c-red", "red", 80), 0);
        let green = build_player_status(
            &game_id,
            &game,
            &mk_player("s-green", "c-green", "green", 500),
            0,
        );
        assert!(blue.is_winner);
        assert!(red.is_winner);
        assert!(!green.is_winner);
        assert_eq!(blue.winner_team_ids, vec!["blue", "red"]);
    }

    /// WP-FLB-locust acceptance: a team hit by locust swarm earns points from a
    /// correct answer exactly like anyone else (real `engine.reveal()` scoring),
    /// but its plant gets zero growth for that question while an unblocked team
    /// still grows — proving growth application never touches points.
    #[tokio::test]
    async fn locust_swarm_blocks_growth_but_not_points_on_correct_answer() {
        let mut game = flb_game();
        game.engine.quiz.questions = vec![choice_question()];
        game.engine.players = vec![
            mk_player("s-blue", "c-blue", "blue", 0),
            mk_player("s-red", "c-red", "red", 0),
        ];
        game.players = game.engine.players.clone();

        game.engine.start().unwrap();
        game.engine.show_question(0).unwrap();
        game.engine.open_answers().unwrap();
        game.engine
            .record_answer("c-blue", Some(0), None, None)
            .unwrap();
        game.engine
            .record_answer("c-red", Some(0), None, None)
            .unwrap();
        game.engine.reveal(ScoringMode::Speed).unwrap();

        // Locust swarm lands on blue's plant for this question.
        game.flower_battle_effects
            .push_effect("blue", FlowerBattleEffect::locust_swarm("red", 0));

        let blue_points_before = game
            .engine
            .players
            .iter()
            .find(|p| p.client_id == "c-blue")
            .unwrap()
            .points;
        assert!(
            blue_points_before > 0,
            "reveal must award points for a correct answer"
        );

        apply_growth_from_answers(&mut game);

        assert_eq!(
            game.flower_battle_effects.stage_of("blue"),
            0,
            "locust swarm blocks the blocked team's growth for this question"
        );
        assert!(
            game.flower_battle_effects.stage_of("red") > 0,
            "an unblocked team still grows from the same correct answer"
        );

        let blue_points_after = game
            .engine
            .players
            .iter()
            .find(|p| p.client_id == "c-blue")
            .unwrap()
            .points;
        assert_eq!(
            blue_points_after, blue_points_before,
            "growth application never mutates points"
        );
        assert!(
            !game
                .flower_battle_effects
                .effects_for("blue")
                .iter()
                .any(|e| e.is_locust_swarm()),
            "locust swarm is consumed after the question it blocked"
        );
    }

    #[test]
    fn apply_growth_from_answers_advances_season_state() {
        let mut game = flb_game();
        game.season_state.mode = SeasonMode::Balanced;
        game.season_state.schedule = razzoozle_engine::flower_battle::compute_season_schedule(8);
        game.engine.players = vec![mk_player("s-blue", "c-blue", "blue", 0)];
        game.engine.quiz.questions = (0..8).map(|_| choice_question()).collect();

        let cases = [
            (
                0u32,
                razzoozle_engine::flower_battle::SeasonKind::Spring,
                1u32,
            ),
            (
                2u32,
                razzoozle_engine::flower_battle::SeasonKind::Summer,
                3u32,
            ),
            (
                4u32,
                razzoozle_engine::flower_battle::SeasonKind::Autumn,
                5u32,
            ),
            (
                6u32,
                razzoozle_engine::flower_battle::SeasonKind::Winter,
                7u32,
            ),
        ];

        for (idx, expected_season, expected_ordinal) in cases {
            game.engine.current_question_index = idx as usize;
            apply_growth_from_answers(&mut game);

            assert_eq!(game.season_state.current, expected_season);
            assert_eq!(
                game.season_state.completed_eligible_scored_round_ordinal,
                expected_ordinal
            );
        }
    }

    #[tokio::test]
    async fn autumn_growth_grants_a_reward_offer_to_the_team() {
        let io = make_io();
        let mut game = flb_game();
        game.season_state.mode = SeasonMode::Balanced;
        game.season_state.schedule = razzoozle_engine::flower_battle::SeasonSchedule {
            rounds_per_season: [0, 2, 1, 0],
            total_scored_rounds: 3,
        };
        game.engine.quiz.questions = vec![choice_question(), choice_question(), choice_question()];
        game.engine.players = vec![
            mk_player("s-blue", "c-blue", "blue", 0),
            mk_player("s-red", "c-red", "red", 0),
        ];
        game.players = game.engine.players.clone();

        game.engine.start().unwrap();
        game.engine.show_question(2).unwrap();
        game.engine.open_answers().unwrap();
        game.engine
            .record_answer("c-blue", Some(0), None, None)
            .unwrap();
        game.engine
            .record_answer("c-red", Some(0), None, None)
            .unwrap();
        game.engine.reveal(ScoringMode::Speed).unwrap();

        let game_id = game.game_id.clone();
        let game_ref = Arc::new(Mutex::new(game));

        let first = after_reveal_tick(&io, &game_ref, &game_id, &None).await;
        assert!(!first);

        let (
            blue_offer_key,
            red_offer_key,
            blue_offer_before,
            red_offer_before,
            autumn_offer_count,
        ) = {
            let game = game_ref.lock().unwrap();
            // This is the last scored round (idx 2 of 3 total) — Finale fires
            // after growth, transitioning away from Autumn. The Autumn reward
            // grant is checked inside apply_question_growth BEFORE the Finale
            // transition, so autumn_offer_granted is still populated correctly.
            assert_eq!(
                game.season_state.current,
                razzoozle_engine::flower_battle::SeasonKind::Finale
            );
            assert!(game.season_state.autumn_offer_granted.contains("blue"));
            assert!(game.season_state.autumn_offer_granted.contains("red"));

            let blue_offer_key = (game_id.clone(), "blue".to_string(), 2);
            let red_offer_key = (game_id.clone(), "red".to_string(), 2);
            let blue_offer_before = game
                .flower_battle_offers
                .get(&blue_offer_key)
                .expect("blue autumn reward should generate an offer")
                .id
                .clone();
            let red_offer_before = game
                .flower_battle_offers
                .get(&red_offer_key)
                .expect("red autumn reward should generate an offer")
                .id
                .clone();
            assert!(game.flower_battle_votes.contains_key("blue"));
            assert!(game.flower_battle_votes.contains_key("red"));
            let autumn_offer_count = game.flower_battle_offers.len();

            (
                blue_offer_key,
                red_offer_key,
                blue_offer_before,
                red_offer_before,
                autumn_offer_count,
            )
        };

        let second = after_reveal_tick(&io, &game_ref, &game_id, &None).await;
        assert!(!second);

        let game = game_ref.lock().unwrap();
        assert_eq!(game.flower_battle_offers.len(), autumn_offer_count);
        assert_eq!(
            game.flower_battle_offers.get(&blue_offer_key).unwrap().id,
            blue_offer_before
        );
        assert_eq!(
            game.flower_battle_offers.get(&red_offer_key).unwrap().id,
            red_offer_before
        );
    }

    /// WP-FLB-powerup-vote-regression pin (Season Off, default state): a team
    /// that crosses the sun-point threshold, gets its powerup vote resolved
    /// (mirroring what `resolve_votes_before_reveal` does before the next
    /// reveal), and then crosses the threshold again on a later question must
    /// receive a SECOND, distinct offer + vote. `offer_and_open_vote`'s
    /// anti-clobber guard (`flower_battle_votes.contains_key`) must not
    /// mistake a resolved-but-never-removed map entry for a still-open vote.
    #[tokio::test]
    async fn second_threshold_offer_opens_after_first_vote_resolves() {
        let io = make_io();
        let mut game = flb_game();
        // Season Off (default) + no second team → offer pool is exactly
        // {fertilizer, sunbeam, umbrella_shield} (no target required), so
        // resolving with zero casts always picks one of those three via the
        // deterministic zero-vote default — never blocks on a target window.
        game.engine.current_question_index = 1;
        game.flower_battle_sun_points.insert("blue".to_string(), 3);
        let game_id = game.game_id.clone();
        let game_ref = Arc::new(Mutex::new(game));

        // First threshold crossing (question index 1) opens an offer + vote.
        {
            let mut g = game_ref.lock().unwrap();
            generate_offers_after_growth(&io, &mut g, &game_id, &[]);
        }
        let first_offer_id = {
            let g = game_ref.lock().unwrap();
            assert!(
                g.flower_battle_votes.contains_key("blue"),
                "the first threshold crossing must open a vote"
            );
            g.flower_battle_offers
                .get(&(game_id.clone(), "blue".to_string(), 1))
                .expect("first offer must be created for question index 1")
                .id
                .clone()
        };

        // Resolve the first vote exactly as production does right before the
        // next reveal (zero casts → deterministic default pick). This must
        // leave `flower_battle_votes` empty again — a closed vote has no
        // business staying in the map.
        resolve_votes_before_reveal(&io, &game_ref, &game_id).await;
        {
            let g = game_ref.lock().unwrap();
            assert!(
                !g.flower_battle_votes.contains_key("blue"),
                "a fully resolved vote must be removed, not left dangling"
            );
        }

        // Second threshold crossing (question index 2, sun points re-fill
        // exactly as they would over subsequent scored rounds) must open a
        // SECOND, distinct offer + vote — the resolved-but-previously-not-
        // removed entry from question 1 must not permanently block it.
        {
            let mut g = game_ref.lock().unwrap();
            g.engine.current_question_index = 2;
            g.flower_battle_sun_points.insert("blue".to_string(), 3);
            generate_offers_after_growth(&io, &mut g, &game_id, &[]);
        }

        let g = game_ref.lock().unwrap();
        let second_offer = g
            .flower_battle_offers
            .get(&(game_id.clone(), "blue".to_string(), 2))
            .expect("a resolved first vote must not block a second threshold-crossing offer");
        assert_ne!(
            second_offer.id, first_offer_id,
            "second offer must be a distinct offer for question index 2"
        );
        assert!(
            g.flower_battle_votes.contains_key("blue"),
            "the second threshold crossing must re-open a vote for the team"
        );
    }

    #[tokio::test]
    async fn summer_perfect_team_round_grants_bonus_sun_point() {
        let io = make_io();
        let mut game = flb_game();
        game.season_state.mode = SeasonMode::Balanced;
        game.season_state.schedule = razzoozle_engine::flower_battle::SeasonSchedule {
            rounds_per_season: [0, 1, 0, 0],
            total_scored_rounds: 1,
        };
        game.engine.quiz.questions = vec![choice_question()];
        game.engine.players = vec![
            mk_player("s-blue", "c-blue", "blue", 0),
            mk_player("s-red", "c-red", "red", 0),
        ];
        game.players = game.engine.players.clone();

        game.engine.start().unwrap();
        game.engine.show_question(0).unwrap();
        game.engine.open_answers().unwrap();
        // Blue answers correctly (perfect team round); red never answers at all.
        game.engine
            .record_answer("c-blue", Some(0), None, None)
            .unwrap();
        game.engine.reveal(ScoringMode::Speed).unwrap();

        let game_id = game.game_id.clone();
        let game_ref = Arc::new(Mutex::new(game));

        after_reveal_tick(&io, &game_ref, &game_id, &None).await;

        let game = game_ref.lock().unwrap();
        // The only scored round was Summer — but it is also the LAST round,
        // so apply_finale_dormant_growth fires after the Summer bonus and
        // transitions to Finale. The Summer bonus check inside
        // apply_question_growth already ran before the finale transition.
        assert_eq!(
            game.season_state.current,
            razzoozle_engine::flower_battle::SeasonKind::Finale
        );
        let blue_points = *game.flower_battle_sun_points.get("blue").unwrap_or(&0);
        let base_growth = razzoozle_engine::flower_battle::ratio_to_base_growth(1.0);
        let expected_base_sun =
            razzoozle_engine::flower_battle::base_growth_to_sunpoints(base_growth);
        // Base sun points from base_growth PLUS the +1 Summer perfect-round bonus
        // lands exactly on the pre-existing offer threshold (2 base + 1 bonus ==
        // 3). `generate_offers_after_growth` runs later in this SAME
        // `after_reveal_tick` call and immediately consumes a threshold crossing
        // into an offer + vote, so the post-tick counter reads 0, not 3 — assert
        // the crossing via the triggered vote instead of the raw (already
        // consumed) counter.
        let bonus_total = expected_base_sun + 1;
        assert!(
            should_trigger_offer(bonus_total),
            "test assumption: base growth + Summer bonus must reach the offer threshold"
        );
        assert!(
            game.flower_battle_votes.contains_key("blue"),
            "reaching the threshold must have opened a powerup vote"
        );
        assert_eq!(
            blue_points, 0,
            "threshold crossing consumes sun points to 0"
        );
        // Red never answered -> eligible but not perfect -> no bonus, no base sun.
        assert_eq!(*game.flower_battle_sun_points.get("red").unwrap_or(&0), 0);
    }

    #[tokio::test]
    async fn finale_applies_dormant_growth_from_full_winter_cycle() {
        let io = make_io();
        let mut game = flb_game();
        game.season_state.mode = SeasonMode::Balanced;
        game.season_state.schedule = razzoozle_engine::flower_battle::SeasonSchedule {
            rounds_per_season: [0, 0, 0, 1],
            total_scored_rounds: 1,
        };
        game.engine.quiz.questions = vec![choice_question()];
        game.engine.players = vec![mk_player("s-blue", "c-blue", "blue", 0)];
        game.players = game.engine.players.clone();

        game.engine.start().unwrap();
        game.engine.show_question(0).unwrap();
        game.engine.open_answers().unwrap();
        game.engine
            .record_answer("c-blue", Some(0), None, None)
            .unwrap();
        game.engine.reveal(ScoringMode::Speed).unwrap();

        let game_id = game.game_id.clone();
        let game_ref = Arc::new(Mutex::new(game));

        after_reveal_tick(&io, &game_ref, &game_id, &None).await;

        let game = game_ref.lock().unwrap();
        // Single Winter round, correct fast answer, no sunbeam -> suppressed once.
        assert_eq!(*game.season_state.dormant_growth.get("blue").unwrap(), 1);
        // Last (and only) scored round -> Finale fires in the same tick.
        assert_eq!(
            game.season_state.current,
            razzoozle_engine::flower_battle::SeasonKind::Finale
        );
        assert!(game.season_state.finale_dormant_applied);
    }

    /// WP #1369: game must continue past stage 10 when EARLY_FINISH_ENABLED is false.
    /// With early finish disabled, reaching max stage doesn't end the game;
    /// only the final question does. This test will FAIL if EARLY_FINISH_ENABLED is true,
    /// proving the constant controls the behavior.
    #[tokio::test]
    async fn wp1369_no_early_finish_with_final_question_check() {
        let io = make_io();
        let mut game = flb_game();

        // Set up quiz with 2 questions. We're answering Q0 first.
        game.engine.quiz.questions = vec![choice_question(), choice_question()];
        game.engine.players = vec![
            mk_player("s-blue", "c-blue", "blue", 0),
            mk_player("s-red", "c-red", "red", 0),
        ];
        game.players = game.engine.players.clone();

        // Start game and show first question.
        game.engine.start().unwrap();
        game.engine.show_question(0).unwrap();
        game.engine.open_answers().unwrap();

        // Both players answer correctly on Q0.
        game.engine
            .record_answer("c-blue", Some(0), None, None)
            .unwrap();
        game.engine
            .record_answer("c-red", Some(0), None, None)
            .unwrap();
        game.engine.reveal(ScoringMode::Speed).unwrap();

        // Manually set stage 10 so check_mode_outcome will return Completed.
        game.flower_battle_effects.set_stage("blue", 10);
        game.flower_battle_effects.set_stage("red", 10);

        // Ensure current_question_index is 0 (first question, not last).
        // There are 2 questions (indices 0, 1), so Q0 is NOT the last.
        assert_eq!(game.engine.current_question_index, 0, "should be on first question");

        let game_id = game.game_id.clone();
        let game_ref = Arc::new(Mutex::new(game));

        // Call after_reveal_tick. With EARLY_FINISH_ENABLED=false and not on last question,
        // the game should NOT finish early.
        let did_finish_early = after_reveal_tick(&io, &game_ref, &game_id, &None).await;

        let game = game_ref.lock().unwrap();

        // PROOF: game did NOT finish early because we're not on the final question.
        assert!(
            !did_finish_early,
            "game must NOT finish early when stage 10 is reached but final question not answered"
        );
        assert!(
            !game.flower_battle_effects.victory_resolved,
            "victory_resolved must be false while questions remain"
        );
        assert_ne!(
            game.engine.phase,
            GamePhase::Finished,
            "phase must not be Finished when questions remain"
        );
    }

    /// WP #1369: game MUST finish when final question reaches stage 10.
    /// Once all questions are answered AND stage 10 is reached, the game ends.
    #[tokio::test]
    async fn wp1369_finish_on_final_question_at_stage10() {
        let io = make_io();
        let mut game = flb_game();

        // Set up quiz with 2 questions.
        game.engine.quiz.questions = vec![choice_question(), choice_question()];
        game.engine.players = vec![
            mk_player("s-blue", "c-blue", "blue", 0),
            mk_player("s-red", "c-red", "red", 0),
        ];
        game.players = game.engine.players.clone();

        // Start the game and answer first question.
        game.engine.start().unwrap();
        game.engine.show_question(0).unwrap();
        game.engine.open_answers().unwrap();
        game.engine
            .record_answer("c-blue", Some(0), None, None)
            .unwrap();
        game.engine
            .record_answer("c-red", Some(0), None, None)
            .unwrap();
        game.engine.reveal(ScoringMode::Speed).unwrap();

        // Manually move to second (final) question by setting current_question_index.
        // This simulates the game's natural progression without calling show_question twice.
        // current_question_index advances after reveal() processes Q0.
        game.engine.current_question_index = 1;

        // Record answers for the final question.
        game.engine.current_answers.clear();
        game.engine
            .record_answer("c-blue", Some(0), None, None)
            .unwrap();
        game.engine
            .record_answer("c-red", Some(0), None, None)
            .unwrap();

        // Set stage 10 (victory condition).
        game.flower_battle_effects.set_stage("blue", 10);
        game.flower_battle_effects.set_stage("red", 10);

        // Confirm we're on the final question (index 1 out of 2 questions).
        assert_eq!(game.engine.current_question_index, 1, "should be on final question");
        assert_eq!(game.engine.quiz.questions.len(), 2, "should have 2 questions total");

        let game_id = game.game_id.clone();
        let game_ref = Arc::new(Mutex::new(game));

        // Call after_reveal_tick. On the final question with stage 10, game MUST finish.
        let did_finish_early = after_reveal_tick(&io, &game_ref, &game_id, &None).await;

        let game = game_ref.lock().unwrap();

        // PROOF: game finished because it's the final question and stage 10 is reached.
        assert!(
            did_finish_early,
            "game MUST finish when final question is answered at stage 10"
        );
        assert!(
            game.flower_battle_effects.victory_resolved,
            "victory_resolved must be true on final question"
        );
        assert_eq!(
            game.engine.phase,
            GamePhase::Finished,
            "phase must be Finished on final question at stage 10"
        );
    }

}
