use super::*;
use crate::socket::status_emit::tests::PollingSocketClient;
use crate::state::{GameRegistry, QuizFixture};
use serde_json::{json, Value};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::oneshot;
use tokio::sync::RwLock;

struct DelayedRoster {
    socket_id: String,
    reached: oneshot::Sender<()>,
    resume: oneshot::Receiver<()>,
}

static DELAYED_ROSTER: std::sync::Mutex<Option<DelayedRoster>> = std::sync::Mutex::new(None);

pub(super) async fn before_publish_total_players(socket: &SocketRef) {
    let delayed = {
        let mut pending = DELAYED_ROSTER.lock().unwrap();
        if pending
            .as_ref()
            .is_some_and(|gate| gate.socket_id == socket.id.to_string())
        {
            pending.take()
        } else {
            None
        }
    };
    if let Some(delayed) = delayed {
        let _ = delayed.reached.send(());
        let _ = delayed.resume.await;
    }
}

async fn registry_with_quiz() -> GameRegistry {
    let quiz = QuizFixture::load().unwrap();
    let mut registry = GameRegistry::new(&None, quiz.clone()).await;
    registry.quizzes.insert("test-quiz".into(), quiz);
    registry
}

async fn poll_through(client: &PollingSocketClient, end: &[&str]) -> Vec<(String, Value)> {
    let mut events = Vec::new();
    loop {
        let batch = client.poll_events().await;
        let done = batch.iter().any(|(event, _)| end.contains(&event.as_str()));
        events.extend(batch);
        if done {
            return events;
        }
    }
}

#[tokio::test]
async fn delayed_join_publishes_the_current_roster_after_a_later_join() {
    let (clients, io, sockets, server) = PollingSocketClient::connect_many(3).await;
    let _server = crate::socket::test_support::AbortOnDrop(server);
    let mut registry = registry_with_quiz().await;
    let game_id = create_test_game(&mut registry);
    let game_ref = registry.get_game_by_id(&game_id).unwrap();
    {
        let mut game = game_ref.lock().unwrap();
        game.add_player("mia".into(), "mia".into(), "Mia".into(), None)
            .unwrap();
        game.engine.start().unwrap();
        game.engine.show_question(0).unwrap();
        game.engine.open_answers().unwrap();
        game.deadline_instant = Some(tokio::time::Instant::now() + Duration::from_secs(20));
    }
    sockets[2].join(game_id.clone());
    let registry = Arc::new(RwLock::new(registry));
    let (reached, waiting) = oneshot::channel();
    let (release, resume) = oneshot::channel();
    *DELAYED_ROSTER.lock().unwrap() = Some(DelayedRoster {
        socket_id: sockets[0].id.to_string(),
        reached,
        resume,
    });

    for (socket, name) in sockets.iter().zip(["Zoe", "Ben"]) {
        register_login(socket, handler_ctx(&registry, &io, name, None));
    }
    let login = |name| json!({ "gameId": game_id, "data": { "username": name } });
    let published_total = || async {
        poll_through(&clients[2], &[constants::game::TOTAL_PLAYERS])
            .await
            .into_iter()
            .find(|(event, _)| event == constants::game::TOTAL_PLAYERS)
            .unwrap()
            .1
    };

    clients[0]
        .emit(constants::player::LOGIN, login("Zoe"))
        .await;
    tokio::time::timeout(Duration::from_secs(2), waiting)
        .await
        .unwrap()
        .unwrap();
    clients[1]
        .emit(constants::player::LOGIN, login("Ben"))
        .await;
    assert_eq!(published_total().await, 3);
    release.send(()).unwrap();
    assert_eq!(published_total().await, 3);
}

#[tokio::test]
async fn free_text_login_rebinds_disconnected_slot_at_capacity() {
    let (clients, io, sockets, server) = PollingSocketClient::connect_many(2).await;
    let mut registry = registry_with_quiz().await;
    let (game_id, _, _) = registry
        .create_game(
            "offline-manager".into(),
            Some("test-quiz".into()),
            "manager-client".into(),
            None,
            false,
            json!({ "enabled": false }),
            None,
        )
        .unwrap();
    let game_ref = registry.get_game_by_id(&game_id).unwrap();
    let old_token = {
        let mut game = game_ref.lock().unwrap();
        let player = game
            .add_player(
                "old-socket".into(),
                "tablet".into(),
                "Alice".into(),
                Some("dicebear:old".into()),
            )
            .unwrap();
        game.engine.start().unwrap();
        game.engine.show_question(0).unwrap();
        game.engine.open_answers().unwrap();
        // An open question has a server deadline. Without one the window counts
        // as closed, and a reconnect during a target vote is a waiting screen.
        game.deadline_instant =
            Some(tokio::time::Instant::now() + std::time::Duration::from_secs(20));
        game.player_cap = Some(1);
        game.players[0].team_id = Some("red".into());
        game.engine.players[0].team_id = Some("red".into());
        game.engine.players[0].points = 500;
        game.engine
            .record_answer("tablet", Some(0), None, None)
            .unwrap();
        game.record_last_manager_status(
            &serde_json::from_value(json!({
                "name": "SELECT_ANSWER",
                "data": { "question": "Open?", "time": 20, "totalPlayer": 1 }
            }))
            .unwrap(),
        );
        player.player_token.unwrap()
    };
    registry.index_player_socket("old-socket".into(), game_id.clone());
    registry
        .mark_player_disconnected("old-socket", false)
        .unwrap();
    let registry = Arc::new(RwLock::new(registry));
    for (socket, client_id) in sockets.iter().zip(["tablet", "other-tablet"]) {
        register_login(
            socket,
            HandlerCtx {
                registry: registry.clone(),
                io: io.clone(),
                client_id: client_id.into(),
                db_pool: None,
                session_token: None,
                satellite_token: None,
                user_cache: Arc::new(RwLock::new(None)),
            },
        );
    }
    let payload = json!({ "gameId": game_id, "data": { "username": "Alice" } });

    clients[0]
        .emit(constants::player::LOGIN, payload.clone())
        .await;
    let events = poll_through(
        &clients[0],
        &[
            constants::game::ERROR_MESSAGE,
            constants::game::TOTAL_PLAYERS,
        ],
    )
    .await;
    let joined = events
        .iter()
        .find(|(event, _)| event == constants::game::SUCCESS_JOIN)
        .unwrap_or_else(|| panic!("same device should rejoin at capacity: {events:?}"));
    let new_token = joined.1["playerToken"].as_str().unwrap();
    assert_ne!(new_token, old_token);
    let state = &events
        .iter()
        .find(|(event, _)| event == constants::player::SUCCESS_RECONNECT)
        .expect("running game state")
        .1;
    assert_eq!(state["status"]["name"], "SELECT_ANSWER");
    assert_eq!(state["alreadyAnswered"], true);
    assert_eq!(state["player"]["points"], 500);
    {
        let mut game = game_ref.lock().unwrap();
        assert_eq!(game.players.len(), 1);
        assert_eq!(game.engine.players.len(), 1);
        for player in [&game.players[0], &game.engine.players[0]] {
            assert_eq!(player.id, sockets[0].id.to_string());
            assert!(player.connected);
            assert_eq!(player.player_token.as_deref(), Some(new_token));
            assert_eq!(player.team_id.as_deref(), Some("red"));
            assert_eq!(player.avatar.as_deref(), Some("dicebear:old"));
        }
        game.player_cap = Some(2);
        // Model a name restored from a snapshot made before login trimmed it.
        game.players[0].username.push(' ');
        game.engine.players[0].username.push(' ');
    }

    for disconnected in [false, true] {
        if disconnected {
            registry
                .write()
                .await
                .mark_player_disconnected(&sockets[0].id.to_string(), false)
                .unwrap();
        }
        clients[1]
            .emit(constants::player::LOGIN, payload.clone())
            .await;
        let events = poll_through(
            &clients[1],
            &[
                constants::game::ERROR_MESSAGE,
                constants::game::TOTAL_PLAYERS,
            ],
        )
        .await;
        assert_eq!(
            events,
            vec![(constants::game::ERROR_MESSAGE.into(), json!(DUPLICATE_NAME))],
            "a different device cannot claim the reserved name (disconnected={disconnected})"
        );
    }

    {
        let mut game = game_ref.lock().unwrap();
        game.engine.phase = GamePhase::Finished;
        game.finish_broadcast_done = true;
        game.record_last_manager_status(
            &serde_json::from_value(json!({
                "name": "FINISHED",
                "data": { "subject": "Quiz", "top": [] }
            }))
            .unwrap(),
        );
    }
    clients[1]
        .emit(
            constants::player::LOGIN,
            json!({ "gameId": game_id, "data": { "username": "Bruno" } }),
        )
        .await;
    assert_eq!(
        clients[1].poll_events().await,
        vec![(
            constants::game::ERROR_MESSAGE.into(),
            json!("errors:game.gameEnded")
        )]
    );
    clients[0].emit(constants::player::LOGIN, payload).await;
    let events = poll_through(
        &clients[0],
        &[
            constants::game::ERROR_MESSAGE,
            constants::game::TOTAL_PLAYERS,
        ],
    )
    .await;
    assert!(
        events.iter().any(|(event, state)| {
            event == constants::player::SUCCESS_RECONNECT && state["status"]["name"] == "FINISHED"
        }),
        "a returning player should receive the finished state: {events:?}"
    );
    server.abort();
}

