use super::HandlerCtx;
use crate::http::solo::{decode_sequencing_wire_ids, SEQUENCING_WIRE_ID_LEN};
use crate::socket::items::maybe_advance_pyramid;
use crate::socket::lifecycle::pyramid_items_emit::emit_pyramid_player_statuses;
use razzoozle_engine::eval::AnswerInput;
use razzoozle_engine::state::GamePhase;
use razzoozle_protocol::constants;
use razzoozle_protocol::game::ExperienceMode;
use razzoozle_protocol::player::{AnswerAck, AnswerAckReason};
use razzoozle_protocol::quizz::{Question, QuestionType};
use razzoozle_protocol::status::{GameStatus, WaitData};
use serde_json;
use socketioxide::extract::{Data, SocketRef};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const SCOREBOARD_THROTTLE_MS: u64 = 100;
const MAX_STRUCTURED_ANSWER_BYTES: usize = 10_000;

fn json_string_len(text: &str) -> usize {
    2 + text
        .bytes()
        .map(|byte| match byte {
            b'"' | b'\\' | b'\x08' | b'\t' | b'\n' | b'\x0c' | b'\r' => 2,
            0..=31 => 6,
            _ => 1,
        })
        .sum::<usize>()
}

fn answer_text_limit(question: &Question) -> usize {
    use QuestionType::*;

    // In a nonempty compact JSON array, each entry adds one separator byte,
    // and the brackets minus the missing trailing comma add one more byte.
    let index_entry_len = |option_count: usize| {
        option_count.saturating_sub(1).checked_ilog10().unwrap_or(0) as usize + 2
    };
    match question.r#type {
        Some(Sequencing) => {
            1 + question
                .items
                .iter()
                .flatten()
                .map(|item| json_string_len(&item.id) + 1)
                .sum::<usize>()
        }
        Some(FillBlank) => {
            1 + question
                .slots
                .iter()
                .flatten()
                .map(|slot| index_entry_len(slot.options.len()))
                .sum::<usize>()
        }
        Some(Matching) => {
            1 + question
                .left_items
                .iter()
                .flatten()
                .map(|item| index_entry_len(item.options.len()))
                .sum::<usize>()
        }
        Some(Wortarten) => {
            let label_len = question
                .pos_set
                .iter()
                .flatten()
                .map(|label| json_string_len(label))
                .max()
                .unwrap_or(2);
            let disabled = question.disabled_tokens.as_deref().unwrap_or_default();
            1 + question
                .tokens
                .iter()
                .flatten()
                .enumerate()
                .map(|(index, _)| {
                    if disabled.contains(&(index as i32)) {
                        3
                    } else {
                        label_len + 1
                    }
                })
                .sum::<usize>()
        }
        Some(SentenceBuilder) => question.chunks.as_ref().map_or(0, |chunks| {
            // The client joins chunks with spaces. Validation allows 16 × 40 Unicode scalars.
            chunks.iter().map(String::len).sum::<usize>() + chunks.len().saturating_sub(1)
        }),
        // Compact {"x":number,"y":number} with both numbers in [0, 1].
        Some(DropPin) => 64,
        Some(TypeAnswer) => constants::quizz::TYPE_ANSWER_MAX_CHARS * 4,
        _ => 400,
    }
}

/// Keep stored IDs in the engine and history. Old phones can still send the
/// stored IDs they received before the upgrade.
fn live_sequence_answer(
    game: &crate::state::Game,
    index: usize,
    text: Option<&str>,
) -> Option<String> {
    let text = text.filter(|text| text.len() <= MAX_STRUCTURED_ANSWER_BYTES)?;
    let question = game.engine.quiz.questions.get(index)?;
    if question.r#type != Some(QuestionType::Sequencing) {
        return None;
    }
    let items = question.items.as_deref()?;
    let ids: Vec<String> = serde_json::from_str(text).ok()?;
    decode_sequencing_wire_ids(&game.game_id, index, items, &ids)
}

/// The verdict on one tap. The echoed id ties it to that tap, also when the
/// client shows the next question by now.
fn send_answer_ack(
    socket: &SocketRef,
    reason: AnswerAckReason,
    server_received_at_ms: i64,
    client_message_id: Option<String>,
) {
    let ack = AnswerAck {
        accepted: reason == AnswerAckReason::Ok,
        reason,
        server_received_at_ms,
        client_message_id,
    };
    socket.emit(constants::player::ANSWER_ACK, &ack).ok();
}

