use super::*;
use crate::socket::status_emit::broadcast_status_locked;
use razzoozle_protocol::status::WaitData;

const UNTIMED_WIRE_TIME: i32 = 3600;

/// Builds a SELECT_ANSWER payload. `question_start_at_server_ms` is passed
/// separately from `server_now_ms` (rather than always being "now") so this
/// doubles as a resync builder: `manager:adjustTimer` (pacing.rs) re-emits this
/// with a fresh `server_now_ms`/`answer_deadline_at_server_ms` but the SAME,
/// original `question_start_at_server_ms` — clients need the true start moment
/// to keep rendering an accurate elapsed/total, not one that resets every time
/// the host nudges the timer.
pub(crate) fn build_select_answer_data(
    question: &Question,
    total_players: i32,
    server_now_ms: i64,
    question_start_at_server_ms: i64,
    deadline_ms: i64,
    server_seq: Option<i32>,
    display_order: Option<Vec<i32>>,
    shuffled_chunks: Option<Vec<String>>,
    shuffled_items: Option<Vec<razzoozle_protocol::quizz::SequencingItem>>,
) -> SelectAnswerData {
    SelectAnswerData {
        question: question.question.clone(),
        bonus: question.bonus,
        practice: question.practice,
        answers: question.answers.clone(),
        display_order,
        media: question.media.clone(),
        time: question.time,
        time_limit: None,
        total_player: total_players,
        question_type: question
            .r#type
            .as_ref()
            .map(|t| question_type_wire(t).to_string()),
        min: question.min,
        max: question.max,
        step: question.step,
        unit: question.unit.clone(),
        shuffled_chunks,
        shuffled_items,
        server_seq,
        server_now_ms: Some(server_now_ms),
        question_start_at_server_ms: Some(question_start_at_server_ms),
        answer_deadline_at_server_ms: Some(deadline_ms),
        submitted_by: question.submitted_by.clone(),
        sentence: question.sentence.clone(),
        tokens: question.tokens.clone(),
        pos_set: question.pos_set.clone(),
        disabled_tokens: question.disabled_tokens.clone(),
        // Fill-blank / matching: play-time options only (no correctIndex leak).
        segments: question.segments.clone(),
        slot_options: question
            .slots
            .as_ref()
            .map(|slots| slots.iter().map(|s| s.options.clone()).collect()),
        match_items: question.left_items.as_ref().map(|items| {
            items
                .iter()
                .map(|i| razzoozle_protocol::status::MatchItemPlay {
                    label: i.label.clone(),
                    options: i.options.clone(),
                })
                .collect()
        }),
        hotspot_space: question.hotspot_space.clone(),
    }
}

/// SELECT_ANSWER for everyone who can still answer. Confirmed answers stay on
/// the wait screen. A fresh SELECT_ANSWER (or a reconnect envelope that carries
/// one) mounts the question again and restarts its music.
pub(crate) fn broadcast_open_question(
    io: &SocketIo,
    game: &mut Game,
    game_id: &str,
    mut select_data: SelectAnswerData,
) {
    if !game.selected_modes.time_limit_enabled() {
        select_data.time_limit = Some(false);
        select_data.time = UNTIMED_WIRE_TIME;
        select_data.answer_deadline_at_server_ms = None;
    }
    let answered_socket_ids: Vec<String> = game
        .players
        .iter()
        .filter(|player| {
            player.connected
                && player.is_bot != Some(true)
                && (game.has_skipped_current_question(&player.client_id)
                    || game.engine.current_answers.contains_key(&player.client_id))
        })
        .map(|player| player.id.clone())
        .collect();
    broadcast_status_locked(
        io,
        game,
        game_id,
        &GameStatus::SelectAnswer(select_data),
        &answered_socket_ids,
    );
    let wait_status = GameStatus::Wait(WaitData {
        text: "game:waitingForAnswers".to_string(),
        team_mode: None,
        team_assignment: None,
        team_count: game.selected_modes.team_count,
        team_id: None,
        team_roster: None,
    });
    for socket_id in &answered_socket_ids {
        let Ok(sid) = socket_id.parse() else {
            continue;
        };
        if let Some(player_socket) = io.get_socket(sid) {
            player_socket
                .emit(constants::game::STATUS, &wait_status)
                .ok();
        }
    }
}

