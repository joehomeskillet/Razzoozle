//! Player event handlers: JOIN, LOGIN, SELECTED_ANSWER, SELECT_CONFIDENCE,
//! FLOWER_BATTLE power-up votes, LEAVE, SELECT_TEAM, SET_AVATAR, RECONNECT
use super::HandlerCtx;
use razzoozle_protocol::constants;
use razzoozle_protocol::player::{Player, PlayerUpdateLeaderboard};
use socketioxide::extract::SocketRef;
use socketioxide::SocketIo;

mod answer;
mod login;
mod powerup_vote;
mod select_confidence;
mod session;

use answer::register_selected_answer;
use login::{register_join, register_login};
use powerup_vote::register_powerup_vote;
use select_confidence::register_select_confidence;
use session::{register_leave, register_reconnect, register_select_team, register_set_avatar};

pub(crate) use session::send_player_state;

pub fn register(socket: &SocketRef, ctx: HandlerCtx) {
    register_join(socket, ctx.clone());
    register_login(socket, ctx.clone());
    register_selected_answer(socket, ctx.clone());
    register_select_confidence(socket, ctx.clone());
    register_powerup_vote(socket, ctx.clone());
    register_leave(socket, ctx.clone());
    register_select_team(socket, ctx.clone());
    register_set_avatar(socket, ctx.clone());
    register_reconnect(socket, ctx);
}

/// Broadcast a player's team/avatar change: MANAGER.NEW_PLAYER (just the
/// changed player) to the manager socket, and PLAYER.UPDATE_LEADERBOARD (the
/// full roster) to the room. Mirrors Node's PlayerManager.broadcastPlayerUpdate
/// (called from game/index.ts setAvatar/selectTeam, game/index.ts:463-488).
/// Node additionally throttles the leaderboard emit (150ms coalescing via
/// ScoreboardThrottle) — not replicated here, since that's a perf optimization
/// rather than a functional parity gap.
pub(super) fn broadcast_player_update(
    registry: &crate::state::GameRegistry,
    io_handle: &SocketIo,
    game_id: &str,
    manager_socket_id: &str,
    player: Player,
) {
    if let Ok(sid) = manager_socket_id.parse() {
        if let Some(mgr) = io_handle.get_socket(sid) {
            mgr.emit(constants::manager::NEW_PLAYER, &player).ok();
        }
    }

    if let Some(game_ref) = registry.get_game_by_id(game_id) {
        let game = game_ref.lock().unwrap();
        emit_leaderboard(io_handle, game_id, &game.players);
        super::display::broadcast_lobby_players(io_handle, &game);
    }
}

pub(super) fn emit_leaderboard(io: &SocketIo, game_id: &str, players: &[Player]) {
    let leaderboard = players.iter().map(Into::into).collect();
    io.to(game_id.to_owned())
        .except(format!("display:{game_id}"))
        .emit(
            constants::player::UPDATE_LEADERBOARD,
            &PlayerUpdateLeaderboard { leaderboard },
        )
        .ok();
}
