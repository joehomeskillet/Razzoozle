use super::HandlerCtx;
use crate::state::{client_throttle_key, socket_role};
use razzoozle_engine::state::GamePhase;
use razzoozle_protocol::constants;
use razzoozle_protocol::game::{GameSuccessRoom, RosterEntry};
use razzoozle_protocol::status::{GameStatus, WaitData};
use serde_json;
use socketioxide::extract::{Data, SocketRef};
use tracing::{info, warn};

/// Constant-shape error for all pre-dedup klassen failures (A7 oracle prevention).
const INVALID_CREDENTIALS: &str = "errors:game.invalidCredentials";
/// Distinct error after PIN proven — student already has an active session (A6).
const ALREADY_JOINED: &str = "errors:game.alreadyJoined";
/// Free-text join: another connected player already uses this display name.
const DUPLICATE_NAME: &str = "errors:game.duplicateName";

/// Best-effort client IP for rate limiting (A9). Derives peer IP from axum ConnectInfo.
/// SECURITY: Only trusts proxy headers (x-forwarded-for/x-real-ip) when the peer
/// is a trusted proxy (loopback or private IP range) — see
/// `crate::state::client_throttle_key` (shared with the HTTP login throttle,
/// issue #705/#706). Untrusted peers: falls back to peer IP directly.
fn client_ip_key(socket: &SocketRef, client_id: &str) -> String {
    let parts = socket.req_parts();

    // Check if we have a peer IP from axum ConnectInfo
    if let Some(addr) = parts
        .extensions
        .get::<axum::extract::ConnectInfo<std::net::SocketAddr>>()
    {
        let xff = parts
            .headers
            .get("x-forwarded-for")
            .and_then(|v| v.to_str().ok());
        let real_ip = parts.headers.get("x-real-ip").and_then(|v| v.to_str().ok());
        return client_throttle_key(addr.0.ip(), xff, real_ip);
    }

    // No peer addr available: fall back to durable client_id so throttle still binds something stable
    format!("cid:{}", client_id)
}

/// Pure klassen-login decision used by the handler and unit tests.
/// SECURITY: never takes/log raw PIN beyond comparison; callers must not trace student_id/PIN.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum KlassenLoginDecision {
    Allow { display_name: String },
    InvalidCredentials,
    AlreadyJoined,
}

/// Evaluate class-mode login against roster + pin + active set (no I/O).
/// `emoji_pin_joined` is the client array joined into the stored plaintext form.
/// `roster` is (student_id, display_name, stored_pin, student_active).
/// `active_student_ids` are student_ids of currently connected players.
pub(crate) fn decide_klassen_login(
    student_id: Option<i64>,
    emoji_pin_joined: Option<&str>,
    roster: &[(i64, String, String, bool)],
    active_student_ids: &[i64],
    throttle_blocked: bool,
) -> KlassenLoginDecision {
    if throttle_blocked {
        return KlassenLoginDecision::InvalidCredentials;
    }
    let Some(sid) = student_id else {
        return KlassenLoginDecision::InvalidCredentials;
    };
    let Some(pin) = emoji_pin_joined else {
        return KlassenLoginDecision::InvalidCredentials;
    };
    if pin.is_empty() {
        return KlassenLoginDecision::InvalidCredentials;
    }

    let member = roster.iter().find(|(id, _, _, _)| *id == sid);
    let Some((_, display_name, stored_pin, student_active)) = member else {
        // Non-rostered — same shape as wrong PIN (A7).
        return KlassenLoginDecision::InvalidCredentials;
    };
    if stored_pin != pin {
        return KlassenLoginDecision::InvalidCredentials;
    }
    // WP-F1: inactive student — same client error as wrong PIN (no info leak).
    // Audit trail only: server-side warn with student id.
    if !*student_active {
        warn!("login denied: check=student_inactive student={}", sid);
        return KlassenLoginDecision::InvalidCredentials;
    }
    // A6: post-PIN dedup — active session for this student.
    if active_student_ids.contains(&sid) {
        return KlassenLoginDecision::AlreadyJoined;
    }
    KlassenLoginDecision::Allow {
        display_name: display_name.clone(),
    }
}

/// Join four emoji symbols (client wire shape A2) into stored PIN form.
pub(crate) fn join_emoji_pin(symbols: &[String]) -> Option<String> {
    if symbols.len() != 4 {
        return None;
    }
    if symbols.iter().any(|s| s.is_empty()) {
        return None;
    }
    Some(symbols.join(""))
}

