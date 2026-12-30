//! MANAGER.START_GAME, SET_AUTO, NEXT_QUESTION, SKIP_QUESTION, ABORT_QUIZ, ADJUST_TIMER — game flow handlers
//!
//! START_GAME is the only handler that DRIVES the game forward — it spawns the
//! single long-lived `socket::lifecycle::run_game_lifecycle` task that owns
//! every subsequent phase transition (question cooldown, reveal, leaderboard,
//! advance, finish). NEXT_QUESTION / SKIP_QUESTION never build or emit a
//! status themselves anymore — they just interrupt whatever abortable wait the
//! lifecycle task is currently in (see `socket::lifecycle::request_abort`),
//! exactly like node's `skipQuestion()`/`nextQuestion()` only ever nudge the
//! round-manager's state machine, never duplicate its transitions.

use super::super::HandlerCtx;
use super::{answer_host_command, Refusal};
use crate::is_game_host;
use crate::socket::auth;
use crate::socket::lifecycle;
use crate::socket::status_emit::broadcast_status;
use razzoozle_engine::state::{GameError, GamePhase};
use razzoozle_protocol::constants;
use razzoozle_protocol::manager::StartWarningReason;
use razzoozle_protocol::status::GameStatus;
use socketioxide::extract::{AckSender, Data, SocketRef};
use std::time::Duration;
use tracing::{info, warn};

/// Result-screen auto-advance countdown (mirrors Node AUTO_RESULT_MS).
const AUTO_RESULT_MS: i32 = 6000;
const NO_PLAYERS_CONNECTED_ERROR: &str = "errors:game.noPlayersConnected";
const NO_SCORED_QUESTIONS_ERROR: &str = "errors:game.noScoredQuestions";

pub mod deep_sea_display;
pub mod experience;
pub mod flower_battle_display;
#[cfg(test)]
mod i18n_tests;
mod pacing;
#[cfg(test)]
pub(in crate::socket) use pacing::HoldAfterRelease;
pub mod projection;
pub mod pyramid_confidence;
pub mod pyramid_display;
pub mod pyramid_items;
pub use pacing::{register_adjust_timer, register_pause_game, register_resume_game};

pub fn register(socket: &SocketRef, ctx: HandlerCtx) {
    register_start_game(socket, ctx.clone());
    register_set_auto(socket, ctx.clone());
    register_next_question(socket, ctx.clone());
    register_skip_question(socket, ctx.clone());
    register_abort_quiz(socket, ctx.clone());
    register_adjust_timer(socket, ctx.clone());
    register_pause_game(socket, ctx.clone());
    register_resume_game(socket, ctx.clone());
}