pub(crate) fn team_standings(game: &Game) -> Option<Vec<razzoozle_protocol::status::TeamStanding>> {
    let enabled = match game.selected_modes.experience_mode {
        Some(ExperienceMode::FlowerBattle | ExperienceMode::PyramidClimb) => true,
        Some(ExperienceMode::DeepSeaEscape) => false,
        None | Some(ExperienceMode::Classic) => game.selected_modes.team_mode == Some(true),
    };
    enabled.then(|| {
        let mut standings =
            razzoozle_engine::team_vote::compute_team_standings(&game.engine.players);
        standings.sort_by(|a, b| {
            b.points
                .cmp(&a.points)
                .then_with(|| a.team_id.cmp(&b.team_id))
        });
        standings
    })
}

pub(super) fn final_standings(game: &Game) -> Vec<razzoozle_protocol::player::Player> {
    let mut standings = game.engine.sorted_leaderboard();
    standings.retain(|player| player.is_bot != Some(true));
    standings
}

pub(crate) fn build_finished_data(
    game: &Game,
    recap_json: Option<serde_json::Value>,
) -> FinishedData {
    FinishedData {
        player_count: None,
        quiz_id: Some(game.quiz_id.clone()),
        study_allowed: None,
        subject: game.engine.quiz.subject.clone(),
        top: final_standings(game),
        rank: None,
        team_standings: if flower_battle_emit::is_flower_battle(game) {
            Some(flower_battle_tick::final_team_standings(game))
        } else {
            team_standings(game)
        },
        recap: recap_json,
        auto_mode: Some(game.auto_mode),
        // W1-M3b: deliver the host-selected end-screen mode to clients.
        end_screen: game.selected_modes.end_screen,
    }
}

pub(crate) fn build_recap_and_questions(
    engine: &razzoozle_engine::state::GameState,
    include_winner_ids: bool,
) -> (Option<serde_json::Value>, serde_json::Value) {
    let recap = engine.build_manager_recap(include_winner_ids);
    let recap_json = if recap.superlatives.is_empty() {
        None
    } else {
        serde_json::to_value(&recap).ok()
    };
    let questions_json =
        serde_json::to_value(&engine.questions_history).unwrap_or_else(|_| serde_json::json!([]));
    (recap_json, questions_json)
}

#[cfg(test)]
mod tests {
    use super::*;
    use razzoozle_protocol::game::ExperienceMode;
    use razzoozle_protocol::quizz::Quizz;
    use razzoozle_protocol::status::TeamStanding;

    fn game_with_mode(mode: ExperienceMode) -> Game {
        let mut game = Game::new(
            format!("finished-{mode:?}"),
            "INV".into(),
            "manager".into(),
            "quiz".into(),
            Quizz {
                subject: "Finale".into(),
                questions: vec![],
                archived: None,
                theme_id: None,
                cover: None,
            },
        );
        game.selected_modes.experience_mode = Some(mode);
        game
    }

    #[test]
    fn e026_live_attribution_survives_a_snapshot() {
        for name in [None, Some("Zoe")] {
            let mut question =
                serde_json::json!({ "question": "Three?", "cooldown": 5, "time": 20 });
            if let Some(name) = name {
                question["submittedBy"] = serde_json::json!(name);
            }
            let mut game = game_with_mode(ExperienceMode::Classic);
            game.engine
                .quiz
                .questions
                .push(serde_json::from_value(question).unwrap());
            let snapshot = crate::state::snapshot::game_to_snapshot(&game);
            let restored = crate::state::snapshot::game_from_snapshot(&snapshot).unwrap();

            let shown = restored.engine.current_show_question_data();
            let answers = build_select_answer_data(
                restored.engine.current_question(),
                1,
                0,
                0,
                20_000,
                None,
                None,
                None,
                None,
            );
            let shown = serde_json::to_value(shown).unwrap();
            let answers = serde_json::to_value(answers).unwrap();
            let expected = name.map(serde_json::Value::from);
            assert_eq!(
                (shown.get("submittedBy"), answers.get("submittedBy")),
                (expected.as_ref(), expected.as_ref())
            );
        }
    }

