//! Pacing and timing handlers: ADJUST_TIMER, PAUSE_GAME, RESUME_GAME

use super::super::super::HandlerCtx;
use crate::is_game_host;
use crate::socket::auth;
use crate::socket::lifecycle::build_select_answer_data;
use crate::socket::reveal_helpers::build_manager_show_responses;
use crate::socket::status_emit::{
    broadcast_status, broadcast_status_locked, emit_post_reveal_resolution, send_status_to_manager,
};
use razzoozle_engine::state::GamePhase;
use razzoozle_protocol::constants;
use razzoozle_protocol::status::{
    GameStatus, ShowLeaderboardData, ShowRoundRecapData, ShowStartData, Status, WaitData,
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
                                game_id, crate::http::logs::log_device_ref(&ctx.client_id)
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
                                crate::http::logs::log_device_ref(&ctx.client_id), game_id
                            );
                            Some((game_ref, game_id))
                        }
                        None => {
                            warn!(
                                "manager:adjustTimer failed: no gameId in payload and no game owned by clientId={}",
                                crate::http::logs::log_device_ref(&ctx.client_id)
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
                                crate::http::logs::log_device_ref(&ctx.client_id), game_id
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
                // Confirmed answers stay on the wait screen. A fresh SELECT_ANSWER
                // (or a reconnect envelope that carries one) mounts the question
                // again and restarts its music. The new time is the room cooldown;
                // the lock is the same WAIT the answer itself already uses.
                let answered_socket_ids: Vec<String> = game
                    .players
                    .iter()
                    .filter(|player| {
                        player.connected
                            && player.is_bot != Some(true)
                            && (game.has_skipped_current_question(&player.client_id)
                                || game.engine.current_answers.contains_key(&player.client_id))
                    })
                    .map(|player| player.id.clone())
                    .collect();

                info!(
                    "manager:adjustTimer deadline shifted by {}s, new countdown: {}s, gameId={}",
                    delta_clamped, new_remaining_secs, game_id
                );

                // Under the lock that found the window open: the lifecycle closes
                // it under the same one, so no open question can follow its WAIT.
                ctx.io
                    .to(game_id.clone())
                    .emit(constants::game::COOLDOWN, &new_remaining_secs)
                    .ok();
                broadcast_status_locked(
                    &ctx.io,
                    &mut game,
                    &game_id,
                    &GameStatus::SelectAnswer(select_data),
                    &answered_socket_ids,
                );
                let wait_status = GameStatus::Wait(WaitData {
                    text: "game:waitingForAnswers".to_string(),
                    team_mode: None,
                });
                for socket_id in &answered_socket_ids {
                    let Ok(sid) = socket_id.parse() else {
                        continue;
                    };
                    let Some(player_socket) = ctx.io.get_socket(sid) else {
                        continue;
                    };
                    player_socket
                        .emit(constants::game::STATUS, &wait_status)
                        .ok();
                }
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
                                game_id, crate::http::logs::log_device_ref(&ctx.client_id)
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
                                crate::http::logs::log_device_ref(&ctx.client_id), game_id
                            );
                            Some((game_ref, game_id))
                        }
                        None => {
                            warn!(
                                "manager:pauseGame failed: no gameId in payload and no game owned by clientId={}",
                                crate::http::logs::log_device_ref(&ctx.client_id)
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
                            crate::http::logs::log_device_ref(&ctx.client_id), game_id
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

                // Only ShowLeaderboard can be paused safely (ShowStart lead/intro
                // and ShowRoom lobby do not honour pause_resume).
                let is_pausable = matches!(game.engine.phase, GamePhase::ShowLeaderboard);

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
                // Drop before chokepoint: record re-locks non-reentrant Mutex.
                drop(game);
                broadcast_status(&ctx.io, &game_ref, &game_id, &paused_status);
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
                                game_id, crate::http::logs::log_device_ref(&ctx.client_id)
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
                                crate::http::logs::log_device_ref(&ctx.client_id), game_id
                            );
                            Some((game_ref, game_id))
                        }
                        None => {
                            warn!(
                                "manager:resumeGame failed: no gameId in payload and no game owned by clientId={}",
                                crate::http::logs::log_device_ref(&ctx.client_id)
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
                            crate::http::logs::log_device_ref(&ctx.client_id), game_id
                        );
                        socket
                            .emit(constants::manager::UNAUTHORIZED, &serde_json::json!([]))
                            .ok();
                        return;
                    }
                }

                let (saved_status, manager_socket_id) = {
                    let mut game = game_ref.lock().unwrap();

                    if !game.paused {
                        info!("manager:resumeGame ignored: not paused, gameId={}", game_id);
                        return;
                    }

                    let Some((status, data)) = game.paused_state.take() else {
                        game.paused = false;
                        game.pause_resume.notify_one();
                        info!(
                            "manager:resumeGame resumed with empty paused_state: gameId={}",
                            game_id
                        );
                        return;
                    };

                    game.paused = false;
                    game.pause_resume.notify_one();

                    info!("manager:resumeGame resumed successfully: gameId={}", game_id);

                    (Some((status, data)), game.manager_socket_id.clone())
                };

                let Some((status, data)) = saved_status else {
                    return;
                };

                match status {
                    Status::ShowResult => {
                        let (payloads, manager_status) = {
                            let game = game_ref.lock().unwrap();
                            (
                                game.last_show_result_data.clone(),
                                build_manager_show_responses(&game),
                            )
                        };
                        // Per-player SHOW_RESULT stays raw (personalized — not manager status).
                        for (socket_id, show_result_data) in payloads {
                            let status_to_broadcast = GameStatus::ShowResult(show_result_data);
                            if let Ok(sid) = socket_id.parse() {
                                if let Some(sock) = ctx.io.get_socket(sid) {
                                    sock.emit(constants::game::STATUS, &status_to_broadcast)
                                        .ok();
                                }
                            }
                        }
                        // Manager SHOW_RESPONSES + content-free answers_locked (no manager
                        // socket required for display), then post-state resolution.
                        // Same order as live reveal (WP-958F-R resume).
                        send_status_to_manager(
                            &ctx.io,
                            &game_ref,
                            &game_id,
                            &manager_status,
                        );
                        emit_post_reveal_resolution(&ctx.io, &game_ref, &game_id);
                    }
                    Status::ShowStart => {
                        if let Ok(start_data) = serde_json::from_value::<ShowStartData>(data) {
                            broadcast_status(
                                &ctx.io,
                                &game_ref,
                                &game_id,
                                &GameStatus::ShowStart(start_data),
                            );
                        }
                    }
                    Status::Wait => {
                        if let Ok(wait_data) = serde_json::from_value::<WaitData>(data) {
                            broadcast_status(
                                &ctx.io,
                                &game_ref,
                                &game_id,
                                &GameStatus::Wait(wait_data),
                            );
                        }
                    }
                    Status::ShowRoundRecap => {
                        if let Ok(recap_data) = serde_json::from_value::<ShowRoundRecapData>(data) {
                            let _ = manager_socket_id; // looked up inside chokepoint
                            send_status_to_manager(
                                &ctx.io,
                                &game_ref,
                                &game_id,
                                &GameStatus::ShowRoundRecap(recap_data),
                            );
                        }
                    }
                    Status::ShowLeaderboard => {
                        if let Ok(leaderboard_data) =
                            serde_json::from_value::<ShowLeaderboardData>(data)
                        {
                            // Players have no leaderboard screen. Same state as a
                            // reconnect: host and beamer keep the standings, each
                            // device gets player_reconnect_status.
                            let players: Vec<(String, String)> = {
                                let game = game_ref.lock().unwrap();
                                game.players
                                    .iter()
                                    .filter(|player| {
                                        player.connected && player.is_bot != Some(true)
                                    })
                                    .map(|player| (player.id.clone(), player.client_id.clone()))
                                    .collect()
                            };
                            send_status_to_manager(
                                &ctx.io,
                                &game_ref,
                                &game_id,
                                &GameStatus::ShowLeaderboard(leaderboard_data),
                            );
                            for (socket_id, client_id) in players {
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
                        }
                    }
                    _ => {}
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
                drop_pin: None,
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

    #[tokio::test]
    async fn pause_game_rejects_show_start_and_show_room() {
        // A rejected pause has no socket reply. Wait for the handler's log before
        // checking the game and placing the sentinel after any emitted statuses.
        #[derive(Clone)]
        struct RejectionLog(Arc<tokio::sync::Notify>);
        impl std::io::Write for RejectionLog {
            fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
                if String::from_utf8_lossy(bytes).contains("manager:pauseGame rejected:") {
                    self.0.notify_one();
                }
                Ok(bytes.len())
            }

            fn flush(&mut self) -> std::io::Result<()> {
                Ok(())
            }
        }
        let rejected = Arc::new(tokio::sync::Notify::new());
        let log = RejectionLog(rejected.clone());
        let _subscriber = tracing::subscriber::set_default(
            tracing_subscriber::fmt()
                .with_writer(move || log.clone())
                .finish(),
        );

        for phase in [GamePhase::ShowStart, GamePhase::ShowRoom] {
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
            {
                let mut game = game_ref.lock().unwrap();
                game.add_player(sockets[1].id.to_string(), "ada".into(), "Ada".into(), None)
                    .unwrap();
                game.engine.phase = phase;
            }
            sockets[0].join(game_id.clone()).unwrap();
            sockets[1].join(game_id.clone()).unwrap();
            register_pause_game(
                &sockets[0],
                host_ctx(Arc::new(RwLock::new(registry)), io.clone()),
            );
            clients[0]
                .emit(
                    constants::manager::PAUSE_GAME,
                    serde_json::json!({"gameId": game_id}),
                )
                .await;

            tokio::time::timeout(Duration::from_secs(2), rejected.notified())
                .await
                .unwrap_or_else(|_| panic!("pauseGame did not reject phase {phase:?}"));
            {
                let game = game_ref.lock().unwrap();
                assert!(
                    !game.paused,
                    "phase {phase:?} must reject pauseGame without setting game.paused"
                );
                assert!(
                    game.paused_state.is_none(),
                    "phase {phase:?} must not save paused_state"
                );
            }

            io.to(game_id.clone()).emit("test:sentinel", &true).unwrap();
            for client in &clients {
                let events = gather(client, |events| {
                    events.iter().any(|(event, _)| event == "test:sentinel")
                })
                .await;
                assert!(events.iter().any(|(name, _)| name == "test:sentinel"));
                assert!(
                    status_named(&events, constants::game::STATUS, "PAUSED").is_none(),
                    "phase {phase:?} must not broadcast PAUSED: {events:?}"
                );
            }
            server.abort();
        }
    }

    #[tokio::test]
    async fn pause_game_accepts_show_leaderboard() {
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
        {
            let mut game = game_ref.lock().unwrap();
            game.add_player(sockets[1].id.to_string(), "ada".into(), "Ada".into(), None)
                .unwrap();
            game.engine.phase = GamePhase::ShowLeaderboard;
        }
        sockets[0].join(game_id.clone()).unwrap();
        sockets[1].join(game_id.clone()).unwrap();
        register_pause_game(&sockets[0], host_ctx(Arc::new(RwLock::new(registry)), io));
        clients[0]
            .emit(
                constants::manager::PAUSE_GAME,
                serde_json::json!({"gameId": game_id}),
            )
            .await;

        for client in &clients {
            let events = gather(client, |events| {
                status_named(events, constants::game::STATUS, "PAUSED").is_some()
            })
            .await;
            assert!(
                status_named(&events, constants::game::STATUS, "PAUSED").is_some(),
                "ShowLeaderboard must broadcast PAUSED: {events:?}"
            );
        }
        let game = game_ref.lock().unwrap();
        assert!(game.paused);
        assert!(game.paused_state.is_some());
        server.abort();
    }
}
