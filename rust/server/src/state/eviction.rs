use razzoozle_engine::state::GamePhase;
use razzoozle_protocol::constants;
use razzoozle_protocol::game::ExperienceMode;
use razzoozle_protocol::player::Player;
use socketioxide::SocketIo;
use std::{sync::Arc, time::Duration};
use tokio::time::{sleep_until, Instant};
use tracing::warn;

use super::{get_now_ms, GameRegistry};
use crate::socket::items::maybe_advance_pyramid;

const PYRAMID_RECONNECT_GRACE: Duration = Duration::from_secs(3);
const CONSOLE_DETACH_GRACE_MS: u64 = 60 * 60 * 1_000;

impl GameRegistry {
    /// C4 — Game eviction: remove stale/finished games and clear their player sessions.
    /// Call periodically to prevent memory leaks. Clears player entries to prevent
    /// "resume reconnect" from keeping sessions forever.
    ///
    /// #85 — the staleness touch heuristic (last_activity_ms) never moves while
    /// a connected lobby player just sits there (no join/answer/reveal event),
    /// so is_stale alone can misfire on a perfectly live game. Abandoned means
    /// stale AND nobody connected: skip a stale game if any human player is still
    /// connected, or if the manager's socket is still alive (they just haven't
    /// started yet). Connectivity is only checked once is_stale is already
    /// true, keeping the common (not-stale) path cheap. Manager-less games are
    /// the empty-grace reaper's job, handled separately (cleanup_empty_games).
    ///
    /// #128 — Additionally, games in RUNNING phase with an unresolvable manager
    /// socket are evicted once stale, even if bots still count as connected. This
    /// prevents crashed manager sessions from leaving zombies (the manager dies
    /// mid-game, never sends LEAVE, so empty_grace never triggers).
    /// While real players are connected the game is kept. The TTL runs from the
    /// last disconnect, which mark_player_disconnected records.
    /// RESET is emitted to the room before removal so the room is notified.
    /// Games explicitly left running from the console have their own deadline.
    pub fn evict_stale_games(&mut self, io: &SocketIo) {
        let now = get_now_ms();

        let mut stale_games: Vec<String> = Vec::new();
        let mut games_to_reset = Vec::new();

        for game_ref in self.games_by_id.values() {
            let mut game = Self::lock_game_recover(game_ref);
            if let Some(detached_at_ms) = game.console_detached_at_ms {
                if now.saturating_sub(detached_at_ms) >= CONSOLE_DETACH_GRACE_MS {
                    games_to_reset.push(game.game_id.clone());
                }
                continue;
            }
            if !game.is_stale(now) {
                continue;
            }

            let manager_alive = game
                .manager_socket_id
                .parse()
                .ok()
                .and_then(|sid| io.get_socket(sid))
                .is_some();

            // #128: Check if this is a RUNNING game with an unresolvable manager.
            // If so, evict unless real players are still connected.
            let is_running = game.engine.phase != GamePhase::ShowRoom
                && game.engine.phase != GamePhase::Finished;

            if is_running && !manager_alive && game.has_connected_humans() {
                game.touch();
            } else if is_running && !manager_alive {
                warn!(
                    "Evicting abandoned RUNNING game: gameId={}, phase={:?}, \
                     manager_socket_id={}, last_activity_ms={}, now_ms={}",
                    game.game_id,
                    game.engine.phase,
                    game.manager_socket_id,
                    game.last_activity_ms,
                    now
                );
                games_to_reset.push(game.game_id.clone());
            } else if game.has_connected_humans() {
                // Original #85 Guard: skip if humans are still connected
                continue;
            } else if manager_alive {
                // Original #85 Guard: skip if manager still alive
                continue;
            } else {
                // Stale with no connected players and no manager: normal eviction
                stale_games.push(game.game_id.clone());
            }
        }

        // Handle normal stale games (no players, no manager, not RUNNING)
        for game_id in stale_games {
            self.remove_game(&game_id);
        }

        // Emit RESET to the room before removal
        // (same pattern as register_end_game, ensuring all registry indices are cleaned)
        for game_id in games_to_reset {
            // Emit RESET to notify displays still in the room
            io.to(game_id.clone())
                .emit(
                    constants::game::RESET,
                    &("errors:game.managerDisconnected", &game_id),
                )
                .ok();

            // Remove via canonical path (cleans all indices: games_by_id, games_by_code,
            // socket_to_game for players + manager, metrics, and empty_games)
            self.remove_game(&game_id);
        }
    }
    /// Remove a game from the registry by game_id. Returns true if the game was found and removed,
    /// false otherwise (silent no-op pattern per Node parity).
    pub fn remove_game(&mut self, game_id: &str) -> bool {
        self.remove_game_with_reason(game_id, "abandoned")
    }

