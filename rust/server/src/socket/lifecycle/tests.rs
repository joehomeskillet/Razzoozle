use super::pyramid_items_emit::emit_pyramid_item_grants;
use super::*;
use crate::state::{Game, QuizFixture};

async fn registered_game() -> (Arc<RwLock<GameRegistry>>, String, Arc<Mutex<Game>>) {
    let quiz = QuizFixture::load().unwrap();
    let mut registry = GameRegistry::new(&None, quiz.clone()).await;
    registry.quizzes.insert("quiz".into(), quiz);
    let (id, _, _) = registry
        .create_game(
            "host".into(),
            Some("quiz".into()),
            "host-client".into(),
            None,
            false,
            serde_json::Value::Null,
            None,
        )
        .unwrap();
    let game_ref = registry.get_game_by_id(&id).unwrap();
    (Arc::new(RwLock::new(registry)), id, game_ref)
}

#[tokio::test]
async fn w0_team_standing_is_personal() {
    use crate::socket::player::send_player_state;
    use crate::socket::status_emit::tests::PollingSocketClient;
    use crate::state::snapshot::{game_from_snapshot, game_to_snapshot};
    use serde_json::json;

    let (clients, io, sockets, server) = PollingSocketClient::connect_many(8).await;
    let (_, id, game_ref) = registered_game().await;
    sockets[6].join(format!("display:{id}")).unwrap();
    {
        let mut game = game_ref.lock().unwrap();
        game.manager_socket_id = sockets[5].id.to_string();
        game.selected_modes.team_mode = Some(true);
        game.engine.phase = GamePhase::ShowLeaderboard;
        for (i, (team, points)) in [
            (Some("red"), 800),
            (Some("blue"), 500),
            (Some("yellow"), 500),
            (None, 100),
            (Some("red"), 0),
        ]
        .into_iter()
        .enumerate()
        {
            let name = format!("p{i}");
            game.add_player(sockets[i].id.to_string(), name.clone(), name, None)
                .unwrap();
            game.players[i].points = points;
            game.players[i].team_id = team.map(str::to_owned);
            game.players[i].is_bot = Some(i == 4);
            game.engine.players[i] = game.players[i].clone();
        }
        let status = GameStatus::ShowLeaderboard(razzoozle_protocol::status::ShowLeaderboardData {
            view: None,
            old_leaderboard: vec![],
            leaderboard: game.engine.sorted_leaderboard(),
            team_standings: payloads::team_standings(&game),
            auto_advance_ms: None,
            round_recap: None,
        });
        send_locked_status_to_manager(&io, &mut game, &id, &status);
    }
    let blue = json!({"rank":2,"points":500,"teamAhead":"red"});
    for i in 0..7 {
        sockets[i].emit("test:end", &true).unwrap();
        let events = clients[i].poll_events().await;
        let personal: Vec<_> = events
            .iter()
            .filter(|(k, _)| k == "game:teamStanding")
            .map(|(_, v)| v.clone())
            .collect();
        match i {
            0 => assert_eq!(personal, [json!({"rank":1,"points":800})]),
            1 | 2 => assert_eq!(personal, [blue.clone()]),
            _ => assert!(personal.is_empty()),
        }
        if i < 5 {
            assert!(!events
                .iter()
                .any(|(event, _)| event == constants::game::STATUS));
        }
    }
    let mut snap = game_to_snapshot(&game_ref.lock().unwrap());
    for (restart, old_snapshot) in [(false, false), (true, false), (true, true)] {
        if old_snapshot {
            // Older leaderboards may have only the individual rows.
            snap["lastManagerStatus"]["data"]
                .as_object_mut()
                .unwrap()
                .remove("teamStandings");
        }
        {
            let mut game = game_ref.lock().unwrap();
            if restart {
                *game = game_from_snapshot(&snap).unwrap();
            }
            game.players[1].id = sockets[7].id.to_string();
            game.players[1].connected = true;
        }
        send_player_state(&sockets[7], &game_ref, &id, "p1").unwrap();
        let events = clients[7].poll_events().await;
        assert_eq!(events[0].0, constants::player::SUCCESS_RECONNECT);
        assert_eq!(
            events.get(1),
            Some(&("game:teamStanding".to_string(), blue.clone()))
        );
    }
    snap["phase"] = json!("SELECT_ANSWER");
    snap["lastManagerStatus"]["name"] = json!("SELECT_ANSWER");
    let mut restored = game_from_snapshot(&snap).unwrap();
    assert_eq!(restored.engine.phase, GamePhase::ShowLeaderboard);
    restored.players[1].connected = true;
    *game_ref.lock().unwrap() = restored;
    send_player_state(&sockets[1], &game_ref, &id, "p1").unwrap();
    assert!(!clients[1]
        .poll_events()
        .await
        .iter()
        .any(|(k, _)| k == "game:teamStanding"));
    server.abort();
}

async fn assert_no_team_standing(mode: ExperienceMode, teams: bool) {
    use crate::socket::status_emit::tests::PollingSocketClient;
    let (client, io, socket, server) = PollingSocketClient::connect().await;
    let (_, id, game_ref) = registered_game().await;
    {
        let mut game = game_ref.lock().unwrap();
        game.selected_modes.team_mode = Some(teams);
        game.selected_modes.experience_mode = Some(mode);
        game.engine.phase = GamePhase::ShowLeaderboard;
        game.add_player(socket.id.to_string(), "p1".into(), "Ada".into(), None)
            .unwrap();
        game.players[0].team_id = Some("red".into());
        game.engine.players[0] = game.players[0].clone();
        let status = GameStatus::ShowLeaderboard(razzoozle_protocol::status::ShowLeaderboardData {
            view: None,
            old_leaderboard: vec![],
            leaderboard: game.engine.sorted_leaderboard(),
            team_standings: payloads::team_standings(&game),
            auto_advance_ms: None,
            round_recap: None,
        });
        send_locked_status_to_manager(&io, &mut game, &id, &status);
    }
    crate::socket::player::send_player_state(&socket, &game_ref, &id, "p1").unwrap();
    let events = client.poll_events().await;
    assert!(events
        .iter()
        .any(|(k, _)| k == constants::player::SUCCESS_RECONNECT));
    assert!(!events.iter().any(|(k, _)| k == "game:teamStanding"));
    server.abort();
}

#[tokio::test]
async fn w0_no_team_standing_flower_battle() {
    assert_no_team_standing(ExperienceMode::FlowerBattle, true).await;
}
#[tokio::test]
async fn w0_no_team_standing_pyramid() {
    assert_no_team_standing(ExperienceMode::PyramidClimb, true).await;
}
#[tokio::test]
async fn w0_no_team_standing_deep_sea() {
    assert_no_team_standing(ExperienceMode::DeepSeaEscape, true).await;
}
#[tokio::test]
async fn w0_no_team_standing_without_teams() {
    assert_no_team_standing(ExperienceMode::Classic, false).await;
}

#[tokio::test]
async fn r92a_timer_changes_score_every_answer_at_reveal_even_after_restore() {
    use crate::state::snapshot::{game_from_snapshot, game_to_snapshot};
    use razzoozle_protocol::status::ScoringMode;

    for (mode, [first_shift, second_shift, final_shift], elapsed, points, legacy_points) in [
        (
            ScoringMode::Accuracy,
            [15, -5, 0],
            12_000,
            [1100, 1000],
            None,
        ),
        (ScoringMode::Speed, [15, -5, 0], 12_000, [1000, 400], None),
        (ScoringMode::Speed, [15, -5, 0], 20_000, [1000, 0], None),
        (ScoringMode::Speed, [-6, 1, 0], 4_000, [900, 600], None),
        (
            ScoringMode::Accuracy,
            [10, 0, -10],
            15_500,
            [1100, 1000],
            Some([1100, 1000]),
        ),
        (
            ScoringMode::Speed,
            [10, 0, -10],
            15_500,
            [1000, 225],
            Some([975, 31]),
        ),
    ] {
        let (_, id, game_ref) = registered_game().await;
        let snapshot = {
            let mut game = game_ref.lock().unwrap();
            game.engine.quiz.questions[0].time = 10;
            for name in ["Ada", "Ben"] {
                game.add_player(name.into(), name.into(), name.into(), None)
                    .unwrap();
            }
            game.players[1].is_bot = Some(true);
            game.engine.players[1].is_bot = Some(true);
            game.engine.scoring_mode = mode;
            game.selected_modes.scoring_mode = serde_json::to_value(mode)
                .unwrap()
                .as_str()
                .map(str::to_owned);
            game.engine.start().unwrap();
            game.engine.show_question(0).unwrap();
            let start = timing::now_ms();
            game.engine.set_clock_ms(start);
            game.engine.open_answers().unwrap();
            game.deadline_ms = start + 10_000;
            game.deadline_instant = Some(tokio::time::Instant::now() + Duration::from_secs(10));

            game.engine.set_clock_ms(start + 2_000);
            game.engine
                .record_answer("Ada", Some(1), None, None)
                .unwrap();
            game.shift_deadline(first_shift);
            game.shift_deadline(second_shift);
            game.engine.set_clock_ms(start + elapsed);
            game.engine
                .record_answer("Ben", Some(1), None, None)
                .unwrap();
            game.shift_deadline(final_shift);
            game.close_answer_window();
            game.last_manager_status = Some((
                razzoozle_protocol::status::Status::SelectAnswer,
                serde_json::json!({"questionStartAtServerMs": start}),
            ));
            game_to_snapshot(&game)
        };
        let restored = Arc::new(Mutex::new(game_from_snapshot(&snapshot).unwrap()));
        let mut rounds = vec![(game_ref, points), (restored, points)];
        if let Some(points) = legacy_points {
            let mut legacy = snapshot;
            for answer in legacy["currentAnswers"].as_array_mut().unwrap() {
                answer.as_object_mut().unwrap().remove("timeAdjustmentSecs");
            }
            rounds.push((
                Arc::new(Mutex::new(game_from_snapshot(&legacy).unwrap())),
                points,
            ));
        }
        let (_, io) = SocketIo::builder().build_layer();
        io.ns("/", || {});
        for (game_ref, points) in rounds {
            perform_reveal_and_broadcast(game_ref.clone(), id.clone(), io.clone(), true).await;
            let game = game_ref.lock().unwrap();
            for (name, expected) in ["Ada", "Ben"].into_iter().zip(points) {
                assert_eq!(
                    game.engine.result_for(name).unwrap().points,
                    expected,
                    "{name}, {mode:?}, shifts: {first_shift}, {second_shift}, {final_shift}"
                );
                assert_eq!(game.last_show_result_data[name].points, expected);
            }
        }
    }
}

#[tokio::test]
async fn r93a_old_snapshot_does_not_score_reconnect_grace_as_host_time() {
    use crate::state::snapshot::{game_from_snapshot, game_to_snapshot};
    use razzoozle_protocol::status::{ScoringMode, Status};

    let (_, id, game_ref) = registered_game().await;
    let mut snapshot = {
        let mut game = game_ref.lock().unwrap();
        game.engine.quiz.questions[0].time = 30;
        game.add_player("ada".into(), "ada".into(), "Ada".into(), None)
            .unwrap();
        game.engine.start().unwrap();
        game.engine.show_question(0).unwrap();
        let start = timing::now_ms() - 28_000;
        game.engine.set_clock_ms(start);
        game.engine.open_answers().unwrap();
        game.engine.set_clock_ms(start + 28_000);
        game.engine
            .record_answer("ada", Some(1), None, None)
            .unwrap();
        game.deadline_ms = start + 38_000;
        game.last_manager_status = Some((
            Status::SelectAnswer,
            serde_json::json!({
                "questionStartAtServerMs": start,
            }),
        ));
        game_to_snapshot(&game)
    };
    snapshot
        .as_object_mut()
        .unwrap()
        .remove("answerTimeAdjustmentSecs");
    let restored = Arc::new(Mutex::new(game_from_snapshot(&snapshot).unwrap()));
    let (_, io) = SocketIo::builder().build_layer();
    io.ns("/", || {});

    perform_reveal_and_broadcast(restored.clone(), id, io, true).await;

    let game = restored.lock().unwrap();
    assert_eq!(game.engine.scoring_mode, ScoringMode::Speed);
    assert_eq!(game.engine.answer_time_adjustment_secs, 0);
    let result = game.engine.result_for("ada").unwrap();
    assert!(result.correct);
    assert_eq!(result.points, 167);
}

