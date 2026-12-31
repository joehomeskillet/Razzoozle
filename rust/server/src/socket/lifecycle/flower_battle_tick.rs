//! FlowerBattle lifecycle tick (WP #933) — votes, scoring and offers.
//!
//! # Order (binding)
//! 1. **Before reveal:** `VoteState::evaluate_at` → apply selected power-ups
//!    (all five [`VotingResult`] arms). No new offers after victory starts.
//! 2. **Reveal** (caller: `perform_reveal_and_broadcast`).
//! 3. **After reveal:** apply growth and sun points, and open offers if another
//!    question follows. Stage 10 caps growth. The last reveal leads to the finale.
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
    apply_growth_pipeline, apply_question_growth, base_growth_to_sunpoints, consume_and_excess,
    existing_offer_or_create, is_eligible_for_team, is_finale_night, mark_victory_resolved,
    offer_seed, parse_offer_options, rank_teams, ratio_to_base_growth, season_for_index,
    team_round_ratio, time_factor, winner_team_ids, OfferTargets, PlayerRoundContribution,
    SeasonKind, SeasonMode, VoteState, POWERUP_VOTE_TIMEOUT_MS,
};
use razzoozle_engine::team_vote::compute_team_standings;
use razzoozle_protocol::status::{ScoringMode, TeamStanding};
use socketioxide::SocketIo;
use tracing::warn;

use super::flower_battle_emit::{
    emit_flb_snapshot, emit_player_statuses, emit_powerup_offered, emit_round_resolved,
    is_flower_battle,
};
use super::flower_battle_votes_tick::has_legal_target;

// Vote resolve lives in flower_battle_votes_tick (L-03/L-04).
pub use super::flower_battle_votes_tick::resolve_votes_before_reveal;
pub(crate) fn final_team_standings(game: &Game) -> Vec<TeamStanding> {
    rank_teams(
        &game.flower_battle_effects,
        compute_team_standings(&game.engine.players),
    )
}

pub(crate) fn resolve_winners(game: &mut Game, standings: &[TeamStanding]) {
    game.flower_battle_winner_team_ids = Some(winner_team_ids(standings));
    mark_victory_resolved(&mut game.flower_battle_effects);
}