    pub(crate) fn remove_game_with_reason(&mut self, game_id: &str, reason: &str) -> bool {
        self.empty_games.retain(|e| e.game_id != game_id);

        // Try to find the game by id and remove it
        if let Some(game_ref) = self.games_by_id.get(game_id).cloned() {
            let mut game = Self::lock_game_recover(&game_ref);
            game.removal_signal.take();
            // Legacy snapshots can retain the scores without the per-round statistics.
            let partial = !matches!(game.engine.phase, GamePhase::ShowRoom | GamePhase::Finished)
                && (!game.engine.question_stats.is_empty()
                    || game
                        .engine
                        .players
                        .iter()
                        .any(|p| p.is_bot != Some(true) && p.points > 0));
            Self::queue_result(&mut self.result_outbox, &game, partial.then_some(reason));
            if partial {
                self.finale_snapshot_saved.notify_one();
            }
            self.games_by_id.remove(game_id);
            // FINISHED remains registered for podium reloads until this removal.
            crate::socket::manager::theme::forget_game_theme(game_id);
            if self.result_outbox.get(game_id).is_some_and(Option::is_none) {
                self.result_outbox.remove(game_id);
            }
            // Older snapshots can carry duplicate codes.
            if self
                .games_by_code
                .get(&game.invite_code)
                .is_some_and(|indexed| std::sync::Arc::ptr_eq(indexed, &game_ref))
            {
                self.games_by_code.remove(&game.invite_code);
            }
            // Remove all players from the socket_to_game index
            for player in &game.players {
                self.socket_to_game.remove(&player.id);
            }
            // Also remove the manager socket (defensive; may not be indexed)
            self.socket_to_game.remove(&game.manager_socket_id);
            // Drop the dead game's metrics ring (~5KB/game leak otherwise)
            crate::socket::metrics::clear_room(game_id);
            return true;
        }
        false
    }

