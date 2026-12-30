use super::session::send_player_state;
use super::HandlerCtx;
use crate::socket::lifecycle::flower_battle_emit::migrate_socket_keyed_cache;
use crate::socket::manager::balance_teams;
use crate::socket::SocketOps;
use crate::state::{socket_role, Game};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use razzoozle_engine::state::GamePhase;
use razzoozle_protocol::constants;
use razzoozle_protocol::game::{GameSuccessRoom, JoinBlocked, RosterEntry};
use razzoozle_protocol::player::Player;
use razzoozle_protocol::status::GameStatus;
use socketioxide::extract::{Data, SocketRef};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::Mutex;
use tokio::time::{timeout_at, Instant};
use tracing::{info, warn};

mod class_login;
mod reconnect;
mod request;
#[cfg(test)]
mod tests;

pub(crate) use class_login::KlassenValidationResult;
pub(crate) use reconnect::{notify_manager_ghost_removal, reindex_player_socket};
pub(crate) use request::{free_text_name_taken, should_auto_assign_team, student_id_from_player};

const INVALID_CREDENTIALS: &str = "errors:game.invalidCredentials";
const ALREADY_JOINED: &str = "errors:game.alreadyJoined";
const DUPLICATE_NAME: &str = "errors:game.duplicateName";
const SERVER_BUSY: &str = "errors:game.serverBusy";
/// Shared by both database reads of a login. The client gives up after 8 s.
const LOGIN_DB_BUDGET: Duration = Duration::from_secs(6);
/// Joins of this time reach the waiting phones together.
const TEAM_ROSTER_THROTTLE: Duration = Duration::from_secs(1);
/// The room hint is optional and must not slow down the PIN step.
const JOIN_HINT_DB_BUDGET: Duration = Duration::from_millis(500);

fn is_identified_client(client_id: &str) -> bool {
    !matches!(client_id, "" | "unknown")
}

async fn read_join_lock(db_pool: &Option<sqlx::PgPool>, deadline: Instant) -> Result<bool, ()> {
    match timeout_at(
        deadline,
        crate::db::get_join_locked_by(db_pool, Some(deadline)),
    )
    .await
    {
        Ok(Ok(locked)) => Ok(locked),
        Ok(Err(error)) => {
            warn!("join lock unknown: config read failed: {}", error);
            Err(())
        }
        Err(_) => {
            warn!("join lock unknown: config read timed out");
            Err(())
        }
    }
}

/// Why the room answer says that a new phone cannot join right now.
async fn join_hint(
    db_pool: &Option<sqlx::PgPool>,
    game: &std::sync::Mutex<Game>,
) -> Option<JoinBlocked> {
    let deadline = Instant::now() + JOIN_HINT_DB_BUDGET;
    match read_join_lock(db_pool, deadline).await {
        Ok(true) => Some(JoinBlocked::Locked),
        Err(()) if Instant::now() >= deadline => None,
        _ => game
            .lock()
            .unwrap()
            .is_at_player_cap()
            .then_some(JoinBlocked::Full),
    }
}

pub(super) fn assign_team_if_needed(game: &mut Game, socket_id: &str) -> Option<&'static str> {
    let pos = game.players.iter().position(|p| p.id == socket_id)?;
    let started = game.engine.phase != GamePhase::ShowRoom;
    if !should_auto_assign_team(
        game.selected_modes.team_mode.unwrap_or(false),
        game.players[pos].team_id.is_some(),
        game.selected_modes.team_assignment == razzoozle_protocol::game::TeamAssignment::Auto,
        matches!(
            game.selected_modes.experience_mode,
            Some(razzoozle_protocol::game::ExperienceMode::PyramidClimb)
                | Some(razzoozle_protocol::game::ExperienceMode::FlowerBattle)
        ),
        started,
    ) {
        return None;
    }
    let counts: Vec<_> = game
        .players
        .iter()
        .filter(|p| p.id != socket_id)
        .map(|p| (p.connected, p.team_id.as_deref()))
        .collect();
    let team_count = game.selected_modes.team_count();
    let team = if started {
        balance_teams::assign_late_join_team(&counts, &mut game.starting_teams, team_count)?
    } else {
        balance_teams::smallest_team(&counts, team_count)
    };
    game.players[pos].team_id = Some(team.to_owned());
    if let Some(p) = game.engine.players.iter_mut().find(|p| p.id == socket_id) {
        p.team_id = Some(team.to_owned());
    }
    Some(team)
}