#[tokio::test]
async fn repeated_login_is_discarded_while_socket_login_is_pending() {
    let (client, io, socket, server) = PollingSocketClient::connect().await;
    let registry = Arc::new(RwLock::new(registry_with_quiz().await));
    register_login(
        &socket,
        HandlerCtx {
            registry: registry.clone(),
            io,
            client_id: "tablet".into(),
            db_pool: None,
            session_token: None,
            satellite_token: None,
            user_cache: Arc::new(RwLock::new(None)),
        },
    );
    let ops = SocketOps::of(&socket);
    socket.on("test:drain", move |socket: SocketRef| {
        socket.emit("test:dispatched", &()).unwrap();
        ops.spawn(async move { socket.emit("test:drained", &()).unwrap() });
    });
    let payload = json!({ "gameId": "missing", "data": {
        "username": "Alice", "studentId": 7, "emojiPin": ["🐱", "🐶", "🐭", "🐹"]
    } });
    let denied = (
        constants::game::ERROR_MESSAGE.into(),
        json!("errors:game.notFound"),
    );

    // Hold the registry so the initial login is pending when more requests arrive.
    let lock = registry.write().await;
    for _ in 0..3 {
        client.emit(constants::player::LOGIN, payload.clone()).await;
    }
    client.emit_without_payload("test:drain").await;
    assert_eq!(
        client.poll_events().await,
        vec![("test:dispatched".into(), Value::Null)]
    );
    drop(lock);

    assert_eq!(
        poll_through(&client, &["test:drained"]).await,
        vec![denied.clone(), ("test:drained".into(), Value::Null)]
    );
    client.emit(constants::player::LOGIN, payload).await;
    assert_eq!(client.poll_events().await, vec![denied]);
    server.abort();
}

async fn unavailable_db() -> Option<sqlx::PgPool> {
    let pool = sqlx::postgres::PgPoolOptions::new()
        .connect_lazy("postgres://localhost/unavailable")
        .unwrap();
    pool.close().await;
    Some(pool)
}

fn handler_ctx(
    registry: &Arc<RwLock<GameRegistry>>,
    io: &socketioxide::SocketIo,
    client_id: &str,
    db_pool: Option<sqlx::PgPool>,
) -> HandlerCtx {
    HandlerCtx {
        registry: registry.clone(),
        io: io.clone(),
        client_id: client_id.into(),
        db_pool,
        session_token: None,
        satellite_token: None,
        user_cache: Arc::new(RwLock::new(None)),
    }
}

fn create_test_game(registry: &mut GameRegistry) -> String {
    registry
        .create_game(
            "offline-manager".into(),
            Some("test-quiz".into()),
            "manager-client".into(),
            Some(1),
            false,
            json!({ "enabled": false }),
            None,
        )
        .unwrap()
        .0
}

#[tokio::test]
async fn database_failure_does_not_count_as_a_wrong_class_pin() {
    let (clients, io, sockets, server) =
        PollingSocketClient::connect_many_with_peer_info(2, true).await;
    let mut registry = registry_with_quiz().await;
    let game_id = create_test_game(&mut registry);
    let game_ref = registry.get_game_by_id(&game_id).unwrap();
    game_ref.lock().unwrap().class_id = Some(1);
    let registry = Arc::new(RwLock::new(registry));
    // Both devices share one address. The second one reads an empty roster,
    // so every PIN it sends is wrong.
    register_login(
        &sockets[0],
        handler_ctx(&registry, &io, "tablet", unavailable_db().await),
    );
    register_login(&sockets[1], handler_ctx(&registry, &io, "phone", None));
    let payload = json!({ "gameId": game_id, "data": {
        "username": "Alice", "studentId": 7, "emojiPin": ["🐱", "🐶", "🐭", "🐹"]
    } });
    let limiter = &crate::http::RATE_LIMITER;
    let student_allowed = || {
        limiter
            .check_student_pin_rate(&format!("klassen:{game_id}:7"), false)
            .is_ok()
    };

    for (client, error, attempts) in [
        (&clients[0], "errors:game.serverBusy", 5),
        (&clients[1], INVALID_CREDENTIALS, 4),
    ] {
        for _ in 0..attempts {
            client.emit(constants::player::LOGIN, payload.clone()).await;
            assert_eq!(
                client.poll_events().await,
                vec![(constants::game::ERROR_MESSAGE.into(), json!(error))]
            );
        }
        assert!(
            student_allowed(),
            "the attempts returning {error} must not lock the PIN yet"
        );
    }
    clients[1]
        .emit(constants::player::LOGIN, payload.clone())
        .await;
    let packet = clients[1].poll_packets().await;
    let event: Value = serde_json::from_str(packet.strip_prefix("42").unwrap()).unwrap();
    assert_eq!(event[0], constants::game::ERROR_MESSAGE);
    assert_eq!(event[1], "errors:game.classPinLocked");
    assert!((1..=300).contains(&event[2]["retryAfterSeconds"].as_u64().unwrap()));
    assert!(!student_allowed());
    assert!(limiter
        .check_klassen_pin_rate(&format!("{game_id}:127.0.0.1"), false)
        .is_ok());
    server.abort();
}

