use super::*;

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn reveal_beside_a_skip_cannot_overtake_its_wait() {
    use crate::socket::reveal_helpers::perform_reveal_and_broadcast;

    let (client, io, socket, server) = PollingSocketClient::connect().await;
    let (registry, game_ref, game_id, token) = setup_game("client-a").await;
    let stocked = {
        let mut game = game_ref.lock().unwrap();
        game.players[0].id = socket.id.to_string();
        game.engine.players[0].id = socket.id.to_string();
        game.player_item_inventories.clone()
    };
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

    // The game loop reveals on its own task, not in the socket's queue. Here it takes the
    // game lock the moment the skip is visible. The threads really race, hence the rounds.
    for _ in 0..200 {
        {
            let mut game = game_ref.lock().unwrap();
            game.engine.phase = GamePhase::SelectAnswer;
            game.pyramid_skipped_question_by_player.clear();
            game.player_item_inventories = stocked.clone();
        }
        let reveal = tokio::task::spawn_blocking({
            let (game_ref, game_id, io) = (game_ref.clone(), game_id.clone(), io.clone());
            let socket = socket.clone();
            let runtime = tokio::runtime::Handle::current();
            move || {
                let deadline = std::time::Instant::now() + Duration::from_secs(5);
                loop {
                    assert!(
                        std::time::Instant::now() < deadline,
                        "the skip never counted"
                    );
                    let game = game_ref.lock().unwrap();
                    if game.has_skipped_current_question("client-a") {
                        socket.emit("test:revealLocked", &()).unwrap();
                        break;
                    }
                    drop(game);
                    std::thread::yield_now();
                }
                runtime.block_on(perform_reveal_and_broadcast(game_ref, game_id, io, true));
            }
        });
        client
            .send_event(
                constants::player::ITEM_APPLY,
                serde_json::json!({"gameId": game_id, "questionIndex": 0, "itemId": "skip", "playerToken": token}),
            )
            .await;

        let order = tokio::time::timeout(Duration::from_secs(5), async {
            let mut order = Vec::new();
            while order.len() < 3 {
                order.extend(client.poll_events().await.into_iter().filter_map(
                    |(event, payload)| match event.as_str() {
                        constants::game::STATUS => payload["name"].as_str().map(str::to_owned),
                        "test:revealLocked" => Some(event),
                        _ => None,
                    },
                ));
            }
            order
        })
        .await
        .expect("expected WAIT, the locked reveal and SHOW_RESULT");
        reveal.await.unwrap();
        assert_eq!(order, ["WAIT", "test:revealLocked", "SHOW_RESULT"]);
    }
    server.abort();
}

#[tokio::test]
async fn pyramid_last_skip_keeps_confidence_window_open() {
    let (ada, ada_io, ada_socket, ada_server) = PollingSocketClient::connect().await;
    let (ben, ben_io, ben_socket, ben_server) = PollingSocketClient::connect().await;
    let (registry, game_ref, game_id, ada_token) = setup_game("client-a").await;
    let (ben_token, abort) = {
        let mut game = game_ref.lock().unwrap();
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
            event == constants::player::SUCCESS_RECONNECT && payload["alreadyAnswered"] == true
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
