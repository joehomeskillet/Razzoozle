use super::*;

#[tokio::test]
async fn expired_pyramid_question_rejects_items_and_wagers_during_reconnect_grace() {
    let (client, io, socket, server) = PollingSocketClient::connect().await;
    let _server = crate::socket::test_support::AbortOnDrop(server);
    let (registry, game_ref, game_id, token) = setup_game("client-a").await;
    {
        let mut game = game_ref.lock().unwrap();
        game.deadline_instant = None;
        assert_eq!(game.engine.phase, GamePhase::SelectAnswer);
    }
    let ctx = HandlerCtx {
        registry,
        io,
        client_id: "client-a".into(),
        db_pool: None,
        session_token: None,
        satellite_token: None,
        user_cache: Arc::new(RwLock::new(None)),
    };
    crate::socket::player::register(&socket, ctx.clone());
    register(&socket, ctx);

    client
        .emit(
            constants::player::ITEM_APPLY,
            serde_json::json!({
                "gameId": game_id, "questionIndex": 0, "itemId": "skip", "playerToken": token,
            }),
        )
        .await;
    assert!(client.poll_events().await.iter().any(|(event, reply)| {
        event == constants::player::ITEM_RESULT && reply["accepted"] == false
    }));
    client
        .emit(
            constants::player::SELECT_CONFIDENCE,
            serde_json::json!({"gameId": game_id, "confidence": "high", "playerToken": token}),
        )
        .await;
    let events = client.poll_events().await;
    assert!(events.iter().any(|(event, reply)| {
        event == constants::game::ERROR_MESSAGE && reply == "errors:game.invalidAnswer"
    }));
    let game = game_ref.lock().unwrap();
    assert_eq!(
        game.player_item_inventories["client-a"].count(ItemTypeId::Skip),
        1
    );
    assert!(!game.has_skipped_current_question("client-a"));
    assert!(game.pyramid_confidence_votes.is_empty());
}

#[tokio::test]
async fn reveal_beside_a_skip_cannot_overtake_its_wait() {
    use crate::socket::reveal_helpers::perform_reveal_and_broadcast;

    let (client, io, socket, server) = PollingSocketClient::connect().await;
    let (registry, game_ref, game_id, token) = setup_game("client-a").await;
    {
        let mut game = game_ref.lock().unwrap();
        game.players[0].id = socket.id.to_string();
        game.engine.players[0].id = socket.id.to_string();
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

    // The game loop reveals on its own task, not in the socket's queue. Start that reveal on
    // another thread at the critical moment: the skip counts, its WAIT is not sent yet.
    let (hook_tx, hook_rx) = tokio::sync::oneshot::channel();
    BEFORE_WAIT.set(Some(Box::new({
        let (game_ref, game_id) = (game_ref.clone(), game_id.clone());
        move || {
            let skip_holds_lock = matches!(
                game_ref.try_lock(),
                Err(std::sync::TryLockError::WouldBlock)
            );
            let runtime = tokio::runtime::Handle::current();
            let (step_tx, step_rx) = std::sync::mpsc::channel();
            let reveal = tokio::task::spawn_blocking(move || {
                step_tx.send("started").ok();
                runtime.block_on(perform_reveal_and_broadcast(game_ref, game_id, io, true));
                step_tx.send("revealed").ok();
            });
            let timeout = Duration::from_secs(5);
            assert_eq!(step_rx.recv_timeout(timeout), Ok("started"));
            // Nothing holds back a reveal that finds the lock free: let it win the race.
            if !skip_holds_lock {
                assert_eq!(step_rx.recv_timeout(timeout), Ok("revealed"));
            }
            hook_tx.send((skip_holds_lock, reveal)).ok();
        }
    })));
    client
        .send_event(
            constants::player::ITEM_APPLY,
            serde_json::json!({"gameId": game_id, "questionIndex": 0, "itemId": "skip", "playerToken": token}),
        )
        .await;

    let (skip_holds_lock, reveal) = tokio::time::timeout(Duration::from_secs(15), hook_rx)
        .await
        .expect("the skip never reached its WAIT")
        .unwrap();
    reveal.await.unwrap();
    let order = tokio::time::timeout(Duration::from_secs(5), async {
        let mut order = Vec::new();
        while order.len() < 2 {
            order.extend(
                client
                    .poll_events()
                    .await
                    .into_iter()
                    .filter(|(event, _)| event == constants::game::STATUS)
                    .map(|(_, payload)| payload["name"].as_str().unwrap().to_owned()),
            );
        }
        order
    })
    .await
    .expect("expected WAIT and SHOW_RESULT");
    server.abort();
    assert_eq!(
        (order, skip_holds_lock),
        (vec!["WAIT".to_owned(), "SHOW_RESULT".to_owned()], true)
    );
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
async fn skip_counts_as_answered_for_the_team() {
    let (client, io, socket, server) = PollingSocketClient::connect().await;
    let (registry, game_ref, game_id, token) = setup_game("client-a").await;
    {
        let mut game = game_ref.lock().unwrap();
        game.players[0].id = socket.id.to_string();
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
            serde_json::json!({"gameId": game_id, "questionIndex": 0, "itemId": "skip", "playerToken": token}),
        )
        .await;

    let events = client.poll_events().await;
    let status = events
        .iter()
        .find(|(event, _)| event == constants::player::PYRAMID_STATUS)
        .map(|(_, status)| status)
        .unwrap_or_else(|| panic!("a skip must refresh the team counter; events={events:?}"));
    assert_eq!(status["answeredCount"], 1);
    assert_eq!(status["memberCount"], 2);
    assert_eq!(status["itemCounts"]["skip"], 0);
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