#[tokio::test]
async fn late_joiner_goes_to_a_starting_team_after_it_empties() {
    use razzoozle_protocol::game::ExperienceMode;

    let (clients, io, sockets, server) = PollingSocketClient::connect_many(1).await;
    let mut registry = registry_with_quiz().await;
    let game_id = create_test_game(&mut registry);
    let game_ref = registry.get_game_by_id(&game_id).unwrap();
    {
        let mut game = game_ref.lock().unwrap();
        game.selected_modes.team_mode = Some(true);
        game.selected_modes.experience_mode = Some(ExperienceMode::PyramidClimb);
        for (name, team) in [("Mia", "red"), ("Ben", "red"), ("Noah", "green")] {
            game.add_player(name.into(), name.into(), name.into(), None)
                .unwrap();
            game.players.last_mut().unwrap().team_id = Some(team.into());
            game.engine.players.last_mut().unwrap().team_id = Some(team.into());
        }
        // Noah's phone sleeps while the host starts. His team still takes part.
        game.players.last_mut().unwrap().connected = false;
        game.start().unwrap();
        game.players.pop();
        game.engine.players.pop();
    }
    let registry = Arc::new(RwLock::new(registry));
    register_login(&sockets[0], handler_ctx(&registry, &io, "phone", None));

    clients[0]
        .emit(
            constants::player::LOGIN,
            json!({ "gameId": game_id, "data": { "username": "Zoe" } }),
        )
        .await;
    poll_through(&clients[0], &[constants::game::TOTAL_PLAYERS]).await;

    let game = game_ref.lock().unwrap();
    for players in [&game.players, &game.engine.players] {
        let zoe = players.iter().find(|p| p.username == "Zoe").unwrap();
        assert_eq!(zoe.team_id.as_deref(), Some("green"));
    }
    server.abort();
}

#[tokio::test]
async fn late_joiners_open_and_keep_an_opponent_for_a_single_starting_team() {
    use razzoozle_protocol::game::ExperienceMode;

    let (clients, io, sockets, server) = PollingSocketClient::connect_many(2).await;
    let mut registry = registry_with_quiz().await;
    let game_id = create_test_game(&mut registry);
    let game_ref = registry.get_game_by_id(&game_id).unwrap();
    {
        let mut game = game_ref.lock().unwrap();
        game.selected_modes.team_mode = Some(true);
        game.selected_modes.experience_mode = Some(ExperienceMode::FlowerBattle);
        game.add_player("mia".into(), "mia".into(), "Mia".into(), None)
            .unwrap();
        game.players[0].team_id = Some("green".into());
        game.engine.players[0].team_id = Some("green".into());
        game.start().unwrap();
    }
    let registry = Arc::new(RwLock::new(registry));
    for (i, (name, team)) in [("Zoe", "red"), ("Ben", "green")].into_iter().enumerate() {
        register_login(&sockets[i], handler_ctx(&registry, &io, name, None));
        clients[i]
            .emit(
                constants::player::LOGIN,
                json!({ "gameId": game_id, "data": { "username": name } }),
            )
            .await;
        poll_through(&clients[i], &[constants::game::TOTAL_PLAYERS]).await;

        let mut game = game_ref.lock().unwrap();
        for players in [&game.players, &game.engine.players] {
            let player = players
                .iter()
                .find(|player| player.username == name)
                .unwrap();
            assert_eq!(player.team_id.as_deref(), Some(team));
        }
        // Keep the newly opened team eligible even when a starting team empties.
        if i == 0 {
            game.players.remove(0);
            game.engine.players.remove(0);
        }
    }
    server.abort();
}

/// Flower Battle and Pyramid with the global team toggle off store self-select
/// and used to hand out teams only when the host confirmed the start. A phone
/// in the lobby then had no team to show.
#[tokio::test]
async fn flower_and_pyramid_name_a_team_on_join_when_choice_is_off() {
    use crate::socket::manager::game_flow::experience::{
        build_selected_modes_snapshot, team_assignment_for_create,
    };
    use razzoozle_engine::state::GamePhase;
    use razzoozle_protocol::game::{EndScreen, ExperienceMode, TeamAssignment};
    use razzoozle_protocol::status::ScoringMode;

    for mode in [ExperienceMode::FlowerBattle, ExperienceMode::PyramidClimb] {
        let (clients, io, sockets, server) = PollingSocketClient::connect_many(1).await;
        let mut registry = registry_with_quiz().await;
        let game_id = create_test_game(&mut registry);
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        {
            let mut game = game_ref.lock().unwrap();
            // register_create drops a requested auto mode while the toggle is off.
            let stored = team_assignment_for_create(false, TeamAssignment::Auto);
            game.selected_modes = build_selected_modes_snapshot(
                ScoringMode::Speed,
                false,
                false,
                EndScreen::Full,
                None,
                Some(mode),
                stored,
            );
            assert_eq!(game.engine.phase, GamePhase::ShowRoom);
            assert_eq!(
                game.selected_modes.team_assignment,
                TeamAssignment::SelfAssign
            );
        }
        let registry = Arc::new(RwLock::new(registry));
        register_login(&sockets[0], handler_ctx(&registry, &io, "phone", None));
        clients[0]
            .emit(
                constants::player::LOGIN,
                json!({ "gameId": game_id, "data": { "username": "Mia" } }),
            )
            .await;
        let events = poll_through(&clients[0], &[constants::game::STATUS]).await;
        let status = events
            .iter()
            .find(|(event, data)| event == constants::game::STATUS && data["name"] == "WAIT")
            .expect("lobby status")
            .1
            .clone();

        let game = game_ref.lock().unwrap();
        for players in [&game.players, &game.engine.players] {
            let mia = players
                .iter()
                .find(|player| player.username == "Mia")
                .unwrap();
            assert_eq!(mia.team_id.as_deref(), Some("red"), "{mode:?}");
        }
        assert_eq!(status["data"]["teamMode"], false, "{mode:?}");
        assert_eq!(status["data"]["teamAssignment"], "auto", "{mode:?}");
        assert_eq!(status["data"]["teamId"], "red", "{mode:?}");
        server.abort();
    }
}

#[tokio::test]
async fn unknown_join_lock_rejects_new_players_but_not_returning_ones() {
    let (clients, io, sockets, server) = PollingSocketClient::connect_many(2).await;
    let mut registry = registry_with_quiz().await;
    let game_id = create_test_game(&mut registry);
    let game_ref = registry.get_game_by_id(&game_id).unwrap();
    game_ref
        .lock()
        .unwrap()
        .add_player("old-socket".into(), "tablet".into(), "Alice".into(), None)
        .unwrap();
    registry.index_player_socket("old-socket".into(), game_id.clone());
    registry
        .mark_player_disconnected("old-socket", false)
        .unwrap();
    let registry = Arc::new(RwLock::new(registry));
    for (socket, client_id) in sockets.iter().zip(["tablet", "new-tablet"]) {
        register_login(
            socket,
            handler_ctx(&registry, &io, client_id, unavailable_db().await),
        );
    }
    let end = [
        constants::game::ERROR_MESSAGE,
        constants::game::TOTAL_PLAYERS,
    ];

    // The known tablet is a new player too when it signs in under another name.
    for client in [&clients[1], &clients[0]] {
        client
            .emit(
                constants::player::LOGIN,
                json!({ "gameId": game_id, "data": { "username": "Bruno" } }),
            )
            .await;
        assert_eq!(poll_through(client, &end).await, vec![server_busy()]);
        let game = game_ref.lock().unwrap();
        assert_eq!(game.players.len(), 1);
        assert_eq!(game.engine.players.len(), 1);
        assert_eq!(game.players[0].id, "old-socket");
        assert_eq!(game.players[0].username, "Alice");
    }

    clients[0]
        .emit(
            constants::player::LOGIN,
            json!({ "gameId": game_id, "data": { "username": "Alice" } }),
        )
        .await;
    let events = poll_through(&clients[0], &end).await;
    assert!(
        events
            .iter()
            .any(|(event, _)| event == constants::game::SUCCESS_JOIN),
        "{events:?}"
    );
    server.abort();
}

fn server_busy() -> (String, Value) {
    (
        constants::game::ERROR_MESSAGE.into(),
        json!("errors:game.serverBusy"),
    )
}

