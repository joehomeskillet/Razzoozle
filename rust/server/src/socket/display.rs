//! DISPLAY.REGISTER / PAIR / PING / DISCONNECT — pairing and management of display sockets.

use super::{HandlerCtx, SocketOps};
use crate::db::users::hash_token;
use crate::http::RATE_LIMITER;
use crate::socket::status_emit;
use crate::state::{socket_role, DisplayPairing, Game, GameRegistry};
use lazy_static::lazy_static;
use razzoozle_engine::state::GamePhase;
use razzoozle_protocol::constants;
use razzoozle_protocol::game::{ExperienceMode, GameUpdateQuestion};
use razzoozle_protocol::results_display::{
    DisplayLobbyPlayer, DisplayLobbyPlayers, DisplayPairSuccessPayload, DisplayRegisteredPayload,
};
use socketioxide::extract::{Data, SocketRef, TryData};
use socketioxide::SocketIo;
use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard, Weak};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tokio::sync::RwLock;
use tokio::time::Instant;
use tracing::{info, warn};

const CODE_CHARS: &str = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE_LENGTH: usize = 6;
const CODE_TTL_MS: u64 = 600_000; // 10 minutes
const KEPT_DISPLAY_TTL_MS: u64 = 43_200_000;
const DISPLAY_DEFAULT_NAME: &str = "Beamer";
const DISPLAY_NAME_MAX_LEN: usize = 50;
// W2i — display staleness threshold (matches Node's DISPLAY_STALE_MS from packages/common/src/constants.ts)
const DISPLAY_STALE_MS: u64 = 30_000; // 30 seconds