    /// `lobby_hard_remove`: caller-controlled override for the ShowRoom
    /// branch. Transport disconnects (#83) pass false — a flaky connection
    /// must keep the roster slot in the lobby too, not just mid-game.
    /// Intentional player:leave still passes true (Node parity: lobby leave
    /// = removePlayer). Non-ShowRoom phases always keep the slot regardless.
    ///
    /// Third tuple element is the player's SOCKET id (not client_id) — the
    /// manager roster (#84) keys players by socket id, and REMOVE_PLAYER
    /// must carry the same id the roster was built with.
    pub fn mark_player_disconnected(
        &mut self,
        socket_id: &str,
        lobby_hard_remove: bool,
    ) -> Option<(String, String, String, usize, bool)> {
        for game_ref in self.socket_lookup_candidates(socket_id) {
            let mut game = game_ref.lock().unwrap();

            if let Some(player_index) = game
                .players
                .iter()
                .position(|player| player.id == socket_id)
            {
                let removed_player_socket_id = game.players[player_index].id.clone();
                let client_id = game.players[player_index].client_id.clone();
                let was_connected = game.players[player_index].connected;

                let removed = if game.engine.phase == razzoozle_engine::state::GamePhase::ShowRoom
                    && lobby_hard_remove
                {
                    game.players.remove(player_index);
                    game.engine.players.retain(|player| player.id != socket_id);
                    game.engine.current_answers.remove(&client_id);
                    game.engine.answer_order.retain(|cid| cid != &client_id);
                    game.player_item_inventories.remove(&client_id);
                    game.pyramid_skipped_question_by_player.remove(&client_id);
                    true
                } else {
                    // Keep slot: mid-game, or lobby transport-disconnect grace (#83).
                    game.players[player_index].connected = false;
                    if let Some(eng_pos) =
                        game.engine.players.iter().position(|p| p.id == socket_id)
                    {
                        game.engine.players[eng_pos].connected = false;
                    }
                    false
                };

                // Both idle deadlines run from the moment the last real player
                // left, not from the last time a sweep saw them connected.
                let last_human_left = was_connected && !game.has_connected_humans();
                if last_human_left {
                    game.touch();
                }
                if was_connected
                    && game.selected_modes.experience_mode == Some(ExperienceMode::PyramidClimb)
                    && game.engine.phase == GamePhase::SelectAnswer
                {
                    if lobby_hard_remove {
                        maybe_advance_pyramid(&game);
                    } else if let Some(abort) = game.cooldown_abort.clone() {
                        let game_ref = Arc::downgrade(&game_ref);
                        let socket_id = removed_player_socket_id.clone();
                        let retry_at = Instant::now() + PYRAMID_RECONNECT_GRACE;
                        tokio::spawn(async move {
                            sleep_until(retry_at).await;
                            if let Some(game_ref) = game_ref.upgrade() {
                                let game = game_ref.lock().unwrap();
                                // Only this answer window and this transport loss may trigger a reveal.
                                if game
                                    .cooldown_abort
                                    .as_ref()
                                    .is_some_and(|current| Arc::ptr_eq(current, &abort))
                                    && game
                                        .players
                                        .iter()
                                        .any(|p| p.id == socket_id && !p.connected)
                                {
                                    maybe_advance_pyramid(&game);
                                }
                            }
                        });
                    }
                }

                let result = (
                    game.game_id.clone(),
                    game.manager_socket_id.clone(),
                    removed_player_socket_id,
                    game.players.len(),
                    removed,
                );
                drop(game);
                if last_human_left {
                    if let Some(entry) = self.empty_games.iter_mut().find(|e| e.game_id == result.0)
                    {
                        entry.marked_at_ms = get_now_ms();
                    }
                }
                // Either way this socket_id is dead: hard-removed, or kept as
                // a disconnected slot that will get a BRAND NEW socket_id on
                // reconnect (this one is never looked up again).
                self.socket_to_game.remove(socket_id);
                return Some(result);
            }
        }

        None
    }

    /// Updates the player's team in the lobby and returns their updated snapshot plus the
    /// game_id/manager_socket_id a caller needs to broadcast MANAGER.NEW_PLAYER
    /// / PLAYER.UPDATE_LEADERBOARD (the Game is locked here anyway, so reading
    /// them out costs nothing extra). No broadcast happens here.
    pub fn set_player_team(
        &self,
        socket_id: &str,
        team_id: String,
    ) -> Option<(Player, String, String)> {
        for game_ref in self.socket_lookup_candidates(socket_id) {
            let mut game = game_ref.lock().unwrap();
            if game.engine.phase != GamePhase::ShowRoom {
                continue;
            }

            if let Some(pos) = game.players.iter().position(|p| p.id == socket_id) {
                game.players[pos].team_id = Some(team_id.clone());
                if let Some(player) = game.engine.players.iter_mut().find(|p| p.id == socket_id) {
                    player.team_id = Some(team_id);
                }
                return Some((
                    game.players[pos].clone(),
                    game.game_id.clone(),
                    game.manager_socket_id.clone(),
                ));
            }
        }
        None
    }

    /// Updates the player's avatar and returns their updated snapshot plus the
    /// game_id/manager_socket_id (see set_player_team above). An invalid avatar
    /// is rejected and leaves the previous one in place. No broadcast happens
    /// here.
    pub fn set_player_avatar(
        &self,
        socket_id: &str,
        avatar: String,
    ) -> Result<Option<(Player, String, String)>, &'static str> {
        Self::validate_avatar(&avatar)?;
        for game_ref in self.socket_lookup_candidates(socket_id) {
            let mut game = game_ref.lock().unwrap();

            if let Some(pos) = game.players.iter().position(|p| p.id == socket_id) {
                game.players[pos].avatar = Some(avatar.clone());
                if let Some(player) = game.engine.players.iter_mut().find(|p| p.id == socket_id) {
                    player.avatar = Some(avatar);
                }
                return Ok(Some((
                    game.players[pos].clone(),
                    game.game_id.clone(),
                    game.manager_socket_id.clone(),
                )));
            }
        }
        Ok(None)
    }
}
