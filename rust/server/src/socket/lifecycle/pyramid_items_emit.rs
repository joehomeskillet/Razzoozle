//! PyramidClimb item grant emission (WP W2-A, pyr-collect-grant.md).
//!
//! Personalized S2C delivery of `player:item:granted` events following
//! server-authoritative grant evaluation (pyramid_items.rs). Pattern mirrors
//! `flower_battle_emit::emit_player_statuses` — per-socket push, never room-broadcast,
//! respects idempotency (R-6/R-7).

use crate::state::Game;
use razzoozle_protocol::constants;
use razzoozle_protocol::player::PlayerItemGranted;
use socketioxide::SocketIo;

use super::super::manager::game_flow::pyramid_items::PyramidItemGrantEvent;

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
        let team_members: Vec<String> = game
            .players
            .iter()
            .filter(|p| {
                p.connected && p.team_id.as_deref().map(str::trim) == Some(event.team_id.as_str())
            })
            .filter_map(|p| p.id.parse::<uuid::Uuid>().ok().map(|_| p.id.clone()))
            .collect();

        for player_socket_id in team_members {
            if let Some(socket) = io.get_socket(player_socket_id.parse().unwrap_or_default()) {
                let payload = PlayerItemGranted {
                    game_id: game_id.to_string(),
                    item_id: event.item_id,
                    new_count: event.new_count,
                    team_id: event.team_id.clone(),
                };
                socket.emit(constants::player::ITEM_GRANTED, &payload).ok();
            }
        }
    }
}
