use super::*;

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn wire_rejects_wrong_token_without_consuming_inventory() {
    let (client, io, socket, server) = PollingSocketClient::connect().await;
    let (registry, game_ref, game_id, _token) = setup_game("client-a").await;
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
                "playerToken": "wrong",
            }),
        )
        .await;
    let events = client.poll_events().await;
    assert!(
        events.iter().any(
            |(event, payload_ev)| event == constants::player::ITEM_RESULT
                && payload_ev["accepted"] == false
        ),
        "token mismatch must use the existing safe error wire"
    );
    let snapshot = game_to_snapshot(&game_ref.lock().unwrap());
    assert_eq!(snapshot["playerItemInventories"]["client-a"]["skip"], 1);
    server.abort();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn wire_rejects_invalid_targets_at_minimum_without_consuming() {
    let (client, io, socket, server) = PollingSocketClient::connect().await;
    let (registry, game_ref, game_id, token) = setup_game("client-a").await;
    {
        let mut game = game_ref.lock().unwrap();
        game.add_player(
            "target-socket".into(),
            "client-b".into(),
            "Bob".into(),
            None,
        )
        .unwrap();
        game.players[1].team_id = Some("blue".into());
        game.engine.players[1].team_id = Some("blue".into());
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

    for target in [None, Some("red"), Some("missing"), Some("blue")] {
        let mut payload = serde_json::json!({
            "gameId": game_id,
            "questionIndex": 0,
            "itemId": "push-down",
            "playerToken": token,
        });
        if let Some(target) = target {
            payload["targetTeamId"] = serde_json::json!(target);
        }
        client
            .emit(constants::player::ITEM_APPLY, payload.clone())
            .await;
        let events = client.poll_events().await;
        assert!(
            events.iter().any(
                |(event, payload_ev)| event == constants::player::ITEM_RESULT
                    && payload_ev["accepted"] == false
            ),
            "invalid/minimum target {target:?} must reject"
        );
    }
    let snapshot = game_to_snapshot(&game_ref.lock().unwrap());
    assert_eq!(snapshot["playerItemInventories"]["client-a"]["pushDown"], 1);
    assert_eq!(snapshot["pyramidPushDownSteps"], serde_json::json!({}));
    server.abort();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn wire_rejects_invalid_phase_bot_disconnected_and_legacy_token() {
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

    {
        game_ref.lock().unwrap().engine.phase = GamePhase::ShowResult;
    }
    client
        .emit(
            constants::player::ITEM_APPLY,
            serde_json::json!({"gameId": game_id, "questionIndex": 0, "itemId": "skip", "playerToken": token}),
        )
        .await;
    assert!(client
        .poll_events()
        .await
        .iter()
        .any(
            |(event, payload_ev)| event == constants::player::ITEM_RESULT
                && payload_ev["accepted"] == false
        ));

    {
        let mut game = game_ref.lock().unwrap();
        game.engine.phase = GamePhase::SelectAnswer;
        game.players[0].is_bot = Some(true);
    }
    client
        .emit(
            constants::player::ITEM_APPLY,
            serde_json::json!({"gameId": game_id, "questionIndex": 0, "itemId": "skip", "playerToken": token}),
        )
        .await;
    assert!(client
        .poll_events()
        .await
        .iter()
        .any(
            |(event, payload_ev)| event == constants::player::ITEM_RESULT
                && payload_ev["accepted"] == false
        ));

    {
        let mut game = game_ref.lock().unwrap();
        game.players[0].is_bot = None;
        game.players[0].connected = false;
    }
    client
        .emit(
            constants::player::ITEM_APPLY,
            serde_json::json!({"gameId": game_id, "questionIndex": 0, "itemId": "skip", "playerToken": token}),
        )
        .await;
    assert!(client
        .poll_events()
        .await
        .iter()
        .any(
            |(event, payload_ev)| event == constants::player::ITEM_RESULT
                && payload_ev["accepted"] == false
        ));

    {
        let mut game = game_ref.lock().unwrap();
        game.players[0].connected = true;
        game.players[0].player_token = None;
    }
    client
        .emit(
            constants::player::ITEM_APPLY,
            serde_json::json!({"gameId": game_id, "questionIndex": 0, "itemId": "skip", "playerToken": token}),
        )
        .await;
    assert!(client
        .poll_events()
        .await
        .iter()
        .any(
            |(event, payload_ev)| event == constants::player::ITEM_RESULT
                && payload_ev["accepted"] == false
        ));

    {
        let mut game = game_ref.lock().unwrap();
        game.players[0].player_token = Some(token.clone());
        game.players[0].team_id = None;
    }
    client
        .emit(
            constants::player::ITEM_APPLY,
            serde_json::json!({"gameId": game_id, "questionIndex": 0, "itemId": "skip", "playerToken": token}),
        )
        .await;
    assert!(client
        .poll_events()
        .await
        .iter()
        .any(
            |(event, payload_ev)| event == constants::player::ITEM_RESULT
                && payload_ev["accepted"] == false
        ));

    {
        let mut game = game_ref.lock().unwrap();
        game.players[0].team_id = Some("red".into());
        game.selected_modes.experience_mode = None;
    }
    client
        .emit(
            constants::player::ITEM_APPLY,
            serde_json::json!({"gameId": game_id, "questionIndex": 0, "itemId": "skip", "playerToken": token}),
        )
        .await;
    assert!(client
        .poll_events()
        .await
        .iter()
        .any(
            |(event, payload_ev)| event == constants::player::ITEM_RESULT
                && payload_ev["accepted"] == false
        ));

    let snapshot = game_to_snapshot(&game_ref.lock().unwrap());
    assert_eq!(snapshot["playerItemInventories"]["client-a"]["skip"], 1);
    server.abort();
}
