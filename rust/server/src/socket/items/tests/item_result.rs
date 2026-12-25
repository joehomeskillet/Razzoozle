use super::*;
use razzoozle_engine::scoring::MAX_POINTS;

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn wire_emits_skip_ack_on_success() {
    let (client, io, socket, server) = PollingSocketClient::connect().await;
    let (registry, _game_ref, game_id, token) = setup_game("client-a").await;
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

    let events = client.poll_events().await;
    assert!(
        events.iter().any(|(event, payload)| {
            event == constants::player::ITEM_RESULT
                && payload["accepted"] == true
                && payload["itemId"] == "skip"
        }),
        "accepted skip must emit player:itemResult with accepted=true; events={events:?}"
    );
    server.abort();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn wire_emits_push_down_ack_on_success_with_target() {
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
        game.players[1].points = MAX_POINTS;
        game.engine.players[1].points = MAX_POINTS;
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
                "itemId": "push-down",
                "targetTeamId": "blue",
                "playerToken": token,
            }),
        )
        .await;

    let events = client.poll_events().await;
    assert!(
        events.iter().any(|(event, payload)| {
            event == constants::player::ITEM_RESULT
                && payload["accepted"] == true
                && payload["itemId"] == "push-down"
                && payload["targetTeamId"] == "blue"
        }),
        "accepted push-down must emit player:itemResult with accepted=true and targetTeamId; events={events:?}"
    );
    server.abort();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn wire_emits_deny_on_invalid_token() {
    let (client, io, socket, server) = PollingSocketClient::connect().await;
    let (registry, _game_ref, game_id, _token) = setup_game("client-a").await;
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
        events.iter().any(|(event, payload)| {
            event == constants::player::ITEM_RESULT
                && payload["accepted"] == false
                && payload["itemId"] == "skip"
        }),
        "invalid token must emit player:itemResult with accepted=false; events={events:?}"
    );
    server.abort();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn wire_emits_deny_on_invalid_push_down_target_with_target_in_payload() {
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
        game.players[1].points = MAX_POINTS;
        game.engine.players[1].points = MAX_POINTS;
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

    // Missing targetTeamId
    client
        .emit(
            constants::player::ITEM_APPLY,
            serde_json::json!({
                "gameId": game_id,
                "questionIndex": 0,
                "itemId": "push-down",
                "playerToken": token,
            }),
        )
        .await;

    let events = client.poll_events().await;
    assert!(
        events.iter().any(|(event, payload)| {
            event == constants::player::ITEM_RESULT
                && payload["accepted"] == false
                && payload["itemId"] == "push-down"
        }),
        "push-down without target must emit player:itemResult with accepted=false; events={events:?}"
    );
    server.abort();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn wire_emits_deny_on_out_of_stock() {
    let (client, io, socket, server) = PollingSocketClient::connect().await;
    let (registry, _game_ref, game_id, token) = setup_game("client-a").await;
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

    // First skip succeeds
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
    client.poll_events().await; // consume the ack

    // Second skip fails (out of stock)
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

    let events = client.poll_events().await;
    assert!(
        events.iter().any(|(event, payload)| {
            event == constants::player::ITEM_RESULT
                && payload["accepted"] == false
                && payload["itemId"] == "skip"
        }),
        "out-of-stock skip must emit player:itemResult with accepted=false; events={events:?}"
    );
    server.abort();
}