#[tokio::test]
async fn w0_join_hint_does_not_block_returning_client() {
    let (clients, io, sockets, server) = PollingSocketClient::connect_many(3).await;
    let _server = crate::socket::test_support::AbortOnDrop(server);
    let (_, pool) = FakeDatabase::start(Reply::Rows, Reply::Rows).await;
    let mut registry = registry_with_quiz().await;
    let game_id = create_test_game(&mut registry);
    let game_ref = registry.get_game_by_id(&game_id).unwrap();
    let invite_code = {
        let mut game = game_ref.lock().unwrap();
        game.player_cap = Some(2);
        game.add_player("old-socket".into(), "tablet".into(), "Alice".into(), None)
            .unwrap();
        game.invite_code.clone()
    };
    registry.index_player_socket("old-socket".into(), game_id.clone());
    let registry = Arc::new(RwLock::new(registry));
    for (socket, (client_id, db)) in sockets.iter().zip([
        ("new-tablet", pool.clone()),
        ("tablet", pool.clone()),
        ("no-database", unavailable_db().await),
    ]) {
        let ctx = handler_ctx(&registry, &io, client_id, db);
        register_join(socket, ctx.clone());
        register_login(socket, ctx);
    }

    let legacy_room = json!({
        "gameId": game_id, "inviteCode": invite_code, "requireIdentifier": false,
    });
    let check_pin = |index: usize, hint: Option<&str>| {
        let mut expected = legacy_room.clone();
        if let Some(hint) = hint {
            expected["joinBlocked"] = json!(hint);
        }
        let client = &clients[index];
        let pin = json!(invite_code);
        async move {
            client.emit(constants::player::JOIN, pin).await;
            assert_eq!(
                poll_through(
                    client,
                    &[
                        constants::game::SUCCESS_ROOM,
                        constants::game::ERROR_MESSAGE
                    ],
                )
                .await,
                vec![("game:successRoom".into(), expected)],
            );
        }
    };

    check_pin(0, None).await;
    check_pin(2, None).await;
    clients[2]
        .emit(
            constants::player::LOGIN,
            json!({ "gameId": game_id, "data": { "username": "Clara" } }),
        )
        .await;
    assert_eq!(clients[2].poll_events().await, vec![server_busy()]);

    game_ref
        .lock()
        .unwrap()
        .add_player(
            "second-socket".into(),
            "other-tablet".into(),
            "Bruno".into(),
            None,
        )
        .unwrap();
    check_pin(0, Some("full")).await;
    check_pin(1, None).await;

    registry
        .write()
        .await
        .mark_player_disconnected("old-socket", false)
        .unwrap();
    check_pin(0, Some("full")).await;
    crate::db::update_game_config(&pool, &json!({ "joinLocked": true }))
        .await
        .unwrap();
    check_pin(0, Some("locked")).await;
    check_pin(1, None).await;

    clients[1]
        .emit(
            constants::player::LOGIN,
            json!({ "gameId": game_id, "data": { "username": "Alice" } }),
        )
        .await;
    let events = poll_through(
        &clients[1],
        &[
            constants::game::TOTAL_PLAYERS,
            constants::game::ERROR_MESSAGE,
        ],
    )
    .await;
    assert!(
        events
            .iter()
            .any(|(event, _)| event == constants::game::SUCCESS_JOIN),
        "{events:?}"
    );
    let game = game_ref.lock().unwrap();
    assert_eq!(game.players.len(), 2);
    let socket_id = sockets[1].id.to_string();
    assert!(game
        .players
        .iter()
        .any(|p| p.connected && p.id == socket_id));
}

async fn room_answer(client: &PollingSocketClient, invite_code: &str) -> Value {
    client
        .emit(constants::player::JOIN, json!(invite_code))
        .await;
    let mut events = poll_through(
        client,
        &[
            constants::game::SUCCESS_ROOM,
            constants::game::ERROR_MESSAGE,
        ],
    )
    .await;
    let (event, payload) = events.remove(0);
    assert_eq!(event, constants::game::SUCCESS_ROOM, "{payload}");
    payload
}

/// A child takes its slot back on any device after the picture PIN, so a class
/// game must never tell a phone that the room is closed.
#[tokio::test]
async fn w0_join_hint_stays_away_from_class_games() {
    let (clients, io, sockets, server) = PollingSocketClient::connect_many(1).await;
    let _server = crate::socket::test_support::AbortOnDrop(server);
    let (_, pool) = FakeDatabase::start(Reply::Rows, Reply::Rows).await;
    let (registry, _, game_ref) = class_registry().await;
    let invite_code = {
        let mut game = game_ref.lock().unwrap();
        game.owner_user_id = Some(1);
        game.player_cap = Some(1);
        game.add_player("old-socket".into(), "tablet".into(), "Alice".into(), None)
            .unwrap();
        game.invite_code.clone()
    };
    register_join(
        &sockets[0],
        handler_ctx(&registry, &io, "new-tablet", pool.clone()),
    );
    crate::db::update_game_config(&pool, &json!({ "joinLocked": true }))
        .await
        .unwrap();

    let room = room_answer(&clients[0], &invite_code).await;
    assert_eq!(room["klassen"], true);
    assert_eq!(room.get("joinBlocked"), None, "{room}");
}

/// The room answer used to wait for nothing. A hanging database may delay it
/// only briefly, and then no hint is sent.
#[tokio::test]
async fn w0_join_hint_gives_up_quickly_on_a_hanging_database() {
    let (clients, io, sockets, server) = PollingSocketClient::connect_many(1).await;
    let _server = crate::socket::test_support::AbortOnDrop(server);
    let (database, pool) = FakeDatabase::start(Reply::Rows, Reply::Stall).await;
    let mut registry = registry_with_quiz().await;
    let game_id = create_test_game(&mut registry);
    let game_ref = registry.get_game_by_id(&game_id).unwrap();
    let invite_code = {
        let mut game = game_ref.lock().unwrap();
        game.player_cap = Some(1);
        game.add_player("old-socket".into(), "tablet".into(), "Alice".into(), None)
            .unwrap();
        game.invite_code.clone()
    };
    let registry = Arc::new(RwLock::new(registry));
    register_join(
        &sockets[0],
        handler_ctx(&registry, &io, "new-tablet", pool.clone()),
    );

    let room = room_answer(&clients[0], &invite_code).await;
    assert_eq!(room.get("joinBlocked"), None, "{room}");
    // A stalled connection left in the pool would starve the logins behind it.
    assert_eq!(pool.unwrap().size(), 0);

    // The stalled connection is dropped, so the next phone gets its hint.
    database.set(Reply::Rows, Reply::Rows);
    let room = room_answer(&clients[0], &invite_code).await;
    assert_eq!(room["joinBlocked"], "full", "{room}");
}

/// Timed with paused time: the limit is 500 ms, not just "below the 1 s read".
#[tokio::test]
async fn w0_join_hint_stops_waiting_after_exactly_500_ms() {
    let (_, pool) = FakeDatabase::start(Reply::Rows, Reply::Stall).await;
    let mut registry = registry_with_quiz().await;
    let game_id = create_test_game(&mut registry);
    let game_ref = registry.get_game_by_id(&game_id).unwrap();
    {
        let mut game = game_ref.lock().unwrap();
        game.player_cap = Some(1);
        game.add_player("old-socket".into(), "tablet".into(), "Alice".into(), None)
            .unwrap();
    }

    tokio::time::pause();
    let asked = tokio::time::Instant::now();
    assert_eq!(super::join_hint(&pool, &game_ref).await, None);
    let waited = asked.elapsed();
    // Timers fire on the next full millisecond.
    assert!(
        (Duration::from_millis(500)..=Duration::from_millis(501)).contains(&waited),
        "{waited:?}"
    );
}

#[derive(Clone, Copy)]
enum Reply {
    Rows,
    Slow,
    Fail,
    Stall,
    StallFirst,
}