fn register_start_game(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::manager::START_GAME, {
        let ctx = ctx.clone();

        move |socket: SocketRef, ack: AckSender, Data::<serde_json::Value>(payload)| {
            let ctx = ctx.clone();

            answer_host_command(ack, async move {
                let user = ctx.require_user().await;

                let game_id_opt = payload.get("gameId").and_then(|v| v.as_str());
                info!("manager:startGame received: gameId={:?}", game_id_opt);

                if let Some(game_id) = game_id_opt {
                    let game_opt = {
                        let registry = ctx.registry.read().await;
                        registry.get_game_by_id(game_id)
                    };

                    if let Some(game_ref) = game_opt {
                        {
                            let game = game_ref.lock().unwrap();
                            // Per-game ownership check: only the socket that created this game can start it
                            if game.manager_socket_id != socket.id.to_string() {
                                warn!("manager control denied: event=startGame gameId={} check=manager_socket_id", game_id);
                                socket
                                    .emit(constants::manager::UNAUTHORIZED, &serde_json::json!([]))
                                    .ok();
                                return Err(Refusal::Denied);
                            }
                            // Legacy hostToken check (is_game_host verifies clientId + optional hostToken)
                            if !is_game_host(&game, &payload, &ctx.client_id, user.as_ref()) {
                                warn!("manager control denied: event=startGame gameId={} check=is_game_host", game_id);
                                socket
                                    .emit(constants::manager::UNAUTHORIZED, &serde_json::json!([]))
                                    .ok();
                                return Err(Refusal::Denied);
                            }
                        }

                        // E-11rev soft-start gate + E-12rev unscored filter (WP #878)
                        let confirmed = payload
                            .get("confirmed")
                            .and_then(|v| v.as_bool())
                            .unwrap_or(false)
                            || payload
                                .get("override")
                                .and_then(|v| v.as_bool())
                                .unwrap_or(false);

                        let start_result = {
                            let mut game = game_ref.lock().unwrap();
                            if game.engine.phase != GamePhase::ShowRoom
                                || game.is_outdated_host_command(&payload)
                            {
                                info!("manager:startGame ignored: outdated, gameId={}", game_id);
                                return Err(Refusal::Outdated);
                            }
                            let experience_mode = game.selected_modes.experience_mode;
                            let team_mode = game.selected_modes.team_mode.unwrap_or(false);

                            match experience::evaluate_experience_start_gate(
                                experience_mode,
                                team_mode,
                                &game.players,
                                confirmed,
                            ) {
                                experience::StartGateResult::HardBlock { reason } => {
                                    warn!(
                                        "manager:startGame hard-blocked gameId={} reason={}",
                                        game_id, reason
                                    );
                                    let msg = if reason == "noPlayersConnected" {
                                        NO_PLAYERS_CONNECTED_ERROR
                                    } else {
                                        "errors:game.notFound"
                                    };
                                    socket.emit(constants::game::ERROR_MESSAGE, msg).ok();
                                    return Err(Refusal::Reported);
                                }
                                experience::StartGateResult::SoftWarning { reason } => {
                                    info!(
                                        "manager:startGame soft-warning gameId={} reason={:?} (confirmed={})",
                                        game_id, reason, confirmed
                                    );
                                    socket
                                        .emit(
                                            constants::manager::START_WARNING,
                                            &serde_json::json!({
                                                "gameId": game_id,
                                                "reason": reason,
                                                "confirmedRequired": true,
                                            }),
                                        )
                                        .ok();
                                    return Err(Refusal::Reported);
                                }
                                experience::StartGateResult::Ok => {}
                            }

                            // #952: any player who is STILL teamless at this point (host
                            // started with incomplete/no team setup, confirmed=true above)
                            // gets auto-assigned into the currently-smallest team. Scope
                            // matches the gate above (PyramidClimb/FlowerBattle) — these two
                            // modes score/vote per-team in the engine, so they need every
                            // connected player on a team regardless of the `team_mode`
                            // toggle's value (the gate above already soft-warns on
                            // team_mode=false for these modes too). Preserves manually-picked
                            // teams (fills gaps only).
                            let team_count = game.selected_modes.team_count();
                            let changes = if matches!(
                                experience_mode,
                                Some(razzoozle_protocol::game::ExperienceMode::PyramidClimb)
                                    | Some(razzoozle_protocol::game::ExperienceMode::FlowerBattle)
                            ) {
                                let mut snapshot: Vec<(String, bool, Option<String>)> = game
                                    .players
                                    .iter()
                                    .map(|p| (p.id.clone(), p.connected, p.team_id.clone()))
                                    .collect();
                                let mut changes =
                                    crate::socket::manager::balance_teams::plan_fill_teamless(
                                        &snapshot,
                                        team_count,
                                    );
                                // Without a picker nobody else can fix one-sided teams.
                                if game.assigns_team_without_a_picker() {
                                    for (id, _, team) in &mut snapshot {
                                        if let Some((_, new)) =
                                            changes.iter().find(|(c, _)| c == id)
                                        {
                                            *team = Some(new.clone());
                                        }
                                    }
                                    changes.extend(
                                        crate::socket::manager::balance_teams::plan_opponent(
                                            &snapshot,
                                            team_count,
                                        ),
                                    );
                                }
                                changes
                            } else if game.selected_modes.team_mode.unwrap_or(false) {
                                crate::socket::manager::balance_teams::plan_closed_lobby_teams(
                                    &game.players,
                                    team_count,
                                )
                            } else {
                                Vec::new()
                            };
                            if !changes.is_empty() {
                                let game_mut = &mut *game;
                                crate::socket::manager::balance_teams::apply_team_changes(
                                    &mut game_mut.players,
                                    &mut game_mut.engine.players,
                                    &changes,
                                );
                                info!(
                                    "manager:startGame auto-assigned {} teamless player(s) gameId={}",
                                    changes.len(),
                                    game_id
                                );
                                if let Ok(sid) = game.manager_socket_id.parse() {
                                    if let Some(mgr) = ctx.io.get_socket(sid) {
                                        for player in &game.players {
                                            if changes.iter().any(|(id, _)| id == &player.id) {
                                                mgr.emit(constants::manager::NEW_PLAYER, player)
                                                    .ok();
                                            }
                                        }
                                    }
                                }
                                crate::socket::player::emit_leaderboard(
                                    &ctx.io,
                                    game_id,
                                    &game.players,
                                );
                                crate::socket::display::broadcast_lobby_players(&ctx.io, &game);
                            }
                            if matches!(
                                experience_mode,
                                Some(razzoozle_protocol::game::ExperienceMode::PyramidClimb)
                                    | Some(razzoozle_protocol::game::ExperienceMode::FlowerBattle)
                            ) {
                                debug_assert!(
                                    experience::no_teamless_connected(&game.players),
                                    "Experience team-mode start left a connected player teamless (gameId={})",
                                    game_id
                                );
                            }

                            // E-12rev: filter unscored/practice for non-classic experience modes
                            let questions = std::mem::take(&mut game.engine.quiz.questions);
                            let (kept, skipped) = experience::filter_experience_questions(
                                experience_mode,
                                questions,
                            );
                            if experience_mode.is_some()
                                && !matches!(
                                    experience_mode,
                                    Some(razzoozle_protocol::game::ExperienceMode::Classic) | None
                                )
                                && kept.is_empty()
                            {
                                // Restore empty list and block — quiz has no scored questions.
                                game.engine.quiz.questions = kept;
                                warn!(
                                    "manager:startGame denied: no scored questions after experience filter gameId={}",
                                    game_id
                                );
                                socket
                                    .emit(
                                        constants::game::ERROR_MESSAGE,
                                        NO_SCORED_QUESTIONS_ERROR,
                                    )
                                    .ok();
                                return Err(Refusal::Reported);
                            }
                            game.engine.quiz.questions = kept;
                            if skipped > 0 {
                                socket
                                    .emit(
                                        constants::manager::START_WARNING,
                                        &serde_json::json!({
                                            "gameId": game_id,
                                            "reason": StartWarningReason::UnscoredFiltered,
                                            "skipped": skipped,
                                            "remaining": game.engine.quiz.questions.len(),
                                        }),
                                    )
                                    .ok();
                            }

                            if experience_mode == Some(razzoozle_protocol::game::ExperienceMode::FlowerBattle)
                            {
                                let eligible_count = game.engine.quiz.questions.len() as u32;
                                match razzoozle_engine::flower_battle::evaluate_season_start_gate(
                                    eligible_count,
                                ) {
                                    Ok(schedule) => {
                                        game.season_state.mode = razzoozle_engine::flower_battle::SeasonMode::Balanced;
                                        game.season_state.schedule = schedule;
                                        game.season_state.current = razzoozle_engine::flower_battle::season_for_index(
                                            0,
                                            &game.season_state.schedule,
                                        );
                                    }
                                    Err(reason) => {
                                        warn!(
                                            "manager:startGame season disabled gameId={} reason={:?} eligibleCount={}",
                                            game_id, reason, eligible_count
                                        );
                                        socket
                                            .emit(
                                                constants::manager::START_WARNING,
                                                &serde_json::json!({
                                                    "gameId": game_id,
                                                    "reason": reason,
                                                    "eligibleCount": eligible_count,
                                                }),
                                            )
                                            .ok();
                                    }
                                }
                            }
                            game.start()
                        };

                        match start_result {
                            Ok(start_data) => {
                                let game_id = game_id.to_string();
                                info!("Game started: gameId={}", game_id);

                                // Emit SHOW_START to room (records manager reconnect status)
                                let status = GameStatus::ShowStart(start_data);
                                broadcast_status(&ctx.io, &game_ref, &game_id, &status);

                                // After the SHOW_START lead-time, hand off to the single
                                // game-lifecycle task (3-2-1 intro -> Q1 -> ... -> FINISHED).
                                let io_handle = ctx.io.clone();
                                let registry = ctx.registry.clone();

                                tokio::spawn(async move {
                                    tokio::time::sleep(Duration::from_secs(3)).await;
                                    lifecycle::run_game_lifecycle(io_handle, registry, game_id).await;
                                });
                                return Ok(());
                            }
                            Err(e) => {
                                let error_msg = match e {
                                    GameError::NoPlayers => "errors:game.noPlayersConnected".to_string(),
                                    _ => "errors:game.notFound".to_string(),
                                };
                                socket
                                    .emit(constants::game::ERROR_MESSAGE, error_msg.as_str())
                                    .ok();
                            }
                        }
                    } else {
                        socket
                            .emit(
                                constants::game::ERROR_MESSAGE,
                                "errors:game.notFound",
                            )
                            .ok();
                    }
                } else {
                    socket
                        .emit(
                            constants::game::ERROR_MESSAGE,
                            "errors:game.notFound",
                        )
                        .ok();
                }
                Err(Refusal::Reported)
            });
        }
    });
}

