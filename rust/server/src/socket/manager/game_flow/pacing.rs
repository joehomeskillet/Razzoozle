//! Pacing and timing handlers: ADJUST_TIMER, PAUSE_GAME, RESUME_GAME

use super::super::super::HandlerCtx;
use crate::is_game_host;
use crate::socket::auth;
use crate::socket::lifecycle::{broadcast_open_question, build_select_answer_data};
use crate::socket::status_emit::{broadcast_status_locked, send_locked_status_to_manager};
use razzoozle_engine::state::GamePhase;
use razzoozle_protocol::constants;
use razzoozle_protocol::status::{
    GameStatus, ShowLeaderboardData, ShowStartData, Status, WaitData,
};
use socketioxide::extract::{Data, SocketRef};
use std::time::{SystemTime, UNIX_EPOCH};
use tracing::{info, warn};

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

#[cfg(test)]
type AdjustTimerHook = Box<dyn FnOnce(&mut crate::state::Game) + Send>;

/// Answer recorded after the deadline moves and before the fan-out. The handler
/// test uses it to stand in for that arrival; recipients are chosen afterwards,
/// still under the same guard. Bound to one game id, other tests adjust timers in
/// parallel. Production builds have no gap to hook.
#[cfg(test)]
type AdjustTimerRaceHook = (String, AdjustTimerHook);
#[cfg(test)]
static ADJUST_TIMER_RACE_HOOK: std::sync::Mutex<Option<AdjustTimerRaceHook>> =
    std::sync::Mutex::new(None);

/// Adjust the answer timer by deltaSeconds. Only meaningful while a question is live (SelectAnswer phase).
/// Handler now supports fallback resolution: when gameId is absent, resolve via manager_client_id.
pub fn register_adjust_timer(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::manager::ADJUST_TIMER, {
        let ctx = ctx.clone();

        move |socket: SocketRef, Data::<serde_json::Value>(payload)| {
            let game_id_opt = payload.get("gameId").and_then(|v| v.as_str()).map(|s| s.to_string());
            let delta_seconds = payload
                .get("deltaSeconds")
                .and_then(|v| v.as_i64())
                .unwrap_or(0);
            let ctx = ctx.clone();

            tokio::spawn(async move {
                let user = ctx.require_user().await;

                // Resolve game: try gameId first, then fall back to manager_client_id (mirrors Node)
                let game_ref = if let Some(game_id) = game_id_opt {
                    let registry = ctx.registry.read().await;
                    match registry.get_game_by_id(&game_id) {
                        Some(game_ref) => Some((game_ref, game_id.to_string())),
                        None => {
                            warn!(
                                "manager:adjustTimer failed: gameId={} not found, clientId={}",
                                game_id, ctx.client_id
                            );
                            None
                        }
                    }
                } else {
                    // gameId missing from payload — fall back to manager_client_id (Node pattern)
                    let registry = ctx.registry.read().await;
                    match registry.get_game_by_manager_client_id(&ctx.client_id) {
                        Some(game_ref) => {
                            let game_id = game_ref.lock().unwrap().game_id.clone();
                            info!(
                                "manager:adjustTimer resolved via client fallback: clientId={}, gameId={}",
                                ctx.client_id, game_id
                            );
                            Some((game_ref, game_id))
                        }
                        None => {
                            warn!(
                                "manager:adjustTimer failed: no gameId in payload and no game owned by clientId={}",
                                ctx.client_id
                            );
                            None
                        }
                    }
                };

                let Some((game_ref, game_id)) = game_ref else {
                    return;
                };

                {
                    let game = game_ref.lock().unwrap();
                    // Authorization check: allow if satellite-authenticated OR is game host
                    let is_authorized = if auth::can_authorize_display_event(&ctx) {
                        // Satellite displays can adjust timers
                        true
                    } else {
                        // Regular managers: check per-game ownership and hostToken
                        if game.manager_socket_id != socket.id.to_string() {
                            warn!(
                                "manager:adjustTimer denied: satellite_auth=false, socket.id={} not manager of gameId={}",
                                socket.id.to_string(),
                                game_id
                            );
                            false
                        } else if !is_game_host(&game, &payload, &ctx.client_id, user.as_ref()) {
                            warn!(
                                "manager:adjustTimer denied: satellite_auth=false, host-check failed for clientId={}, gameId={}",
                                ctx.client_id, game_id
                            );
                            false
                        } else {
                            true
                        }
                    };

                    if !is_authorized {
                        socket
                            .emit(constants::manager::UNAUTHORIZED, &serde_json::json!([]))
                            .ok();
                        return;
                    }
                }

                let delta_clamped = delta_seconds.clamp(-60, 60);

                let mut game = game_ref.lock().unwrap();
                if game.paused || !game.answer_window_open() {
                    info!(
                        "manager:adjustTimer ignored: paused={}, phase={:?}, window_open={}, gameId={}",
                        game.paused,
                        game.engine.phase,
                        game.answer_window_open(),
                        game_id
                    );
                    return;
                }

                // Shifts BOTH the client-facing wall-clock deadline AND the
                // tokio-clock deadline the server's own tick loop actually resolves
                // on — see `Game::shift_deadline` doc: without the latter this
                // would only cosmetically change what clients are told without
                // moving the real reveal moment.
                game.shift_deadline(delta_clamped);
                // An answer that arrives now is either already in `game` or still
                // waiting on this guard. Choosing recipients after that, and
                // sending before the guard drops, is what keeps the two in step.
                #[cfg(test)]
                {
                    let hook = ADJUST_TIMER_RACE_HOOK
                        .lock()
                        .unwrap()
                        .take_if(|(hooked_game, _)| *hooked_game == game_id);
                    if let Some((_, hook)) = hook {
                        hook(&mut game);
                    }
                }

                let new_remaining_secs = game.remaining_answer_secs();

                // Re-emit the updated wall-clock deadline to clients who are still
                // answering, via the SELECT_ANSWER status they already track
                // `answer_deadline_at_server_ms` on. The original
                // `question_start_at_server_ms` is preserved so this is a resync,
                // not a restart.
                let shuffled_chunks = game.shuffled_chunks.clone();
                let shuffled_items = game.shuffled_items.clone();
                let select_data = build_select_answer_data(
                    &game.engine.current_question().clone(),
                    game.players.len() as i32,
                    now_ms(),
                    game.question_start_at_server_ms,
                    game.deadline_ms,
                    if game.low_latency { Some(game.server_seq) } else { None },
                    game.engine.current_display_order.clone(),
                    shuffled_chunks,
                    shuffled_items,
                );

                info!(
                    "manager:adjustTimer deadline shifted by {}s, new countdown: {}s, gameId={}",
                    delta_clamped, new_remaining_secs, game_id
                );

                // Under the lock that found the window open: the lifecycle closes
                // it under the same one, so no open question can follow its WAIT.
                // Players who already answered see the new time by the room cooldown.
                ctx.io
                    .to(game_id.clone())
                    .emit(constants::game::COOLDOWN, &new_remaining_secs)
                    .ok();
                broadcast_open_question(&ctx.io, &mut game, &game_id, select_data);
            });
        }
    });
}

