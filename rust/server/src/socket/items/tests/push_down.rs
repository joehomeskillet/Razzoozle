use super::*;

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn wire_push_down_changes_production_projection_by_exactly_one_step() {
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
    socket.join(format!("display:{game_id}"));
    let before = {
        let game = game_ref.lock().unwrap();
        let ExperiencePayload::Pyramid(payload) =
            crate::socket::manager::game_flow::pyramid_display::build_pyramid_payload_from_game(
                &game,
            )
        else {
            panic!("pyramid payload");
        };
        payload
            .team_steps
            .into_iter()
            .find(|team| team.team_id == "blue")
            .unwrap()
            .step
    };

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

    let after = {
        let game = game_ref.lock().unwrap();
        let ExperiencePayload::Pyramid(payload) =
            crate::socket::manager::game_flow::pyramid_display::build_pyramid_payload_from_game(
                &game,
            )
        else {
            panic!("pyramid payload");
        };
        payload
            .team_steps
            .into_iter()
            .find(|team| team.team_id == "blue")
            .unwrap()
            .step
    };
    assert_eq!(after, before - 1, "push-down must reduce one rendered step");
    let snapshot = game_to_snapshot(&game_ref.lock().unwrap());
    assert_eq!(snapshot["playerItemInventories"]["client-a"]["pushDown"], 0);
    let events = client.poll_events().await;
    assert!(
        events.iter().any(|(event, payload)| {
            event == constants::experience::TRANSITION
                && payload["payload"]["data"]["teamSteps"]
                    .as_array()
                    .is_some_and(|teams| {
                        teams.iter().any(|team| {
                            team["teamId"] == "blue"
                                && team["step"].as_i64() == Some(i64::from(after))
                        })
                    })
        }),
        "accepted push-down must immediately re-project game:experience; events={events:?}"
    );
    server.abort();
}

/// Wire order for the acting player: the result first, then the current state.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn wire_push_down_result_is_followed_by_current_targets_and_counts() {
    let (client, io, socket, server) = PollingSocketClient::connect().await;
    let (registry, game_ref, game_id, token) = setup_game("client-a").await;
    {
        let mut game = game_ref.lock().unwrap();
        game.players[0].id = socket.id.to_string();
        game.player_item_inventories
            .entry("client-a".into())
            .or_default()
            .push_down = 2;
        game.add_player(
            "target-socket".into(),
            "client-b".into(),
            "Bob".into(),
            None,
        )
        .unwrap();
        game.players[1].team_id = Some("blue".into());
        game.engine.players[1].team_id = Some("blue".into());
        // One step up: the first push-down is allowed, the second is not.
        game.players[1].points = MAX_POINTS / 9;
        game.engine.players[1].points = MAX_POINTS / 9;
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

    for accepted in [true, false] {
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
        assert_eq!(events.len(), 2, "accepted={accepted}: {events:?}");
        assert_eq!(events[0].0, constants::player::ITEM_RESULT);
        assert_eq!(events[0].1["accepted"], accepted);
        assert_eq!(events[1].0, constants::player::PYRAMID_STATUS);
        assert_eq!(events[1].1["targetTeamIds"], serde_json::json!([]));
        // The refused attempt costs nothing.
        assert_eq!(events[1].1["itemCounts"]["pushDown"], 1);
    }
    server.abort();
}