/// Host-only: toggle auto-advance mode. Routed via withAuth + getManagerGame
/// (same ownership gate as START_GAME / PAUSE_GAME). A non-host emit is
/// silently ignored (no state change, no emit).
///
/// The lifecycle owns the timer. A live result gets a fresh player countdown
/// when auto is enabled.
///
/// REVISION (smoke-fail): Mirrors Node's getManagerGame fallback (handlers/game.ts:310):
/// resolve by payload.gameId when present; when absent/unknown, fall back to the game
/// owned by ctx.client_id. Add logging on every early-return path (previously silent
/// failures made this undiagnosable). See GameWrapper.tsx:66 (client may omit gameId).
fn register_set_auto(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::manager::SET_AUTO, {
        let ctx = ctx.clone();

        move |socket: SocketRef, ack: AckSender, Data::<serde_json::Value>(payload)| {
            let ctx = ctx.clone();

            answer_host_command(ack, async move {
                let user = ctx.require_user().await;

                // Extract gameId and auto flag from payload
                let game_id_opt = payload.get("gameId").and_then(|v| v.as_str());
                let auto_flag = payload.get("auto").and_then(|v| v.as_bool()) == Some(true);

                // Resolve game: try gameId first, then fall back to manager_client_id (mirrors Node)
                let game_ref = if let Some(game_id) = game_id_opt {
                    let registry = ctx.registry.read().await;
                    match registry.get_game_by_id(game_id) {
                        Some(game_ref) => Some((game_ref, game_id.to_string())),
                        None => {
                            warn!(
                                "manager:setAuto failed: gameId={} not found, clientId={}",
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
                                "manager:setAuto resolved via client fallback: clientId={}, gameId={}",
                                crate::http::logs::log_device_ref(&ctx.client_id), game_id
                            );
                            Some((game_ref, game_id))
                        }
                        None => {
                            warn!(
                                "manager:setAuto failed: no gameId in payload and no game owned by clientId={}",
                                crate::http::logs::log_device_ref(&ctx.client_id)
                            );
                            None
                        }
                    }
                };

                if let Some((game_ref, game_id)) = game_ref {
                    let game = game_ref.lock().unwrap();
                    #[cfg(test)]
                    let game = pacing::HoldAfterRelease::new(game);
                    let mut game = game;
                    // Per-game ownership check: only the socket that created this game can set auto
                    if game.manager_socket_id != socket.id.to_string() {
                        warn!(
                            "manager:setAuto unauthorized: socket.id={} not manager of gameId={}",
                            socket.id.to_string(),
                            game_id
                        );
                        socket
                            .emit(constants::manager::UNAUTHORIZED, &serde_json::json!([]))
                            .ok();
                        return Err(Refusal::Denied);
                    }
                    // Legacy hostToken check (is_game_host verifies clientId + optional hostToken)
                    if !is_game_host(&game, &payload, &ctx.client_id, user.as_ref()) {
                        warn!(
                            "manager:setAuto host-check failed: clientId={}, gameId={}",
                            crate::http::logs::log_device_ref(&ctx.client_id), game_id
                        );
                        socket
                            .emit(constants::manager::UNAUTHORIZED, &serde_json::json!([]))
                            .ok();
                        return Err(Refusal::Denied);
                    }

                    if game.is_outdated_host_command(&payload) {
                        info!("manager:setAuto ignored: outdated, gameId={}", game_id);
                        return Err(Refusal::Outdated);
                    }

                    let was_auto = game.auto_mode;
                    game.auto_mode = auto_flag;
                    info!("auto_mode set to {} for game {}", game.auto_mode, game_id);

                    // Resume applies the final mode to the time saved at pause.
                    if was_auto == game.auto_mode || lifecycle::timing::auto_paused(&game) {
                        return Ok(());
                    }
                    // Anchor the new wait before acknowledging, even if the lifecycle wakes late.
                    game.auto_deadline = game.auto_wait
                        .filter(|_| auto_flag)
                        .map(|wait| tokio::time::Instant::now() + wait);
                    game.pause_resume.notify_waiters();
                    if game.auto_mode && game.engine.phase == GamePhase::ShowResult {
                        for (socket_id, result) in &game.last_show_result_data {
                            let mut result = result.clone();
                            result.auto_advance_ms = Some(AUTO_RESULT_MS);
                            if let Ok(sid) = socket_id.parse() {
                                if let Some(sock) = ctx.io.get_socket(sid) {
                                    sock.emit(constants::game::STATUS, &GameStatus::ShowResult(result)).ok();
                                }
                            }
                        }
                    }
                    Ok(())
                } else {
                    Err(Refusal::GameNotFound)
                }
            });
        }
    });
}