/// Apply growth and offers under the round reveal lock.
pub(crate) fn apply_reveal_tick(io: &SocketIo, game: &mut Game, game_id: &str) {
    if !is_flower_battle(game)
        || game.flower_battle_effects.victory_resolved
        || game.finish_broadcast_done
    {
        return;
    }

    let autumn_reward_teams = apply_growth_from_answers(game);
    emit_round_resolved(io, game_id, game);
    emit_flb_snapshot(io, game_id, game);

    // The last reveal needs its own dwell. No vote can be used after it.
    if game.flower_battle_settings.powerups_enabled
        && game.engine.current_question_index + 1 < game.engine.quiz.questions.len()
    {
        generate_offers_after_growth(io, game, game_id, &autumn_reward_teams);
        emit_flb_snapshot(io, game_id, game);
    }
    // Emit only after the full outcome mutation, including sun and effects.
    emit_player_statuses(io, game_id, game);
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
    }

    let mut autumn_reward_teams = Vec::new();

    let q_idx = game.engine.current_question_index as i32;
    let question = game
        .engine
        .quiz
        .questions
        .get(game.engine.current_question_index);
    let q_time = question.map_or(10, |q| game.engine.scoring_seconds(q.time));

    let tempo_counts =
        game.selected_modes.time_limit_enabled() && game.engine.scoring_mode == ScoringMode::Speed;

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
        // At exactly 90% correct, even a tiny time penalty costs a growth stage.
        // Without a time limit, or if only correctness counts, there is none.
        let response_time_ms = if tempo_counts {
            answer.map_or(i64::from(q_time) * 1000, |a| a.response_time_ms)
        } else {
            0
        };
        contributions.push(PlayerRoundContribution {
            is_bot: player.is_bot == Some(true),
            connected: match &game.window_participants {
                Some(participants) => participants.contains(&player.client_id),
                None => player.connected,
            },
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
        if _round.autumn_reward_eligible && game.flower_battle_settings.powerups_enabled {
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
        if !game.flower_battle_settings.powerups_enabled {
            continue;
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

    // Only now, so that the growth above counted the weather on the screen (SDD §5
    // step 10). It also runs before the finale, which changes the season it draws for.
    if game.season_state.mode != SeasonMode::Off {
        advance_season_weather(
            &mut game.season_state,
            game.flower_battle_seed,
            game.engine.current_question_index as u32,
            game.flower_battle_settings.acid_rain_enabled,
        );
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
) -> bool {
    if game.flower_battle_votes.contains_key(team_id) {
        return false;
    }

    // The target vote before the next reveal asks the same rule. Attacks only land
    // after it opened, so what is legal now is still legal then.
    let targets = if !has_legal_target(game, team_id) {
        OfferTargets::NoOpponent
    } else if game.flower_battle_settings.acid_rain_enabled {
        OfferTargets::Opponents
    } else {
        OfferTargets::OpponentsWithoutAcidRain
    };

    let active = game.flower_battle_effects.effects_for(team_id).to_vec();
    let offer = match existing_offer_or_create(
        &mut game.flower_battle_offers,
        game_id,
        team_id,
        q_idx,
        &active,
        expires_at,
        targets,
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
    let mut vote = VoteState::new_powerup(expires_at, seed, options, team_id.to_string());
    vote.offer_id = offer.id.clone();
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
    let threshold = game.flower_battle_settings.powerup_threshold();

    for team_id in team_ids {
        let sun = *game.flower_battle_sun_points.get(&team_id).unwrap_or(&0);
        let (triggered, remaining) = consume_and_excess(sun, threshold);
        if !triggered {
            continue;
        }
        game.flower_battle_sun_points
            .insert(team_id.clone(), remaining);
        let _ = offer_and_open_vote(io, game, game_id, &team_id, q_idx, expires_at);
    }

    for team_id in autumn_reward_teams {
        let _ = offer_and_open_vote(io, game, game_id, team_id, q_idx, expires_at);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::socket::lifecycle::flower_battle_emit::build_player_status;
    use razzoozle_engine::state::GamePhase;
    use razzoozle_protocol::experience::FlowerBattleEffect;
    use razzoozle_protocol::game::ExperienceMode;
    use razzoozle_protocol::player::Player;
    use razzoozle_protocol::quizz::{Question, QuestionType, Quizz};
    use std::sync::{Arc, Mutex};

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
                cover: None,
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
            precision: None,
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
            hotspot_space: None,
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

    fn r94l_game(settings: Option<serde_json::Value>) -> Game {
        use crate::state::snapshot::{game_from_snapshot, game_to_snapshot};

        let mut game = flb_game();
        game.engine.quiz.questions = vec![choice_question(), choice_question()];
        let mut snapshot = game_to_snapshot(&game);
        snapshot
            .as_object_mut()
            .unwrap()
            .remove("flowerBattleSettings");
        if let Some(settings) = settings {
            snapshot["flowerBattleSettings"] = settings;
        }
        let mut game = game_from_snapshot(&snapshot).expect("restore lobby");
        game.engine.players = vec![
            mk_player("s-blue", "c-blue", "blue", 0),
            mk_player("s-red", "c-red", "red", 0),
        ];
        game.players = game.engine.players.clone();
        game.window_participants = None;
        game
    }

    fn r94l_reveal(game: &mut Game) {
        game.engine.start().unwrap();
        game.engine.show_question(0).unwrap();
        game.engine.open_answers().unwrap();
        game.engine
            .record_answer("c-blue", Some(0), None, None)
            .unwrap();
        game.engine.reveal(ScoringMode::Speed).unwrap();
        let game_id = game.game_id.clone();
        apply_reveal_tick(&make_io(), game, &game_id);
    }

    #[test]
    fn r94l_powerups_off_grows_without_sun_points_or_votes() {
        let mut game = r94l_game(Some(serde_json::json!({"powerupsEnabled": false})));
        game.season_state.mode = SeasonMode::Balanced;
        game.season_state.schedule.rounds_per_season = [0, 0, 2, 0];
        r94l_reveal(&mut game);
        assert!(game.flower_battle_effects.stage_of("blue") > 0);
        assert!(game.flower_battle_sun_points.is_empty());
        assert!(game.flower_battle_offers.is_empty());
        assert!(game.flower_battle_votes.is_empty());
        assert!(super::super::vote_time_left(
            &game,
            razzoozle_engine::flower_battle::VoteKind::Powerup
        )
        .is_none());
        assert_eq!(game.engine.phase, GamePhase::ShowResult);
    }

    #[test]
    fn r94l_acid_rain_off_preserves_three_options_and_filters_season_weather() {
        use razzoozle_engine::flower_battle::{WeatherKind, OPTION_ACID_RAIN};

        let mut game = r94l_game(Some(serde_json::json!({"acidRainEnabled": false})));
        game.flower_battle_sun_points.insert("blue".into(), 3);
        game.season_state.mode = SeasonMode::Balanced;
        game.season_state.schedule.rounds_per_season = [2, 0, 0, 0];
        game.season_state.announced_weather = Some(WeatherKind::AcidRain);
        r94l_reveal(&mut game);

        let vote = &game.flower_battle_votes["blue"];
        assert!(!vote.candidates.iter().any(|id| id == OPTION_ACID_RAIN));
        assert_eq!(
            vote.candidates
                .iter()
                .collect::<std::collections::BTreeSet<_>>()
                .len(),
            3
        );
        assert_ne!(
            game.season_state.active_weather.map(|weather| weather.kind),
            Some(WeatherKind::AcidRain)
        );
        assert_ne!(
            game.season_state.announced_weather,
            Some(WeatherKind::AcidRain)
        );
    }

    #[test]
    fn r94l_threshold_and_old_snapshot_default_control_the_first_offer() {
        for (settings, initial_sun, remaining, offered) in [
            (Some(serde_json::json!({"powerupThreshold": 1})), 0, 1, true),
            (
                Some(serde_json::json!({"powerupThreshold": 5})),
                2,
                4,
                false,
            ),
            (Some(serde_json::json!({"powerupThreshold": 5})), 3, 0, true),
            (None, 1, 0, true),
        ] {
            let mut game = r94l_game(settings);
            game.flower_battle_sun_points
                .insert("blue".into(), initial_sun);
            r94l_reveal(&mut game);
            assert_eq!(game.flower_battle_votes.contains_key("blue"), offered);
            assert_eq!(game.flower_battle_sun_points["blue"], remaining);
        }
    }

    /// Two teams: after its first hit on blue, red has no target left until someone
    /// else attacks blue. Its offers must not hold an attack then.
    #[test]
    fn an_offer_holds_an_attack_only_with_a_legal_target() {
        use razzoozle_engine::flower_battle::{powerup_requires_target, record_attack};

        /// Attacks in 40 offers each for blue and red.
        fn attacks_offered(prepare: impl Fn(&mut Game)) -> [usize; 2] {
            let mut game = r94l_game(None);
            prepare(&mut game);
            let mut attacks = [0, 0];
            for question in 0..40 {
                game.engine.current_question_index = question;
                game.flower_battle_votes.clear();
                game.flower_battle_sun_points = [("blue".into(), 3), ("red".into(), 3)].into();
                generate_offers_after_growth(&make_io(), &mut game, "flb-win", &[]);
                for (count, team) in attacks.iter_mut().zip(["blue", "red"]) {
                    let options = &game.flower_battle_votes[team].candidates;
                    let different: std::collections::BTreeSet<_> = options.iter().collect();
                    assert_eq!(different.len(), 3, "{team} has no real choice: {options:?}");
                    *count += options
                        .iter()
                        .filter(|id| powerup_requires_target(id))
                        .count();
                }
            }
            attacks
        }
        let red_hit_blue = |game: &mut Game| {
            record_attack(&mut game.flower_battle_previous_attacker, "blue", "red")
        };

        let [blue, red] = attacks_offered(red_hit_blue);
        assert!(blue > 0, "blue may still attack red");
        assert_eq!(red, 0);

        // The three options stay different while red holds a shield or a sunbeam.
        for effect in [
            FlowerBattleEffect::umbrella_shield(2),
            FlowerBattleEffect::sunbeam(0),
        ] {
            let [_, red] = attacks_offered(|game| {
                red_hit_blue(game);
                game.flower_battle_effects
                    .push_effect("red", effect.clone());
            });
            assert_eq!(red, 0);
        }

        let [_, red] = attacks_offered(|game| {
            game.flower_battle_effects
                .push_effect("blue", FlowerBattleEffect::acid_rain("green", 0));
        });
        assert_eq!(red, 0, "blue is under attack already");

        let [_, red] = attacks_offered(|game| {
            red_hit_blue(game);
            game.players
                .push(mk_player("s-green", "c-green", "green", 0));
        });
        assert!(red > 0, "green is a legal target");
    }

    #[test]
    fn r94l_snapshot_preserves_settings_and_uses_defaults_when_missing() {
        use crate::state::snapshot::game_to_snapshot;

        let settings = serde_json::json!({
            "powerupsEnabled": false, "acidRainEnabled": false, "powerupThreshold": 5
        });
        let restored = r94l_game(Some(settings.clone()));
        assert_eq!(
            game_to_snapshot(&restored)["flowerBattleSettings"],
            settings
        );
        let legacy = r94l_game(None);
        assert_eq!(
            game_to_snapshot(&legacy)["flowerBattleSettings"],
            serde_json::json!({
                "powerupsEnabled": true, "acidRainEnabled": true, "powerupThreshold": 3
            })
        );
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

        apply_reveal_tick(&io, &mut game_ref.lock().unwrap(), &game_id);
        super::super::finish_and_broadcast(&io, &game_ref, &game_id, None).await;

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

    #[test]
    fn r93a_growth_uses_the_extended_window() {
        let mut game = flb_game();
        game.engine.quiz.questions.push(choice_question());
        game.engine.players = vec![mk_player("socket", "ada", "red", 0)];
        game.engine.start().unwrap();
        game.engine.show_question(0).unwrap();
        game.engine.open_answers().unwrap();
        game.engine.answer_time_adjustment_secs = 20;
        game.engine.set_clock_ms(12_000);
        game.engine
            .record_answer("ada", Some(0), None, None)
            .unwrap();
        game.engine.reveal(ScoringMode::Speed).unwrap();

        apply_growth_from_answers(&mut game);

        assert_eq!(game.flower_battle_effects.stage_of("red"), 2);
    }

    /// «Only correct answers count»: a slow team grows as much as a fast one.
    #[test]
    fn tempo_does_not_change_growth_when_only_accuracy_counts() {
        let stages = |mode: ScoringMode| {
            let mut game = r94l_game(None);
            game.engine.quiz.questions[0].time = 20;
            game.engine.start().unwrap();
            game.engine.show_question(0).unwrap();
            game.engine.open_answers().unwrap();
            for (client_id, clock_ms) in [("c-blue", 3_000), ("c-red", 16_000)] {
                game.engine.set_clock_ms(clock_ms);
                game.engine
                    .record_answer(client_id, Some(0), None, None)
                    .unwrap();
            }
            game.engine.reveal(mode).unwrap();
            apply_growth_from_answers(&mut game);
            ["blue", "red"].map(|team| game.flower_battle_effects.stage_of(team))
        };

        assert_eq!(stages(ScoringMode::Speed), [3, 1]);
        assert_eq!(stages(ScoringMode::Accuracy), [3, 3]);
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

        apply_reveal_tick(&io, &mut game_ref.lock().unwrap(), &game_id);
        super::super::finish_and_broadcast(&io, &game_ref, &game_id, None).await;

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

    #[tokio::test(start_paused = true)]
    async fn growth_counts_the_season_shown_during_the_question() {
        use super::super::open_question;
        use crate::socket::status_emit::build_current_experience_transition;
        use crate::state::snapshot::{
            game_from_snapshot, game_to_snapshot, resume_plan_from_snapshot,
        };
        use crate::state::GameRegistry;
        use razzoozle_protocol::experience::{
            ExperiencePayload, ExperiencePhase, FlowerBattleSeasonKind,
        };

        let displayed_season = |game: &Game| {
            let display = build_current_experience_transition(game, ExperienceMode::FlowerBattle);
            assert_eq!(display.phase, ExperiencePhase::Question);
            let ExperiencePayload::FlowerBattle(payload) = display.payload else {
                panic!("expected the FlowerBattle payload for the projector");
            };
            payload.state.season.current
        };

        for restart in [false, true] {
            let mut game = r94l_game(Some(serde_json::json!({"powerupThreshold": 5})));
            game.engine.quiz.questions = (0..4).map(|_| choice_question()).collect();
            game.season_state.mode = SeasonMode::Balanced;
            game.season_state.schedule =
                razzoozle_engine::flower_battle::compute_season_schedule(4);
            let io = make_io();
            let quiz = game.engine.quiz.clone();
            let mut registry = GameRegistry::new(&None, quiz.clone()).await;
            registry.quizzes.insert("quiz".into(), quiz);
            let (game_id, pin, _) = registry
                .create_game(
                    "manager".into(),
                    Some("quiz".into()),
                    "host".into(),
                    None,
                    false,
                    serde_json::Value::Null,
                    None,
                )
                .unwrap();
            let game_ref = registry.get_game_by_id(&game_id).unwrap();
            let registry = tokio::sync::RwLock::new(registry);
            game.game_id = game_id.clone();
            game.invite_code = pin;
            game.engine.start().unwrap();
            game.engine.show_question(0).unwrap();
            assert_eq!(displayed_season(&game), FlowerBattleSeasonKind::Spring);
            game.engine.open_answers().unwrap();
            game.engine.reveal(ScoringMode::Accuracy).unwrap();
            apply_reveal_tick(&io, &mut game, &game_id);

            game.engine.leaderboard_view().unwrap();
            game.engine.next_or_finish().unwrap();
            let preview = displayed_season(&game);
            *game_ref.lock().unwrap() = game;
            open_question(&io, &registry, &game_ref, &game_id, 1)
                .await
                .unwrap();
            game_ref
                .lock()
                .unwrap()
                .engine
                .record_answer("c-blue", Some(0), None, None)
                .unwrap();
            if restart {
                let snapshot = game_to_snapshot(&game_ref.lock().unwrap());
                let plan = resume_plan_from_snapshot(&snapshot).unwrap();
                let restored = game_from_snapshot(&snapshot).unwrap();
                assert!(restored.interrupted_question.is_some());
                *game_ref.lock().unwrap() = restored;
                open_question(&io, &registry, &game_ref, &game_id, plan.start_index)
                    .await
                    .unwrap();
            }
            let mut game = game_ref.lock().unwrap();
            let answering = displayed_season(&game);
            game.engine.reveal(ScoringMode::Accuracy).unwrap();
            apply_reveal_tick(&io, &mut game, &game_id);

            assert_eq!(game.season_state.current, SeasonKind::Summer);
            assert_eq!(
                game.flower_battle_sun_points["blue"], 3,
                "perfect Summer round: two base sun points and one bonus"
            );
            assert_eq!(
                [preview, answering],
                [FlowerBattleSeasonKind::Summer; 2],
                "restart: {restart}"
            );
        }
    }

    /// The weather on the screen during a question counts for it, also after a
    /// restart in the middle. The next weather moves up only afterwards.
    #[test]
    fn growth_counts_the_weather_shown_during_the_question() {
        use crate::state::snapshot::{game_from_snapshot, game_to_snapshot};
        use razzoozle_engine::flower_battle::{WeatherKind, WeatherState};

        for restart in [false, true] {
            for (shown, stage) in [
                (None, 3),
                (Some(WeatherKind::Thunderstorm), 2),
                (Some(WeatherKind::Rain), 4),
            ] {
                let mut game = r94l_game(None);
                game.season_state.mode = SeasonMode::Balanced;
                game.season_state.schedule.rounds_per_season = [0, 2, 0, 0];
                // The last round of the shown weather, with another one queued.
                game.season_state.active_weather = shown.map(|kind| WeatherState {
                    kind,
                    rounds_remaining: 1,
                    seed: 1,
                });
                game.season_state.announced_weather = Some(match shown {
                    Some(WeatherKind::Rain) => WeatherKind::Thunderstorm,
                    _ => WeatherKind::Rain,
                });
                let next = game.season_state.announced_weather;
                game.engine.start().unwrap();
                game.engine.show_question(0).unwrap();
                game.engine.open_answers().unwrap();
                game.engine
                    .record_answer("c-blue", Some(0), None, None)
                    .unwrap();
                if restart {
                    game = game_from_snapshot(&game_to_snapshot(&game)).unwrap();
                }
                game.engine.reveal(ScoringMode::Speed).unwrap();
                apply_reveal_tick(&make_io(), &mut game, "flb-win");

                assert_eq!(
                    game.flower_battle_effects.stage_of("blue"),
                    stage,
                    "{shown:?}, restart: {restart}"
                );
                let active = game.season_state.active_weather.unwrap();
                assert_eq!((Some(active.kind), active.rounds_remaining), (next, 2));
            }
        }
    }

    #[tokio::test]
    async fn autumn_growth_grants_a_reward_offer_to_the_team() {
        let io = make_io();
        let mut game = flb_game();
        game.season_state.mode = SeasonMode::Balanced;
        game.season_state.schedule = razzoozle_engine::flower_battle::SeasonSchedule {
            rounds_per_season: [0, 2, 1, 1],
            total_scored_rounds: 4,
        };
        game.engine.quiz.questions = vec![choice_question(); 4];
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

        apply_reveal_tick(&io, &mut game_ref.lock().unwrap(), &game_id);

        let (
            blue_offer_key,
            red_offer_key,
            blue_offer_before,
            red_offer_before,
            autumn_offer_count,
        ) = {
            let game = game_ref.lock().unwrap();
            assert_eq!(game.season_state.current, SeasonKind::Autumn);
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

        apply_reveal_tick(&io, &mut game_ref.lock().unwrap(), &game_id);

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
        use crate::socket::status_emit::tests::PollingSocketClient;
        use razzoozle_protocol::constants::flower_battle::POWERUP_OFFERED;

        let (client, io, socket, server) = PollingSocketClient::connect().await;
        let mut game = flb_game();
        // Season Off (default) + no second team → offer pool is exactly
        // {fertilizer, sunbeam, umbrella_shield} (no target required), so
        // resolving with zero casts always picks one of those three via the
        // deterministic zero-vote default — never blocks on a target window.
        game.engine.current_question_index = 1;
        game.flower_battle_sun_points.insert("blue".to_string(), 3);
        let game_id = game.game_id.clone();
        let game_ref = Arc::new(Mutex::new(game));
        socket.join(game_id.clone()).unwrap();

        // First threshold crossing (question index 1) opens an offer + vote.
        {
            let mut g = game_ref.lock().unwrap();
            generate_offers_after_growth(&io, &mut g, &game_id, &[]);
        }
        let events = client.poll_events().await;
        let sent = events
            .iter()
            .find(|(name, payload)| name == POWERUP_OFFERED && payload["teamId"] == "blue")
            .expect("the first offer must be sent to the room");
        let first_offer_id = {
            let g = game_ref.lock().unwrap();
            assert_eq!(
                sent.1["offer"]["id"].as_str(),
                Some(g.flower_battle_votes["blue"].offer_id.as_str()),
                "the first vote must use the offer id sent to clients"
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
        assert_eq!(
            g.flower_battle_votes["blue"].offer_id, second_offer.id,
            "the second threshold crossing must open a vote for the new offer"
        );
        server.abort();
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

        apply_reveal_tick(&io, &mut game_ref.lock().unwrap(), &game_id);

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
        // 3). On the final question there is no next round to use the offer.
        let bonus_total = expected_base_sun + 1;
        assert!(
            razzoozle_engine::flower_battle::should_trigger_offer(
                bonus_total,
                game.flower_battle_settings.powerup_threshold()
            ),
            "test assumption: base growth + Summer bonus must reach the offer threshold"
        );
        assert!(game.flower_battle_votes.is_empty());
        assert!(game.flower_battle_offers.is_empty());
        assert_eq!(blue_points, bonus_total);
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

        apply_reveal_tick(&io, &mut game_ref.lock().unwrap(), &game_id);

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

    #[test]
    fn wp1369_stage_10_keeps_playing_and_opens_votes() {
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

        for team in ["blue", "red"] {
            game.flower_battle_effects.set_stage(team, 9);
            game.flower_battle_sun_points.insert(team.into(), 2);
        }

        let game_id = game.game_id.clone();
        apply_reveal_tick(&io, &mut game, &game_id);
        assert_eq!(game.engine.phase, GamePhase::ShowResult);
        assert!(!game.finish_broadcast_done);
        assert!(!game.flower_battle_effects.victory_resolved);
        assert!(game.flower_battle_winner_team_ids.is_none());
        for team in ["blue", "red"] {
            assert_eq!(game.flower_battle_effects.stage_of(team), 10);
            assert!(game.flower_battle_votes.contains_key(team));
        }
    }

    /// The final question keeps its reveal dwell even when stage 10 is reached.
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

        // Simulate being on the final question by manually setting current_question_index.
        // The game engine would naturally increment this after each question's reveal.
        game.engine.current_question_index = 1; // Second question out of 2, so this is the last one.

        // Both teams have reached the growth cap.
        game.flower_battle_effects.set_stage("blue", 10);
        game.flower_battle_effects.set_stage("red", 10);

        // Confirm we're on the final question (index 1 out of 2 questions).
        assert_eq!(
            game.engine.current_question_index, 1,
            "should be on final question"
        );
        assert_eq!(
            game.engine.quiz.questions.len(),
            2,
            "should have 2 questions total"
        );

        let game_id = game.game_id.clone();
        let game_ref = Arc::new(Mutex::new(game));

        game_ref.lock().unwrap().engine.phase = GamePhase::ShowResult;
        apply_reveal_tick(&io, &mut game_ref.lock().unwrap(), &game_id);
        {
            let game = game_ref.lock().unwrap();
            assert_eq!(game.engine.phase, GamePhase::ShowResult);
            assert!(!game.flower_battle_effects.victory_resolved);
            assert!(game.flower_battle_winner_team_ids.is_none());
            assert!(!game.finish_broadcast_done);
        }
        super::super::finish_and_broadcast(&io, &game_ref, &game_id, None).await;
        let game = game_ref.lock().unwrap();
        assert!(game.finish_broadcast_done);
        assert_eq!(
            game.flower_battle_winner_team_ids.as_ref().unwrap(),
            &["blue", "red"]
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