/// The two login queries as a PostgreSQL server would answer them: student 7
/// "Alice" is in the class and the lobby is open. Each reply can be switched
/// while the server runs, which a closed pool cannot do.
#[derive(Clone)]
struct FakeDatabase(Arc<std::sync::Mutex<DatabaseState>>);

struct DatabaseState {
    roster: Reply,
    display_name: &'static str,
    join_lock: Reply,
    join_reads: usize,
    locked: u8,
}

impl FakeDatabase {
    async fn start(roster: Reply, join_lock: Reply) -> (Self, Option<sqlx::PgPool>) {
        let database = Self(Arc::new(std::sync::Mutex::new(DatabaseState {
            roster,
            display_name: "Alice",
            join_lock,
            join_reads: 0,
            locked: 0,
        })));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!(
            "postgres://test@{}/test?sslmode=disable",
            listener.local_addr().unwrap()
        );
        let served = database.clone();
        tokio::spawn(async move {
            while let Ok((stream, _)) = listener.accept().await {
                let served = served.clone();
                // Ends with an error once the pool hangs up.
                tokio::spawn(async move { served.serve(stream).await.ok() });
            }
        });
        let pool = sqlx::postgres::PgPoolOptions::new()
            .connect_lazy(&url)
            .unwrap();
        (database, Some(pool))
    }

    fn set(&self, roster: Reply, join_lock: Reply) {
        let mut state = self.0.lock().unwrap();
        state.roster = roster;
        state.join_lock = join_lock;
    }

    async fn serve(&self, mut stream: tokio::net::TcpStream) -> std::io::Result<()> {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};

        fn message(out: &mut Vec<u8>, kind: u8, body: &[u8]) {
            out.push(kind);
            out.extend((body.len() as i32 + 4).to_be_bytes());
            out.extend(body);
        }
        const READY: &[u8] = b"Z\0\0\0\x05I";

        let startup = stream.read_i32().await?;
        stream
            .read_exact(&mut vec![0; startup as usize - 4])
            .await?;
        stream.write_all(b"R\0\0\0\x08\0\0\0\0").await?;
        stream.write_all(READY).await?;

        // Statement name -> whether it is the roster query.
        let mut statements = std::collections::HashMap::new();
        let mut is_roster = false;
        let mut is_update = false;
        let mut lock_value = 0;
        let mut out = Vec::new();
        loop {
            let kind = stream.read_u8().await?;
            let length = stream.read_i32().await?;
            let mut body = vec![0; length as usize - 4];
            stream.read_exact(&mut body).await?;
            let mut texts = body.split(|byte| *byte == 0);
            match kind {
                b'P' => {
                    let name = texts.next().unwrap().to_vec();
                    let sql = String::from_utf8_lossy(texts.next().unwrap()).into_owned();
                    is_roster = sql.contains("class_students");
                    assert!(is_roster || sql.contains("join_locked"), "{sql}");
                    is_update = sql.starts_with("UPDATE games_config");
                    statements.insert(name, (is_roster, is_update));
                    message(&mut out, b'1', b"");
                }
                b'D' => {
                    if is_update {
                        message(&mut out, b't', b"\0\x01\0\0\0\x10"); // One boolean
                        message(&mut out, b'n', b""); // No result columns
                        continue;
                    }
                    let (parameters, columns): (&[i32], &[i32]) = if is_roster {
                        (&[20, 20], &[20, 25, 25, 16])
                    } else {
                        (&[], &[16])
                    };
                    let mut description = (parameters.len() as i16).to_be_bytes().to_vec();
                    description.extend(parameters.iter().flat_map(|oid| oid.to_be_bytes()));
                    message(&mut out, b't', &description);
                    let mut description = (columns.len() as i16).to_be_bytes().to_vec();
                    for oid in columns {
                        description.extend(b"c\0\0\0\0\0\0\0");
                        description.extend(oid.to_be_bytes());
                        description.extend(b"\xff\xff\xff\xff\xff\xff\0\0");
                    }
                    message(&mut out, b'T', &description);
                }
                b'B' => {
                    (is_roster, is_update) = statements[texts.nth(1).unwrap()];
                    if is_update {
                        // The single binary bool precedes the result format count and code.
                        lock_value = body[body.len() - 5];
                    }
                    message(&mut out, b'2', b"");
                }
                b'E' => {
                    let (reply, locked) = {
                        let mut state = self.0.lock().unwrap();
                        if is_roster {
                            (state.roster, state.locked)
                        } else if is_update {
                            state.locked = lock_value;
                            message(&mut out, b'C', b"UPDATE 1\0");
                            continue;
                        } else {
                            state.join_reads += 1;
                            (state.join_lock, state.locked)
                        }
                    };
                    match reply {
                        Reply::Rows => {}
                        Reply::Slow => tokio::time::sleep(Duration::from_secs(4)).await,
                        Reply::Stall => std::future::pending().await,
                        Reply::StallFirst => {
                            self.0.lock().unwrap().join_lock = Reply::Rows;
                            std::future::pending().await
                        }
                        Reply::Fail => {
                            message(&mut out, b'E', b"SERROR\0VERROR\0C57P03\0Mdown\0\0");
                            continue;
                        }
                    }
                    let values: &[&[u8]] = if is_roster {
                        let name = self.0.lock().unwrap().display_name;
                        &[
                            &7_i64.to_be_bytes(),
                            name.as_bytes(),
                            "🐱🐶🐭🐹".as_bytes(),
                            &[1],
                        ]
                    } else {
                        &[&[locked]]
                    };
                    let mut row = (values.len() as i16).to_be_bytes().to_vec();
                    for value in values {
                        row.extend((value.len() as i32).to_be_bytes());
                        row.extend(*value);
                    }
                    message(&mut out, b'D', &row);
                    message(&mut out, b'C', b"SELECT 1\0");
                }
                b'C' => message(&mut out, b'3', b""),
                // The pool's ping is a simple query with only a comment.
                b'Q' => {
                    message(&mut out, b'I', b"");
                    out.extend(READY);
                }
                b'S' => out.extend(READY),
                _ => {}
            }
            if matches!(kind, b'S' | b'Q') {
                stream.write_all(&out).await?;
                out.clear();
            }
        }
    }
}

#[tokio::test]
async fn join_lock_shares_one_read_and_reflects_manager_updates_immediately() {
    let (database, pool) = FakeDatabase::start(Reply::Rows, Reply::Rows).await;
    let mut joins = tokio::task::JoinSet::new();
    for _ in 0..50 {
        let pool = pool.clone();
        joins.spawn(async move { crate::db::get_join_locked(&pool).await });
    }
    while let Some(result) = joins.join_next().await {
        assert!(!result.unwrap().unwrap());
    }
    assert_eq!(database.0.lock().unwrap().join_reads, 1);

    for locked in [true, false] {
        crate::db::update_game_config(&pool, &json!({"joinLocked": locked}))
            .await
            .unwrap();
        assert_eq!(crate::db::get_join_locked(&pool).await.unwrap(), locked);
    }
}

#[tokio::test]
async fn expired_join_lock_fails_closed_and_retries_after_recovery() {
    let (database, pool) = FakeDatabase::start(Reply::Rows, Reply::Rows).await;
    assert!(!crate::db::get_join_locked(&pool).await.unwrap());
    database.set(Reply::Rows, Reply::Fail);
    tokio::time::pause();
    tokio::time::advance(Duration::from_secs(2)).await;
    tokio::time::resume();
    assert!(crate::db::get_join_locked(&pool).await.is_err());
    database.set(Reply::Rows, Reply::Rows);
    assert!(!crate::db::get_join_locked(&pool).await.unwrap());

    let other_pool = unavailable_db().await;
    assert!(crate::db::get_join_locked(&other_pool).await.is_err());
}