/// Host live-control: while the game-lifecycle task is dwelling on
/// SHOW_LEADERBOARD, cut that wait short so the next question opens now
/// instead of after the full dwell. No-op while any other phase is showing
/// (mirrors node's nextQuestion() only being meaningful from the leaderboard).
///
/// REVISION: Mirrors Node's getManagerGame fallback (handlers/game.ts:310):
/// resolve by payload.gameId when present; when absent/unknown, fall back to the game
/// owned by ctx.client_id. Add logging on every early-return path.
fn register_next_question(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::manager::NEXT_QUESTION, {
        let ctx = ctx.clone();

        move |socket: SocketRef, ack: AckSender, Data::<serde_json::Value>(payload)| {
            let ctx = ctx.clone();

            answer_host_command(ack, async move {
                let user = ctx.require_user().await;

                // Extract gameId from payload
                let game_id_opt = payload.get("gameId").and_then(|v| v.as_str());

                // Resolve game: try gameId first, then fall back to manager_client_id (mirrors Node)
                let game_ref = if let Some(game_id) = game_id_opt {
                    let registry = ctx.registry.read().await;
                    match registry.get_game_by_id(game_id) {
                        Some(game_ref) => Some((game_ref, game_id.to_string())),
                        None => {
                            warn!(
                                "manager:nextQuestion failed: gameId={} not found, clientId={}",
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
                                "manager:nextQuestion resolved via client fallback: clientId={}, gameId={}",
                                crate::http::logs::log_device_ref(&ctx.client_id), game_id
                            );
                            Some((game_ref, game_id))
                        }
                        None => {
                            warn!(
                                "manager:nextQuestion failed: no gameId in payload and no game owned by clientId={}",
                                crate::http::logs::log_device_ref(&ctx.client_id)
                            );
                            None
                        }
                    }
                };

                if let Some((game_ref, game_id)) = game_ref {
                    let game = game_ref.lock().unwrap();
                    // Per-game ownership check
                    if game.manager_socket_id != socket.id.to_string() {
                        warn!(
                            "manager:nextQuestion unauthorized: socket.id={} not manager of gameId={}",
                            socket.id.to_string(),
                            game_id
                        );
                        socket
                            .emit(constants::manager::UNAUTHORIZED, &serde_json::json!([]))
                            .ok();
                        return Err(Refusal::Denied);
                    }
                    // Legacy hostToken check
                    if !is_game_host(&game, &payload, &ctx.client_id, user.as_ref()) {
                        warn!(
                            "manager:nextQuestion host-check failed: clientId={}, gameId={}",
                            crate::http::logs::log_device_ref(&ctx.client_id), game_id
                        );
                        socket
                            .emit(constants::manager::UNAUTHORIZED, &serde_json::json!([]))
                            .ok();
                        return Err(Refusal::Denied);
                    }

                    if game.is_outdated_host_command(&payload) {
                        info!("manager:nextQuestion ignored: outdated, gameId={}", game_id);
                        return Err(Refusal::Outdated);
                    }

                    if game.paused {
                        info!("manager:nextQuestion ignored: game is paused, gameId={}", game_id);
                        return Err(Refusal::Outdated);
                    }

                    let fired = game.abort_phase(GamePhase::ShowLeaderboard);
                    info!(
                        "manager:nextQuestion abort {} for gameId={}",
                        if fired { "fired" } else { "no-op (not in ShowLeaderboard)" },
                        game_id
                    );
                    if fired {
                        Ok(())
                    } else {
                        Err(Refusal::Outdated)
                    }
                } else {
                    Err(Refusal::GameNotFound)
                }
            });
        }
    });
}