/// A child who joins with a team is news for the phones that wait in the lobby.
/// They get their lobby state again, which cached phones know as well: however
/// many children join, one short message per phone and second at most.
fn push_team_rosters(
    registry: &Arc<tokio::sync::RwLock<crate::state::GameRegistry>>,
    io: &socketioxide::SocketIo,
    game_ref: &Arc<std::sync::Mutex<Game>>,
    game: &mut Game,
) {
    if game.engine.phase != GamePhase::ShowRoom || game.team_roster_push_pending {
        return;
    }
    game.team_roster_push_pending = true;
    let (registry, io, game_ref) = (registry.clone(), io.clone(), game_ref.clone());
    let game_id = game.game_id.clone();
    tokio::spawn(async move {
        tokio::time::sleep(TEAM_ROSTER_THROTTLE).await;
        // Removal holds the write guard through RESET.
        let registry = registry.read().await;
        if !registry
            .get_game_by_id(&game_id)
            .is_some_and(|current| Arc::ptr_eq(&current, &game_ref))
        {
            return;
        }
        let mut game = game_ref.lock().unwrap();
        game.team_roster_push_pending = false;
        if game.engine.phase != GamePhase::ShowRoom {
            return;
        }
        for player in game.players.iter().filter(|player| player.connected) {
            if let Some(socket) = player.id.parse().ok().and_then(|sid| io.get_socket(sid)) {
                let wait_status = GameStatus::Wait(game.player_lobby_wait_for(&player.id));
                socket.emit(constants::game::STATUS, &wait_status).ok();
            }
        }
    });
}

fn resume_free_text_slot(
    game: &mut Game,
    client_id: &str,
    socket_id: &str,
    username: &str,
) -> Option<(Player, String)> {
    let old_socket_id = game
        .players
        .iter()
        .find(|player| {
            player.client_id == client_id
                && !player.connected
                && free_text_name_taken([player.username.as_str()], username)
        })?
        .id
        .clone();
    let token = URL_SAFE_NO_PAD.encode(rand::random::<[u8; 32]>());
    let mut resumed = None;
    // Keep the engine copy last so the roster notification carries current points.
    for player in game
        .players
        .iter_mut()
        .chain(&mut game.engine.players)
        .filter(|player| player.client_id == client_id)
    {
        player.id = socket_id.to_owned();
        player.connected = true;
        player.player_token = Some(token.clone());
        resumed = Some(player.clone());
    }
    migrate_socket_keyed_cache(&mut game.last_show_result_data, &old_socket_id, socket_id);
    game.touch();
    resumed.map(|player| (player, old_socket_id))
}

pub(super) fn register_join(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::player::JOIN, {
        let registry = ctx.registry.clone();
        let db_pool = ctx.db_pool.clone();

        move |socket: SocketRef, Data::<String>(invite_code)| {
            let registry = registry.clone();
            let db_pool = db_pool.clone();
            let client_id = ctx.client_id.clone();

            tokio::spawn(async move {
                // Names the refused PIN: the player may have typed another one since.
                let refuse = |error: &str| {
                    let pin = serde_json::json!({ "inviteCode": invite_code });
                    socket
                        .emit(constants::game::ERROR_MESSAGE, &(error, pin))
                        .ok();
                };
                if invite_code.len() != 6 {
                    refuse("errors:auth.invalidInviteCode");
                    return;
                }

                let game_opt = { registry.read().await.get_game_by_code(&invite_code) };

                match game_opt {
                    Some(game_ref) => {
                        let (game_id, klassen, class_id, owner_id, active_student_ids, has_slot) = {
                            let game_data = game_ref.lock().unwrap();
                            let active: Vec<i64> = game_data
                                .players
                                .iter()
                                .filter(|p| Game::blocks_class_login(p, &client_id))
                                .filter_map(student_id_from_player)
                                .collect();
                            (
                                game_data.game_id.clone(),
                                game_data.klassen_mode(),
                                game_data.class_id,
                                game_data.owner_user_id,
                                active,
                                is_identified_client(&client_id)
                                    && game_data.players.iter().any(|p| p.client_id == client_id),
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
                                (None, None)
                            }
                        } else {
                            (None, None)
                        };

                        // A class slot moves to any device after the PIN, so a class
                        // game cannot know yet whether this phone is new.
                        let join_blocked = if has_slot || klassen {
                            None
                        } else {
                            join_hint(&db_pool, &game_ref).await
                        };

                        let payload = GameSuccessRoom {
                            game_id,
                            invite_code: Some(invite_code.clone()),
                            require_identifier: Some(false),
                            klassen: klassen_flag,
                            roster,
                            join_blocked,
                        };

                        info!(
                            "Player checking game: invite_code_len={}",
                            invite_code.len()
                        );
                        socket.emit(constants::game::SUCCESS_ROOM, &payload).ok();
                    }
                    None => {
                        info!("Game not found for invite code (len={})", invite_code.len());
                        refuse("errors:game.notFound");
                    }
                }
            });
        }
    });
}

