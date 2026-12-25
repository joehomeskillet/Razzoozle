use super::*;

#[tokio::test]
async fn skip_queued_during_reveal_cannot_send_wait_after_the_result() {
    use crate::socket::{reveal_helpers::perform_reveal_and_broadcast, SocketOps};

    let (client, io, socket, server) = PollingSocketClient::connect().await;
    let (registry, game_ref, game_id, token) = setup_game("client-a").await;
    {
        let mut game = game_ref.lock().unwrap();
        game.players[0].id = socket.id.to_string();
        game.engine.players[0].id = socket.id.to_string();
        for index in 1..30 {
            game.add_player(
                format!("socket-{index}"),
                format!("client-{index}"),
                format!("Player {index}"),
                None,
            )
            .unwrap();
        }
    }
    register(
        &socket,
        HandlerCtx {
            registry,
            io: io.clone(),
            client_id: "client-a".into(),
            db_pool: None,
            session_token: None,
            satellite_token: None,
            user_cache: Arc::new(RwLock::new(None)),
        },
    );

    let (release_reveal, reveal_ready) = tokio::sync::oneshot::channel();
    let ops = SocketOps::of(&socket);
    let reveal_game = game_ref.clone();
    let reveal_game_id = game_id.clone();
    ops.spawn(async move {
        reveal_ready.await.unwrap();
        perform_reveal_and_broadcast(reveal_game, reveal_game_id, io, false).await;
    });
    client
        .emit(
            constants::player::ITEM_APPLY,
            serde_json::json!({"gameId": game_id, "questionIndex": 0, "itemId": "skip", "playerToken": token}),
        )
        .await;
    release_reveal.send(()).unwrap();

    let events = tokio::time::timeout(Duration::from_secs(2), async {
        let mut events = Vec::new();
        loop {
            events.extend(client.poll_events().await);
            let revealed = events.iter().any(|(event, payload)| {
                event == constants::game::STATUS && payload["name"] == "SHOW_RESULT"
            });
            let replied = events
                .iter()
                .any(|(event, _)| event == constants::player::ITEM_RESULT);
            if revealed && replied {
                break events;
            }
        }
    })
    .await
    .expect("expected a reveal and a reply to the skip");
    let outcome: Vec<_> = events
        .iter()
        .filter_map(|(event, payload)| match event.as_str() {
            constants::game::STATUS => payload["name"].as_str(),
            constants::player::ITEM_RESULT if payload["accepted"] == false => Some("denied"),
            constants::player::ITEM_RESULT => Some("accepted"),
            _ => None,
        })
        .collect();
    assert_eq!(outcome, ["SHOW_RESULT", "denied"]);
    assert!(!game_ref
        .lock()
        .unwrap()
        .has_skipped_current_question("client-a"));
    server.abort();
}

