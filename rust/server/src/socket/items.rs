//! `player:item:apply` — authoritative PyramidClimb item mechanics.
//!
//! Wire contract (R23):
//!   - Event name: `razzoozle_protocol::constants::player::ITEM_APPLY`
//!   - Payload: `razzoozle_protocol::player::PlayerItemApply`
//!     { game_id, item_id, target_team_id?, player_token }
//!
use super::HandlerCtx;
use crate::state::Game;
use razzoozle_engine::state::GamePhase;
use razzoozle_protocol::constants;
use razzoozle_protocol::game::ExperienceMode;
use razzoozle_protocol::player::{ItemTypeId, PlayerItemApply};
use razzoozle_protocol::status::{GameStatus, WaitData};
use socketioxide::extract::{Data, SocketRef};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ItemApplyError {
    InvalidMode,
    InvalidPhase,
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
    total_players: usize,
}

fn apply_item_to_game(
    game: &mut Game,
    client_id: &str,
    payload: &PlayerItemApply,
) -> Result<ItemApplyOutcome, ItemApplyError> {
    if game.selected_modes.experience_mode != Some(ExperienceMode::PyramidClimb) {
        return Err(ItemApplyError::InvalidMode);
    }
    if game.engine.phase != GamePhase::SelectAnswer {
        return Err(ItemApplyError::InvalidPhase);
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
        total_players: game.players.len(),
    })
}

fn emit_denied(socket: &SocketRef) {
    socket
        .emit(constants::game::ERROR_MESSAGE, "errors:game.invalidAnswer")
        .ok();
}

/// Register the `player:item:apply` socket handler.
pub fn register(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::player::ITEM_APPLY, {
        let registry = ctx.registry.clone();
        let io = ctx.io.clone();
        let client_id = ctx.client_id.clone();

        move |socket: SocketRef, Data::<PlayerItemApply>(payload)| {
            let registry = registry.clone();
            let io = io.clone();
            let client_id = client_id.clone();
            let game_id = payload.game_id.clone();

            tokio::spawn(async move {
                let game_ref = {
                    let registry = registry.read().await;
                    registry.get_game_by_id(&game_id)
                };
                let Some(game_ref) = game_ref else {
                    emit_denied(&socket);
                    return;
                };
                let result = {
                    let mut game = game_ref.lock().unwrap();
                    apply_item_to_game(&mut game, &client_id, &payload)
                };
                let outcome = match result {
                    Ok(outcome) => outcome,
                    Err(reason) => {
                        tracing::warn!(
                            "player:item:apply denied: game={}, client_id={}, reason={:?}",
                            game_id,
                            client_id,
                            reason
                        );
                        emit_denied(&socket);
                        return;
                    }
                };

                match outcome.item_id {
                    ItemTypeId::Skip => {
                        socket
                            .emit(
                                constants::game::STATUS,
                                &GameStatus::Wait(WaitData {
                                    text: "game:waitingForAnswers".to_string(),
                                    team_mode: None,
                                }),
                            )
                            .ok();
                        io.to(game_id.clone())
                            .emit(
                                constants::game::PLAYER_ANSWER,
                                &(outcome.completed_players as i32),
                            )
                            .ok();
                        if outcome.total_players > 0
                            && outcome.completed_players >= outcome.total_players
                        {
                            super::lifecycle::request_abort(&game_ref, GamePhase::SelectAnswer);
                        }
                    }
                    ItemTypeId::PushDown => {
                        super::status_emit::emit_pyramid_item_update(&io, &game_ref, &game_id);
                    }
                }

                tracing::info!(
                    "player:item:apply accepted: game={}, client_id={}, item={:?}",
                    game_id,
                    client_id,
                    outcome.item_id
                );
            });
        }
    });
}

#[cfg(test)]
#[path = "items/tests/mod.rs"]
mod tests;