fn confirm_join(socket: &SocketRef, game_id: &str, player: &Player) {
    socket
        .emit(
            constants::game::SUCCESS_JOIN,
            &razzoozle_protocol::game::GameSuccessJoin {
                game_id: game_id.to_owned(),
                player_token: player.player_token.clone(),
            },
        )
        .ok();
}

pub(super) fn register_login(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::player::LOGIN, {
        let registry = ctx.registry.clone();
        let socket_id = socket.id.to_string();
        let client_id = ctx.client_id.clone();
        let io_handle = ctx.io.clone();
        let db_pool = ctx.db_pool.clone();
        let ops = SocketOps::of(socket);
        let pending_login = Arc::new(Mutex::new(()));

        move |socket: SocketRef, Data::<serde_json::Value>(payload)| {
            let Ok(login_permit) = pending_login.clone().try_lock_owned() else {
                return;
            };
            let registry = registry.clone();
            let socket_id = socket_id.clone();
            let client_id = client_id.clone();
            let io_handle = io_handle.clone();
            let db_pool = db_pool.clone();

            ops.spawn(async move {
                let _login_permit = login_permit;
                let game_id_opt = payload.get("gameId").and_then(|v| v.as_str());
                let data = payload.get("data");
                let username_opt = data
                    .and_then(|v| v.get("username"))
                    .and_then(|v| v.as_str());
                let avatar = data
                    .and_then(|v| v.get("avatar"))
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string());
                let _identifier = data
                    .and_then(|v| v.get("identifier"))
                    .and_then(|v| v.as_str());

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
                    (Some(game_id), Some(raw_username)) => {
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
                                let (is_klassen, class_id, owner_id, active_student_ids) = {
                                    let game = game_ref.lock().unwrap();
                                    let active: Vec<i64> = game
                                        .players
                                        .iter()
                                        .filter(|p| Game::blocks_class_login(p, &client_id))
                                        .filter_map(student_id_from_player)
                                        .collect();
                                    (
                                        game.klassen_mode(),
                                        game.class_id,
                                        game.owner_user_id,
                                        active,
                                    )
                                };

                                let db_deadline = Instant::now() + LOGIN_DB_BUDGET;

                                let (admit_username, admit_student_id) = if is_klassen {
                                    // The roster read is the only await, so a timeout
                                    // cannot cut off a counted PIN attempt.
                                    let validation_result = timeout_at(
                                        db_deadline,
                                        class_login::validate_klassen_login(
                                            &socket,
                                            &client_id,
                                            game_id,
                                            &db_pool,
                                            class_id,
                                            owner_id,
                                            student_id,
                                            emoji_pin_symbols,
                                            &active_student_ids,
                                        ),
                                    )
                                    .await
                                    .unwrap_or_else(|_| {
                                        warn!("klassen login unavailable: roster read timed out");
                                        KlassenValidationResult::Unavailable
                                    });

                                    match validation_result {
                                        KlassenValidationResult::Allow { display_name, student_id } => {
                                            (display_name.trim().to_owned(), student_id)
                                        }
                                        KlassenValidationResult::InvalidCredentials => {
                                            info!("klassen player:login rejected (credentials)");
                                            socket
                                                .emit(
                                                    constants::game::ERROR_MESSAGE,
                                                    INVALID_CREDENTIALS,
                                                )
                                                .ok();
                                            return;
                                        }
                                        KlassenValidationResult::Locked { retry_after_seconds } => {
                                            socket
                                                .emit(
                                                    constants::game::ERROR_MESSAGE,
                                                    &(
                                                        "errors:game.classPinLocked",
                                                        serde_json::json!({ "retryAfterSeconds": retry_after_seconds }),
                                                    ),
                                                )
                                                .ok();
                                            return;
                                        }
                                        KlassenValidationResult::AlreadyJoined => {
                                            info!("klassen player:login rejected (already joined from pre-lock check)");
                                            socket
                                                .emit(constants::game::ERROR_MESSAGE, ALREADY_JOINED)
                                                .ok();
                                            return;
                                        }
                                        KlassenValidationResult::MissingClassConfig => {
                                            socket
                                                .emit(
                                                    constants::game::ERROR_MESSAGE,
                                                    INVALID_CREDENTIALS,
                                                )
                                                .ok();
                                            return;
                                        }
                                        KlassenValidationResult::Unavailable => {
                                            socket
                                                .emit(constants::game::ERROR_MESSAGE, SERVER_BUSY)
                                                .ok();
                                            return;
                                        }
                                    }
                                } else {
                                    let username = raw_username.trim();
                                    if let Err(e) = crate::state::GameRegistry::validate_username(username) {
                                        socket.emit(constants::game::ERROR_MESSAGE, e).ok();
                                        return;
                                    }
                                    (username.to_owned(), None)
                                };

                                // An unknown lock state must not open the lobby to new players.
                                let join_rejection = match read_join_lock(&db_pool, db_deadline).await {
                                    Ok(true) => Some("errors:game.locked"),
                                    Ok(false) => None,
                                    Err(()) => Some(SERVER_BUSY),
                                };

                                let (
                                    game_id_ret,
                                    manager_socket_id,
                                    player,
                                    ghost_old_socket_ids,
                                    resumed_from,
                                    announce_player,
                                ) = {
                                    let mut game = game_ref.lock().unwrap();

                                    let game_ended = game.engine.phase == GamePhase::Finished;
                                    // A closed lobby only lets players back into their own slot.
                                    let join_open = join_rejection.is_none();
                                    let mut ghost_old_socket_ids = Vec::new();
                                    let mut replacing_active_socket = false;
                                    let mut resumed_from = None;
                                    let resumed = if is_klassen && game_ended {
                                        None
                                    } else if is_klassen {
                                        if let Some(player) = game.players.iter().find(|p| {
                                            p.connected && p.client_id == client_id
                                                && student_id_from_player(p) == admit_student_id
                                        }) {
                                            // A lost reply needs no new token or roster update.
                                            if player.id == socket_id {
                                                confirm_join(&socket, game_id, player);
                                                drop(game);
                                                send_player_state(&socket, &game_ref, game_id, &client_id);
                                                return;
                                            }
                                            replacing_active_socket = true;
                                        }
                                        class_login::resume_class_slot(
                                            &mut game,
                                            admit_student_id,
                                            &client_id,
                                            &socket_id,
                                            join_open,
                                            &mut ghost_old_socket_ids,
                                        )
                                    } else if !is_identified_client(&client_id) {
                                        // The handshake uses "unknown" for clients without an ID.
                                        None
                                    } else {
                                        let resumed = resume_free_text_slot(
                                            &mut game,
                                            &client_id,
                                            &socket_id,
                                            &admit_username,
                                        );
                                        if resumed.is_none()
                                            && join_open
                                            && game.engine.phase == GamePhase::ShowRoom
                                        {
                                            ghost_old_socket_ids
                                                .extend(game.take_over_ghost_slot(&client_id));
                                        }
                                        resumed
                                    };

                                    if resumed.is_none() {
                                        let error = if game_ended {
                                            Some("errors:game.gameEnded")
                                        } else if join_rejection.is_some() {
                                            join_rejection
                                        } else if game.is_at_player_cap() {
                                            Some("errors:game.gameFull")
                                        } else {
                                            None
                                        };
                                        if let Some(error) = error {
                                            drop(game);
                                            socket.emit(constants::game::ERROR_MESSAGE, error).ok();
                                            return;
                                        }
                                    }

                                    if resumed.is_some() {
                                        info!("player:login resumed an existing slot");
                                    } else if is_klassen {
                                        if let Some(sid) = admit_student_id {
                                            let active_fresh: Vec<i64> = game
                                                .players
                                                .iter()
                                                .filter(|p| p.connected)
                                                .filter_map(student_id_from_player)
                                                .collect();
                                            if active_fresh.contains(&sid) {
                                                drop(game);
                                                info!("klassen player:login rejected (already joined from in-lock check)");
                                                socket
                                                    .emit(constants::game::ERROR_MESSAGE, ALREADY_JOINED)
                                                    .ok();
                                                return;
                                            }
                                        }
                                    } else {
                                        let name_taken = free_text_name_taken(
                                            game.players
                                                .iter()
                                                .map(|p| p.username.as_str()),
                                            &admit_username,
                                        );
                                        if name_taken {
                                            drop(game);
                                            warn!("login denied: check=duplicate_name");
                                            socket
                                                .emit(constants::game::ERROR_MESSAGE, DUPLICATE_NAME)
                                                .ok();
                                            return;
                                        }
                                    }

                                    let mut player = if let Some((player, old_id)) = resumed {
                                        if replacing_active_socket {
                                            if let Some(old) = old_id.parse().ok()
                                                .and_then(|sid| io_handle.get_socket(sid))
                                            {
                                                old.leave(game_id.to_owned()).ok();
                                                old.emit(constants::game::RESET, "errors:game.openedInOtherTab")
                                                    .ok();
                                            }
                                        }
                                        ghost_old_socket_ids.push(old_id.clone());
                                        resumed_from = Some(old_id);
                                        player
                                    } else {
                                        match game.add_player(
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
                                        }
                                    };

                                    if let Err(held_role) = socket_role::try_claim(&socket_id, socket_role::VerifiedRole::Player) {
                                        warn!(
                                            "player role conflict: socketId={} held_role={:?} requested=Player",
                                            socket_id, held_role
                                        );
                                    }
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

                                    // The host knows a resumed player, unless the team is new.
                                    let mut announce_player = resumed_from.is_none();
                                    if let Some(team) = assign_team_if_needed(&mut game, &player.id) {
                                        player.team_id = Some(team.to_owned());
                                        announce_player = true;
                                        push_team_rosters(
                                            &registry, &io_handle, &game_ref, &mut game,
                                        );
                                    }

                                    let game_id = game.game_id.clone();
                                    let manager_socket_id = game.manager_socket_id.clone();

                                    (
                                        game_id,
                                        manager_socket_id,
                                        player,
                                        ghost_old_socket_ids,
                                        resumed_from,
                                        announce_player,
                                    )
                                };

                                reindex_player_socket(
                                    registry.clone(),
                                    &ghost_old_socket_ids,
                                    socket_id.clone(),
                                    game_id_ret.clone(),
                                )
                                .await;

                                info!("Player joined game: gameId={}", game_id_ret);

                                socket.join(game_id_ret.clone()).ok();

                                confirm_join(&socket, &game_id_ret, &player);

                                // The lobby screen belongs to the lobby. Whoever joins or
                                // resumes a running game gets that game's current state.
                                let in_lobby = {
                                    let game = game_ref.lock().unwrap();
                                    let in_lobby = game.engine.phase == GamePhase::ShowRoom;
                                    if in_lobby {
                                        let wait_status = GameStatus::Wait(
                                            game.player_lobby_wait_for(&player.id),
                                        );
                                        socket.emit(constants::game::STATUS, &wait_status).ok();
                                    }
                                    in_lobby
                                };
                                if !in_lobby {
                                    send_player_state(
                                        &socket,
                                        &game_ref,
                                        &game_id_ret,
                                        &client_id,
                                    );
                                }

                                for old_socket_id in ghost_old_socket_ids {
                                    if resumed_from.as_ref() == Some(&old_socket_id) {
                                        continue;
                                    }
                                    notify_manager_ghost_removal(
                                        io_handle.clone(),
                                        manager_socket_id.clone(),
                                        old_socket_id,
                                    )
                                    .await;
                                }

                                if let Ok(sid) = manager_socket_id.parse() {
                                    if let Some(mgr) = io_handle.get_socket(sid) {
                                        // Same slot, new socket: the host keeps its place.
                                        if let Some(old_socket_id) = resumed_from {
                                            mgr.emit(
                                                constants::manager::PLAYER_RECONNECTED,
                                                &serde_json::json!({
                                                    "id": player.id,
                                                    "oldId": old_socket_id,
                                                    "username": player.username,
                                                }),
                                            )
                                            .ok();
                                        }
                                        if announce_player {
                                            mgr.emit(constants::manager::NEW_PLAYER, &player).ok();
                                        }
                                    }
                                }

                                #[cfg(test)]
                                tests::before_publish_total_players(&socket).await;
                                // A later join may finish first. Read and publish the
                                // current roster in the same game critical section.
                                let game = game_ref.lock().unwrap();
                                crate::socket::display::broadcast_lobby_players(&io_handle, &game);
                                io_handle
                                    .to(game_id_ret)
                                    .emit(constants::game::TOTAL_PLAYERS, &(game.players.len() as i32))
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
