use super::*;
use crate::socket::status_emit::tests::PollingSocketClient;
use crate::state::{GameRegistry, QuizFixture};
use serde_json::{json, Value};
use std::sync::Arc;
use tokio::sync::RwLock;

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
    let (clients, io, sockets, server) = PollingSocketClient::connect_many(2).await;
    let mut registry = registry_with_quiz().await;
    let game_id = create_test_game(&mut registry);
    let game_ref = registry.get_game_by_id(&game_id).unwrap();
    game_ref.lock().unwrap().class_id = Some(1);
    let registry = Arc::new(RwLock::new(registry));
    // Both sockets belong to the same tablet. The second one reads an empty roster,
    // so every PIN it sends is wrong.
    register_login(
        &sockets[0],
        handler_ctx(&registry, &io, "tablet", unavailable_db().await),
    );
    register_login(&sockets[1], handler_ctx(&registry, &io, "tablet", None));
    let payload = json!({ "gameId": game_id, "data": {
        "username": "Alice", "studentId": 7, "emojiPin": ["🐱", "🐶", "🐭", "🐹"]
    } });
    let limiter = &crate::http::RATE_LIMITER;
    // The same three limits the login consults.
    let pin_allowed = || {
        limiter.check_klassen_pin_rate(&format!("{game_id}:cid:tablet"), false)
            && limiter.check_pin_rate(&format!("klassen:{game_id}:cid:tablet"), false)
            && limiter.check_student_pin_rate(&format!("klassen:{game_id}:7"), false)
    };

    for (client, error, still_allowed) in [
        (&clients[0], "errors:game.serverBusy", true),
        (&clients[1], INVALID_CREDENTIALS, false),
    ] {
        for _ in 0..5 {
            client.emit(constants::player::LOGIN, payload.clone()).await;
            assert_eq!(
                client.poll_events().await,
                vec![(constants::game::ERROR_MESSAGE.into(), json!(error))]
            );
        }
        assert_eq!(pin_allowed(), still_allowed, "after five times {error}");
    }
    server.abort();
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

    clients[1]
        .emit(
            constants::player::LOGIN,
            json!({ "gameId": game_id, "data": { "username": "Bruno" } }),
        )
        .await;
    assert_eq!(
        poll_through(&clients[1], &end).await,
        vec![(
            constants::game::ERROR_MESSAGE.into(),
            json!("errors:game.serverBusy")
        )]
    );
    assert_eq!(game_ref.lock().unwrap().players.len(), 1);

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