#[tokio::test]
async fn pyramid_last_skip_keeps_confidence_window_open() {
    let (ada, ada_io, ada_socket, ada_server) = PollingSocketClient::connect().await;
    let (ben, ben_io, ben_socket, ben_server) = PollingSocketClient::connect().await;
    let (registry, game_ref, game_id, ada_token) = setup_game("client-a").await;
    let (ben_token, abort) = {
        let mut game = game_ref.lock().unwrap();
        game.players[0].id = ada_socket.id.to_string();
        let ben = game
            .add_player(
                ben_socket.id.to_string(),
                "client-b".into(),
                "Ben".into(),
                None,
            )
            .unwrap();
        game.players[1].team_id = Some("red".into());
        game.engine.players[1].team_id = Some("red".into());
        (ben.player_token.unwrap(), game.arm_abort())
    };
    let ada_ctx = HandlerCtx {
        registry,
        io: ada_io,
        client_id: "client-a".into(),
        db_pool: None,
        session_token: None,
        satellite_token: None,
        user_cache: Arc::new(RwLock::new(None)),
    };
    let ben_ctx = HandlerCtx {
        io: ben_io,
        client_id: "client-b".into(),
        ..ada_ctx.clone()
    };
    crate::socket::player::register(&ada_socket, ada_ctx);
    crate::socket::player::register(&ben_socket, ben_ctx.clone());
    register(&ben_socket, ben_ctx);

    ada.emit(
        constants::player::SELECTED_ANSWER,
        serde_json::json!({"gameId": game_id, "data": {"answerKey": 0, "playerToken": ada_token}}),
    )
    .await;
    assert!(ada
        .poll_events()
        .await
        .iter()
        .any(|(event, payload)| { event == constants::game::STATUS && payload["name"] == "WAIT" }));
    ben.emit(
        constants::player::ITEM_APPLY,
        serde_json::json!({"gameId": game_id, "questionIndex": 0, "itemId": "skip", "playerToken": ben_token}),
    )
    .await;
    assert!(ben.poll_events().await.iter().any(|(event, payload)| {
        event == constants::player::ITEM_RESULT && payload["accepted"] == true
    }));
    assert_eq!(game_ref.lock().unwrap().completed_player_count(), 2);
    assert!(
        tokio::time::timeout(Duration::from_millis(150), abort.notified())
            .await
            .is_err()
    );

    ada.emit(
        constants::player::SELECT_CONFIDENCE,
        serde_json::json!({"gameId": game_id, "confidence": "high", "playerToken": ada_token}),
    )
    .await;
    assert!(
        tokio::time::timeout(Duration::from_millis(150), abort.notified())
            .await
            .is_err()
    );
    assert!(game_ref
        .lock()
        .unwrap()
        .pyramid_confidence_votes
        .contains_key("client-a"));
    ben.emit(
        constants::player::SELECT_CONFIDENCE,
        serde_json::json!({"gameId": game_id, "confidence": "low", "playerToken": ben_token}),
    )
    .await;
    tokio::time::timeout(Duration::from_secs(2), abort.notified())
        .await
        .expect("the final wager from the player who skipped should reveal");
    assert!(game_ref
        .lock()
        .unwrap()
        .pyramid_confidence_votes
        .contains_key("client-b"));
    ada_server.abort();
    ben_server.abort();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn wire_skip_consumes_inventory_and_marks_only_current_question() {
    let (client, io, socket, server) = PollingSocketClient::connect().await;
    let (registry, game_ref, game_id, token) = setup_game("client-a").await;
    {
        let mut game = game_ref.lock().unwrap();
        game.add_player("other-socket".into(), "client-b".into(), "Bob".into(), None)
            .unwrap();
        game.players[1].team_id = Some("red".into());
        game.engine.players[1].team_id = Some("red".into());
    }
    register(
        &socket,
        HandlerCtx {
            registry,
            io,
            client_id: "client-a".into(),
            db_pool: None,
            session_token: None,
            satellite_token: None,
            user_cache: Arc::new(RwLock::new(None)),
        },
    );
    client
        .emit(
            constants::player::ITEM_APPLY,
            serde_json::json!({
                "gameId": game_id,
                "questionIndex": 0,
                "itemId": "skip",
                "playerToken": token,
            }),
        )
        .await;

    let snapshot = game_to_snapshot(&game_ref.lock().unwrap());
    assert_eq!(
        snapshot["playerItemInventories"]["client-a"]["skip"], 0,
        "successful skip must consume exactly one authoritative item"
    );
    assert_eq!(
        snapshot["pyramidSkippedQuestionByPlayer"]["client-a"], 0,
        "skip must bind to current question index, not a global boolean"
    );
    assert!(
        snapshot["pyramidSkippedQuestionByPlayer"]
            .get("client-b")
            .is_none(),
        "skip must affect only the applying player"
    );
    {
        let mut game = game_ref.lock().unwrap();
        game.engine.current_question_index = 1;
        assert!(
            !game.has_skipped_current_question("client-a"),
            "skip must not carry into the next question"
        );
    }
    server.abort();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn skip_blocks_answer_and_reconnect_reports_already_answered() {
    let (client, io, socket, server) = PollingSocketClient::connect().await;
    let (registry, game_ref, game_id, token) = setup_game("client-a").await;
    game_ref.lock().unwrap().players[0].id = socket.id.to_string();
    let ctx = HandlerCtx {
        registry,
        io,
        client_id: "client-a".into(),
        db_pool: None,
        session_token: None,
        satellite_token: None,
        user_cache: Arc::new(RwLock::new(None)),
    };
    register(&socket, ctx.clone());
    crate::socket::player::register(&socket, ctx);

    client
        .emit(
            constants::player::ITEM_APPLY,
            serde_json::json!({"gameId": game_id, "questionIndex": 0, "itemId": "skip", "playerToken": token}),
        )
        .await;
    client
        .emit(
            constants::player::SELECTED_ANSWER,
            serde_json::json!({
                "gameId": game_id,
                "data": {"answerKey": 0, "playerToken": token}
            }),
        )
        .await;
    assert!(
        game_ref.lock().unwrap().engine.current_answers.is_empty(),
        "a skipped player must not answer the same question afterwards"
    );

    client
        .emit(
            constants::player::RECONNECT,
            serde_json::json!({"gameId": game_id, "playerToken": token}),
        )
        .await;
    let events = client.poll_events().await;
    assert!(
        events.iter().any(|(event, payload)| {
            event == constants::player::SUCCESS_RECONNECT
                && payload["alreadyAnswered"] == true
                && payload["skipped"] == true
        }),
        "reconnect must preserve player-only skip lock; events={events:?}"
    );
    server.abort();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn second_skip_rejects_out_of_stock_without_extra_state_change() {
    let (client, io, socket, server) = PollingSocketClient::connect().await;
    let (registry, game_ref, game_id, token) = setup_game("client-a").await;
    register(
        &socket,
        HandlerCtx {
            registry,
            io,
            client_id: "client-a".into(),
            db_pool: None,
            session_token: None,
            satellite_token: None,
            user_cache: Arc::new(RwLock::new(None)),
        },
    );
    let payload = serde_json::json!({
        "gameId": game_id,
        "questionIndex": 0,
        "itemId": "skip",
        "playerToken": token,
    });
    client
        .emit(constants::player::ITEM_APPLY, payload.clone())
        .await;
    client.emit(constants::player::ITEM_APPLY, payload).await;
    let events = client.poll_events().await;
    assert!(
        events.iter().any(|(event, payload_ev)| {
            event == constants::player::ITEM_RESULT && payload_ev["accepted"] == false
        }),
        "second skip must be denied; events={events:?}"
    );
    let snapshot = game_to_snapshot(&game_ref.lock().unwrap());
    assert_eq!(snapshot["playerItemInventories"]["client-a"]["skip"], 0);
    assert_eq!(
        snapshot["pyramidSkippedQuestionByPlayer"]
            .as_object()
            .unwrap()
            .len(),
        1
    );
    server.abort();
}

/// An item tapped for an earlier question must not hit the one that is open now.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn late_items_do_not_touch_the_next_question() {
    let (client, io, socket, server) = PollingSocketClient::connect().await;
    let (registry, game_ref, game_id, token) = setup_game("client-a").await;
    {
        let mut game = game_ref.lock().unwrap();
        game.add_player("other-socket".into(), "client-b".into(), "Bob".into(), None)
            .unwrap();
        game.players[1].team_id = Some("blue".into());
        game.engine.players[1].team_id = Some("blue".into());
        game.players[1].points = MAX_POINTS;
        game.engine.players[1].points = MAX_POINTS;
        game.engine.current_question_index = 1;
    }
    register(
        &socket,
        HandlerCtx {
            registry,
            io,
            client_id: "client-a".into(),
            db_pool: None,
            session_token: None,
            satellite_token: None,
            user_cache: Arc::new(RwLock::new(None)),
        },
    );

    for (item_id, target) in [("skip", None), ("push-down", Some("blue"))] {
        client
            .emit(
                constants::player::ITEM_APPLY,
                serde_json::json!({
                    "gameId": game_id,
                    "questionIndex": 0,
                    "itemId": item_id,
                    "targetTeamId": target,
                    "playerToken": token,
                }),
            )
            .await;
        let events = client.poll_events().await;
        assert!(
            events.iter().any(|(event, payload)| {
                event == constants::player::ITEM_RESULT
                    && payload["itemId"] == item_id
                    && payload["accepted"] == false
            }),
            "late {item_id} must be denied; events={events:?}"
        );
    }

    let snapshot = game_to_snapshot(&game_ref.lock().unwrap());
    let inventory = &snapshot["playerItemInventories"]["client-a"];
    assert_eq!(inventory["skip"], 1);
    assert_eq!(inventory["pushDown"], 1);
    assert_eq!(
        snapshot["pyramidSkippedQuestionByPlayer"],
        serde_json::json!({})
    );
    assert_eq!(snapshot["pyramidPushDownSteps"], serde_json::json!({}));
    server.abort();
}