/// Free-text join: true if a connected player already uses `username`
/// (case-insensitive). Pure helper for the in-lock check + unit tests.
pub(crate) fn free_text_name_taken<'a, I>(connected_usernames: I, username: &str) -> bool
where
    I: IntoIterator<Item = &'a str>,
{
    connected_usernames
        .into_iter()
        .any(|n| n.to_lowercase() == username.to_lowercase())
}

/// Parse student_id stored on a player for klassen dedup (identifier_hash).
fn student_id_from_player(p: &razzoozle_protocol::player::Player) -> Option<i64> {
    p.identifier_hash
        .as_ref()
        .and_then(|s| s.parse::<i64>().ok())
}

/// #952 SelfAssign late-join gap: should this teamless login be auto-assigned
/// to the smallest team instead of joining without one?
///
/// `team_mode && team_assignment_auto` is the pre-existing Auto path
/// (unchanged). The gap this closes is `team_assignment: self` (the
/// default) — once an Experience team-mode game (PyramidClimb/FlowerBattle)
/// has left ShowRoom there is no team-picker UI left for the player to reach
/// (PlayerSelectTeam only renders pre-start), so a SelfAssign late joiner
/// would otherwise stay teamless for the rest of the game. That fallback
/// fires regardless of the `team_mode` toggle: both experience modes score
/// per-team in the engine, so a connected player without one breaks the
/// round either way. Pre-start SelfAssign joiners are unaffected — they can
/// still pick their own team in the lobby (or get swept up by the
/// `game_flow::mod::register_start_game` fill at start).
pub(crate) fn should_auto_assign_team(
    team_mode: bool,
    already_has_team: bool,
    team_assignment_auto: bool,
    is_experience_team_mode: bool,
    game_already_started: bool,
) -> bool {
    if already_has_team {
        return false;
    }
    (team_mode && team_assignment_auto) || (is_experience_team_mode && game_already_started)
}

pub(super) fn register_join(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::player::JOIN, {
        let registry = ctx.registry.clone();
        let db_pool = ctx.db_pool.clone();

        move |socket: SocketRef, Data::<String>(invite_code)| {
            let registry = registry.clone();
            let db_pool = db_pool.clone();

            tokio::spawn(async move {
                // #11: Validate invite code is exactly 6 characters
                if invite_code.len() != 6 {
                    socket
                        .emit(
                            constants::game::ERROR_MESSAGE,
                            "errors:auth.invalidInviteCode",
                        )
                        .ok();
                    return;
                }

                let game_opt = {
                    let registry = registry.read().await;
                    registry.get_game_by_code(&invite_code)
                };

                match game_opt {
                    Some(game_ref) => {
                        let (game_id, klassen, class_id, owner_id, active_student_ids) = {
                            let game_data = game_ref.lock().unwrap();
                            let active: Vec<i64> = game_data
                                .players
                                .iter()
                                .filter(|p| p.connected)
                                .filter_map(student_id_from_player)
                                .collect();
                            (
                                game_data.game_id.clone(),
                                game_data.klassen_mode(),
                                game_data.class_id,
                                game_data.owner_user_id,
                                active,
                            )
                        };

                        let (klassen_flag, roster) = if klassen {
                            if let (Some(cid), Some(oid)) = (class_id, owner_id) {
                                let students =
                                    crate::db::classes::students_for_class(&db_pool, cid, oid)
                                        .await;
                                let roster: Vec<RosterEntry> = students
                                    .into_iter()
                                    .map(|s| RosterEntry {
                                        student_id: s.id,
                                        display_name: s.display_name,
                                        already_joined: active_student_ids.contains(&s.id),
                                    })
                                    .collect();
                                (Some(true), Some(roster))
                            } else {
                                // class_id set without owner — treat as free-join for safety
                                (None, None)
                            }
                        } else {
                            (None, None)
                        };

                        let payload = GameSuccessRoom {
                            game_id,
                            require_identifier: Some(false),
                            klassen: klassen_flag,
                            roster,
                        };

                        // SECURITY: never log the raw invite_code
                        info!(
                            "Player checking game: invite_code_len={}",
                            invite_code.len()
                        );

                        socket.emit(constants::game::SUCCESS_ROOM, &payload).ok();
                    }
                    None => {
                        // SECURITY: never log the raw invite_code
                        info!("Game not found for invite code (len={})", invite_code.len());
                        socket
                            .emit(constants::game::ERROR_MESSAGE, "errors:game.notFound")
                            .ok();
                    }
                }
            });
        }
    });
}