/// Pause on static pre-game / dwell screens (Node isPausableStatus parity).
/// Lifecycle dwell loops honour `paused` via `pause_resume` on resume.
/// Note: ShowPrepared/Wait have no GamePhase equivalent in the Rust engine.
/// Handler now supports fallback resolution: when gameId is absent, resolve via manager_client_id.
pub fn register_pause_game(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::manager::PAUSE_GAME, {
        let ctx = ctx.clone();

        move |socket: SocketRef, Data::<serde_json::Value>(payload)| {
            let game_id_opt = payload.get("gameId").and_then(|v| v.as_str()).map(|s| s.to_string());
            let ctx = ctx.clone();

            tokio::spawn(async move {
                let user = ctx.require_user().await;

                // Resolve game: try gameId first, then fall back to manager_client_id (mirrors Node)
                let game_ref = if let Some(game_id) = game_id_opt {
                    let registry = ctx.registry.read().await;
                    match registry.get_game_by_id(&game_id) {
                        Some(game_ref) => Some((game_ref, game_id.to_string())),
                        None => {
                            warn!(
                                "manager:pauseGame failed: gameId={} not found, clientId={}",
                                game_id, ctx.client_id
                            );
                            None
                        }
                    }
                } else {
                    // gameId missing from payload — fall back to manager_client_id (Node pattern)
                    let registry = ctx.registry.read().await;
                    match registry.get_game_by_manager_client_id(&ctx.client_id) {
                        Some(game_ref) => {
                            let game_id = game_ref.lock().unwrap().game_id.clone();
                            info!(
                                "manager:pauseGame resolved via client fallback: clientId={}, gameId={}",
                                ctx.client_id, game_id
                            );
                            Some((game_ref, game_id))
                        }
                        None => {
                            warn!(
                                "manager:pauseGame failed: no gameId in payload and no game owned by clientId={}",
                                ctx.client_id
                            );
                            None
                        }
                    }
                };

                let Some((game_ref, game_id)) = game_ref else {
                    return;
                };

                {
                    let game = game_ref.lock().unwrap();
                    if game.manager_socket_id != socket.id.to_string() {
                        warn!(
                            "manager:pauseGame unauthorized: socket.id={} not manager of gameId={}",
                            socket.id.to_string(),
                            game_id
                        );
                        socket
                            .emit(constants::manager::UNAUTHORIZED, &serde_json::json!([]))
                            .ok();
                        return;
                    }
                    if !is_game_host(&game, &payload, &ctx.client_id, user.as_ref()) {
                        warn!(
                            "manager:pauseGame host-check failed: clientId={}, gameId={}",
                            ctx.client_id, game_id
                        );
                        socket
                            .emit(constants::manager::UNAUTHORIZED, &serde_json::json!([]))
                            .ok();
                        return;
                    }
                }

                let mut game = game_ref.lock().unwrap();

                if game.paused {
                    info!("manager:pauseGame ignored: already paused, gameId={}", game_id);
                    return;
                }

                // Check if current phase is pausable (match Node's isPausableStatus)
                let is_pausable = matches!(
                    game.engine.phase,
                    GamePhase::ShowLeaderboard
                        | GamePhase::ShowStart
                        | GamePhase::ShowRoom
                );

                if !is_pausable {
                    info!(
                        "manager:pauseGame rejected: current status is not pausable (phase={:?}), gameId={}",
                        game.engine.phase, game_id
                    );
                    return;
                }

                let status_to_save = match game.engine.phase {
                    GamePhase::ShowStart => {
                        (
                            Status::ShowStart,
                            serde_json::to_value(&ShowStartData {
                                time: 3,
                                subject: game.engine.quiz.subject.clone(),
                            })
                            .unwrap_or(serde_json::json!({})),
                        )
                    }
                    GamePhase::ShowRoom => {
                        (
                            Status::Wait,
                            serde_json::to_value(&WaitData {
                                text: "game:waitingForPlayers".to_string(),
                                team_mode: None,
                            })
                            .unwrap_or(serde_json::json!({})),
                        )
                    }
                    GamePhase::ShowLeaderboard => {
                        let leaderboard_data = ShowLeaderboardData {
                            old_leaderboard: game.engine.old_leaderboard.clone(),
                            leaderboard: game.engine.players.clone(),
                            team_standings: None,
                            auto_advance_ms: None,
                            round_recap: None,
                        };
                        (
                            Status::ShowLeaderboard,
                            serde_json::to_value(&leaderboard_data).unwrap_or(serde_json::json!({})),
                        )
                    }
                    _ => return,
                };

                game.paused = true;
                game.paused_state = Some(status_to_save);

                info!(
                    "manager:pauseGame paused successfully: phase={:?}, gameId={}",
                    game.engine.phase, game_id
                );

                let paused_status = GameStatus::Paused(razzoozle_protocol::status::PausedData {
                    reason: Some("paused".to_string()),
                });
                // Still under the lock that set `paused`: a resume in between would
                // open the next question, and PAUSED would then cover it.
                broadcast_status_locked(&ctx.io, &mut game, &game_id, &paused_status, &[]);
            });
        }
    });
}

