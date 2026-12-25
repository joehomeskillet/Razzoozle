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
