use super::HandlerCtx;
use crate::state::socket_role;
use razzoozle_engine::state::GamePhase;
use razzoozle_protocol::constants;
use razzoozle_protocol::game::{GameSuccessRoom, RosterEntry};
use razzoozle_protocol::status::{GameStatus, WaitData};
use socketioxide::extract::{Data, SocketRef};
use tracing::{info, warn};

mod request;

pub(crate) use request::{
    client_ip_key, decide_klassen_login, free_text_name_taken, join_emoji_pin,
    should_auto_assign_team, student_id_from_player, KlassenLoginDecision,
};

const INVALID_CREDENTIALS: &str = "errors:game.invalidCredentials";
const ALREADY_JOINED: &str = "errors:game.alreadyJoined";
const DUPLICATE_NAME: &str = "errors:game.duplicateName";

pub(super) fn register_join(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::player::JOIN, {
        let registry = ctx.registry.clone();
        let db_pool = ctx.db_pool.clone();

        move |socket: SocketRef, Data::<String>(invite_code)| {
            let registry = registry.clone();
            let db_pool = db_pool.clone();

            tokio::spawn(async move {
                if invite_code.len() != 6 {
                    socket
                        .emit(
                            constants::game::ERROR_MESSAGE,
                            "errors:auth.invalidInviteCode",
                        )
                        .ok();
                    return;
                }

                let game_opt = { registry.read().await.get_game_by_code(&invite_code) };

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

                        info!(
                            "Player checking game: invite_code_len={}",
                            invite_code.len()
                        );
                        socket.emit(constants::game::SUCCESS_ROOM, &payload).ok();
                    }
                    None => {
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
                    (Some(game_id), Some(username)) => {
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

                                let mut admit_username = username.to_string();
                                let mut admit_student_id: Option<i64> = None;

                                if is_klassen {
                                    let client_ip = client_ip_key(&socket, &client_id);
                                    let game_rate_key = format!("{}:{}", game_id, client_ip);
                                    let pin_rate_key = format!("klassen:{}:{}", game_id, client_ip);

                                    let throttled = !crate::http::RATE_LIMITER
                                        .check_klassen_pin_rate(&game_rate_key, false)
                                        || !crate::http::RATE_LIMITER
                                            .check_pin_rate(&pin_rate_key, false);

                                    if throttled {
                                        socket
                                            .emit(constants::game::ERROR_MESSAGE, INVALID_CREDENTIALS)
                                            .ok();
                                        return;
                                    }

                                    let joined_pin = emoji_pin_symbols
                                        .as_ref()
                                        .and_then(|syms| join_emoji_pin(syms));

                                    let _pin_format_ok = joined_pin
                                        .as_ref()
                                        .map(|p| crate::http::emoji_pin::is_valid_pin(p))
                                        .unwrap_or(false);

                                    let (cid, oid) = match (class_id, owner_id) {
                                        (Some(c), Some(o)) => (c, o),
                                        _ => {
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

                                    let students_with_pins =
                                        crate::db::pins::students_with_pins(&db_pool, cid, oid)
                                            .await;

                                    let roster_for_decision = students_with_pins;

                                    let student_rate_key = if let Some(sid) = student_id {
                                        format!("klassen:{}:{}", game_id, sid)
                                    } else {
                                        format!("klassen:{}:none", game_id)
                                    };

                                    let student_throttled = !crate::http::RATE_LIMITER
                                        .check_student_pin_rate(&student_rate_key, false);

                                    if student_throttled {
                                        socket
                                            .emit(constants::game::ERROR_MESSAGE, INVALID_CREDENTIALS)
                                            .ok();
                                        return;
                                    }

                                    let credentials_decision = decide_klassen_login(
                                        student_id,
                                        joined_pin.as_deref(),
                                        &roster_for_decision,
                                        &active_student_ids,
                                        false,
                                    );

                                    match credentials_decision {
                                        KlassenLoginDecision::Allow { display_name } => {
                                            admit_username = display_name;
                                            admit_student_id = student_id;
                                        }
                                        KlassenLoginDecision::InvalidCredentials => {
                                            crate::http::RATE_LIMITER
                                                .check_klassen_pin_rate(&game_rate_key, true);
                                            crate::http::RATE_LIMITER
                                                .check_pin_rate(&pin_rate_key, true);
                                            crate::http::RATE_LIMITER
                                                .check_student_pin_rate(&student_rate_key, true);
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
                                            info!("klassen player:login rejected (already joined from pre-lock check)");
                                            socket
                                                .emit(constants::game::ERROR_MESSAGE, ALREADY_JOINED)
                                                .ok();
                                            return;
                                        }
                                    }
                                }

                                let (_, _, join_locked_opt, _, _, _, _, _, _, _, _, _, _) =
                                    crate::db::get_game_config(&db_pool).await;
                                let join_locked = join_locked_opt.unwrap_or(false);

                                let (team_mode, team_assignment_auto, is_experience_team_mode, game_already_started) =
                                {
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

                                let (game_id_ret, manager_socket_id, player, total_players, ghost_old_socket_id) =
                                {
                                    let mut game = game_ref.lock().unwrap();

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

                                    let ghost_old_socket_id = if already_joined
                                        && game.engine.phase == GamePhase::ShowRoom
                                    {
                                        game.take_over_ghost_slot(&client_id)
                                    } else {
                                        None
                                    };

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

                                    if is_klassen {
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
                                        let team = crate::socket::manager::balance_teams::smallest_team(&counts).to_string();
                                        if let Some(p) =
                                            game.players.iter_mut().find(|p| p.id == player.id)
                                        {
                                            p.team_id = Some(team.clone());
                                        }
                                        if let Some(p) = game.engine.players.iter_mut().find(|p| p.id == player.id) {
                                            p.team_id = Some(team.clone());
                                        }
                                        player.team_id = Some(team);
                                    }

                                    let game_id = game.game_id.clone();
                                    let manager_socket_id = game.manager_socket_id.clone();
                                    let total_players = game.players.len();

                                    (game_id, manager_socket_id, player, total_players, ghost_old_socket_id)
                                };

                                {
                                    let mut registry = registry.write().await;
                                    if let Some(ref old_socket_id) = ghost_old_socket_id {
                                        registry.deindex_player_socket(old_socket_id);
                                    }
                                    registry.index_player_socket(socket_id.clone(), game_id_ret.clone());
                                }

                                info!(
                                    "Player joined game: gameId={}, username={}",
                                    game_id_ret, admit_username
                                );

                                socket.join(game_id_ret.clone()).ok();

                                socket
                                    .emit(
                                        constants::game::SUCCESS_JOIN,
                                        &razzoozle_protocol::game::GameSuccessJoin {
                                            game_id: game_id_ret.clone(),
                                            player_token: player.player_token.clone(),
                                        },
                                    )
                                    .ok();

                                let wait_status = GameStatus::Wait(WaitData {
                                    text: "game:waitingForPlayers".to_string(),
                                    team_mode: Some(team_mode),
                                });
                                socket.emit(constants::game::STATUS, &wait_status).ok();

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