/// Serve the real socket handlers on loopback for the WZ1 Playwright flow.
#[tokio::test]
#[ignore = "loopback fixture for the interactive browser test"]
async fn round_recap_browser_fixture() {
    use socketioxide::extract::{SocketRef, TryData};

    let mut quiz = QuizFixture::load().unwrap();
    quiz.questions.truncate(2);
    let mut registry = GameRegistry::new(&None, quiz.clone()).await;
    registry.reload_quizzes(std::collections::HashMap::from([("learn".into(), quiz)]));
    let registry = Arc::new(RwLock::new(registry));
    let (layer, io) = SocketIo::builder().build_layer();
    let handle = io.clone();
    io.ns(
        "/",
        move |socket: SocketRef, TryData(auth): TryData<serde_json::Value>| {
            let auth = auth.unwrap_or_default();
            let role = auth["role"].as_str().unwrap_or("player");
            let ctx = crate::socket::HandlerCtx {
                registry: registry.clone(),
                io: handle.clone(),
                client_id: format!("browser-{role}"),
                db_pool: None,
                session_token: (role == "host").then(|| crate::socket::p1_test_session(1, "user")),
                satellite_token: None,
                user_cache: Arc::new(RwLock::new(None)),
            };
            crate::socket::register_all(&socket, &ctx);
        },
    );

    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let (done, mut done_rx) = tokio::sync::mpsc::channel(1);
    let router = axum::Router::new()
        .route(
            "/fixture/done",
            axum::routing::post(move || async move {
                done.send(()).await.ok();
            }),
        )
        .layer(layer);
    println!("WZ1_BROWSER_URL=http://{address}");
    tokio::time::timeout(Duration::from_secs(180), async move {
        axum::serve(listener, router)
            .with_graceful_shutdown(async move {
                done_rx.recv().await;
            })
            .await
    })
    .await
    .expect("browser fixture timed out")
    .unwrap();
}

