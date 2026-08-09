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
