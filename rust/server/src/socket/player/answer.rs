use super::HandlerCtx;
use crate::socket::items::maybe_advance_pyramid;
use razzoozle_engine::eval::AnswerInput;
use razzoozle_engine::state::GamePhase;
use razzoozle_protocol::constants;
use razzoozle_protocol::game::ExperienceMode;
use razzoozle_protocol::status::{GameStatus, WaitData};
use serde_json;
use socketioxide::extract::{Data, SocketRef};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const SCOREBOARD_THROTTLE_MS: u64 = 100;

pub(super) fn register_selected_answer(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::player::SELECTED_ANSWER, {
        let registry = ctx.registry.clone();
        let io_handle = ctx.io.clone();
        let client_id = ctx.client_id.clone();

        move |socket: SocketRef, Data::<serde_json::Value>(payload)| {
            let registry = registry.clone();
            let io_handle = io_handle.clone();
            let client_id = client_id.clone();

            tokio::spawn(async move {
                let game_id_opt = payload.get("gameId").and_then(|v| v.as_str());

                // Extract all answer fields
                let data_obj = payload.get("data");

                // #6: Validate answer data shape (must be non-null object)
                if data_obj.is_none() || !data_obj.unwrap().is_object() {
                    socket.emit(constants::game::ERROR_MESSAGE, "errors:game.invalidAnswer").ok();
                    return;
                }

                let answer_key_opt = data_obj
                    .and_then(|v| v.get("answerKey"))
                    .and_then(|v| v.as_f64());

                let answer_keys_opt = data_obj
                    .and_then(|v| v.get("answerKeys"))
                    .and_then(|v| v.as_array())
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|v| v.as_i64().map(|n| n as i32))
                            .collect::<Vec<i32>>()
                    });

                // #6: Validate answerKeys array is 1-4 elements if present
                if let Some(ref keys) = answer_keys_opt {
                    if keys.is_empty() || keys.len() > 4 {
                        socket.emit(constants::game::ERROR_MESSAGE, "errors:game.invalidAnswer").ok();
                        return;
                    }
                }

                let answer_text_opt = data_obj
                    .and_then(|v| v.get("answerText"))
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string());

                // #6: Validate answerText ≤ 400 UTF-8 bytes if present
                if let Some(ref text) = answer_text_opt {
                    if text.len() > 400 {
                        socket.emit(constants::game::ERROR_MESSAGE, "errors:game.invalidAnswer").ok();
                        return;
                    }
                }

                // Parse clientMessageId for low-latency ack
                let client_message_id = data_obj
                    .and_then(|v| v.get("clientMessageId"))
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string());

                // SEC-04: Extract playerToken for answer impersonation gate
                let player_token_opt = data_obj
                    .and_then(|v| v.get("playerToken"))
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string());

                let question_index_opt = data_obj
                    .and_then(|v| v.get("questionIndex"))
                    .and_then(|v| v.as_u64());

                // Get current server time (wall-clock) for response_time_ms calculation
                // This must be hoisted ABOVE the lock so it survives to the emit
                let server_now_ms = SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .map(|d| d.as_millis() as i64)
                    .unwrap_or(0);

                if let Some(game_id) = game_id_opt {
                    let game_opt = {
                        let registry = registry.read().await;
                        registry.get_game_by_id(game_id)
                    };

                    if let Some(game_ref) = game_opt {
                        let (record_result, low_latency) = {
                            let mut game = game_ref.lock().unwrap();
                            // Use the durable clientId from the socket handshake (captured at
                            // connect). The old code matched `p.id == socket.id`, but p.id is a
                            // generated player id that never equals socket.id — so the answer was
                            // stored under the raw socket id and reveal never found it → 0 points
                            // for every player. clientId is the same key reveal looks answers up by.

                            // Set engine clock to current wall-clock time so record_answer
                            // calculates response_time_ms correctly
                            game.engine.set_clock_ms(server_now_ms);

                            // SEC-04: token↔player-Match für JEDE Antwort. clientId ist client-
                            // kontrolliert (main.rs Handshake) und allein KEIN Auth-Nachweis.
                            let token_ok = match game.players.iter().find(|p| p.client_id == client_id) {
                                Some(p) => answer_token_gate(p.player_token.as_deref(), player_token_opt.as_deref()),
                                None => true,
                            };

                            if !token_ok {
                                drop(game);
                                tracing::warn!("answer denied: playerToken mismatch/missing (game={}, client_id={})", game_id, client_id);
                                socket.emit(constants::game::ERROR_MESSAGE, "errors:game.invalidAnswer").ok();
                                return;
                            }

                            // An answer can arrive after a network gap, when the next
                            // question is already open. No error event: the client would
                            // take it as the verdict on the question it shows by now.
                            let open_question = game.engine.current_question_index as u64;
                            if question_index_opt.is_some_and(|index| index != open_question) {
                                drop(game);
                                tracing::warn!(
                                    "answer dropped: question {:?} is not open, {} is (game={}, client_id={})",
                                    question_index_opt,
                                    open_question,
                                    game_id,
                                    client_id
                                );
                                return;
                            }

                            if game.has_skipped_current_question(&client_id) {
                                drop(game);
                                tracing::warn!(
                                    "answer denied: current question already skipped (game={}, client_id={})",
                                    game_id,
                                    client_id
                                );
                                socket
                                    .emit(
                                        constants::game::ERROR_MESSAGE,
                                        "errors:game.invalidAnswer",
                                    )
                                    .ok();
                                return;
                            }

                            // The phase alone is not enough: it stays SelectAnswer while a
                            // FlowerBattle target vote delays the reveal.
                            if !game
                                .deadline_instant
                                .is_some_and(|deadline| tokio::time::Instant::now() < deadline)
                            {
                                drop(game);
                                tracing::warn!(
                                    "answer denied: answer window closed (game={}, client_id={})",
                                    game_id,
                                    client_id
                                );
                                socket
                                    .emit(
                                        constants::game::ERROR_MESSAGE,
                                        "errors:game.invalidAnswer",
                                    )
                                    .ok();
                                return;
                            }

                            let result = game.engine.record_answer_input(
                                &client_id,
                                AnswerInput {
                                    answer_key: answer_key_opt,
                                    answer_keys: answer_keys_opt,
                                    answer_text: answer_text_opt,
                                },
                            );

                            // Touch activity on successful answer
                            if result.is_ok() {
                                game.touch();
                            }

                            // Capture low_latency flag for later use outside the lock
                            (result, game.low_latency)
                        };

                        // #6: Handle InvalidAnswerShape error from engine
                        match record_result {
                            Ok(_) => {
                                let game_id = game_id.to_string();

                                // Emit game:playerAnswer (count) to all in room
                                if low_latency {
                                    // Low-latency mode: coalesce via pending flag
                                    let should_spawn = {
                                        let mut game = game_ref.lock().unwrap();
                                        let should_spawn = !game.answer_count_push_pending;
                                        if should_spawn {
                                            game.answer_count_push_pending = true;
                                        }
                                        should_spawn
                                    };

                                    if should_spawn {
                                        let game_ref = game_ref.clone();
                                        let io_handle = io_handle.clone();
                                        let game_id = game_id.clone();

                                        tokio::spawn(async move {
                                            tokio::time::sleep(Duration::from_millis(SCOREBOARD_THROTTLE_MS)).await;

                                            // Re-lock and reset pending flag
                                            let should_emit = {
                                                let mut game = game_ref.lock().unwrap();
                                                game.answer_count_push_pending = false;
                                                // Only emit if still in SelectAnswer phase (not revealed yet)
                                                game.engine.phase == GamePhase::SelectAnswer
                                            };

                                            if should_emit {
                                                let answer_count = {
                                                    let game = game_ref.lock().unwrap();
                                                    game.completed_player_count() as i32
                                                };
                                                io_handle.to(game_id).emit(constants::game::PLAYER_ANSWER, &answer_count).ok();
                                            }
                                        });
                                    }
                                } else {
                                    // Non-LL mode: emit immediately (existing behavior)
                                    let answer_count = {
                                        let game = game_ref.lock().unwrap();
                                        game.completed_player_count() as i32
                                    };
                                    io_handle.to(game_id).emit(constants::game::PLAYER_ANSWER, &answer_count).ok();
                                }

                                // Emit WAIT status to the answering player's OWN socket only —
                                // matches node's `this.send(socket.id, STATUS.WAIT, ...)`
                                // (round-manager.ts selectAnswer()). Broadcasting this to the
                                // whole room (the previous rust behaviour) flipped the
                                // manager's AND every other still-answering player's screen
                                // away from the Answers view (losing the live X/Y count and,
                                // for other players, the answer buttons themselves) as soon as
                                // ONE player answered — which is exactly why the host got
                                // stuck on "0/1" and "all answered" never fired.
                                let wait_status = GameStatus::Wait(WaitData {
                                    text: "game:waitingForAnswers".to_string(),
                                    team_mode: None,
                                });
                                socket
                                    .emit(constants::game::STATUS, &wait_status).ok();

                                // Emit player:answerAck for low-latency mode
                                if low_latency {
                                    let ack = razzoozle_protocol::player::AnswerAck {
                                        accepted: true,
                                        reason: razzoozle_protocol::player::AnswerAckReason::Ok,
                                        server_received_at_ms: server_now_ms,
                                        client_message_id: client_message_id.clone(),
                                    };
                                    socket.emit(constants::player::ANSWER_ACK, &ack).ok();
                                }

                                let should_auto_advance = {
                                    let game = game_ref.lock().unwrap();
                                    if game.selected_modes.experience_mode == Some(ExperienceMode::PyramidClimb) {
                                        maybe_advance_pyramid(&game);
                                        false
                                    } else {
                                        // Fire only if all players (including disconnected) have answered and we have at least 1 player
                                        game.engine.phase == GamePhase::SelectAnswer
                                            && !game.players.is_empty()
                                            && game.completed_player_count() >= game.players.len()
                                    }
                                };

                                if should_auto_advance {
                                    // Don't reveal directly here — signal the game-lifecycle
                                    // task's per-question cooldown ticker (socket::lifecycle::
                                    // run_game_lifecycle) to wake immediately instead. It is the
                                    // ONE place that calls engine.reveal()/perform_reveal_and_
                                    // broadcast, so a natural timeout racing this all-answered
                                    // signal can never double-reveal (engine.reveal() is also
                                    // phase-guarded as a second line of defence).
                                    super::lifecycle::request_abort(&game_ref, GamePhase::SelectAnswer);
                                }
                            }
                            Err(_) => {
                                // Engine returned an error (e.g., InvalidAnswerShape)
                                socket.emit(constants::game::ERROR_MESSAGE, "errors:game.invalidAnswer").ok();
                            }
                        }
                    }
                }
            });
        }
    });
}

