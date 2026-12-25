//! MANAGER.REVEAL_ANSWER, SHOW_LEADERBOARD — host live-controls
//!
//! Both handlers below only ever INTERRUPT whatever abortable wait the single
//! game-lifecycle task (`socket::lifecycle::run_game_lifecycle`) is currently
//! in — they never build/emit a status themselves. This mirrors node's
//! `revealAnswer() { this.skipQuestion(socket) }` (reveal delegates straight to
//! skip) and keeps every phase transition in exactly one place (see
//! `socket::lifecycle` for the rationale).

use super::super::HandlerCtx;
use super::{answer_host_command, Refusal};
use crate::is_game_host;
use crate::socket::auth;
use crate::socket::status_emit;
use crate::state::Game;
use razzoozle_engine::state::GamePhase;
use razzoozle_protocol::constants;
use razzoozle_protocol::experience::TerminalViewKind;
use serde::Deserialize;
use socketioxide::extract::{AckSender, Data, SocketRef};
use socketioxide::SocketIo;
use tracing::{info, warn};

pub fn register(socket: &SocketRef, ctx: HandlerCtx) {
    register_reveal_answer(socket, ctx.clone());
    register_show_leaderboard(socket, ctx.clone());
}

/// Manager force-reveals the live question NOW (ends the SELECT_ANSWER window
/// early). Same effect as manager:skipQuestion (node: `revealAnswer()` is
/// literally `skipQuestion()` under a different name).
fn register_reveal_answer(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::manager::REVEAL_ANSWER, {
        let ctx = ctx.clone();

        move |socket: SocketRef, ack: AckSender, Data::<serde_json::Value>(payload)| {
            let ctx = ctx.clone();

            answer_host_command(ack, async move {
                let user = match ctx.require_user().await {
                    Some(user) => user,
                    None => {
                        socket
                            .emit(constants::manager::UNAUTHORIZED, &serde_json::json!([]))
                            .ok();
                        return Err(Refusal::Denied);
                    }
                };

                let game_id_opt = payload.get("gameId").and_then(|v| v.as_str());

                if let Some(game_id) = game_id_opt {
                    let game_opt = {
                        let registry = ctx.registry.read().await;
                        registry.get_game_by_id(game_id)
                    };

                    if let Some(game_ref) = game_opt {
                        let game = game_ref.lock().unwrap();
                        // Authorization check: allow if satellite-authenticated OR is game host
                        let is_authorized = if auth::can_authorize_display_event(&ctx) {
                            // Satellite displays can reveal answers
                            true
                        } else if is_game_host(&game, &payload, &ctx.client_id, Some(&user)) {
                            // Regular managers with session auth
                            true
                        } else {
                            warn!("manager control denied: event=revealAnswer gameId={} satellite_auth=false check=is_game_host", game_id);
                            false
                        };

                        if !is_authorized {
                            socket.emit(constants::manager::UNAUTHORIZED, &serde_json::json!([])).ok();
                            return Err(Refusal::Denied);
                        }

                        if game.is_outdated_host_command(&payload)
                            || !game.abort_phase(GamePhase::SelectAnswer)
                        {
                            info!("manager:revealAnswer ignored: outdated, gameId={}", game_id);
                            return Err(Refusal::Outdated);
                        }
                        return Ok(());
                    }
                }
                Err(Refusal::GameNotFound)
            });
        }
    });
}

/// Manager cuts the post-reveal (SHOW_RESULT/SHOW_RESPONSES) dwell short so
/// the leaderboard shows now instead of after the full dwell.
fn register_show_leaderboard(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::manager::SHOW_LEADERBOARD, {
        let ctx = ctx.clone();

        move |socket: SocketRef, ack: AckSender, Data::<serde_json::Value>(payload)| {
            let ctx = ctx.clone();

            answer_host_command(ack, async move {
                let user = match ctx.require_user().await {
                    Some(user) => user,
                    None => {
                        socket
                            .emit(constants::manager::UNAUTHORIZED, &serde_json::json!([]))
                            .ok();
                        return Err(Refusal::Denied);
                    }
                };

                let game_id_opt = payload.get("gameId").and_then(|v| v.as_str());

                if let Some(game_id) = game_id_opt {
                    let game_opt = {
                        let registry = ctx.registry.read().await;
                        registry.get_game_by_id(game_id)
                    };

                    if let Some(game_ref) = game_opt {
                        let mut game = game_ref.lock().unwrap();
                        if !is_game_host(&game, &payload, &ctx.client_id, Some(&user)) {
                            warn!("manager control denied: event=showLeaderboard gameId={} check=is_game_host", game_id);
                            socket.emit(constants::manager::UNAUTHORIZED, &serde_json::json!([])).ok();
                            return Err(Refusal::Denied);
                        }

                        if game.is_outdated_host_command(&payload) {
                            info!("manager:showLeaderboard ignored: outdated, gameId={}", game_id);
                            return Err(Refusal::Outdated);
                        }

                        // Diagnostic (#9): capture the ACTUAL engine phase at click
                        // time. The intermittent last-question hang manifested as a
                        // showLeaderboard arriving while the engine was momentarily
                        // not exactly ShowResult; logging the real phase makes any
                        // future recurrence diagnosable from the server logs alone.
                        let phase_at_click = game.engine.phase;
                        info!(
                            "manager:showLeaderboard for gameId={}: phase_at_click={:?}",
                            game_id, phase_at_click
                        );

                        let target = payload.get("terminalView")
                            .map(TerminalViewKind::deserialize)
                            .transpose()
                            .map_err(|_| Refusal::Outdated)?;
                        let fired = handle_show_leaderboard_action(&ctx.io, &mut game, game_id, target);
                        if !fired {
                            warn!(
                                "manager:showLeaderboard no-op for gameId={}: phase={:?} is neither a terminal view nor ShowResult/ShowRoundRecap",
                                game_id, phase_at_click
                            );
                            return Err(Refusal::Outdated);
                        }
                        return Ok(());
                    }
                }
                Err(Refusal::GameNotFound)
            });
        }
    });
}

/// Apply the authorized showLeaderboard action. Finished games select one of the
/// cached terminal views; live games retain the existing dwell-abort behavior.
pub(crate) fn handle_show_leaderboard_action(
    io: &SocketIo,
    game: &mut Game,
    game_id: &str,
    target: Option<TerminalViewKind>,
) -> bool {
    if game.engine.phase == GamePhase::Finished {
        // Older hosts sent no target and expect the button to work in both directions.
        let view = target.unwrap_or(match game.terminal_view {
            Some(TerminalViewKind::RecapLeaderboard) => TerminalViewKind::FinalResults,
            _ => TerminalViewKind::RecapLeaderboard,
        });
        return status_emit::set_terminal_view(io, game, game_id, view);
    }
    target.is_none()
        && (game.abort_phase(GamePhase::ShowResult) || game.abort_phase(GamePhase::ShowRoundRecap))
}