#[tokio::test]
async fn timed_out_join_lock_discards_connection_before_retry() {
    let (database, pool) = FakeDatabase::start(Reply::Rows, Reply::StallFirst).await;
    assert!(matches!(
        crate::db::get_join_locked(&pool).await,
        Err(sqlx::Error::PoolTimedOut)
    ));
    assert_eq!(database.0.lock().unwrap().join_reads, 1);
    assert_eq!(
        pool.as_ref().unwrap().size(),
        0,
        "stalled connection still counts toward the pool limit"
    );
    assert!(!crate::db::get_join_locked(&pool).await.unwrap());
    assert_eq!(database.0.lock().unwrap().join_reads, 2);
}

#[tokio::test]
async fn stalled_join_lock_query_times_out_so_concurrent_logins_recover() {
    let (clients, io, sockets, server) = PollingSocketClient::connect_many(4).await;
    let mut registry = registry_with_quiz().await;
    let game_id = create_test_game(&mut registry);
    let registry = Arc::new(RwLock::new(registry));
    let (database, pool) = FakeDatabase::start(Reply::Rows, Reply::StallFirst).await;
    for (idx, socket) in sockets.iter().enumerate() {
        register_login(
            socket,
            handler_ctx(&registry, &io, &format!("phone-{idx}"), pool.clone()),
        );
    }

    for (idx, client) in clients.iter().enumerate() {
        client
            .emit(
                constants::player::LOGIN,
                json!({ "gameId": game_id, "data": { "username": format!("Kind-{idx}") } }),
            )
            .await;
    }

    let end = [
        constants::game::ERROR_MESSAGE,
        constants::game::TOTAL_PLAYERS,
    ];
    let (r0, r1, r2, r3) = tokio::join!(
        tokio::time::timeout(Duration::from_secs(7), poll_through(&clients[0], &end)),
        tokio::time::timeout(Duration::from_secs(7), poll_through(&clients[1], &end)),
        tokio::time::timeout(Duration::from_secs(7), poll_through(&clients[2], &end)),
        tokio::time::timeout(Duration::from_secs(7), poll_through(&clients[3], &end)),
    );
    let mut joined = 0;
    let mut busy = 0;
    for res in [r0, r1, r2, r3] {
        let events = res.expect("login must answer within budget");
        if events
            .iter()
            .any(|(event, _)| event == constants::game::SUCCESS_JOIN)
        {
            joined += 1;
        } else if events == vec![server_busy()] {
            busy += 1;
        }
    }

    // Only the stalled caller fails; waiting logins share a fresh read and join.
    assert_eq!(busy, 1);
    assert_eq!(joined, 3);
    assert_eq!(database.0.lock().unwrap().join_reads, 2);

    // A timed-out read must not be cached as an open lobby.
    crate::db::update_game_config(&pool, &json!({ "joinLocked": true }))
        .await
        .unwrap();
    database.set(Reply::Rows, Reply::StallFirst);
    assert!(crate::db::get_join_locked(&pool).await.is_err());
    assert!(crate::db::get_join_locked(&pool).await.unwrap());
    server.abort();
}

async fn class_registry() -> (
    Arc<RwLock<GameRegistry>>,
    String,
    Arc<std::sync::Mutex<Game>>,
) {
    let mut registry = registry_with_quiz().await;
    let game_id = create_test_game(&mut registry);
    let game_ref = registry.get_game_by_id(&game_id).unwrap();
    game_ref.lock().unwrap().class_id = Some(1);
    (Arc::new(RwLock::new(registry)), game_id, game_ref)
}

fn alice_login(game_id: &str) -> Value {
    json!({ "gameId": game_id, "data": {
        "username": "Alice", "studentId": 7, "emojiPin": ["🐱", "🐶", "🐭", "🐹"]
    } })
}

/// The same child signs in on a second tab, then on another device after a lost
/// connection. The host keeps the slot: one new id, nobody leaves, nobody joins.
/// The display does not learn about devices, the player keeps one id there.
#[tokio::test]
async fn taking_over_a_slot_reaches_the_host_as_a_reconnect() {
    let (clients, io, sockets, server) = PollingSocketClient::connect_many(5).await;
    let _server = crate::socket::test_support::AbortOnDrop(server);
    let (registry, game_id, game_ref) = class_registry().await;
    let host = &sockets[3];
    sockets[4].join(format!("display:{game_id}"));
    let display_ids = || async {
        let events = poll_through(&clients[4], &[constants::display::LOBBY_PLAYERS]).await;
        let players = events.last().unwrap().1["players"].as_array().unwrap();
        players
            .iter()
            .map(|player| player["id"].clone())
            .collect::<Vec<_>>()
    };
    game_ref.lock().unwrap().manager_socket_id = host.id.to_string();
    let (_database, pool) = FakeDatabase::start(Reply::Rows, Reply::Rows).await;
    for (socket, browser) in sockets.iter().zip(["tablet", "tablet", "phone"]) {
        register_login(socket, handler_ctx(&registry, &io, browser, pool.clone()));
    }
    let roster_events = |index: usize| {
        let (client, host_client, login) = (&clients[index], &clients[3], alice_login(&game_id));
        async move {
            client.emit(constants::player::LOGIN, login).await;
            let done = [
                constants::game::ERROR_MESSAGE,
                constants::game::TOTAL_PLAYERS,
            ];
            poll_through(client, &done).await;
            host.emit("test:done", &true).unwrap();
            let mut events = poll_through(host_client, &["test:done"]).await;
            events.retain(|(event, _)| event.starts_with("manager:"));
            events
        }
    };

    let joined = roster_events(0).await;
    assert_eq!(joined.len(), 1, "{joined:?}");
    assert_eq!(joined[0].0, constants::manager::NEW_PLAYER);
    let on_display = display_ids().await;
    assert_eq!(on_display.len(), 1);

    for (old, new) in [(0, 1), (1, 2)] {
        if new == 2 {
            let mut registry = registry.write().await;
            registry
                .mark_player_disconnected(&sockets[old].id.to_string(), false)
                .unwrap();
        }
        assert_eq!(
            roster_events(new).await,
            vec![(
                constants::manager::PLAYER_RECONNECTED.into(),
                json!({
                    "id": sockets[new].id.to_string(),
                    "oldId": sockets[old].id.to_string(),
                    "username": "Alice",
                })
            )]
        );
        assert_eq!(display_ids().await, on_display);
    }
}