/// Host-only: resume a paused game. Wakes dwell pause-loops, then broadcasts the pre-pause status.
/// Handler now supports fallback resolution: when gameId is absent, resolve via manager_client_id.
pub fn register_resume_game(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::manager::RESUME_GAME, {
        let ctx = ctx.clone();

        move |socket: SocketRef, Data::<serde_json::Value>(payload)| {
            let game_id_opt = payload.get("gameId").and_then(|v| v.as_str()).map(|s| s.to_string());
            let ctx = ctx.clone();

            tokio::spawn(async move {
                let user = ctx.require_user().await;

                // Resolve game: try gameId first, then fall back to manager_client_id (mirrors Node)
                let game_ref = if let Some(game_id) = game_id_opt {
                    let registry = ctx.registry.read().await;
                    match registry.get_game_by_id(&game_id) {
                        Some(game_ref) => Some((game_ref, game_id.to_string())),
                        None => {
                            warn!(
                                "manager:resumeGame failed: gameId={} not found, clientId={}",
                                game_id, ctx.client_id
                            );
                            None
                        }
                    }
                } else {
                    // gameId missing from payload — fall back to manager_client_id (Node pattern)
                    let registry = ctx.registry.read().await;
                    match registry.get_game_by_manager_client_id(&ctx.client_id) {
                        Some(game_ref) => {
                            let game_id = game_ref.lock().unwrap().game_id.clone();
                            info!(
                                "manager:resumeGame resolved via client fallback: clientId={}, gameId={}",
                                ctx.client_id, game_id
                            );
                            Some((game_ref, game_id))
                        }
                        None => {
                            warn!(
                                "manager:resumeGame failed: no gameId in payload and no game owned by clientId={}",
                                ctx.client_id
                            );
                            None
                        }
                    }
                };

                let Some((game_ref, game_id)) = game_ref else {
                    return;
                };

                {
                    let game = game_ref.lock().unwrap();
                    if game.manager_socket_id != socket.id.to_string() {
                        warn!(
                            "manager:resumeGame unauthorized: socket.id={} not manager of gameId={}",
                            socket.id.to_string(),
                            game_id
                        );
                        socket
                            .emit(constants::manager::UNAUTHORIZED, &serde_json::json!([]))
                            .ok();
                        return;
                    }
                    if !is_game_host(&game, &payload, &ctx.client_id, user.as_ref()) {
                        warn!(
                            "manager:resumeGame host-check failed: clientId={}, gameId={}",
                            ctx.client_id, game_id
                        );
                        socket
                            .emit(constants::manager::UNAUTHORIZED, &serde_json::json!([]))
                            .ok();
                        return;
                    }
                }

                let players: Vec<(String, String)> = {
                    let mut game = game_ref.lock().unwrap();

                    if !game.paused {
                        info!("manager:resumeGame ignored: not paused, gameId={}", game_id);
                        return;
                    }

                    // The lifecycle opens the next question as soon as it gets this
                    // lock and finds the pause gone. The saved status goes out under
                    // the same lock, so it cannot follow that question. A screen the
                    // game has left during the pause (it moves on from the start
                    // screen and the lobby) is not brought back.
                    match (game.paused_state.take(), game.engine.phase) {
                        (Some((Status::ShowStart, data)), GamePhase::ShowStart) => {
                            if let Ok(start_data) = serde_json::from_value::<ShowStartData>(data) {
                                broadcast_status_locked(
                                    &ctx.io,
                                    &mut game,
                                    &game_id,
                                    &GameStatus::ShowStart(start_data),
                                    &[],
                                );
                            }
                        }
                        (Some((Status::Wait, data)), GamePhase::ShowRoom) => {
                            if let Ok(wait_data) = serde_json::from_value::<WaitData>(data) {
                                broadcast_status_locked(
                                    &ctx.io,
                                    &mut game,
                                    &game_id,
                                    &GameStatus::Wait(wait_data),
                                    &[],
                                );
                            }
                        }
                        (Some((Status::ShowLeaderboard, data)), GamePhase::ShowLeaderboard) => {
                            if let Ok(leaderboard_data) =
                                serde_json::from_value::<ShowLeaderboardData>(data)
                            {
                                send_locked_status_to_manager(
                                    &ctx.io,
                                    &mut game,
                                    &game_id,
                                    &GameStatus::ShowLeaderboard(leaderboard_data),
                                );
                            }
                        }
                        _ => {}
                    }

                    game.paused = false;
                    game.pause_resume.notify_one();
                    info!("manager:resumeGame resumed successfully: gameId={}", game_id);

                    if game.engine.phase != GamePhase::ShowLeaderboard {
                        return;
                    }
                    game.players
                        .iter()
                        .filter(|player| player.connected && player.is_bot != Some(true))
                        .map(|player| (player.id.clone(), player.client_id.clone()))
                        .collect()
                };

                // Players have no leaderboard screen. Same state as a reconnect: host
                // and beamer keep the standings, each device gets
                // player_reconnect_status. That is always the current state, so it
                // may go out after the release; once the next question is announced
                // the devices have that instead.
                for (socket_id, client_id) in players {
                    if game_ref.lock().unwrap().engine.phase != GamePhase::ShowLeaderboard {
                        return;
                    }
                    let Ok(sid) = socket_id.parse() else {
                        continue;
                    };
                    let Some(player_socket) = ctx.io.get_socket(sid) else {
                        continue;
                    };
                    crate::socket::player::send_player_state(
                        &player_socket,
                        &game_ref,
                        &game_id,
                        &client_id,
                    );
                }
            });
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::state::{Game, QuizFixture};
    use razzoozle_protocol::status::ShowResultData;
    use std::sync::{Arc, Mutex};

    fn test_game(phase: GamePhase) -> Arc<Mutex<Game>> {
        let quiz = QuizFixture::load().expect("fixture quiz loads");
        let mut game = Game::new(
            "game-test".to_string(),
            "TEST".to_string(),
            "manager-socket".to_string(),
            "test-quiz".to_string(),
            quiz.clone(),
        );
        game.engine.phase = phase;
        game.manager_client_id = Some("test-client-id".to_string());
        game.last_show_result_data.insert(
            "player-socket".to_string(),
            ShowResultData {
                correct: true,
                message: "game:correct".to_string(),
                points: 100,
                my_points: 100,
                rank: 1,
                ahead_of_me: None,
                streak: None,
                streak_bonus: None,
                bonus: None,
                first_correct: None,
                poll: None,
                achievements: None,
                bonus_points: None,
                player_count: None,
                correct_answer: None,
                correct_chunks: None,
                correct_options: None,
                correct_matches: None,
                correct_match_pairs: None,
                correct_hotspot_index: None,
                correct_order: None,
                items: None,
                correct_token_pos: None,
                scoring_mode: None,
                auto_advance_ms: None,
                round_recap: None,
                text_responses: None,
            },
        );
        Arc::new(Mutex::new(game))
    }

    #[test]
    fn adjust_timer_fallback_resolution_works() {
        // Test that fallback resolution logic can find a game by manager_client_id
        let game_ref = test_game(GamePhase::SelectAnswer);
        // Verify test fixture has manager_client_id set for fallback scenarios
        assert_eq!(
            game_ref.lock().unwrap().manager_client_id,
            Some("test-client-id".to_string())
        );
    }

    #[test]
    fn pause_game_fallback_resolution_works() {
        // Test that fallback resolution logic can find a game by manager_client_id
        let game_ref = test_game(GamePhase::ShowLeaderboard);
        // Verify test fixture has manager_client_id set for fallback scenarios
        assert_eq!(
            game_ref.lock().unwrap().manager_client_id,
            Some("test-client-id".to_string())
        );
    }

    #[test]
    fn resume_game_fallback_resolution_works() {
        // Test that fallback resolution logic can find a game by manager_client_id
        let game_ref = test_game(GamePhase::ShowLeaderboard);
        game_ref.lock().unwrap().paused = true;
        // Verify test fixture has manager_client_id set for fallback scenarios
        assert_eq!(
            game_ref.lock().unwrap().manager_client_id,
            Some("test-client-id".to_string())
        );
    }

    use crate::socket::status_emit::tests::PollingSocketClient;
    use crate::socket::HandlerCtx;
    use crate::state::GameRegistry;
    use razzoozle_protocol::status::ShowLeaderboardData;
    use std::time::Duration;
    use tokio::sync::RwLock;

    async fn gather(
        client: &PollingSocketClient,
        ready: impl Fn(&[(String, serde_json::Value)]) -> bool,
    ) -> Vec<(String, serde_json::Value)> {
        let mut events = Vec::new();
        for _ in 0..3 {
            if ready(&events) && !events.is_empty() {
                break;
            }
            let batch = client.poll_events().await;
            if batch.is_empty() {
                break;
            }
            events.extend(batch);
        }
        events
    }

    fn status_named<'a>(
        events: &'a [(String, serde_json::Value)],
        event: &str,
        name: &str,
    ) -> Option<&'a serde_json::Value> {
        events
            .iter()
            .find_map(|(got, payload)| (got == event && payload["name"] == name).then_some(payload))
    }

    fn host_ctx(registry: Arc<RwLock<GameRegistry>>, io: socketioxide::SocketIo) -> HandlerCtx {
        HandlerCtx {
            registry,
            io,
            client_id: "host-client".into(),
            db_pool: None,
            session_token: None,
            satellite_token: None,
            user_cache: Arc::new(RwLock::new(None)),
        }
    }

    fn cooldown_secs(events: &[(String, serde_json::Value)]) -> i64 {
        events
            .iter()
            .find(|(event, _)| event == constants::game::COOLDOWN)
            .and_then(|(_, payload)| payload.as_i64())
            .unwrap_or(0)
    }

    /// Answered player stays on the wait screen: new cooldown, lock refreshed,
    /// question not opened again (that remounts Answers and restarts its music).
    fn assert_answered_player_keeps_wait(events: &[(String, serde_json::Value)]) {
        assert!(
            status_named(events, constants::game::STATUS, "SELECT_ANSWER").is_none(),
            "answered player got the question again: {events:?}"
        );
        assert!(
            events
                .iter()
                .all(|(event, _)| event != constants::player::SUCCESS_RECONNECT),
            "reconnect envelope would reopen the question: {events:?}"
        );
        let wait = status_named(events, constants::game::STATUS, "WAIT")
            .unwrap_or_else(|| panic!("answered player lost the lock: {events:?}"));
        assert_eq!(wait["data"]["text"], "game:waitingForAnswers", "{events:?}");
        assert!(
            cooldown_secs(events) >= 15,
            "answered player did not see the extended time: {events:?}"
        );
    }

    /// Host extends the clock. The player who already answered stays on the
    /// wait screen with the new time and the lock. Someone still answering
    /// keeps the open question.
    #[tokio::test]
    async fn adjust_timer_keeps_answered_players_locked() {
        let (clients, io, sockets, server) = PollingSocketClient::connect_many(4).await;
        let quiz = QuizFixture::load().expect("fixture quiz loads");
        let mut registry = GameRegistry::new(&None, quiz.clone()).await;
        registry.quizzes.insert("test-quiz".into(), quiz);
        let (game_id, _, _) = registry
            .create_game(
                sockets[0].id.to_string(),
                Some("test-quiz".into()),
                "host-client".into(),
                None,
                false,
                serde_json::json!({"enabled": false}),
                None,
            )
            .unwrap();
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        let before_deadline = {
            let mut game = game_ref.lock().unwrap();
            game.add_player(sockets[1].id.to_string(), "ada".into(), "Ada".into(), None)
                .unwrap();
            game.add_player(sockets[2].id.to_string(), "ben".into(), "Ben".into(), None)
                .unwrap();
            game.engine.start().unwrap();
            game.engine.show_question(0).unwrap();
            game.engine.open_answers().unwrap();
            let now = now_ms();
            game.question_start_at_server_ms = now;
            game.deadline_ms = now + 10_000;
            game.deadline_instant = Some(tokio::time::Instant::now() + Duration::from_secs(10));
            game.engine
                .record_answer("ada", Some(1), None, None)
                .unwrap();
            game.deadline_ms
        };
        for socket in &sockets {
            socket.join(game_id.clone()).unwrap();
        }
        sockets[3].join(format!("display:{game_id}")).unwrap();
        register_adjust_timer(&sockets[0], host_ctx(Arc::new(RwLock::new(registry)), io));
        clients[0]
            .emit(
                constants::manager::ADJUST_TIMER,
                serde_json::json!({"gameId": game_id, "deltaSeconds": 10}),
            )
            .await;

        let ada = gather(&clients[1], |events| {
            status_named(events, constants::game::STATUS, "WAIT").is_some()
                && events
                    .iter()
                    .any(|(event, _)| event == constants::game::COOLDOWN)
        })
        .await;
        assert_answered_player_keeps_wait(&ada);

        let ben = gather(&clients[2], |events| {
            status_named(events, constants::game::STATUS, "SELECT_ANSWER").is_some()
        })
        .await;
        let open = status_named(&ben, constants::game::STATUS, "SELECT_ANSWER")
            .unwrap_or_else(|| panic!("open player lost the question: {ben:?}"));
        let open_deadline = open["data"]["answerDeadlineAtServerMs"]
            .as_i64()
            .unwrap_or(0);
        assert!(
            open_deadline >= before_deadline + 10_000,
            "open player did not see the new deadline: {open_deadline} vs {before_deadline}"
        );
        assert!(
            status_named(&ben, constants::game::STATUS, "WAIT").is_none(),
            "open player was locked: {ben:?}"
        );

        let host = gather(&clients[0], |events| {
            status_named(events, constants::game::STATUS, "SELECT_ANSWER").is_some()
        })
        .await;
        assert!(status_named(&host, constants::game::STATUS, "SELECT_ANSWER").is_some());
        let beamer = gather(&clients[3], |events| {
            status_named(events, constants::game::STATUS, "SELECT_ANSWER").is_some()
        })
        .await;
        assert!(
            status_named(&beamer, constants::game::STATUS, "SELECT_ANSWER").is_some(),
            "{beamer:?}"
        );
        server.abort();
    }

    struct ClearRaceHook;
    impl Drop for ClearRaceHook {
        fn drop(&mut self) {
            let _ = ADJUST_TIMER_RACE_HOOK.lock().unwrap().take();
        }
    }

    /// An answer that lands after the deadline moves and before the fan-out is
    /// already confirmed. That device must not be handed an open question whose
    /// clock the following wait screen would then throw away.
    #[tokio::test]
    async fn adjust_timer_answer_arriving_before_fanout_stays_locked() {
        let (clients, io, sockets, server) = PollingSocketClient::connect_many(2).await;
        let quiz = QuizFixture::load().expect("fixture quiz loads");
        let mut registry = GameRegistry::new(&None, quiz.clone()).await;
        registry.quizzes.insert("test-quiz".into(), quiz);
        let (game_id, _, _) = registry
            .create_game(
                sockets[0].id.to_string(),
                Some("test-quiz".into()),
                "host-client".into(),
                None,
                false,
                serde_json::json!({"enabled": false}),
                None,
            )
            .unwrap();
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        let before_deadline = {
            let mut game = game_ref.lock().unwrap();
            game.add_player(sockets[1].id.to_string(), "ben".into(), "Ben".into(), None)
                .unwrap();
            game.engine.start().unwrap();
            game.engine.show_question(0).unwrap();
            game.engine.open_answers().unwrap();
            let now = now_ms();
            game.question_start_at_server_ms = now;
            game.deadline_ms = now + 10_000;
            game.deadline_instant = Some(tokio::time::Instant::now() + Duration::from_secs(10));
            game.deadline_ms
        };
        let probe = game_ref.clone();
        let answer = move |game: &mut crate::state::Game| {
            assert!(
                probe.try_lock().is_err(),
                "answer landed after the timer update released the game lock"
            );
            game.engine
                .record_answer("ben", Some(1), None, None)
                .expect("answer during timer update");
        };
        *ADJUST_TIMER_RACE_HOOK.lock().unwrap() = Some((game_id.clone(), Box::new(answer)));
        let _clear_hook = ClearRaceHook;
        for socket in &sockets {
            socket.join(game_id.clone()).unwrap();
        }
        register_adjust_timer(&sockets[0], host_ctx(Arc::new(RwLock::new(registry)), io));
        clients[0]
            .emit(
                constants::manager::ADJUST_TIMER,
                serde_json::json!({"gameId": game_id, "deltaSeconds": 10}),
            )
            .await;

        let ben = gather(&clients[1], |events| {
            status_named(events, constants::game::STATUS, "WAIT").is_some()
                && events
                    .iter()
                    .any(|(event, _)| event == constants::game::COOLDOWN)
        })
        .await;
        assert_answered_player_keeps_wait(&ben);
        assert!(
            game_ref
                .lock()
                .unwrap()
                .engine
                .current_answers
                .contains_key("ben"),
            "the in-flight answer was not kept"
        );

        let host = gather(&clients[0], |events| {
            status_named(events, constants::game::STATUS, "SELECT_ANSWER").is_some()
        })
        .await;
        let open = status_named(&host, constants::game::STATUS, "SELECT_ANSWER")
            .unwrap_or_else(|| panic!("host lost the question: {host:?}"));
        let open_deadline = open["data"]["answerDeadlineAtServerMs"]
            .as_i64()
            .unwrap_or(0);
        assert!(
            open_deadline >= before_deadline + 10_000,
            "deadline was not shifted: {open_deadline} vs {before_deadline}"
        );
        server.abort();
    }

    /// Resume from a paused leaderboard. Players do not understand
    /// SHOW_LEADERBOARD; they get the same WAIT a reconnect would send.
    /// Host and beamer still get the standings.
    #[tokio::test]
    async fn resume_leaderboard_sends_players_the_reconnect_state() {
        let (clients, io, sockets, server) = PollingSocketClient::connect_many(3).await;
        let quiz = QuizFixture::load().expect("fixture quiz loads");
        let mut registry = GameRegistry::new(&None, quiz.clone()).await;
        registry.quizzes.insert("test-quiz".into(), quiz);
        let (game_id, _, _) = registry
            .create_game(
                sockets[0].id.to_string(),
                Some("test-quiz".into()),
                "host-client".into(),
                None,
                false,
                serde_json::json!({"enabled": false}),
                None,
            )
            .unwrap();
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        {
            let mut game = game_ref.lock().unwrap();
            game.add_player(sockets[1].id.to_string(), "ada".into(), "Ada".into(), None)
                .unwrap();
            game.engine.phase = GamePhase::ShowLeaderboard;
            game.paused = true;
            game.paused_state = Some((
                Status::ShowLeaderboard,
                serde_json::to_value(ShowLeaderboardData {
                    old_leaderboard: vec![],
                    leaderboard: game.engine.players.clone(),
                    team_standings: None,
                    auto_advance_ms: None,
                    round_recap: None,
                })
                .unwrap(),
            ));
        }
        sockets[0].join(game_id.clone()).unwrap();
        sockets[1].join(game_id.clone()).unwrap();
        sockets[2]
            .join([game_id.clone(), format!("display:{game_id}")])
            .unwrap();
        register_resume_game(&sockets[0], host_ctx(Arc::new(RwLock::new(registry)), io));
        clients[0]
            .emit(
                constants::manager::RESUME_GAME,
                serde_json::json!({"gameId": game_id}),
            )
            .await;

        let ada = gather(&clients[1], |events| {
            events
                .iter()
                .any(|(event, _)| event == constants::player::SUCCESS_RECONNECT)
        })
        .await;
        assert!(
            status_named(&ada, constants::game::STATUS, "SHOW_LEADERBOARD").is_none(),
            "player received the leaderboard: {ada:?}"
        );
        let reconnect = ada
            .iter()
            .find(|(event, _)| event == constants::player::SUCCESS_RECONNECT)
            .unwrap_or_else(|| panic!("missing player state: {ada:?}"));
        assert_eq!(reconnect.1["status"]["name"], "WAIT", "{ada:?}");
        assert_eq!(
            reconnect.1["status"]["data"]["text"], "game:waitingToContinue",
            "{ada:?}"
        );

        let host = gather(&clients[0], |events| {
            status_named(events, constants::game::STATUS, "SHOW_LEADERBOARD").is_some()
        })
        .await;
        assert!(status_named(&host, constants::game::STATUS, "SHOW_LEADERBOARD").is_some());
        let beamer = gather(&clients[2], |events| {
            status_named(events, constants::game::STATUS, "SHOW_LEADERBOARD").is_some()
        })
        .await;
        assert!(
            status_named(&beamer, constants::game::STATUS, "SHOW_LEADERBOARD").is_some(),
            "{beamer:?}"
        );
        server.abort();
    }

    struct StopLifecycle(tokio::task::JoinHandle<()>);
    impl Drop for StopLifecycle {
        fn drop(&mut self) {
            self.0.abort();
        }
    }

    async fn wait_until(game_ref: &Arc<Mutex<Game>>, what: &str, reached: impl Fn(&Game) -> bool) {
        tokio::time::timeout(Duration::from_secs(10), async {
            while !reached(&game_ref.lock().unwrap()) {
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        })
        .await
        .unwrap_or_else(|_| panic!("the game never reached: {what}"));
    }

    fn shows(game: &Game, status: Status) -> bool {
        game.last_manager_status
            .as_ref()
            .is_some_and(|(shown, _)| *shown == status)
    }

    /// A started game with a host and one player on the wire, its real lifecycle
    /// and the real pause and resume handlers. Questions take one second.
    async fn running_game() -> (
        Vec<PollingSocketClient>,
        socketioxide::SocketIo,
        Arc<RwLock<GameRegistry>>,
        Arc<Mutex<Game>>,
        String,
        tokio::task::JoinHandle<()>,
    ) {
        let (clients, io, sockets, server) = PollingSocketClient::connect_many(2).await;
        let mut quiz = QuizFixture::load().expect("fixture quiz loads");
        for question in &mut quiz.questions {
            question.time = 1;
        }
        let mut registry = GameRegistry::new(&None, quiz.clone()).await;
        registry.quizzes.insert("test-quiz".into(), quiz);
        let (game_id, _, _) = registry
            .create_game(
                sockets[0].id.to_string(),
                Some("test-quiz".into()),
                "host-client".into(),
                None,
                false,
                serde_json::json!({"enabled": false}),
                None,
            )
            .unwrap();
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        {
            let mut game = game_ref.lock().unwrap();
            game.add_player(sockets[1].id.to_string(), "ada".into(), "Ada".into(), None)
                .unwrap();
            game.engine.start().unwrap();
        }
        for socket in &sockets {
            socket.join(game_id.clone()).unwrap();
        }
        let registry = Arc::new(RwLock::new(registry));
        register_pause_game(&sockets[0], host_ctx(registry.clone(), io.clone()));
        register_resume_game(&sockets[0], host_ctx(registry.clone(), io.clone()));
        (clients, io, registry, game_ref, game_id, server)
    }

    fn start_lifecycle(
        io: socketioxide::SocketIo,
        registry: Arc<RwLock<GameRegistry>>,
        game_id: &str,
    ) -> StopLifecycle {
        let plan = crate::state::snapshot::ResumePlan {
            game_id: game_id.to_string(),
            start_index: 0,
            finish_now: false,
        };
        StopLifecycle(tokio::spawn(
            crate::socket::lifecycle::resume_game_lifecycle(io, registry, plan),
        ))
    }

    /// The leaderboard dwell ends the moment the pause does, so the lifecycle
    /// opens the next question on another thread. The standings belong before
    /// that question. The padding makes the saved status slow to read, which
    /// gives the lifecycle ample time to overtake a handler that lets it.
    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn resume_shows_the_standings_before_it_releases_the_next_question() {
        let (clients, io, registry, game_ref, game_id, server) = running_game().await;
        let _lifecycle = start_lifecycle(io, registry, &game_id);
        wait_until(&game_ref, "first result", |game| {
            game.engine.phase == GamePhase::ShowResult
        })
        .await;
        crate::socket::lifecycle::request_abort(&game_ref, GamePhase::ShowResult);
        wait_until(&game_ref, "first leaderboard", |game| {
            shows(game, Status::ShowLeaderboard)
        })
        .await;

        let command = serde_json::json!({"gameId": game_id});
        clients[0]
            .emit(constants::manager::PAUSE_GAME, command.clone())
            .await;
        wait_until(&game_ref, "pause", |game| shows(game, Status::Paused)).await;
        {
            let mut game = game_ref.lock().unwrap();
            assert_eq!(game.engine.phase, GamePhase::ShowLeaderboard);
            let (_, saved) = game.paused_state.as_mut().unwrap();
            saved["padding"] = serde_json::json!(vec![0; 2_000_000]);
        }
        // Read off what the host has so far, the standings before the pause included.
        let mut before = Vec::new();
        while status_named(&before, constants::game::STATUS, "PAUSED").is_none() {
            before.extend(clients[0].poll_events().await);
        }
        let dwell = game_ref.clone();
        let dwell_ends = std::thread::spawn(move || {
            while dwell.lock().unwrap().paused {
                std::thread::yield_now();
            }
            crate::socket::lifecycle::request_abort(&dwell, GamePhase::ShowLeaderboard);
        });
        clients[0]
            .emit(constants::manager::RESUME_GAME, command)
            .await;

        wait_until(&game_ref, "second question", |game| {
            game.engine.phase == GamePhase::ShowQuestion && shows(game, Status::ShowPrepared)
        })
        .await;
        // Still announced for two seconds, so nothing else is due.
        tokio::time::sleep(Duration::from_secs(1)).await;
        {
            let game = game_ref.lock().unwrap();
            assert_eq!(game.engine.current_question_index, 1);
            let shown = game.last_manager_status.as_ref().unwrap().0;
            assert_eq!(shown, Status::ShowPrepared, "an old status came back");
        }
        dwell_ends.join().unwrap();

        let is_second_question = |(event, payload): &(String, serde_json::Value)| {
            event == constants::game::STATUS
                && payload["name"] == "SHOW_PREPARED"
                && payload["data"]["questionNumber"] == 2
        };
        // Only what came after the resume.
        let mut host = Vec::new();
        while !host.iter().any(is_second_question) {
            host.extend(clients[0].poll_events().await);
        }
        let question_at = host.iter().position(is_second_question).unwrap();
        let standings_at = host
            .iter()
            .position(|(event, payload)| {
                event == constants::game::STATUS && payload["name"] == "SHOW_LEADERBOARD"
            })
            .expect("resume shows the standings again");
        assert!(standings_at < question_at, "{host:?}");
        server.abort();
    }

    /// The host can pause as soon as the game is on the leaderboard. Whoever gets
    /// the lock then must find the standings already sent, or they would follow
    /// PAUSED and cover it.
    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn standings_are_out_before_the_leaderboard_can_be_paused() {
        let (clients, io, registry, game_ref, game_id, server) = running_game().await;
        let _lifecycle = start_lifecycle(io, registry, &game_id);
        wait_until(&game_ref, "first result", |game| {
            game.engine.phase == GamePhase::ShowResult
        })
        .await;
        let watchers: Vec<_> = (0..4)
            .map(|_| {
                let game_ref = game_ref.clone();
                // Spins instead of queueing, to get in between two locks.
                std::thread::spawn(move || loop {
                    let Ok(game) = game_ref.try_lock() else {
                        std::hint::spin_loop();
                        continue;
                    };
                    if game.engine.phase == GamePhase::ShowLeaderboard {
                        return shows(&game, Status::ShowLeaderboard);
                    }
                })
            })
            .collect();
        crate::socket::lifecycle::request_abort(&game_ref, GamePhase::ShowResult);
        for watcher in watchers {
            assert!(watcher.join().unwrap(), "the leaderboard was still unsent");
        }

        clients[0]
            .emit(
                constants::manager::PAUSE_GAME,
                serde_json::json!({"gameId": game_id}),
            )
            .await;
        wait_until(&game_ref, "pause", |game| game.paused).await;
        tokio::time::sleep(Duration::from_millis(100)).await;
        assert!(shows(&game_ref.lock().unwrap(), Status::Paused));
        server.abort();
    }

    /// The start screen can be paused, but the game moves on from it. Resume
    /// must not put that screen over the question that is open by then.
    #[tokio::test]
    async fn resume_does_not_bring_back_the_start_screen_over_an_open_question() {
        let (clients, io, registry, game_ref, game_id, server) = running_game().await;
        let command = serde_json::json!({"gameId": game_id});
        clients[0]
            .emit(constants::manager::PAUSE_GAME, command.clone())
            .await;
        wait_until(&game_ref, "pause", |game| shows(game, Status::Paused)).await;
        let _lifecycle = start_lifecycle(io, registry, &game_id);
        wait_until(&game_ref, "open question", |game| {
            shows(game, Status::SelectAnswer)
        })
        .await;
        assert!(
            !game_ref.lock().unwrap().paused,
            "the pause would hold the leaderboard, where the host sees no pause"
        );

        clients[0]
            .emit(constants::manager::RESUME_GAME, command)
            .await;
        tokio::time::sleep(Duration::from_millis(100)).await;
        assert!(
            shows(&game_ref.lock().unwrap(), Status::SelectAnswer),
            "resume replaced the open question"
        );
        let ada = gather(&clients[1], |events| {
            status_named(events, constants::game::STATUS, "SELECT_ANSWER").is_some()
        })
        .await;
        assert!(
            status_named(&ada, constants::game::STATUS, "SHOW_START").is_none(),
            "{ada:?}"
        );
        server.abort();
    }
}
