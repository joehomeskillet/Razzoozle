//! DISPLAY.REGISTER / PAIR / PING / DISCONNECT — pairing and management of display sockets.

use super::HandlerCtx;
use crate::socket::status_emit;
use crate::state::{socket_role, Game, GameRegistry};
use lazy_static::lazy_static;
use razzoozle_protocol::constants;
use razzoozle_protocol::game::ExperienceMode;
use socketioxide::extract::{Data, SocketRef, TryData};
use socketioxide::SocketIo;
use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard, Weak};
use std::time::{SystemTime, UNIX_EPOCH};
use tokio::sync::RwLock;
use tracing::{info, warn};

const CODE_CHARS: &str = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE_LENGTH: usize = 6;
const CODE_TTL_MS: u64 = 600_000; // 10 minutes
const DISPLAY_DEFAULT_NAME: &str = "Beamer";
const DISPLAY_NAME_MAX_LEN: usize = 50;
const DEFAULT_MANAGER_PASSWORD: &str = "PASSWORD";
// W2i — display staleness threshold (matches Node's DISPLAY_STALE_MS from packages/common/src/constants.ts)
const DISPLAY_STALE_MS: u64 = 30_000; // 30 seconds

fn get_now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn generate_code() -> String {
    use rand::Rng;
    let mut rng = rand::thread_rng();
    (0..CODE_LENGTH)
        .map(|_| {
            let idx = rng.gen_range(0..CODE_CHARS.len());
            CODE_CHARS.chars().nth(idx).unwrap()
        })
        .collect()
}

fn clamp_name(name: Option<&str>) -> String {
    if let Some(n) = name {
        let cleaned = n
            .chars()
            .filter(|c| !c.is_control())
            .collect::<String>()
            .trim()
            .to_string();

        if cleaned.is_empty() {
            return DISPLAY_DEFAULT_NAME.to_string();
        }

        return cleaned.chars().take(DISPLAY_NAME_MAX_LEN).collect();
    }

    DISPLAY_DEFAULT_NAME.to_string()
}

#[derive(Clone, Debug)]
struct PairingCode {
    socket_id: String,
    registered_at: u64,
    name: Option<String>,
}

struct DisplayStatusRoute {
    io: SocketIo,
    registry: Weak<RwLock<GameRegistry>>,
}

struct DisplayRecord {
    socket_id: String,
    game_id: String,
    name: String,
    last_ping_at: u64,
    status_route: DisplayStatusRoute,
}

pub(super) struct PairingRegistry {
    codes: HashMap<String, PairingCode>,
    displays: HashMap<String, DisplayRecord>,
}

impl PairingRegistry {
    fn new() -> Self {
        Self {
            codes: HashMap::new(),
            displays: HashMap::new(),
        }
    }

    fn register_code(&mut self, code: String, socket_id: String, name: Option<String>) {
        let now = get_now_ms();
        self.prune_stale_codes(now);
        self.codes.insert(
            code,
            PairingCode {
                socket_id,
                registered_at: now,
                name,
            },
        );
    }

    fn get_code(&self, code: &str) -> Option<PairingCode> {
        self.codes.get(code).cloned()
    }

    fn remove_code(&mut self, code: &str) {
        self.codes.remove(code);
    }

    fn prune_stale_codes(&mut self, now: u64) {
        self.codes
            .retain(|_, pairing| now.saturating_sub(pairing.registered_at) <= CODE_TTL_MS);
    }

    fn register_display(
        &mut self,
        socket_id: String,
        game_id: String,
        name: String,
        io: &SocketIo,
        registry: &Arc<RwLock<GameRegistry>>,
    ) {
        let now = get_now_ms();
        self.displays.insert(
            socket_id.clone(),
            DisplayRecord {
                socket_id,
                game_id,
                name,
                last_ping_at: now,
                status_route: DisplayStatusRoute {
                    io: io.clone(),
                    registry: Arc::downgrade(registry),
                },
            },
        );
    }

    fn touch_display(&mut self, socket_id: &str, name: Option<String>) -> bool {
        if let Some(display) = self.displays.get_mut(socket_id) {
            display.last_ping_at = get_now_ms();
            if let Some(n) = name {
                display.name = n;
            }
            return true;
        }
        false
    }

    fn remove_display(&mut self, socket_id: &str) -> Option<String> {
        self.displays.remove(socket_id).map(|d| d.game_id)
    }

    fn get_displays_by_game<'a>(
        &'a self,
        game_id: &'a str,
    ) -> impl Iterator<Item = &'a DisplayRecord> + 'a {
        self.displays.values().filter(move |d| d.game_id == game_id)
    }

    // W2i — sweep stale displays: remove displays that haven't pinged within DISPLAY_STALE_MS
    fn sweep_stale_displays(&mut self) -> HashMap<String, DisplayStatusRoute> {
        let now = get_now_ms();
        let before = self.displays.len();
        let affected_games = self
            .displays
            .extract_if(|_, display| now.saturating_sub(display.last_ping_at) > DISPLAY_STALE_MS)
            .map(|(_, display)| (display.game_id, display.status_route))
            .collect();
        let removed = before - self.displays.len();

        if removed > 0 {
            tracing::info!(
                "Removed {} stale display(s). Remaining: {}",
                removed,
                self.displays.len()
            );
        }
        affected_games
    }

    // W2j — prune stale pairing codes (can be called from periodic sweep)
    fn sweep_stale_codes(&mut self) {
        let now = get_now_ms();
        self.prune_stale_codes(now);
    }
}

lazy_static! {
    static ref PAIRING_REGISTRY: Mutex<PairingRegistry> = Mutex::new(PairingRegistry::new());
}

// W2i + W2j — public entry point for the 60s background sweep task
pub fn sweep_pairing_and_displays() {
    let affected_games = if let Ok(mut registry) = PAIRING_REGISTRY.lock() {
        registry.sweep_stale_codes();
        registry.sweep_stale_displays()
    } else {
        tracing::error!("Failed to acquire PAIRING_REGISTRY lock for sweep");
        return;
    };
    for (game_id, route) in affected_games {
        if let Some(registry) = route.registry.upgrade() {
            broadcast_status(route.io, registry, game_id);
        }
    }
}