/// The client matches the answer to the PIN it is still waiting for.
#[tokio::test]
async fn join_answers_name_the_pin_they_belong_to() {
    let (client, io, socket, server) = PollingSocketClient::connect().await;
    let _server = crate::socket::test_support::AbortOnDrop(server);
    let mut registry = registry_with_quiz().await;
    let game_id = create_test_game(&mut registry);
    let game_ref = registry.get_game_by_id(&game_id).unwrap();
    let invite_code = game_ref.lock().unwrap().invite_code.clone();
    let registry = Arc::new(RwLock::new(registry));
    register_join(&socket, handler_ctx(&registry, &io, "tablet", None));

    client
        .emit(constants::player::JOIN, json!(invite_code))
        .await;
    let answer = client.poll_events().await;
    assert_eq!(answer[0].0, constants::game::SUCCESS_ROOM);
    assert_eq!(answer[0].1["inviteCode"], json!(invite_code));

    for (code, error) in [
        ("abcdef", "errors:game.notFound"),
        ("12", "errors:auth.invalidInviteCode"),
    ] {
        client.emit(constants::player::JOIN, json!(code)).await;
        assert_eq!(
            client.poll_packets().await,
            format!(r#"42["game:errorMessage","{error}",{{"inviteCode":"{code}"}}]"#)
        );
    }
}

#[tokio::test]
async fn only_free_text_login_limits_the_length_of_the_name() {
    for (name, stored, error) in [
        ("A", "A", "errors:auth.usernameTooShort"),
        (
            "Christopher Zimmermann",
            "Christopher Zimmermann",
            "errors:auth.usernameTooLong",
        ),
        // A cached roster can predate a rename.
        ("Z", "Zoe", "errors:auth.usernameTooShort"),
    ] {
        let (client, io, socket, server) = PollingSocketClient::connect().await;
        let (registry, game_id, game) = class_registry().await;
        let (database, pool) = FakeDatabase::start(Reply::Rows, Reply::Rows).await;
        database.0.lock().unwrap().display_name = stored;
        register_login(&socket, handler_ctx(&registry, &io, "tablet", pool));

        let free_id = create_test_game(&mut *registry.write().await);
        let mut payload = alice_login(&free_id);
        payload["data"]["username"] = json!(name);
        client.emit(constants::player::LOGIN, payload.clone()).await;
        assert_eq!(
            client.poll_events().await,
            vec![(constants::game::ERROR_MESSAGE.into(), json!(error))]
        );

        payload["gameId"] = json!(game_id);
        client.emit(constants::player::LOGIN, payload).await;
        let events = poll_through(
            &client,
            &[
                constants::game::SUCCESS_JOIN,
                constants::game::ERROR_MESSAGE,
            ],
        )
        .await;
        server.abort();
        assert!(
            events
                .iter()
                .any(|(event, _)| event == constants::game::SUCCESS_JOIN),
            "{events:?}"
        );
        assert_eq!(game.lock().unwrap().players[0].username, stored);
    }
}

#[tokio::test]
async fn class_login_works_at_once_after_the_database_recovers() {
    let (client, io, socket, server) = PollingSocketClient::connect().await;
    let (registry, game_id, game_ref) = class_registry().await;
    // Another student's disconnected lobby slot on the same tablet.
    {
        let mut game = game_ref.lock().unwrap();
        game.add_player("ghost".into(), "tablet".into(), "Bruno".into(), None)
            .unwrap();
        let game = &mut *game;
        for player in game.players.iter_mut().chain(&mut game.engine.players) {
            player.connected = false;
            player.identifier_hash = Some("9".into());
        }
    }
    let (database, pool) = FakeDatabase::start(Reply::Fail, Reply::Rows).await;
    register_login(&socket, handler_ctx(&registry, &io, "tablet", pool));

    // More failures than the PIN limit allows: first the roster, then the join
    // lock after an accepted PIN.
    for (roster, join_lock) in [(Reply::Fail, Reply::Rows), (Reply::Rows, Reply::Fail)] {
        database.set(roster, join_lock);
        for _ in 0..6 {
            client
                .emit(constants::player::LOGIN, alice_login(&game_id))
                .await;
            assert_eq!(client.poll_events().await, vec![server_busy()]);
        }
        let game = game_ref.lock().unwrap();
        assert_eq!(game.players.len(), 1);
        assert_eq!(game.players[0].id, "ghost", "the other slot must stay");
    }

    database.set(Reply::Rows, Reply::Rows);
    client
        .emit(constants::player::LOGIN, alice_login(&game_id))
        .await;
    let events = poll_through(
        &client,
        &[
            constants::game::ERROR_MESSAGE,
            constants::game::TOTAL_PLAYERS,
        ],
    )
    .await;
    assert!(
        events
            .iter()
            .any(|(event, _)| event == constants::game::SUCCESS_JOIN),
        "{events:?}"
    );
    assert_eq!(
        game_ref.lock().unwrap().players[0]
            .identifier_hash
            .as_deref(),
        Some("7")
    );
    server.abort();
}

#[tokio::test]
async fn stalled_login_queries_answer_before_the_client_gives_up() {
    let (clients, io, sockets, server) = PollingSocketClient::connect_many(2).await;
    let (registry, game_id, game_ref) = class_registry().await;
    let mut databases = Vec::new();
    // The second login spends part of the shared budget on the roster.
    for (socket, (client_id, roster, join_lock)) in sockets.iter().zip([
        ("tablet", Reply::Stall, Reply::Rows),
        ("other-tablet", Reply::Slow, Reply::Stall),
    ]) {
        let (database, pool) = FakeDatabase::start(roster, join_lock).await;
        register_login(socket, handler_ctx(&registry, &io, client_id, pool));
        databases.push(database);
    }
    for client in &clients {
        client
            .emit(constants::player::LOGIN, alice_login(&game_id))
            .await;
    }

    // A poll waits 2 s, so the answers must arrive within the client's 8 s.
    tokio::time::sleep(Duration::from_secs(6)).await;
    let (first, second) = tokio::join!(clients[0].poll_events(), clients[1].poll_events());
    assert_eq!(first, vec![server_busy()]);
    assert_eq!(second, vec![server_busy()]);
    assert!(game_ref.lock().unwrap().players.is_empty());

    // The same socket can retry although the first query still hangs.
    databases[0].set(Reply::Rows, Reply::Rows);
    clients[0]
        .emit(constants::player::LOGIN, alice_login(&game_id))
        .await;
    let events = poll_through(
        &clients[0],
        &[
            constants::game::ERROR_MESSAGE,
            constants::game::TOTAL_PLAYERS,
        ],
    )
    .await;
    assert!(
        events
            .iter()
            .any(|(event, _)| event == constants::game::SUCCESS_JOIN),
        "{events:?}"
    );
    server.abort();
}

#[tokio::test]
async fn player_names_stay_out_of_the_login_log() {
    use crate::socket::test_support::{capture_logs, captured_logs};

    let (clients, io, sockets, server) = PollingSocketClient::connect_many(2).await;
    let (registry, class_game_id, _) = class_registry().await;
    let (_database, pool) = FakeDatabase::start(Reply::Rows, Reply::Rows).await;
    register_login(&sockets[0], handler_ctx(&registry, &io, "tablet", pool));
    let free_text_game_id = {
        let mut registry = registry.write().await;
        let game_id = create_test_game(&mut registry);
        let game = registry.get_game_by_id(&game_id).unwrap();
        game.lock()
            .unwrap()
            .add_player("taken".into(), "other".into(), "Zebrafink".into(), None)
            .unwrap();
        game_id
    };
    register_login(&sockets[1], handler_ctx(&registry, &io, "new-tablet", None));

    capture_logs();
    clients[0]
        .emit(constants::player::LOGIN, alice_login(&class_game_id))
        .await;
    let events = poll_through(
        &clients[0],
        &[
            constants::game::ERROR_MESSAGE,
            constants::game::TOTAL_PLAYERS,
        ],
    )
    .await;
    assert!(
        events
            .iter()
            .any(|(event, _)| event == constants::game::SUCCESS_JOIN),
        "{events:?}"
    );
    let logs = captured_logs();
    assert!(logs.contains("Player joined game"), "{logs}");
    assert!(logs.contains(&class_game_id), "{logs}");
    assert!(!logs.contains("Alice"), "{logs}");

    clients[1]
        .emit(
            constants::player::LOGIN,
            json!({ "gameId": free_text_game_id, "data": { "username": "Zebrafink" } }),
        )
        .await;
    assert_eq!(
        clients[1].poll_events().await,
        vec![(constants::game::ERROR_MESSAGE.into(), json!(DUPLICATE_NAME))]
    );
    let logs = captured_logs();
    assert!(logs.contains("check=duplicate_name"), "{logs}");
    assert!(!logs.contains("Zebrafink"), "{logs}");
    server.abort();
}

#[tokio::test]
async fn the_teams_reach_a_phone_on_join_and_on_reconnect() {
    let (clients, io, sockets, server) = PollingSocketClient::connect_many(4).await;
    let _server = crate::socket::test_support::AbortOnDrop(server);
    let mut registry = registry_with_quiz().await;
    let game_id = create_test_game(&mut registry);
    let game_ref = registry.get_game_by_id(&game_id).unwrap();
    {
        let mut game = game_ref.lock().unwrap();
        game.selected_modes.team_mode = Some(true);
        game.selected_modes.team_count = Some(2);
    }
    let registry = Arc::new(RwLock::new(registry));
    // The fourth connection is Lena's phone again, after a break.
    for (socket, name) in sockets.iter().zip(["Ben", "Mia", "Lena", "Lena"]) {
        crate::socket::player::register(socket, handler_ctx(&registry, &io, name, None));
    }
    let login = |name| json!({ "gameId": game_id, "data": { "username": name } });
    let payload = |events: &[(String, Value)], wanted: &str| {
        events
            .iter()
            .find(|(event, _)| event == wanted)
            .unwrap_or_else(|| panic!("no {wanted}: {events:?}"))
            .1
            .clone()
    };

    for (client, name) in clients.iter().zip(["Ben", "Mia"]) {
        client.emit(constants::player::LOGIN, login(name)).await;
        let events = poll_through(client, &[constants::game::TOTAL_PLAYERS]).await;
        // Nobody has a team yet.
        let wait = payload(&events, constants::game::STATUS);
        assert_eq!(wait["data"].get("teamRoster"), None, "{wait}");
    }
    clients[0]
        .emit(constants::player::SELECT_TEAM, json!({ "teamId": "red" }))
        .await;
    let events = poll_through(&clients[0], &[constants::player::UPDATE_LEADERBOARD]).await;
    let roster = payload(&events, constants::player::UPDATE_LEADERBOARD);
    assert_eq!(roster.get("refusedTeam"), None, "{roster}");

    // Names and teams only, and nothing about a child without a team.
    let teams = json!([{ "username": "Ben", "teamId": "red" }]);
    let lena = &clients[2];
    lena.emit(constants::player::LOGIN, login("Lena")).await;
    let events = poll_through(lena, &[constants::game::TOTAL_PLAYERS]).await;
    let wait = payload(&events, constants::game::STATUS);
    assert_eq!(wait["name"], "WAIT");
    assert_eq!(wait["data"]["teamCount"], 2);
    assert_eq!(wait["data"]["teamRoster"], teams, "{wait}");
    // The login itself sends no roster, so the state above is all the phone has.
    assert!(
        !events
            .iter()
            .any(|(event, _)| event == constants::player::UPDATE_LEADERBOARD),
        "{events:?}"
    );
    let token = payload(&events, constants::game::SUCCESS_JOIN)["playerToken"].clone();

    // Only the phone that asked learns which team was refused.
    lena.emit(
        constants::player::SELECT_TEAM,
        json!({ "teamId": "yellow" }),
    )
    .await;
    let events = poll_through(lena, &[constants::player::UPDATE_LEADERBOARD]).await;
    let refused = payload(&events, constants::player::UPDATE_LEADERBOARD);
    assert_eq!(refused["refusedTeam"], "yellow", "{refused}");
    lena.emit(constants::player::SELECT_TEAM, json!({ "teamId": "red" }))
        .await;
    let events = poll_through(lena, &[constants::player::UPDATE_LEADERBOARD]).await;
    let accepted = payload(&events, constants::player::UPDATE_LEADERBOARD);
    assert_eq!(accepted.get("refusedTeam"), None, "{accepted}");

    // The page asks for its state once it is open, and again after every break.
    // The list leaves Lena out, also when her socket is a new one.
    for (client, socket) in clients[2..].iter().zip(&sockets[2..]) {
        client
            .emit(
                constants::player::RECONNECT,
                json!({ "gameId": game_id, "playerToken": token }),
            )
            .await;
        let events = poll_through(client, &[constants::player::SUCCESS_RECONNECT]).await;
        let state = payload(&events, constants::player::SUCCESS_RECONNECT);
        assert_eq!(state["player"]["teamId"], "red");
        assert_eq!(state["status"]["name"], "WAIT");
        assert_eq!(state["status"]["data"]["teamRoster"], teams, "{state}");
        assert_eq!(
            game_ref.lock().unwrap().players[2].id,
            socket.id.to_string()
        );
    }

    // Without teams there is nothing to tell.
    game_ref.lock().unwrap().selected_modes.team_mode = Some(false);
    let (_, data) = game_ref.lock().unwrap().player_reconnect_status_for("");
    assert_eq!(data.get("teamRoster"), None, "{data}");
}

#[tokio::test]
async fn waiting_phones_hear_who_joins_their_team() {
    let (clients, io, sockets, server) = PollingSocketClient::connect_many(6).await;
    let _server = crate::socket::test_support::AbortOnDrop(server);
    let mut registry = registry_with_quiz().await;
    let game_id = create_test_game(&mut registry);
    let game_ref = registry.get_game_by_id(&game_id).unwrap();
    {
        let mut game = game_ref.lock().unwrap();
        // The server gives the teams, although the host left the team choice off.
        game.selected_modes.team_mode = Some(false);
        game.selected_modes.experience_mode =
            Some(razzoozle_protocol::game::ExperienceMode::FlowerBattle);
        game.selected_modes.team_count = Some(2);
    }
    let registry = Arc::new(RwLock::new(registry));
    let names = ["Ben", "Mia", "Lena", "Noah", "Zoe", "Tim"];
    for (socket, name) in sockets.iter().zip(names) {
        crate::socket::player::register(socket, handler_ctx(&registry, &io, name, None));
    }
    let waits = |events: &[(String, Value)]| -> Vec<Value> {
        events
            .iter()
            .filter(|(event, _)| event == constants::game::STATUS)
            .map(|(_, status)| status["data"].clone())
            .collect()
    };
    let join = |index: usize| {
        let (client, game_id) = (&clients[index], &game_id);
        async move {
            client
                .emit(
                    constants::player::LOGIN,
                    json!({ "gameId": game_id, "data": { "username": names[index] } }),
                )
                .await;
            poll_through(client, &[constants::game::TOTAL_PLAYERS]).await
        }
    };

    let started = std::time::Instant::now();
    let first = waits(&join(0).await);
    assert_eq!(first[0]["teamMode"], false, "{first:?}");
    assert_eq!(first[0]["teamId"], "red", "{first:?}");
    assert_eq!(first[0].get("teamRoster"), None, "{first:?}");
    for index in 1..4 {
        let own = waits(&join(index).await);
        // Only the own team: the phone shows no other.
        let mates = match index {
            2 => json!([{ "username": "Ben", "teamId": "red" }]),
            3 => json!([{ "username": "Mia", "teamId": "blue" }]),
            _ => Value::Null,
        };
        assert_eq!(own[0]["teamRoster"], mates, "{own:?}");
    }

    // Ben waits. He hears of Lena without a change of team or avatar.
    let mut heard = Vec::new();
    while heard.last().map(|wait: &Value| &wait["teamRoster"])
        != Some(&json!([{ "username": "Lena", "teamId": "red" }]))
    {
        heard.extend(waits(&clients[0].poll_events().await));
    }
    assert!(
        heard.iter().all(|wait| wait["teamId"] == "red"),
        "{heard:?}"
    );
    assert!(
        heard.len() as u64 <= started.elapsed().as_secs(),
        "more than one message per second: {heard:?}"
    );

    // Nobody goes back to the lobby once the game has started.
    join(4).await;
    game_ref.lock().unwrap().engine.start().unwrap();
    tokio::time::sleep(Duration::from_millis(1_500)).await;
    sockets[0].emit("test:done", &true).unwrap();
    let late = waits(&poll_through(&clients[0], &["test:done"]).await);
    assert!(late.is_empty(), "{late:?}");
}