    fn add_scored_player(game: &mut Game, username: &str, team_id: &str, points: i32) {
        let player_id = format!("socket-{username}");
        let client_id = format!("client-{username}");
        game.add_player(player_id, client_id, username.into(), None)
            .unwrap();
        let player = game.engine.players.last_mut().unwrap();
        player.team_id = Some(team_id.into());
        player.points = points;
    }

    #[test]
    fn r93z_saved_award_uses_the_winners_result_id_when_names_match() {
        let mut game = game_with_mode(ExperienceMode::Classic);
        add_scored_player(&mut game, "Ada", "red", 900);
        add_scored_player(&mut game, "Bea", "blue", 500);
        game.players[1].username = "Ada".into();
        game.engine.players[1].username = "Ada".into();
        game.engine
            .result_player_ids
            .insert("client-Ada".into(), "result-ada".into());
        game.engine
            .result_player_ids
            .insert("client-Bea".into(), "result-bea".into());
        game.engine.recap_stats.insert(
            "client-Bea".into(),
            razzoozle_engine::state::RecapStat {
                username: "Ada".into(),
                fastest_ms: Some(200),
                ..Default::default()
            },
        );

        let snapshot = crate::state::snapshot::game_to_snapshot(&game);
        let restored = crate::state::snapshot::game_from_snapshot(&snapshot).unwrap();
        let result = serde_json::to_value(PendingGameResult::from_game(&restored, None)).unwrap();
        assert_eq!(
            result["players"][0]["username"],
            result["players"][1]["username"]
        );
        assert_eq!(
            result["recap"]["superlatives"][0]["winnerPlayerId"],
            result["players"][1]["playerId"]
        );
        let (live_recap, _) = build_recap_and_questions(&game.engine, false);
        assert!(live_recap.unwrap()["superlatives"][0]
            .get("winnerPlayerId")
            .is_none());
    }

    #[test]
    fn r93a_finale_and_saved_ranking_exclude_simulation_bots() {
        let mut game = game_with_mode(ExperienceMode::Classic);
        add_scored_player(&mut game, "Bot", "red", 900);
        game.players[0].is_bot = Some(true);
        game.engine.players[0].is_bot = Some(true);
        add_scored_player(&mut game, "Ada", "red", 500);
        add_scored_player(&mut game, "Ben", "blue", 500);
        add_scored_player(&mut game, "Cy", "blue", 400);

        let finished = build_finished_data(&game, None);
        let names: Vec<_> = finished.top.iter().map(|p| p.username.as_str()).collect();
        assert_eq!(names, ["Ada", "Ben", "Cy"]);
        let result = serde_json::to_value(PendingGameResult::from_game(&game, None)).unwrap();
        assert_eq!(
            result["players"],
            serde_json::json!([
                {"username": "Ada", "points": 500, "rank": 1},
                {"username": "Ben", "points": 500, "rank": 1},
                {"username": "Cy", "points": 400, "rank": 3},
            ])
        );

        let mut legacy = finished;
        legacy.top = game.engine.sorted_leaderboard();
        let legacy_top = serde_json::to_value(&legacy).unwrap();
        let mut snapshot = crate::state::snapshot::game_to_snapshot(&game);
        snapshot["phase"] = serde_json::json!("FINISHED");
        snapshot["lastManagerStatus"] = serde_json::json!({"name": "FINISHED", "data": legacy_top});
        snapshot["finalResultsProjection"] = serde_json::json!({"displayResults": [
            {"username": "Bot", "points": 900, "rank": 1},
            {"username": "Ada", "points": 500, "rank": 2},
        ]});
        let restored = crate::state::snapshot::game_from_snapshot(&snapshot).unwrap();
        let Some(GameStatus::Finished(restored_status)) = restored.last_manager_game_status()
        else {
            panic!("terminal status must survive restore");
        };
        assert_eq!(restored_status.top[0].username, "Ada");
        assert_eq!(restored_status.top.len(), 3);
        let standings = restored.final_results_projection.unwrap().display_results;
        assert_eq!(standings.len(), 1);
        assert_eq!(standings[0].username, "Ada");
        assert_eq!(standings[0].rank, 1);
    }