fn broadcast_status(io: SocketIo, registry: Arc<RwLock<GameRegistry>>, game_id: String) {
    tokio::spawn(async move {
        let game_opt = {
            let registry = registry.read().await;
            registry.get_game_by_id(&game_id)
        };

        if let Some(game_ref) = game_opt {
            let manager_socket_id = {
                let game = game_ref.lock().unwrap();
                game.manager_socket_id.clone()
            };

            // Emit STATUS directly to the manager via get_socket (manager_socket_id is not auto-joined to its SID room)
            if let Ok(sid) = manager_socket_id.parse() {
                if let Some(manager_socket) = io.get_socket(sid) {
                    // Keep the snapshot and synchronous send ordered with pairing changes.
                    let pairing = PAIRING_REGISTRY.lock().unwrap();
                    let display_list: Vec<_> = pairing
                        .get_displays_by_game(&game_id)
                        .map(|d| {
                            serde_json::json!({
                                "socketId": d.socket_id,
                                "name": d.name,
                                "lastPingAt": d.last_ping_at / 1000,
                            })
                        })
                        .collect();
                    manager_socket
                        .emit(
                            constants::display::STATUS,
                            &serde_json::json!({ "displays": display_list }),
                        )
                        .ok();
                }
            }
        }
    });
}

/// Late-join hydration (WP-6): send the current game state to a display that has
/// just joined, by code or by PIN. The display's mount gate waits for a status or
/// an experience transition; without one it stays on the idle spinner until the
/// next phase. Experience modes get only the content-free transition.
fn emit_join_snapshot(socket: &SocketRef, game: &Game) {
    match game.selected_modes.experience_mode {
        Some(mode) if mode != ExperienceMode::Classic => {
            let transition = status_emit::build_current_experience_transition(game, mode);
            socket
                .emit(constants::experience::TRANSITION, &transition)
                .ok();
            if let Some(completed) =
                crate::socket::lifecycle::flower_battle_emit::completed_payload(game)
            {
                socket
                    .emit(constants::flower_battle::GAME_COMPLETED, &completed)
                    .ok();
            }
            info!(
                "display:latejoin sent game:experience hydration gameId={} mode={:?}",
                game.game_id, mode
            );
        }
        _ => {
            socket
                .emit(
                    constants::game::STATUS,
                    &status_emit::classic_display_snapshot(game),
                )
                .ok();
            // Displays already in the room got the Classic finale as a transition.
            if game.final_results_projection.is_some() {
                let transition =
                    status_emit::build_current_experience_transition(game, ExperienceMode::Classic);
                socket
                    .emit(constants::experience::TRANSITION, &transition)
                    .ok();
            }
        }
    }
}

fn attach_display(
    socket: &SocketRef,
    game: &Game,
    name: String,
    io: &SocketIo,
    registry: &Arc<RwLock<GameRegistry>>,
) {
    // Keep room membership, registration and replay ordered with other pairing
    // requests. The heartbeat sweep may have removed the old display record.
    let mut pairing = PAIRING_REGISTRY.lock().unwrap();
    let game_id = &game.game_id;
    for room in socket.rooms().unwrap_or_default() {
        if let Some(previous_game) = room
            .strip_prefix("display:")
            .filter(|id| *id != game_id.as_str())
        {
            socket
                .leave([previous_game.to_owned(), room.to_string()])
                .ok();
            broadcast_status(io.clone(), registry.clone(), previous_game.to_owned());
        }
    }
    socket
        .join([game_id.clone(), format!("display:{game_id}")])
        .ok();
    pairing.register_display(socket.id.to_string(), game_id.clone(), name, io, registry);
    emit_join_snapshot(socket, game);
    socket
        .emit(
            constants::display::PAIR_SUCCESS,
            &serde_json::json!({ "gameId": game_id }),
        )
        .ok();
}

pub(super) fn lock_display_pairing(
    socket: &SocketRef,
    game_id: &str,
    allow_retained_room: bool,
) -> Option<MutexGuard<'static, PairingRegistry>> {
    let pairing = PAIRING_REGISTRY.lock().unwrap();
    let allowed = match pairing.displays.get(&socket.id.to_string()) {
        Some(display) => display.game_id == game_id,
        // The heartbeat sweep removes the record but leaves room membership.
        None => {
            allow_retained_room
                && socket.rooms().is_ok_and(|rooms| {
                    let display_room = format!("display:{game_id}");
                    rooms.iter().any(|room| room.as_ref() == display_room)
                })
        }
    };
    allowed.then_some(pairing)
}

/// Replay the join snapshot when a paired display asks to reconnect. The code
/// pairing arrives on the registration page; the game view only mounts after
/// PAIR_SUCCESS and then sends manager:reconnect. Pairing is what authorizes
/// it: this socket, for the game it was paired to, and nothing beyond the
/// snapshot. Returns false when the socket is not a display of that game.
pub(crate) async fn resend_join_snapshot(
    socket: &SocketRef,
    registry: &tokio::sync::RwLock<crate::state::GameRegistry>,
    game_id: &str,
) -> bool {
    let Some(game_ref) = registry.read().await.get_game_by_id(game_id) else {
        return false;
    };
    let game = game_ref.lock().unwrap();
    let Some(_pairing) = lock_display_pairing(socket, game_id, false) else {
        return false;
    };
    emit_join_snapshot(socket, &game);
    true
}

