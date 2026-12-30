//! `player:item:apply` — authoritative PyramidClimb item mechanics.
//!
//! Wire contract (R23 — additive):
//!   - C2S Event: `razzoozle_protocol::constants::player::ITEM_APPLY`
//!     Payload: `razzoozle_protocol::player::PlayerItemApply`
//!     { game_id, question_index, item_id, target_team_id?, player_token }
//!   - S2C Event: `razzoozle_protocol::constants::player::ITEM_RESULT` (NEW)
//!     Payload: `razzoozle_protocol::player::PlayerItemResult`
//!     { accepted, item_id, target_team_id? }
//!     Emitted to the requesting socket on BOTH success and denial.
//!
use super::lifecycle::pyramid_items_emit::{
    emit_pyramid_player_status, emit_pyramid_player_statuses,
};
use super::{HandlerCtx, SocketOps};
use crate::state::Game;
use razzoozle_engine::state::GamePhase;
use razzoozle_protocol::constants;
use razzoozle_protocol::game::ExperienceMode;
use razzoozle_protocol::player::{ItemTypeId, Player, PlayerItemApply, PlayerItemResult};
use razzoozle_protocol::status::{GameStatus, WaitData};
use socketioxide::extract::{Data, SocketRef};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ItemApplyError {
    InvalidMode,
    InvalidPhase,
    StaleQuestion,
    InvalidPlayer,
    InvalidToken,
    IneligiblePlayer,
    InvalidTeam,
    InvalidTarget,
    AlreadyCompleted,
    OutOfStock,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct ItemApplyOutcome {
    item_id: ItemTypeId,
    completed_players: usize,
}

pub(crate) fn can_cast_pyramid_wager(player: &Player) -> bool {
    player.connected
        && player.is_bot != Some(true)
        && player
            .team_id
            .as_deref()
            .is_some_and(|id| !id.trim().is_empty())
}

/// Wake the round lifecycle once everyone connected has completed their turn
/// and every eligible team member has wagered. Skipping counts as completion
/// and preserves the player's vote in their team's wager.
pub(crate) fn maybe_advance_pyramid(game: &Game) {
    if !game.selected_modes.time_limit_enabled() || game.engine.phase != GamePhase::SelectAnswer {
        return;
    }

    // During restart grace, a missing device can still answer. Only connected
    // players can wager. A confirmed answer or skip still counts while offline.
    let mut participants = game.players.iter().filter(|player| {
        player.connected
            || game
                .window_participants
                .as_ref()
                .is_some_and(|ids| ids.contains(&player.client_id))
    });
    if game.players.iter().any(|player| player.connected)
        && participants.all(|player| {
            let client_id = &player.client_id;
            (game.engine.current_answers.contains_key(client_id)
                || game.has_skipped_current_question(client_id))
                && (!can_cast_pyramid_wager(player)
                    || game.pyramid_confidence_votes.contains_key(client_id))
        })
    {
        game.signal_abort();
    }
}

fn apply_item_to_game(
    game: &mut Game,
    client_id: &str,
    payload: &PlayerItemApply,
) -> Result<ItemApplyOutcome, ItemApplyError> {
    if game.selected_modes.experience_mode != Some(ExperienceMode::PyramidClimb) {
        return Err(ItemApplyError::InvalidMode);
    }
    if !game.answer_window_open() {
        return Err(ItemApplyError::InvalidPhase);
    }
    // Tapped for an earlier question and delivered late: must not hit this one.
    if payload.question_index as usize != game.engine.current_question_index {
        return Err(ItemApplyError::StaleQuestion);
    }

    let player = game
        .players
        .iter()
        .find(|player| player.client_id == client_id)
        .cloned()
        .ok_or(ItemApplyError::InvalidPlayer)?;
    if !player.connected || player.is_bot == Some(true) {
        return Err(ItemApplyError::IneligiblePlayer);
    }
    let stored_token = player
        .player_token
        .as_deref()
        .filter(|token| !token.is_empty())
        .ok_or(ItemApplyError::InvalidToken)?;
    if payload.player_token.is_empty() || payload.player_token != stored_token {
        return Err(ItemApplyError::InvalidToken);
    }
    let own_team_id = player
        .team_id
        .as_deref()
        .map(str::trim)
        .filter(|team_id| !team_id.is_empty())
        .map(str::to_owned)
        .ok_or(ItemApplyError::InvalidTeam)?;

    let count = game
        .player_item_inventories
        .get(client_id)
        .copied()
        .map(|inventory| inventory.count(payload.item_id))
        .unwrap_or(0);
    if count == 0 {
        return Err(ItemApplyError::OutOfStock);
    }

    match payload.item_id {
        ItemTypeId::Skip => {
            if payload.target_team_id.is_some()
                || game.engine.current_answers.contains_key(client_id)
                || game.has_skipped_current_question(client_id)
            {
                return Err(ItemApplyError::AlreadyCompleted);
            }
            let consumed = game
                .player_item_inventories
                .get_mut(client_id)
                .is_some_and(|inventory| inventory.consume(payload.item_id));
            if !consumed {
                return Err(ItemApplyError::OutOfStock);
            }
            game.pyramid_skipped_question_by_player
                .insert(client_id.to_string(), game.engine.current_question_index);
        }
        ItemTypeId::PushDown => {
            let target_team_id = payload
                .target_team_id
                .as_deref()
                .map(str::trim)
                .filter(|team_id| !team_id.is_empty())
                .ok_or(ItemApplyError::InvalidTarget)?;
            if target_team_id == own_team_id
                || !game.players.iter().any(|candidate| {
                    candidate.team_id.as_deref().map(str::trim) == Some(target_team_id)
                })
            {
                return Err(ItemApplyError::InvalidTarget);
            }
            let current_step =
                super::manager::game_flow::pyramid_display::current_team_step(game, target_team_id)
                    .ok_or(ItemApplyError::InvalidTarget)?;
            if current_step <= 0 {
                return Err(ItemApplyError::InvalidTarget);
            }
            let consumed = game
                .player_item_inventories
                .get_mut(client_id)
                .is_some_and(|inventory| inventory.consume(payload.item_id));
            if !consumed {
                return Err(ItemApplyError::OutOfStock);
            }
            *game
                .pyramid_push_down_steps
                .entry(target_team_id.to_string())
                .or_insert(0) += 1;
        }
    }
    game.touch();

    Ok(ItemApplyOutcome {
        item_id: payload.item_id,
        completed_players: game.completed_player_count(),
    })
}

/// Emit item result (ack/deny) to the requesting socket. Additive wire contract (R23).
fn emit_item_result(
    socket: &SocketRef,
    accepted: bool,
    item_id: ItemTypeId,
    target_team_id: Option<String>,
) {
    socket
        .emit(
            constants::player::ITEM_RESULT,
            &PlayerItemResult {
                accepted,
                item_id,
                target_team_id,
            },
        )
        .ok();
}

/// Register the `player:item:apply` socket handler.
pub fn register(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::player::ITEM_APPLY, {
        let registry = ctx.registry.clone();
        let io = ctx.io.clone();
        let client_id = ctx.client_id.clone();
        let ops = SocketOps::of(socket);

        move |socket: SocketRef, Data::<PlayerItemApply>(payload)| {
            let registry = registry.clone();
            let io = io.clone();
            let client_id = client_id.clone();
            let game_id = payload.game_id.clone();
            let target_team_id = payload.target_team_id.clone();

            ops.spawn(async move {
                let device = crate::http::logs::log_device_ref(&client_id);
                let game_ref = {
                    let registry = registry.read().await;
                    registry.get_game_by_id(&game_id)
                };
                let Some(game_ref) = game_ref else {
                    emit_item_result(&socket, false, payload.item_id, target_team_id);
                    return;
                };
                let mut game = game_ref.lock().unwrap();
                let outcome = match apply_item_to_game(&mut game, &client_id, &payload) {
                    Ok(outcome) => outcome,
                    Err(reason) => {
                        tracing::warn!(
                            "player:item:apply denied: game={}, client_id={}, reason={:?}",
                            game_id,
                            device,
                            reason
                        );
                        emit_item_result(&socket, false, payload.item_id, target_team_id);
                        // The client acted on stale data: hand it the current counts and targets.
                        if let Some(player) = game.players.iter().find(|p| p.client_id == client_id)
                        {
                            emit_pyramid_player_status(&io, &game_id, &game, player);
                        }
                        return;
                    }
                };

                // Emit acceptance ack to the requesting socket.
                emit_item_result(&socket, true, payload.item_id, target_team_id);

                match outcome.item_id {
                    ItemTypeId::Skip => {
                        #[cfg(test)]
                        tests::run_before_wait();
                        // Enqueue WAIT before a reveal can acquire the game lock.
                        socket
                            .emit(
                                constants::game::STATUS,
                                &GameStatus::Wait(WaitData {
                                    text: "game:waitingForAnswers".to_string(),
                                    team_mode: None,
                                    team_assignment: None,
                                    team_count: game.selected_modes.team_count,
                                    team_id: None,
                                    team_roster: None,
                                }),
                            )
                            .ok();
                        io.to(game_id.clone())
                            .emit(
                                constants::game::PLAYER_ANSWER,
                                &(outcome.completed_players as i32),
                            )
                            .ok();
                        emit_pyramid_player_statuses(&io, &game_id, &game);
                        maybe_advance_pyramid(&game);
                        drop(game);
                    }
                    ItemTypeId::PushDown => {
                        // The projection takes the game lock itself.
                        drop(game);
                        super::status_emit::emit_pyramid_item_update(&io, &game_ref, &game_id);
                    }
                }

                tracing::info!(
                    "player:item:apply accepted: game={}, client_id={}, item={:?}",
                    game_id,
                    device,
                    outcome.item_id
                );
            });
        }
    });
}

#[cfg(test)]
#[path = "items/tests/mod.rs"]
mod tests;
