//! PyramidClimb per-player emission: item grants (WP W2-A, pyr-collect-grant.md)
//! and the personalized status behind the item buttons.
//!
//! Personalized S2C delivery of `player:item:granted` events following
//! server-authoritative grant evaluation (pyramid_items.rs). Pattern mirrors
//! `flower_battle_emit::emit_player_statuses` — per-socket push, never room-broadcast,
//! respects idempotency (R-6/R-7).

use crate::state::Game;
use razzoozle_protocol::constants;
use razzoozle_protocol::player::{Player, PlayerItemGranted};
use socketioxide::SocketIo;

use super::super::manager::game_flow::pyramid_display::{
    build_team_steps, is_pyramid_climb, player_status_for_steps,
};
use super::super::manager::game_flow::pyramid_items::PyramidItemGrantEvent;

/// Push `player:pyramidStatus` to every connected player's own socket.
/// No-op outside PyramidClimb. Players never get the display's
/// `game:experience`, so this is what tells their client about its team.
pub fn emit_pyramid_player_statuses(io: &SocketIo, game_id: &str, game: &Game) {
    emit_statuses(
        io,
        game_id,
        game,
        game.players.iter().filter(|player| player.connected),
    );
}

fn emit_statuses<'a>(
    io: &SocketIo,
    game_id: &str,
    game: &Game,
    players: impl Iterator<Item = &'a Player>,
) {
    if !is_pyramid_climb(game) {
        return;
    }
    // The answer counter can refresh ten times a second. Project the roster once per batch.
    let steps = build_team_steps(game);
    for player in players {
        if let Some(socket) = player.id.parse().ok().and_then(|sid| io.get_socket(sid)) {
            let status = player_status_for_steps(game_id, game, player, &steps);
            socket.emit(constants::player::PYRAMID_STATUS, &status).ok();
        }
    }
}

/// Push `player:pyramidStatus` to one player's own socket. Callers hold the
/// Game guard, so statuses reach the socket in the order of the state changes.
pub fn emit_pyramid_player_status(io: &SocketIo, game_id: &str, game: &Game, player: &Player) {
    emit_statuses(io, game_id, game, std::iter::once(player));
}

/// Emit `player:item:granted` events to connected players on the winning teams.
///
/// Pattern (R-6): only deliver to players with `connected=true` on their current socket;
/// inventory was incremented server-side for ALL team members (including offline),
/// but toast notification only reaches the connected ones.
///
/// Idempotency (R-7): caller is responsible for deduping across multiple call-sites
/// of the parent reveal hook — this function merely pushes the events supplied to it.
/// The `evaluate_pyramid_item_grants` function guarantees ≤1 event per (team, slot, item)
/// per call, but if the parent hook calls this twice without clearing slot grants,
/// duplicate events will emit. Defend via test (W4-A drossel-test).
pub fn emit_pyramid_item_grants(
    io: &SocketIo,
    game_id: &str,
    game: &Game,
    events: &[PyramidItemGrantEvent],
) {
    for event in events {
        // Collect all connected players on the winning team.
        let team_members = game.players.iter().filter(|p| {
            p.connected && p.team_id.as_deref().map(str::trim) == Some(event.team_id.as_str())
        });

        for player in team_members {
            if let Some(socket) = player.id.parse().ok().and_then(|sid| io.get_socket(sid)) {
                let payload = PlayerItemGranted {
                    game_id: game_id.to_string(),
                    item_id: event.item_id,
                    // Members use their items on their own, so counts differ per player.
                    new_count: game
                        .player_item_inventories
                        .get(&player.client_id)
                        .copied()
                        .unwrap_or_default()
                        .count(event.item_id),
                    team_id: event.team_id.clone(),
                };
                socket.emit(constants::player::ITEM_GRANTED, &payload).ok();
            }
        }
    }
}
