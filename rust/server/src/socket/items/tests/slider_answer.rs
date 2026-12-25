use super::*;

/// A decimal slider value must reach scoring unchanged over the live wire.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn wire_decimal_slider_answer_is_recorded_and_scored() {
    let (client, io, socket, server) = PollingSocketClient::connect().await;
    let (registry, game_ref, game_id, token) = setup_game("client-a").await;
    game_ref.lock().unwrap().low_latency = true;
    game_ref.lock().unwrap().players[0].id = socket.id.to_string();
    game_ref.lock().unwrap().engine.quiz.questions[0] = serde_json::from_value(serde_json::json!({
        "question": "How much?",
        "type": "slider",
        "min": 0,
        "max": 5,
        "step": 0.5,
        "correct": 2.5,
        "cooldown": 0,
        "time": 20
    }))
    .unwrap();
    crate::socket::player::register(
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
        .send_event(
            constants::player::SELECTED_ANSWER,
            serde_json::json!({
                "gameId": game_id,
                "data": {
                    "answerKey": 2.5, "playerToken": token, "clientMessageId": "decimal-slider"
                }
            }),
        )
        .await;

    tokio::time::timeout(Duration::from_secs(5), async {
        loop {
            if let Some((_, ack)) = client
                .poll_events()
                .await
                .into_iter()
                .find(|(event, _)| event == constants::player::ANSWER_ACK)
            {
                assert_eq!(ack["accepted"], true);
                assert_eq!(ack["clientMessageId"], "decimal-slider");
                break;
            }
        }
    })
    .await
    .expect("slider answer ack timed out");

    let game = game_ref.lock().unwrap();
    let input = &game.engine.current_answers["client-a"].answer_input;
    assert_eq!(input.answer_key, Some(2.5));
    let result = razzoozle_engine::eval::evaluate_answer(game.engine.current_question(), input);
    assert!(result.correct);
    assert_eq!(result.base, 1.0);
    server.abort();
}