#[tokio::test]
async fn rf8_live_sequence_hides_item_ids() {
    use crate::socket::status_emit::tests::PollingSocketClient;
    use crate::socket::test_support::AbortOnDrop;
    use crate::state::snapshot::{game_from_snapshot, game_to_snapshot};
    use serde_json::json;

    let (registry, id, game_ref) = registered_game().await;
    // The third phone never answers.
    let (clients, io, sockets, server) = PollingSocketClient::connect_many(3).await;
    let _server = AbortOnDrop(server);
    let tokens = {
        let mut game = game_ref.lock().unwrap();
        let question = &mut game.engine.quiz.questions[0];
        question.r#type = Some(razzoozle_protocol::quizz::QuestionType::Sequencing);
        question.items = Some(
            serde_json::from_value(serde_json::json!([
                {"id": "1", "label": "First"}, {"id": "2", "label": "Second"}
            ]))
            .unwrap(),
        );
        question.correct_order = Some(vec!["1".into(), "2".into()]);
        let tokens: Vec<_> = sockets
            .iter()
            .enumerate()
            .map(|(i, socket)| {
                socket.join(id.clone()).unwrap();
                game.add_player(
                    socket.id.to_string(),
                    format!("phone-{i}"),
                    format!("Player {i}"),
                    None,
                )
                .unwrap()
                .player_token
                .unwrap()
            })
            .collect();
        game.engine.start().unwrap();
        game.engine.show_question(0).unwrap();
        tokens
    };
    for (i, socket) in sockets.iter().enumerate() {
        crate::socket::player::register(
            socket,
            crate::socket::HandlerCtx {
                registry: registry.clone(),
                io: io.clone(),
                client_id: format!("phone-{i}"),
                db_pool: None,
                session_token: None,
                satellite_token: None,
                user_cache: Arc::new(RwLock::new(None)),
            },
        );
    }
    open_answer_window(&io, &registry, &game_ref, &id, 0)
        .await
        .unwrap();
    let events = clients[0].poll_events().await;
    let (_, status) = events
        .iter()
        .find(|(event, data)| event == constants::game::STATUS && data["name"] == "SELECT_ANSWER")
        .unwrap();
    let items = status["data"]["shuffledItems"].as_array().unwrap();
    assert_eq!(items.len(), 2);
    assert!(items
        .iter()
        .all(|item| item["id"].as_str().unwrap().starts_with("v2:")));
    let wire_order: Vec<_> = ["First", "Second"]
        .iter()
        .map(|label| items.iter().find(|item| item["label"] == *label).unwrap()["id"].clone())
        .collect();
    let stored_order = json!(["1", "2"]);

    // Old cached payloads must not leak IDs to a phone joining after a restart.
    let mut snapshot = game_to_snapshot(&game_ref.lock().unwrap());
    snapshot["lastManagerStatus"]["data"]["shuffledItems"] = json!([
        {"id": "1", "label": "First"}, {"id": "2", "label": "Second"}
    ]);
    let restored = game_from_snapshot(&snapshot).unwrap();
    let (_, replay) = restored.manager_reconnect_status();
    for item in replay["shuffledItems"].as_array().unwrap() {
        assert!(wire_order.contains(&item["id"]));
    }

    for (i, order) in [&wire_order[..], stored_order.as_array().unwrap()]
        .into_iter()
        .enumerate()
    {
        clients[i]
            .emit(
                constants::player::SELECTED_ANSWER,
                json!({
                    "gameId": id, "data": {
                        "answerText": json!(order).to_string(), "playerToken": tokens[i],
                        "clientMessageId": "sequence", "questionIndex": 0
                    }
                }),
            )
            .await;
        loop {
            let events = clients[i].poll_events().await;
            assert!(
                !events
                    .iter()
                    .any(|(event, _)| event == constants::game::ERROR_MESSAGE),
                "{events:?}"
            );
            if let Some((_, ack)) = events
                .iter()
                .find(|(event, _)| event == constants::player::ANSWER_ACK)
            {
                assert_eq!(ack["accepted"], true, "{ack}");
                break;
            }
        }
    }
    // The snapshot preserves the ID format each phone needs for the reveal.
    let snapshot = game_to_snapshot(&game_ref.lock().unwrap());
    *game_ref.lock().unwrap() = game_from_snapshot(&snapshot).unwrap();
    open_question(&io, &registry, &game_ref, &id, 0)
        .await
        .unwrap();
    perform_reveal_and_broadcast(game_ref.clone(), id, io, true).await;
    let game = game_ref.lock().unwrap();
    for (i, order) in [json!(wire_order), stored_order.clone()]
        .into_iter()
        .enumerate()
    {
        let (_, replay) = game.player_reconnect_status_for(&sockets[i].id.to_string());
        assert_eq!(replay["correctOrder"], order);
        assert_eq!(replay["correct"], true);
    }
    let (_, silent) = game.player_reconnect_status_for(&sockets[2].id.to_string());
    assert_eq!(silent["correctOrder"], json!(wire_order));
    let stored: Vec<_> = game.engine.questions_history[0]
        .player_answers
        .iter()
        .filter_map(|answer| answer.answer_text.as_deref())
        .collect();
    assert_eq!(stored, [r#"["1","2"]"#; 2]);
}

#[tokio::test]
async fn rf8_pyramid_snapshot_contains_completed_wager() {
    use crate::state::snapshot::{game_from_snapshot, game_to_snapshot};

    let (registry, id, game_ref) = registered_game().await;
    {
        let mut game = game_ref.lock().unwrap();
        game.selected_modes.experience_mode = Some(ExperienceMode::PyramidClimb);
        game.add_player("phone".into(), "ada".into(), "Ada".into(), None)
            .unwrap();
        game.engine.players[0].team_id = Some("red".into());
        game.players[0].team_id = Some("red".into());
        let question = &mut game.engine.quiz.questions[0];
        question.r#type = Some(razzoozle_protocol::quizz::QuestionType::Choice);
        question.solutions = Some(vec![1]);
        game.engine.start().unwrap();
        game.engine.show_question(0).unwrap();
    }
    let (_, io) = SocketIo::builder().build_layer();
    io.ns("/", |_socket: socketioxide::extract::SocketRef| {});
    open_answer_window(&io, &registry, &game_ref, &id, 0)
        .await
        .unwrap();
    {
        let mut game = game_ref.lock().unwrap();
        game.engine
            .record_answer("ada", Some(1), None, None)
            .unwrap();
        game.pyramid_confidence_votes.insert(
            "ada".into(),
            (razzoozle_protocol::player::PyramidConfidenceLevel::High, 0),
        );
    }
    // A restart before the reveal keeps the wager, and the reveal scores it once.
    let snapshot = game_to_snapshot(&game_ref.lock().unwrap());
    assert_eq!(snapshot["phase"], "SELECT_ANSWER");
    *game_ref.lock().unwrap() = game_from_snapshot(&snapshot).unwrap();
    open_question(&io, &registry, &game_ref, &id, 0)
        .await
        .unwrap();
    perform_reveal_and_broadcast(game_ref.clone(), id, io, true).await;
    let snapshot = game_to_snapshot(&game_ref.lock().unwrap());
    assert_eq!(snapshot["phase"], "SHOW_RESULT");
    assert_eq!(snapshot["pyramidConfidencePoints"]["red"], 500);
}

async fn reading_round(
    mode: Option<ExperienceMode>,
    interrupted: bool,
) -> (
    Arc<RwLock<GameRegistry>>,
    Arc<Mutex<Game>>,
    tokio::task::JoinHandle<()>,
) {
    let (registry, id, game_ref) = registered_game().await;
    {
        let mut game = game_ref.lock().unwrap();
        game.engine.quiz.questions[0].cooldown = 5;
        game.add_player("phone".into(), "ada".into(), "Ada".into(), None)
            .unwrap();
        game.engine.players[0].team_id = Some("red".into());
        game.players[0].team_id = Some("red".into());
        game.selected_modes.team_mode = Some(true);
        game.selected_modes.experience_mode = mode;
        game.engine.start().unwrap();
        if interrupted {
            game.interrupted_question = Some(crate::state::AnswerWindow {
                elapsed_ms: 1000,
                remaining_ms: 9000,
                extra_ms: 0,
            });
        }
    }
    let (_, io) = SocketIo::builder().build_layer();
    io.ns("/", |_socket: socketioxide::extract::SocketRef| {});
    let task = tokio::spawn(run_lifecycle_from(io, registry.clone(), id, 0, false));
    tokio::time::sleep(Duration::from_millis(2100)).await;
    (registry, game_ref, task)
}

#[tokio::test(start_paused = true)]
async fn fa1_reading_time_precedes_the_full_answer_window() {
    let (_, game, task) = reading_round(None, false).await;
    tokio::time::sleep(Duration::from_millis(4800)).await;
    assert_eq!(
        game.lock().unwrap().manager_reconnect_status().0,
        "SHOW_QUESTION"
    );
    tokio::time::sleep(Duration::from_millis(200)).await;
    assert_eq!(game.lock().unwrap().remaining_answer_secs(), 10);
    task.abort();
    let (_, game, task) = reading_round(None, true).await;
    assert_eq!(game.lock().unwrap().engine.phase, GamePhase::SelectAnswer);
    task.abort();
}

#[tokio::test(start_paused = true)]
async fn fa1_restart_during_reading_replays_the_unscored_question() {
    use crate::state::snapshot::{game_from_snapshot, game_to_snapshot, resume_plan_from_snapshot};
    let (registry, game, task) = reading_round(None, false).await;
    tokio::time::sleep(Duration::from_secs(2)).await;
    let snapshot = game_to_snapshot(&game.lock().unwrap());
    task.abort();
    let _ = task.await;
    let plan = resume_plan_from_snapshot(&snapshot).unwrap();
    assert_eq!(plan.start_index, 0);
    assert!(!plan.finish_now);
    *game.lock().unwrap() = game_from_snapshot(&snapshot).unwrap();
    let (_, io) = SocketIo::builder().build_layer();
    io.ns("/", |_socket: socketioxide::extract::SocketRef| {});
    let task = tokio::spawn(resume_game_lifecycle(io, registry, plan));
    tokio::time::sleep(Duration::from_secs(6)).await;
    assert_eq!(
        game.lock().unwrap().manager_reconnect_status().0,
        "SHOW_QUESTION"
    );
    tokio::time::sleep(Duration::from_millis(1100)).await;
    assert_eq!(game.lock().unwrap().remaining_answer_secs(), 10);
    task.abort();
}

#[tokio::test(start_paused = true)]
async fn fa1_end_during_reading_stops_the_lifecycle() {
    let (registry, game, task) = reading_round(None, false).await;
    let id = game.lock().unwrap().game_id.clone();
    assert!(registry.write().await.remove_game(&id));
    tokio::time::timeout(Duration::from_secs(6), task)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(
        game.lock().unwrap().manager_reconnect_status().0,
        "SHOW_QUESTION"
    );
}

#[tokio::test(start_paused = true)]
async fn fa1_classic_shows_team_standings() {
    for mode in [None, Some(ExperienceMode::Classic)] {
        let (_, game, task) = reading_round(mode, false).await;
        tokio::time::sleep(Duration::from_secs(5)).await;
        game.lock()
            .unwrap()
            .engine
            .record_answer("ada", Some(1), None, None)
            .unwrap();
        assert!(request_abort(&game, GamePhase::SelectAnswer));
        tokio::time::sleep(Duration::from_secs(1)).await;
        assert!(request_abort(&game, GamePhase::ShowResult));
        tokio::time::sleep(Duration::from_millis(100)).await;
        let game = game.lock().unwrap();
        let (name, data) = game.manager_reconnect_status();
        assert_eq!(name, "SHOW_LEADERBOARD");
        assert_eq!(data["teamStandings"][0]["teamId"], "red");
        assert_eq!(
            data["teamStandings"][0]["points"],
            game.engine.players[0].points
        );
        task.abort();
    }
}

#[tokio::test(start_paused = true)]
async fn fa1_switching_auto_off_during_results_waits_for_the_host() {
    let (_, game, task) = reading_round(None, true).await;
    game.lock().unwrap().auto_mode = true;
    assert!(request_abort(&game, GamePhase::SelectAnswer));
    tokio::time::sleep(Duration::from_secs(1)).await;
    assert_eq!(game.lock().unwrap().engine.phase, GamePhase::ShowResult);
    game.lock().unwrap().auto_mode = false;
    tokio::time::sleep(Duration::from_secs(RESULT_DWELL_SECS as u64)).await;
    assert_eq!(game.lock().unwrap().engine.phase, GamePhase::ShowResult);
    assert!(request_abort(&game, GamePhase::ShowResult));
    tokio::time::sleep(Duration::from_millis(100)).await;
    assert_eq!(
        game.lock().unwrap().engine.phase,
        GamePhase::ShowLeaderboard
    );
    task.abort();
}

/// Reproduces the reported "driver dies silently after reveal" bug end to
/// end: drive a full game (fixture quiz, 1 player, nobody answers) through
/// natural per-question cooldown timeouts and assert the task actually
/// reaches FINISHED — i.e. every question's SHOW_LEADERBOARD/advance step
/// ran — instead of hanging forever right after the reveal.
#[tokio::test(start_paused = true)]
async fn lifecycle_continues_past_reveal_to_leaderboard_and_finishes() {
    // Finishing writes the snapshot, so keep it out of the real config folder.
    let _guard = crate::state::tests::ConfigPathGuard::acquire().unwrap();
    let quiz = QuizFixture::load().expect("fixture quiz loads");
    let mut registry = GameRegistry::new(&None, quiz.clone()).await;
    let mut quizzes = std::collections::HashMap::new();
    quizzes.insert("test-quiz".to_string(), quiz);
    registry.reload_quizzes(quizzes);
    let (game_id, _invite_code, _host_token) = registry
        .create_game(
            "manager-socket".to_string(),
            Some("test-quiz".to_string()),
            "manager-client-1".to_string(),
            None,
            false,
            serde_json::json!({"enabled": false, "clockSync": true}),
            None,
        )
        .unwrap();

    let game_ref = registry.get_game_by_id(&game_id).unwrap();
    {
        let mut game = game_ref.lock().unwrap();
        game.add_player(
            "player-socket".to_string(),
            "client-1".to_string(),
            "Alice".to_string(),
            None,
        )
        .unwrap();
        game.engine.start().unwrap();
        game.auto_mode = true; // Test uses auto-advance
    }

    let registry = Arc::new(RwLock::new(registry));
    let (_layer, io) = SocketIo::builder().build_layer();
    // `io.to(...).emit(...)` requires the default namespace to exist first
    // (mirrors main.rs's `io.ns("/", ...)`) — otherwise it panics instead of
    // being a harmless no-op broadcast to an empty room.
    io.ns("/", |_socket: socketioxide::extract::SocketRef| {});

    // Bounded so a genuine hang fails this test instead of blocking the whole
    // suite forever. Under `start_paused = true` this duration races the
    // driver's own dwells on the SAME virtual clock — it must comfortably
    // exceed the full 2-question walk (intro 3s + per question ~23s of
    // dwells) but a real deadlock/infinite-loop still burns real wall time
    // (caught by the test harness's own timeout) since paused time only
    // fast-forwards while every task is parked on a timer.
    let outcome = tokio::time::timeout(
        Duration::from_secs(120),
        run_game_lifecycle(io, registry, game_id.clone()),
    )
    .await;

    assert!(
        outcome.is_ok(),
        "run_game_lifecycle never returned — the driver died/hung after reveal"
    );

    let final_phase = game_ref.lock().unwrap().engine.phase;
    assert_eq!(
        final_phase,
        GamePhase::Finished,
        "lifecycle stalled before reaching FINISHED (leaderboard/advance never happened)"
    );
}

/// WP-H gap 5 regression: `temp_round_recap` must survive the
/// SHOW_ROUND_RECAP dwell so the SHOW_LEADERBOARD augmentation right
/// after `leaderboard_view()` can still read it (Node parity:
/// leaderboard-flow.ts reads `ctx.tempRoundRecap` on send, only clearing
/// it AFTER). Exercises the exact real functions
/// `run_game_lifecycle` calls in this order (reveal -> [round-recap dwell,
/// no longer clearing here] -> leaderboard_view) without racing the full
/// async driver's internal timers.
#[tokio::test(start_paused = true)]
async fn temp_round_recap_survives_round_recap_dwell_for_leaderboard() {
    let quiz = QuizFixture::load().expect("fixture quiz loads");
    let mut registry = GameRegistry::new(&None, quiz.clone()).await;
    let mut quizzes = std::collections::HashMap::new();
    quizzes.insert("test-quiz".to_string(), quiz);
    registry.reload_quizzes(quizzes);
    let (game_id, _invite_code, _host_token) = registry
        .create_game(
            "manager-socket".to_string(),
            Some("test-quiz".to_string()),
            "manager-client-1".to_string(),
            None,
            false,
            serde_json::json!({"enabled": false, "clockSync": true}),
            None,
        )
        .unwrap();

    let game_ref = registry.get_game_by_id(&game_id).unwrap();
    {
        let mut game = game_ref.lock().unwrap();
        game.add_player(
            "player-socket".to_string(),
            "client-1".to_string(),
            "Alice".to_string(),
            None,
        )
        .unwrap();
        game.engine.start().unwrap();
        game.engine.show_question(0).unwrap();
        game.engine.open_answers().unwrap();
        game.engine.set_clock_ms(500);
        // Fixture Q0 solutions:[1] — a lone correct answerer triggers the
        // round's fastest_finger recap award, so temp_round_recap is
        // non-empty after reveal.
        game.engine
            .record_answer("client-1", Some(1), None, None)
            .unwrap();
    }

    let (_layer, io) = SocketIo::builder().build_layer();
    io.ns("/", |_socket: socketioxide::extract::SocketRef| {});

    // Real production reveal — populates game.temp_round_recap.
    perform_reveal_and_broadcast(game_ref.clone(), game_id.clone(), io.clone(), false).await;

    {
        let recap = game_ref.lock().unwrap().temp_round_recap.clone();
        assert!(
            recap.as_ref().is_some_and(|r| !r.is_empty()),
            "reveal should have populated a non-empty round recap (fastest_finger)"
        );
    }

    // Mirror the FIXED SHOW_ROUND_RECAP dwell block: it no longer clears
    // temp_round_recap here, only flips the phase back to ShowResult.
    {
        let mut game = game_ref.lock().unwrap();
        game.engine.phase = GamePhase::ShowResult;
    }

    // Mirror leaderboard_view() — the SHOW_LEADERBOARD augmentation in
    // lifecycle.rs reads temp_round_recap right after this call.
    {
        let mut game = game_ref.lock().unwrap();
        game.engine.leaderboard_view().unwrap();
    }

    let recap_at_leaderboard_time = game_ref.lock().unwrap().temp_round_recap.clone();
    assert!(
        recap_at_leaderboard_time
            .as_ref()
            .is_some_and(|r| !r.is_empty()),
        "temp_round_recap must still be populated when SHOW_LEADERBOARD reads it \
         (WP-H gap 5 regression — was cleared prematurely by the \
         SHOW_ROUND_RECAP dwell block before this point)"
    );
}

#[tokio::test(start_paused = true)]
async fn pause_resume_wakes_dwell_without_deadlock() {
    let (registry, id, game_ref) = registered_game().await;
    let phase = {
        let mut game = game_ref.lock().unwrap();
        game.paused = true;
        game.engine.phase
    };

    let game_ref_waiter = game_ref.clone();
    let waiter = tokio::spawn(async move {
        tokio::time::timeout(
            Duration::from_millis(100),
            active_round(&registry, &game_ref_waiter, &id, 0, phase),
        )
        .await
        .is_ok_and(|round| round.is_some())
    });

    tokio::time::advance(Duration::from_millis(10)).await;
    {
        let mut game = game_ref.lock().unwrap();
        game.paused = false;
        game.pause_resume.notify_waiters();
    }
    tokio::time::advance(Duration::from_millis(10)).await;

    assert!(
        waiter.await.unwrap(),
        "active round deadlocked after resume"
    );
}

#[tokio::test(start_paused = true)]
async fn pause_during_manual_dwell_does_not_advance() {
    let quiz = QuizFixture::load().expect("fixture quiz loads");
    let game = Game::new(
        "game-2".to_string(),
        "EFGH".to_string(),
        "manager-socket".to_string(),
        "test-quiz".to_string(),
        quiz.clone(),
    );
    let game_ref = Arc::new(Mutex::new({
        let mut g = game;
        g.auto_mode = false;
        g.paused = true;
        g
    }));
    let abort = Arc::new(Notify::new());
    let manual = abort.clone();
    let game_ref_dwell = game_ref.clone();

    let dwell = tokio::spawn(async move {
        dwell_auto_or_manual(
            &SocketIo::builder().build_layer().1,
            &game_ref_dwell,
            1,
            abort,
        )
        .await;
    });

    tokio::time::sleep(Duration::from_secs(5)).await;
    assert!(
        !dwell.is_finished(),
        "manual dwell advanced while game was paused"
    );

    {
        let mut game = game_ref.lock().unwrap();
        game.paused = false;
        game.pause_resume.notify_one();
    }
    tokio::time::sleep(Duration::from_secs(3601)).await;
    assert!(
        !dwell.is_finished(),
        "resume must still wait for manual advance"
    );
    manual.notify_one();
    dwell.await.unwrap();
}

#[tokio::test(start_paused = true)]
async fn a_pause_keeps_the_rest_of_the_auto_dwell() {
    let game_ref = Arc::new(Mutex::new({
        let mut game = Game::new(
            "game-3".to_string(),
            "IJKL".to_string(),
            "manager-socket".to_string(),
            "test-quiz".to_string(),
            QuizFixture::load().expect("fixture quiz loads"),
        );
        game.auto_mode = true;
        game
    }));
    let set_paused = |paused| {
        let mut game = game_ref.lock().unwrap();
        game.paused = paused;
        game.pause_resume.notify_waiters();
    };
    let dwelling = game_ref.clone();
    let dwell = tokio::spawn(async move {
        dwell_auto_or_manual(
            &SocketIo::builder().build_layer().1,
            &dwelling,
            5,
            Arc::new(Notify::new()),
        )
        .await
    });

    tokio::time::sleep(Duration::from_secs(1)).await;
    set_paused(true);
    tokio::time::sleep(Duration::from_secs(60)).await;
    set_paused(false);
    tokio::time::sleep(Duration::from_millis(3900)).await;
    assert!(!dwell.is_finished(), "four seconds were left");
    tokio::time::sleep(Duration::from_millis(200)).await;
    assert!(dwell.is_finished());
    assert!(!dwell.await.unwrap());
}

/// Auto mode dwells 5s on the leaderboard, then opens the next question.
/// A pause in that window has to hold the advance until resume: the 5s timer
/// may elapse, but `next_or_finish` must not run while `paused` is set.
#[tokio::test(start_paused = true)]
async fn g1_paused_leaderboard_does_not_open_the_next_question() {
    let _guard = crate::state::tests::ConfigPathGuard::acquire().unwrap();
    let quiz = QuizFixture::load().expect("fixture quiz loads");
    let mut registry = GameRegistry::new(&None, quiz.clone()).await;
    let mut quizzes = std::collections::HashMap::new();
    quizzes.insert("test-quiz".to_string(), quiz);
    registry.reload_quizzes(quizzes);
    let (game_id, _invite, _host) = registry
        .create_game(
            "manager-socket".to_string(),
            Some("test-quiz".to_string()),
            "manager-client-1".to_string(),
            None,
            false,
            serde_json::json!({"enabled": false, "clockSync": true}),
            None,
        )
        .unwrap();
    let game_ref = registry.get_game_by_id(&game_id).unwrap();
    {
        let mut game = game_ref.lock().unwrap();
        game.add_player(
            "player-socket".to_string(),
            "client-1".to_string(),
            "Alice".to_string(),
            None,
        )
        .unwrap();
        game.engine.start().unwrap();
        game.auto_mode = true;
    }
    let registry = Arc::new(RwLock::new(registry));
    let (_layer, io) = SocketIo::builder().build_layer();
    io.ns("/", |_socket: socketioxide::extract::SocketRef| {});
    let lifecycle = tokio::spawn(run_game_lifecycle(io, registry, game_id));
    struct Stop(tokio::task::JoinHandle<()>);
    impl Drop for Stop {
        fn drop(&mut self) {
            self.0.abort();
        }
    }
    let _stop = Stop(lifecycle);

    let mut reached = false;
    for _ in 0..400 {
        if game_ref.lock().unwrap().engine.phase == GamePhase::ShowLeaderboard {
            reached = true;
            break;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    assert!(reached, "lifecycle never showed the first leaderboard");
    {
        let mut game = game_ref.lock().unwrap();
        assert_eq!(game.engine.current_question_index, 0);
        game.paused = true;
    }
    // Longer than LEADERBOARD_DWELL_SECS. The timer may finish; the phase must not.
    tokio::time::sleep(Duration::from_secs(8)).await;
    {
        let game = game_ref.lock().unwrap();
        assert_eq!(
            game.engine.phase,
            GamePhase::ShowLeaderboard,
            "leaderboard auto-advance opened the next question while paused"
        );
        assert_eq!(game.engine.current_question_index, 0);
    }

    {
        let mut game = game_ref.lock().unwrap();
        game.paused = false;
        game.pause_resume.notify_one();
    }
    tokio::time::sleep(Duration::from_millis(500)).await;
    let game = game_ref.lock().unwrap();
    assert_eq!(game.engine.current_question_index, 1);
    assert_eq!(game.engine.phase, GamePhase::ShowQuestion);
}

/// Proves `manager:adjustTimer` (via `Game::shift_deadline`, the exact
/// method pacing.rs's handler calls) genuinely moves WHEN the reveal fires
/// on the server's own tick loop (`run_cooldown_with_deadline` +
/// `Game::remaining_answer_secs`) — not just what clients are told the
/// deadline is. A cosmetic-only fix (shifting `deadline_ms` without
/// `deadline_instant`) would still resolve at the ORIGINAL deadline; this
/// test fails against that regression.
#[tokio::test(start_paused = true)]
async fn adjust_timer_shifts_reveal_moment_not_just_the_display() {
    let quiz = QuizFixture::load().expect("fixture quiz loads");
    let game_ref = Arc::new(Mutex::new({
        let mut g = Game::new(
            "game-adjust".to_string(),
            "ADJT".to_string(),
            "manager-socket".to_string(),
            "test-quiz".to_string(),
            quiz,
        );
        // Mirror what open_question() arms for a live answer window,
        // without needing a full engine/lifecycle harness: a 4s deadline.
        g.deadline_instant = Some(tokio::time::Instant::now() + Duration::from_secs(4));
        g
    }));

    let abort = Arc::new(Notify::new());
    let game_ref_cooldown = game_ref.clone();
    let cooldown = tokio::spawn(async move {
        run_cooldown_with_deadline(
            4,
            abort,
            |_count| {},
            move || game_ref_cooldown.lock().unwrap().remaining_answer_secs(),
        )
        .await
    });

    // t=2s: well before the original t=4s deadline — not resolved yet.
    tokio::time::sleep(Duration::from_secs(2)).await;
    assert!(
        !cooldown.is_finished(),
        "cooldown resolved before even the original deadline"
    );

    // manager:adjustTimer +5s — the exact call pacing.rs's handler makes.
    // Extends the CURRENT deadline (t=4) by 5s -> new deadline at t=9.
    {
        let mut game = game_ref.lock().unwrap();
        game.shift_deadline(5);
    }

    // t=6s: past the ORIGINAL t=4s deadline, still short of the new t=9s
    // one. If the shift only touched `deadline_ms` cosmetically, the real
    // tokio-driven tick loop would have already resolved back at t=4 —
    // this is the assertion that catches that regression.
    tokio::time::sleep(Duration::from_secs(4)).await;
    assert!(
        !cooldown.is_finished(),
        "adjustTimer's shift was cosmetic only — reveal still fired at the pre-shift deadline"
    );

    // t=10s: past the shifted t=9s deadline — the reveal now actually fires.
    tokio::time::sleep(Duration::from_secs(4)).await;
    let outcome = cooldown.await.unwrap();
    assert_eq!(
        outcome,
        crate::socket::cooldown::CooldownOutcome::Elapsed,
        "reveal did not fire at the shifted deadline"
    );
}

/// BLOCKER #12: a game restored mid-question (SELECT_ANSWER on the LAST
/// question, phase collapsed to ShowLeaderboard by the snapshot restore)
/// must resume by RE-OPENING that exact question — not restart from
/// question 0. We restore at index 1 of the 2-question fixture in manual
/// mode: a correct resume opens Q1 and reveals it (parking on the manual
/// result dwell at index 1); a buggy "reset to 0" would be parked at index 0.
#[tokio::test(start_paused = true)]
async fn resume_reopens_restored_question_not_index_zero() {
    let quiz = QuizFixture::load().expect("fixture quiz loads");
    let mut registry = GameRegistry::new(&None, quiz.clone()).await;
    let mut quizzes = std::collections::HashMap::new();
    quizzes.insert("test-quiz".to_string(), quiz);
    registry.reload_quizzes(quizzes);
    let (game_id, _invite, _host) = registry
        .create_game(
            "manager-socket".to_string(),
            Some("test-quiz".to_string()),
            "manager-client-1".to_string(),
            None,
            false,
            serde_json::json!({"enabled": false, "clockSync": true}),
            None,
        )
        .unwrap();

    let game_ref = registry.get_game_by_id(&game_id).unwrap();
    {
        let mut game = game_ref.lock().unwrap();
        game.add_player(
            "player-socket".to_string(),
            "client-1".to_string(),
            "Alice".to_string(),
            None,
        )
        .unwrap();
        game.engine.start().unwrap();
        // Simulate the game reaching the LAST question (index 1) with a live
        // answer window, then a restart: game_from_snapshot collapses the
        // running phase to ShowLeaderboard but preserves current_question_index.
        game.engine.show_question(1).unwrap();
        game.engine.open_answers().unwrap();
        game.engine.phase = GamePhase::ShowLeaderboard;
        game.auto_mode = false; // manual: the result dwell parks (3600s)
    }

    let registry = Arc::new(RwLock::new(registry));
    let (_layer, io) = SocketIo::builder().build_layer();
    io.ns("/", |_socket: socketioxide::extract::SocketRef| {});

    let plan = crate::state::snapshot::ResumePlan {
        game_id: game_id.clone(),
        start_index: 1,
        finish_now: false,
    };
    let handle = tokio::spawn(resume_game_lifecycle(io, registry, plan));

    // Advance past ONE question's open (2s prepared) + answer window (fixture
    // time = 10s); the manual result dwell (3600s) then parks it at index 1.
    tokio::time::sleep(Duration::from_secs(45)).await;

    let (idx, phase) = {
        let g = game_ref.lock().unwrap();
        (g.engine.current_question_index, g.engine.phase)
    };
    assert_eq!(
        idx, 1,
        "resume must open the RESTORED question index (1), not reset to 0"
    );
    assert_eq!(
        phase,
        GamePhase::ShowResult,
        "the resumed last question must have revealed (reached the result dwell)"
    );
    handle.abort();
}

fn manual_game() -> Arc<Mutex<Game>> {
    // Game::new defaults auto_mode = false (manual) — the mode where the
    // RESULT dwell is 3600s and a lost showLeaderboard signal hangs forever.
    let quiz = QuizFixture::load().expect("fixture quiz loads");
    Arc::new(Mutex::new(Game::new(
        "game-9".to_string(),
        "RACE".to_string(),
        "manager-socket".to_string(),
        "test-quiz".to_string(),
        quiz,
    )))
}

/// BLOCKER #9 (deterministic mechanism reproduction + fix): the intermittent
/// last-question hang is a lost wakeup. `engine.reveal()` flips the phase to
/// ShowResult, then the reveal keeps broadcasting; a manager showLeaderboard
/// in that window calls `request_abort(ShowResult)` (phase now matches) whose
/// `signal_abort()` notifies whatever `cooldown_abort` currently is. If the
/// result-dwell Notify is armed only AFTER the reveal (the old order), the
/// signal lands on the already-resolved SELECT_ANSWER Notify (no waiter) and
/// is lost — the fresh dwell Notify never receives it and the 3600s manual
/// dwell hangs. Arming the result-dwell Notify BEFORE the phase flip (the fix)
/// makes the signal land on the live Notify (buffering a permit), so the dwell
/// wakes. This test drives the exact two orderings against the REAL
/// `request_abort` / `dwell_auto_or_manual`.
#[tokio::test(start_paused = true)]
async fn last_question_show_leaderboard_lost_wakeup_repro_and_fix() {
    let (_, io) = SocketIo::builder().build_layer();
    // --- BROKEN ordering: result-dwell Notify armed AFTER phase flip + signal.
    {
        let game_ref = manual_game();
        // SELECT_ANSWER cooldown Notify, already resolved (no waiter left).
        let _stale = { game_ref.lock().unwrap().arm_abort() };
        // reveal flips the phase, but the result-dwell Notify is NOT armed yet.
        {
            game_ref.lock().unwrap().engine.phase = GamePhase::ShowResult;
        }
        // manager clicks showLeaderboard during the reveal window.
        assert!(
            request_abort(&game_ref, GamePhase::ShowResult),
            "showLeaderboard must register while phase == ShowResult"
        );
        // NOW the broken code arms the result-dwell Notify — fresh, no permit.
        let abort_result = { game_ref.lock().unwrap().arm_abort() };
        let outcome = tokio::time::timeout(
            Duration::from_secs(30),
            dwell_auto_or_manual(&io, &game_ref, RESULT_DWELL_SECS, abort_result),
        )
        .await;
        assert!(
            outcome.is_err(),
            "the broken arm-after-reveal ordering must lose the signal and hang"
        );
    }

    // --- FIXED ordering: result-dwell Notify armed BEFORE phase flip + signal.
    {
        let game_ref = manual_game();
        let _stale = { game_ref.lock().unwrap().arm_abort() };
        // FIX: arm the result-dwell Notify BEFORE the reveal flips the phase.
        let abort_result = { game_ref.lock().unwrap().arm_abort() };
        {
            game_ref.lock().unwrap().engine.phase = GamePhase::ShowResult;
        }
        // manager clicks during the reveal window — lands on the live Notify.
        assert!(request_abort(&game_ref, GamePhase::ShowResult));
        let outcome = tokio::time::timeout(
            Duration::from_secs(30),
            dwell_auto_or_manual(&io, &game_ref, RESULT_DWELL_SECS, abort_result),
        )
        .await;
        assert!(
            outcome.is_ok(),
            "the fixed arm-before-reveal ordering must deliver the signal, not hang"
        );
    }
}

/// BLOCKER #9 (end-to-end): in MANUAL mode, driving each dwell with a single
/// abort (showLeaderboard on ShowResult, nextQuestion on ShowLeaderboard) must
/// walk the whole game to FINISHED — including the LAST question's
/// ShowResult -> FINISHED transition on a single showLeaderboard. Exercises the
/// real `run_game_lifecycle` arm ordering end to end.
#[tokio::test(start_paused = true)]
async fn manual_mode_single_abort_per_dwell_reaches_finished() {
    // Finishing writes the snapshot, so keep it out of the real config folder.
    let _guard = crate::state::tests::ConfigPathGuard::acquire().unwrap();
    let quiz = QuizFixture::load().expect("fixture quiz loads");
    let mut registry = GameRegistry::new(&None, quiz.clone()).await;
    let mut quizzes = std::collections::HashMap::new();
    quizzes.insert("test-quiz".to_string(), quiz);
    registry.reload_quizzes(quizzes);
    let (game_id, _invite, _host) = registry
        .create_game(
            "manager-socket".to_string(),
            Some("test-quiz".to_string()),
            "manager-client-1".to_string(),
            None,
            false,
            serde_json::json!({"enabled": false, "clockSync": true}),
            None,
        )
        .unwrap();

    let game_ref = registry.get_game_by_id(&game_id).unwrap();
    {
        let mut game = game_ref.lock().unwrap();
        game.add_player(
            "player-socket".to_string(),
            "client-1".to_string(),
            "Alice".to_string(),
            None,
        )
        .unwrap();
        game.engine.start().unwrap();
        game.auto_mode = false; // manual mode — the blocker's scenario
    }

    let registry = Arc::new(RwLock::new(registry));
    let (_layer, io) = SocketIo::builder().build_layer();
    io.ns("/", |_socket: socketioxide::extract::SocketRef| {});

    // "Manager": fire exactly ONE abort per distinct dwell — showLeaderboard on
    // every ShowResult, nextQuestion on every ShowLeaderboard — until FINISHED.
    let gr = game_ref.clone();
    let driver = tokio::spawn(async move {
        let mut last_acted: Option<(GamePhase, usize)> = None;
        for _ in 0..5000 {
            let (phase, idx) = {
                let g = gr.lock().unwrap();
                (g.engine.phase, g.engine.current_question_index)
            };
            if phase == GamePhase::Finished {
                break;
            }
            let key = (phase, idx);
            if last_acted != Some(key) {
                match phase {
                    GamePhase::ShowResult => {
                        request_abort(&gr, GamePhase::ShowResult);
                        last_acted = Some(key);
                    }
                    GamePhase::ShowLeaderboard => {
                        request_abort(&gr, GamePhase::ShowLeaderboard);
                        last_acted = Some(key);
                    }
                    _ => {}
                }
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
    });

    let outcome = tokio::time::timeout(
        Duration::from_secs(120),
        run_game_lifecycle(io, registry, game_id.clone()),
    )
    .await;
    assert!(
        outcome.is_ok(),
        "manual-mode lifecycle hung / never returned"
    );
    assert_eq!(
        game_ref.lock().unwrap().engine.phase,
        GamePhase::Finished,
        "manual mode must reach FINISHED with a single showLeaderboard on the last question"
    );
    driver.abort();
}

// ── WP-958F-R: result envelope ordering (manager-only + post-tick) ────────

use crate::socket::reveal_helpers::build_manager_show_responses;
use crate::socket::status_emit::{emit_post_reveal_resolution, send_status_to_manager};
use razzoozle_protocol::game::ExperienceMode;
use razzoozle_protocol::status::Status;

/// Manager-only SHOW_RESPONSES records status even when the manager socket is
/// offline — display experience must not depend on a connected host socket.
#[tokio::test]
async fn wp958f_manager_status_records_without_connected_manager() {
    let quiz = QuizFixture::load().expect("fixture quiz loads");
    let mut game = Game::new(
        "g-958f-nm".into(),
        "NM01".into(),
        "offline-manager-socket".into(),
        "test-quiz".into(),
        quiz,
    );
    game.selected_modes.experience_mode = Some(ExperienceMode::FlowerBattle);
    game.engine.phase = GamePhase::ShowResult;
    let game_ref = Arc::new(Mutex::new(game));

    let (_layer, io) = SocketIo::builder().build_layer();
    io.ns("/", |_socket: socketioxide::extract::SocketRef| {});

    let manager_status = {
        let g = game_ref.lock().unwrap();
        build_manager_show_responses(&g)
    };
    // No manager socket connected — must still record + emit display experience.
    send_status_to_manager(&io, &game_ref, "g-958f-nm", &manager_status);

    let recorded = game_ref.lock().unwrap().last_manager_status.clone();
    assert!(
        recorded.is_some(),
        "last_manager_status must be recorded without a live manager socket"
    );
    assert_eq!(recorded.unwrap().0, Status::ShowResponses);
}

/// Terminal early-finish: resolution must not run after game_complete ownership.
#[tokio::test]
async fn wp958f_terminal_skips_post_reveal_resolution() {
    let quiz = QuizFixture::load().expect("fixture quiz loads");
    let mut game = Game::new(
        "g-958f-term".into(),
        "TM01".into(),
        "manager-socket".into(),
        "test-quiz".into(),
        quiz,
    );
    game.selected_modes.experience_mode = Some(ExperienceMode::FlowerBattle);
    game.engine.phase = GamePhase::Finished;
    game.finish_broadcast_done = true;
    game.flower_battle_effects.victory_resolved = true;
    game.flower_battle_winner_team_ids = Some(vec!["red".into()]);
    let game_ref = Arc::new(Mutex::new(game));

    let (_layer, io) = SocketIo::builder().build_layer();
    io.ns("/", |_socket: socketioxide::extract::SocketRef| {});

    // Must be a no-op (no panic); game_complete remains final.
    emit_post_reveal_resolution(&io, &game_ref, "g-958f-term");
    assert!(game_ref.lock().unwrap().finish_broadcast_done);
    assert_eq!(game_ref.lock().unwrap().engine.phase, GamePhase::Finished);
}

/// Post-tick path: ongoing ShowResult allows resolution emit (no panic, state kept).
#[tokio::test]
async fn wp958f_post_tick_resolution_on_ongoing_show_result() {
    let quiz = QuizFixture::load().expect("fixture quiz loads");
    let mut game = Game::new(
        "g-958f-res".into(),
        "RS01".into(),
        "manager-socket".into(),
        "test-quiz".into(),
        quiz,
    );
    game.selected_modes.experience_mode = Some(ExperienceMode::FlowerBattle);
    game.engine.phase = GamePhase::ShowResult;
    game.flower_battle_effects.set_stage("red", 3);
    game.flower_battle_sun_points.insert("red".into(), 7);
    let game_ref = Arc::new(Mutex::new(game));

    let (_layer, io) = SocketIo::builder().build_layer();
    io.ns("/", |_socket: socketioxide::extract::SocketRef| {});

    emit_post_reveal_resolution(&io, &game_ref, "g-958f-res");

    let g = game_ref.lock().unwrap();
    assert_eq!(g.engine.phase, GamePhase::ShowResult);
    assert_eq!(g.flower_battle_effects.stage_of("red"), 3);
    assert_eq!(g.flower_battle_sun_points.get("red"), Some(&7));
}

/// Resume contract: SHOW_RESPONSES record then post-state resolution stays on ShowResult.
#[tokio::test]
async fn wp958f_resume_answers_locked_then_resolution_order() {
    let quiz = QuizFixture::load().expect("fixture quiz loads");
    let mut game = Game::new(
        "g-958f-resume".into(),
        "RM01".into(),
        "offline-manager".into(),
        "test-quiz".into(),
        quiz,
    );
    game.selected_modes.experience_mode = Some(ExperienceMode::FlowerBattle);
    game.engine.phase = GamePhase::ShowResult;
    game.flower_battle_effects.set_stage("blue", 5);
    let game_ref = Arc::new(Mutex::new(game));

    let (_layer, io) = SocketIo::builder().build_layer();
    io.ns("/", |_socket: socketioxide::extract::SocketRef| {});

    let manager_status = {
        let g = game_ref.lock().unwrap();
        build_manager_show_responses(&g)
    };
    // Live resume order: answers_locked (via manager status) then resolution.
    send_status_to_manager(&io, &game_ref, "g-958f-resume", &manager_status);
    emit_post_reveal_resolution(&io, &game_ref, "g-958f-resume");

    let g = game_ref.lock().unwrap();
    assert_eq!(
        g.last_manager_status.as_ref().unwrap().0,
        Status::ShowResponses
    );
    assert_eq!(g.engine.phase, GamePhase::ShowResult);
    assert_eq!(g.flower_battle_effects.stage_of("blue"), 5);
}

#[tokio::test(start_paused = true)]
async fn per_round_recap_respects_the_game_option_and_finishes_the_last_round() {
    use crate::state::snapshot::{game_from_snapshot, game_to_snapshot};

    for (enabled, classic, last) in [
        (false, true, false),
        (true, false, false),
        (true, true, false),
        (true, true, true),
    ] {
        let (registry, id, game_ref) = registered_game().await;
        let (_layer, io) = SocketIo::builder().build_layer();
        io.ns("/", |_socket: socketioxide::extract::SocketRef| {});
        let index = {
            let mut game = game_ref.lock().unwrap();
            game.selected_modes.round_recap = enabled.then_some(true);
            if !classic {
                game.selected_modes.experience_mode = Some(ExperienceMode::PyramidClimb);
            }
            let mut snapshot = game_to_snapshot(&game);
            let mut restored = game_from_snapshot(&snapshot).unwrap();
            assert_eq!(restored.selected_modes.round_recap == Some(true), enabled);
            snapshot["selectedModes"]
                .as_object_mut()
                .unwrap()
                .remove("roundRecap");
            assert_ne!(
                game_from_snapshot(&snapshot)
                    .unwrap()
                    .selected_modes
                    .round_recap,
                Some(true)
            );

            restored
                .engine
                .quiz
                .questions
                .truncate(if last { 1 } else { 2 });
            game.engine.quiz = restored.engine.quiz;
            assert_eq!(game.engine.quiz.questions.len(), if last { 1 } else { 2 });
            game.auto_mode = true;
            game.add_player("player".into(), "client".into(), "Alice".into(), None)
                .unwrap();
            game.engine.start().unwrap();
            game.engine.show_question(0).unwrap();
            game.engine.open_answers().unwrap();
            game.engine
                .record_answer("client", Some(1), None, None)
                .unwrap();
            game.engine.current_question_index
        };
        let reveal =
            perform_reveal_and_broadcast(game_ref.clone(), id.clone(), io.clone(), false).await;
        let flow = {
            let registry = registry.clone();
            let game_ref = game_ref.clone();
            let id = id.clone();
            tokio::spawn(async move {
                show_round_leaderboard(&io, &registry, &game_ref, &id, index, classic, reveal).await
            })
        };
        tokio::task::yield_now().await;
        tokio::time::advance(Duration::from_secs(RESULT_DWELL_SECS as u64)).await;
        tokio::task::yield_now().await;
        if enabled && classic {
            {
                let mut game = game_ref.lock().unwrap();
                assert_eq!(game.engine.phase, GamePhase::ShowRoundRecap);
                assert_eq!(game.manager_reconnect_status().0, "SHOW_ROUND_RECAP");
                assert_eq!(game.display_join_status().0, "SHOW_ROUND_RECAP");
                let (status, _) = game.player_reconnect_status_for("player");
                assert_eq!(status, "SHOW_RESULT");
                game.display_recap = Some((0, true));
                game.pause_resume.notify_waiters();
            }
            tokio::task::yield_now().await;
            tokio::time::advance(Duration::from_secs(20)).await;
            {
                let mut game = game_ref.lock().unwrap();
                assert_eq!(game.engine.phase, GamePhase::ShowRoundRecap);
                game.display_recap = Some((0, false));
                game.pause_resume.notify_waiters();
                if last {
                    game.cooldown_abort.as_ref().unwrap().notify_one();
                }
            }
        }
        flow.await.unwrap();
        assert_eq!(
            game_ref.lock().unwrap().engine.phase,
            if last {
                GamePhase::Finished
            } else {
                GamePhase::ShowLeaderboard
            }
        );
    }
}

/// Players get no `game:experience` during the game, so the item buttons need
/// `player:pyramidStatus`. Runs the real question opening over real sockets.
#[tokio::test]
async fn pyramid_players_get_their_own_status_before_answers_open_on_wire() {
    use crate::socket::status_emit::tests::PollingSocketClient;
    use razzoozle_protocol::game::ExperienceMode;

    let (clients, io, sockets, server) = PollingSocketClient::connect_many(3).await;
    let (registry, id, game_ref) = registered_game().await;
    let game_id = id.as_str();
    {
        let mut game = game_ref.lock().unwrap();
        game.selected_modes.experience_mode = Some(ExperienceMode::PyramidClimb);
        for (index, team) in ["red", "blue"].into_iter().enumerate() {
            game.add_player(
                sockets[index].id.to_string(),
                format!("client-{team}"),
                team.to_uppercase(),
                None,
            )
            .unwrap();
            game.players[index].team_id = Some(team.into());
            game.engine.players[index].team_id = Some(team.into());
            sockets[index].join(id.clone()).unwrap();
        }
        sockets[2].join(id.clone()).unwrap();
        sockets[2].join(format!("display:{game_id}")).unwrap();
        game.player_item_inventories
            .get_mut("client-red")
            .unwrap()
            .skip = 0;
        // Only blue has climbed, so only blue can be pushed down.
        game.players[1].points = razzoozle_engine::scoring::MAX_POINTS;
        game.engine.players[1].points = razzoozle_engine::scoring::MAX_POINTS;
        game.engine.start().unwrap();
    }

    assert!(open_question(&io, &registry, &game_ref, game_id, 0)
        .await
        .is_some());

    for (index, own, targets, skip) in [
        (0, "red", serde_json::json!(["blue"]), 0),
        (1, "blue", serde_json::json!([]), 1),
    ] {
        let events = clients[index].poll_events().await;
        let statuses: Vec<_> = events
            .iter()
            .enumerate()
            .filter(|(_, (event, _))| event == constants::player::PYRAMID_STATUS)
            .collect();
        assert_eq!(statuses.len(), 1, "{events:?}");
        let (status_at, (_, status)) = statuses[0];
        let answers_at = events
            .iter()
            .position(|(event, payload)| {
                event == constants::game::STATUS && payload["name"] == "SELECT_ANSWER"
            })
            .expect("SELECT_ANSWER on the player socket");
        assert!(status_at < answers_at, "{events:?}");
        assert_eq!(status["teamId"], own);
        assert_eq!(status["targetTeamIds"], targets);
        assert_eq!(status["itemCounts"]["skip"], skip);
        // The display envelope (all standings) must stay off player sockets.
        assert!(
            events
                .iter()
                .all(|(event, _)| event != constants::experience::TRANSITION),
            "{events:?}"
        );
    }
    let display = clients[2].poll_events().await;
    assert!(
        display
            .iter()
            .all(|(event, _)| event != constants::player::PYRAMID_STATUS),
        "{display:?}"
    );

    server.abort();
}

/// The phone HUD used to keep the zeros of the first reconnect payload for the
/// whole game. Every resolution must bring it level with the beamer, and so must
/// a reload. Runs the real question loop and the real reconnect over the wire.
#[tokio::test]
async fn deep_sea_phones_match_the_beamer_after_each_resolution_and_reload_on_wire() {
    use crate::socket::status_emit::tests::PollingSocketClient;

    // Sockets: Ada, Bo, display, Bo after a reload.
    let (clients, io, sockets, server) = PollingSocketClient::connect_many(4).await;
    let mut quiz = QuizFixture::load().expect("fixture quiz loads");
    // A third question, so that neither played round is the last one.
    quiz.questions.push(quiz.questions[0].clone());
    let mut registry = GameRegistry::new(&None, quiz.clone()).await;
    registry.quizzes.insert("test-quiz".into(), quiz);
    let (game_id, _, _) = registry
        .create_game(
            "offline-manager".into(),
            Some("test-quiz".into()),
            "manager-client".into(),
            None,
            false,
            serde_json::json!({"enabled": false}),
            None,
        )
        .unwrap();
    let game_ref = registry.get_game_by_id(&game_id).unwrap();
    let bo_token = {
        let mut game = game_ref.lock().unwrap();
        game.selected_modes.experience_mode = Some(ExperienceMode::DeepSeaEscape);
        game.auto_mode = false;
        game.add_player(
            sockets[0].id.to_string(),
            "client-ada".into(),
            "Ada".into(),
            None,
        )
        .unwrap();
        let bo = game
            .add_player(
                sockets[1].id.to_string(),
                "client-bo".into(),
                "Bo".into(),
                None,
            )
            .unwrap();
        game.engine.start().unwrap();
        bo.player_token.unwrap()
    };
    for socket in &sockets[..3] {
        socket.join(game_id.clone()).unwrap();
    }
    sockets[2].join(format!("display:{game_id}")).unwrap();
    let registry = Arc::new(RwLock::new(registry));
    crate::socket::player::register(
        &sockets[3],
        crate::socket::HandlerCtx {
            registry: registry.clone(),
            io: io.clone(),
            client_id: "client-bo".into(),
            db_pool: None,
            session_token: None,
            satellite_token: None,
            user_cache: Arc::new(RwLock::new(None)),
        },
    );

    // Everything a socket got so far.
    let received = |index: usize| {
        sockets[index].emit("test:done", &true).unwrap();
        let client = &clients[index];
        async move {
            let mut events = Vec::new();
            while !events.iter().any(|(event, _)| event == "test:done") {
                events.extend(client.poll_events().await);
            }
            events
        }
    };
    let payloads = |events: &[(String, serde_json::Value)], name: &str| {
        events
            .iter()
            .filter(|(event, _)| event == name)
            .map(|(_, payload)| payload.clone())
            .collect::<Vec<_>>()
    };
    let reach = |phase: GamePhase| {
        let game_ref = game_ref.clone();
        async move {
            for _ in 0..1_000 {
                if game_ref.lock().unwrap().engine.phase == phase {
                    // Let the loop arm the abort handle of this phase.
                    tokio::time::sleep(Duration::from_millis(500)).await;
                    return;
                }
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
            panic!("{phase:?} never came");
        }
    };

    tokio::time::pause();
    let lifecycle = tokio::spawn(run_lifecycle_from(io, registry, game_id.clone(), 0, false));

    // Both are right first, then only Ada: Bo falls back. From the second round
    // on, Bo plays on the reloaded phone.
    for (round, bo_socket) in [(0, 1), (1, 3)] {
        reach(GamePhase::SelectAnswer).await;
        {
            let mut game = game_ref.lock().unwrap();
            let right = [1, 2][round];
            for (client_id, answer) in [("client-ada", right), ("client-bo", 1)] {
                game.engine
                    .record_answer(client_id, Some(answer), None, None)
                    .unwrap();
            }
        }
        assert!(request_abort(&game_ref, GamePhase::SelectAnswer));
        reach(GamePhase::ShowResult).await;
        tokio::time::resume();

        let display = received(2).await;
        assert!(payloads(&display, constants::player::DEEP_SEA_STATUS).is_empty());
        let resolution = payloads(&display, constants::experience::TRANSITION)
            .into_iter()
            .rfind(|transition| transition["phase"] == "resolution")
            .expect("resolution on the display socket");
        let beamer = &resolution["payload"]["data"]["players"];
        let assert_level_with_beamer = |status: &serde_json::Value| {
            let own_fish = beamer
                .as_array()
                .unwrap()
                .iter()
                .find(|fish| fish["playerId"] == status["playerId"])
                .expect("the beamer shows this player's fish");
            for field in ["progress", "score", "rank", "streak"] {
                assert_eq!(status[field], own_fish[field], "{field}: {status}");
            }
        };

        let mut own_statuses = Vec::new();
        for index in [0, bo_socket] {
            let events = received(index).await;
            // All standings stay off player sockets.
            assert!(payloads(&events, constants::experience::TRANSITION).is_empty());
            let statuses = payloads(&events, constants::player::DEEP_SEA_STATUS);
            assert_eq!(statuses.len(), 1, "one status per round: {statuses:?}");
            assert_eq!(statuses[0]["gameId"], game_id);
            assert_level_with_beamer(&statuses[0]);
            own_statuses.extend(statuses);
        }
        assert_ne!(own_statuses[0]["playerId"], own_statuses[1]["playerId"]);
        assert_eq!(own_statuses[0]["progress"], 1.0);
        let bo_progress = own_statuses[1]["progress"].as_f64().unwrap();
        assert!(bo_progress > 0.0, "{bo_progress}");
        assert_eq!(bo_progress < 0.9, round == 1, "{bo_progress}");

        // Bo reloads and gets the same state back.
        clients[3]
            .emit(
                constants::player::RECONNECT,
                serde_json::json!({ "gameId": game_id, "playerToken": bo_token }),
            )
            .await;
        let state = loop {
            let events = clients[3].poll_events().await;
            if let Some(state) = payloads(&events, constants::player::SUCCESS_RECONNECT).pop() {
                break state;
            }
        };
        assert_eq!(state["deepSeaPlayerStatus"], own_statuses[1]);
        assert_level_with_beamer(&state["deepSeaPlayerStatus"]);

        tokio::time::pause();
        assert!(request_abort(&game_ref, GamePhase::ShowResult));
    }

    lifecycle.abort();
    server.abort();
}

/// A player who reconnects into the open question never saw SHOW_QUESTION, so
/// the replayed SELECT_ANSWER has to carry the tile order itself.
#[tokio::test]
async fn open_question_replay_keeps_the_randomized_tile_order() {
    let (_layer, io) = SocketIo::builder().build_layer();
    io.ns("/", |_socket: socketioxide::extract::SocketRef| {});
    let (registry, id, game_ref) = registered_game().await;
    {
        let mut game = game_ref.lock().unwrap();
        game.add_player("ada-socket".into(), "ada".into(), "Ada".into(), None)
            .unwrap();
        game.engine.set_randomize_answers(true);
        game.engine.start().unwrap();
    }

    assert!(open_question(&io, &registry, &game_ref, &id, 0)
        .await
        .is_some());

    let game = game_ref.lock().unwrap();
    let order = game.engine.current_display_order.clone();
    assert!(order.is_some(), "the fixture question has several answers");
    let (name, data) = game.player_reconnect_status();
    assert_eq!(name, "SELECT_ANSWER");
    assert_eq!(data["displayOrder"], serde_json::json!(order));
}

/// Item grants used to be dropped for every real socket id, and later carried
/// one member's count to the whole team.
#[tokio::test]
async fn pyramid_item_grant_sends_each_member_their_own_count_on_wire() {
    use crate::socket::manager::game_flow::pyramid_items::evaluate_pyramid_item_grants;
    use crate::socket::status_emit::tests::PollingSocketClient;
    use razzoozle_protocol::player::ItemTypeId;

    let (clients, io, sockets, server) = PollingSocketClient::connect_many(2).await;
    let mut game = Game::new(
        "game-grant".into(),
        "GRNT".into(),
        "offline-manager".into(),
        "test-quiz".into(),
        QuizFixture::load().expect("fixture quiz loads"),
    );
    game.selected_modes.experience_mode = Some(ExperienceMode::PyramidClimb);
    for (index, skip) in [0, 2].into_iter().enumerate() {
        let client_id = format!("client-{index}");
        game.add_player(
            sockets[index].id.to_string(),
            client_id.clone(),
            format!("Red {index}"),
            None,
        )
        .unwrap();
        game.players[index].team_id = Some("red".into());
        game.engine.players[index].team_id = Some("red".into());
        game.player_item_inventories
            .entry(client_id)
            .or_default()
            .skip = skip;
    }
    // One Skip pickup within reach, the other slots out of reach.
    for slot in &mut game.pyramid_item_spawns {
        slot.step = if slot.item_id == ItemTypeId::Skip {
            0
        } else {
            9
        };
    }

    for mode in [
        None,
        Some(ExperienceMode::FlowerBattle),
        Some(ExperienceMode::DeepSeaEscape),
    ] {
        game.selected_modes.experience_mode = mode;
        assert!(
            evaluate_pyramid_item_grants(&mut game).is_empty(),
            "{mode:?}"
        );
        assert_eq!(game.player_item_inventories["client-0"].skip, 0);
    }
    game.selected_modes.experience_mode = Some(ExperienceMode::PyramidClimb);
    let events = evaluate_pyramid_item_grants(&mut game);
    emit_pyramid_item_grants(&io, "game-grant", &game, &events);

    for (client, new_count) in clients.iter().zip([1, 3]) {
        let events = client.poll_events().await;
        assert_eq!(events.len(), 1, "{events:?}");
        assert_eq!(events[0].0, constants::player::ITEM_GRANTED);
        assert_eq!(events[0].1["itemId"], "skip");
        assert_eq!(events[0].1["newCount"], new_count);
    }

    server.abort();
}

/// A manual FlowerBattle game whose first question is open for answers. Red has
/// answered and picked acid rain, so the target vote opens once time is up.
/// Blue's socket is real and in the game room. The clock is paused; resume it
/// around wire calls.
struct TargetVoteRound {
    client: crate::socket::status_emit::tests::PollingSocketClient,
    io: SocketIo,
    server: tokio::task::JoinHandle<()>,
    lifecycle: tokio::task::JoinHandle<()>,
    game_ref: Arc<Mutex<Game>>,
    game_id: String,
    blue_token: String,
}

impl TargetVoteRound {
    /// The first question is announced (SHOW_PREPARED) but not shown yet.
    async fn announced() -> Self {
        use crate::socket::status_emit::tests::PollingSocketClient;

        let (client, io, socket, server) = PollingSocketClient::connect().await;
        let quiz = QuizFixture::load().expect("fixture quiz loads");
        let mut registry = GameRegistry::new(&None, quiz.clone()).await;
        registry.quizzes.insert("test-quiz".into(), quiz);
        let (game_id, _, _) = registry
            .create_game(
                "offline-manager".into(),
                Some("test-quiz".into()),
                "manager-client".into(),
                None,
                false,
                serde_json::json!({"enabled": false}),
                None,
            )
            .unwrap();
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        let blue_token = {
            let mut game = game_ref.lock().unwrap();
            game.selected_modes.experience_mode = Some(ExperienceMode::FlowerBattle);
            game.auto_mode = false;
            game.add_player("red-socket".into(), "client-red".into(), "Red".into(), None)
                .unwrap();
            let blue = game
                .add_player(
                    socket.id.to_string(),
                    "client-blue".into(),
                    "Blue".into(),
                    None,
                )
                .unwrap();
            for (index, team) in ["red", "blue"].into_iter().enumerate() {
                game.players[index].team_id = Some(team.into());
                game.engine.players[index].team_id = Some(team.into());
            }
            game.engine.start().unwrap();
            blue.player_token.unwrap()
        };
        registry.index_player_socket(socket.id.to_string(), game_id.clone());
        socket.join(game_id.clone()).unwrap();
        let registry = Arc::new(RwLock::new(registry));
        let ctx = crate::socket::HandlerCtx {
            registry: registry.clone(),
            io: io.clone(),
            client_id: "client-blue".into(),
            db_pool: None,
            session_token: None,
            satellite_token: None,
            user_cache: Arc::new(RwLock::new(None)),
        };
        crate::socket::player::register(&socket, ctx.clone());
        crate::socket::manager::game_flow::register(&socket, ctx);

        tokio::time::pause();
        let lifecycle = tokio::spawn(run_lifecycle_from(
            io.clone(),
            registry,
            game_id.clone(),
            0,
            false,
        ));
        tokio::time::sleep(Duration::from_secs(1)).await;
        Self {
            client,
            io,
            server,
            lifecycle,
            game_ref,
            game_id,
            blue_token,
        }
    }

    async fn open() -> Self {
        let round = Self::announced().await;
        // After 2 s "get ready" and 1 s reading, enter 2 s into the answer window.
        tokio::time::sleep(Duration::from_secs(4)).await;
        round
            .game_ref
            .lock()
            .unwrap()
            .engine
            .record_answer("client-red", Some(1), None, None)
            .unwrap();
        round.pick_acid_rain("red");
        round
    }

    async fn untimed() -> Self {
        tokio::time::resume();
        let round = Self::announced().await;
        {
            let mut game = round.game_ref.lock().unwrap();
            game.selected_modes.time_limit = Some(false);
            game.engine.set_time_limit(false);
        }
        tokio::time::sleep(Duration::from_secs(4)).await;
        round
    }

    /// The team's only player picks acid rain from an offer; its window is over.
    fn pick_acid_rain(&self, team: &str) {
        use razzoozle_engine::flower_battle::{VoteChoice, OPTION_ACID_RAIN, OPTION_SUNBEAM};

        self.offer_powerups(team, &[OPTION_SUNBEAM, OPTION_ACID_RAIN], 1_000);
        let mut game = self.game_ref.lock().unwrap();
        assert_eq!(game.engine.phase, GamePhase::SelectAnswer);
        game.flower_battle_votes
            .get_mut(team)
            .unwrap()
            .vote(format!("client-{team}"), VoteChoice::PowerupOption(1), 500)
            .unwrap();
    }

    fn offer_powerups(&self, team: &str, options: &[&str], expires_at: i64) {
        use razzoozle_engine::flower_battle::VoteState;

        let mut game = self.game_ref.lock().unwrap();
        game.flower_battle_offers.insert(
            (self.game_id.clone(), team.into(), 0),
            razzoozle_protocol::experience::PowerupOffer {
                id: format!("offer-{team}"),
                offer_type: options.join(","),
                expires_at,
            },
        );
        let options = options.iter().map(|option| option.to_string()).collect();
        game.flower_battle_votes.insert(
            team.into(),
            VoteState::new_powerup(expires_at, 1, options, team),
        );
    }

    fn phase(&self) -> GamePhase {
        self.game_ref.lock().unwrap().engine.phase
    }

    /// Let the question time out and stop in the middle of the 12 s target vote.
    async fn reach_target_vote(&self) {
        tokio::time::sleep(Duration::from_secs(12)).await;
        assert_eq!(self.phase(), GamePhase::SelectAnswer);
        assert_eq!(
            self.game_ref.lock().unwrap().flower_battle_votes["red"].kind,
            razzoozle_engine::flower_battle::VoteKind::Target
        );
    }

    /// Reads Blue's wire events in real time up to the first match; returns all read.
    async fn events_until(
        &self,
        last: impl Fn(&str, &serde_json::Value) -> bool,
    ) -> Vec<(String, serde_json::Value)> {
        tokio::time::resume();
        let mut events: Vec<(String, serde_json::Value)> = vec![];
        while !events.iter().any(|(event, data)| last(event, data)) {
            events.extend(self.client.poll_events().await);
        }
        tokio::time::pause();
        events
    }

    async fn blue_emits(&self, event: &str, payload: serde_json::Value) {
        tokio::time::resume();
        self.client.emit(event, payload).await;
        tokio::time::pause();
    }

    /// Blue comes back into the game over the wire; returns the handler's events.
    async fn blue_reconnects(&self) -> Vec<(String, serde_json::Value)> {
        self.blue_emits(
            constants::player::RECONNECT,
            serde_json::json!({"gameId": self.game_id, "playerToken": self.blue_token}),
        )
        .await;
        // The player count is the last event of the handler.
        let mut events = self
            .events_until(|event, _| event == constants::game::TOTAL_PLAYERS)
            .await;
        let state_at = events
            .iter()
            .position(|(event, _)| event == constants::player::SUCCESS_RECONNECT)
            .expect("state of the running game");
        events.split_off(state_at)
    }

    /// Blue answers over the wire. True if the server took the answer.
    async fn blue_answers(&self) -> bool {
        tokio::time::resume();
        self.client
            .emit(
                constants::player::SELECTED_ANSWER,
                serde_json::json!({
                    "gameId": self.game_id,
                    "data": {"answerKey": 1, "playerToken": self.blue_token}
                }),
            )
            .await;
        let accepted = loop {
            let events = self.client.poll_events().await;
            // The closed question sends the same WAIT as an accepted answer.
            let recorded = self
                .game_ref
                .lock()
                .unwrap()
                .engine
                .current_answers
                .contains_key("client-blue");
            if recorded
                && events.iter().any(|(event, payload)| {
                    event == constants::game::STATUS && payload["name"] == "WAIT"
                })
            {
                break true;
            }
            if events.iter().any(|(event, payload)| {
                event == constants::game::ERROR_MESSAGE && payload == "errors:game.answerTooLate"
            }) {
                break false;
            }
        };
        tokio::time::pause();
        accepted
    }

    async fn host_adds_time(&self) -> bool {
        self.host_adjusts_timer(5).await
    }

    /// Blue's socket moves the timer as the host. True if it moved.
    async fn host_adjusts_timer(&self, delta_seconds: i64) -> bool {
        let (deadline_ms, host_token) = {
            let mut game = self.game_ref.lock().unwrap();
            game.manager_socket_id = game.players[1].id.clone();
            (game.deadline_ms, game.host_token.clone())
        };
        tokio::time::resume();
        self.client
            .emit(
                constants::manager::ADJUST_TIMER,
                serde_json::json!({
                    "gameId": self.game_id,
                    "hostToken": host_token,
                    "deltaSeconds": delta_seconds
                }),
            )
            .await;
        // The handler answers nothing when it declines, so give it time to run.
        tokio::time::sleep(Duration::from_millis(200)).await;
        tokio::time::pause();
        self.game_ref.lock().unwrap().deadline_ms != deadline_ms
    }

    /// The manual result holds until the host confirms the advance.
    async fn assert_manual_result_dwell(&self) {
        let step = Duration::from_millis(10);
        for _ in 0..2_000 {
            if self.phase() != GamePhase::SelectAnswer {
                break;
            }
            tokio::time::sleep(step).await;
        }
        assert_eq!(self.phase(), GamePhase::ShowResult);
        tokio::time::sleep(Duration::from_secs(3601)).await;
        assert_eq!(
            self.phase(),
            GamePhase::ShowResult,
            "the result was cut short"
        );
        // The virtual hour expired the simulated socket's heartbeat.
        assert!(
            crate::socket::manager::game_state::handle_show_leaderboard_action(
                &self.io,
                &mut self.game_ref.lock().unwrap(),
                &self.game_id,
                None,
            )
        );
        for _ in 0..10 {
            if self.phase() == GamePhase::ShowQuestion {
                break;
            }
            tokio::time::sleep(step).await;
        }
        assert_eq!(self.phase(), GamePhase::ShowQuestion);
        assert_eq!(
            self.game_ref.lock().unwrap().engine.current_question_index,
            1
        );
    }
}

impl Drop for TargetVoteRound {
    fn drop(&mut self) {
        self.lifecycle.abort();
        self.server.abort();
    }
}

#[tokio::test]
async fn late_answer_during_the_target_vote_is_rejected_and_keeps_the_result() {
    let round = TargetVoteRound::open().await;
    round.reach_target_vote().await;
    // Moving the timer now must not reopen the question.
    round.game_ref.lock().unwrap().shift_deadline(30);

    assert!(!round.blue_answers().await, "the late answer was taken");
    assert!(!round
        .game_ref
        .lock()
        .unwrap()
        .engine
        .current_answers
        .contains_key("client-blue"));

    round.assert_manual_result_dwell().await;
}

fn is_waiting_for_answers(status: &serde_json::Value) -> bool {
    status["name"] == "WAIT" && status["data"]["text"] == "game:waitingForAnswers"
}

fn payload_of<'a>(
    events: &'a [(String, serde_json::Value)],
    name: &str,
) -> Option<&'a serde_json::Value> {
    events
        .iter()
        .find(|(event, _)| event == name)
        .map(|(_, payload)| payload)
}

#[tokio::test(start_paused = true)]
async fn untimed_question_waits_for_the_host() {
    let round = TargetVoteRound::untimed().await;
    let events = round
        .events_until(|event, data| {
            event == constants::game::STATUS && data["name"] == "SELECT_ANSWER"
        })
        .await;
    assert!(payload_of(&events, constants::game::COOLDOWN).is_none());
    // Jump in one step so the polling socket does not miss a heartbeat.
    tokio::time::advance(Duration::from_secs(25 * 3600)).await;
    tokio::task::yield_now().await;
    assert_eq!(round.phase(), GamePhase::SelectAnswer);
    {
        let mut game = round.game_ref.lock().unwrap();
        assert!(game.answer_window_open());
        game.engine
            .record_answer("client-red", Some(1), None, None)
            .unwrap();
    }
    assert!(round.blue_answers().await);
    tokio::time::sleep(Duration::from_secs(2)).await;
    assert!(round.game_ref.lock().unwrap().answer_window_open());

    let host_token = {
        let mut game = round.game_ref.lock().unwrap();
        game.manager_socket_id = game.players[1].id.clone();
        game.host_token.clone()
    };
    tokio::time::resume();
    for (command, expected) in [
        (
            constants::manager::ADJUST_TIMER,
            serde_json::json!("errors:game.commandOutdated"),
        ),
        (constants::manager::ABORT_QUIZ, serde_json::json!(true)),
    ] {
        round
            .client
            .emit_with_ack(
                command,
                Some(serde_json::json!({
                    "gameId": round.game_id, "hostToken": host_token, "deltaSeconds": 10
                })),
            )
            .await;
        loop {
            let packets = round.client.poll_packets().await;
            assert!(!packets.contains(constants::game::COOLDOWN));
            if let Some(ack) = packets.split('\u{1e}').find_map(|p| p.strip_prefix("431")) {
                assert_eq!(
                    serde_json::from_str::<serde_json::Value>(ack).unwrap()[0],
                    expected
                );
                break;
            }
        }
    }
    tokio::time::pause();
    tokio::time::sleep(Duration::from_secs(2)).await;
    let game = round.game_ref.lock().unwrap();
    assert_eq!(game.engine.phase, GamePhase::ShowResult);
    assert_eq!(game.engine.result_for("client-blue").unwrap().points, 1000);
}

fn assert_untimed(data: &serde_json::Value) {
    assert_eq!(data["timeLimit"], false);
    assert_eq!(data["time"], 3600);
    assert!(data.get("answerDeadlineAtServerMs").is_none());
}

#[tokio::test(start_paused = true)]
async fn untimed_target_vote_closes_the_question_without_a_countdown() {
    let round = TargetVoteRound::untimed().await;
    round.pick_acid_rain("red");
    assert!(request_abort(&round.game_ref, GamePhase::SelectAnswer));
    tokio::time::sleep(Duration::from_secs(2)).await;
    let events = round
        .events_until(|event, data| {
            event == constants::game::STATUS && is_waiting_for_answers(data)
        })
        .await;
    assert!(payload_of(&events, constants::game::COOLDOWN).is_none());
}

#[tokio::test(start_paused = true)]
async fn untimed_select_answer_is_safe_for_old_phones() {
    let round = TargetVoteRound::untimed().await;
    let events = round
        .events_until(|event, data| {
            event == constants::game::STATUS && data["name"] == "SELECT_ANSWER"
        })
        .await;
    let (_, open) = events
        .iter()
        .find(|(_, status)| status["name"] == "SELECT_ANSWER")
        .unwrap();
    assert_untimed(&open["data"]);
    let reconnect = round.blue_reconnects().await;
    assert_untimed(&reconnect[0].1["status"]["data"]);
    let game = round.game_ref.lock().unwrap();
    assert_untimed(&game.manager_reconnect_status().1);
    let display = crate::socket::status_emit::build_current_experience_transition(
        &game,
        ExperienceMode::FlowerBattle,
    );
    assert_eq!(display.phase_duration_ms, None);
}

#[tokio::test(start_paused = true)]
async fn timed_select_answer_is_unchanged() {
    let (_, game, task) = reading_round(None, false).await;
    tokio::time::sleep(Duration::from_secs(5)).await;
    let game = game.lock().unwrap();
    for (name, data) in [game.player_reconnect_status(), game.display_join_status()] {
        assert_eq!(name, "SELECT_ANSWER");
        assert!(data.get("timeLimit").is_none());
        assert_eq!(data["time"], 10);
        assert_eq!(
            data["answerDeadlineAtServerMs"],
            data["questionStartAtServerMs"].as_i64().unwrap() + 10_000
        );
    }
    task.abort();
}

#[tokio::test(start_paused = true)]
async fn restored_untimed_question_stays_open() {
    use crate::state::snapshot::{game_from_snapshot, game_to_snapshot, resume_plan_from_snapshot};
    use razzoozle_protocol::status::RoundRecapKey;

    let (registry, game_ref, task) = reading_round(None, false).await;
    {
        let mut game = game_ref.lock().unwrap();
        game.auto_mode = false;
        game.selected_modes.round_recap = Some(true);
        game.selected_modes.time_limit = Some(false);
        game.engine.set_time_limit(false);
    }
    tokio::time::sleep(Duration::from_secs(6)).await;
    let snapshot = game_to_snapshot(&game_ref.lock().unwrap());
    task.abort();
    let _ = task.await;
    tokio::time::advance(Duration::from_secs(2 * 86_400)).await;
    let (_, io) = SocketIo::builder().build_layer();
    io.ns("/", || {});
    let resume = |snapshot: &serde_json::Value| {
        let plan = resume_plan_from_snapshot(snapshot).unwrap();
        *game_ref.lock().unwrap() = game_from_snapshot(snapshot).unwrap();
        tokio::spawn(resume_game_lifecycle(io.clone(), registry.clone(), plan))
    };
    let task = resume(&snapshot);
    tokio::time::sleep(Duration::from_secs(30)).await;
    let closed = {
        let mut game = game_ref.lock().unwrap();
        assert!(game.answer_window_open());
        assert_untimed(&game.display_join_status().1);
        game.engine.set_clock_ms(timing::now_ms() + 600_000);
        game.engine
            .record_answer("ada", Some(1), None, None)
            .unwrap();
        game.close_answer_window();
        game_to_snapshot(&game)
    };
    task.abort();
    let _ = task.await;
    let task = resume(&closed);
    assert!(!game_ref.lock().unwrap().answer_window_open());
    tokio::time::sleep(Duration::from_secs(12)).await;
    let game = game_ref.lock().unwrap();
    assert_eq!(game.engine.phase, GamePhase::ShowResult);
    assert_eq!(game.engine.result_for("ada").unwrap().points, 1000);
    let GameStatus::ShowResponses(manager) = build_manager_show_responses(&game) else {
        panic!("expected ShowResponses");
    };
    let phone = &game.last_show_result_data[&game.players[0].id];
    for recap in [&manager.round_recap, &phone.round_recap] {
        let keys: Vec<_> = recap
            .as_ref()
            .unwrap()
            .iter()
            .map(|award| award.key)
            .collect();
        assert_eq!(keys, [RoundRecapKey::HighestRoundScore]);
    }
    task.abort();
}

#[tokio::test(start_paused = true)]
async fn untimed_flower_growth_ignores_speed() {
    let (_, io) = SocketIo::builder().build_layer();
    io.ns("/", || {});
    for elapsed in [1_000, 600_000] {
        let (_, id, game_ref) = registered_game().await;
        {
            let mut game = game_ref.lock().unwrap();
            game.selected_modes.experience_mode = Some(ExperienceMode::FlowerBattle);
            game.selected_modes.time_limit = Some(false);
            game.engine.set_time_limit(false);
            for i in 0..10 {
                let name = format!("p{i}");
                game.add_player(name.clone(), name.clone(), name, None)
                    .unwrap();
                game.engine.players[i].team_id = Some("red".into());
            }
            game.engine.start().unwrap();
            game.engine.show_question(0).unwrap();
            game.engine.open_answers().unwrap();
            game.engine.set_clock_ms(elapsed);
            for i in 0..10 {
                game.engine
                    .record_answer(&format!("p{i}"), Some(i32::from(i < 9)), None, None)
                    .unwrap();
            }
        }
        perform_reveal_and_broadcast(game_ref.clone(), id, io.clone(), true).await;
        let game = game_ref.lock().unwrap();
        assert_eq!(game.flower_battle_effects.stage_of("red"), 3);
        assert_eq!(
            game.engine.players.iter().map(|p| p.points).sum::<i32>(),
            9000
        );
    }
}

/// Blue has not answered when time is up and must not keep an open question on
/// screen for the 12 s of the target vote.
#[tokio::test]
async fn target_vote_closes_the_question_on_every_player_screen() {
    let round = TargetVoteRound::open().await;
    round.reach_target_vote().await;

    let events = round
        .events_until(|event, data| {
            event == constants::game::STATUS && is_waiting_for_answers(data)
        })
        .await;

    let (_, countdown) = events
        .iter()
        .rfind(|(event, _)| event == constants::game::COOLDOWN)
        .expect("countdown on the player socket");
    assert_eq!(countdown, 0, "{events:?}");
}

/// Whoever comes back during the target vote gets the closed question, and the
/// vote of their own team exactly as the live screens have it.
#[tokio::test]
async fn reconnect_during_the_target_vote_gets_the_closed_question_and_the_vote() {
    use constants::flower_battle::{
        POWERUP_SELECTED, POWERUP_VOTE_ACK, SUBMIT_POWERUP_TARGET_VOTE,
    };

    let round = TargetVoteRound::open().await;
    let open = round.blue_reconnects().await;
    assert_eq!(open[0].1["status"]["name"], "SELECT_ANSWER", "{open:?}");
    assert_eq!(payload_of(&open, POWERUP_SELECTED), None);

    round.pick_acid_rain("blue");
    round.reach_target_vote().await;
    let live = round
        .events_until(|event, data| event == POWERUP_SELECTED && data["teamId"] == "blue")
        .await;
    let (_, live_vote) = live
        .iter()
        .find(|(event, data)| event == POWERUP_SELECTED && data["teamId"] == "blue")
        .unwrap();
    assert_eq!(live_vote["targetVote"]["candidates"][0]["teamId"], "red");

    let back = round.blue_reconnects().await;
    assert!(is_waiting_for_answers(&back[0].1["status"]), "{back:?}");
    assert_eq!(back[0].1["alreadyAnswered"], false);
    assert_eq!(payload_of(&back, POWERUP_SELECTED), Some(live_vote));

    // The vote still counts, and is not offered again afterwards.
    round
        .blue_emits(
            SUBMIT_POWERUP_TARGET_VOTE,
            serde_json::json!({
                "gameId": round.game_id,
                "targetTeamId": "red",
                "playerToken": round.blue_token,
                "clientMessageId": "vote"
            }),
        )
        .await;
    let voted = round
        .events_until(|event, _| event == POWERUP_VOTE_ACK)
        .await;
    assert_eq!(
        payload_of(&voted, POWERUP_VOTE_ACK).unwrap()["accepted"],
        true
    );
    let again = round.blue_reconnects().await;
    assert!(is_waiting_for_answers(&again[0].1["status"]), "{again:?}");
    assert_eq!(payload_of(&again, POWERUP_SELECTED), None);
}

/// The host may remove the last player of a team that can already be chosen. The
/// live screens keep that team, so a device that comes back needs it too.
#[tokio::test]
async fn reconnect_keeps_a_target_whose_last_player_was_removed() {
    use constants::flower_battle::POWERUP_SELECTED;

    let round = TargetVoteRound::open().await;
    round.pick_acid_rain("blue");
    round.reach_target_vote().await;
    let live = round
        .events_until(|event, data| event == POWERUP_SELECTED && data["teamId"] == "blue")
        .await;
    let (_, live_vote) = live
        .iter()
        .find(|(event, data)| event == POWERUP_SELECTED && data["teamId"] == "blue")
        .unwrap();
    assert_eq!(
        live_vote["targetVote"]["candidates"],
        serde_json::json!([{"teamId": "red", "shielded": false, "selectable": true}])
    );

    crate::socket::manager::players::remove_kicked_player(
        &mut round.game_ref.lock().unwrap(),
        "red-socket",
    )
    .unwrap();

    let back = round.blue_reconnects().await;
    assert_eq!(payload_of(&back, POWERUP_SELECTED), Some(live_vote));
}

/// The host cuts the time short on the last tick. A second thread closes the
/// question as soon as the timer handler lets go of the lock, like the lifecycle
/// does on the server's other worker threads.
#[tokio::test]
async fn shortened_timer_never_reopens_the_closed_question() {
    for _ in 0..5 {
        let round = TargetVoteRound::open().await;
        let (io, game_ref, game_id) = (
            round.io.clone(),
            round.game_ref.clone(),
            round.game_id.clone(),
        );
        let deadline_ms = game_ref.lock().unwrap().deadline_ms;
        let closing = std::thread::spawn(move || {
            let started = std::time::Instant::now();
            while started.elapsed() < Duration::from_secs(20) {
                let Ok(mut game) = game_ref.try_lock() else {
                    std::hint::spin_loop();
                    continue;
                };
                if game.deadline_ms != deadline_ms {
                    game.deadline_instant = None;
                    flower_battle_votes_tick::show_question_closed(&io, &game, &game_id);
                    return;
                }
                drop(game);
                std::thread::yield_now();
            }
            panic!("the host's timer change never arrived");
        });

        assert!(round.host_adjusts_timer(-60).await);
        closing.join().unwrap();

        round
            .io
            .to(round.game_id.clone())
            .emit("test:end", &())
            .ok();
        let events = round.events_until(|event, _| event == "test:end").await;
        let statuses: Vec<_> = events
            .iter()
            .filter(|(event, _)| event == constants::game::STATUS)
            .map(|(_, status)| status["name"].as_str().unwrap())
            .collect();
        assert!(statuses.contains(&"SELECT_ANSWER"), "{statuses:?}");
        assert_eq!(statuses.last(), Some(&"WAIT"), "{statuses:?}");
        // The next round opens its own socket in real time.
        tokio::time::resume();
    }
}

tokio::task_local! {
    static OPEN_BARRIER: (tokio::sync::mpsc::Sender<i64>, std::sync::mpsc::Receiver<()>);
}

pub(super) fn before_open_status(deadline_ms: i64) {
    let _ = OPEN_BARRIER.try_with(|(opened, go)| {
        opened.try_send(deadline_ms).unwrap();
        tokio::task::block_in_place(|| go.recv_timeout(Duration::from_secs(5))).unwrap();
    });
}

/// The host moves the timer the moment the question opens. The opening status
/// must reach the device before the adjustment, even with the request in flight.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn an_open_question_is_already_on_screen_with_its_deadline() {
    use crate::socket::test_support::{connect_with_role, empty_registry};

    let registry = empty_registry().await;
    let (host, socket, ctx, server) = connect_with_role(1, "admin", "host", registry.clone()).await;
    let io = ctx.io.clone();
    crate::socket::manager::game_flow::register_adjust_timer(&socket, ctx);
    let (game_id, _, token) = {
        let mut registry = registry.write().await;
        registry
            .quizzes
            .insert("quiz".into(), QuizFixture::load().unwrap());
        registry
            .create_game(
                socket.id.to_string(),
                Some("quiz".into()),
                "host".into(),
                Some(1),
                false,
                serde_json::Value::Null,
                None,
            )
            .unwrap()
    };
    socket.join(game_id.clone()).unwrap();
    let game_ref = registry.read().await.get_game_by_id(&game_id).unwrap();
    {
        let mut game = game_ref.lock().unwrap();
        game.add_player("phone".into(), "ada".into(), "Ada".into(), None)
            .unwrap();
        game.engine.start().unwrap();
    }
    let (opened, mut deadline) = tokio::sync::mpsc::channel(1);
    let (go, wait) = std::sync::mpsc::sync_channel(1);
    let game = game_ref.clone();
    let id = game_id.clone();
    let opening = tokio::spawn(OPEN_BARRIER.scope((opened, wait), async move {
        open_question(&io, &registry, &game, &id, 0).await
    }));

    tokio::time::timeout(Duration::from_secs(10), async {
        let original = deadline.recv().await.unwrap();
        // If opening released the lock early, let the handler send first so the
        // stale deadline will reliably be the last status on the wire.
        let can_overtake = game_ref.try_lock().is_ok();
        host.emit(
            constants::manager::ADJUST_TIMER,
            serde_json::json!({"gameId": game_id, "hostToken": token, "deltaSeconds": 5}),
        )
        .await;
        let mut deadlines = Vec::new();
        if !can_overtake {
            go.send(()).unwrap();
        }
        while deadlines.len() < 2 {
            for (event, status) in host.poll_events().await {
                if event == constants::game::STATUS && status["name"] == "SELECT_ANSWER" {
                    deadlines.push(status["data"]["answerDeadlineAtServerMs"].as_i64().unwrap());
                    if can_overtake && deadlines.len() == 1 {
                        go.send(()).unwrap();
                    }
                }
            }
        }
        assert!(opening.await.unwrap().is_some());
        assert_eq!(deadlines, [original, original + 5_000]);
        assert_eq!(game_ref.lock().unwrap().deadline_ms, original + 5_000);
    })
    .await
    .expect("opening and timer adjustment reach the host");
    server.abort();
}

/// Live screens keep an open offer during "Question N of M" and drop it with the
/// question. A device that comes back must see the same.
#[tokio::test]
async fn reconnect_keeps_the_open_offer_until_the_question_is_shown() {
    use constants::flower_battle::POWERUP_OFFERED;

    let round = TargetVoteRound::announced().await;
    let expires_at = crate::state::get_now_ms() as i64 + 60_000;
    round.offer_powerups("blue", &["sunbeam"], expires_at);

    let announced = round.blue_reconnects().await;
    assert_eq!(announced[0].1["status"]["name"], "SHOW_PREPARED");
    let offer = payload_of(&announced, POWERUP_OFFERED).expect("offer is still open");
    assert_eq!(offer["offer"]["id"], "offer-blue");

    tokio::time::sleep(Duration::from_secs(3)).await;
    let shown = round.blue_reconnects().await;
    assert_eq!(shown[0].1["status"]["name"], "SELECT_ANSWER");
    assert_eq!(payload_of(&shown, POWERUP_OFFERED), None, "{shown:?}");
}

/// The host keeps clicking until the phase changes. Several threads contend for
/// the lock, so clicks also land between any two locks taken for the reveal.
#[tokio::test]
async fn host_reveal_up_to_the_phase_change_does_not_skip_the_result() {
    for _ in 0..10 {
        let round = TargetVoteRound::open().await;
        round.reach_target_vote().await;

        let clicks: Vec<_> = (0..4)
            .map(|_| {
                let game_ref = round.game_ref.clone();
                std::thread::spawn(move || {
                    // What manager:revealAnswer and manager:skipQuestion call.
                    while request_abort(&game_ref, GamePhase::SelectAnswer) {}
                })
            })
            .collect();

        round.assert_manual_result_dwell().await;
        for click in clicks {
            click.join().unwrap();
        }
        tokio::time::resume();
    }
}

#[tokio::test]
async fn host_cannot_add_time_once_the_answer_window_is_closed() {
    let round = TargetVoteRound::open().await;
    assert!(round.host_adds_time().await);

    // The question now runs 5 s longer.
    tokio::time::sleep(Duration::from_secs(5)).await;
    round.reach_target_vote().await;
    assert!(!round.host_adds_time().await, "a closed question got time");
}

/// The answer window ends at the published deadline: not at the last full
/// second before it, and not at the next countdown tick after it.
#[tokio::test]
async fn answers_count_until_the_exact_deadline() {
    for (left_ms, expected) in [(300, true), (-200, false)] {
        let round = TargetVoteRound::open().await;
        // Ticks at full seconds, deadline half a second before the last one.
        // 8 s of answer time are left, 7.5 s after this.
        {
            let mut game = round.game_ref.lock().unwrap();
            let deadline = game.deadline_instant.unwrap() - Duration::from_millis(500);
            game.deadline_instant = Some(deadline);
        }
        tokio::time::sleep(Duration::from_millis((7_500 - left_ms) as u64)).await;
        assert_eq!(round.phase(), GamePhase::SelectAnswer);

        assert_eq!(
            round.blue_answers().await,
            expected,
            "{left_ms} ms before the deadline"
        );
        // The next round opens its own socket in real time.
        tokio::time::resume();
    }
}

#[tokio::test]
async fn last_answer_in_time_still_ends_the_question_early() {
    let round = TargetVoteRound::open().await;
    round.game_ref.lock().unwrap().flower_battle_votes.clear();

    assert!(round.blue_answers().await);

    // About 8 s of answer time are left.
    tokio::time::sleep(Duration::from_secs(2)).await;
    assert_eq!(round.phase(), GamePhase::ShowResult);
}