fn send_answer_wait(socket: &SocketRef, game: &crate::state::Game, question_index: usize) {
    // The caller holds the game lock through the phase check and the send.
    if game.engine.phase == GamePhase::SelectAnswer
        && game.engine.current_question_index == question_index
    {
        let wait_status = GameStatus::Wait(WaitData {
            text: "game:waitingForAnswers".into(),
            team_mode: None,
            team_assignment: None,
            team_count: game.selected_modes.team_count,
            team_id: None,
            team_roster: None,
        });
        socket.emit(constants::game::STATUS, &wait_status).ok();
    }
}

// Reveal keeps one row per player, including those who did not answer.
// The history identifies players by name, so never guess between namesakes.
fn revealed_answer<'a>(
    game: &'a crate::state::Game,
    index: usize,
    client_id: &str,
) -> Option<&'a razzoozle_protocol::results_display::PlayerAnswerRecord> {
    let round = game.engine.questions_history.get(index)?;
    let player = game.players.iter().find(|p| p.client_id == client_id)?;
    let mut rows = round
        .player_answers
        .iter()
        .filter(|row| row.player_name == player.username);
    let row = rows.next()?;
    (row.response_ms.is_some() && rows.next().is_none()).then_some(row)
}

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
                    .and_then(|v| v.as_str());

                // Echoed in the ack, so the client knows which tap it is about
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
                        let device = crate::http::logs::log_device_ref(&client_id);
                        let (record_result, repeated, low_latency, open_question) = {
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
                                tracing::warn!("answer denied: playerToken mismatch/missing (game={}, client_id={})", game_id, device);
                                socket.emit(constants::game::ERROR_MESSAGE, "errors:game.invalidAnswer").ok();
                                return;
                            }

                            // The player went on in another tab, and that one answers now.
                            // Same lock as the handover, so no late answer slips past it.
                            // This tab has got its RESET and no longer shows the question.
                            let sender = socket.id.to_string();
                            if game
                                .players
                                .iter()
                                .any(|p| p.client_id == client_id && p.id != sender)
                            {
                                drop(game);
                                tracing::warn!(
                                    "answer dropped: socket no longer plays (game={})",
                                    game_id
                                );
                                return;
                            }

                            // An answer can arrive after a network gap, when the next
                            // question is already open. No error event: the client would
                            // take it as the verdict on the question it shows by now.
                            let open_question = game.engine.current_question_index;
                            if let Some(index) = question_index_opt.filter(|&index| index != open_question as u64) {
                                // Recover only the ACK. WAIT would close the new question.
                                if client_message_id.is_some() && index < open_question as u64
                                    && revealed_answer(&game, index as usize, &client_id).is_some_and(|row| {
                                        row.answer_id == answer_key_opt
                                            && row.answer_ids == answer_keys_opt
                                            && row.answer_text.as_deref() == live_sequence_answer(&game, index as usize, answer_text_opt).as_deref().or(answer_text_opt)
                                    })
                                {
                                    send_answer_ack(&socket, AnswerAckReason::Ok, server_now_ms, client_message_id);
                                    return;
                                }
                                drop(game);
                                tracing::warn!(
                                    "answer dropped: question {:?} is not open, {} is (game={}, client_id={})",
                                    question_index_opt,
                                    open_question,
                                    game_id,
                                    device
                                );
                                if client_message_id.is_some() {
                                    send_answer_ack(
                                        &socket,
                                        AnswerAckReason::TooLate,
                                        server_now_ms,
                                        client_message_id,
                                    );
                                }
                                return;
                            }

                            if game.has_skipped_current_question(&client_id) {
                                drop(game);
                                tracing::warn!(
                                    "answer denied: current question already skipped (game={}, client_id={})",
                                    game_id,
                                    device
                                );
                                socket
                                    .emit(
                                        constants::game::ERROR_MESSAGE,
                                        "errors:game.invalidAnswer",
                                    )
                                    .ok();
                                return;
                            }

                            let decoded = live_sequence_answer(&game, open_question, answer_text_opt);
                            let opaque_item_ids = decoded.is_some();
                            let answer = AnswerInput {
                                answer_key: answer_key_opt,
                                answer_keys: answer_keys_opt,
                                answer_text: decoded.or_else(|| answer_text_opt.map(str::to_owned)),
                            };
                            // The same answer again, after a repeated POST or a reconnect:
                            // it counts already, also if the question has closed since.
                            let repeated = game.engine.is_recorded_answer(&client_id, &answer);

                            if !repeated && !game.answer_window_open() {
                                drop(game);
                                tracing::warn!(
                                    "answer denied: answer window closed (game={}, client_id={})",
                                    game_id,
                                    device
                                );
                                if client_message_id.is_some() {
                                    send_answer_ack(
                                        &socket,
                                        AnswerAckReason::TooLate,
                                        server_now_ms,
                                        client_message_id,
                                    );
                                } else {
                                    socket
                                        .emit(
                                            constants::game::ERROR_MESSAGE,
                                            "errors:game.answerTooLate",
                                        )
                                        .ok();
                                }
                                return;
                            }

                            if answer_text_opt.is_some_and(|text| {
                                let question = game.engine.current_question();
                                let limit = if opaque_item_ids {
                                    1 + question.items.as_ref().map_or(0, Vec::len) * (SEQUENCING_WIRE_ID_LEN + 3)
                                } else {
                                    answer_text_limit(question)
                                };
                                text.len() > MAX_STRUCTURED_ANSWER_BYTES
                                    || text.len() > limit
                                    || (question.r#type == Some(QuestionType::TypeAnswer)
                                        && text.chars().count() > constants::quizz::TYPE_ANSWER_MAX_CHARS)
                            }) {
                                drop(game);
                                socket.emit(constants::game::ERROR_MESSAGE, "errors:game.invalidAnswer").ok();
                                return;
                            }

                            let result = if repeated {
                                Ok(())
                            } else {
                                game.engine.record_answer_input(&client_id, answer)
                            };

                            // Touch activity on successful answer
                            if result.is_ok() {
                                if !repeated && opaque_item_ids {
                                    if let Some(answer) = game.engine.current_answers.get_mut(&client_id) {
                                        answer.opaque_item_ids = true;
                                    }
                                }
                                game.touch();
                            }

                            (result, repeated, game.low_latency, open_question)
                        };

                        // #6: Handle InvalidAnswerShape error from engine
                        match record_result {
                            Ok(_) => {
                                let mut game = game_ref.lock().unwrap();

                                // Coalesce the room-wide answer count without delaying WAIT or the ACK.
                                if !repeated
                                    && game.engine.phase == GamePhase::SelectAnswer
                                    && game.engine.current_question_index == open_question
                                    && !game.answer_count_push_pending
                                {
                                    game.answer_count_push_pending = true;
                                    let game_ref = game_ref.clone();
                                    let registry = registry.clone();
                                    let io_handle = io_handle.clone();
                                    let game_id = game_id.to_owned();
                                    let due = tokio::time::Instant::now()
                                        + Duration::from_millis(SCOREBOARD_THROTTLE_MS);
                                    tokio::spawn(async move {
                                        tokio::time::sleep_until(due).await;
                                        // Removal holds the write guard through RESET.
                                        let registry = registry.read().await;
                                        if !registry.get_game_by_id(&game_id).is_some_and(|current| {
                                            std::sync::Arc::ptr_eq(&current, &game_ref)
                                        }) {
                                            return;
                                        }
                                        let mut game = game_ref.lock().unwrap();
                                        game.answer_count_push_pending = false;
                                        if game.engine.phase == GamePhase::SelectAnswer {
                                            // Sample the open round, even if the window began in the previous one.
                                            let count = game.completed_player_count() as i32;
                                            if count > 0 {
                                                io_handle.to(game_id.clone()).emit(constants::game::PLAYER_ANSWER, &count).ok();
                                                emit_pyramid_player_statuses(&io_handle, &game_id, &game);
                                            }
                                        }
                                    });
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
                                send_answer_wait(&socket, &game, open_question);

                                // The WAIT above is missing once the phase has changed,
                                // and it says nothing about which tap counted.
                                if low_latency || client_message_id.is_some() {
                                    send_answer_ack(
                                        &socket,
                                        AnswerAckReason::Ok,
                                        server_now_ms,
                                        client_message_id,
                                    );
                                }

                                // The original has already moved the game on.
                                if repeated {
                                    return;
                                }

                                if game.selected_modes.experience_mode == Some(ExperienceMode::PyramidClimb) {
                                    maybe_advance_pyramid(&game);
                                } else if game.selected_modes.time_limit_enabled()
                                    && game.engine.phase == GamePhase::SelectAnswer
                                    // Fire only if all players (including disconnected) have answered and we have at least 1 player
                                    && !game.players.is_empty()
                                    && game.completed_player_count() >= game.players.len()
                                {
                                    // Don't reveal directly here — signal the game-lifecycle
                                    // task's per-question cooldown ticker (socket::lifecycle::
                                    // run_game_lifecycle) to wake immediately instead. It is the
                                    // ONE place that calls engine.reveal()/perform_reveal_and_
                                    // broadcast, so a natural timeout racing this all-answered
                                    // signal can never double-reveal (engine.reveal() is also
                                    // phase-guarded as a second line of defence).
                                    // Same lock as the checks: while the phase is SelectAnswer
                                    // the signal cannot reach the result dwell.
                                    game.signal_abort();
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
    use serde_json::json;
    use std::sync::Arc;
    use tokio::sync::RwLock;

    #[tokio::test]
    async fn normal_mode_coalesces_answer_counts_without_delaying_player_wait() {
        check_coalesced_counts(ExperienceMode::Classic).await;
    }

    #[tokio::test]
    async fn pyramid_coalesces_live_team_counts_for_each_player() {
        check_coalesced_counts(ExperienceMode::PyramidClimb).await;
    }

    async fn check_coalesced_counts(mode: ExperienceMode) {
        let (clients, io, sockets, server) = PollingSocketClient::connect_many(2).await;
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
                json!({"enabled": false}),
                None,
            )
            .unwrap();
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        let registry = Arc::new(RwLock::new(registry));
        let mut tokens = Vec::new();
        for (index, socket) in sockets.iter().enumerate() {
            let client_id = format!("client-{index}");
            let player = game_ref
                .lock()
                .unwrap()
                .add_player(
                    socket.id.to_string(),
                    client_id.clone(),
                    format!("Player {index}"),
                    None,
                )
                .unwrap();
            tokens.push(player.player_token.unwrap());
            socket.join(game_id.clone());
            register_selected_answer(
                socket,
                HandlerCtx {
                    registry: registry.clone(),
                    io: io.clone(),
                    client_id,
                    db_pool: None,
                    session_token: None,
                    satellite_token: None,
                    user_cache: Arc::new(RwLock::new(None)),
                },
            );
        }
        {
            let mut game = game_ref.lock().unwrap();
            assert!(!game.low_latency);
            if mode == ExperienceMode::PyramidClimb {
                game.selected_modes.experience_mode = Some(mode);
                for i in 0..2 {
                    let team = Some(format!("team-{i}"));
                    game.players[i].team_id = team.clone();
                    game.engine.players[i].team_id = team;
                }
            }
            game.engine.start().unwrap();
            game.engine.show_question(0).unwrap();
            game.engine.open_answers().unwrap();
            game.deadline_instant = Some(tokio::time::Instant::now() + Duration::from_secs(20));
        }

        tokio::time::pause();
        // Keep the paused clock from auto-advancing while HTTP IO is pending.
        let hold_clock = tokio::spawn(async {
            let watchdog = std::time::Instant::now() + Duration::from_secs(2);
            while std::time::Instant::now() < watchdog {
                tokio::task::yield_now().await;
            }
        });
        let answer = |index: usize| json!({"gameId": game_id, "data": {"answerKey": 0, "playerToken": tokens[index]}});
        let first = async {
            clients[0]
                .emit(constants::player::SELECTED_ANSWER, answer(0))
                .await;
            clients[0].poll_events().await
        };
        let second = async {
            clients[1]
                .emit(constants::player::SELECTED_ANSWER, answer(1))
                .await;
            clients[1].poll_events().await
        };
        let wait = |events: Vec<(String, serde_json::Value)>| {
            assert_eq!(events.len(), 1, "{events:?}");
            assert_eq!(events[0].0, constants::game::STATUS);
            assert_eq!(events[0].1["name"], "WAIT");
        };
        let (first, second) = tokio::join!(first, second);
        wait(first);
        wait(second);
        assert_eq!(game_ref.lock().unwrap().completed_player_count(), 2);
        tokio::time::advance(Duration::from_millis(SCOREBOARD_THROTTLE_MS / 2)).await;
        {
            let mut game = game_ref.lock().unwrap();
            game.engine.phase = GamePhase::ShowLeaderboard;
            game.engine.show_question(1).unwrap();
            game.engine.open_answers().unwrap();
        }
        clients[0]
            .emit(constants::player::SELECTED_ANSWER, answer(0))
            .await;
        wait(clients[0].poll_events().await);

        // A window may straddle a round boundary, but its count comes from the open round.
        tokio::time::advance(Duration::from_millis(SCOREBOARD_THROTTLE_MS)).await;
        for (index, client) in clients.iter().enumerate() {
            let mut events = client.poll_events().await;
            assert_eq!(
                events.remove(0),
                (constants::game::PLAYER_ANSWER.to_owned(), json!(1))
            );
            if mode == ExperienceMode::PyramidClimb {
                let (name, status) = events.remove(0);
                assert_eq!(name, constants::player::PYRAMID_STATUS);
                assert_eq!(status["memberCount"], 1);
                assert_eq!(status["answeredCount"], if index == 0 { 1 } else { 0 });
            }
            assert!(events.is_empty());
        }

        clients[1]
            .emit(constants::player::SELECTED_ANSWER, answer(1))
            .await;
        wait(clients[1].poll_events().await);
        crate::socket::manager::games_list::remove_game_and_reset(&registry, &io, &game_id).await;
        assert_eq!(
            game_ref.lock().unwrap().engine.phase,
            GamePhase::SelectAnswer
        );
        tokio::time::advance(Duration::from_millis(SCOREBOARD_THROTTLE_MS + 1)).await;
        tokio::task::yield_now().await;
        sockets[0].emit("test:done", &true).unwrap();
        assert_eq!(
            clients[0].poll_events().await,
            [
                (
                    constants::game::RESET.to_owned(),
                    json!("errors:game.managerDisconnected")
                ),
                ("test:done".to_owned(), json!(true)),
            ]
        );
        hold_clock.abort();
        server.abort();
    }

    #[tokio::test]
    async fn answer_wait_cannot_overwrite_the_result_or_next_question() {
        let (client, _, socket, server) = PollingSocketClient::connect().await;
        let quiz = QuizFixture::load().unwrap();
        let mut game = crate::state::Game::new(
            "game".into(),
            "1234".into(),
            "manager".into(),
            "quiz".into(),
            quiz,
        );
        for (phase, index, status) in [
            (GamePhase::ShowResult, 0, "SHOW_RESULT"),
            (GamePhase::SelectAnswer, 1, "SELECT_ANSWER"),
        ] {
            game.engine.phase = phase;
            game.engine.current_question_index = index;
            let payload = json!({"name": status});
            socket.emit(constants::game::STATUS, &payload).unwrap();
            send_answer_wait(&socket, &game, 0);
            assert_eq!(
                client.poll_events().await,
                [(constants::game::STATUS.to_owned(), payload)]
            );
        }
        server.abort();
    }

    #[tokio::test]
    async fn live_answers_use_the_question_specific_text_limit() {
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
                json!({"enabled": false}),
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
            game.engine.show_question(0).unwrap();
            game.engine.open_answers().unwrap();
            game.deadline_instant = Some(tokio::time::Instant::now() + Duration::from_secs(60));
            player.player_token.unwrap()
        };
        register_selected_answer(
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

        let ids: Vec<_> = (1..=16)
            .map(|i| uuid::Uuid::from_u128(i).to_string())
            .collect();
        let items: Vec<_> = ids
            .iter()
            .map(|id| json!({"id": id, "label": id}))
            .collect();
        let chunks = vec!["🎄".repeat(40); 16];
        let pos = "Nomen \"Substantiv\" \\ 词";
        let mut tags = vec![pos; 100];
        tags[0] = "";
        let options: Vec<_> = (0..12).map(|i| i.to_string()).collect();
        let slot = json!({"options": options, "correctIndex": 11, "label": "Pair"});
        let cases = [
            (
                json!({"type":"sequencing", "items":items, "correctOrder":ids}),
                json!(ids).to_string(),
            ),
            (
                json!({"type":"sentence-builder", "chunks":chunks}),
                chunks.join(" "),
            ),
            (
                json!({"type":"wortarten", "sentence":"a ".repeat(100), "tokens":vec!["a"; 100],
                "solutions":vec![0; 100], "posSet":[pos], "disabledTokens":[0]}),
                json!(tags).to_string(),
            ),
            (
                json!({"type":"fill-blank", "slots":vec![slot.clone(); 134]}),
                json!(vec![11; 134]).to_string(),
            ),
            (
                json!({"type":"matching", "leftItems":vec![slot; 134]}),
                json!(vec![11; 134]).to_string(),
            ),
            (
                json!({"type":"drop-pin", "media":{"url":"/media/test.png", "type":"image"},
                "hotspots":[{"x":0, "y":0, "w":1, "h":1}]}),
                r#"{"x":0.0000010000000000000002,"y":0.0000010000000000000002}"#.into(),
            ),
            (
                json!({"type":"type-answer", "acceptedAnswers":["yes"]}),
                "字".repeat(200),
            ),
            (
                json!({"type":"type-answer", "acceptedAnswers":["yes"]}),
                "a".repeat(200),
            ),
            (
                json!({"type":"type-answer", "acceptedAnswers":["yes"]}),
                "🎄".repeat(200),
            ),
        ];

        for (mut question, answer) in cases {
            question["question"] = json!("Question?");
            question["time"] = json!(60);
            question["cooldown"] = json!(3);
            crate::socket::validation::validate_and_normalize_question(&mut question).unwrap();
            {
                let mut game = game_ref.lock().unwrap();
                game.engine.quiz.questions[0] = serde_json::from_value(question.clone()).unwrap();
                game.engine.current_answers.clear();
            }

            let oversized = if question["type"] == "drop-pin" {
                "x".repeat(65)
            } else {
                format!("{answer} ")
            };
            for (text, expected_event) in [
                (oversized, constants::game::ERROR_MESSAGE),
                (answer.clone(), constants::game::STATUS),
            ] {
                client
                    .emit(
                        constants::player::SELECTED_ANSWER,
                        json!({"gameId": game_id,
                    "data": {"answerKey": -1, "answerText": text, "playerToken": token}}),
                    )
                    .await;
                let events = client.poll_events().await;
                assert!(
                    events.iter().any(|(event, _)| event == expected_event),
                    "{}: {events:?}",
                    question["type"]
                );
            }
            assert_eq!(
                game_ref.lock().unwrap().engine.current_answers["client-a"]
                    .answer_input
                    .answer_text
                    .as_deref(),
                Some(answer.as_str()),
            );
        }
        server.abort();
    }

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
            .emit_with_ack(
                constants::player::SELECT_CONFIDENCE,
                Some(serde_json::json!({"gameId": game_id, "confidence": "high", "playerToken": token})),
            )
            .await;
        let mut packets = client.poll_packets().await;
        if !packets.contains("431[") {
            packets.push('\u{1e}');
            packets.push_str(&client.poll_packets().await);
        }
        assert!(packets.split('\u{1e}').any(|packet| packet == "431[true]"));
        tokio::time::timeout(Duration::from_secs(2), abort.notified())
            .await
            .expect("the last wager should reveal without waiting for a disconnected player");
        server.abort();
    }

    /// An answer given to the previous question arrives after a network gap. It
    /// must not count for the open one, nor block the player's real answer. The
    /// player learns that this very answer was too late.
    #[tokio::test]
    async fn answer_to_a_closed_question_is_rejected_by_its_own_id() {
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
                "clientMessageId": format!("tap-{question_index}"),
                "playerToken": token,
                "questionIndex": question_index,
            } })
        };
        client
            .emit(constants::player::SELECTED_ANSWER, answer(0, 0))
            .await;
        let late = tokio::time::timeout(Duration::from_secs(5), async {
            loop {
                let events = client.poll_events().await;
                if !events.is_empty() {
                    break events;
                }
            }
        })
        .await
        .expect("the late answer gets a verdict");
        assert_eq!(late.len(), 1, "{late:?}");
        assert_eq!(late[0].0, constants::player::ANSWER_ACK);
        assert_eq!(late[0].1["accepted"], false);
        assert_eq!(late[0].1["reason"], "too_late");
        assert_eq!(late[0].1["clientMessageId"], "tap-0");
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

    /// A browser repeats an interrupted POST, and the client sends an answer again
    /// after a reconnect. The copy gets the confirmation of the original, even
    /// when the question has closed in between.
    #[tokio::test]
    async fn repeated_answer_gets_the_same_confirmation() {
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
                json!({"enabled": false}),
                None,
            )
            .unwrap();
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        let token = {
            let mut game = game_ref.lock().unwrap();
            let player = game
                .add_player(socket.id.to_string(), "client-a".into(), "Ada".into(), None)
                .unwrap();
            game.add_player("socket-b".into(), "client-b".into(), "Ben".into(), None)
                .unwrap();
            game.engine.start().unwrap();
            game.engine.show_question(0).unwrap();
            game.engine.open_answers().unwrap();
            game.deadline_instant = Some(tokio::time::Instant::now() + Duration::from_secs(60));
            player.player_token.unwrap()
        };
        register_selected_answer(
            &socket,
            HandlerCtx {
                registry: Arc::new(RwLock::new(registry)),
                io: io.clone(),
                client_id: "client-a".into(),
                db_pool: None,
                session_token: None,
                satellite_token: None,
                user_cache: Arc::new(RwLock::new(None)),
            },
        );
        let send = |answer_key: i32| {
            let answer = json!({"gameId": game_id, "data": {
                "answerKey": answer_key,
                "clientMessageId": "tap-1",
                "playerToken": token,
                "questionIndex": 0,
            }});
            let client = &client;
            async move {
                client
                    .emit(constants::player::SELECTED_ANSWER, answer)
                    .await;
                let mut events = Vec::new();
                while !events.iter().any(|(event, _): &(String, _)| {
                    event == constants::player::ANSWER_ACK
                        || event == constants::game::ERROR_MESSAGE
                }) {
                    events.extend(client.poll_events().await);
                }
                events
            }
        };
        let is_confirmed = |events: &[(String, serde_json::Value)]| {
            events.iter().any(|(event, ack)| {
                event == constants::player::ANSWER_ACK
                    && ack["accepted"] == true
                    && ack["clientMessageId"] == "tap-1"
            }) && !events
                .iter()
                .any(|(event, _)| event == constants::game::ERROR_MESSAGE)
        };
        let is_waiting = |events: &[(String, serde_json::Value)]| {
            events
                .iter()
                .any(|(event, status)| event == constants::game::STATUS && status["name"] == "WAIT")
        };
        let has_error = |events: &[(String, serde_json::Value)], message: &str| {
            events
                .iter()
                .any(|(event, text)| event == constants::game::ERROR_MESSAGE && text == message)
        };

        for delivery in 0..2 {
            let events = send(1).await;
            assert!(is_confirmed(&events), "delivery {delivery}: {events:?}");
            assert!(is_waiting(&events), "delivery {delivery}: {events:?}");
        }
        let events = send(2).await;
        assert!(
            has_error(&events, "errors:game.invalidAnswer"),
            "{events:?}"
        );

        game_ref.lock().unwrap().deadline_instant = None;
        let events = send(1).await;
        assert!(is_confirmed(&events), "closed question: {events:?}");

        crate::socket::reveal_helpers::perform_reveal_and_broadcast(
            game_ref.clone(),
            game_id.clone(),
            io.clone(),
            true,
        )
        .await;
        assert_eq!(game_ref.lock().unwrap().engine.phase, GamePhase::ShowResult);
        let events = send(1).await;
        assert!(is_confirmed(&events), "revealed question: {events:?}");

        {
            let mut game = game_ref.lock().unwrap();
            assert_eq!(game.completed_player_count(), 1);
            assert_eq!(game.engine.answer_order, ["client-a"]);
            let recorded = &game.engine.current_answers["client-a"].answer_input;
            assert_eq!(recorded.answer_key, Some(1.0));
            game.engine.current_answers.clear();
        }

        // Never counted before the question closed: the player learns why.
        let events = send(1).await;
        assert!(
            events.iter().any(|(event, ack)| {
                event == constants::player::ANSWER_ACK
                    && ack["accepted"] == false
                    && ack["reason"] == "too_late"
                    && ack["clientMessageId"] == "tap-1"
            }),
            "{events:?}"
        );
        assert!(game_ref.lock().unwrap().engine.current_answers.is_empty());

        // The receipt was lost and the next question is already open.
        {
            let mut game = game_ref.lock().unwrap();
            game.engine.leaderboard_view().unwrap();
            game.engine.next_or_finish().unwrap();
            game.engine.open_answers().unwrap();
            game.deadline_instant = Some(tokio::time::Instant::now() + Duration::from_secs(60));
        }
        let events = send(1).await;
        assert!(is_confirmed(&events), "next question: {events:?}");
        assert!(!is_waiting(&events));
        let events = send(2).await;
        assert!(!is_confirmed(&events), "different answer: {events:?}");
        assert!(game_ref.lock().unwrap().engine.current_answers.is_empty());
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