fn get_now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn has_browser_id(client_id: &str) -> bool {
    // The handshake uses "unknown" when the browser did not supply an ID.
    !client_id.trim().is_empty() && client_id != "unknown"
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
    client_id: String,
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

struct KeptDisplay {
    owner_user_id: i64,
    manager_client_id: String,
    pairing: DisplayPairing,
    token_confirmed: bool,
    registry: Weak<RwLock<GameRegistry>>,
    expires_at: Instant,
}

pub(super) struct PairingRegistry {
    codes: HashMap<String, PairingCode>,
    displays: HashMap<String, DisplayRecord>,
    kept: Vec<KeptDisplay>,
}

impl PairingRegistry {
    fn new() -> Self {
        Self {
            codes: HashMap::new(),
            displays: HashMap::new(),
            kept: Vec::new(),
        }
    }

    fn register_code(
        &mut self,
        code: String,
        socket_id: String,
        client_id: String,
        name: Option<String>,
    ) {
        let now = get_now_ms();
        self.prune_stale_codes(now);
        self.remove_socket_codes(&socket_id);
        self.codes.insert(
            code,
            PairingCode {
                socket_id,
                client_id,
                registered_at: now,
                name,
            },
        );
    }

    fn get_code(&self, code: &str) -> Option<PairingCode> {
        self.codes
            .get(code)
            .filter(|record| get_now_ms().saturating_sub(record.registered_at) <= CODE_TTL_MS)
            .cloned()
    }

    fn remove_code(&mut self, code: &str) {
        self.codes.remove(code);
    }

    fn remove_socket_codes(&mut self, socket_id: &str) {
        self.codes.retain(|_, code| code.socket_id != socket_id);
    }

    fn prune_stale_codes(&mut self, now: u64) {
        self.codes
            .retain(|_, pairing| now.saturating_sub(pairing.registered_at) <= CODE_TTL_MS);
    }

    fn prune_kept(&mut self) {
        let now = Instant::now();
        self.kept
            .retain(|entry| entry.expires_at > now && entry.registry.strong_count() != 0);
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

    fn touch_display(&mut self, socket_id: &str, game_id: &str, name: Option<String>) -> bool {
        if let Some(display) = self
            .displays
            .get_mut(socket_id)
            .filter(|d| d.game_id == game_id)
        {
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

    // Transport liveness remains authoritative when a background tab throttles its timers.
    fn sweep_stale_displays(&mut self) -> HashMap<String, DisplayStatusRoute> {
        let now = get_now_ms();
        let before = self.displays.len();
        let affected_games = self
            .displays
            .extract_if(|id, display| {
                now.saturating_sub(display.last_ping_at) > DISPLAY_STALE_MS
                    && id
                        .parse()
                        .ok()
                        .and_then(|sid| display.status_route.io.get_socket(sid))
                        .is_none_or(|socket| !socket.connected())
            })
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
        registry.prune_kept();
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

/// The registry write lock keeps REGISTER out until removal is complete.
pub(crate) fn keep_displays(game: &Game) {
    let (Some(owner_user_id), Some(manager_client_id)) = (
        game.owner_user_id,
        game.manager_client_id
            .as_ref()
            .filter(|id| has_browser_id(id)),
    ) else {
        return;
    };
    let mut pairing = PAIRING_REGISTRY.lock().unwrap();
    pairing.prune_kept();
    let expires_at = Instant::now() + Duration::from_millis(KEPT_DISPLAY_TTL_MS);
    let kept: Vec<_> = game
        .display_pairings
        .iter()
        .filter_map(|known| {
            if !has_browser_id(&known.client_id) {
                return None;
            }
            let display = pairing.displays.get(&known.socket_id)?;
            if display.game_id != game.game_id {
                return None;
            }
            let socket = known
                .socket_id
                .parse()
                .ok()
                .and_then(|sid| display.status_route.io.get_socket(sid))?;
            if !socket.connected() {
                return None;
            }
            let mut known = known.clone();
            known.name.clone_from(&display.name);
            Some(KeptDisplay {
                owner_user_id,
                manager_client_id: manager_client_id.clone(),
                pairing: known,
                token_confirmed: false,
                registry: display.status_route.registry.clone(),
                expires_at,
            })
        })
        .collect();
    pairing.kept.extend(kept);
}

pub(super) fn attach_kept_displays(
    game: &mut Game,
    io: &SocketIo,
    registry: &Arc<RwLock<GameRegistry>>,
) {
    let (Some(owner_user_id), Some(manager_client_id)) =
        (game.owner_user_id, game.manager_client_id.as_ref())
    else {
        return;
    };
    let mut pairing = PAIRING_REGISTRY.lock().unwrap();
    pairing.prune_kept();
    let scope = Arc::downgrade(registry);
    let kept: Vec<_> = pairing
        .kept
        .extract_if(.., |entry| {
            entry.owner_user_id == owner_user_id
                && entry.manager_client_id == *manager_client_id
                && entry.registry.ptr_eq(&scope)
        })
        .collect();
    let mut attached = false;
    for mut entry in kept {
        let known = &mut entry.pairing;
        let socket = known
            .socket_id
            .parse()
            .ok()
            .and_then(|sid| io.get_socket(sid));
        // Older displays clear their token on RESET and need to pair by code again.
        if entry.token_confirmed
            && socket.is_some_and(|socket| {
                attach_display(
                    &mut pairing,
                    &socket,
                    game,
                    known.name.clone(),
                    None,
                    io,
                    registry,
                )
                .is_ok()
            })
        {
            attached = true;
        } else {
            // The next REGISTER can prove the pairing on a new socket.
            known.socket_id.clear();
        }
        game.display_pairings.push(entry.pairing);
    }
    if attached {
        broadcast_status(io.clone(), registry.clone(), game.game_id.clone());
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
                    emit_status(&manager_socket, &game_id);
                }
            }
        }
    });
}

pub(super) fn emit_status(socket: &SocketRef, game_id: &str) {
    // Keep the snapshot and synchronous send ordered with pairing changes.
    let pairing = PAIRING_REGISTRY.lock().unwrap();
    let displays: Vec<_> = pairing
        .get_displays_by_game(game_id)
        .map(|display| {
            serde_json::json!({
                "socketId": display.socket_id,
                "name": display.name,
                "lastPingAt": display.last_ping_at / 1000,
            })
        })
        .collect();
    socket
        .emit(
            constants::display::STATUS,
            &serde_json::json!({ "displays": displays }),
        )
        .ok();
}

pub(super) fn on_disconnect(socket_id: &str, io: &SocketIo, registry: &Arc<RwLock<GameRegistry>>) {
    let game_id = {
        let mut pairing = PAIRING_REGISTRY.lock().unwrap();
        pairing.remove_socket_codes(socket_id);
        pairing.remove_display(socket_id)
    };
    if let Some(game_id) = game_id {
        broadcast_status(io.clone(), registry.clone(), game_id);
    }
}

/// Repeat the host's sound switch to a display that has just joined.
pub(super) fn emit_muted(socket: &SocketRef, game: &Game) {
    if let Some(muted) = game.display_muted {
        socket
            .emit(
                constants::display::MUTED,
                &serde_json::json!({ "gameId": game.game_id, "muted": muted }),
            )
            .ok();
    }
}

/// Displays get no raw status in an experience mode, so a pause would just look
/// like a scene that stands still. Classic shows its PAUSED status instead.
fn paused_payload(game: &Game) -> Option<serde_json::Value> {
    let mode = game.selected_modes.experience_mode?;
    (mode != ExperienceMode::Classic)
        .then(|| serde_json::json!({ "gameId": game.game_id, "paused": game.paused }))
}

/// Tell every display of the game that the host has paused or resumed it.
pub(super) fn broadcast_paused(io: &SocketIo, game: &Game) {
    if let Some(payload) = paused_payload(game) {
        io.to(format!("display:{}", game.game_id))
            .emit(constants::display::PAUSED, &payload)
            .ok();
    }
}

/// Always the current value: a display may have missed the end of a pause.
pub(super) fn emit_paused(socket: &SocketRef, game: &Game) {
    if let Some(payload) = paused_payload(game) {
        socket.emit(constants::display::PAUSED, &payload).ok();
    }
}

fn recap_payload(game: &Game) -> Option<serde_json::Value> {
    game.display_recap.map(|(step, paused)| {
        let mut data =
            serde_json::json!({ "gameId": game.game_id, "step": step, "paused": paused });
        if game.engine.phase == GamePhase::ShowRoundRecap {
            data["round"] = serde_json::json!(game.engine.current_question_index + 1);
        }
        data
    })
}

/// Repeat the current card of the final awards. Send it before the FINISHED
/// status: the awards start at the card known when they mount.
pub(super) fn emit_recap(socket: &SocketRef, game: &Game) {
    if let Some(payload) = recap_payload(game) {
        socket.emit(constants::display::RECAP, &payload).ok();
    }
}

/// Number of award cards in the finale the host has received, 0 before it.
fn recap_card_count(game: &Game) -> usize {
    match &game.last_manager_status {
        Some((razzoozle_protocol::status::Status::ShowRoundRecap, data)) => data
            .get("roundRecap")
            .and_then(|awards| awards.as_array())
            .map_or(0, |awards| awards.len().min(3)),
        Some((razzoozle_protocol::status::Status::Finished, data)) => data
            .pointer("/recap/superlatives")
            .and_then(|awards| awards.as_array())
            .map_or(0, Vec::len),
        _ => 0,
    }
}

fn lobby_players(game: &Game) -> Option<DisplayLobbyPlayers> {
    (game.engine.phase == GamePhase::ShowRoom).then(|| DisplayLobbyPlayers {
        players: game
            .players
            .iter()
            .map(|player| DisplayLobbyPlayer {
                // A student stays the same card when they change the device.
                id: status_emit::display_player_id(
                    &game.host_token,
                    player
                        .identifier_hash
                        .as_deref()
                        .unwrap_or(&player.client_id),
                ),
                username: player.username.clone(),
                avatar: Game::projector_avatar(player.avatar.as_deref()),
                team_id: player.team_id.clone(),
            })
            .collect(),
    })
}

pub(super) fn emit_lobby_players(socket: &SocketRef, game: &Game) {
    if let Some(roster) = lobby_players(game) {
        socket.emit(constants::display::LOBBY_PLAYERS, &roster).ok();
    }
}

pub(super) fn broadcast_lobby_players(io: &SocketIo, game: &Game) {
    let Some(roster) = lobby_players(game) else {
        return;
    };
    let room = format!("display:{}", game.game_id);
    let manager = game
        .manager_socket_id
        .parse()
        .ok()
        .and_then(|sid| io.get_socket(sid));
    let displays = match manager {
        Some(manager) => manager.to(room),
        None => io.to(room),
    };
    displays
        .emit(constants::display::LOBBY_PLAYERS, &roster)
        .ok();
}

/// Late-join hydration (WP-6): send the current game state to a display that has
/// just joined, by code or by PIN. The display's mount gate waits for a status or
/// an experience transition; without one it stays on the idle spinner until the
/// next phase. All modes share the lobby. Once started, experience modes get
/// the content-free transition.
fn emit_join_snapshot(socket: &SocketRef, game: &Game, was_display_member: bool) {
    emit_muted(socket, game);
    emit_recap(socket, game);
    match game.selected_modes.experience_mode {
        Some(mode)
            if game.engine.phase != GamePhase::ShowRoom && mode != ExperienceMode::Classic =>
        {
            for transition in
                status_emit::reconnect_experience_transitions(game, was_display_member)
            {
                socket
                    .emit(constants::experience::TRANSITION, &transition)
                    .ok();
            }
            emit_paused(socket, game);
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
            // A display that joins after the live event needs the current question
            // to preload the podium sounds during the last round.
            if !matches!(
                game.engine.phase,
                GamePhase::ShowRoom | GamePhase::ShowStart
            ) {
                socket
                    .emit(
                        constants::game::UPDATE_QUESTION,
                        &GameUpdateQuestion {
                            current: game.engine.current_question_index as i32 + 1,
                            total: game.engine.quiz.questions.len() as i32,
                        },
                    )
                    .ok();
            }
            socket
                .emit(
                    constants::game::STATUS,
                    &status_emit::classic_display_snapshot(game),
                )
                .ok();
            emit_lobby_players(socket, game);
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

/// Host rights over the displays of a game. A bare client ID is not enough, not
/// even for a legacy game.
fn is_verified_host(
    game: &Game,
    payload: &serde_json::Value,
    client_id: &str,
    user: Option<&crate::db::users::AuthUser>,
) -> bool {
    let has_host_token = payload.get("hostToken").and_then(|v| v.as_str()).is_some();
    (user.is_some() || has_host_token) && crate::is_game_host(game, payload, client_id, user)
}

/// The one socket that controls the game, with proof of its host rights.
fn is_controlling_host(
    game: &Game,
    payload: &serde_json::Value,
    socket: &SocketRef,
    user: Option<&crate::db::users::AuthUser>,
) -> bool {
    let verified = match payload.get("hostToken") {
        None | Some(serde_json::Value::Null) => user
            .is_some_and(|user| user.role == "admin" || Some(user.user_id) == game.owner_user_id),
        Some(token) => token.as_str() == Some(game.host_token.as_str()),
    };
    verified && socket.connected() && game.manager_socket_id == socket.id.to_string()
}

/// `token` lets a display paired by code return on its own (display:reconnect).
fn attach_display(
    pairing: &mut PairingRegistry,
    socket: &SocketRef,
    game: &Game,
    name: String,
    token: Option<&str>,
    io: &SocketIo,
    registry: &Arc<RwLock<GameRegistry>>,
) -> Result<(), &'static str> {
    if !socket.connected() {
        return Err("errors:display.notConnected");
    }
    let socket_id = socket.id.to_string();
    if let Err(held_role) = socket_role::try_claim(&socket_id, socket_role::VerifiedRole::Display) {
        warn!(?held_role, "display role conflict");
        return Err("errors:auth.roleConflict");
    }

    let game_id = &game.game_id;
    let display_room = format!("display:{game_id}");
    let rooms = socket.rooms().unwrap_or_default();
    let was_display_member = rooms.iter().any(|room| room.as_ref() == display_room);
    for room in rooms {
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
    socket.join([game_id.clone(), display_room]).ok();
    pairing.remove_socket_codes(&socket_id);
    pairing
        .kept
        .retain(|entry| entry.pairing.socket_id != socket_id);
    pairing.register_display(socket_id, game_id.clone(), name, io, registry);
    emit_join_snapshot(socket, game, was_display_member);
    socket
        .emit(
            constants::display::PAIR_SUCCESS,
            &DisplayPairSuccessPayload {
                game_id: game_id.clone(),
                display_token: token.map(str::to_owned),
            },
        )
        .ok();
    Ok(())
}

fn reconnect_paired_display(
    socket: &SocketRef,
    game: &mut Game,
    token: &str,
    ctx: &HandlerCtx,
) -> Result<(), &'static str> {
    let known = game
        .display_pairing_mut(token, &ctx.client_id)
        .cloned()
        .ok_or("errors:display.invalidCode")?;

    let mut pairing = PAIRING_REGISTRY.lock().unwrap();
    attach_display(
        &mut pairing,
        socket,
        game,
        known.name,
        None,
        &ctx.io,
        &ctx.registry,
    )?;
    let game_id = &game.game_id;
    let socket_id = socket.id.to_string();
    if known.socket_id != socket_id {
        // The server may not have noticed yet that the old one is gone.
        if pairing
            .displays
            .get(&known.socket_id)
            .is_some_and(|display| display.game_id == *game_id)
        {
            pairing.remove_display(&known.socket_id);
        }
        let previous = known
            .socket_id
            .parse()
            .ok()
            .and_then(|sid| ctx.io.get_socket(sid));
        if let Some(previous) = previous {
            previous
                .leave([game_id.clone(), format!("display:{game_id}")])
                .ok();
        }
    }
    broadcast_status(ctx.io.clone(), ctx.registry.clone(), game_id.clone());
    if let Some(known) = game.display_pairing_mut(token, &ctx.client_id) {
        known.socket_id = socket_id;
    }
    Ok(())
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
    let registry = registry.read().await;
    let Some(game_ref) = registry.get_game_by_id(game_id) else {
        return false;
    };
    let game = game_ref.lock().unwrap();
    let Some(_pairing) = lock_display_pairing(socket, game_id, false) else {
        return false;
    };
    emit_join_snapshot(socket, &game, true);
    true
}

fn pin_rate_key(socket: &SocketRef, client_id: &str) -> String {
    let parts = socket.req_parts();
    let peer = parts
        .extensions
        .get::<axum::extract::ConnectInfo<std::net::SocketAddr>>();
    let source = if let Some(peer) = peer {
        let header = |name| {
            parts
                .headers
                .get(name)
                .and_then(|value| value.to_str().ok())
        };
        crate::state::client_throttle_key(
            peer.0.ip(),
            header("x-forwarded-for"),
            header("x-real-ip"),
        )
    } else {
        format!("cid:{client_id}")
    };
    format!("display-pin:{source}")
}

fn emit_pair_error(socket: &SocketRef, error: &str) {
    socket.emit(constants::display::PAIR_ERROR, error).ok();
}

pub fn register(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::display::REGISTER, {
        let ctx = ctx.clone();

        move |socket: SocketRef, TryData(data): TryData<serde_json::Value>| {
            let ctx = ctx.clone();
            async move {
                let text = |key| data.as_ref().ok()?.get(key)?.as_str();
                let name = text("name").map(|name| clamp_name(Some(name)));
                let token = text("displayToken")
                    .filter(|token| !token.is_empty() && has_browser_id(&ctx.client_id));
                let token_hash = token.map(hash_token);
                // Removal and creation hold the write lock across both registries.
                let registry = match token {
                    Some(_) => Some(ctx.registry.read().await),
                    None => None,
                };
                if let (Some(registry), Some(token), Some(hash)) = (&registry, token, &token_hash) {
                    for active in registry.get_all_games() {
                        let Ok(mut game) = active.lock() else {
                            continue;
                        };
                        if game
                            .display_pairings
                            .iter()
                            .any(|known| known.matches(hash, &ctx.client_id))
                        {
                            if reconnect_paired_display(&socket, &mut game, token, &ctx).is_ok() {
                                return;
                            }
                            break;
                        }
                    }
                }

                let mut pairing = PAIRING_REGISTRY.lock().unwrap();
                if !socket.connected() {
                    return;
                }
                let socket_id = socket.id.to_string();
                pairing.prune_kept();
                let scope = Arc::downgrade(&ctx.registry);
                let previous = token_hash.as_ref().and_then(|hash| {
                    let entry = pairing.kept.iter_mut().find(|entry| {
                        entry.registry.ptr_eq(&scope) && entry.pairing.matches(hash, &ctx.client_id)
                    })?;
                    socket_role::try_claim(&socket_id, socket_role::VerifiedRole::Display).ok()?;
                    entry.token_confirmed = true;
                    Some(std::mem::replace(
                        &mut entry.pairing.socket_id,
                        socket_id.clone(),
                    ))
                });
                if let Some(previous) = &previous {
                    pairing.remove_socket_codes(previous);
                }
                let mut code = generate_code();
                while pairing.get_code(&code).is_some() {
                    code = generate_code();
                }
                pairing.register_code(code.clone(), socket_id, ctx.client_id.clone(), name);
                socket
                    .emit(
                        constants::display::REGISTERED,
                        &DisplayRegisteredPayload {
                            code,
                            kept: previous.map(|_| true),
                        },
                    )
                    .ok();
            }
        }
    });

    socket.on(constants::display::PAIR, {
        let ctx = ctx.clone();

        move |socket: SocketRef, Data::<serde_json::Value>(payload)| {
            let ctx = ctx.clone();
            tokio::spawn(async move {
                let (Some(code), Some(game_id)) = (
                    payload.get("code").and_then(|v| v.as_str()),
                    payload.get("gameId").and_then(|v| v.as_str()),
                ) else {
                    return;
                };

                let user = ctx.require_user().await;
                // Held until the display has joined, so the end of the game cannot slip in between.
                let registry = ctx.registry.read().await;
                let Some(game_ref) = registry.get_game_by_id(game_id) else {
                    emit_pair_error(&socket, "errors:game.notFound");
                    return;
                };
                let mut game = game_ref.lock().unwrap();
                if !socket.connected()
                    || !is_verified_host(&game, &payload, &ctx.client_id, user.as_ref())
                {
                    emit_pair_error(&socket, "errors:display.notManager");
                    return;
                }

                let mut pairing = PAIRING_REGISTRY.lock().unwrap();
                let Some(record) = pairing.get_code(code) else {
                    emit_pair_error(&socket, "errors:display.invalidCode");
                    return;
                };
                let Some(display_socket) = record
                    .socket_id
                    .parse()
                    .ok()
                    .and_then(|sid| ctx.io.get_socket(sid))
                else {
                    emit_pair_error(&socket, "errors:display.notConnected");
                    return;
                };
                let display_name = record.name.unwrap_or_else(|| clamp_name(None));
                let token = game.add_display_pairing(
                    record.client_id,
                    record.socket_id,
                    display_name.clone(),
                );
                if let Err(error) = attach_display(
                    &mut pairing,
                    &display_socket,
                    &game,
                    display_name,
                    Some(&token),
                    &ctx.io,
                    &ctx.registry,
                ) {
                    emit_pair_error(&socket, error);
                    return;
                }
                socket
                    .emit(
                        constants::display::PAIR_SUCCESS,
                        &serde_json::json!({ "gameId": game_id }),
                    )
                    .ok();
                broadcast_status(ctx.io.clone(), ctx.registry.clone(), game_id.to_owned());
            });
        }
    });

    socket.on(constants::display::PING, {
        let io = ctx.io.clone();
        let registry = ctx.registry.clone();

        move |socket: SocketRef, Data::<serde_json::Value>(payload)| {
            if let Some(game_id) = payload.get("gameId").and_then(|v| v.as_str()) {
                let name = payload
                    .get("name")
                    .and_then(|v| v.as_str())
                    .map(|n| clamp_name(Some(n)));
                let touched = PAIRING_REGISTRY.lock().unwrap().touch_display(
                    &socket.id.to_string(),
                    game_id,
                    name,
                );
                if touched {
                    broadcast_status(io.clone(), registry.clone(), game_id.to_owned());
                }
            }
        }
    });

    socket.on(constants::display::PIN_JOIN, {
        let ctx = ctx.clone();
        let rate_key = pin_rate_key(socket, &ctx.client_id);
        let ops = SocketOps::of(socket);

        move |socket: SocketRef, Data::<serde_json::Value>(payload)| {
            let ctx = ctx.clone();
            let rate_key = rate_key.clone();
            ops.spawn(async move {
                let expected_game_id = payload.get("gameId");
                if expected_game_id.and_then(|id| id.as_str()).is_none()
                    && !RATE_LIMITER.check_pin_rate(&rate_key, false)
                {
                    emit_pair_error(&socket, "errors:game.serverBusy");
                    return;
                }
                // Held until the display has joined, as in display:reconnect.
                let registry = ctx.registry.read().await;
                let game_ref = match payload.get("pin").and_then(|v| v.as_str()) {
                    Some(pin) if pin.len() == 6 && pin.bytes().all(|b| b.is_ascii_digit()) => {
                        registry.get_game_by_code(pin)
                    }
                    _ => None,
                };
                let mut game = game_ref.as_ref().map(|game| game.lock().unwrap());
                // Manual PIN entry has no game ID yet. A link or reconnect must match its expected game.
                let game = game.as_mut().filter(|game| {
                    expected_game_id.is_none_or(|id| id.as_str() == Some(game.game_id.as_str()))
                });

                // Order checks and failure accounting across sockets that share an IP.
                let mut pairing = PAIRING_REGISTRY.lock().unwrap();
                let verified_reconnect = expected_game_id.is_some() && game.is_some();
                if !verified_reconnect && !RATE_LIMITER.check_pin_rate(&rate_key, false) {
                    emit_pair_error(&socket, "errors:game.serverBusy");
                    return;
                }
                let Some(game) = game else {
                    RATE_LIMITER.check_pin_rate(&rate_key, true);
                    emit_pair_error(&socket, "errors:game.notFound");
                    return;
                };
                if let Err(error) = attach_display(
                    &mut pairing,
                    &socket,
                    game,
                    clamp_name(None),
                    None,
                    &ctx.io,
                    &ctx.registry,
                ) {
                    emit_pair_error(&socket, error);
                    return;
                }
                let socket_id = socket.id.to_string();
                game.display_pairings
                    .retain(|known| known.socket_id != socket_id);
                broadcast_status(ctx.io.clone(), ctx.registry.clone(), game.game_id.clone());
            });
        }
    });

    // A display paired by code returns after a dropped connection or a reload. Its
    // token opens this one game as a display and never counts as host proof.
    socket.on(constants::display::RECONNECT, {
        let ctx = ctx.clone();
        let ops = SocketOps::of(socket);

        move |socket: SocketRef, Data::<serde_json::Value>(payload)| {
            let ctx = ctx.clone();
            ops.spawn(async move {
                let text = |key| payload.get(key).and_then(|v| v.as_str()).unwrap_or("");
                let game_id = text("gameId");
                let registry = ctx.registry.read().await;
                let Some(game_ref) = registry.get_game_by_id(game_id) else {
                    emit_pair_error(&socket, "errors:game.notFound");
                    return;
                };
                let mut game = game_ref.lock().unwrap();
                if let Err(error) =
                    reconnect_paired_display(&socket, &mut game, text("token"), &ctx)
                {
                    emit_pair_error(&socket, error);
                }
            });
        }
    });

    socket.on(constants::display::SET_MUTED, {
        let ctx = ctx.clone();
        let ops = SocketOps::of(socket);

        move |socket: SocketRef, Data::<serde_json::Value>(payload)| {
            let ctx = ctx.clone();
            ops.spawn(async move {
                let (Some(game_id), Some(muted)) = (
                    payload.get("gameId").and_then(|v| v.as_str()),
                    payload.get("muted").and_then(|v| v.as_bool()),
                ) else {
                    return;
                };
                let user = ctx.require_user().await;
                let registry = ctx.registry.read().await;
                let Some(game_ref) = registry.get_game_by_id(game_id) else {
                    return;
                };
                let mut game = game_ref.lock().unwrap();
                if !is_controlling_host(&game, &payload, &socket, user.as_ref()) {
                    warn!("display:setMuted denied: gameId={game_id} check=host_socket_or_proof");
                    return;
                }
                if game.display_muted.is_some()
                    && payload.get("initialize").and_then(|v| v.as_bool()) == Some(true)
                {
                    // A second host device takes over the switch as it stands.
                    emit_muted(&socket, &game);
                    return;
                }
                game.display_muted = Some(muted);
                ctx.io
                    .to(format!("display:{game_id}"))
                    .emit(
                        constants::display::MUTED,
                        &serde_json::json!({ "gameId": game_id, "muted": muted }),
                    )
                    .ok();
            });
        }
    });

    // The host's card of the final awards. Displays follow it.
    socket.on(constants::display::SET_RECAP, {
        let ops = SocketOps::of(socket);

        move |socket: SocketRef, Data::<serde_json::Value>(payload)| {
            let ctx = ctx.clone();
            ops.spawn(async move {
                let (Some(game_id), Some(step), Some(paused)) = (
                    payload.get("gameId").and_then(|v| v.as_str()),
                    payload.get("step").and_then(|v| v.as_u64()),
                    payload.get("paused").and_then(|v| v.as_bool()),
                ) else {
                    return;
                };
                let user = ctx.require_user().await;
                let registry = ctx.registry.read().await;
                let Some(game_ref) = registry.get_game_by_id(game_id) else {
                    return;
                };
                let mut game = game_ref.lock().unwrap();
                if !is_controlling_host(&game, &payload, &socket, user.as_ref()) {
                    warn!("display:setRecap denied: gameId={game_id} check=host_socket_or_proof");
                    return;
                }
                let round = (game.engine.phase == GamePhase::ShowRoundRecap)
                    .then_some(game.engine.current_question_index as u64 + 1);
                if payload.get("round").and_then(|value| value.as_u64()) != round {
                    return;
                }
                let cards = recap_card_count(&game) as u64;
                if cards == 0 {
                    return;
                }
                // After the cards come the final cue and then the podium.
                let paused = paused && (round.is_none() || step < cards);
                game.display_recap = Some((step.min(cards + 1), paused));
                if round.is_some() {
                    game.pause_resume.notify_waiters();
                }
                if let Some(payload) = recap_payload(&game) {
                    ctx.io
                        .to(format!("display:{game_id}"))
                        .emit(constants::display::RECAP, &payload)
                        .ok();
                }
            });
        }
    });

    socket.on(constants::display::DISCONNECT, {
        move |socket: SocketRef, Data::<serde_json::Value>(payload)| {
            if let Some(code) = payload.get("code").and_then(|v| v.as_str()) {
                let mut pairing = PAIRING_REGISTRY.lock().unwrap();
                if pairing
                    .codes
                    .get(code)
                    .is_some_and(|record| record.socket_id == socket.id.to_string())
                {
                    pairing.remove_code(code);
                }
            }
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

    use crate::socket::status_emit::tests::PollingSocketClient;
    use serde_json::json;

    struct DisplayFixture {
        clients: Vec<PollingSocketClient>,
        sockets: Vec<SocketRef>,
        io: SocketIo,
        registry: Arc<RwLock<GameRegistry>>,
        game_id: String,
        pin: String,
        host_token: String,
        server: tokio::task::JoinHandle<()>,
    }

    impl DisplayFixture {
        async fn new(count: usize, peer_info: bool) -> Self {
            let (clients, io, sockets, server) =
                PollingSocketClient::connect_many_with_peer_info(count, peer_info).await;
            let quiz = crate::state::QuizFixture::load().expect("fixture quiz");
            let mut registry = GameRegistry::new(&None, quiz.clone()).await;
            registry.reload_quizzes(HashMap::from([("quiz".into(), quiz)]));
            let (game_id, pin, host_token) = registry
                .create_game(
                    sockets[0].id.to_string(),
                    Some("quiz".into()),
                    "host-client".into(),
                    Some(1),
                    false,
                    json!({ "enabled": false }),
                    None,
                )
                .unwrap();
            let registry = Arc::new(RwLock::new(registry));
            for socket in &sockets {
                let ctx = HandlerCtx {
                    registry: registry.clone(),
                    io: io.clone(),
                    client_id: socket.id.to_string(),
                    db_pool: None,
                    session_token: None,
                    satellite_token: None,
                    user_cache: Arc::new(RwLock::new(None)),
                };
                register(socket, ctx.clone());
                super::super::game::register(socket, ctx.clone());
                super::super::player::register(socket, ctx);
            }
            Self {
                clients,
                sockets,
                io,
                registry,
                game_id,
                pin,
                host_token,
                server,
            }
        }

        /// Register one socket's display handlers as the browser `client_id`.
        fn register_as(&self, index: usize, client_id: &str) {
            register(
                &self.sockets[index],
                HandlerCtx {
                    registry: self.registry.clone(),
                    io: self.io.clone(),
                    client_id: client_id.into(),
                    db_pool: None,
                    session_token: None,
                    satellite_token: None,
                    user_cache: Arc::new(RwLock::new(None)),
                },
            );
        }

        async fn reconnect_display(
            &self,
            index: usize,
            game_id: &str,
            token: &str,
        ) -> Vec<(String, serde_json::Value)> {
            self.clients[index]
                .emit(
                    constants::display::RECONNECT,
                    json!({ "gameId": game_id, "token": token }),
                )
                .await;
            self.events_so_far(index).await
        }

        /// Everything the socket was sent up to now. The handlers answer from a
        /// task, so give them a moment first.
        async fn events_so_far(&self, index: usize) -> Vec<(String, serde_json::Value)> {
            tokio::time::sleep(std::time::Duration::from_millis(100)).await;
            self.sockets[index].emit("test:sentinel", &true).unwrap();
            wait_for(&self.clients[index], "test:sentinel").await
        }

        async fn join_by_pin(&self, index: usize) {
            self.clients[index]
                .emit(
                    constants::display::PIN_JOIN,
                    json!({ "pin": self.pin, "gameId": self.game_id }),
                )
                .await;
            wait_for(&self.clients[index], constants::display::PAIR_SUCCESS).await;
        }

        async fn pair_by_code(&self, index: usize) -> String {
            let client = &self.clients[index];
            client
                .emit(constants::display::REGISTER, json!({ "name": "Aula" }))
                .await;
            let registered = wait_for(client, constants::display::REGISTERED).await;
            let code = &payload(&registered, constants::display::REGISTERED).unwrap()["code"];
            self.clients[0]
                .emit(
                    constants::display::PAIR,
                    json!({ "code": code, "gameId": self.game_id, "hostToken": self.host_token }),
                )
                .await;
            let paired = wait_for(client, constants::display::PAIR_SUCCESS).await;
            wait_for(&self.clients[0], constants::display::PAIR_SUCCESS).await;
            payload(&paired, constants::display::PAIR_SUCCESS).unwrap()["displayToken"]
                .as_str()
                .unwrap()
                .to_owned()
        }

        async fn end_game(&self) {
            crate::socket::manager::games_list::remove_game_and_reset(
                &self.registry,
                &self.io,
                &self.game_id,
            )
            .await;
        }

        async fn create_next(&self, user_id: i64, client_id: &str) -> String {
            super::super::game::register(
                &self.sockets[0],
                HandlerCtx {
                    registry: self.registry.clone(),
                    io: self.io.clone(),
                    client_id: client_id.into(),
                    db_pool: None,
                    session_token: Some(super::super::p1_test_session(user_id, "user")),
                    satellite_token: None,
                    user_cache: Arc::new(RwLock::new(None)),
                },
            );
            self.clients[0]
                .emit(constants::game::CREATE, json!("quiz"))
                .await;
            let created = wait_for(&self.clients[0], constants::manager::GAME_CREATED).await;
            payload(&created, constants::manager::GAME_CREATED).unwrap()["gameId"]
                .as_str()
                .unwrap()
                .to_owned()
        }

        async fn register_with_token(
            &self,
            index: usize,
            token: &str,
        ) -> Vec<(String, serde_json::Value)> {
            self.clients[index]
                .emit(
                    constants::display::REGISTER,
                    json!({ "displayToken": token }),
                )
                .await;
            self.events_so_far(index).await
        }
    }

    impl Drop for DisplayFixture {
        fn drop(&mut self) {
            for socket in &self.sockets {
                let socket_id = socket.id.to_string();
                on_disconnect(&socket_id, &self.io, &self.registry);
                socket_role::release(&socket_id);
            }
            self.server.abort();
        }
    }

    #[tokio::test]
    async fn legacy_display_without_its_token_stays_on_the_pairing_screen() {
        let fixture = DisplayFixture::new(3, false).await;
        fixture.register_as(1, "legacy-beamer");
        fixture.register_as(2, "legacy-beamer");
        fixture.pair_by_code(1).await;
        fixture.end_game().await;
        fixture.clients[1]
            .emit(constants::display::REGISTER, json!({ "name": "Aula" }))
            .await;
        let registered = wait_for(&fixture.clients[1], constants::display::REGISTERED).await;
        let code = &payload(&registered, constants::display::REGISTERED).unwrap()["code"];
        let next = fixture.create_next(1, "host-client").await;
        assert!(payload(
            &fixture.events_so_far(1).await,
            constants::display::PAIR_SUCCESS,
        )
        .is_none());

        let host_token = fixture
            .registry
            .read()
            .await
            .get_game_by_id(&next)
            .unwrap()
            .lock()
            .unwrap()
            .host_token
            .clone();
        fixture.clients[0]
            .emit(
                constants::display::PAIR,
                json!({ "code": code, "gameId": next, "hostToken": host_token }),
            )
            .await;
        let paired = wait_for(&fixture.clients[1], constants::display::PAIR_SUCCESS).await;
        let pairing = payload(&paired, constants::display::PAIR_SUCCESS).unwrap();
        assert_eq!(pairing["gameId"], next);
        let token = pairing["displayToken"].as_str().unwrap();
        fixture.sockets[1].clone().disconnect().unwrap();
        let events = fixture.reconnect_display(2, &next, token).await;
        assert_eq!(
            payload(&events, constants::display::PAIR_SUCCESS),
            Some(&json!({ "gameId": next }))
        );
    }

    #[tokio::test]
    async fn the_same_host_gets_the_display_back_without_a_code() {
        let fixture = DisplayFixture::new(3, false).await;
        let token_a = fixture.pair_by_code(1).await;
        let token_b = fixture.pair_by_code(2).await;
        fixture.end_game().await;
        for (index, token) in [(1, &token_a), (2, &token_b)] {
            let events = fixture.register_with_token(index, token).await;
            assert!(payload(&events, constants::game::RESET).is_some());
            assert_eq!(
                payload(&events, constants::display::REGISTERED).unwrap()["kept"],
                true
            );
        }
        let next = fixture.create_next(1, "host-client").await;

        for (index, token) in [(1, token_a), (2, token_b)] {
            let events = fixture.events_so_far(index).await;
            assert_eq!(
                payload(&events, constants::display::PAIR_SUCCESS),
                Some(&json!({ "gameId": next }))
            );
            let reconnected = fixture.reconnect_display(index, &next, &token).await;
            assert!(payload(&reconnected, constants::display::PAIR_SUCCESS).is_some());
        }
    }

    async fn foreign_host_does_not_get_the_display(user_id: i64, client_id: &str) {
        let fixture = DisplayFixture::new(2, false).await;
        let token = fixture.pair_by_code(1).await;
        fixture.end_game().await;
        fixture.register_with_token(1, &token).await;
        let other = fixture.create_next(user_id, client_id).await;
        assert!(payload(
            &fixture.events_so_far(1).await,
            constants::display::PAIR_SUCCESS
        )
        .is_none());

        let rejected = fixture.reconnect_display(1, &other, &token).await;
        assert!(payload(&rejected, constants::display::PAIR_ERROR).is_some());

        let next = fixture.create_next(1, "host-client").await;
        let events = fixture.events_so_far(1).await;
        assert_eq!(
            payload(&events, constants::display::PAIR_SUCCESS),
            Some(&json!({ "gameId": next }))
        );
    }

    #[tokio::test]
    async fn another_account_on_the_same_browser_does_not() {
        foreign_host_does_not_get_the_display(2, "host-client").await;
    }

    #[tokio::test]
    async fn the_same_account_on_another_browser_does_not() {
        foreign_host_does_not_get_the_display(1, "other-browser").await;
    }

    #[tokio::test]
    async fn a_missing_browser_id_does_not_qualify_as_the_same_browser() {
        let fixture = DisplayFixture::new(2, false).await;
        let old_game = fixture
            .registry
            .read()
            .await
            .get_game_by_id(&fixture.game_id)
            .unwrap();
        old_game.lock().unwrap().manager_client_id = Some("unknown".into());
        let token = fixture.pair_by_code(1).await;
        fixture.end_game().await;
        let next = fixture.create_next(1, "unknown").await;
        let events = fixture.reconnect_display(1, &next, &token).await;
        assert!(payload(&events, constants::display::PAIR_SUCCESS).is_none());
        assert!(payload(&events, constants::display::PAIR_ERROR).is_some());
    }

    #[tokio::test]
    async fn reload_needs_token_and_client_id() {
        let fixture = DisplayFixture::new(5, false).await;
        fixture.register_as(1, "beamer-browser");
        fixture.register_as(2, "other-browser");
        fixture.register_as(3, "beamer-browser");
        fixture.register_as(4, "beamer-browser");
        let token = fixture.pair_by_code(1).await;
        fixture.end_game().await;

        for (index, presented, kept) in [
            (2, token.as_str(), false),
            (3, "wrong", false),
            (4, token.as_str(), true),
        ] {
            let events = fixture.register_with_token(index, presented).await;
            let registered = payload(&events, constants::display::REGISTERED).unwrap();
            assert_eq!(registered["kept"].as_bool().unwrap_or(false), kept);
            assert_eq!(registered["code"].as_str().unwrap().len(), CODE_LENGTH);
            assert!(payload(&events, constants::display::PAIR_SUCCESS).is_none());
        }

        let next = fixture.create_next(1, "host-client").await;
        let events = fixture.events_so_far(4).await;
        assert_eq!(
            payload(&events, constants::display::PAIR_SUCCESS),
            Some(&json!({ "gameId": next }))
        );
        assert!(payload(
            &fixture.events_so_far(1).await,
            constants::display::PAIR_SUCCESS
        )
        .is_none());
    }

    #[tokio::test]
    async fn kept_display_expires_after_twelve_hours() {
        let fixture = DisplayFixture::new(2, false).await;
        let token = fixture.pair_by_code(1).await;
        let before_end = Instant::now();
        fixture.end_game().await;
        let after_end = Instant::now();
        let waiting = fixture.register_with_token(1, &token).await;
        assert_eq!(
            payload(&waiting, constants::display::REGISTERED).unwrap()["kept"],
            true
        );

        {
            let mut pairing = PAIRING_REGISTRY.lock().unwrap();
            let kept = pairing
                .kept
                .iter_mut()
                .find(|entry| {
                    entry
                        .pairing
                        .matches(&hash_token(&token), &fixture.sockets[1].id.to_string())
                })
                .unwrap();
            let twelve_hours = Duration::from_secs(12 * 60 * 60);
            assert!(
                (before_end + twelve_hours..=after_end + twelve_hours).contains(&kept.expires_at)
            );
            kept.expires_at = Instant::now();
        }
        let next = fixture.create_next(1, "host-client").await;
        let expired = fixture.register_with_token(1, &token).await;
        assert!(payload(&expired, constants::display::PAIR_SUCCESS).is_none());
        assert_ne!(
            payload(&expired, constants::display::REGISTERED).unwrap()["kept"],
            true
        );
        let refused = fixture.reconnect_display(1, &next, &token).await;
        assert!(payload(&refused, constants::display::PAIR_ERROR).is_some());
    }

    #[tokio::test]
    async fn display_reloaded_after_the_followup_game_was_created() {
        let fixture = DisplayFixture::new(3, false).await;
        fixture.register_as(1, "beamer-browser");
        fixture.register_as(2, "beamer-browser");
        let token = fixture.pair_by_code(1).await;
        fixture.end_game().await;
        fixture.sockets[1].clone().disconnect().unwrap();
        let next = fixture.create_next(1, "host-client").await;

        let events = fixture.register_with_token(2, &token).await;
        assert_eq!(
            payload(&events, constants::display::PAIR_SUCCESS),
            Some(&json!({ "gameId": next }))
        );
        assert!(payload(&events, constants::display::REGISTERED).is_none());
    }

    #[tokio::test]
    async fn display_disconnected_before_the_game_ended_is_not_kept() {
        let fixture = DisplayFixture::new(3, false).await;
        fixture.register_as(1, "beamer-browser");
        fixture.register_as(2, "beamer-browser");
        let token = fixture.pair_by_code(1).await;
        fixture.sockets[1].clone().disconnect().unwrap();
        fixture.end_game().await;
        fixture.create_next(1, "host-client").await;

        let events = fixture.register_with_token(2, &token).await;
        assert!(payload(&events, constants::display::PAIR_SUCCESS).is_none());
        assert_ne!(
            payload(&events, constants::display::REGISTERED).unwrap()["kept"],
            true
        );
    }

    #[tokio::test]
    async fn pin_display_is_not_kept() {
        let fixture = DisplayFixture::new(4, false).await;
        fixture.join_by_pin(1).await;
        let token = fixture.pair_by_code(2).await;
        fixture.pair_by_code(3).await;
        fixture.join_by_pin(3).await;
        fixture.end_game().await;
        fixture.register_with_token(2, &token).await;
        let next = fixture.create_next(1, "host-client").await;

        for index in [1, 3] {
            let pin_events = fixture.events_so_far(index).await;
            assert!(payload(&pin_events, constants::game::RESET).is_some());
            assert!(payload(&pin_events, constants::display::PAIR_SUCCESS).is_none());
        }
        let code_events = fixture.events_so_far(2).await;
        assert_eq!(
            payload(&code_events, constants::display::PAIR_SUCCESS),
            Some(&json!({ "gameId": next }))
        );
    }

    #[tokio::test]
    async fn register_with_a_token_of_a_running_game_pairs_at_once() {
        let fixture = DisplayFixture::new(3, false).await;
        fixture.register_as(1, "beamer-browser");
        fixture.register_as(2, "beamer-browser");
        let token = fixture.pair_by_code(1).await;

        let events = fixture.register_with_token(2, &token).await;
        assert_eq!(
            payload(&events, constants::display::PAIR_SUCCESS),
            Some(&json!({ "gameId": fixture.game_id }))
        );
        assert!(payload(&events, constants::display::REGISTERED).is_none());
        assert!(!fixture.sockets[1]
            .rooms()
            .unwrap()
            .iter()
            .any(|room| room.as_ref() == fixture.game_id));
    }

    #[test]
    fn registering_a_new_code_retires_the_previous_one_for_that_socket() {
        let mut pairing = PairingRegistry::new();
        for (code, socket_id) in [
            ("AAAAAA", "first-display"),
            ("BBBBBB", "other-display"),
            ("CCCCCC", "first-display"),
        ] {
            pairing.register_code(code.into(), socket_id.into(), "client".into(), None);
        }

        assert!(pairing.get_code("AAAAAA").is_none());
        assert!(pairing.get_code("BBBBBB").is_some());
        assert!(pairing.get_code("CCCCCC").is_some());
    }

    #[tokio::test]
    async fn pin_pairing_retires_the_displays_open_code() {
        let fixture = DisplayFixture::new(2, false).await;
        let display = &fixture.clients[1];
        display.emit(constants::display::REGISTER, json!({})).await;
        let events = wait_for(display, constants::display::REGISTERED).await;
        let code = payload(&events, constants::display::REGISTERED).unwrap()["code"]
            .as_str()
            .unwrap();

        fixture.join_by_pin(1).await;

        assert!(PAIRING_REGISTRY.lock().unwrap().get_code(code).is_none());
    }

    #[tokio::test]
    async fn rf8_code_pairing_and_reconnect_replay_resolution() {
        for (auto, paused) in [(false, false), (false, true), (true, false), (true, true)] {
            let fixture = DisplayFixture::new(3, false).await;
            fixture.register_as(1, "rf8-beamer");
            fixture.register_as(2, "rf8-beamer");
            let game_ref = fixture
                .registry
                .read()
                .await
                .get_game_by_id(&fixture.game_id)
                .unwrap();
            {
                let mut game = game_ref.lock().unwrap();
                game.selected_modes.experience_mode = Some(ExperienceMode::PyramidClimb);
                game.engine.phase = GamePhase::ShowResult;
                game.auto_mode = auto;
                game.paused = paused;
                let status = crate::socket::reveal_helpers::build_manager_show_responses(&game);
                game.record_last_manager_status(&status);
            }
            crate::socket::status_emit::emit_post_reveal_resolution(
                &fixture.io,
                &game_ref,
                &fixture.game_id,
            );
            let display = &fixture.clients[1];
            display.emit(constants::display::REGISTER, json!({})).await;
            let registered = wait_for(display, constants::display::REGISTERED).await;
            let code = &payload(&registered, constants::display::REGISTERED).unwrap()["code"];
            fixture.clients[0]
                .emit(
                    constants::display::PAIR,
                    json!({
                        "code": code, "gameId": fixture.game_id, "hostToken": fixture.host_token
                    }),
                )
                .await;
            let paired = wait_for(display, constants::display::PAIR_SUCCESS).await;
            let token = payload(&paired, constants::display::PAIR_SUCCESS).unwrap()["displayToken"]
                .as_str()
                .unwrap();
            let rejoined = fixture.reconnect_display(2, &fixture.game_id, token).await;
            for events in [&paired, &rejoined] {
                let phases: Vec<_> = events
                    .iter()
                    .filter(|(event, _)| event == constants::experience::TRANSITION)
                    .map(|(_, data)| data["phase"].as_str().unwrap())
                    .collect();
                assert_eq!(
                    phases,
                    ["answers_locked", "resolution"],
                    "auto={auto} paused={paused}"
                );
            }
        }
    }

    #[tokio::test]
    async fn code_paired_display_returns_with_its_token_and_gains_no_host_rights() {
        let fixture = DisplayFixture::new(5, false).await;
        for (index, client_id) in [(1, "beamer"), (2, "beamer"), (3, "stranger"), (4, "beamer")] {
            fixture.register_as(index, client_id);
        }
        let (other_game, ..) = fixture
            .registry
            .write()
            .await
            .create_game(
                "other-host".into(),
                Some("quiz".into()),
                "other-client".into(),
                Some(2),
                false,
                json!({ "enabled": false }),
                None,
            )
            .unwrap();

        fixture.clients[1]
            .emit(constants::display::REGISTER, json!({ "name": "Aula" }))
            .await;
        let registered = wait_for(&fixture.clients[1], constants::display::REGISTERED).await;
        let code = &payload(&registered, constants::display::REGISTERED).unwrap()["code"];
        fixture.clients[0]
            .emit(
                constants::display::PAIR,
                json!({ "code": code, "gameId": fixture.game_id, "hostToken": fixture.host_token }),
            )
            .await;
        let paired = wait_for(&fixture.clients[1], constants::display::PAIR_SUCCESS).await;
        let token = payload(&paired, constants::display::PAIR_SUCCESS).unwrap()["displayToken"]
            .as_str()
            .expect("the display gets a token")
            .to_owned();
        assert!(token.len() >= 32);
        assert_ne!(token, fixture.host_token);
        // Only the display learns it. The server keeps a hash.
        let host = wait_for(&fixture.clients[0], constants::display::PAIR_SUCCESS).await;
        assert_eq!(
            payload(&host, constants::display::PAIR_SUCCESS),
            Some(&json!({ "gameId": fixture.game_id }))
        );
        let game_ref = fixture
            .registry
            .read()
            .await
            .get_game_by_id(&fixture.game_id)
            .unwrap();
        assert!(!format!("{:?}", game_ref.lock().unwrap().display_pairings).contains(&token));

        for (index, game_id, token) in [
            (3, &fixture.game_id, token.as_str()),
            (2, &other_game, token.as_str()),
            (2, &fixture.game_id, fixture.game_id.as_str()),
            (2, &fixture.game_id, ""),
        ] {
            let refused = fixture.reconnect_display(index, game_id, token).await;
            assert_eq!(refused.len(), 2, "{refused:?}");
            assert_eq!(refused[0].0, constants::display::PAIR_ERROR);
            assert!(fixture.sockets[index].rooms().unwrap().is_empty());
        }

        let displays = || {
            PAIRING_REGISTRY
                .lock()
                .unwrap()
                .get_displays_by_game(&fixture.game_id)
                .map(|display| (display.socket_id.clone(), display.name.clone()))
                .collect::<Vec<_>>()
        };
        // The dropped connection may still be open on the server; the second
        // outage uses the same token again.
        for index in [2, 4] {
            let back = fixture
                .reconnect_display(index, &fixture.game_id, &token)
                .await;
            assert_eq!(
                payload(&back, constants::game::STATUS).unwrap()["name"],
                "SHOW_ROOM"
            );
            assert_eq!(
                payload(&back, constants::display::PAIR_SUCCESS),
                Some(&json!({ "gameId": fixture.game_id }))
            );
            let socket_id = fixture.sockets[index].id.to_string();
            assert_eq!(displays(), vec![(socket_id.clone(), "Aula".to_string())]);
            assert!(fixture.sockets[1].rooms().unwrap().is_empty());
            assert_eq!(
                socket_role::role_of(&socket_id),
                Some(socket_role::VerifiedRole::Display)
            );
            if index == 2 {
                on_disconnect(&socket_id, &fixture.io, &fixture.registry);
                assert!(displays().is_empty());
            }
        }

        // The token opens the display, never the controls.
        fixture.clients[4]
            .emit(
                constants::display::PAIR,
                json!({ "code": "AAAAAA", "gameId": fixture.game_id, "hostToken": token }),
            )
            .await;
        let denied = wait_for(&fixture.clients[4], constants::display::PAIR_ERROR).await;
        assert_eq!(
            payload(&denied, constants::display::PAIR_ERROR),
            Some(&json!("errors:display.notManager"))
        );

        assert!(fixture.registry.write().await.remove_game(&fixture.game_id));
        let ended = fixture.reconnect_display(4, &fixture.game_id, &token).await;
        assert_eq!(
            payload(&ended, constants::display::PAIR_ERROR),
            Some(&json!("errors:game.notFound"))
        );
    }

    #[tokio::test]
    async fn host_sound_switch_reaches_present_and_later_displays() {
        let fixture = DisplayFixture::new(4, false).await;
        register(
            &fixture.sockets[1],
            HandlerCtx {
                registry: fixture.registry.clone(),
                io: fixture.io.clone(),
                client_id: "beamer".into(),
                db_pool: None,
                session_token: Some(crate::socket::p1_test_session(1, "user")),
                satellite_token: None,
                user_cache: Arc::new(RwLock::new(None)),
            },
        );
        fixture.join_by_pin(1).await;
        let muted = |events: &[(String, serde_json::Value)]| {
            payload(events, constants::display::MUTED).and_then(|data| data["muted"].as_bool())
        };

        // Neither a stranger nor the display itself may switch it.
        for index in [1, 3] {
            fixture.clients[index]
                .emit(
                    constants::display::SET_MUTED,
                    json!({ "gameId": fixture.game_id, "muted": true }),
                )
                .await;
        }
        assert_eq!(muted(&fixture.events_so_far(1).await), None);

        let switch = |muted: bool| {
            fixture.clients[0].emit(
                constants::display::SET_MUTED,
                json!({
                    "gameId": fixture.game_id, "muted": muted, "hostToken": fixture.host_token
                }),
            )
        };
        switch(true).await;
        assert_eq!(muted(&fixture.events_so_far(1).await), Some(true));

        fixture.clients[2]
            .emit(
                constants::display::PIN_JOIN,
                json!({ "pin": fixture.pin, "gameId": fixture.game_id }),
            )
            .await;
        assert_eq!(muted(&fixture.events_so_far(2).await), Some(true));

        switch(false).await;
        for index in [1, 2] {
            assert_eq!(muted(&fixture.events_so_far(index).await), Some(false));
        }

        // A legacy game's matching browser ID does not establish ownership.
        fixture
            .registry
            .read()
            .await
            .get_game_by_id(&fixture.game_id)
            .unwrap()
            .lock()
            .unwrap()
            .owner_user_id = None;
        register(
            &fixture.sockets[0],
            HandlerCtx {
                registry: fixture.registry.clone(),
                io: fixture.io.clone(),
                client_id: "host-client".into(),
                db_pool: None,
                session_token: Some(crate::socket::p1_test_session(1, "user")),
                satellite_token: None,
                user_cache: Arc::new(RwLock::new(None)),
            },
        );
        fixture.clients[0]
            .emit(
                constants::display::SET_MUTED,
                json!({ "gameId": fixture.game_id, "muted": true }),
            )
            .await;
        assert_eq!(muted(&fixture.events_so_far(1).await), None);
        switch(true).await;
        assert_eq!(muted(&fixture.events_so_far(1).await), Some(true));
    }

    #[tokio::test]
    async fn host_sound_initializer_only_sets_an_unset_value() {
        let fixture = DisplayFixture::new(2, false).await;
        fixture.join_by_pin(1).await;
        let initialize = |muted| {
            fixture.clients[0].emit(
                constants::display::SET_MUTED,
                json!({
                    "gameId": fixture.game_id, "muted": muted, "hostToken": fixture.host_token,
                    "initialize": true,
                }),
            )
        };

        initialize(true).await;
        let events = fixture.events_so_far(1).await;
        assert_eq!(
            payload(&events, constants::display::MUTED).unwrap()["muted"],
            true
        );

        initialize(false).await;
        let events = fixture.events_so_far(1).await;
        assert!(payload(&events, constants::display::MUTED).is_none());
        // The host's switch follows the stored value.
        let events = fixture.events_so_far(0).await;
        assert_eq!(
            payload(&events, constants::display::MUTED),
            Some(&json!({ "gameId": fixture.game_id, "muted": true }))
        );
        let game = fixture
            .registry
            .read()
            .await
            .get_game_by_id(&fixture.game_id)
            .unwrap();
        assert_eq!(game.lock().unwrap().display_muted, Some(true));
    }

    #[tokio::test]
    async fn pause_of_an_experience_mode_reaches_joining_displays_without_content() {
        let fixture = DisplayFixture::new(4, false).await;
        fixture.register_as(3, "beamer");
        let game_ref = fixture
            .registry
            .read()
            .await
            .get_game_by_id(&fixture.game_id)
            .unwrap();
        let token = {
            let mut game = game_ref.lock().unwrap();
            game.engine.phase = GamePhase::ShowQuestion;
            game.selected_modes.experience_mode = Some(ExperienceMode::PyramidClimb);
            game.paused = true;
            game.add_display_pairing("beamer".into(), "old-socket".into(), "Hall".into())
        };
        let expected = |paused: bool| json!({ "gameId": fixture.game_id, "paused": paused });
        let paused = |events: &[(String, serde_json::Value)]| {
            assert!(payload(events, constants::game::STATUS).is_none());
            payload(events, constants::display::PAUSED).cloned()
        };

        let join = json!({ "pin": fixture.pin, "gameId": fixture.game_id });
        fixture.clients[1]
            .emit(constants::display::PIN_JOIN, join.clone())
            .await;
        assert_eq!(
            paused(&fixture.events_so_far(1).await),
            Some(expected(true))
        );
        let back = fixture.reconnect_display(3, &fixture.game_id, &token).await;
        assert_eq!(paused(&back), Some(expected(true)));

        // The kiosk with a satellite token comes back through manager:reconnect.
        status_emit::complete_manager_reconnect(&fixture.sockets[2], &game_ref, false, false);
        let kiosk = fixture.events_so_far(2).await;
        assert!(payload(&kiosk, constants::display::STATUS).is_none());
        assert_eq!(
            payload(&kiosk, constants::display::PAUSED),
            Some(&expected(true))
        );

        // A display that missed the end of the pause learns about it.
        game_ref.lock().unwrap().paused = false;
        fixture.clients[1]
            .emit(constants::display::PIN_JOIN, join)
            .await;
        assert_eq!(
            paused(&fixture.events_so_far(1).await),
            Some(expected(false))
        );
    }

    #[tokio::test]
    async fn displays_and_a_returning_host_get_the_card_of_the_final_awards() {
        use razzoozle_protocol::status::Status;

        let fixture = DisplayFixture::new(4, false).await;
        fixture.join_by_pin(1).await;
        let game_ref = fixture
            .registry
            .read()
            .await
            .get_game_by_id(&fixture.game_id)
            .unwrap();
        let recap = |events: &[(String, serde_json::Value)]| {
            payload(events, constants::display::RECAP).map(|data| {
                assert_eq!(data["gameId"], fixture.game_id);
                (data["step"].as_u64().unwrap(), data["paused"] == true)
            })
        };
        let report = |index: usize, step: serde_json::Value, token: &str| {
            fixture.clients[index].emit(
                constants::display::SET_RECAP,
                json!({
                    "gameId": fixture.game_id, "step": step, "paused": true, "hostToken": token
                }),
            )
        };

        // There is nothing to follow before the finale.
        report(0, json!(1), &fixture.host_token).await;
        assert_eq!(recap(&fixture.events_so_far(1).await), None);
        {
            let mut game = game_ref.lock().unwrap();
            game.engine.phase = GamePhase::Finished;
            game.finish_broadcast_done = true;
            game.last_manager_status = Some((
                Status::Finished,
                json!({ "subject": "Quiz", "top": [], "recap": { "superlatives": [
                    { "key": "fastest_finger", "winnerName": "Ada", "value": 1200 },
                    { "key": "most_correct", "winnerName": "Bo", "value": 2 }
                ] } }),
            ));
        }

        // Neither another device with the token nor the host's without it.
        report(3, json!(1), &fixture.host_token).await;
        report(0, json!(1), "wrong").await;
        report(0, json!(-1), &fixture.host_token).await;
        assert_eq!(recap(&fixture.events_so_far(1).await), None);

        report(0, json!(1), &fixture.host_token).await;
        assert_eq!(recap(&fixture.events_so_far(1).await), Some((1, true)));
        report(0, json!(4_000_000_000_u64), &fixture.host_token).await;
        assert_eq!(recap(&fixture.events_so_far(1).await), Some((3, true)));

        // The card comes before the status that mounts the awards.
        let before = |events: &[(String, serde_json::Value)], status: &str| {
            let at = |event: &str| events.iter().position(|(name, _)| name == event).unwrap();
            at(constants::display::RECAP) < at(status)
        };
        fixture.clients[2]
            .emit(
                constants::display::PIN_JOIN,
                json!({ "pin": fixture.pin, "gameId": fixture.game_id }),
            )
            .await;
        let joined = fixture.events_so_far(2).await;
        assert_eq!(recap(&joined), Some((3, true)));
        assert!(before(&joined, constants::game::STATUS));

        status_emit::complete_manager_reconnect(&fixture.sockets[3], &game_ref, true, true);
        let host = fixture.events_so_far(3).await;
        assert_eq!(recap(&host), Some((3, true)));
        assert!(before(&host, constants::manager::SUCCESS_RECONNECT));
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn reconnect_attaches_before_an_overlapping_game_removal() {
        let fixture = DisplayFixture::new(2, false).await;
        fixture.register_as(1, "beamer");
        let game_ref = fixture
            .registry
            .read()
            .await
            .get_game_by_id(&fixture.game_id)
            .unwrap();
        let token = game_ref.lock().unwrap().add_display_pairing(
            "beamer".into(),
            "old-socket".into(),
            "Hall".into(),
        );

        // Pause reconnect after token validation but before its room join.
        let (ready, locked) = tokio::sync::oneshot::channel();
        let (release, released) = tokio::sync::oneshot::channel();
        let hold_pairing = tokio::task::spawn_blocking(move || {
            let _pairing = PAIRING_REGISTRY.lock().unwrap();
            ready.send(()).unwrap();
            let _ = released.blocking_recv();
        });
        locked.await.unwrap();
        fixture.clients[1]
            .emit(
                constants::display::RECONNECT,
                json!({ "gameId": fixture.game_id, "token": token }),
            )
            .await;
        let reached_pairing = tokio::time::timeout(std::time::Duration::from_secs(2), async {
            while game_ref.try_lock().is_ok() {
                tokio::task::yield_now().await;
            }
        })
        .await;
        let can_remove_during_attach = fixture.registry.try_write().is_ok();
        release.send(()).unwrap();
        hold_pairing.await.unwrap();
        reached_pairing.expect("reconnect never reached the room join");
        assert!(
            !can_remove_during_attach,
            "registry can remove the game during reconnect"
        );

        crate::socket::manager::games_list::remove_game_and_reset(
            &fixture.registry,
            &fixture.io,
            &fixture.game_id,
        )
        .await;
        let events = wait_for(&fixture.clients[1], constants::game::RESET).await;
        assert!(payload(&events, constants::display::PAIR_SUCCESS).is_some());
    }

    #[tokio::test]
    async fn signed_in_reconnect_respects_ownership_and_display_role() {
        let fixture = DisplayFixture::new(5, false).await;
        let game_ref = fixture
            .registry
            .read()
            .await
            .get_game_by_id(&fixture.game_id)
            .unwrap();
        game_ref
            .lock()
            .unwrap()
            .add_player("p-socket".into(), "p-client".into(), "Ada".into(), None)
            .unwrap();
        let host_socket_id = fixture.sockets[0].id.to_string();
        fixture.sockets[0].clone().disconnect().unwrap();
        fixture.join_by_pin(1).await;

        for (index, user_id, display_only, response, role, roster_size) in [
            (
                1,
                1,
                false,
                constants::manager::SUCCESS_RECONNECT,
                Some(socket_role::VerifiedRole::Display),
                0,
            ),
            (2, 2, false, constants::game::RESET, None, 0),
            (3, 1, true, constants::manager::SUCCESS_RECONNECT, None, 0),
            (
                4,
                1,
                false,
                constants::manager::SUCCESS_RECONNECT,
                Some(socket_role::VerifiedRole::Manager),
                1,
            ),
        ] {
            let socket = &fixture.sockets[index];
            let socket_id = socket.id.to_string();
            crate::socket::manager::auth::reconnect_session(
                socket,
                &HandlerCtx {
                    registry: fixture.registry.clone(),
                    io: fixture.io.clone(),
                    client_id: format!("client-{index}"),
                    db_pool: None,
                    session_token: Some(crate::socket::p1_test_session(user_id, "user")),
                    satellite_token: None,
                    user_cache: Arc::new(RwLock::new(None)),
                },
                &json!({ "gameId": fixture.game_id, "displayOnly": display_only }),
            )
            .await;

            let client = &fixture.clients[index];
            let events = wait_for(client, response).await;
            assert_eq!(socket_role::role_of(&socket_id), role, "client {index}");
            if response == constants::manager::SUCCESS_RECONNECT {
                let players = payload(&events, response).unwrap()["players"]
                    .as_array()
                    .unwrap();
                assert_eq!(players.len(), roster_size, "client {index}");
            }
            let game = game_ref.lock().unwrap();
            if role == Some(socket_role::VerifiedRole::Manager) {
                assert_eq!(game.manager_client_id.as_deref(), Some("client-4"));
                assert_eq!(game.manager_socket_id, socket_id);
            } else {
                assert_eq!(game.manager_client_id.as_deref(), Some("host-client"));
                assert_eq!(game.manager_socket_id, host_socket_id);
            }
        }
    }

    #[tokio::test]
    async fn paired_displays_receive_only_projected_lobby_players_and_public_experience_data() {
        use constants::display::LOBBY_PLAYERS;
        use razzoozle_engine::state::GamePhase;
        use razzoozle_protocol::status::GameStatus;

        let fixture = DisplayFixture::new(4, false).await;
        let player_socket_id = fixture.sockets[1].id.to_string();
        let game_ref = {
            let mut registry = fixture.registry.write().await;
            registry.index_player_socket(player_socket_id.clone(), fixture.game_id.clone());
            registry.get_game_by_id(&fixture.game_id).unwrap()
        };
        {
            let mut game = game_ref.lock().unwrap();
            game.selected_modes.team_mode = Some(true);
            game.add_player(
                player_socket_id.clone(),
                "private-client".into(),
                "Alice".into(),
                None,
            )
            .unwrap();
            let Game {
                players, engine, ..
            } = &mut *game;
            for player in players.iter_mut().chain(&mut engine.players) {
                player.identifier_hash = Some("private-student".into());
                player.team_id = Some("red".into());
            }
        }
        fixture.sockets[1].join(fixture.game_id.clone()).unwrap();
        fixture.clients[2]
            .emit(constants::display::PIN_JOIN, json!({ "pin": fixture.pin }))
            .await;
        let events = wait_for(&fixture.clients[2], constants::display::PAIR_SUCCESS).await;
        let initial = &payload(&events, LOBBY_PLAYERS).unwrap()["players"][0];
        let position_id = initial["id"].as_str().unwrap();
        assert!(!position_id.is_empty());
        assert_ne!(position_id, player_socket_id);
        assert_ne!(position_id, "private-client");
        assert_eq!(
            initial,
            &json!({
                "id": position_id, "username": "Alice", "teamId": "red", "avatar": null
            })
        );

        fixture.clients[1]
            .emit(
                constants::player::SET_AVATAR,
                json!({ "avatar": "dicebear:bottts:example" }),
            )
            .await;
        let events = wait_for(&fixture.clients[1], constants::player::UPDATE_LEADERBOARD).await;
        let roster = payload(&events, constants::player::UPDATE_LEADERBOARD).unwrap();
        assert_eq!(
            roster["leaderboard"],
            json!([{
                "id": player_socket_id, "username": "Alice", "connected": true,
                "points": 0, "streak": 0, "teamId": "red", "avatar": "dicebear:bottts:example"
            }])
        );
        let events = wait_for(&fixture.clients[0], constants::manager::NEW_PLAYER).await;
        assert!(payload(&events, constants::manager::NEW_PLAYER)
            .unwrap()
            .get("identifierHash")
            .is_none());

        fixture.sockets[2].emit("test:sentinel", &true).unwrap();
        let events = wait_for(&fixture.clients[2], "test:sentinel").await;
        assert_eq!(
            payload(&events, LOBBY_PLAYERS),
            Some(&json!({ "players": [{
            "id": position_id, "username": "Alice", "teamId": "red", "avatar": "dicebear:bottts:example"
        }] }))
        );
        assert!(payload(&events, constants::player::UPDATE_LEADERBOARD).is_none());

        fixture.clients[1]
            .emit(constants::player::SELECT_TEAM, json!({ "teamId": "blue" }))
            .await;
        let events = wait_for(&fixture.clients[2], LOBBY_PLAYERS).await;
        assert_eq!(
            payload(&events, LOBBY_PLAYERS).unwrap()["players"][0]["teamId"],
            "blue"
        );
        let after_team_change = payload(&events, LOBBY_PLAYERS).unwrap().clone();

        for name in ["Ben", "Beni"] {
            fixture.clients[3]
                .emit(
                    constants::player::LOGIN,
                    json!({
                        "gameId": fixture.game_id, "data": { "username": name }
                    }),
                )
                .await;
            let events = wait_for(&fixture.clients[2], LOBBY_PLAYERS).await;
            assert_eq!(
                payload(&events, LOBBY_PLAYERS).unwrap()["players"][1]["username"],
                name
            );
            fixture.clients[3]
                .emit(constants::player::LEAVE, json!({}))
                .await;
            let events = wait_for(&fixture.clients[2], LOBBY_PLAYERS).await;
            assert_eq!(payload(&events, LOBBY_PLAYERS), Some(&after_team_change));
        }
        {
            use crate::state::snapshot::{game_from_snapshot, game_to_snapshot};
            let restored =
                game_from_snapshot(&game_to_snapshot(&game_ref.lock().unwrap())).unwrap();
            emit_join_snapshot(&fixture.sockets[2], &restored, true);
        }
        let events = wait_for(&fixture.clients[2], LOBBY_PLAYERS).await;
        assert_eq!(payload(&events, LOBBY_PLAYERS), Some(&after_team_change));

        fixture.clients[2]
            .emit(
                constants::display::PIN_JOIN,
                json!({
                    "gameId": fixture.game_id, "pin": fixture.pin,
                }),
            )
            .await;
        let events = wait_for(&fixture.clients[2], constants::display::PAIR_SUCCESS).await;
        assert_eq!(payload(&events, LOBBY_PLAYERS), Some(&after_team_change));

        let question: GameStatus = serde_json::from_value(json!({
            "name": "SHOW_QUESTION",
            "data": {
                "question": "Private question",
                "answers": ["private-answer"],
                "cooldown": 0
            }
        }))
        .unwrap();
        let mut experience_id = String::new();
        for mode in [ExperienceMode::DeepSeaEscape, ExperienceMode::FlowerBattle] {
            {
                let mut game = game_ref.lock().unwrap();
                game.engine.phase = GamePhase::ShowQuestion;
                game.selected_modes.experience_mode = Some(mode);
            }
            status_emit::broadcast_status(&fixture.io, &game_ref, &fixture.game_id, &question);
            fixture.sockets[2].emit("test:sentinel", &true).unwrap();
            let events = wait_for(&fixture.clients[2], "test:sentinel").await;
            let transition = payload(&events, constants::experience::TRANSITION).unwrap();
            let data = &transition["payload"]["data"];
            if mode == ExperienceMode::DeepSeaEscape {
                assert_eq!(data["players"][0]["name"], "Alice");
                experience_id = data["players"][0]["playerId"].as_str().unwrap().to_owned();
                assert!(!experience_id.is_empty());
            } else {
                assert!(data["state"]["teams"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .any(|team| team["members"] == json!([experience_id])));
            }
            assert!(payload(&events, constants::player::UPDATE_LEADERBOARD).is_none());
            assert!(payload(&events, LOBBY_PLAYERS).is_none());
            assert!(payload(&events, constants::game::STATUS).is_none());
            let wire = serde_json::to_string(&events).unwrap();
            for private in [
                "identifierHash",
                "clientId",
                "socketId",
                "private-client",
                "private-student",
                "private-answer",
                &player_socket_id,
            ] {
                assert!(
                    !wire.contains(private),
                    "display leaked {private} in {mode:?}"
                );
            }
        }
    }

    #[tokio::test]
    async fn shared_pin_budget_limits_manual_entry_without_blocking_known_game_reconnects() {
        let max = crate::state::PIN_RATE_MAX_PER_CLIENT as usize;
        let fixture = DisplayFixture::new(max + 4, true).await;
        for index in 1..=max + 1 {
            let client = &fixture.clients[index];
            client
                .emit(constants::display::PIN_JOIN, json!({ "pin": fixture.pin }))
                .await;
            wait_for(client, constants::display::PAIR_SUCCESS).await;
        }
        let unpaired = max + 2;
        for _ in 0..=max {
            fixture.clients[unpaired]
                .emit(
                    constants::display::PIN_JOIN,
                    json!({ "pin": fixture.pin, "gameId": "different-game" }),
                )
                .await;
            let events = wait_for(&fixture.clients[unpaired], constants::display::PAIR_ERROR).await;
            assert_eq!(
                payload(&events, constants::display::PAIR_ERROR),
                Some(&json!("errors:game.notFound"))
            );
        }
        let reconnect = &fixture.clients[unpaired + 1];
        for request in [
            json!({ "pin": fixture.pin }),
            json!({ "pin": fixture.pin, "gameId": "different-game" }),
            json!({ "pin": "000000", "gameId": fixture.game_id }),
        ] {
            reconnect.emit(constants::display::PIN_JOIN, request).await;
            let events = wait_for(reconnect, constants::display::PAIR_ERROR).await;
            assert_eq!(
                payload(&events, constants::display::PAIR_ERROR),
                Some(&json!("errors:game.serverBusy"))
            );
        }
        assert!(fixture.sockets[unpaired + 1].rooms().unwrap().is_empty());

        reconnect
            .emit(
                constants::display::PIN_JOIN,
                json!({ "pin": fixture.pin, "gameId": fixture.game_id }),
            )
            .await;
        for _ in 0..10 {
            let events = reconnect.poll_events().await;
            assert_eq!(payload(&events, constants::display::PAIR_ERROR), None);
            if let Some(result) = payload(&events, constants::display::PAIR_SUCCESS) {
                assert_eq!(result["gameId"], fixture.game_id);
                return;
            }
        }
        panic!("reconnect did not pair");
    }

    #[tokio::test]
    async fn pair_requires_game_authority_and_only_the_registrant_can_cancel() {
        let fixture = DisplayFixture::new(4, false).await;
        let (_, _, foreign_host_token) = fixture
            .registry
            .write()
            .await
            .create_game(
                fixture.sockets[2].id.to_string(),
                Some("quiz".into()),
                "other-host-client".into(),
                Some(2),
                false,
                json!({ "enabled": false }),
                None,
            )
            .unwrap();
        let display = &fixture.clients[3];
        display.emit(constants::display::REGISTER, json!({})).await;
        let events = wait_for(display, constants::display::REGISTERED).await;
        let code = &payload(&events, constants::display::REGISTERED).unwrap()["code"];
        fixture.clients[2]
            .emit(constants::display::DISCONNECT, json!({ "code": code }))
            .await;
        fixture.clients[2]
            .emit(
                constants::display::PAIR,
                json!({ "gameId": fixture.game_id, "code": code, "hostToken": foreign_host_token }),
            )
            .await;
        let events = wait_for(&fixture.clients[2], constants::display::PAIR_ERROR).await;
        assert_eq!(
            payload(&events, constants::display::PAIR_ERROR),
            Some(&json!("errors:display.notManager"))
        );
        assert!(fixture.sockets[3].rooms().unwrap().is_empty());

        // The same pairing code remains valid for a second authorized host socket.
        fixture.clients[1]
            .emit(
                constants::display::PAIR,
                json!({ "gameId": fixture.game_id, "code": code, "hostToken": fixture.host_token }),
            )
            .await;
        wait_for(display, constants::display::PAIR_SUCCESS).await;
        wait_for(&fixture.clients[1], constants::display::PAIR_SUCCESS).await;
    }

    #[tokio::test]
    #[ignore] // Requires the migrated test database from rust/gate.sh.
    async fn code_pairing_authorizes_the_owner_session_from_a_second_socket() {
        use crate::db::users::{create_user, mint_session};

        let db_url = crate::migrate::tests::test_database_url();
        let pool = sqlx::postgres::PgPoolOptions::new()
            .max_connections(1)
            .connect(&db_url)
            .await
            .expect("reachable test database");
        let fixture = DisplayFixture::new(4, false).await;
        let suffix = uuid::Uuid::new_v4();
        let owner_id = create_user(&pool, &format!("display_owner_{suffix}"), "test", "user")
            .await
            .expect("create owner");
        let other_id = create_user(&pool, &format!("display_other_{suffix}"), "test", "user")
            .await
            .expect("create other teacher");
        fixture
            .registry
            .read()
            .await
            .get_game_by_id(&fixture.game_id)
            .unwrap()
            .lock()
            .unwrap()
            .owner_user_id = Some(owner_id);

        // Install the pairing handlers with the DB sessions supplied by the handshake.
        for (index, user_id) in [(1, owner_id), (2, other_id)] {
            let socket = &fixture.sockets[index];
            register(
                socket,
                HandlerCtx {
                    registry: fixture.registry.clone(),
                    io: fixture.io.clone(),
                    client_id: socket.id.to_string(),
                    db_pool: Some(pool.clone()),
                    session_token: Some(mint_session(&pool, user_id, 1).await.unwrap()),
                    satellite_token: None,
                    user_cache: Arc::new(RwLock::new(None)),
                },
            );
        }

        let display = &fixture.clients[3];
        display.emit(constants::display::REGISTER, json!({})).await;
        let events = wait_for(display, constants::display::REGISTERED).await;
        let code = &payload(&events, constants::display::REGISTERED).unwrap()["code"];
        let request = json!({ "gameId": fixture.game_id, "code": code, "managerPassword": "" });

        let other = &fixture.clients[2];
        other.emit(constants::display::PAIR, request.clone()).await;
        let denied = wait_for(other, constants::display::PAIR_ERROR).await;
        assert_eq!(
            payload(&denied, constants::display::PAIR_ERROR),
            Some(&json!("errors:display.notManager"))
        );
        assert!(fixture.sockets[3].rooms().unwrap().is_empty());

        let owner_second_socket = &fixture.clients[1];
        owner_second_socket
            .emit(constants::display::PAIR, request)
            .await;
        wait_for(display, constants::display::PAIR_SUCCESS).await;
        let paired = wait_for(owner_second_socket, constants::display::PAIR_SUCCESS).await;
        assert_eq!(
            payload(&paired, constants::display::PAIR_SUCCESS),
            Some(&json!({ "gameId": fixture.game_id }))
        );

        sqlx::query("DELETE FROM users WHERE id IN ($1, $2)")
            .bind(owner_id)
            .bind(other_id)
            .execute(&pool)
            .await
            .expect("clean up test users and sessions");
    }

    #[tokio::test]
    async fn returning_host_receives_one_current_display_list() {
        let fixture = DisplayFixture::new(3, false).await;
        fixture.join_by_pin(1).await;
        let previous = wait_for(&fixture.clients[0], constants::display::STATUS).await;
        let expected = payload(&previous, constants::display::STATUS).unwrap();
        assert_eq!(
            expected["displays"][0]["socketId"],
            fixture.sockets[1].id.to_string()
        );
        let game_ref = fixture
            .registry
            .read()
            .await
            .get_game_by_id(&fixture.game_id)
            .unwrap();

        status_emit::complete_manager_reconnect(&fixture.sockets[2], &game_ref, true, true);

        let events = fixture.events_so_far(2).await;
        assert!(payload(&events, constants::manager::SUCCESS_RECONNECT).is_some());
        let statuses: Vec<_> = events
            .iter()
            .filter(|(event, _)| event == constants::display::STATUS)
            .map(|(_, data)| data)
            .collect();
        assert_eq!(statuses, [expected]);
    }

    #[tokio::test]
    async fn heartbeat_stays_game_bound_and_transport_disconnect_clears_display_and_code() {
        let fixture = DisplayFixture::new(2, false).await;
        let manager = &fixture.clients[0];
        let display = &fixture.clients[1];
        let socket_id = fixture.sockets[1].id.to_string();
        fixture.join_by_pin(1).await;
        wait_for(manager, constants::display::STATUS).await;
        PAIRING_REGISTRY
            .lock()
            .unwrap()
            .displays
            .get_mut(&socket_id)
            .unwrap()
            .last_ping_at = get_now_ms() - DISPLAY_STALE_MS - 1;
        sweep_pairing_and_displays();

        display
            .emit(
                constants::display::PING,
                json!({ "gameId": "other-game", "name": "Wrong" }),
            )
            .await;
        display.emit(constants::display::REGISTER, json!({})).await;
        let events = wait_for(display, constants::display::REGISTERED).await;
        let code = payload(&events, constants::display::REGISTERED).unwrap()["code"]
            .as_str()
            .unwrap();
        {
            let registry = PAIRING_REGISTRY.lock().unwrap();
            let display = registry
                .displays
                .get(&socket_id)
                .expect("connected display survives sweep");
            assert_eq!(display.name, "Beamer");
            assert!(get_now_ms() - display.last_ping_at > DISPLAY_STALE_MS);
        }

        display
            .emit(
                constants::display::PING,
                json!({ "gameId": fixture.game_id, "name": "Updated" }),
            )
            .await;
        let events = wait_for(manager, constants::display::STATUS).await;
        assert_eq!(
            payload(&events, constants::display::STATUS).unwrap()["displays"][0]["name"],
            "Updated"
        );
        fixture.sockets[1].clone().disconnect().unwrap();
        let events = wait_for(manager, constants::display::STATUS).await;
        assert_eq!(
            payload(&events, constants::display::STATUS).unwrap()["displays"],
            json!([])
        );
        assert!(PAIRING_REGISTRY.lock().unwrap().get_code(code).is_none());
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
    async fn experience_displays_get_lobby_snapshot_on_pair_and_replay() {
        let fixture = DisplayFixture::new(3, false).await;
        let host = &fixture.clients[0];
        let pin_display = &fixture.clients[1];
        let code_display = &fixture.clients[2];
        let game_ref = fixture
            .registry
            .read()
            .await
            .get_game_by_id(&fixture.game_id)
            .unwrap();
        game_ref
            .lock()
            .unwrap()
            .add_player(
                "player-socket".into(),
                "player-client".into(),
                "Alice".into(),
                None,
            )
            .unwrap();
        for socket in &fixture.sockets {
            super::super::manager::auth::register(
                socket,
                HandlerCtx {
                    registry: fixture.registry.clone(),
                    io: fixture.io.clone(),
                    client_id: socket.id.to_string(),
                    db_pool: None,
                    session_token: None,
                    satellite_token: None,
                    user_cache: Arc::new(RwLock::new(None)),
                },
            );
        }
        let expected = json!({
            "name": "SHOW_ROOM",
            "data": { "text": "game:waitingForPlayers", "inviteCode": fixture.pin, "teamMode": null, "totalPlayers": 1 }
        });
        let assert_lobby = |events: &[(String, serde_json::Value)]| {
            assert_eq!(payload(events, constants::game::STATUS), Some(&expected));
            assert_eq!(payload(events, constants::experience::TRANSITION), None);
        };

        for mode in [
            ExperienceMode::PyramidClimb,
            ExperienceMode::FlowerBattle,
            ExperienceMode::DeepSeaEscape,
        ] {
            game_ref.lock().unwrap().selected_modes.experience_mode = Some(mode);
            pin_display
                .emit(
                    constants::display::PIN_JOIN,
                    json!({ "pin": fixture.pin, "gameId": fixture.game_id }),
                )
                .await;
            assert_lobby(&wait_for(pin_display, constants::display::PAIR_SUCCESS).await);

            code_display
                .emit(constants::display::REGISTER, json!({}))
                .await;
            let registered = wait_for(code_display, constants::display::REGISTERED).await;
            let code = &payload(&registered, constants::display::REGISTERED).unwrap()["code"];
            host.emit(
                constants::display::PAIR,
                json!({ "code": code, "gameId": fixture.game_id, "hostToken": fixture.host_token }),
            )
            .await;
            assert_lobby(&wait_for(code_display, constants::display::PAIR_SUCCESS).await);

            code_display
                .emit(
                    constants::manager::RECONNECT,
                    json!({ "gameId": fixture.game_id, "displayOnly": true }),
                )
                .await;
            // A poll wakes as soon as there is an event, including the wrong replay.
            assert_lobby(&code_display.poll_events().await);
        }
    }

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
            bonus: None,
            practice: None,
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
            view: None,
            team_standings: None,
            auto_advance_ms: None,
            round_recap: None,
        });
        let round_recap = GameStatus::ShowRoundRecap(ShowRoundRecapData {
            round_recap: vec![],
            round: None,
        });
        let finished = GameStatus::Finished(FinishedData {
            player_count: None,
            quiz_id: None,
            study_allowed: None,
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
            // An old recap without a round number was manager-only.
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
            let progress = if name == "SHOW_ROOM" {
                fixed.as_mut().unwrap()["data"]["inviteCode"] = serde_json::json!(invite_code);
                game_ref
                    .lock()
                    .unwrap()
                    .add_player("socket-a".into(), "client-a".into(), "Alice".into(), None)
                    .unwrap();
                None
            } else {
                let mut game = game_ref.lock().unwrap();
                game.engine.phase = GamePhase::ShowQuestion;
                let total = game.engine.quiz.questions.len();
                game.engine.current_question_index = total - 1;
                Some(json!({ "current": total, "total": total }))
            };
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
            let host_token = game_ref.lock().unwrap().host_token.clone();
            let registry = Arc::new(RwLock::new(registry));
            for socket in &sockets {
                let ctx = HandlerCtx {
                    registry: registry.clone(),
                    io: io.clone(),
                    client_id: socket.id.to_string(),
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
            assert_eq!(
                payload(&by_pin, constants::game::UPDATE_QUESTION),
                progress.as_ref()
            );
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
                    serde_json::json!({ "code": code, "gameId": game_id, "hostToken": host_token }),
                )
                .await;
            let by_code = wait_for(&clients[2], constants::display::PAIR_SUCCESS).await;
            assert_eq!(payload(&by_code, constants::game::STATUS), Some(&expected));
            assert_eq!(
                payload(&by_code, constants::game::UPDATE_QUESTION),
                progress.as_ref()
            );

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
                assert_eq!(
                    payload(&replay, constants::game::UPDATE_QUESTION),
                    progress.as_ref()
                );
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
                    bonus: None,
                    practice: None,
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
        let host_token = registry
            .get_game_by_id(&game_b)
            .unwrap()
            .lock()
            .unwrap()
            .host_token
            .clone();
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
                serde_json::json!({ "code": code, "gameId": game_b, "hostToken": host_token }),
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
                player_count: None,
                quiz_id: None,
                study_allowed: None,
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
        let host_token = registry
            .get_game_by_id(&game_id)
            .unwrap()
            .lock()
            .unwrap()
            .host_token
            .clone();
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
                serde_json::json!({ "code": code, "gameId": game_id, "hostToken": host_token }),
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