/// true = answer may be recorded.
///
/// Gate: if player has stored token (all regularly-joined via add_player),
/// supplied token must match exactly. Legacy players (snapshot-restores from
/// pre-token era, player_token = None) are allowed.
pub(crate) fn answer_token_gate(stored: Option<&str>, supplied: Option<&str>) -> bool {
    match stored {
        Some(s) => supplied == Some(s),
        None => true,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::socket::status_emit::tests::PollingSocketClient;
    use crate::state::{GameRegistry, QuizFixture};
    use std::sync::Arc;
    use tokio::sync::RwLock;

    #[tokio::test]
    async fn pyramid_last_answer_keeps_confidence_window_open() {
        let (client, io, socket, server) = PollingSocketClient::connect().await;
        let quiz = QuizFixture::load().unwrap();
        let mut registry = GameRegistry::new(&None, quiz.clone()).await;
        registry.quizzes.insert("test-quiz".into(), quiz);
        let (game_id, _, _) = registry
            .create_game(
                "offline-manager".into(),
                Some("test-quiz".into()),
                "manager-client".into(),
                None,
                false,
                serde_json::json!({"enabled": false}),
                None,
            )
            .unwrap();
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        let (token, abort) = {
            let mut game = game_ref.lock().unwrap();
            game.selected_modes.experience_mode = Some(ExperienceMode::PyramidClimb);
            let player = game
                .add_player(socket.id.to_string(), "client-a".into(), "Ada".into(), None)
                .unwrap();
            game.players[0].team_id = Some("red".into());
            game.engine.players[0].team_id = Some("red".into());
            game.add_player("old-socket".into(), "client-b".into(), "Ben".into(), None)
                .unwrap();
            game.players[1].connected = false;
            game.engine.players[1].connected = false;
            game.engine.start().unwrap();
            game.engine.show_question(0).unwrap();
            game.engine.open_answers().unwrap();
            game.deadline_instant = Some(tokio::time::Instant::now() + Duration::from_secs(20));
            (player.player_token.unwrap(), game.arm_abort())
        };
        super::super::register(
            &socket,
            HandlerCtx {
                registry: Arc::new(RwLock::new(registry)),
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
                constants::player::SELECTED_ANSWER,
                serde_json::json!({ "gameId": game_id, "data": { "answerKey": 1, "playerToken": token } }),
            )
            .await;
        assert!(client.poll_events().await.iter().any(|(event, payload)| {
            event == constants::game::STATUS
                && payload["name"] == "WAIT"
                && payload["data"]["text"] == "game:waitingForAnswers"
        }));
        assert_eq!(game_ref.lock().unwrap().completed_player_count(), 1);
        assert!(
            tokio::time::timeout(Duration::from_millis(200), abort.notified())
                .await
                .is_err()
        );
        client
            .emit(
                constants::player::SELECT_CONFIDENCE,
                serde_json::json!({"gameId": game_id, "confidence": "high", "playerToken": token}),
            )
            .await;
        tokio::time::timeout(Duration::from_secs(2), abort.notified())
            .await
            .expect("the last wager should reveal without waiting for a disconnected player");
        server.abort();
    }

    /// An answer given to the previous question arrives after a network gap. It
    /// must not count for the open one, nor block the player's real answer.
    #[tokio::test]
    async fn answer_to_a_closed_question_is_dropped() {
        let (client, io, socket, server) = PollingSocketClient::connect().await;
        let quiz = QuizFixture::load().unwrap();
        let mut registry = GameRegistry::new(&None, quiz.clone()).await;
        registry.quizzes.insert("test-quiz".into(), quiz);
        let (game_id, _, _) = registry
            .create_game(
                "offline-manager".into(),
                Some("test-quiz".into()),
                "manager-client".into(),
                None,
                false,
                serde_json::json!({"enabled": false}),
                None,
            )
            .unwrap();
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        let token = {
            let mut game = game_ref.lock().unwrap();
            let player = game
                .add_player(socket.id.to_string(), "client-a".into(), "Ada".into(), None)
                .unwrap();
            game.engine.start().unwrap();
            game.engine.show_question(1).unwrap();
            game.engine.open_answers().unwrap();
            game.deadline_instant = Some(tokio::time::Instant::now() + Duration::from_secs(60));
            player.player_token.unwrap()
        };
        super::super::register(
            &socket,
            HandlerCtx {
                registry: Arc::new(RwLock::new(registry)),
                io,
                client_id: "client-a".into(),
                db_pool: None,
                session_token: None,
                satellite_token: None,
                user_cache: Arc::new(RwLock::new(None)),
            },
        );
        let answer = |question_index: u32, answer_key: u32| {
            serde_json::json!({ "gameId": game_id, "data": {
                "answerKey": answer_key,
                "playerToken": token,
                "questionIndex": question_index,
            } })
        };
        client
            .emit(constants::player::SELECTED_ANSWER, answer(0, 0))
            .await;
        // The handler sets the engine clock and decides about the answer under one
        // lock: once the clock runs, the late answer has been dealt with.
        tokio::time::timeout(Duration::from_secs(5), async {
            while game_ref.lock().unwrap().engine.clock_ms == 0 {
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
        })
        .await
        .expect("the late answer reaches the handler");
        assert!(
            game_ref.lock().unwrap().engine.current_answers.is_empty(),
            "an answer to a closed question was recorded"
        );
        client
            .emit(constants::player::SELECTED_ANSWER, answer(1, 1))
            .await;
        let mut events = Vec::new();
        while !events
            .iter()
            .any(|(event, _)| event == constants::game::STATUS)
        {
            events.extend(client.poll_events().await);
        }
        assert!(
            !events
                .iter()
                .any(|(event, _)| event == constants::game::ERROR_MESSAGE),
            "{events:?}"
        );
        assert_eq!(
            game_ref.lock().unwrap().engine.current_answers["client-a"]
                .answer_input
                .answer_key,
            Some(1.0)
        );
        server.abort();
    }

    #[test]
    fn denies_when_token_missing() {
        assert!(!answer_token_gate(Some("a"), None));
    }

    #[test]
    fn denies_when_token_mismatched() {
        assert!(!answer_token_gate(Some("a"), Some("b")));
    }

    #[test]
    fn allows_when_token_matches() {
        assert!(answer_token_gate(Some("a"), Some("a")));
    }

    #[test]
    fn allows_legacy_player_without_stored_token() {
        assert!(answer_token_gate(None, Some("anything")));
    }
}