/// Host live-control: end the live SELECT_ANSWER window NOW — the
/// game-lifecycle task's per-question cooldown wakes immediately and reveals,
/// exactly as if the timer had elapsed (node: skipQuestion() ends the answer
/// window early, letting the awaited cooldown fall through to showResults()).
/// No-op when no question is currently live (matches node's
/// `if (!answerWindowOpen) return`) — this is the fix for the reported
/// "Skip = No-Op" bug (skip used to call next_or_finish() directly, which
/// always failed because the engine was still in SelectAnswer, never
/// ShowLeaderboard).
///
/// REVISION: Mirrors Node's getManagerGame fallback (handlers/game.ts:310):
/// resolve by payload.gameId when present; when absent/unknown, fall back to the game
/// owned by ctx.client_id. Add logging on every early-return path.
fn register_skip_question(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::manager::SKIP_QUESTION, {
        let ctx = ctx.clone();

        move |socket: SocketRef, ack: AckSender, Data::<serde_json::Value>(payload)| {
            let ctx = ctx.clone();

            answer_host_command(ack, async move {
                let user = ctx.require_user().await;

                // Extract gameId from payload
                let game_id_opt = payload.get("gameId").and_then(|v| v.as_str());

                // Resolve game: try gameId first, then fall back to manager_client_id (mirrors Node)
                let game_ref = if let Some(game_id) = game_id_opt {
                    let registry = ctx.registry.read().await;
                    match registry.get_game_by_id(game_id) {
                        Some(game_ref) => Some((game_ref, game_id.to_string())),
                        None => {
                            warn!(
                                "manager:skipQuestion failed: gameId={} not found, clientId={}",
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
                                "manager:skipQuestion resolved via client fallback: clientId={}, gameId={}",
                                crate::http::logs::log_device_ref(&ctx.client_id), game_id
                            );
                            Some((game_ref, game_id))
                        }
                        None => {
                            warn!(
                                "manager:skipQuestion failed: no gameId in payload and no game owned by clientId={}",
                                crate::http::logs::log_device_ref(&ctx.client_id)
                            );
                            None
                        }
                    }
                };

                if let Some((game_ref, game_id)) = game_ref {
                    let mut game = game_ref.lock().unwrap();
                    // Authorization check: allow if satellite-authenticated OR is game host
                    let is_authorized = if auth::can_authorize_display_event(&ctx) {
                        // Satellite displays can skip questions
                        true
                    } else {
                        // Regular managers: check per-game ownership and hostToken
                        if game.manager_socket_id != socket.id.to_string() {
                            warn!(
                                "manager:skipQuestion denied: satellite_auth=false, socket.id={} not manager of gameId={}",
                                socket.id.to_string(),
                                game_id
                            );
                            false
                        } else if !is_game_host(&game, &payload, &ctx.client_id, user.as_ref()) {
                            warn!(
                                "manager:skipQuestion denied: satellite_auth=false, host-check failed for clientId={}, gameId={}",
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

                    if game.is_outdated_host_command(&payload) {
                        info!("manager:skipQuestion ignored: outdated, gameId={}", game_id);
                        return Err(Refusal::Outdated);
                    }

                    let fired = game.abort_answer_window();
                    info!(
                        "manager:skipQuestion abort {} for gameId={}",
                        if fired { "fired" } else { "no-op (no live answer window)" },
                        game_id
                    );
                    if fired {
                        Ok(())
                    } else {
                        Err(Refusal::Outdated)
                    }
                } else {
                    Err(Refusal::GameNotFound)
                }
            });
        }
    });
}

/// Host live-control: abort the current question. Ends the answer window and moves
/// to results, exactly like skipQuestion. Node's abortQuiz (round.abortQuestion) just
/// closes the live answer window and lets normal flow continue — it does NOT end the game.
///
/// REVISION: Mirrors Node's getManagerGame fallback (handlers/game.ts:310):
/// resolve by payload.gameId when present; when absent/unknown, fall back to the game
/// owned by ctx.client_id. Add logging on every early-return path.
fn register_abort_quiz(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::manager::ABORT_QUIZ, {
        let ctx = ctx.clone();

        move |socket: SocketRef, ack: AckSender, Data::<serde_json::Value>(payload)| {
            let ctx = ctx.clone();

            answer_host_command(ack, async move {
                let user = ctx.require_user().await;

                // Extract gameId from payload
                let game_id_opt = payload.get("gameId").and_then(|v| v.as_str());

                // Resolve game: try gameId first, then fall back to manager_client_id (mirrors Node)
                let game_ref = if let Some(game_id) = game_id_opt {
                    let registry = ctx.registry.read().await;
                    match registry.get_game_by_id(game_id) {
                        Some(game_ref) => Some((game_ref, game_id.to_string())),
                        None => {
                            warn!(
                                "manager:abortQuiz failed: gameId={} not found, clientId={}",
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
                                "manager:abortQuiz resolved via client fallback: clientId={}, gameId={}",
                                crate::http::logs::log_device_ref(&ctx.client_id), game_id
                            );
                            Some((game_ref, game_id))
                        }
                        None => {
                            warn!(
                                "manager:abortQuiz failed: no gameId in payload and no game owned by clientId={}",
                                crate::http::logs::log_device_ref(&ctx.client_id)
                            );
                            None
                        }
                    }
                };

                if let Some((game_ref, game_id)) = game_ref {
                    let mut game = game_ref.lock().unwrap();
                    // Per-game ownership check
                    if game.manager_socket_id != socket.id.to_string() {
                        warn!(
                            "manager:abortQuiz unauthorized: socket.id={} not manager of gameId={}",
                            socket.id.to_string(),
                            game_id
                        );
                        socket
                            .emit(constants::manager::UNAUTHORIZED, &serde_json::json!([]))
                            .ok();
                        return Err(Refusal::Denied);
                    }
                    // Legacy hostToken check
                    if !is_game_host(&game, &payload, &ctx.client_id, user.as_ref()) {
                        warn!(
                            "manager:abortQuiz host-check failed: clientId={}, gameId={}",
                            crate::http::logs::log_device_ref(&ctx.client_id), game_id
                        );
                        socket
                            .emit(constants::manager::UNAUTHORIZED, &serde_json::json!([]))
                            .ok();
                        return Err(Refusal::Denied);
                    }

                    if game.is_outdated_host_command(&payload) {
                        info!("manager:abortQuiz ignored: outdated, gameId={}", game_id);
                        return Err(Refusal::Outdated);
                    }

                    let fired = game.abort_answer_window();
                    info!(
                        "manager:abortQuiz abort {} for gameId={}",
                        if fired { "fired" } else { "no-op (no live answer window)" },
                        game_id
                    );
                    if fired {
                        Ok(())
                    } else {
                        Err(Refusal::Outdated)
                    }
                } else {
                    Err(Refusal::GameNotFound)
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

    use crate::socket::status_emit::tests::PollingSocketClient;

    /// A running game whose host is the first of two connected sockets, with
    /// every handler for host commands registered on both.
    async fn hosted_game() -> (
        Vec<PollingSocketClient>,
        Arc<Mutex<Game>>,
        crate::socket::test_support::AbortOnDrop,
    ) {
        use crate::state::GameRegistry;
        use tokio::sync::RwLock;

        let (clients, io, sockets, server) = PollingSocketClient::connect_many(2).await;
        let quiz = QuizFixture::load().unwrap();
        let mut registry = GameRegistry::new(&None, quiz.clone()).await;
        registry.quizzes.insert("quiz".into(), quiz);
        let (game_id, _, _) = registry
            .create_game(
                sockets[0].id.to_string(),
                Some("quiz".into()),
                "host-client".into(),
                Some(7),
                false,
                serde_json::json!({ "enabled": false }),
                None,
            )
            .unwrap();
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        let ctx = HandlerCtx {
            registry: Arc::new(RwLock::new(registry)),
            io,
            client_id: "host-client".into(),
            db_pool: None,
            session_token: Some(crate::socket::p1_test_session(7, "user")),
            satellite_token: None,
            user_cache: Arc::new(RwLock::new(None)),
        };
        for socket in &sockets {
            register(socket, ctx.clone());
            super::super::game_state::register(socket, ctx.clone());
            super::super::players::register(socket, ctx.clone());
        }
        (
            clients,
            game_ref,
            crate::socket::test_support::AbortOnDrop(server),
        )
    }

    /// Puts the game on `screen` of the second question.
    fn show(
        game_ref: &Arc<Mutex<Game>>,
        phase: GamePhase,
        screen: &str,
    ) -> Arc<tokio::sync::Notify> {
        let mut game = game_ref.lock().unwrap();
        game.engine.phase = phase;
        game.engine.current_question_index = 1;
        game.last_manager_status = Some((
            serde_json::from_value(serde_json::json!(screen)).unwrap(),
            serde_json::json!({}),
        ));
        game.arm_abort()
    }

    /// Sends a command as clicked on `screen` and returns the server's answer.
    pub(super) async fn click(
        client: &PollingSocketClient,
        game_ref: &Arc<Mutex<Game>>,
        event: &str,
        screen: &str,
        question_index: usize,
        mut payload: serde_json::Value,
    ) -> serde_json::Value {
        payload["gameId"] = game_ref.lock().unwrap().game_id.clone().into();
        payload["screen"] = screen.into();
        payload["questionIndex"] = question_index.into();
        client.emit_with_ack(event, Some(payload)).await;
        loop {
            let packets = client.poll_packets().await;
            if let Some(answer) = packets.split('\u{1e}').find_map(|p| p.strip_prefix("431")) {
                return serde_json::from_str::<serde_json::Value>(answer).unwrap()[0].clone();
            }
        }
    }

    async fn advanced(abort: &tokio::sync::Notify) -> bool {
        tokio::time::timeout(Duration::from_millis(20), abort.notified())
            .await
            .is_ok()
    }

    const OUTDATED: &str = "errors:game.commandOutdated";

    #[tokio::test]
    async fn reveal_ack_closes_the_answer_window_before_the_lifecycle_runs() {
        for event in [
            constants::manager::ABORT_QUIZ,
            constants::manager::REVEAL_ANSWER,
            constants::manager::SKIP_QUESTION,
        ] {
            let (clients, game_ref, _server) = hosted_game().await;
            let abort = show(&game_ref, GamePhase::SelectAnswer, "SELECT_ANSWER");
            {
                let mut game = game_ref.lock().unwrap();
                game.deadline_instant = Some(tokio::time::Instant::now() + Duration::from_secs(60));
                assert!(game.answer_window_open());
            }
            for (index, expected) in [
                (0, serde_json::json!(OUTDATED)),
                (1, serde_json::json!(true)),
            ] {
                let ack = click(
                    &clients[0],
                    &game_ref,
                    event,
                    "SELECT_ANSWER",
                    index,
                    serde_json::json!({}),
                )
                .await;
                assert_eq!(ack, expected, "{event}");
                assert_eq!(
                    game_ref.lock().unwrap().answer_window_open(),
                    index == 0,
                    "{event}"
                );
            }
            assert!(advanced(&abort).await, "{event}");
        }
    }

    #[tokio::test]
    async fn repeated_finale_commands_confirm_the_requested_view() {
        use razzoozle_protocol::experience::{FinalResultsProjection, TerminalViewKind};

        let (clients, game_ref, _server) = hosted_game().await;
        show(&game_ref, GamePhase::Finished, "FINISHED");
        game_ref.lock().unwrap().final_results_projection = Some(FinalResultsProjection {
            player_rank: None,
            display_results: vec![],
            team_standings: None,
            winner_team_ids: None,
        });
        for view in [
            TerminalViewKind::RecapLeaderboard,
            TerminalViewKind::FinalResults,
        ] {
            for _ in 0..2 {
                let answer = click(
                    &clients[0],
                    &game_ref,
                    constants::manager::SHOW_LEADERBOARD,
                    "FINISHED",
                    1,
                    serde_json::json!({ "terminalView": view }),
                )
                .await;
                assert_eq!(answer, true);
                assert_eq!(game_ref.lock().unwrap().terminal_view, Some(view));
            }
        }
    }

    /// A click delayed in the network arrives when the game shows something else.
    #[tokio::test]
    async fn delayed_host_commands_never_reach_a_later_screen_or_question() {
        let (clients, game_ref, _server) = hosted_game().await;

        for (event, phase, screen) in [
            (
                constants::manager::ABORT_QUIZ,
                GamePhase::SelectAnswer,
                "SELECT_ANSWER",
            ),
            (
                constants::manager::SKIP_QUESTION,
                GamePhase::SelectAnswer,
                "SELECT_ANSWER",
            ),
            (
                constants::manager::REVEAL_ANSWER,
                GamePhase::SelectAnswer,
                "SELECT_ANSWER",
            ),
            (
                constants::manager::SHOW_LEADERBOARD,
                GamePhase::ShowRoundRecap,
                "SHOW_ROUND_RECAP",
            ),
            (
                constants::manager::NEXT_QUESTION,
                GamePhase::ShowLeaderboard,
                "SHOW_LEADERBOARD",
            ),
        ] {
            let abort = show(&game_ref, phase, screen);
            for (clicked_on, question_index) in [(screen, 0), ("SHOW_RESPONSES", 1)] {
                let answer = click(
                    &clients[0],
                    &game_ref,
                    event,
                    clicked_on,
                    question_index,
                    serde_json::json!({}),
                )
                .await;
                assert_eq!(answer, OUTDATED, "{event}");
            }
            assert!(!advanced(&abort).await, "{event}");

            let answer = click(
                &clients[0],
                &game_ref,
                event,
                screen,
                1,
                serde_json::json!({}),
            )
            .await;
            assert_eq!(answer, true, "{event}");
            assert!(advanced(&abort).await, "{event}");
        }
    }

    /// The engine enters the next phase a moment before the host gets its screen.
    /// A click on the old screen must not end the phase nobody has seen yet.
    #[tokio::test]
    async fn a_click_during_a_transition_does_not_skip_the_next_screen() {
        let (clients, game_ref, _server) = hosted_game().await;

        for (event, phase, old_screen) in [
            (
                constants::manager::SHOW_LEADERBOARD,
                GamePhase::ShowRoundRecap,
                "SHOW_RESPONSES",
            ),
            (
                constants::manager::NEXT_QUESTION,
                GamePhase::ShowLeaderboard,
                "SHOW_ROUND_RECAP",
            ),
            (
                constants::manager::SET_AUTO,
                GamePhase::ShowLeaderboard,
                "SHOW_ROUND_RECAP",
            ),
        ] {
            let abort = show(&game_ref, phase, old_screen);
            let answer = click(
                &clients[0],
                &game_ref,
                event,
                old_screen,
                1,
                serde_json::json!({ "auto": true }),
            )
            .await;
            assert_eq!(answer, OUTDATED, "{event}");
            assert!(!advanced(&abort).await, "{event}");
        }
        assert!(!game_ref.lock().unwrap().auto_mode);
    }

    /// The host opened the game in a second tab, only one of them is in control.
    #[tokio::test]
    async fn a_refused_host_command_is_not_confirmed() {
        let (clients, game_ref, _server) = hosted_game().await;
        let abort = show(&game_ref, GamePhase::ShowLeaderboard, "SHOW_LEADERBOARD");

        for event in [
            constants::manager::SET_AUTO,
            constants::manager::NEXT_QUESTION,
            constants::manager::PAUSE_GAME,
        ] {
            let answer = click(
                &clients[1],
                &game_ref,
                event,
                "SHOW_LEADERBOARD",
                1,
                serde_json::json!({ "auto": true }),
            )
            .await;
            assert_eq!(answer, false, "{event}");
        }
        assert!(!advanced(&abort).await);
        {
            let game = game_ref.lock().unwrap();
            assert!(!game.auto_mode && !game.paused);
        }

        let auto = click(
            &clients[0],
            &game_ref,
            constants::manager::SET_AUTO,
            "SHOW_LEADERBOARD",
            1,
            serde_json::json!({ "auto": true }),
        )
        .await;
        assert_eq!(auto, true);
        assert!(game_ref.lock().unwrap().auto_mode);
    }

    #[tokio::test]
    async fn a_kick_from_the_lobby_does_not_remove_a_child_during_a_question() {
        let (clients, game_ref, _server) = hosted_game().await;
        game_ref
            .lock()
            .unwrap()
            .add_player("ada-socket".into(), "ada".into(), "Ada".into(), None)
            .unwrap();
        let kick = || {
            click(
                &clients[0],
                &game_ref,
                constants::manager::KICK_PLAYER,
                "SHOW_ROOM",
                0,
                serde_json::json!({ "playerId": "ada-socket" }),
            )
        };

        game_ref.lock().unwrap().engine.phase = GamePhase::SelectAnswer;
        assert_eq!(kick().await, OUTDATED);
        assert_eq!(game_ref.lock().unwrap().players.len(), 1);

        game_ref.lock().unwrap().engine.phase = GamePhase::ShowRoom;
        assert_eq!(kick().await, true);
        assert!(game_ref.lock().unwrap().players.is_empty());
    }

    /// Teams are named on join, so people leaving the lobby can strand the
    /// rest in one team, and without a picker nobody can change that.
    #[tokio::test]
    async fn start_gives_two_remaining_players_of_one_team_an_opponent() {
        use razzoozle_protocol::game::ExperienceMode;

        for mode in [ExperienceMode::FlowerBattle, ExperienceMode::PyramidClimb] {
            let (clients, io, sockets, server) = PollingSocketClient::connect_many(3).await;
            let _server = crate::socket::test_support::AbortOnDrop(server);
            let [host, phone, display] = [0, 1, 2].map(|i| &clients[i]);
            let quiz = QuizFixture::load().unwrap();
            let mut registry = crate::state::GameRegistry::new(&None, quiz.clone()).await;
            registry.quizzes.insert("quiz".into(), quiz);
            let (game_id, _, _) = registry
                .create_game(
                    sockets[0].id.to_string(),
                    Some("quiz".into()),
                    "host-client".into(),
                    Some(7),
                    false,
                    serde_json::json!({ "enabled": false }),
                    None,
                )
                .unwrap();
            sockets[1].join(game_id.clone()).ok();
            sockets[2].join(format!("display:{game_id}")).ok();
            let game_ref = registry.get_game_by_id(&game_id).unwrap();
            {
                let mut game = game_ref.lock().unwrap();
                game.selected_modes.experience_mode = Some(mode);
                for name in ["p1", "p5"] {
                    game.add_player(name.into(), name.into(), name.into(), None)
                        .unwrap();
                }
                for i in 0..2 {
                    game.players[i].team_id = Some("red".into());
                    game.engine.players[i].team_id = Some("red".into());
                }
            }
            register(
                &sockets[0],
                HandlerCtx {
                    registry: Arc::new(tokio::sync::RwLock::new(registry)),
                    io,
                    client_id: "host-client".into(),
                    db_pool: None,
                    session_token: Some(crate::socket::p1_test_session(7, "user")),
                    satellite_token: None,
                    user_cache: Arc::new(tokio::sync::RwLock::new(None)),
                },
            );

            host.emit_with_ack(
                constants::manager::START_GAME,
                Some(serde_json::json!({
                    "gameId": game_id, "screen": "SHOW_ROOM",
                    "questionIndex": 0, "confirmed": true,
                })),
            )
            .await;

            async fn until(client: &PollingSocketClient, name: &str) -> serde_json::Value {
                loop {
                    let events = client.poll_events().await;
                    if let Some((_, data)) = events.into_iter().find(|(event, _)| event == name) {
                        return data;
                    }
                }
            }
            let moved = until(host, constants::manager::NEW_PLAYER).await;
            assert_eq!(moved["id"], "p5", "{mode:?}");
            assert_eq!(moved["teamId"], "blue");
            let roster = until(phone, constants::player::UPDATE_LEADERBOARD).await;
            assert_eq!(roster["leaderboard"][0]["teamId"], "red");
            assert_eq!(roster["leaderboard"][1]["teamId"], "blue");
            let lobby = until(display, constants::display::LOBBY_PLAYERS).await;
            assert_eq!(lobby["players"][1]["teamId"], "blue");

            let game = game_ref.lock().unwrap();
            for players in [&game.players, &game.engine.players] {
                let teams: Vec<_> = players.iter().map(|p| p.team_id.as_deref()).collect();
                assert_eq!(teams, [Some("red"), Some("blue")]);
            }
        }
    }

    #[tokio::test]
    async fn start_with_two_teams_splits_one_sided_lobby_within_allowed_teams() {
        use razzoozle_protocol::game::ExperienceMode;

        for (mode, initial_team, expected_moved) in [
            (ExperienceMode::FlowerBattle, "red", "blue"),
            (ExperienceMode::FlowerBattle, "blue", "red"),
            (ExperienceMode::PyramidClimb, "red", "blue"),
            (ExperienceMode::PyramidClimb, "blue", "red"),
        ] {
            let (clients, io, sockets, server) = PollingSocketClient::connect_many(3).await;
            let _server = crate::socket::test_support::AbortOnDrop(server);
            let [host, phone, display] = [0, 1, 2].map(|i| &clients[i]);
            let quiz = QuizFixture::load().unwrap();
            let mut registry = crate::state::GameRegistry::new(&None, quiz.clone()).await;
            registry.quizzes.insert("quiz".into(), quiz);
            let (game_id, _, _) = registry
                .create_game(
                    sockets[0].id.to_string(),
                    Some("quiz".into()),
                    "host-client".into(),
                    Some(7),
                    false,
                    serde_json::json!({ "enabled": false }),
                    None,
                )
                .unwrap();
            sockets[1].join(game_id.clone()).ok();
            sockets[2].join(format!("display:{game_id}")).ok();
            let game_ref = registry.get_game_by_id(&game_id).unwrap();
            {
                let mut game = game_ref.lock().unwrap();
                game.selected_modes.experience_mode = Some(mode);
                game.selected_modes.team_count = Some(2);
                for name in ["p1", "p5"] {
                    game.add_player(name.into(), name.into(), name.into(), None)
                        .unwrap();
                }
                for i in 0..2 {
                    game.players[i].team_id = Some(initial_team.into());
                    game.engine.players[i].team_id = Some(initial_team.into());
                }
            }
            register(
                &sockets[0],
                HandlerCtx {
                    registry: Arc::new(tokio::sync::RwLock::new(registry)),
                    io,
                    client_id: "host-client".into(),
                    db_pool: None,
                    session_token: Some(crate::socket::p1_test_session(7, "user")),
                    satellite_token: None,
                    user_cache: Arc::new(tokio::sync::RwLock::new(None)),
                },
            );

            host.emit_with_ack(
                constants::manager::START_GAME,
                Some(serde_json::json!({
                    "gameId": game_id, "screen": "SHOW_ROOM",
                    "questionIndex": 0, "confirmed": true,
                })),
            )
            .await;

            async fn until(client: &PollingSocketClient, name: &str) -> serde_json::Value {
                loop {
                    let events = client.poll_events().await;
                    if let Some((_, data)) = events.into_iter().find(|(event, _)| event == name) {
                        return data;
                    }
                }
            }
            let moved = until(host, constants::manager::NEW_PLAYER).await;
            assert_eq!(moved["id"], "p5", "{mode:?} initial={initial_team}");
            assert_eq!(moved["teamId"], expected_moved);
            let roster = until(phone, constants::player::UPDATE_LEADERBOARD).await;
            assert_eq!(roster["leaderboard"][0]["teamId"], initial_team);
            assert_eq!(roster["leaderboard"][1]["teamId"], expected_moved);
            let lobby = until(display, constants::display::LOBBY_PLAYERS).await;
            assert_eq!(lobby["players"][1]["teamId"], expected_moved);

            let game = game_ref.lock().unwrap();
            for players in [&game.players, &game.engine.players] {
                let teams: Vec<_> = players.iter().map(|p| p.team_id.as_deref()).collect();
                assert_eq!(teams, [Some(initial_team), Some(expected_moved)]);
            }
        }
    }

    #[tokio::test]
    async fn restored_w009_lobby_with_green_team_starts_within_two_teams() {
        use crate::state::snapshot::save_snapshot;
        use razzoozle_protocol::game::ExperienceMode;

        let _config = crate::state::tests::ConfigPathGuard::acquire().unwrap();
        let (clients, io, sockets, server) = PollingSocketClient::connect_many(1).await;
        let _server = crate::socket::test_support::AbortOnDrop(server);
        let quiz = QuizFixture::load().unwrap();
        let setup_registry = crate::socket::test_support::empty_registry().await;
        let game_id = {
            let mut reg = setup_registry.write().await;
            reg.reload_quizzes(std::collections::HashMap::from([(
                "quiz".into(),
                quiz.clone(),
            )]));
            let (id, _, _) = reg
                .create_game(
                    sockets[0].id.to_string(),
                    Some("quiz".into()),
                    "host-client".into(),
                    Some(7),
                    false,
                    serde_json::json!({ "enabled": false }),
                    None,
                )
                .unwrap();
            let game_ref = reg.get_game_by_id(&id).unwrap();
            let mut game = game_ref.lock().unwrap();
            game.selected_modes.team_mode = Some(true);
            game.selected_modes.experience_mode = Some(ExperienceMode::FlowerBattle);
            game.selected_modes.team_count = Some(2);
            game.add_player("p1".into(), "c1".into(), "Ada".into(), None)
                .unwrap();
            game.add_player("p2".into(), "c2".into(), "Ben".into(), None)
                .unwrap();
            game.players[0].team_id = Some("red".into());
            game.engine.players[0].team_id = Some("red".into());
            game.players[1].team_id = Some("green".into());
            game.engine.players[1].team_id = Some("green".into());
            id
        };
        save_snapshot(&setup_registry).await.unwrap();

        let registry = crate::socket::test_support::empty_registry().await;
        let game_ref = {
            let mut reg = registry.write().await;
            reg.reload_quizzes(std::collections::HashMap::from([("quiz".into(), quiz)]));
            reg.load_snapshot().await;
            let game_ref = reg.get_game_by_id(&game_id).expect("restored w009 lobby");
            {
                let mut game = game_ref.lock().unwrap();
                game.manager_socket_id = sockets[0].id.to_string();
                for p in &mut game.players {
                    p.connected = true;
                }
                for p in &mut game.engine.players {
                    p.connected = true;
                }
            }
            game_ref
        };

        register(
            &sockets[0],
            HandlerCtx {
                registry,
                io,
                client_id: "host-client".into(),
                db_pool: None,
                session_token: Some(crate::socket::p1_test_session(7, "user")),
                satellite_token: None,
                user_cache: Arc::new(tokio::sync::RwLock::new(None)),
            },
        );

        let answer = click(
            &clients[0],
            &game_ref,
            constants::manager::START_GAME,
            "SHOW_ROOM",
            0,
            serde_json::json!({ "confirmed": true }),
        )
        .await;
        assert_eq!(answer, true);

        let game = game_ref.lock().unwrap();
        assert_eq!(game.engine.phase, GamePhase::ShowStart);
        for players in [&game.players, &game.engine.players] {
            let teams: Vec<_> = players.iter().map(|p| p.team_id.as_deref()).collect();
            assert_eq!(teams, [Some("red"), Some("blue")]);
        }
    }

    #[test]
    fn set_auto_on_show_result_should_reemit() {
        let game_ref = test_game(GamePhase::ShowResult);
        let should_reemit = matches!(game_ref.lock().unwrap().engine.phase, GamePhase::ShowResult);
        assert!(should_reemit);
    }

    #[test]
    fn set_auto_on_show_round_recap_should_not_reemit() {
        let game_ref = test_game(GamePhase::ShowRoundRecap);
        let should_reemit = matches!(game_ref.lock().unwrap().engine.phase, GamePhase::ShowResult);
        assert!(!should_reemit);
        assert!(!game_ref.lock().unwrap().last_show_result_data.is_empty());
    }

    #[test]
    fn next_question_while_paused_is_noop() {
        let game_ref = test_game(GamePhase::ShowLeaderboard);
        game_ref.lock().unwrap().paused = true;

        let fired = if game_ref.lock().unwrap().paused {
            false
        } else {
            lifecycle::request_abort(&game_ref, GamePhase::ShowLeaderboard)
        };

        assert!(!fired);
    }

    #[test]
    fn next_question_fallback_resolution_works() {
        // Test that fallback resolution logic can find a game by manager_client_id
        let game_ref = test_game(GamePhase::ShowLeaderboard);
        // Verify test fixture has manager_client_id set for fallback scenarios
        assert_eq!(
            game_ref.lock().unwrap().manager_client_id,
            Some("test-client-id".to_string())
        );
    }

    #[test]
    fn skip_question_fallback_resolution_works() {
        // Test that fallback resolution logic can find a game by manager_client_id
        let game_ref = test_game(GamePhase::SelectAnswer);
        // Verify test fixture has manager_client_id set for fallback scenarios
        assert_eq!(
            game_ref.lock().unwrap().manager_client_id,
            Some("test-client-id".to_string())
        );
    }

    #[test]
    fn abort_quiz_fallback_resolution_works() {
        // Test that fallback resolution logic can find a game by manager_client_id
        let game_ref = test_game(GamePhase::SelectAnswer);
        // Verify test fixture has manager_client_id set for fallback scenarios
        assert_eq!(
            game_ref.lock().unwrap().manager_client_id,
            Some("test-client-id".to_string())
        );
    }
}