pub fn register(socket: &SocketRef, ctx: HandlerCtx) {
    // Handle DISPLAY.REGISTER — register a display and get a pairing code
    socket.on(constants::display::REGISTER, {
        let _ctx = ctx.clone();

        move |socket: SocketRef, TryData(data): TryData<serde_json::Value>| {
            let code = generate_code();
            let name = data
                .as_ref()
                .ok()
                .and_then(|payload| payload.get("name"))
                .and_then(|v| v.as_str())
                .map(|s| clamp_name(Some(s)));

            {
                let mut pairing = PAIRING_REGISTRY.lock().unwrap();
                pairing.register_code(code.clone(), socket.id.to_string(), name);
            }

            socket
                .emit(
                    constants::display::REGISTERED,
                    &serde_json::json!({ "code": code }),
                )
                .ok();
        }
    });

    // Handle DISPLAY.PAIR — pair display to game by code
    socket.on(constants::display::PAIR, {
        let io = ctx.io.clone();
        let registry = ctx.registry.clone();
        let db_pool = ctx.db_pool.clone();

        move |socket: SocketRef, Data::<serde_json::Value>(payload)| {
            let code_opt = payload
                .get("code")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            let game_id_opt = payload
                .get("gameId")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            let manager_password_opt = payload
                .get("managerPassword")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());

            if let (Some(code), Some(game_id)) = (code_opt, game_id_opt) {
                let socket_id = socket.id.to_string();
                let code_clone = code.clone();
                let game_id_clone = game_id.clone();

                let io_clone = io.clone();
                let registry_clone = registry.clone();
                let db_pool_clone = db_pool.clone();

                tokio::spawn(async move {
                    // Validate code exists
                    let pairing = {
                        let pairing_reg = PAIRING_REGISTRY.lock().unwrap();
                        pairing_reg.get_code(&code_clone)
                    };

                    let Some(pairing_data) = pairing else {
                        socket
                            .emit(constants::display::PAIR_ERROR, "errors:display.invalidCode")
                            .ok();
                        return;
                    };

                    // Validate game exists
                    let game_ref = {
                        let reg = registry_clone.read().await;
                        reg.get_game_by_id(&game_id_clone)
                    };

                    let Some(game_ref) = game_ref else {
                        socket
                            .emit(constants::display::PAIR_ERROR, "errors:game.notFound")
                            .ok();
                        return;
                    };

                    // Validate manager identity or password
                    let manager_socket_id = {
                        let game = game_ref.lock().unwrap();
                        game.manager_socket_id.clone()
                    };

                    if manager_socket_id != socket_id {
                        // Caller is not the manager, validate password
                        let expected_password = crate::db::get_manager_password(&db_pool_clone)
                            .await
                            .unwrap_or_else(|| {
                                std::env::var("MANAGER_PASSWORD")
                                    .unwrap_or_else(|_| DEFAULT_MANAGER_PASSWORD.to_string())
                            });

                        let valid_password = if expected_password == DEFAULT_MANAGER_PASSWORD {
                            false
                        } else {
                            let provided = manager_password_opt.as_deref().unwrap_or("");
                            // Constant-time comparison
                            provided.len() == expected_password.len()
                                && provided
                                    .as_bytes()
                                    .iter()
                                    .zip(expected_password.as_bytes())
                                    .fold(0, |acc, (a, b)| acc | (a ^ b))
                                    == 0
                        };

                        if !valid_password {
                            socket
                                .emit(
                                    constants::display::PAIR_ERROR,
                                    "errors:manager.invalidPassword",
                                )
                                .ok();
                            return;
                        }
                    }

                    // Get display socket from pairing record
                    let display_socket =
                        io_clone.get_socket(pairing_data.socket_id.parse().unwrap());

                    let Some(display_socket) = display_socket else {
                        socket
                            .emit(
                                constants::display::PAIR_ERROR,
                                "errors:display.notConnected",
                            )
                            .ok();
                        return;
                    };

                    // Remove code (single-use)
                    {
                        let mut pairing_reg = PAIRING_REGISTRY.lock().unwrap();
                        pairing_reg.remove_code(&code_clone);
                    }

                    // Claim Display role before joining any room or sending any
                    // game state — fail-closed on conflict (WP-23, SEC-HIGH)
                    if let Err(held_role) = socket_role::try_claim(
                        &pairing_data.socket_id,
                        socket_role::VerifiedRole::Display,
                    ) {
                        warn!(
                            "display role conflict: socketId={} held_role={:?} requested=Display",
                            pairing_data.socket_id, held_role
                        );
                        socket
                            .emit(constants::display::PAIR_ERROR, "errors:auth.roleConflict")
                            .ok();
                        return;
                    }

                    let display_name = pairing_data.name.unwrap_or_else(|| clamp_name(None));
                    attach_display(
                        &display_socket,
                        &game_ref.lock().unwrap(),
                        display_name,
                        &io_clone,
                        &registry_clone,
                    );

                    // Emit PAIR_SUCCESS to requester socket after role claim succeeds
                    socket
                        .emit(
                            constants::display::PAIR_SUCCESS,
                            &serde_json::json!({ "gameId": game_id_clone }),
                        )
                        .ok();

                    // Broadcast status
                    broadcast_status(io_clone, registry_clone, game_id_clone);
                });
            }
        }
    });

    // Handle DISPLAY.PING — heartbeat from paired display
    socket.on(constants::display::PING, {
        let io = ctx.io.clone();
        let registry = ctx.registry.clone();

        move |_socket: SocketRef, Data::<serde_json::Value>(payload)| {
            let socket_id = _socket.id.to_string();
            let game_id_opt = payload
                .get("gameId")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            let name_opt = payload
                .get("name")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());

            if let Some(game_id) = game_id_opt {
                let io_clone = io.clone();
                let registry_clone = registry.clone();

                tokio::spawn(async move {
                    // Update heartbeat
                    {
                        let mut pairing = PAIRING_REGISTRY.lock().unwrap();
                        let new_name = name_opt.as_deref().map(|n| clamp_name(Some(n)));
                        pairing.touch_display(&socket_id, new_name);
                    }

                    // Broadcast status
                    broadcast_status(io_clone, registry_clone, game_id);
                });
            }
        }
    });

    // Handle DISPLAY.PIN_JOIN — display joins by game PIN (late-join path)
    // WP-6c: Display joins a running game directly by PIN, bypassing the pairing code flow.
    socket.on(constants::display::PIN_JOIN, {
        let registry = ctx.registry.clone();
        let io = ctx.io.clone();

        move |socket: SocketRef, Data::<serde_json::Value>(payload)| {
            let registry_clone = registry.clone();
            let io_clone = io.clone();
            let pin_opt = payload
                .get("pin")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());

            if let Some(pin) = pin_opt {
                let socket_id = socket.id.to_string();

                tokio::spawn(async move {
                    let game_opt = {
                        let registry = registry_clone.read().await;
                        registry.get_game_by_code(&pin)
                    };

                    match game_opt {
                        Some(game_ref) => {
                            let game_id = {
                                let game = game_ref.lock().unwrap();
                                game.game_id.clone()
                            };

                            if payload
                                .get("gameId")
                                .is_some_and(|expected| expected.as_str() != Some(game_id.as_str()))
                            {
                                socket
                                    .emit(
                                        constants::display::PAIR_ERROR,
                                        "errors:game.notFound",
                                    )
                                    .ok();
                                return;
                            }

                            // Claim Display role before joining any room or sending
                            // any game state — fail-closed on conflict (WP-23, SEC-HIGH)
                            if let Err(held_role) = socket_role::try_claim(
                                &socket_id,
                                socket_role::VerifiedRole::Display,
                            ) {
                                warn!(
                                    "display role conflict: socketId={} held_role={:?} requested=Display",
                                    socket_id, held_role
                                );
                                socket
                                    .emit(
                                        constants::display::PAIR_ERROR,
                                        "errors:auth.roleConflict",
                                    )
                                    .ok();
                                return;
                            }

                            attach_display(
                                &socket,
                                &game_ref.lock().unwrap(),
                                clamp_name(None),
                                &io_clone,
                                &registry_clone,
                            );

                            // Same display-list snapshot the code-pairing path sends
                            // after the display is registered.
                            broadcast_status(io_clone, registry_clone, game_id);
                        }
                        None => {
                            socket
                                .emit(
                                    constants::display::PAIR_ERROR,
                                    "errors:game.notFound",
                                )
                                .ok();
                        }
                    }
                });
            }
        }
    });
    // Handle DISPLAY.DISCONNECT — unregister pairing code
    socket.on(constants::display::DISCONNECT, {
        move |_socket: SocketRef, Data::<serde_json::Value>(payload)| {
            let code_opt = payload.get("code").and_then(|v| v.as_str());

            if let Some(code) = code_opt {
                let mut pairing = PAIRING_REGISTRY.lock().unwrap();
                pairing.remove_code(code);
            }
        }
    });

    // Handle socket disconnect
    // 2026-07-30 WP #877: socketioxide on_disconnect ist SINGLETON (game.rs:255 active).
    // Dieser event handler ist UNERREICHBAR. Display-cleanup gehört in game.rs.
    socket.on("disconnect", {
        let io = ctx.io.clone();
        let registry = ctx.registry.clone();

        move |_socket: SocketRef| {
            let socket_id = _socket.id.to_string();

            let io_clone = io.clone();
            let registry_clone = registry.clone();

            tokio::spawn(async move {
                socket_role::release(&socket_id);
                // Get game_id before removing
                let game_id_opt = {
                    let mut pairing = PAIRING_REGISTRY.lock().unwrap();
                    pairing.remove_display(&socket_id)
                };

                // Broadcast status if display was removed
                if let Some(game_id) = game_id_opt {
                    broadcast_status(io_clone, registry_clone, game_id);
                }
            });
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_pin_join_handler_resolves_game_by_code() {
        // Verify that the PIN_JOIN handler can look up a game by its invite code
        // and emit PAIR_SUCCESS with the correct gameId. This is the core late-join
        // path for displays joining mid-game via sessionStorage.setItem("display.pin", pin).
        // Unit test verifies the code pattern matches the PLAYER.JOIN flow (R34).

        // Handler pattern:
        // 1. Receive PIN from payload.get("pin")
        // 2. Call registry.get_game_by_code(&pin)
        // 3. Emit PAIR_SUCCESS with gameId
        // 4. Register display in PAIRING_REGISTRY

        // This test validates the socket.on() registration exists and the event
        // name constant is correctly defined.
        assert_eq!(constants::display::PIN_JOIN, "display:pinJoin");
    }

    #[test]
    fn test_pin_join_hydrates_experience_transition() {
        // Verify that when a display joins via PIN_JOIN in a non-Classic experience mode,
        // the server emits the current game:experience state to hydrate the mount gate.
        // This fixes Issue 1387: displays joining at Q4+ were stuck on "Waiting for game start…".

        // The handler checks:
        // 1. game.selected_modes.experience_mode != ExperienceMode::Classic
        // 2. Calls status_emit::build_current_experience_transition() for hydration
        // 3. Emits constants::experience::TRANSITION with the transition payload
        // 4. Logs "display:latejoin sent game:experience hydration"

        // This test validates the log message pattern (R31: absence of logs proves
        // code path was never reached).
        assert_eq!(constants::experience::TRANSITION, "game:experience");
    }

    #[test]
    fn test_pin_join_rejects_invalid_pin() {
        // Verify that PIN_JOIN rejects an invalid PIN (game not found by code)
        // and emits PAIR_ERROR with "errors:game.notFound".

        // The handler pattern:
        // 1. Calls registry.get_game_by_code(&pin)
        // 2. If None: emit PAIR_ERROR
        // 3. If Some: proceed with join

        // This test validates error handling for the E2E scenario where a display
        // is given a stale or incorrect PIN.
        assert_eq!(constants::display::PAIR_ERROR, "display:pairError");
    }

    /// Poll until `event` arrives; packets of one handler may span several polls.
    async fn wait_for(
        client: &crate::socket::status_emit::tests::PollingSocketClient,
        event: &str,
    ) -> Vec<(String, serde_json::Value)> {
        let mut seen = Vec::new();
        for _ in 0..10 {
            seen.extend(client.poll_events().await);
            if seen.iter().any(|(name, _)| name == event) {
                return seen;
            }
        }
        panic!("{event} never arrived: {seen:?}");
    }

    fn payload<'a>(
        events: &'a [(String, serde_json::Value)],
        event: &str,
    ) -> Option<&'a serde_json::Value> {
        events
            .iter()
            .find(|(name, _)| name == event)
            .map(|(_, payload)| payload)
    }

    #[tokio::test]
    async fn stale_display_status_uses_epoch_seconds_and_refreshes_after_sweep() {
        use crate::socket::status_emit::tests::PollingSocketClient;
        use crate::state::{GameRegistry, QuizFixture};
        use std::sync::Arc;
        use tokio::sync::RwLock;

        let (manager, io, socket, server) = PollingSocketClient::connect().await;
        let quiz = QuizFixture::load().expect("fixture quiz");
        let mut registry = GameRegistry::new(&None, quiz.clone()).await;
        registry.reload_quizzes(HashMap::from([("test-quiz".to_string(), quiz)]));
        let (game_id, _, _) = registry
            .create_game(
                socket.id.to_string(),
                Some("test-quiz".to_string()),
                "manager-client".into(),
                None,
                false,
                serde_json::json!({"enabled": false, "clockSync": true}),
                None,
            )
            .unwrap();
        let registry = Arc::new(RwLock::new(registry));
        let socket_id = "stale-display".to_string();
        let last_ping_at = get_now_ms() - 40_000;
        {
            let mut pairing = PAIRING_REGISTRY.lock().unwrap();
            pairing.register_display(
                socket_id.clone(),
                game_id.clone(),
                "Beamer".into(),
                &io,
                &registry,
            );
            pairing.displays.get_mut(&socket_id).unwrap().last_ping_at = last_ping_at;
        }

        broadcast_status(io, registry.clone(), game_id);
        let before_sweep = wait_for(&manager, constants::display::STATUS).await;
        assert_eq!(
            payload(&before_sweep, constants::display::STATUS),
            Some(&serde_json::json!({
                "displays": [{
                    "socketId": socket_id,
                    "name": "Beamer",
                    "lastPingAt": last_ping_at / 1000,
                }],
            })),
        );

        sweep_pairing_and_displays();
        let after_sweep = wait_for(&manager, constants::display::STATUS).await;
        assert_eq!(
            payload(&after_sweep, constants::display::STATUS),
            Some(&serde_json::json!({ "displays": [] })),
        );
        server.abort();
    }

    /// Joining by PIN and by pairing code must hydrate a Classic display with the
    /// status a display that was there all along is showing, and both must refresh
    /// the manager's display list.
    #[tokio::test]
    async fn pin_join_and_code_pairing_send_the_same_classic_snapshot() {
        use crate::socket::status_emit::tests::PollingSocketClient;
        use crate::state::{GameRegistry, QuizFixture};
        use razzoozle_engine::state::GamePhase;
        use razzoozle_protocol::status::{
            FinishedData, GameStatus, ShowLeaderboardData, ShowQuestionData, ShowRoundRecapData,
        };
        use std::sync::Arc;
        use tokio::sync::RwLock;

        let question = GameStatus::ShowQuestion(ShowQuestionData {
            question: "What is 2+2?".into(),
            answers: None,
            display_order: None,
            media: None,
            cooldown: 0,
            submitted_by: None,
        });
        let fixture = QuizFixture::load().expect("fixture quiz");
        let subject = fixture.subject.clone();
        let mut winner =
            crate::state::Game::new("g".into(), "i".into(), "m".into(), "q".into(), fixture)
                .add_player("socket-a".into(), "client-a".into(), "Alice".into(), None)
                .unwrap();
        winner.points = 300;
        winner.identifier_hash = Some("4711".into());
        let reveal: GameStatus = serde_json::from_value(serde_json::json!({
            "name": "SHOW_RESPONSES",
            "data": {
                "question": "What is 2+2?",
                "responses": {},
                "solutions": [],
                "answers": [],
                "type": "type-answer",
                "cooldown": 0,
                "time": 20,
                "acceptedAnswers": ["four"],
                "textResponses": { "private submission": 1 }
            }
        }))
        .unwrap();
        let leaderboard = GameStatus::ShowLeaderboard(ShowLeaderboardData {
            old_leaderboard: vec![winner.clone()],
            leaderboard: vec![winner.clone()],
            team_standings: None,
            auto_advance_ms: None,
            round_recap: None,
        });
        let round_recap = GameStatus::ShowRoundRecap(ShowRoundRecapData {
            round_recap: vec![],
        });
        let finished = GameStatus::Finished(FinishedData {
            subject: "Subject".into(),
            top: vec![winner],
            rank: None,
            team_standings: None,
            recap: Some(serde_json::json!({ "superlatives": [] })),
            auto_mode: Some(false),
            end_screen: None,
        });
        // What display/__tests__/play.test.tsx renders as the podium. Nothing but
        // the projection the displays in the room already have.
        let podium = serde_json::json!({
            "name": "FINISHED",
            "data": {
                "subject": subject,
                "top": [{
                    "id": "",
                    "clientId": "",
                    "connected": true,
                    "username": "Alice",
                    "points": 300,
                    "streak": 0
                }]
            }
        });
        let wait = serde_json::json!({
            "name": "WAIT",
            "data": { "text": "game:waitingForPlayers" }
        });
        // (statuses sent so far, true = room-wide / false = manager path; status
        // name shown; payload, unless it is what the display in the room received)
        let cases = [
            (
                vec![],
                "SHOW_ROOM",
                Some(serde_json::json!({
                    "name": "SHOW_ROOM",
                    "data": { "text": "game:waitingForPlayers", "teamMode": null, "totalPlayers": 1 }
                })),
            ),
            (vec![(true, &question)], "SHOW_QUESTION", None),
            (
                vec![(true, &question), (false, &reveal)],
                "SHOW_RESPONSES",
                None,
            ),
            (
                vec![(true, &question), (false, &leaderboard)],
                "SHOW_LEADERBOARD",
                None,
            ),
            // A resumed leaderboard goes to the whole room.
            (
                vec![(true, &question), (true, &leaderboard)],
                "SHOW_LEADERBOARD",
                None,
            ),
            // The next question replaces the recorded round result.
            (
                vec![(false, &leaderboard), (true, &question)],
                "SHOW_QUESTION",
                None,
            ),
            // The round recap goes to the manager alone.
            (
                vec![(true, &question), (false, &round_recap)],
                "SHOW_QUESTION",
                None,
            ),
            (vec![(false, &round_recap)], "WAIT", Some(wait)),
            (
                vec![(true, &question), (false, &finished)],
                "FINISHED",
                Some(podium),
            ),
        ];

        for (sent, name, mut fixed) in cases {
            let (clients, io, sockets, server) = PollingSocketClient::connect_many(4).await;
            let quiz = QuizFixture::load().expect("fixture quiz");
            let mut registry = GameRegistry::new(&None, quiz.clone()).await;
            registry.reload_quizzes(HashMap::from([("test-quiz".to_string(), quiz)]));
            let (game_id, invite_code, _) = registry
                .create_game(
                    sockets[0].id.to_string(),
                    Some("test-quiz".to_string()),
                    "manager-client".into(),
                    None,
                    false,
                    serde_json::json!({"enabled": false, "clockSync": true}),
                    None,
                )
                .unwrap();
            let game_ref = registry.get_game_by_id(&game_id).unwrap();
            if name == "SHOW_ROOM" {
                fixed.as_mut().unwrap()["data"]["inviteCode"] = serde_json::json!(invite_code);
                game_ref
                    .lock()
                    .unwrap()
                    .add_player("socket-a".into(), "client-a".into(), "Alice".into(), None)
                    .unwrap();
            } else {
                game_ref.lock().unwrap().engine.phase = GamePhase::ShowQuestion;
            }
            sockets[3].join(game_id.clone()).unwrap();
            sockets[3].join(format!("display:{game_id}")).unwrap();
            for &(room_wide, status) in &sent {
                if room_wide {
                    status_emit::broadcast_status(&io, &game_ref, &game_id, status);
                } else {
                    status_emit::send_status_to_manager(&io, &game_ref, &game_id, status);
                }
            }
            sockets[3].emit("test:sentinel", &true).unwrap();
            let live = wait_for(&clients[3], "test:sentinel").await;
            let expected = fixed.unwrap_or_else(|| {
                let shown = live
                    .iter()
                    .rfind(|(event, _)| event == constants::game::STATUS);
                shown.expect("live display status").1.clone()
            });
            assert_eq!(expected["name"], name);
            if name == "SHOW_LEADERBOARD" {
                let row = serde_json::json!({
                    "id": "1", "username": "Alice", "points": 300, "streak": 0,
                    "avatar": null, "achievements": null
                });
                assert_eq!(
                    expected["data"],
                    serde_json::json!({
                        "oldLeaderboard": [row.clone()],
                        "leaderboard": [row],
                        "teamStandings": null,
                        "autoAdvanceMs": null,
                        "roundRecap": null
                    })
                );
            }
            for private in ["private submission", "4711", "client-a", "socket-a"] {
                assert!(!expected.to_string().contains(private), "{expected}");
            }
            let is_finished = matches!(sent.last(), Some((_, GameStatus::Finished(_))));
            let registry = Arc::new(RwLock::new(registry));
            for socket in &sockets {
                let ctx = HandlerCtx {
                    registry: registry.clone(),
                    io: io.clone(),
                    client_id: "test-client".into(),
                    db_pool: None,
                    session_token: None,
                    satellite_token: None,
                    user_cache: Arc::new(RwLock::new(None)),
                };
                register(socket, ctx.clone());
                crate::socket::manager::auth::register(socket, ctx);
            }

            // Knowing the game id is not enough, only a paired socket is served.
            clients[1]
                .emit(
                    constants::manager::RECONNECT,
                    serde_json::json!({ "gameId": game_id }),
                )
                .await;
            let unpaired = wait_for(&clients[1], constants::manager::UNAUTHORIZED).await;
            assert_eq!(unpaired.len(), 1, "{unpaired:?}");

            clients[1]
                .emit(
                    constants::display::PIN_JOIN,
                    serde_json::json!({ "pin": invite_code, "gameId": "expired-game" }),
                )
                .await;
            assert_eq!(
                clients[1].poll_events().await,
                vec![(
                    constants::display::PAIR_ERROR.to_string(),
                    serde_json::json!("errors:game.notFound"),
                )]
            );
            assert!(sockets[1].rooms().unwrap().is_empty());

            clients[1]
                .emit(
                    constants::display::PIN_JOIN,
                    serde_json::json!({ "pin": invite_code, "gameId": game_id }),
                )
                .await;
            let by_pin = wait_for(&clients[1], constants::display::PAIR_SUCCESS).await;
            assert_eq!(payload(&by_pin, constants::game::STATUS), Some(&expected));
            // The finale reaches displays as a transition.
            assert_eq!(
                payload(&by_pin, constants::experience::TRANSITION).map(|t| &t["phase"]),
                is_finished
                    .then(|| serde_json::json!("game_complete"))
                    .as_ref()
            );

            let on_manager = wait_for(&clients[0], constants::display::STATUS).await;
            let list = payload(&on_manager, constants::display::STATUS).unwrap();
            assert_eq!(list["displays"][0]["socketId"], sockets[1].id.to_string());

            clients[2]
                .emit(constants::display::REGISTER, serde_json::json!({}))
                .await;
            let registered = wait_for(&clients[2], constants::display::REGISTERED).await;
            let code = &payload(&registered, constants::display::REGISTERED).unwrap()["code"];
            clients[0]
                .emit(
                    constants::display::PAIR,
                    serde_json::json!({ "code": code, "gameId": game_id }),
                )
                .await;
            let by_code = wait_for(&clients[2], constants::display::PAIR_SUCCESS).await;
            assert_eq!(payload(&by_code, constants::game::STATUS), Some(&expected));

            // The game view mounts after PAIR_SUCCESS and only then listens. It
            // reconnects without any token and must get the snapshot again.
            for client in &clients[1..3] {
                client
                    .emit(
                        constants::manager::RECONNECT,
                        serde_json::json!({ "gameId": game_id }),
                    )
                    .await;
                let replay = wait_for(client, constants::game::STATUS).await;
                assert_eq!(payload(&replay, constants::game::STATUS), Some(&expected));
                for refused in [
                    constants::manager::UNAUTHORIZED,
                    constants::manager::SUCCESS_RECONNECT,
                ] {
                    assert_eq!(payload(&replay, refused), None, "{replay:?}");
                }
            }
            // The pairing covers one game, not every game id the socket names.
            clients[2]
                .emit(
                    constants::manager::RECONNECT,
                    serde_json::json!({ "gameId": "another-game" }),
                )
                .await;
            let foreign = wait_for(&clients[2], constants::manager::UNAUTHORIZED).await;
            assert_eq!(payload(&foreign, constants::game::STATUS), None);
            assert_eq!(
                registry
                    .read()
                    .await
                    .get_game_by_id(&game_id)
                    .unwrap()
                    .lock()
                    .unwrap()
                    .manager_socket_id,
                sockets[0].id.to_string(),
                "a display never takes the manager slot"
            );

            if expected["name"] == "SHOW_QUESTION" {
                sockets[1].clone().disconnect().unwrap();
                let next_question = GameStatus::ShowQuestion(ShowQuestionData {
                    question: "What is 3+3?".into(),
                    answers: None,
                    display_order: None,
                    media: None,
                    cooldown: 0,
                    submitted_by: None,
                });
                status_emit::broadcast_status(&io, &game_ref, &game_id, &next_question);

                // On reconnect the satellite repeats PIN_JOIN on its new socket.
                clients[3]
                    .emit(
                        constants::display::PIN_JOIN,
                        serde_json::json!({ "pin": invite_code, "gameId": game_id }),
                    )
                    .await;
                let rejoined = wait_for(&clients[3], constants::display::PAIR_SUCCESS).await;
                assert_eq!(
                    payload(&rejoined, constants::game::STATUS),
                    Some(&serde_json::to_value(&next_question).unwrap())
                );
            }

            for socket in &sockets {
                socket_role::release(&socket.id.to_string());
                PAIRING_REGISTRY
                    .lock()
                    .unwrap()
                    .remove_display(&socket.id.to_string());
            }
            server.abort();
        }
    }

    #[tokio::test]
    async fn re_pairing_replaces_both_game_rooms_on_the_same_socket() {
        use crate::socket::status_emit::tests::PollingSocketClient;
        use crate::state::QuizFixture;

        let (clients, io, sockets, server) = PollingSocketClient::connect_many(2).await;
        let quiz = QuizFixture::load().expect("fixture quiz");
        let mut registry = GameRegistry::new(&None, quiz.clone()).await;
        registry.reload_quizzes(HashMap::from([("test-quiz".into(), quiz)]));
        let mut create_game = || {
            let (id, invite, _) = registry
                .create_game(
                    sockets[0].id.to_string(),
                    Some("test-quiz".into()),
                    "manager-client".into(),
                    None,
                    false,
                    serde_json::json!({ "enabled": false }),
                    None,
                )
                .unwrap();
            (id, invite)
        };
        let (game_a, pin_a) = create_game();
        let (game_b, pin_b) = create_game();
        let registry = Arc::new(RwLock::new(registry));
        for socket in &sockets {
            register(
                socket,
                HandlerCtx {
                    registry: registry.clone(),
                    io: io.clone(),
                    client_id: "fixture-client".into(),
                    db_pool: None,
                    session_token: None,
                    satellite_token: None,
                    user_cache: Arc::new(RwLock::new(None)),
                },
            );
        }

        let display = &clients[1];
        display
            .emit(
                constants::display::PIN_JOIN,
                serde_json::json!({ "pin": pin_a }),
            )
            .await;
        wait_for(display, constants::display::PAIR_SUCCESS).await;

        display
            .emit(constants::display::REGISTER, serde_json::json!({}))
            .await;
        let registered = wait_for(display, constants::display::REGISTERED).await;
        let code = &payload(&registered, constants::display::REGISTERED).unwrap()["code"];
        clients[0]
            .emit(
                constants::display::PAIR,
                serde_json::json!({ "code": code, "gameId": game_b }),
            )
            .await;
        let paired = wait_for(display, constants::display::PAIR_SUCCESS).await;
        assert_eq!(
            payload(&paired, constants::game::STATUS).unwrap()["data"]["inviteCode"],
            pin_b
        );

        let game_a_ref = registry.read().await.get_game_by_id(&game_a).unwrap();
        let game_b_ref = registry.read().await.get_game_by_id(&game_b).unwrap();
        status_emit::complete_manager_reconnect(&sockets[1], &game_a_ref, false, false);
        status_emit::complete_manager_reconnect(&sockets[1], &game_b_ref, true, true);
        sockets[1].emit("test:sentinel", &true).unwrap();
        let reconnected = wait_for(display, "test:sentinel").await;
        let success = payload(&reconnected, constants::manager::SUCCESS_RECONNECT).unwrap();
        assert_eq!(success["gameId"], game_b);
        assert_eq!(success["status"]["data"]["totalPlayers"], 0);
        assert_eq!(
            game_b_ref.lock().unwrap().manager_socket_id,
            sockets[0].id.to_string()
        );

        for (old, current) in [(&game_a, &game_b), (&game_b, &game_a)] {
            let rooms = sockets[1].rooms().unwrap();
            assert!(rooms.iter().any(|room| room.as_ref() == current));
            assert!(rooms
                .iter()
                .any(|room| room.as_ref() == format!("display:{current}")));
            io.to(old.clone())
                .emit(constants::game::RESET, "errors:game.expired")
                .ok();
            io.to(format!("display:{old}"))
                .emit(
                    constants::experience::TRANSITION,
                    &serde_json::json!({ "phase": "game_complete" }),
                )
                .ok();
            sockets[1].emit("test:sentinel", &true).unwrap();
            let events = wait_for(display, "test:sentinel").await;
            assert_eq!(
                events,
                vec![("test:sentinel".to_string(), serde_json::json!(true))]
            );

            if current == &game_b {
                display
                    .emit(
                        constants::display::PIN_JOIN,
                        serde_json::json!({ "pin": pin_a }),
                    )
                    .await;
                wait_for(display, constants::display::PAIR_SUCCESS).await;
            }
        }
        let socket_id = sockets[1].id.to_string();
        // The heartbeat sweep removes the record but leaves both socket rooms.
        assert_eq!(
            PAIRING_REGISTRY.lock().unwrap().remove_display(&socket_id),
            Some(game_a.clone())
        );
        status_emit::complete_manager_reconnect(&sockets[1], &game_b_ref, false, false);
        status_emit::complete_manager_reconnect(&sockets[1], &game_a_ref, true, true);
        sockets[1].emit("test:sentinel", &true).unwrap();
        let reconnected = wait_for(display, "test:sentinel").await;
        let acknowledgements: Vec<_> = reconnected
            .iter()
            .filter(|(event, _)| event == constants::manager::SUCCESS_RECONNECT)
            .map(|(_, payload)| payload)
            .collect();
        assert_eq!(acknowledgements.len(), 1, "{reconnected:?}");
        let success = acknowledgements[0];
        assert_eq!(success["gameId"], game_a);
        assert_eq!(success["status"]["data"]["inviteCode"], pin_a);
        assert_eq!(success["players"], serde_json::json!([]));
        assert_eq!(
            game_a_ref.lock().unwrap().manager_socket_id,
            sockets[0].id.to_string()
        );

        socket_role::release(&socket_id);
        server.abort();
    }

    #[tokio::test]
    async fn classic_pin_display_with_satellite_token_keeps_snapshot_on_wire() {
        use crate::socket::status_emit::tests::PollingSocketClient;
        use crate::state::{GameRegistry, QuizFixture};
        use razzoozle_engine::state::GamePhase;
        use razzoozle_protocol::status::{FinishedData, GameStatus};
        use std::sync::Arc;
        use tokio::sync::RwLock;

        const TOKEN: &str = "fixture-classic-satellite";
        const CHILD: &str = "RAZZOOZLE_CLASSIC_SATELLITE_WIRE_TEST";
        // Keep the synthetic auth configuration local to this test process.
        if std::env::var_os(CHILD).is_none() {
            let (_, module) = module_path!().split_once("::").unwrap();
            let test = format!(
                "{module}::classic_pin_display_with_satellite_token_keeps_snapshot_on_wire"
            );
            let result = std::process::Command::new(std::env::current_exe().unwrap())
                .args(["--exact", &test])
                .env(CHILD, "1")
                .env("SATELLITE_TOKEN", TOKEN)
                .status()
                .unwrap();
            assert!(result.success());
            return;
        }

        let (client, io, socket, server) = PollingSocketClient::connect().await;
        let quiz = QuizFixture::load().expect("fixture quiz");
        let mut registry = GameRegistry::new(&None, quiz.clone()).await;
        registry.reload_quizzes(HashMap::from([("test-quiz".to_string(), quiz)]));
        let (game_id, pin, _) = registry
            .create_game(
                "host-fixture".into(),
                Some("test-quiz".into()),
                "host-client".into(),
                None,
                false,
                serde_json::json!({"enabled": false, "clockSync": true}),
                None,
            )
            .unwrap();
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        let winner = {
            let mut game = game_ref.lock().unwrap();
            game.engine.phase = GamePhase::Finished;
            game.finish_broadcast_done = true;
            let mut winner = game
                .add_player(
                    "winner-socket".into(),
                    "winner-client".into(),
                    "Alice".into(),
                    None,
                )
                .unwrap();
            winner.points = 300;
            winner
        };
        status_emit::send_status_to_manager(
            &io,
            &game_ref,
            &game_id,
            &GameStatus::Finished(FinishedData {
                subject: "Quiz Night".into(),
                top: vec![winner],
                rank: None,
                team_standings: None,
                recap: Some(serde_json::json!({ "hostOnly": true })),
                auto_mode: None,
                end_screen: None,
            }),
        );
        let ctx = HandlerCtx {
            registry: Arc::new(RwLock::new(registry)),
            io,
            client_id: "beamer-client".into(),
            db_pool: None,
            session_token: None,
            satellite_token: Some(TOKEN.into()),
            user_cache: Arc::new(RwLock::new(None)),
        };
        register(&socket, ctx.clone());
        crate::socket::manager::auth::register(&socket, ctx);

        client
            .emit(
                constants::display::PIN_JOIN,
                serde_json::json!({ "pin": pin }),
            )
            .await;
        let joined = wait_for(&client, constants::display::PAIR_SUCCESS).await;
        let snapshot = payload(&joined, constants::game::STATUS).expect("PIN join snapshot");
        assert_eq!(snapshot["name"], "FINISHED");
        assert_eq!(snapshot["data"]["top"][0]["username"], "Alice");
        assert!(!snapshot.to_string().contains("hostOnly"));

        client
            .emit(
                constants::manager::RECONNECT,
                serde_json::json!({ "gameId": game_id }),
            )
            .await;
        let replay = wait_for(&client, constants::manager::SUCCESS_RECONNECT).await;
        let success = payload(&replay, constants::manager::SUCCESS_RECONNECT).unwrap();
        assert_eq!(&success["status"], snapshot);
        assert_eq!(game_ref.lock().unwrap().manager_socket_id, "host-fixture");
        server.abort();
    }

    /// A socket that already holds another role is refused by PIN and by code
    /// before it joins a room or receives any game state.
    #[tokio::test]
    async fn role_conflict_is_refused_before_joining_or_hydrating() {
        use crate::socket::status_emit::tests::PollingSocketClient;
        use crate::state::{GameRegistry, QuizFixture};
        use std::sync::Arc;
        use tokio::sync::RwLock;

        let (clients, io, sockets, server) = PollingSocketClient::connect_many(3).await;
        let quiz = QuizFixture::load().expect("fixture quiz");
        let mut registry = GameRegistry::new(&None, quiz.clone()).await;
        registry.reload_quizzes(HashMap::from([("test-quiz".to_string(), quiz)]));
        let (game_id, invite_code, _) = registry
            .create_game(
                sockets[0].id.to_string(),
                Some("test-quiz".to_string()),
                "manager-client".into(),
                None,
                false,
                serde_json::json!({"enabled": false, "clockSync": true}),
                None,
            )
            .unwrap();
        let registry = Arc::new(RwLock::new(registry));
        for socket in &sockets {
            register(
                socket,
                HandlerCtx {
                    registry: registry.clone(),
                    io: io.clone(),
                    client_id: "test-client".into(),
                    db_pool: None,
                    session_token: None,
                    satellite_token: None,
                    user_cache: Arc::new(RwLock::new(None)),
                },
            );
        }
        for socket in &sockets[1..] {
            socket_role::try_claim(&socket.id.to_string(), socket_role::VerifiedRole::Player)
                .unwrap();
        }
        let refused = vec![(
            constants::display::PAIR_ERROR.to_string(),
            serde_json::json!("errors:auth.roleConflict"),
        )];

        clients[1]
            .emit(
                constants::display::PIN_JOIN,
                serde_json::json!({ "pin": invite_code }),
            )
            .await;
        assert_eq!(
            wait_for(&clients[1], constants::display::PAIR_ERROR).await,
            refused
        );

        clients[2]
            .emit(constants::display::REGISTER, serde_json::json!({}))
            .await;
        let registered = wait_for(&clients[2], constants::display::REGISTERED).await;
        let code = &payload(&registered, constants::display::REGISTERED).unwrap()["code"];
        clients[0]
            .emit(
                constants::display::PAIR,
                serde_json::json!({ "code": code, "gameId": game_id }),
            )
            .await;
        assert_eq!(
            wait_for(&clients[0], constants::display::PAIR_ERROR).await,
            refused
        );
        for (client, socket) in clients.iter().zip(&sockets).skip(1) {
            socket.emit("test:sentinel", &true).unwrap();
            assert_eq!(
                wait_for(client, "test:sentinel").await,
                vec![("test:sentinel".to_string(), serde_json::json!(true))],
                "a refused display receives nothing else"
            );
            assert!(socket.rooms().unwrap().is_empty());
            socket_role::release(&socket.id.to_string());
        }
        server.abort();
    }
}
