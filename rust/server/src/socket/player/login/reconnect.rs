//! Ghost slot reconnection and socket lifecycle helpers.

use crate::state::GameRegistry;
use razzoozle_protocol::constants;
use socketioxide::SocketIo;
use std::sync::Arc;
use tracing::info;

pub(super) async fn reindex_player_socket(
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

pub(super) async fn notify_manager_ghost_removal(
    io_handle: SocketIo,
    manager_socket_id: String,
    old_socket_id: String,
) {
    if let Ok(sid) = manager_socket_id.parse() {
        if let Some(mgr) = io_handle.get_socket(sid) {
            mgr.emit(constants::manager::REMOVE_PLAYER, &old_socket_id)
                .ok();
            info!("ghost player removed: old_socket_id={}", old_socket_id);
        }
    }
}