    #[test]
    fn flower_battle_ranks_by_growth_only_in_finished_data() {
        let mut game = game_with_mode(ExperienceMode::FlowerBattle);
        add_scored_player(&mut game, "Alice", "red", 400);
        add_scored_player(&mut game, "Bob", "red", 250);
        add_scored_player(&mut game, "Cara", "blue", 100);
        game.flower_battle_effects.set_stage("red", 6);
        game.flower_battle_effects.set_stage("blue", 8);

        assert_eq!(
            serde_json::to_value(team_standings(&game)).unwrap(),
            serde_json::json!([
                {"teamId": "red", "points": 650, "playerCount": 2},
                {"teamId": "blue", "points": 100, "playerCount": 1},
            ])
        );

        let finished = build_finished_data(&game, None);

        assert_eq!(
            finished.team_standings,
            Some(vec![
                TeamStanding {
                    team_id: "blue".into(),
                    points: 100,
                    player_count: 1,
                    growth_stage: Some(8),
                    rank: Some(1),
                },
                TeamStanding {
                    team_id: "red".into(),
                    points: 650,
                    player_count: 2,
                    growth_stage: Some(6),
                    rank: Some(2),
                },
            ])
        );
    }

    #[test]
    fn finished_builder_team_standings_break_point_ties_by_team_id() {
        let mut game = game_with_mode(ExperienceMode::FlowerBattle);
        add_scored_player(&mut game, "Alice", "red", 500);
        add_scored_player(&mut game, "Bob", "blue", 500);

        let finished = build_finished_data(&game, None);

        assert_eq!(
            finished.team_standings,
            Some(vec![
                TeamStanding {
                    team_id: "blue".into(),
                    points: 500,
                    player_count: 1,
                    growth_stage: Some(0),
                    rank: Some(1),
                },
                TeamStanding {
                    team_id: "red".into(),
                    points: 500,
                    player_count: 1,
                    growth_stage: Some(0),
                    rank: Some(1),
                },
            ])
        );
    }

    #[test]
    fn finished_builder_pyramid_uses_authoritative_team_standings() {
        let mut game = game_with_mode(ExperienceMode::PyramidClimb);
        add_scored_player(&mut game, "Alice", "teal", 400);
        add_scored_player(&mut game, "Bob", "teal", 100);
        add_scored_player(&mut game, "Cara", "gold", 600);

        let finished = build_finished_data(&game, None);

        assert_eq!(
            finished.team_standings,
            Some(vec![
                TeamStanding {
                    team_id: "gold".into(),
                    points: 600,
                    player_count: 1,
                    ..TeamStanding::default()
                },
                TeamStanding {
                    team_id: "teal".into(),
                    points: 500,
                    player_count: 2,
                    ..TeamStanding::default()
                },
            ])
        );
    }

    #[test]
    fn fa1_classic_team_mode_uses_engine_standings_only_when_enabled() {
        let mut game = game_with_mode(ExperienceMode::Classic);
        add_scored_player(&mut game, "Ada", "red", 400);
        add_scored_player(&mut game, "Ben", "blue", 500);
        for mode in [None, Some(ExperienceMode::Classic)] {
            game.selected_modes.experience_mode = mode;
            game.selected_modes.team_mode = Some(false);
            assert!(build_finished_data(&game, None).team_standings.is_none());
            game.selected_modes.team_mode = Some(true);
            let teams = build_finished_data(&game, None).team_standings.unwrap();
            assert_eq!(teams[0].team_id, "blue");
            assert_eq!(teams[1].points, 400);
        }
        game.selected_modes.experience_mode = Some(ExperienceMode::DeepSeaEscape);
        assert!(build_finished_data(&game, None).team_standings.is_none());
    }

    #[test]
    fn finished_builder_omits_team_standings_for_classic_and_deep_sea() {
        for mode in [ExperienceMode::Classic, ExperienceMode::DeepSeaEscape] {
            let mut game = game_with_mode(mode);
            add_scored_player(&mut game, "Alice", "red", 400);

            let finished = build_finished_data(&game, None);

            assert_eq!(finished.team_standings, None, "mode={mode:?}");
        }
    }
}
