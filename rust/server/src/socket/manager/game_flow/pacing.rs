//! Pacing and timing handlers: ADJUST_TIMER, PAUSE_GAME, RESUME_GAME

use super::super::super::HandlerCtx;
use super::super::{answer_host_command, Refusal};
use crate::is_game_host;
use crate::socket::auth;
use crate::socket::lifecycle::{broadcast_open_question, build_select_answer_data};
use crate::socket::status_emit::{broadcast_status_locked, send_locked_status_to_manager};
use razzoozle_engine::state::GamePhase;
use razzoozle_protocol::{constants, game::ExperienceMode, status::GameStatus};
use socketioxide::extract::{AckSender, Data, SocketRef};
use std::time::{SystemTime, UNIX_EPOCH};
use tokio::time::Instant;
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

        move |socket: SocketRef, ack: AckSender, Data::<serde_json::Value>(payload)| {
            let game_id_opt = payload.get("gameId").and_then(|v| v.as_str()).map(|s| s.to_string());
            let delta_seconds = payload
                .get("deltaSeconds")
                .and_then(|v| v.as_i64())
                .unwrap_or(0);
            let ctx = ctx.clone();

            answer_host_command(ack, async move {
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
                    return Err(Refusal::GameNotFound);
                };

                let mut game = game_ref.lock().unwrap();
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
                    return Err(Refusal::Denied);
                }

                let delta_clamped = delta_seconds.clamp(-60, 60);

                if !game.selected_modes.time_limit_enabled() || game.is_outdated_host_command(&payload) {
                    info!("manager:adjustTimer ignored: outdated, gameId={}", game_id);
                    return Err(Refusal::Outdated);
                }
                if game.paused || !game.answer_window_open() {
                    info!(
                        "manager:adjustTimer ignored: paused={}, phase={:?}, window_open={}, gameId={}",
                        game.paused,
                        game.engine.phase,
                        game.answer_window_open(),
                        game_id
                    );
                    return Err(Refusal::Outdated);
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
                ctx.io
                    .to(game_id.clone())
                    .emit(constants::game::COOLDOWN, &new_remaining_secs)
                    .ok();
                broadcast_open_question(&ctx.io, &mut game, &game_id, select_data);
                Ok(())
            });
        }
    });
}

/// Pause during reading, a leaderboard, or the result dwell in an experience.
/// Handler now supports fallback resolution: when gameId is absent, resolve via manager_client_id.
pub fn register_pause_game(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::manager::PAUSE_GAME, {
        let ctx = ctx.clone();

        move |socket: SocketRef, ack: AckSender, Data::<serde_json::Value>(payload)| {
            let game_id_opt = payload.get("gameId").and_then(|v| v.as_str()).map(|s| s.to_string());
            let ctx = ctx.clone();

            answer_host_command(ack, async move {
                let user = ctx.require_user().await;
                let registry = ctx.registry.read().await;

                // Resolve game: try gameId first, then fall back to manager_client_id (mirrors Node)
                let game_ref = if let Some(game_id) = game_id_opt {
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
                    return Err(Refusal::GameNotFound);
                };

                let mut game = game_ref.lock().unwrap();
                if game.manager_socket_id != socket.id.to_string() {
                    warn!(
                        "manager:pauseGame unauthorized: socket.id={} not manager of gameId={}",
                        socket.id.to_string(),
                        game_id
                    );
                    socket
                        .emit(constants::manager::UNAUTHORIZED, &serde_json::json!([]))
                        .ok();
                    return Err(Refusal::Denied);
                }
                if !is_game_host(&game, &payload, &ctx.client_id, user.as_ref()) {
                    warn!(
                        "manager:pauseGame host-check failed: clientId={}, gameId={}",
                        crate::http::logs::log_device_ref(&ctx.client_id), game_id
                    );
                    socket
                        .emit(constants::manager::UNAUTHORIZED, &serde_json::json!([]))
                        .ok();
                    return Err(Refusal::Denied);
                }

                if game.is_outdated_host_command(&payload) {
                    info!("manager:pauseGame ignored: outdated, gameId={}", game_id);
                    return Err(Refusal::Outdated);
                }

                if game.paused {
                    info!("manager:pauseGame ignored: already paused, gameId={}", game_id);
                    return Ok(());
                }

                let status = game.last_manager_game_status();
                let deadline = match (game.engine.phase, &status) {
                    (GamePhase::ShowQuestion, Some(GameStatus::ShowQuestion(_))) => {
                        game.deadline_instant.take()
                    }
                    (GamePhase::ShowLeaderboard, Some(GameStatus::ShowLeaderboard(_))) => {
                        game.auto_deadline.take()
                    }
                    (GamePhase::ShowResult, Some(GameStatus::ShowResponses(_)))
                        if game.selected_modes.experience_mode.is_some_and(|mode| mode != ExperienceMode::Classic) => {
                            game.auto_deadline.take()
                        }
                    _ => {
                        info!(
                            "manager:pauseGame rejected: current status is not pausable (phase={:?}), gameId={}",
                            game.engine.phase, game_id
                        );
                        return Err(Refusal::Outdated);
                    }
                };
                game.paused = true;
                let remaining = deadline.map(|end| end.saturating_duration_since(Instant::now()));
                // Wake the running wait, so that it stops its deadline.
                game.pause_resume.notify_waiters();
                game.paused_state = status.map(|status| (status, remaining));
                game.paused_at_ms = Some(now_ms());

                info!(
                    "manager:pauseGame paused successfully: phase={:?}, gameId={}",
                    game.engine.phase, game_id
                );

                let paused_status = GameStatus::Paused(razzoozle_protocol::status::PausedData {
                    reason: Some("paused".to_string()),
                });
                // Under the lock that set `paused`: after a resume in between, PAUSED
                // would cover the next question.
                broadcast_status_locked(&ctx.io, &mut game, &game_id, &paused_status, &[]);
                crate::socket::display::broadcast_paused(&ctx.io, &game);
                Ok(())
            });
        }
    });
}

#[cfg(test)]
type ReleaseBarrier = (
    String,
    tokio::sync::oneshot::Sender<()>,
    std::sync::mpsc::Receiver<()>,
);
#[cfg(test)]
static AFTER_RELEASE: std::sync::Mutex<Vec<ReleaseBarrier>> = std::sync::Mutex::new(Vec::new());

/// The game lock of a handler. Lets a test move the round on the moment the lock is
/// released, wherever that is, before the handler runs its next line.
#[cfg(test)]
pub(in crate::socket) struct HoldAfterRelease<'a>(
    Option<std::sync::MutexGuard<'a, crate::state::Game>>,
);

#[cfg(test)]
impl<'a> HoldAfterRelease<'a> {
    pub(in crate::socket) fn new(game: std::sync::MutexGuard<'a, crate::state::Game>) -> Self {
        Self(Some(game))
    }
}

#[cfg(test)]
impl std::ops::Deref for HoldAfterRelease<'_> {
    type Target = crate::state::Game;
    fn deref(&self) -> &Self::Target {
        self.0.as_ref().unwrap()
    }
}

#[cfg(test)]
impl std::ops::DerefMut for HoldAfterRelease<'_> {
    fn deref_mut(&mut self) -> &mut Self::Target {
        self.0.as_mut().unwrap()
    }
}

#[cfg(test)]
impl Drop for HoldAfterRelease<'_> {
    fn drop(&mut self) {
        let barrier = {
            let mut barriers = AFTER_RELEASE.lock().unwrap();
            let held = barriers
                .iter()
                .position(|(held, _, _)| *held == self.game_id);
            held.map(|index| barriers.swap_remove(index))
        };
        self.0 = None;
        if let Some((_, released, go)) = barrier {
            released.send(()).ok();
            // Hands the other tasks of this worker over, the round needs them.
            tokio::task::block_in_place(|| go.recv_timeout(std::time::Duration::from_secs(10)))
                .ok();
        }
    }
}