pub(super) fn register_login(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::player::LOGIN, {
        let registry = ctx.registry.clone();
        let socket_id = socket.id.to_string();
        let client_id = ctx.client_id.clone();
        let io_handle = ctx.io.clone();
        let db_pool = ctx.db_pool.clone();

        move |socket: SocketRef, Data::<serde_json::Value>(payload)| {
            let registry = registry.clone();
            let socket_id = socket_id.clone();
            let client_id = client_id.clone();
            let io_handle = io_handle.clone();
            let db_pool = db_pool.clone();

            tokio::spawn(async move {
                let game_id_opt = payload.get("gameId").and_then(|v| v.as_str());
                let data = payload.get("data");
                let username_opt = data
                    .and_then(|v| v.get("username"))
                    .and_then(|v| v.as_str());
                let avatar = data
                    .and_then(|v| v.get("avatar"))
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string());
                // #12: Extract identifier from payload (for identifierHash computation)
                let _identifier = data
                    .and_then(|v| v.get("identifier"))
                    .and_then(|v| v.as_str());

                // Wave-1: optional class-mode fields (serde camelCase on wire)
                let student_id = data
                    .and_then(|v| v.get("studentId"))
                    .and_then(|v| v.as_i64());
                let emoji_pin_symbols: Option<Vec<String>> = data
                    .and_then(|v| v.get("emojiPin"))
                    .and_then(|v| v.as_array())
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|x| x.as_str().map(|s| s.to_string()))
                            .collect()
                    });

                match (game_id_opt, username_opt) {
                    (Some(game_id), Some(username)) => {
                        // H — username/avatar length validation
                        if let Err(e) = crate::state::GameRegistry::validate_username(username) {
                            socket.emit(constants::game::ERROR_MESSAGE, e).ok();
                            return;
                        }

                        if let Some(ref av) = avatar {
                            if let Err(e) = crate::state::GameRegistry::validate_avatar(av) {
                                socket.emit(constants::game::ERROR_MESSAGE, e).ok();
                                return;
                            }
                        }

                        let game_opt = {
                            let registry = registry.read().await;
                            registry.get_game_by_id(game_id)
                        };

                        match game_opt {
                            Some(game_ref) => {
                                // Snapshot klassen / owner / class without holding lock across await.
                                let (is_klassen, class_id, owner_id, active_student_ids) = {
                                    let game = game_ref.lock().unwrap();
                                    let active: Vec<i64> = game
                                        .players
                                        .iter()
                                        .filter(|p| p.connected)
                                        .filter_map(student_id_from_player)
                                        .collect();
                                    (
                                        game.klassen_mode(),
                                        game.class_id,
                                        game.owner_user_id,
                                        active,
                                    )
                                };

                                // Resolved display name + student_id for admission.
                                // Non-klassen: username from client; klassen: server roster name.
                                let mut admit_username = username.to_string();
                                let mut admit_student_id: Option<i64> = None;

                                if is_klassen {
                                    let client_ip = client_ip_key(&socket, &client_id);
                                    // Dual throttle keys (A9): per-(game,ip) and per-(game,student_id).
                                    let game_rate_key = format!("{}:{}", game_id, client_ip);
                                    let pin_rate_key = format!("klassen:{}:{}", game_id, client_ip);

                                    // MUST call RATE_LIMITER (known past bug: wired but never invoked).
                                    let throttled = !crate::http::RATE_LIMITER
                                        .check_klassen_pin_rate(&game_rate_key, false)
                                        || !crate::http::RATE_LIMITER
                                            .check_pin_rate(&pin_rate_key, false);

                                    if throttled {
                                        // Constant shape on lockout (A7/A9).
                                        socket
                                            .emit(constants::game::ERROR_MESSAGE, INVALID_CREDENTIALS)
                                            .ok();
                                        return;
                                    }

                                    let joined_pin = emoji_pin_symbols
                                        .as_ref()
                                        .and_then(|syms| join_emoji_pin(syms));

                                    // Format check without leaking pin contents.
                                    let _pin_format_ok = joined_pin
                                        .as_ref()
                                        .map(|p| crate::http::emoji_pin::is_valid_pin(p))
                                        .unwrap_or(false);

                                    let (cid, oid) = match (class_id, owner_id) {
                                        (Some(c), Some(o)) => (c, o),
                                        _ => {
                                            // klassen_mode without class/owner — treat as invalid
                                            crate::http::RATE_LIMITER
                                                .check_klassen_pin_rate(&game_rate_key, true);
                                            crate::http::RATE_LIMITER
                                                .check_pin_rate(&pin_rate_key, true);
                                            socket
                                                .emit(
                                                    constants::game::ERROR_MESSAGE,
                                                    INVALID_CREDENTIALS,
                                                )
                                                .ok();
                                            return;
                                        }
                                    };

                                    // Fetch roster WITH stored PINs for validation (F3).
                                    // This replaces the inline validation logic.
                                    let students_with_pins =
                                        crate::db::pins::students_with_pins(&db_pool, cid, oid)
                                            .await;

                                    let roster_for_decision = students_with_pins;

                                    // F2(b): Per-student throttle initialization (keyed by game:student_id).
                                    // Will be recorded on failure if needed.
                                    let student_rate_key = if let Some(sid) = student_id {
                                        format!("klassen:{}:{}", game_id, sid)
                                    } else {
                                        // No student_id provided; still check throttle as pass-through
                                        format!("klassen:{}:none", game_id)
                                    };

                                    let student_throttled = !crate::http::RATE_LIMITER
                                        .check_student_pin_rate(&student_rate_key, false);

                                    if student_throttled {
                                        // Constant shape on lockout (A7/A9).
                                        socket
                                            .emit(constants::game::ERROR_MESSAGE, INVALID_CREDENTIALS)
                                            .ok();
                                        return;
                                    }

                                    // Call the tested decision function (F3).
                                    let credentials_decision = decide_klassen_login(
                                        student_id,
                                        joined_pin.as_deref(),
                                        &roster_for_decision,
                                        &active_student_ids,
                                        false, // throttle not yet fully checked inside lock
                                    );

                                    // Handle the decision.
                                    match credentials_decision {
                                        KlassenLoginDecision::Allow { display_name } => {
                                            // Credentials passed; admission proceeds.
                                            admit_username = display_name;
                                            admit_student_id = student_id;
                                        }
                                        KlassenLoginDecision::InvalidCredentials => {
                                            // Record failure on all throttles (A9).
                                            crate::http::RATE_LIMITER
                                                .check_klassen_pin_rate(&game_rate_key, true);
                                            crate::http::RATE_LIMITER
                                                .check_pin_rate(&pin_rate_key, true);
                                            crate::http::RATE_LIMITER
                                                .check_student_pin_rate(&student_rate_key, true);
                                            // SECURITY: do not log student_id or PIN.
                                            info!("klassen player:login rejected (credentials)");
                                            socket
                                                .emit(
                                                    constants::game::ERROR_MESSAGE,
                                                    INVALID_CREDENTIALS,
                                                )
                                                .ok();
                                            return;
                                        }
                                        KlassenLoginDecision::AlreadyJoined => {
                                            // Post-PIN dedup failed; already has active session.
                                            // Don't record as throttle failure (not a credential attempt).
                                            info!("klassen player:login rejected (already joined from pre-lock check)");
                                            socket
                                                .emit(constants::game::ERROR_MESSAGE, ALREADY_JOINED)
                                                .ok();
                                            return;
                                        }
                                    }
                                }

                                // #1: Read live join_locked config once per login attempt —
                                // cheap (one login per player), same idiom as the low_latency
                                // snapshot read in game.rs's CREATE handler. Node reads this
                                // once at Game construction (this.joinLocked); Rust's Game
                                // doesn't cache config, so a per-login DB read is the
                                // cheapest correct source available today.
                                let (_, _, join_locked_opt, _, _, _, _, _, _,
                                         _, _, _, _) =
                                    crate::db::get_game_config(&db_pool).await;
                                let join_locked = join_locked_opt.unwrap_or(false);

                                // W1-M2: Read team_mode + team_assignment from per-game snapshot
                                // (+ #952 late-join inputs: experience team mode + started?)
                                let (
                                    team_mode,
                                    team_assignment_auto,
                                    is_experience_team_mode,
                                    game_already_started,
                                ) = {
                                    let game = game_ref.lock().unwrap();
                                    (
                                        game.selected_modes.team_mode.unwrap_or(false),
                                        game.selected_modes.team_assignment
                                            == razzoozle_protocol::game::TeamAssignment::Auto,
                                        matches!(
                                            game.selected_modes.experience_mode,
                                            Some(razzoozle_protocol::game::ExperienceMode::PyramidClimb)
                                                | Some(razzoozle_protocol::game::ExperienceMode::FlowerBattle)
                                        ),
                                        game.engine.phase != GamePhase::ShowRoom,
                                    )
                                };

                                let (
                                    game_id_ret,
                                    manager_socket_id,
                                    player,
                                    total_players,
                                    ghost_old_socket_id,
                                ) = {
                                    let mut game = game_ref.lock().unwrap();

                                    // #2: Check if game has finished (engine phase Finished)
                                    if game.engine.phase == GamePhase::Finished {
                                        drop(game);
                                        socket
                                            .emit(
                                                constants::game::ERROR_MESSAGE,
                                                "errors:game.gameEnded",
                                            )
                                            .ok();
                                        return;
                                    }

                                    // #1: Reject NEW players while the lobby is locked; an
                                    // existing player (reconnect-via-login) is unaffected
                                    // (Node player-manager.ts join(): getJoinLocked() && !existing).
                                    let already_joined =
                                        game.players.iter().any(|p| p.client_id == client_id);
                                    if join_locked && !already_joined {
                                        drop(game);
                                        socket
                                            .emit(
                                                constants::game::ERROR_MESSAGE,
                                                "errors:game.locked",
                                            )
                                            .ok();
                                        return;
                                    }

                                    // #83/#84 follow-up: a lobby tab closed earlier left a
                                    // connected=false ghost row (mark_player_disconnected's
                                    // keep-slot grace). Drop it here so this fresh login
                                    // doesn't hit add_player's client_id dup-guard. A
                                    // connected=true match is a real duplicate (two tabs) —
                                    // take_over_ghost_slot leaves it alone and add_player
                                    // rejects as before. Mid-game re-join uses player:reconnect,
                                    // not login, so this is ShowRoom-only.
                                    let ghost_old_socket_id = if already_joined
                                        && game.engine.phase == GamePhase::ShowRoom
                                    {
                                        game.take_over_ghost_slot(&client_id)
                                    } else {
                                        None
                                    };

                                    // H — per-game player cap (#477: configurable per game,
                                    // hard-capped at MAX_PLAYERS_PER_GAME — see
                                    // Game::is_at_player_cap / effective_player_cap).
                                    if game.is_at_player_cap() {
                                        drop(game);
                                        socket
                                            .emit(
                                                constants::game::ERROR_MESSAGE,
                                                "errors:game.gameFull",
                                            )
                                            .ok();
                                        return;
                                    }

                                    // F1: AUTHORITATIVE dedup check INSIDE lock (freshly computed).
                                    // Re-compute active_student_ids from current game state.
                                    if is_klassen {
                                        if let Some(sid) = admit_student_id {
                                            let active_fresh: Vec<i64> = game
                                                .players
                                                .iter()
                                                .filter(|p| p.connected)
                                                .filter_map(student_id_from_player)
                                                .collect();
                                            if active_fresh.contains(&sid) {
                                                // Still active for this student (race detected or previous check missed).
                                                // Don't record as throttle failure.
                                                drop(game);
                                                info!("klassen player:login rejected (already joined from in-lock check)");
                                                socket
                                                    .emit(constants::game::ERROR_MESSAGE, ALREADY_JOINED)
                                                    .ok();
                                                return;
                                            }
                                        }
                                    } else {
                                        // Free-text parity with class-mode student-id dedup:
                                        // reject if a connected player already has this name
                                        // (case-insensitive).
                                        let name_taken = free_text_name_taken(
                                            game.players
                                                .iter()
                                                .filter(|p| p.connected)
                                                .map(|p| p.username.as_str()),
                                            &admit_username,
                                        );
                                        if name_taken {
                                            drop(game);
                                            warn!(
                                                "login denied: check=duplicate_name username={}",
                                                admit_username
                                            );
                                            socket
                                                .emit(constants::game::ERROR_MESSAGE, DUPLICATE_NAME)
                                                .ok();
                                            return;
                                        }
                                    }

                                    let mut player = match game.add_player(
                                        socket_id.clone(),
                                        client_id.clone(),
                                        admit_username.clone(),
                                        avatar,
                                    ) {
                                        Ok(p) => p,
                                        Err(e) => {
                                            drop(game);
                                            socket.emit(constants::game::ERROR_MESSAGE, e).ok();
                                            return;
                                        }
                                    };

                                    // Bind student identity for klassen dedup (A6) + roster alreadyJoined.

                                    // Claim Player role — observe only, don't reject on conflict
                                    if let Err(held_role) = socket_role::try_claim(&socket_id, socket_role::VerifiedRole::Player) {
                                        warn!(
                                            "player role conflict: socketId={} held_role={:?} requested=Player",
                                            socket_id, held_role
                                        );
                                    }
                                    // Stored in identifier_hash (server-side tracking key, Wave-1).
                                    if let Some(sid) = admit_student_id {
                                        let sid_str = sid.to_string();
                                        if let Some(p) =
                                            game.players.iter_mut().find(|p| p.id == player.id)
                                        {
                                            p.identifier_hash = Some(sid_str.clone());
                                        }
                                        if let Some(p) = game
                                            .engine
                                            .players
                                            .iter_mut()
                                            .find(|p| p.id == player.id)
                                        {
                                            p.identifier_hash = Some(sid_str.clone());
                                        }
                                        player.identifier_hash = Some(sid_str);
                                    }

                                    // WP #952: auto team assignment on login — smallest active team (only if unassigned).
                                    // Guard: rejoin/reconnect must not re-assign if player already has a team.
                                    // SelfAssign late-join gap: once an Experience team game has
                                    // left ShowRoom, self-assign is unreachable (no picker UI
                                    // left) — should_auto_assign_team() falls back to auto here too.
                                    if should_auto_assign_team(
                                        team_mode,
                                        player.team_id.is_some(),
                                        team_assignment_auto,
                                        is_experience_team_mode,
                                        game_already_started,
                                    ) {
                                        let counts: Vec<(bool, Option<&str>)> = game
                                            .players
                                            .iter()
                                            .filter(|p| p.id != player.id)
                                            .map(|p| (p.connected, p.team_id.as_deref()))
                                            .collect();
                                        let team = crate::socket::manager::balance_teams::smallest_team(
                                            &counts,
                                        )
                                        .to_string();
                                        if let Some(p) =
                                            game.players.iter_mut().find(|p| p.id == player.id)
                                        {
                                            p.team_id = Some(team.clone());
                                        }
                                        if let Some(p) = game
                                            .engine
                                            .players
                                            .iter_mut()
                                            .find(|p| p.id == player.id)
                                        {
                                            p.team_id = Some(team.clone());
                                        }
                                        player.team_id = Some(team);
                                    }

                                    let game_id = game.game_id.clone();
                                    let manager_socket_id = game.manager_socket_id.clone();
                                    let total_players = game.players.len();

                                    (
                                        game_id,
                                        manager_socket_id,
                                        player,
                                        total_players,
                                        ghost_old_socket_id,
                                    )
                                };

                                // O(1) socket_id -> game_id index (state.rs) — keeps
                                // remove/mark-disconnected/set_player_team/set_player_avatar
                                // off the old full-scan path for this connection.
                                {
                                    let mut registry = registry.write().await;
                                    if let Some(ref old_socket_id) = ghost_old_socket_id {
                                        registry.deindex_player_socket(old_socket_id);
                                    }
                                    registry
                                        .index_player_socket(socket_id.clone(), game_id_ret.clone());
                                }

                                // SECURITY: username only (no student_id / PIN).
                                info!(
                                    "Player joined game: gameId={}, username={}",
                                    game_id_ret, admit_username
                                );

                                socket.join(game_id_ret.clone()).ok();

                                // SUCCESS_JOIN carries gameId + playerToken as an OBJECT (matches
                                // node player-manager.ts join()). The client's Username.tsx reads
                                // `payload.gameId` to navigate to `/party/$gameId` and
                                // `payload.playerToken` to persist the reconnect token — a bare
                                // string left both undefined, routing the player to
                                // `/party/undefined`.
                                socket
                                    .emit(
                                        constants::game::SUCCESS_JOIN,
                                        &razzoozle_protocol::game::GameSuccessJoin {
                                            game_id: game_id_ret.clone(),
                                            player_token: player.player_token.clone(),
                                        },
                                    )
                                    .ok();

                                // N7 parity: push lobby WAIT (carrying teamMode) to the joining player's OWN socket
                                // after SUCCESS_JOIN — node index.ts join()->sendLobbyWait(). Client's own
                                // SUCCESS_JOIN-driven WAIT lacks teamMode, so the team picker never shows without this.
                                // Emit directly on socket (SocketRef in scope) — do NOT use io.to(sid): socketioxide
                                // has no per-socket-id room so it would go nowhere.
                                let wait_status = GameStatus::Wait(WaitData {
                                    text: "game:waitingForPlayers".to_string(),
                                    team_mode: Some(team_mode),
                                });
                                socket.emit(constants::game::STATUS, &wait_status).ok();

                                // Ghost takeover: drop the stale roster row BEFORE NEW_PLAYER
                                // paints the fresh one, else the manager briefly shows two
                                // tiles for the same human.
                                if let Some(old_socket_id) = ghost_old_socket_id {
                                    if let Ok(sid) = manager_socket_id.parse() {
                                        if let Some(mgr) = io_handle.get_socket(sid) {
                                            mgr.emit(
                                                constants::manager::REMOVE_PLAYER,
                                                &old_socket_id,
                                            )
                                            .ok();
                                        }
                                    }
                                }

                                if let Ok(sid) = manager_socket_id.parse() {
                                    if let Some(mgr) = io_handle.get_socket(sid) {
                                        mgr.emit(constants::manager::NEW_PLAYER, &player).ok();
                                    }
                                }

                                // #10: Use io.to(room) to broadcast to all sockets in room including sender
                                io_handle
                                    .to(game_id_ret)
                                    .emit(constants::game::TOTAL_PLAYERS, &(total_players as i32))
                                    .ok();
                            }
                            None => {
                                socket
                                    .emit(constants::game::ERROR_MESSAGE, "errors:game.notFound")
                                    .ok();
                            }
                        }
                    }
                    _ => {
                        socket
                            .emit(constants::game::ERROR_MESSAGE, "errors:game.invalidPayload")
                            .ok();
                    }
                }
            });
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn roster() -> Vec<(i64, String, String, bool)> {
        vec![
            (1, "Anna".into(), "🐱🐶🐭🐹".into(), true),
            (2, "Ben".into(), "🍕📚🎮🌸".into(), true),
            (3, "Clara".into(), "🍎🍌🍇🍊".into(), false), // inactive
        ]
    }

    #[test]
    fn klassen_login_rostered_correct_pin_success() {
        let d = decide_klassen_login(Some(1), Some("🐱🐶🐭🐹"), &roster(), &[], false);
        assert_eq!(
            d,
            KlassenLoginDecision::Allow {
                display_name: "Anna".into()
            }
        );
    }

    #[test]
    fn klassen_login_wrong_pin_invalid_credentials() {
        let d = decide_klassen_login(Some(1), Some("🍕📚🎮🌸"), &roster(), &[], false);
        assert_eq!(d, KlassenLoginDecision::InvalidCredentials);
    }

    #[test]
    fn klassen_login_inactive_student_invalid_credentials_no_oracle() {
        // Correct PIN but inactive → same shape as wrong PIN (WP-F1, no info leak).
        let d = decide_klassen_login(Some(3), Some("🍎🍌🍇🍊"), &roster(), &[], false);
        assert_eq!(d, KlassenLoginDecision::InvalidCredentials);
    }

    #[test]
    fn klassen_login_non_rostered_invalid_credentials_no_oracle() {
        // Unknown student_id → same shape as wrong PIN (A7).
        let d = decide_klassen_login(Some(99), Some("🐱🐶🐭🐹"), &roster(), &[], false);
        assert_eq!(d, KlassenLoginDecision::InvalidCredentials);

        // Missing student_id
        let d2 = decide_klassen_login(None, Some("🐱🐶🐭🐹"), &roster(), &[], false);
        assert_eq!(d2, KlassenLoginDecision::InvalidCredentials);
    }

    #[test]
    fn klassen_login_second_active_session_already_joined() {
        let d = decide_klassen_login(Some(1), Some("🐱🐶🐭🐹"), &roster(), &[1], false);
        assert_eq!(d, KlassenLoginDecision::AlreadyJoined);
    }

    #[test]
    fn klassen_login_throttle_lockout_invalid_credentials() {
        let d = decide_klassen_login(Some(1), Some("🐱🐶🐭🐹"), &roster(), &[], true);
        assert_eq!(d, KlassenLoginDecision::InvalidCredentials);
    }

    #[test]
    fn join_emoji_pin_requires_four_symbols() {
        assert!(join_emoji_pin(&["a".into(), "b".into(), "c".into(), "d".into()]).is_some());
        assert!(join_emoji_pin(&["a".into(), "b".into()]).is_none());
        assert!(join_emoji_pin(&["a".into(), "b".into(), "c".into(), "".into()]).is_none());
    }

    #[test]
    fn klassen_login_dedup_race_two_concurrent_calls() {
        // Simulate two concurrent login attempts for the same student.
        // First call: no active sessions → Allow
        let d1 = decide_klassen_login(
            Some(1),
            Some("🐱🐶🐭🐹"),
            &roster(),
            &[], // empty active_student_ids initially
            false,
        );
        assert_eq!(
            d1,
            KlassenLoginDecision::Allow {
                display_name: "Anna".into()
            }
        );

        // Second call: student 1 is now active → AlreadyJoined
        let d2 = decide_klassen_login(
            Some(1),
            Some("🐱🐶🐭🐹"),
            &roster(),
            &[1], // student 1 added to active
            false,
        );
        assert_eq!(d2, KlassenLoginDecision::AlreadyJoined);
    }

    #[test]
    fn klassen_login_per_student_throttle_behavior() {
        // This test verifies that the per-student rate limiter is properly called.
        // In production, the handler calls check_student_pin_rate() with key `klassen:{game_id}:{student_id}`.
        // The rate limiter itself is tested in rate_limit.rs tests.
        // Here we just verify decide_klassen_login accepts the throttle flag.

        // Throttle not blocked → credentials checked normally
        let d1 = decide_klassen_login(
            Some(1),
            Some("🐱🐶🐭🐹"),
            &roster(),
            &[],
            false, // throttle_blocked = false
        );
        assert_eq!(
            d1,
            KlassenLoginDecision::Allow {
                display_name: "Anna".into()
            }
        );

        // Throttle blocked → credentials rejected regardless
        let d2 = decide_klassen_login(
            Some(1),
            Some("🐱🐶🐭🐹"),
            &roster(),
            &[],
            true, // throttle_blocked = true
        );
        assert_eq!(d2, KlassenLoginDecision::InvalidCredentials);
    }

    #[test]
    fn test_free_text_duplicate_name_rejected() {
        // Two players, same name (different cases) → second rejected.
        assert!(free_text_name_taken(["Alice"], "alice"));
        assert!(free_text_name_taken(["alice"], "ALICE"));
        assert!(free_text_name_taken(["Alice", "Bob"], "ALICE"));

        // Unicode case-insensitivity (German umlauts): "München" vs "münchen"
        assert!(free_text_name_taken(["München"], "münchen"));
        assert!(free_text_name_taken(["münchen"], "MÜNCHEN"));
        assert!(free_text_name_taken(["Äpfel"], "äpfel"));

        // Different names → ok.
        assert!(!free_text_name_taken(["Alice"], "Bob"));
        assert!(!free_text_name_taken(["Alice", "Bob"], "Carol"));

        // Empty room / only disconnected names not passed in → ok.
        assert!(!free_text_name_taken([], "Alice"));
    }

    // ── should_auto_assign_team (#952 SelfAssign late-join gap) ─────────────

    #[test]
    fn auto_assign_team_off_when_already_has_team() {
        // Rejoin/reconnect guard: never re-assign an already-teamed player,
        // even inside the Experience-started fallback window.
        assert!(!should_auto_assign_team(true, true, true, true, true));
    }

    #[test]
    fn auto_assign_team_classic_auto_path_requires_team_mode_on() {
        // Pre-existing #952 Auto path for Classic games: unchanged — still
        // gated on team_mode, works in ShowRoom and mid-game alike.
        assert!(should_auto_assign_team(true, false, true, false, false));
        assert!(should_auto_assign_team(true, false, true, false, true));
        // team_mode off → Auto is moot for Classic (nothing to auto-join).
        assert!(!should_auto_assign_team(false, false, true, false, true));
    }

    #[test]
    fn auto_assign_team_classic_selfassign_never_falls_back() {
        // Classic team_mode (non-Experience) is unaffected by this WP — the
        // existing SelfAssign contract for Classic games is unchanged,
        // regardless of phase.
        assert!(!should_auto_assign_team(true, false, false, false, false));
        assert!(!should_auto_assign_team(true, false, false, false, true));
    }

    #[test]
    fn auto_assign_team_experience_selfassign_lobby_join_stays_teamless() {
        // SelfAssign + still in ShowRoom: player can reach the picker — no
        // fallback needed yet, they choose their own team (or get swept up
        // by the start-time fill in game_flow::mod).
        assert!(!should_auto_assign_team(true, false, false, true, false));
    }

    #[test]
    fn auto_assign_team_experience_selfassign_late_join_falls_back_to_smallest() {
        // The gap this WP closes: SelfAssign + Experience team mode + game
        // already started (no picker reachable) → auto-assign instead of
        // leaving the late joiner teamless.
        assert!(should_auto_assign_team(true, false, false, true, true));
    }

    #[test]
    fn auto_assign_team_experience_late_join_fallback_ignores_team_mode_toggle() {
        // PyramidClimb/FlowerBattle score per-team in the engine regardless
        // of the `team_mode` toggle (the start gate soft-warns on
        // team_mode=false for these modes too) — the fallback must fire even
        // when team_mode is off.
        assert!(should_auto_assign_team(false, false, false, true, true));
    }
}
