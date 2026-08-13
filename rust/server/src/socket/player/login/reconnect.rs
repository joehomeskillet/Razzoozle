use crate::state::{Game, GameRegistry};
use razzoozle_engine::state::GamePhase;
use razzoozle_protocol::constants;
use socketioxide::SocketIo;
use std::sync::{Arc, Mutex};
use tracing::info;

/// Detect if this login is a ghost slot reconnect (player rejoining in ShowRoom).
/// Returns true only if already_joined && game phase is ShowRoom.
pub(crate) fn should_attempt_ghost_takeover(game: &Arc<Mutex<Game>>, already_joined: bool) -> bool {
    if !already_joined {
        return false;
    }
    game.lock().unwrap().engine.phase == GamePhase::ShowRoom
}

/// Perform ghost slot reconnection, returning old socket ID if successful.
pub(crate) fn take_ghost_slot(game: &Arc<Mutex<Game>>, client_id: &str) -> Option<String> {
    game.lock().unwrap().take_over_ghost_slot(client_id)
}

/// Re-index the player socket in the global registry, deindexing any old ghost
/// socket if present. This maintains the 1:1 socket→game_id mapping for player
/// lookups during disconnect / game lifecycle.
pub(crate) async fn reindex_player_socket(
    registry: Arc<tokio::sync::RwLock<GameRegistry>>,
    old_socket_id: Option<&str>,
    new_socket_id: String,
    game_id: String,
) {
    let mut reg = registry.write().await;
    if let Some(old_id) = old_socket_id {
        reg.deindex_player_socket(old_id);
    }
    reg.index_player_socket(new_socket_id, game_id);
}

/// Notify the manager socket about ghost player removal.
pub(crate) async fn notify_manager_ghost_removal(
    io_handle: SocketIo,
    manager_socket_id: String,
    old_socket_id: String,
) {
    if let Ok(sid) = manager_socket_id.parse() {
        if let Some(mgr) = io_handle.get_socket(sid) {
            mgr.emit(constants::manager::REMOVE_PLAYER, &old_socket_id)
                .ok();
            info!(
                "notified manager of ghost removal: old_socket_id={}",
                old_socket_id
            );
        }
    }
}