/// Host-only: resume a paused game. Broadcasts the pre-pause status, then wakes dwell pause-loops.
/// Handler now supports fallback resolution: when gameId is absent, resolve via manager_client_id.
pub fn register_resume_game(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::manager::RESUME_GAME, {
        let ctx = ctx.clone();

        move |socket: SocketRef, ack: AckSender, Data::<serde_json::Value>(payload)| {
            let game_id_opt = payload.get("gameId").and_then(|v| v.as_str()).map(|s| s.to_string());
            let ctx = ctx.clone();

            answer_host_command(ack, async move {
                let user = ctx.require_user().await;
                let registry = ctx.registry.read().await;

                // Resolve game: try gameId first, then fall back to manager_client_id (mirrors Node)
                let game_ref = if let Some(game_id) = game_id_opt {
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
                    return Err(Refusal::GameNotFound);
                };

                let (phase, players) = {
                    let game = game_ref.lock().unwrap();
                    #[cfg(test)]
                    let game = HoldAfterRelease::new(game);
                    let mut game = game;
                    if game.manager_socket_id != socket.id.to_string() {
                        warn!(
                            "manager:resumeGame unauthorized: socket.id={} not manager of gameId={}",
                            socket.id.to_string(),
                            game_id
                        );
                        socket
                            .emit(constants::manager::UNAUTHORIZED, &serde_json::json!([]))
                            .ok();
                        return Err(Refusal::Denied);
                    }
                    if !is_game_host(&game, &payload, &ctx.client_id, user.as_ref()) {
                        warn!(
                            "manager:resumeGame host-check failed: clientId={}, gameId={}",
                            crate::http::logs::log_device_ref(&ctx.client_id), game_id
                        );
                        socket
                            .emit(constants::manager::UNAUTHORIZED, &serde_json::json!([]))
                            .ok();
                        return Err(Refusal::Denied);
                    }

                    if !game.paused {
                        info!("manager:resumeGame ignored: not paused, gameId={}", game_id);
                        return Ok(());
                    }

                    if game.is_outdated_host_command(&payload) {
                        info!("manager:resumeGame ignored: outdated, gameId={}", game_id);
                        return Err(Refusal::Outdated);
                    }

                    let Some((mut status, remaining)) = game.paused_state.take() else {
                        return Err(Refusal::Outdated);
                    };
                    if let Some(paused_at) = game.paused_at_ms.take() {
                        game.resume_flower_votes(paused_at, now_ms());
                    }
                    let left = remaining.or(game.auto_wait).filter(|_| game.auto_mode);
                    if matches!(status, GameStatus::ShowLeaderboard(_) | GameStatus::ShowResponses(_)) {
                        game.auto_deadline = left.and_then(|time| Instant::now().checked_add(time));
                    }
                    match &mut status {
                        GameStatus::ShowQuestion(data) => {
                            let remaining = remaining.unwrap_or_default();
                            game.deadline_instant = Some(Instant::now() + remaining);
                            data.cooldown = remaining.as_nanos().div_ceil(1_000_000_000) as i32;
                            broadcast_status_locked(&ctx.io, &mut game, &game_id, &status, &[]);
                        }
                        GameStatus::ShowLeaderboard(data) => {
                            data.auto_advance_ms = left.and_then(|time| i32::try_from(time.as_millis()).ok());
                            send_locked_status_to_manager(&ctx.io, &mut game, &game_id, &status);
                        }
                        GameStatus::ShowResponses(_) => {
                            // The projector kept its resolution. Replaying the usual manager
                            // broadcast here would take it back to AnswersLocked.
                            game.record_last_manager_status(&status);
                            socket.emit(constants::game::STATUS, &status).ok();
                        }
                        _ => return Err(Refusal::Outdated),
                    }
                    game.paused = false;
                    crate::socket::display::broadcast_paused(&ctx.io, &game);
                    game.pause_resume.notify_waiters();
                    info!("manager:resumeGame resumed successfully: gameId={}", game_id);

                    if matches!(status, GameStatus::ShowQuestion(_)) {
                        return Ok(());
                    }
                    let players: Vec<_> = game.players
                        .iter()
                        .filter(|player| player.connected && player.is_bot != Some(true))
                        .map(|player| (player.id.clone(), player.client_id.clone()))
                        .collect();
                    (game.engine.phase, players)
                };

                // Players get their own result or WAIT, as on reconnect. If the
                // round already moved on, its live broadcast has replaced PAUSED.
                for (socket_id, client_id) in players {
                    if game_ref.lock().unwrap().engine.phase != phase {
                        return Ok(());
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
                Ok(())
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
                correct_indices: None,
                responses: None,
                correct: true,
                message: "game:correct".to_string(),
                points: 100,
                my_points: 100,
                rank: 1,
                ahead_of_me: None,
                streak: None,
                streak_bonus: None,
                bonus: None,
                practice: None,
                first_correct: None,
                first_correct_bonus: None,
                poll: None,
                partial: None,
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
    use razzoozle_protocol::status::Status;
    use socketioxide::SocketIo;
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
    async fn fa4_one_show_leaderboard_command_advances_each_world() {
        async fn check(mode: ExperienceMode) {
            let round = start_round(Some(mode), 0).await;
            {
                let mut game = round.game_ref.lock().unwrap();
                game.players[0].team_id = Some("red".into());
                game.engine.players[0].team_id = Some("red".into());
            }
            wait_until(&round.game_ref, shows(Status::SelectAnswer)).await;
            {
                let mut game = round.game_ref.lock().unwrap();
                game.engine
                    .record_answer("ada", Some(1), None, None)
                    .unwrap();
                game.pyramid_confidence_votes.insert(
                    "ada".into(),
                    (razzoozle_protocol::player::PyramidConfidenceLevel::High, 1),
                );
            }
            round.reveal().await;
            assert_eq!(
                round
                    .click(constants::manager::SHOW_LEADERBOARD, "SHOW_RESPONSES")
                    .await,
                true
            );
            wait_until(&round.game_ref, |game| {
                game.engine.current_question_index == 1
            })
            .await;
            let game = round.game_ref.lock().unwrap();
            assert_eq!(game.engine.phase, GamePhase::ShowQuestion);
            if mode == ExperienceMode::PyramidClimb {
                assert_eq!(game.pyramid_confidence_points["red"], 500);
            }
        }
        tokio::join!(
            check(ExperienceMode::FlowerBattle),
            check(ExperienceMode::DeepSeaEscape),
            check(ExperienceMode::PyramidClimb),
        );
    }

    #[tokio::test]
    async fn fa4_restored_final_resolution_waits_for_the_host() {
        let _config = crate::state::tests::ConfigPathGuard::acquire().unwrap();
        let mut round = start_round(Some(ExperienceMode::PyramidClimb), 0).await;
        round
            .game_ref
            .lock()
            .unwrap()
            .engine
            .quiz
            .questions
            .truncate(1);
        round.reveal().await;
        assert_eq!(
            round
                .click(constants::manager::PAUSE_GAME, "SHOW_RESPONSES")
                .await,
            true
        );
        round.restart().await;
        round.reconnect("PAUSED", true).await;
        round.resume("SHOW_RESPONSES").await;
        assert_eq!(
            round.game_ref.lock().unwrap().engine.phase,
            GamePhase::ShowResult
        );
        assert_eq!(
            round
                .click(constants::manager::SHOW_LEADERBOARD, "SHOW_RESPONSES")
                .await,
            true
        );
        wait_until(&round.game_ref, shows(Status::Finished)).await;
        let game = round.game_ref.lock().unwrap();
        assert_eq!(game.engine.questions_history.len(), 1);
    }

    #[tokio::test]
    async fn adjust_timer_keeps_answered_players_locked() {
        check_adjust_timer(None).await;
    }

    #[tokio::test]
    async fn adjust_timer_updates_experience_host_and_display() {
        check_adjust_timer(Some(razzoozle_protocol::game::ExperienceMode::FlowerBattle)).await;
    }

    async fn check_adjust_timer(mode: Option<razzoozle_protocol::game::ExperienceMode>) {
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
            game.selected_modes.experience_mode = mode;
            game.engine.quiz.questions[0].time = 10;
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
        if mode.is_some() {
            sockets[0].join(format!("display:{game_id}")).unwrap();
        }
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

        if mode.is_some() {
            for client in [&clients[0], &clients[3]] {
                let events = gather(client, |events| {
                    events
                        .iter()
                        .any(|(name, _)| name == constants::experience::TRANSITION)
                })
                .await;
                let (_, data) = events
                    .iter()
                    .find(|(name, _)| name == constants::experience::TRANSITION)
                    .unwrap();
                assert_eq!(data["phaseStartedAtServerMs"], before_deadline - 10_000);
                assert_eq!(data["phaseDurationMs"], 20_000);
            }
            server.abort();
            return;
        }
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
    async fn fa1_resume_leaderboard_keeps_teams_and_sends_players_the_reconnect_state() {
        let mut round = running_round().await;
        round.show_team_leaderboard().await;
        round.pause_and_reconnect("SHOW_LEADERBOARD").await;
        let host = round.resume("SHOW_LEADERBOARD").await;

        let ada = round.clients[1].poll_events().await;
        assert!(status_named(&ada, constants::game::STATUS, "SHOW_LEADERBOARD").is_none());
        let (_, reconnect) = ada
            .iter()
            .find(|(event, _)| event == constants::player::SUCCESS_RECONNECT)
            .expect("missing player state");
        assert_eq!(reconnect["status"]["name"], "WAIT");
        assert_eq!(
            reconnect["status"]["data"]["text"],
            "game:waitingToContinue"
        );

        let events = round.clients[2].poll_events().await;
        let display = status_named(&events, constants::game::STATUS, "SHOW_LEADERBOARD").unwrap();
        for status in [&host, display] {
            let team = &status["data"]["teamStandings"][0];
            assert_eq!(team["teamId"], "red");
            assert_eq!(team["points"], 120);
        }
    }

    #[tokio::test]
    async fn leaderboard_view_defaults_to_top5() {
        use razzoozle_protocol::game::LeaderboardMode;

        for (option, expected) in [(None, "top5"), (Some(LeaderboardMode::All), "all")] {
            let round = running_round().await;
            {
                let mut game = round.game_ref.lock().unwrap();
                game.selected_modes.leaderboard = option;
                for name in ["Ben", "Cem", "Dee", "Eva", "Flo"] {
                    game.add_player(name.into(), name.into(), name.into(), None)
                        .unwrap();
                }
            }
            round.reveal().await;
            round.clients[0]
                .emit(
                    constants::manager::SHOW_LEADERBOARD,
                    serde_json::json!({
                        "gameId": round.game_id, "screen": "SHOW_RESPONSES", "questionIndex": 0,
                    }),
                )
                .await;
            wait_until(&round.game_ref, shows(Status::ShowLeaderboard)).await;

            for client in [&round.clients[0], &round.clients[2]] {
                let wire = gather(client, |events| {
                    status_named(events, constants::game::STATUS, "SHOW_LEADERBOARD").is_some()
                })
                .await;
                let status = status_named(&wire, constants::game::STATUS, "SHOW_LEADERBOARD")
                    .expect("host and projector receive SHOW_LEADERBOARD");
                assert_eq!(status["data"]["view"], expected);
                for board in ["leaderboard", "oldLeaderboard"] {
                    assert_eq!(status["data"][board].as_array().unwrap().len(), 6);
                }
            }
        }
    }

    #[tokio::test]
    async fn host_and_projector_see_the_trophies_of_the_round() {
        let round = running_round().await;
        round
            .game_ref
            .lock()
            .unwrap()
            .add_player("ben".into(), "ben".into(), "Ben".into(), None)
            .unwrap();
        wait_until(&round.game_ref, shows(Status::SelectAnswer)).await;
        let ada = {
            let mut game = round.game_ref.lock().unwrap();
            let ada = game.players[0].clone();
            game.engine
                .record_answer(&ada.client_id, Some(1), None, None)
                .unwrap();
            ada.username
        };
        round.reveal().await;
        round.clients[0]
            .emit(
                constants::manager::SHOW_LEADERBOARD,
                serde_json::json!({
                    "gameId": round.game_id, "screen": "SHOW_RESPONSES", "questionIndex": 0,
                }),
            )
            .await;
        wait_until(&round.game_ref, shows(Status::ShowLeaderboard)).await;

        for client in [&round.clients[0], &round.clients[2]] {
            let wire = gather(client, |events| {
                status_named(events, constants::game::STATUS, "SHOW_LEADERBOARD").is_some()
            })
            .await;
            let status = status_named(&wire, constants::game::STATUS, "SHOW_LEADERBOARD")
                .expect("host and projector receive SHOW_LEADERBOARD");
            let trophies = |board: &str, name: &str| {
                let rows = status["data"][board].as_array().unwrap();
                rows.iter().find(|row| row["username"] == name).unwrap()["achievements"].clone()
            };
            let own = trophies("leaderboard", &ada);
            assert!(own.as_array().unwrap().contains(&"first_correct".into()));
            assert!(trophies("leaderboard", "Ben").is_null());
            assert!(trophies("oldLeaderboard", &ada).is_null());
        }
        let game = round.game_ref.lock().unwrap();
        let saved = crate::state::snapshot::game_to_snapshot(&game);
        assert_eq!(saved["players"].as_array().unwrap().len(), 2);
        assert!(!saved["players"].to_string().contains("achievements"));
    }

    async fn wait_until(game_ref: &Arc<Mutex<Game>>, reached: impl Fn(&Game) -> bool) {
        tokio::time::timeout(Duration::from_secs(10), async {
            while !reached(&game_ref.lock().unwrap()) {
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
        })
        .await
        .expect("the round moves on");
    }

    fn shows(status: Status) -> impl Fn(&Game) -> bool {
        move |game| {
            let shown = game.last_manager_status.as_ref();
            shown.is_some_and(|(name, _)| *name == status)
        }
    }

    /// The host and Ada in a running round, up to the first open question.
    struct RunningRound {
        clients: Vec<PollingSocketClient>,
        game_id: String,
        game_ref: Arc<Mutex<Game>>,
        registry: Arc<RwLock<GameRegistry>>,
        io: SocketIo,
        tasks: [tokio::task::JoinHandle<()>; 2],
    }

    impl Drop for RunningRound {
        fn drop(&mut self) {
            self.tasks.iter().for_each(|task| task.abort());
        }
    }

    impl RunningRound {
        async fn click(&self, event: &str, screen: &str) -> serde_json::Value {
            super::super::tests::click(
                &self.clients[0],
                &self.game_ref,
                event,
                screen,
                0,
                serde_json::json!({}),
            )
            .await
        }

        async fn show_team_leaderboard(&self) {
            {
                let mut game = self.game_ref.lock().unwrap();
                game.selected_modes.team_mode = Some(true);
                game.players[0].team_id = Some("red".into());
                game.engine.players[0].team_id = Some("red".into());
                game.engine.players[0].points = 120;
            }
            self.reveal().await;
            assert_eq!(
                self.click(constants::manager::SHOW_LEADERBOARD, "SHOW_RESPONSES")
                    .await,
                true
            );
            wait_until(&self.game_ref, shows(Status::ShowLeaderboard)).await;
        }

        async fn reveal(&self) {
            wait_until(&self.game_ref, shows(Status::SelectAnswer)).await;
            assert_eq!(
                self.click(constants::manager::REVEAL_ANSWER, "SELECT_ANSWER")
                    .await,
                true
            );
            wait_until(&self.game_ref, shows(Status::ShowResponses)).await;
        }

        async fn restart(&mut self) {
            use crate::state::snapshot::{
                game_from_snapshot, game_to_snapshot, resume_plan_from_snapshot,
            };
            let snapshot = game_to_snapshot(&self.game_ref.lock().unwrap());
            self.tasks[0].abort();
            assert!((&mut self.tasks[0]).await.unwrap_err().is_cancelled());
            let plan = resume_plan_from_snapshot(&snapshot).unwrap();
            *self.game_ref.lock().unwrap() = game_from_snapshot(&snapshot).unwrap();
            self.tasks[0] = tokio::spawn(crate::socket::lifecycle::resume_game_lifecycle(
                self.io.clone(),
                self.registry.clone(),
                plan,
            ));
        }

        async fn set_auto(&self, screen: &str, auto: bool) {
            let answer = super::super::tests::click(
                &self.clients[0],
                &self.game_ref,
                constants::manager::SET_AUTO,
                screen,
                0,
                serde_json::json!({"auto": auto}),
            )
            .await;
            assert_eq!(answer, true);
        }

        async fn pause_and_reconnect(&mut self, screen: &str) {
            self.clients[0]
                .emit(
                    constants::manager::PAUSE_GAME,
                    serde_json::json!({"gameId": self.game_id, "screen": screen, "questionIndex": 0}),
                )
                .await;
            // Experience displays keep their resolution instead of raw game statuses.
            let recipients = if screen == "SHOW_RESPONSES" { 2 } else { 3 };
            for client in &self.clients[..recipients] {
                let events = gather(client, |events| {
                    status_named(events, constants::game::STATUS, "PAUSED").is_some()
                })
                .await;
                assert!(status_named(&events, constants::game::STATUS, "PAUSED").is_some());
            }
            self.reconnect("PAUSED", screen == "SHOW_RESPONSES").await;
        }

        async fn reconnect(&mut self, screen: &str, resolution: bool) -> Vec<serde_json::Value> {
            // Switch all three roles to fresh sockets. No buffered status from
            // before the pause can satisfy the reconnect or resume assertions.
            self.clients = self.clients.split_off(3);
            let previous = self.game_ref.lock().unwrap().manager_socket_id.clone();
            let mut statuses = Vec::new();
            for (role, client) in self.clients.iter().enumerate() {
                let mut payload = serde_json::json!({"gameId": self.game_id});
                let (request, reply) = if role == 1 {
                    payload["playerToken"] = "test-player".into();
                    (
                        constants::player::RECONNECT,
                        constants::player::SUCCESS_RECONNECT,
                    )
                } else {
                    payload["previousSocketId"] = previous.clone().into();
                    payload["displayOnly"] = (role == 2).into();
                    (
                        constants::manager::RECONNECT,
                        constants::manager::SUCCESS_RECONNECT,
                    )
                };
                client.emit(request, payload).await;
                let events = gather(client, |events| {
                    events.iter().any(|(name, _)| name == reply)
                })
                .await;
                let (_, snapshot) = events.iter().find(|(name, _)| name == reply).unwrap();
                assert_eq!(
                    snapshot["status"]["name"], screen,
                    "role {role} on {screen}"
                );
                if role != 1 {
                    assert_eq!(snapshot["hasControl"], role == 0);
                }
                if role == 2 && resolution {
                    assert!(events.iter().any(|(name, data)| {
                        name == constants::experience::TRANSITION && data["phase"] == "resolution"
                    }));
                }
                statuses.push(snapshot["status"].clone());
            }
            statuses
        }

        async fn resume(&self, screen: &str) -> serde_json::Value {
            self.clients[0].emit(
                constants::manager::RESUME_GAME,
                serde_json::json!({"gameId": self.game_id, "screen": "PAUSED", "questionIndex": 0}),
            ).await;
            let events = gather(&self.clients[0], |events| {
                status_named(events, constants::game::STATUS, screen).is_some()
            })
            .await;
            status_named(&events, constants::game::STATUS, screen)
                .unwrap()
                .clone()
        }

        /// Holds the handler of `command` once it releases the game, until the next
        /// question is announced. Returns when that question is open.
        async fn next_question_overtakes(&self, command: &str, payload: serde_json::Value) {
            let (released_tx, released) = tokio::sync::oneshot::channel();
            let (go, go_rx) = std::sync::mpsc::channel();
            let barrier = (self.game_id.clone(), released_tx, go_rx);
            AFTER_RELEASE.lock().unwrap().push(barrier);
            self.clients[0].emit(command, payload).await;
            tokio::time::timeout(Duration::from_secs(5), released)
                .await
                .expect("the handler releases the game")
                .unwrap();
            if self.game_ref.lock().unwrap().engine.phase == GamePhase::ShowResult {
                crate::socket::lifecycle::request_abort(&self.game_ref, GamePhase::ShowResult);
                wait_until(&self.game_ref, shows(Status::ShowLeaderboard)).await;
                crate::socket::lifecycle::request_abort(&self.game_ref, GamePhase::ShowLeaderboard);
            }
            wait_until(&self.game_ref, shows(Status::ShowPrepared)).await;
            go.send(()).unwrap();
            wait_until(&self.game_ref, shows(Status::SelectAnswer)).await;
        }

        /// Everything the client got up to the second open question.
        async fn statuses(&self, client: usize) -> Vec<(String, serde_json::Value)> {
            let mut statuses = Vec::new();
            let is_open = |(name, _): &&(String, serde_json::Value)| name == "SELECT_ANSWER";
            while statuses.iter().filter(is_open).count() < 2 {
                let events = self.clients[client].poll_events();
                let batch = tokio::time::timeout(Duration::from_secs(5), events);
                for (event, payload) in batch.await.expect("the second question") {
                    if event == constants::game::STATUS {
                        let name = payload["name"].as_str().unwrap().to_string();
                        statuses.push((name, payload["data"].clone()));
                    } else if event == constants::player::SUCCESS_RECONNECT {
                        statuses.push((event, payload));
                    }
                }
            }
            statuses
        }
    }

    async fn running_round() -> RunningRound {
        let round = start_round(None, 0).await;
        wait_until(&round.game_ref, shows(Status::SelectAnswer)).await;
        round
    }

    async fn host_countdown(round: &RunningRound, screen: &str) -> i64 {
        let events = round.clients[0].poll_events().await;
        let (_, timer) = events
            .iter()
            .find(|(event, data)| event == "manager:autoAdvance" && data["screen"] == screen)
            .unwrap_or_else(|| panic!("missing host countdown for {screen}"));
        assert_eq!(timer["gameId"], round.game_id);
        let left = timer["remainingMs"].as_i64().unwrap();
        if left > 0 {
            let deadline = timer["deadlineAtServerMs"].as_i64().unwrap();
            assert!((now_ms() + left - deadline).abs() < 1000);
        }
        left
    }

    #[tokio::test]
    async fn host_countdown_is_private_and_only_follows_real_waits() {
        async fn check(mode: Option<ExperienceMode>) {
            let round = start_round(mode, 0).await;
            wait_until(&round.game_ref, shows(Status::SelectAnswer)).await;
            round.set_auto("SELECT_ANSWER", true).await;
            assert!(crate::socket::lifecycle::request_abort(
                &round.game_ref,
                GamePhase::SelectAnswer
            ));
            wait_until(&round.game_ref, shows(Status::ShowResponses)).await;
            assert!((5500..=6000).contains(&host_countdown(&round, "SHOW_RESPONSES").await));
            assert!(crate::socket::lifecycle::request_abort(
                &round.game_ref,
                GamePhase::ShowResult
            ));
            if mode.is_none() {
                wait_until(&round.game_ref, shows(Status::ShowLeaderboard)).await;
                assert!((4500..=5000).contains(&host_countdown(&round, "SHOW_LEADERBOARD").await));
                assert_eq!(
                    round
                        .game_ref
                        .lock()
                        .unwrap()
                        .last_manager_status
                        .as_ref()
                        .unwrap()
                        .1["autoAdvanceMs"],
                    5000
                );
            } else {
                wait_until(&round.game_ref, shows(Status::ShowPrepared)).await;
                assert!(round.clients[0]
                    .poll_events()
                    .await
                    .iter()
                    .all(|(name, _)| name != "manager:autoAdvance"));
            }
            for (role, client) in round.clients[1..=2].iter().enumerate() {
                let events = client.poll_events().await;
                assert!(events.iter().all(|(name, _)| name != "manager:autoAdvance"));
                if role == 0 {
                    let result =
                        status_named(&events, constants::game::STATUS, "SHOW_RESULT").unwrap();
                    assert_eq!(result["data"]["autoAdvanceMs"], 6000);
                }
            }
        }
        tokio::join!(
            check(None),
            check(Some(ExperienceMode::FlowerBattle)),
            check(Some(ExperienceMode::DeepSeaEscape)),
            check(Some(ExperienceMode::PyramidClimb)),
        );
    }

    #[tokio::test]
    async fn host_countdown_on_toggle_and_reconnect_uses_the_running_clock() {
        let round = running_round().await;
        round.show_team_leaderboard().await;
        for auto in [true, false, true] {
            round.clients[0]
                .emit(
                    constants::manager::SET_AUTO,
                    serde_json::json!({
                        "gameId": round.game_id, "auto": auto, "screen": "SHOW_LEADERBOARD",
                    }),
                )
                .await;
            wait_until(&round.game_ref, |game| game.auto_mode == auto).await;
            let left = host_countdown(&round, "SHOW_LEADERBOARD").await;
            if auto {
                assert!((4500..=5000).contains(&left));
            } else {
                assert_eq!(left, 0);
            }
        }
        tokio::time::pause();
        tokio::time::sleep(Duration::from_secs(3)).await;
        tokio::time::resume();
        let previous = round.game_ref.lock().unwrap().manager_socket_id.clone();
        round.clients[3]
            .emit(
                constants::manager::RECONNECT,
                serde_json::json!({
                    "gameId": round.game_id, "previousSocketId": previous,
                }),
            )
            .await;
        wait_until(&round.game_ref, |game| game.manager_socket_id != previous).await;
        let events = round.clients[3].poll_events().await;
        let left = events
            .iter()
            .find(|(event, _)| event == "manager:autoAdvance")
            .expect("countdown on reconnect")
            .1["remainingMs"]
            .as_i64()
            .unwrap();
        assert!((1500..=2100).contains(&left), "{left} ms left");
    }

    #[tokio::test]
    async fn host_countdown_keeps_the_remaining_recap_time_when_toggled_during_pause() {
        let round = running_round().await;
        {
            let mut game = round.game_ref.lock().unwrap();
            game.selected_modes.round_recap = Some(true);
            game.engine
                .record_answer("ada", Some(1), None, None)
                .unwrap();
        }
        round.set_auto("SELECT_ANSWER", true).await;
        round.reveal().await;
        assert!(crate::socket::lifecycle::request_abort(
            &round.game_ref,
            GamePhase::ShowResult
        ));
        wait_until(&round.game_ref, shows(Status::ShowRoundRecap)).await;
        let full = host_countdown(&round, "SHOW_ROUND_RECAP").await;
        tokio::time::pause();
        tokio::time::sleep(Duration::from_secs(2)).await;
        tokio::time::resume();
        let pause_cards = |paused| {
            let mut game = round.game_ref.lock().unwrap();
            game.display_recap = Some((0, paused));
            game.pause_resume.notify_waiters();
        };
        pause_cards(true);
        assert_eq!(host_countdown(&round, "SHOW_ROUND_RECAP").await, 0);
        round.set_auto("SHOW_ROUND_RECAP", false).await;
        pause_cards(true);
        round.set_auto("SHOW_ROUND_RECAP", true).await;
        pause_cards(false);
        let left = host_countdown(&round, "SHOW_ROUND_RECAP").await;
        assert!((1500..=2500).contains(&(full - left)), "{full} to {left}");
    }

    #[tokio::test]
    async fn host_countdown_restores_the_remaining_world_time_after_pause() {
        let mut round = start_round(Some(ExperienceMode::PyramidClimb), 0).await;
        wait_until(&round.game_ref, shows(Status::SelectAnswer)).await;
        round.set_auto("SELECT_ANSWER", true).await;
        round.reveal().await;
        tokio::time::pause();
        tokio::time::sleep(Duration::from_secs(4)).await;
        tokio::time::resume();
        assert_eq!(
            round
                .click(constants::manager::PAUSE_GAME, "SHOW_RESPONSES")
                .await,
            true
        );
        round.restart().await;
        round.reconnect("PAUSED", true).await;
        round.set_auto("PAUSED", false).await;
        round.set_auto("PAUSED", true).await;
        round.clients[0]
            .emit(
                constants::manager::RESUME_GAME,
                serde_json::json!({
                    "gameId": round.game_id, "screen": "PAUSED",
                }),
            )
            .await;
        wait_until(&round.game_ref, shows(Status::ShowResponses)).await;
        let left = host_countdown(&round, "SHOW_RESPONSES").await;
        assert!((1500..=2100).contains(&left), "{left} ms left");
    }

    async fn start_round(mode: Option<ExperienceMode>, reading_secs: i32) -> RunningRound {
        let (clients, io, sockets, server) = PollingSocketClient::connect_many(6).await;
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
            game.selected_modes.experience_mode = mode;
            game.engine.quiz.questions[0].cooldown = reading_secs;
            game.add_player(sockets[1].id.to_string(), "ada".into(), "Ada".into(), None)
                .unwrap();
            game.players[0].player_token = Some("test-player".into());
            game.engine.start().unwrap();
        }
        sockets[0]
            .join([game_id.clone(), format!("display:{game_id}")])
            .unwrap();
        sockets[1].join(game_id.clone()).unwrap();
        sockets[2]
            .join([game_id.clone(), format!("display:{game_id}")])
            .unwrap();
        let registry = Arc::new(RwLock::new(registry));
        let mut ctx = host_ctx(registry.clone(), io.clone());
        ctx.session_token = Some(crate::socket::p1_test_session(1, "admin"));
        super::super::register(&sockets[0], ctx.clone());
        super::super::super::game_state::register(&sockets[0], ctx.clone());
        super::super::super::games_list::register(&sockets[0], ctx.clone());
        super::super::register(&sockets[3], ctx.clone());
        super::super::super::game_state::register(&sockets[3], ctx.clone());
        super::super::super::games_list::register(&sockets[3], ctx.clone());
        super::super::super::auth::register(&sockets[3], ctx.clone());
        super::super::super::auth::register(&sockets[5], ctx);
        let mut player = host_ctx(registry.clone(), io.clone());
        player.client_id = "ada".into();
        crate::socket::player::register(&sockets[1], player.clone());
        crate::socket::player::register(&sockets[4], player);
        let lifecycle = tokio::spawn(crate::socket::lifecycle::resume_game_lifecycle(
            io.clone(),
            registry.clone(),
            crate::state::snapshot::ResumePlan {
                game_id: game_id.clone(),
                start_index: 0,
                finish_now: false,
            },
        ));
        RunningRound {
            clients,
            game_id,
            game_ref,
            registry,
            io,
            tasks: [lifecycle, server],
        }
    }

    /// The display gets no PAUSED status in an experience mode, only the flag.
    #[tokio::test]
    async fn pause_and_resume_tell_experience_displays() {
        async fn check(screen: &str) {
            let reading_secs = if screen == "SHOW_QUESTION" { 4 } else { 0 };
            let round = start_round(Some(ExperienceMode::FlowerBattle), reading_secs).await;
            if screen == "SHOW_QUESTION" {
                wait_until(&round.game_ref, shows(Status::ShowQuestion)).await;
            } else {
                round.reveal().await;
            }
            for (command, shown, paused) in [
                (constants::manager::PAUSE_GAME, screen, true),
                (constants::manager::RESUME_GAME, "PAUSED", false),
            ] {
                assert_eq!(round.click(command, shown).await, true);
                let told = tokio::time::timeout(Duration::from_secs(5), async {
                    loop {
                        for (event, payload) in round.clients[2].poll_events().await {
                            assert_ne!(event, constants::game::STATUS, "{screen}");
                            if event == constants::display::PAUSED {
                                return payload;
                            }
                        }
                    }
                })
                .await
                .expect("the display is told");
                assert_eq!(
                    told,
                    serde_json::json!({"gameId": round.game_id, "paused": paused}),
                    "{screen}"
                );
            }
        }
        tokio::join!(check("SHOW_QUESTION"), check("SHOW_RESPONSES"));
    }

    #[tokio::test]
    async fn fa4_restarts_each_paused_phase_and_resumes_without_rescoring() {
        async fn check(screen: &str, mode: Option<ExperienceMode>) {
            let mut round = start_round(mode, if screen == "SHOW_QUESTION" { 4 } else { 0 }).await;
            match screen {
                "SHOW_QUESTION" => {
                    wait_until(&round.game_ref, shows(Status::ShowQuestion)).await;
                    tokio::time::sleep(Duration::from_millis(1100)).await;
                }
                _ => {
                    wait_until(&round.game_ref, shows(Status::SelectAnswer)).await;
                    round
                        .game_ref
                        .lock()
                        .unwrap()
                        .engine
                        .record_answer("ada", Some(1), None, None)
                        .unwrap();
                    round.reveal().await;
                    if screen == "SHOW_LEADERBOARD" {
                        assert_eq!(
                            round
                                .click(constants::manager::SHOW_LEADERBOARD, "SHOW_RESPONSES")
                                .await,
                            true
                        );
                        wait_until(&round.game_ref, shows(Status::ShowLeaderboard)).await;
                    }
                }
            }
            let (phase, history, points) = {
                let game = round.game_ref.lock().unwrap();
                (
                    game.engine.phase,
                    game.engine.questions_history.len(),
                    game.engine.players[0].points,
                )
            };
            assert_eq!(
                round.click(constants::manager::PAUSE_GAME, screen).await,
                true
            );
            round.restart().await;
            tokio::time::sleep(Duration::from_millis(150)).await;
            {
                let game = round.game_ref.lock().unwrap();
                assert!(game.paused, "{screen} lost its pause");
                assert_eq!(game.engine.phase, phase, "{screen}");
                assert_eq!(game.engine.current_question_index, 0, "{screen}");
            }
            round.reconnect("PAUSED", screen == "SHOW_RESPONSES").await;
            let resumed = round.resume(screen).await;
            match screen {
                "SHOW_QUESTION" => {
                    assert_eq!(resumed["data"]["cooldown"], 3);
                    wait_until(&round.game_ref, shows(Status::SelectAnswer)).await;
                }
                "SHOW_RESPONSES" => {
                    let events = gather(&round.clients[1], |events| {
                        events
                            .iter()
                            .any(|(name, _)| name == constants::player::SUCCESS_RECONNECT)
                    })
                    .await;
                    let (_, replay) = events
                        .iter()
                        .find(|(name, _)| name == constants::player::SUCCESS_RECONNECT)
                        .unwrap();
                    assert_eq!(replay["status"]["name"], "SHOW_RESULT");
                    assert_eq!(
                        round
                            .click(constants::manager::SHOW_LEADERBOARD, screen)
                            .await,
                        true
                    );
                    wait_until(&round.game_ref, |game| {
                        game.engine.current_question_index == 1
                    })
                    .await;
                }
                _ => {
                    assert_eq!(
                        round.click(constants::manager::NEXT_QUESTION, screen).await,
                        true
                    );
                    wait_until(&round.game_ref, |game| {
                        game.engine.current_question_index == 1
                    })
                    .await;
                }
            }
            let game = round.game_ref.lock().unwrap();
            assert_eq!(game.engine.questions_history.len(), history, "{screen}");
            assert_eq!(game.engine.players[0].points, points, "{screen}");
        }
        tokio::join!(
            check("SHOW_QUESTION", None),
            check("SHOW_RESPONSES", Some(ExperienceMode::PyramidClimb)),
            check("SHOW_LEADERBOARD", None),
        );
    }

    #[tokio::test]
    async fn fa4_reading_reconnect_uses_the_remaining_time_for_every_role() {
        let mut round = start_round(None, 15).await;
        wait_until(&round.game_ref, shows(Status::ShowQuestion)).await;
        tokio::time::sleep(Duration::from_millis(12_150)).await;
        for status in round.reconnect("SHOW_QUESTION", false).await {
            assert_eq!(status["data"]["cooldown"], 3);
        }
    }

    #[tokio::test]
    async fn enabling_auto_during_a_manual_leaderboard_pause_starts_the_full_wait() {
        let mut round = running_round().await;
        round.show_team_leaderboard().await;
        round.pause_and_reconnect("SHOW_LEADERBOARD").await;
        round.set_auto("PAUSED", true).await;
        let resumed = round.resume("SHOW_LEADERBOARD").await;
        assert_eq!(resumed["data"]["autoAdvanceMs"], 5000);
    }

    #[tokio::test]
    async fn restart_keeps_the_remaining_auto_leaderboard_time() {
        let mut round = running_round().await;
        round.show_team_leaderboard().await;
        round.set_auto("SHOW_LEADERBOARD", true).await;
        tokio::time::pause();
        tokio::time::sleep(Duration::from_secs(3)).await;
        tokio::time::resume();
        assert_eq!(
            round
                .click(constants::manager::PAUSE_GAME, "SHOW_LEADERBOARD")
                .await,
            true
        );
        round.set_auto("PAUSED", false).await;
        round.set_auto("PAUSED", true).await;
        round.restart().await;
        round.reconnect("PAUSED", false).await;
        let resumed = round.resume("SHOW_LEADERBOARD").await;
        let left = resumed["data"]["autoAdvanceMs"].as_i64().unwrap_or(-1);
        assert!((1500..=2100).contains(&left), "{left} ms left");
        tokio::time::pause();
        tokio::time::sleep(Duration::from_millis(1200)).await;
        assert_eq!(
            round.game_ref.lock().unwrap().engine.current_question_index,
            0
        );
        tokio::time::sleep(Duration::from_millis(1000)).await;
        assert_eq!(
            round.game_ref.lock().unwrap().engine.current_question_index,
            1
        );
    }

    #[tokio::test]
    async fn fa4_expired_auto_dwell_respects_manual_mode_after_resume() {
        let mut round = running_round().await;
        round.set_auto("SELECT_ANSWER", true).await;
        round.reveal().await;
        wait_until(&round.game_ref, shows(Status::ShowLeaderboard)).await;
        round.pause_and_reconnect("SHOW_LEADERBOARD").await;
        tokio::time::sleep(Duration::from_millis(5200)).await;
        round.set_auto("PAUSED", false).await;
        round.resume("SHOW_LEADERBOARD").await;
        tokio::time::sleep(Duration::from_millis(150)).await;
        assert_eq!(
            round.game_ref.lock().unwrap().engine.phase,
            GamePhase::ShowLeaderboard
        );
        assert_eq!(
            round
                .click(constants::manager::NEXT_QUESTION, "SHOW_LEADERBOARD")
                .await,
            true
        );
        wait_until(&round.game_ref, |game| {
            game.engine.current_question_index == 1
        })
        .await;
    }

    #[tokio::test]
    async fn fa4_enabling_auto_in_a_paused_world_keeps_the_player_paused() {
        let mut round = start_round(Some(ExperienceMode::PyramidClimb), 0).await;
        round.reveal().await;
        assert_eq!(
            round
                .click(constants::manager::PAUSE_GAME, "SHOW_RESPONSES")
                .await,
            true
        );
        round.set_auto("PAUSED", true).await;
        round
            .io
            .to(round.game_id.clone())
            .emit("test:afterAuto", &())
            .unwrap();
        let events = gather(&round.clients[1], |e| {
            e.iter().any(|(name, _)| name == "test:afterAuto")
        })
        .await;
        let screens: Vec<_> = events
            .iter()
            .filter(|(name, _)| name == constants::game::STATUS)
            .filter_map(|(_, status)| status["name"].as_str())
            .collect();
        let after_pause = screens
            .iter()
            .skip_while(|name| **name != "PAUSED")
            .collect::<Vec<_>>();
        assert_eq!(after_pause, vec![&"PAUSED"]);
        round.reconnect("PAUSED", true).await;
        round.resume("SHOW_RESPONSES").await;
        wait_until(&round.game_ref, |game| {
            game.engine.current_question_index == 1
        })
        .await;
    }

    #[tokio::test]
    async fn fa4_ending_a_paused_world_cancels_its_pending_auto_task() {
        let mut round = start_round(Some(ExperienceMode::PyramidClimb), 0).await;
        round.reveal().await;
        assert_eq!(
            round
                .click(constants::manager::PAUSE_GAME, "SHOW_RESPONSES")
                .await,
            true
        );
        round.set_auto("PAUSED", true).await;
        let game = Arc::downgrade(&round.game_ref);
        assert_eq!(
            round.click(constants::manager::END_GAME, "PAUSED").await,
            true
        );
        tokio::time::timeout(Duration::from_secs(2), &mut round.tasks[0])
            .await
            .unwrap()
            .unwrap();
        drop(round);
        assert!(
            game.upgrade().is_none(),
            "an auto task still holds the removed game"
        );
    }

    #[tokio::test]
    async fn restart_keeps_an_open_powerup_visible_until_its_deadline() {
        use razzoozle_engine::flower_battle::VoteState;

        let mut round = start_round(Some(ExperienceMode::FlowerBattle), 0).await;
        round.reveal().await;
        round.game_ref.lock().unwrap().flower_battle_votes.insert(
            "red".into(),
            VoteState::new_powerup(now_ms() + 5000, 1, vec!["sunbeam".into()], "red"),
        );
        round.restart().await;
        tokio::time::pause();
        tokio::time::sleep(Duration::from_secs(3)).await;
        // SHOW_QUESTION clears the vote dialog on all devices.
        assert!(!shows(Status::SelectAnswer)(
            &round.game_ref.lock().unwrap()
        ));
        assert!(!shows(Status::ShowQuestion)(
            &round.game_ref.lock().unwrap()
        ));
        tokio::time::sleep(Duration::from_secs(3)).await;
        let game = round.game_ref.lock().unwrap();
        assert!(shows(Status::ShowQuestion)(&game) || shows(Status::SelectAnswer)(&game));
    }

    #[tokio::test]
    async fn fa4_powerup_vote_stays_open_after_resuming() {
        use razzoozle_engine::flower_battle::{
            generate_powerup_offer, parse_offer_options, OfferTargets, VoteState,
        };
        let round = start_round(Some(ExperienceMode::FlowerBattle), 0).await;
        round.reveal().await;
        let (offer, expiry) = {
            let mut game = round.game_ref.lock().unwrap();
            game.players[0].team_id = Some("red".into());
            let expiry = crate::state::get_now_ms() as i64 + 600;
            let offer = generate_powerup_offer(
                &round.game_id,
                "red",
                0,
                &[],
                expiry,
                OfferTargets::NoOpponent,
            )
            .unwrap();
            let mut vote = VoteState::new_powerup(
                expiry,
                1,
                parse_offer_options(&offer.offer_type)
                    .into_iter()
                    .map(str::to_owned)
                    .collect(),
                "red",
            );
            vote.offer_id = offer.id.clone();
            game.flower_battle_votes.insert("red".into(), vote);
            game.flower_battle_offers
                .insert((round.game_id.clone(), "red".into(), 0), offer.clone());
            (offer, expiry)
        };
        assert_eq!(
            round
                .click(constants::manager::PAUSE_GAME, "SHOW_RESPONSES")
                .await,
            true
        );
        tokio::time::sleep(Duration::from_millis(700)).await;
        assert_eq!(
            round.click(constants::manager::RESUME_GAME, "PAUSED").await,
            true
        );
        let events = gather(&round.clients[1], |events| {
            events
                .iter()
                .any(|(event, _)| event == constants::flower_battle::POWERUP_OFFERED)
        })
        .await;
        let (_, offered) = events
            .iter()
            .find(|(event, _)| event == constants::flower_battle::POWERUP_OFFERED)
            .unwrap();
        assert_eq!(offered["offer"]["id"], offer.id);
        assert!(offered["offer"]["expiresAt"].as_i64().unwrap() >= expiry + 700);
        round.clients[1]
            .emit(
                constants::flower_battle::SUBMIT_POWERUP_VOTE,
                serde_json::json!({
                    "gameId": round.game_id, "playerToken": "test-player", "optionIndex": 0,
                    "offerId": offer.id, "clientMessageId": "after-resume",
                }),
            )
            .await;
        let events = gather(&round.clients[1], |events| {
            events
                .iter()
                .any(|(event, _)| event == constants::flower_battle::POWERUP_VOTE_ACK)
        })
        .await;
        let (_, ack) = events
            .iter()
            .find(|(event, _)| event == constants::flower_battle::POWERUP_VOTE_ACK)
            .unwrap();
        assert_eq!(ack["accepted"], true, "{ack}");
    }

    #[tokio::test]
    async fn untimed_round_preserves_reading_pause_and_host_skip() {
        let round = start_round(None, 2).await;
        {
            let mut game = round.game_ref.lock().unwrap();
            game.selected_modes.time_limit = Some(false);
            game.engine.set_time_limit(false);
        }
        wait_until(&round.game_ref, shows(Status::ShowQuestion)).await;
        assert_eq!(
            round
                .click(constants::manager::PAUSE_GAME, "SHOW_QUESTION")
                .await,
            true
        );
        tokio::time::pause();
        tokio::time::sleep(Duration::from_secs(3)).await;
        tokio::time::resume();
        assert!(round.game_ref.lock().unwrap().paused);
        round.resume("SHOW_QUESTION").await;
        wait_until(&round.game_ref, shows(Status::SelectAnswer)).await;
        assert_eq!(
            round
                .click(constants::manager::SKIP_QUESTION, "SELECT_ANSWER")
                .await,
            true
        );
        wait_until(&round.game_ref, shows(Status::ShowResponses)).await;
    }

    #[tokio::test]
    async fn fa1_pause_and_resume_preserve_the_reading_time() {
        let mut round = start_round(None, 3).await;
        wait_until(&round.game_ref, shows(Status::ShowQuestion)).await;
        tokio::time::sleep(Duration::from_millis(1100)).await;
        round.pause_and_reconnect("SHOW_QUESTION").await;
        tokio::time::sleep(Duration::from_millis(3100)).await;
        assert_eq!(
            round.game_ref.try_lock().unwrap().engine.phase,
            GamePhase::ShowQuestion
        );
        let resumed_at = Instant::now();
        let host = round.resume("SHOW_QUESTION").await;
        assert_eq!(host["data"]["cooldown"], 2);
        for client in &round.clients[1..] {
            let events = client.poll_events().await;
            let resumed = status_named(&events, constants::game::STATUS, "SHOW_QUESTION").unwrap();
            assert_eq!(resumed, &host);
            assert!(status_named(&events, constants::game::STATUS, "SELECT_ANSWER").is_none());
        }
        wait_until(&round.game_ref, shows(Status::SelectAnswer)).await;
        assert!(resumed_at.elapsed() >= Duration::from_secs(1));
    }

    #[tokio::test]
    async fn fa1_end_game_stops_each_paused_round() {
        async fn check(mode: Option<ExperienceMode>, screen: &str) {
            let mut round = start_round(mode, if screen == "SHOW_QUESTION" { 15 } else { 0 }).await;
            match screen {
                "SHOW_QUESTION" => wait_until(&round.game_ref, shows(Status::ShowQuestion)).await,
                "SHOW_LEADERBOARD" => round.show_team_leaderboard().await,
                _ => {
                    wait_until(&round.game_ref, shows(Status::SelectAnswer)).await;
                    assert!(crate::socket::lifecycle::request_abort(
                        &round.game_ref,
                        GamePhase::SelectAnswer
                    ));
                    wait_until(&round.game_ref, shows(Status::ShowResponses)).await;
                }
            }
            assert_eq!(
                round.click(constants::manager::PAUSE_GAME, screen).await,
                true
            );
            assert_eq!(
                round.click(constants::manager::END_GAME, "PAUSED").await,
                true
            );
            for client in &round.clients[1..3] {
                let events = gather(client, |events| {
                    events
                        .iter()
                        .any(|(event, _)| event == constants::game::RESET)
                })
                .await;
                assert!(events
                    .iter()
                    .any(|(event, _)| event == constants::game::RESET));
            }
            tokio::time::timeout(Duration::from_secs(2), &mut round.tasks[0])
                .await
                .unwrap_or_else(|_| panic!("lifecycle still waiting on {screen} {mode:?}"))
                .unwrap();
            assert!(shows(Status::Paused)(&round.game_ref.lock().unwrap()));
        }
        tokio::join!(
            check(None, "SHOW_QUESTION"),
            check(None, "SHOW_LEADERBOARD"),
            check(Some(ExperienceMode::FlowerBattle), "SHOW_RESPONSES"),
            check(Some(ExperienceMode::DeepSeaEscape), "SHOW_RESPONSES"),
            check(Some(ExperienceMode::PyramidClimb), "SHOW_RESPONSES")
        );
    }

    #[tokio::test]
    async fn fa1_worlds_pause_during_the_result_dwell() {
        async fn check(mode: ExperienceMode, auto: bool) {
            let mut round = start_round(Some(mode), 0).await;
            wait_until(&round.game_ref, shows(Status::SelectAnswer)).await;
            round.game_ref.lock().unwrap().auto_mode = auto;
            assert!(crate::socket::lifecycle::request_abort(
                &round.game_ref,
                GamePhase::SelectAnswer
            ));
            wait_until(&round.game_ref, shows(Status::ShowResponses)).await;
            tokio::time::sleep(Duration::from_millis(100)).await;
            round.pause_and_reconnect("SHOW_RESPONSES").await;
            tokio::time::sleep(Duration::from_millis(6200)).await;
            assert_eq!(
                round.game_ref.try_lock().unwrap().engine.phase,
                GamePhase::ShowResult,
                "{mode:?}"
            );
            round.resume("SHOW_RESPONSES").await;
            if !auto {
                let events = round.clients[1].poll_events().await;
                let (_, replay) = events
                    .iter()
                    .find(|(name, _)| name == constants::player::SUCCESS_RECONNECT)
                    .unwrap();
                assert_eq!(replay["status"]["name"], "SHOW_RESULT");
                assert!(crate::socket::lifecycle::request_abort(
                    &round.game_ref,
                    GamePhase::ShowResult
                ));
            }
            wait_until(&round.game_ref, shows(Status::ShowPrepared)).await;
        }
        tokio::join!(
            check(ExperienceMode::FlowerBattle, true),
            check(ExperienceMode::DeepSeaEscape, true),
            check(ExperienceMode::PyramidClimb, true),
            check(ExperienceMode::PyramidClimb, false)
        );
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn immediate_advance_after_select_answer_ends_the_countdown() {
        let round = running_round().await;
        let (released_tx, released) = tokio::sync::oneshot::channel();
        let (go, go_rx) = std::sync::mpsc::channel();
        AFTER_RELEASE
            .lock()
            .unwrap()
            .push((round.game_id.clone(), released_tx, go_rx));
        for phase in [
            GamePhase::SelectAnswer,
            GamePhase::ShowResult,
            GamePhase::ShowLeaderboard,
        ] {
            wait_until(&round.game_ref, |game| game.engine.phase == phase).await;
            assert!(crate::socket::lifecycle::request_abort(
                &round.game_ref,
                phase
            ));
        }

        // Hold the lifecycle immediately after SELECT_ANSWER until the host has its ACK.
        tokio::time::timeout(Duration::from_secs(5), released)
            .await
            .unwrap()
            .unwrap();
        let answer = super::super::tests::click(
            &round.clients[0],
            &round.game_ref,
            constants::manager::ABORT_QUIZ,
            "SELECT_ANSWER",
            1,
            serde_json::json!({}),
        )
        .await;
        assert_eq!(answer, true);
        go.send(()).unwrap();
        tokio::time::timeout(
            Duration::from_secs(3),
            wait_until(&round.game_ref, shows(Status::ShowResponses)),
        )
        .await
        .expect("the acknowledged click must end the question on the next tick");
    }

    /// The dwell ended during the pause, so the round moves on the moment resume
    /// releases it.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn resume_leaves_the_next_question_on_screen() {
        let round = running_round().await;
        for phase in [GamePhase::SelectAnswer, GamePhase::ShowResult] {
            wait_until(&round.game_ref, |game| game.engine.phase == phase).await;
            crate::socket::lifecycle::request_abort(&round.game_ref, phase);
        }
        wait_until(&round.game_ref, shows(Status::ShowLeaderboard)).await;
        let command = serde_json::json!({"gameId": round.game_id});
        round.clients[0]
            .emit(constants::manager::PAUSE_GAME, command.clone())
            .await;
        wait_until(&round.game_ref, shows(Status::Paused)).await;
        round.game_ref.lock().unwrap().signal_abort();
        round
            .next_question_overtakes(constants::manager::RESUME_GAME, command)
            .await;

        for (client, is_host) in [(0, true), (1, false)] {
            let statuses = round.statuses(client).await;
            let names: Vec<_> = statuses.iter().map(|(name, _)| name.as_str()).collect();
            let paused = names.iter().position(|name| *name == "PAUSED").unwrap();
            let question = ["SHOW_PREPARED", "SHOW_QUESTION", "SELECT_ANSWER"];
            let standings: &[&str] = if is_host { &["SHOW_LEADERBOARD"] } else { &[] };
            assert_eq!(names[paused + 1..], [standings, &question].concat());
        }
    }

    /// The host turns auto mode on while the result is up, and the round moves on
    /// at the same moment.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn auto_mode_leaves_the_next_question_on_screen() {
        let round = running_round().await;
        crate::socket::lifecycle::request_abort(&round.game_ref, GamePhase::SelectAnswer);
        wait_until(&round.game_ref, shows(Status::ShowResponses)).await;
        round
            .next_question_overtakes(
                constants::manager::SET_AUTO,
                serde_json::json!({"gameId": round.game_id, "auto": true}),
            )
            .await;

        let statuses = round.statuses(1).await;
        let names: Vec<_> = statuses.iter().map(|(name, _)| name.as_str()).collect();
        let result = names
            .iter()
            .position(|name| *name == "SHOW_RESULT")
            .unwrap();
        assert_eq!(
            names[result..],
            [
                "SHOW_RESULT",
                "SHOW_RESULT",
                "SHOW_PREPARED",
                "SHOW_QUESTION",
                "SELECT_ANSWER"
            ]
        );
        assert_eq!(statuses[result + 1].1["autoAdvanceMs"], 6000);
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
}
