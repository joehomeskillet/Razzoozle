use super::broadcast_player_update;
use super::HandlerCtx;
use crate::socket::lifecycle::flower_battle_emit::{
    migrate_socket_keyed_cache, open_offer_for_reconnect,
    player_status_for_reconnect as flower_battle_status_for_reconnect,
};
use crate::socket::lifecycle::flower_battle_votes_tick::open_target_vote_for_reconnect;
use crate::socket::manager::game_flow::deep_sea_display::player_status_for_reconnect as deep_sea_status_for_reconnect;
use crate::socket::manager::game_flow::pyramid_display::player_status_for_reconnect as pyramid_status_for_reconnect;
use crate::socket::status_emit::{
    build_player_finale_replay, build_private_finale_fallback, emit_player_team_standing,
};
use crate::socket::SocketOps;
use razzoozle_engine::state::GamePhase;
use razzoozle_protocol::constants;
use razzoozle_protocol::player::{GameUpdateQuestion, PlayerReconnectInfo, PlayerSuccessReconnect};
use razzoozle_protocol::status::Status;
use serde_json;
use socketioxide::extract::{Data, SocketRef};
use std::sync::{Arc, Mutex};

pub(super) fn register_leave(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::player::LEAVE, {
        let registry = ctx.registry.clone();
        let io_handle = ctx.io.clone();
        let socket_id = socket.id.to_string();
        let ops = SocketOps::of(socket);

        move |_socket: SocketRef, Data::<serde_json::Value>(_payload)| {
            let registry = registry.clone();
            let io_handle = io_handle.clone();
            let socket_id = socket_id.clone();

            ops.spawn(async move {
                // #3: mark_player_disconnected is already phase-aware (lobby =
                // hard-remove, started = keep the slot + mark disconnected) —
                // exactly the split Node's handlePlayerLeave implements
                // (game.ts:54-66: !game.started -> removePlayer, else
                // setPlayerDisconnected). Intentional LEAVE keeps
                // lobby_hard_remove=true (unlike transport disconnect, #83).
                let result = {
                    let mut registry = registry.write().await;
                    let result = registry.mark_player_disconnected(&socket_id, true);
                    if let Some((game_id, _, _, _, true)) = &result {
                        if let Some(game) = registry.get_game_by_id(game_id) {
                            crate::socket::display::broadcast_lobby_players(
                                &io_handle,
                                &game.lock().unwrap(),
                            );
                        }
                    }
                    result
                };

                if let Some((
                    game_id,
                    manager_socket_id,
                    removed_player_socket_id,
                    total_players,
                    removed,
                )) = result
                {
                    // Node's setPlayerDisconnected/removePlayer both always
                    // broadcast TOTAL_PLAYERS regardless of phase.
                    io_handle
                        .to(game_id)
                        .emit(constants::game::TOTAL_PLAYERS, &(total_players as i32))
                        .ok();

                    // Lobby hard-remove only: mirror Node's removePlayer, which
                    // additionally tells the manager to drop this roster row.
                    // #84: manager roster keys players by socket id — send that,
                    // not client_id.
                    if removed {
                        if let Ok(sid) = manager_socket_id.parse() {
                            if let Some(mgr) = io_handle.get_socket(sid) {
                                mgr.emit(
                                    constants::manager::REMOVE_PLAYER,
                                    &removed_player_socket_id,
                                )
                                .ok();
                            }
                        }
                    }
                }
            });
        }
    });
}

pub(super) fn register_select_team(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::player::SELECT_TEAM, {
        let registry = ctx.registry.clone();
        let io_handle = ctx.io.clone();
        let db_pool = ctx.db_pool.clone();
        let socket_id = socket.id.to_string();

        move |socket: SocketRef, Data::<serde_json::Value>(payload)| {
            let team_id_opt = payload
                .get("teamId")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            let registry = registry.clone();
            let io_handle = io_handle.clone();
            let _db_pool = db_pool.clone();
            let socket_id = socket_id.clone();

            tokio::spawn(async move {
                let Some(requested_team) = team_id_opt else {
                    return;
                };

                let registry = registry.read().await;
                for game_ref in registry.socket_lookup_candidates(&socket_id) {
                    // One lock from the membership check to the broadcast: the team
                    // counts for the lobby that allowed it, and phones get the rosters
                    // in the order of the choices. An unmapped socket gets every game
                    // as a candidate, so only its own lobby may answer.
                    let mut game = game_ref.lock().unwrap();
                    if game.engine.phase != GamePhase::ShowRoom
                        || !game.players.iter().any(|p| p.id == socket_id)
                    {
                        continue;
                    }
                    if !game.selected_modes.team_mode.unwrap_or(false) {
                        return;
                    }
                    let team_count = game.selected_modes.team_count();
                    // WP #952: automatic assignment ignores the requested team.
                    let team_id = if game.selected_modes.team_assignment
                        == razzoozle_protocol::game::TeamAssignment::Auto
                    {
                        let others: Vec<(bool, Option<&str>)> = game
                            .players
                            .iter()
                            .filter(|p| p.id != socket_id)
                            .map(|p| (p.connected, p.team_id.as_deref()))
                            .collect();
                        crate::socket::manager::balance_teams::smallest_team(&others, team_count)
                            .to_string()
                    } else {
                        let allowed =
                            &crate::state::TEAMS[..team_count.clamp(2, crate::state::TEAMS.len())];
                        if !allowed.contains(&requested_team.as_str()) {
                            // The phone already shows its choice: send the real roster back.
                            let leaderboard = game.players.iter().map(Into::into).collect();
                            socket
                                .emit(
                                    constants::player::UPDATE_LEADERBOARD,
                                    &razzoozle_protocol::player::PlayerUpdateLeaderboard {
                                        leaderboard,
                                        refused_team: Some(requested_team),
                                    },
                                )
                                .ok();
                            return;
                        }
                        requested_team
                    };
                    if let Some(player) = game.set_player_team(&socket_id, team_id) {
                        broadcast_player_update(&io_handle, &game, &player);
                    }
                    return;
                }
            });
        }
    });
}

pub(super) fn register_set_avatar(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::player::SET_AVATAR, {
        let registry = ctx.registry.clone();
        let io_handle = ctx.io.clone();
        let socket_id = socket.id.to_string();

        move |socket: SocketRef, Data::<serde_json::Value>(payload)| {
            let avatar_opt = payload
                .get("avatar")
                .or_else(|| payload.get("data").and_then(|v| v.get("avatar")))
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            let registry = registry.clone();
            let io_handle = io_handle.clone();
            let socket_id = socket_id.clone();

            tokio::spawn(async move {
                let Some(avatar) = avatar_opt else {
                    return;
                };

                // #9: Validate avatar format (dicebear: prefix or data: URI
                // only) — mirrors Node's resolveAvatar (game/index.ts:490-549):
                // an unrecognized prefix is a real rejection, not a silent drop.
                if !avatar.starts_with("dicebear:") && !avatar.starts_with("data:") {
                    socket
                        .emit(constants::game::ERROR_MESSAGE, "errors:avatar.invalid")
                        .ok();
                    return;
                }

                // Additional validation for dicebear (Node: length<=200 check
                // in resolveAvatar's dicebear branch, else avatar.invalid)
                if avatar.starts_with("dicebear:") && avatar.len() > 200 {
                    socket
                        .emit(constants::game::ERROR_MESSAGE, "errors:avatar.invalid")
                        .ok();
                    return;
                }

                let registry = registry.read().await;
                match registry.set_player_avatar(&socket_id, avatar) {
                    Ok(Some((player, game_id, _))) => {
                        if let Some(game_ref) = registry.get_game_by_id(&game_id) {
                            let game = game_ref.lock().unwrap();
                            broadcast_player_update(&io_handle, &game, &player);
                        }
                    }
                    Ok(None) => {}
                    Err(error) => {
                        socket.emit(constants::game::ERROR_MESSAGE, error).ok();
                    }
                }
            });
        }
    });
}

fn is_private_finale(game: &crate::state::Game) -> bool {
    game.engine.phase == GamePhase::Finished
        && !game.finale_pending()
        && (game.selected_modes.end_screen == Some(razzoozle_protocol::game::EndScreen::Private)
            || game
                .last_manager_status
                .as_ref()
                .is_some_and(|(status, data)| {
                    *status == Status::Finished
                        && data.get("endScreen").and_then(|value| value.as_str()) == Some("private")
                }))
}

fn personalize_finished_reconnect(
    game: &crate::state::Game,
    socket_id: &str,
    fallback_status: serde_json::Value,
) -> (
    serde_json::Value,
    Option<razzoozle_protocol::experience::ExperienceTransition>,
) {
    let fallback_status = if game.engine.phase == razzoozle_engine::state::GamePhase::Finished
        && !game.finale_pending()
    {
        serde_json::json!({ "name": "FINISHED", "data": {} })
    } else {
        fallback_status
    };
    let Some(player) = game.players.iter().find(|player| player.id == socket_id) else {
        return (fallback_status, None);
    };
    let Some((personalized_status, transition)) =
        build_player_finale_replay(game, &player.client_id)
    else {
        let private = (game.engine.phase == GamePhase::Finished && !game.finale_pending())
            .then(|| build_private_finale_fallback(game, &player.client_id))
            .flatten();
        return match private {
            Some((status, transition)) => (status, Some(transition)),
            None => (fallback_status, None),
        };
    };
    (personalized_status, Some(transition))
}

/// Full player state for `player:successReconnect` (parity with Node), plus the
/// terminal transition of a finished game. `None` if the player is gone.
fn build_reconnect_payload(
    game: &mut crate::state::Game,
    game_id: &str,
    client_id: &str,
    socket_id: &str,
) -> Option<(
    PlayerSuccessReconnect,
    Option<razzoozle_protocol::experience::ExperienceTransition>,
)> {
    let player = game
        .players
        .iter()
        .find(|player| player.client_id == client_id)?
        .clone();
    // Read points from engine.players (where scoring happens)
    let scored = game
        .engine
        .players
        .iter()
        .find(|scored| scored.client_id == client_id)
        .unwrap_or(&player);
    let player_info = PlayerReconnectInfo {
        username: scored.username.clone(),
        points: scored.points,
        avatar: player.avatar.clone(),
        team_id: player.team_id.clone(),
    };

    let (status_name, status_data) = game.player_reconnect_status_for(socket_id);
    let (status, terminal_transition) = personalize_finished_reconnect(
        game,
        socket_id,
        serde_json::json!({ "name": status_name, "data": status_data }),
    );

    // The engine takes one answer per question, so the lock applies in every mode.
    let skipped = game.has_skipped_current_question(client_id);
    let already_answered = skipped || game.engine.current_answers.contains_key(client_id);

    let private_finale = is_private_finale(game);
    let flower_battle_vote = if private_finale {
        None
    } else {
        player
            .team_id
            .as_ref()
            .and_then(|team| game.flower_battle_votes.get(team))
            .and_then(|vote| {
                use razzoozle_engine::flower_battle::VoteChoice;
                use razzoozle_protocol::player::FlowerBattleVote;
                match vote.votes.get(client_id)? {
                    VoteChoice::PowerupOption(index) => vote
                        .candidates
                        .get(*index)
                        .cloned()
                        .map(FlowerBattleVote::Powerup),
                    VoteChoice::TargetTeam(team) => {
                        Some(FlowerBattleVote::TargetTeam(team.clone()))
                    }
                }
            })
    };
    let payload = PlayerSuccessReconnect {
        game_id: game_id.to_string(),
        status,
        player: player_info,
        // Mirrors Node's round.getReconnectInfo()
        current_question: GameUpdateQuestion {
            current: game.engine.current_question_index as i32 + 1,
            total: game.engine.quiz.questions.len() as i32,
        },
        already_answered: Some(already_answered),
        skipped: skipped.then_some(true),
        // Authoritative status for this player only (team from player record —
        // never first map key / guess). Omit rank-bearing mode statuses at private finale.
        flower_battle_player_status: (!private_finale)
            .then(|| flower_battle_status_for_reconnect(game_id, game, &player))
            .flatten(),
        flower_battle_vote,
        pyramid_player_status: (!private_finale)
            .then(|| pyramid_status_for_reconnect(game_id, game, &player))
            .flatten(),
        deep_sea_player_status: (!private_finale)
            .then(|| deep_sea_status_for_reconnect(game_id, game, &player))
            .flatten(),
    };
    Some((payload, terminal_transition))
}

/// Send a player the state of the game they are in. Every way back into a
/// running game (reload, network change, signing in again) ends here.
///
/// Built and sent under one Game guard, like every live status: an older state
/// can therefore never reach this socket after a newer one. Returns username and
/// player count, or `None` if the player was removed in the meantime.
pub(crate) fn send_player_state(
    socket: &SocketRef,
    game_ref: &Arc<Mutex<crate::state::Game>>,
    game_id: &str,
    client_id: &str,
) -> Option<(String, i32)> {
    let mut game = game_ref.lock().unwrap();
    let (payload, terminal_transition) =
        build_reconnect_payload(&mut game, game_id, client_id, &socket.id.to_string())?;
    socket
        .emit(constants::player::SUCCESS_RECONNECT, &payload)
        .ok();
    // After the state: the client matches the vote against its team in there.
    let player = game
        .players
        .iter()
        .find(|player| player.client_id == client_id);
    // Recovery also uses this phase for interrupted questions. Check the recorded status.
    if let (Some(player), Some((Status::ShowLeaderboard, data))) =
        (player, &game.last_manager_status)
    {
        let standings = data
            .get("teamStandings")
            .and_then(|rows| serde_json::from_value(rows.clone()).ok())
            .or_else(|| crate::socket::lifecycle::payloads::team_standings(&game));
        if let Some(standings) = standings {
            emit_player_team_standing(socket, &game, player, &standings);
        }
    }
    if !is_private_finale(&game) {
        if let Some(offer) =
            player.and_then(|player| open_offer_for_reconnect(game_id, &game, player))
        {
            socket
                .emit(constants::flower_battle::POWERUP_OFFERED, &offer)
                .ok();
        }
        if let Some(selected) =
            player.and_then(|player| open_target_vote_for_reconnect(game_id, &game, player))
        {
            socket
                .emit(constants::flower_battle::POWERUP_SELECTED, &selected)
                .ok();
        }
    }
    if let Some(transition) = terminal_transition {
        socket
            .emit(constants::experience::TRANSITION, &transition)
            .ok();
    }
    Some((payload.player.username, game.players.len() as i32))
}

pub(super) fn register_reconnect(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::player::RECONNECT, {
        let registry = ctx.registry.clone();
        let io_handle = ctx.io.clone();
        let socket_id = socket.id.to_string();
        let client_id = ctx.client_id.clone();
        let ops = SocketOps::of(socket);

        move |socket: SocketRef, Data::<serde_json::Value>(payload)| {
            let registry = registry.clone();
            let io_handle = io_handle.clone();
            let socket_id = socket_id.clone();
            let client_id = client_id.clone();

            ops.spawn(async move {
                let game_id_opt = payload.get("gameId").and_then(|v| v.as_str());
                let player_token_opt = payload.get("playerToken").and_then(|v| v.as_str());
                let previous_socket_id = payload.get("previousSocketId").and_then(|v| v.as_str());
                let reconnect_socket_ids =
                    payload.get("reconnectSocketIds").and_then(|v| v.as_array());

                if let Some(game_id) = game_id_opt {
                    let game_id = game_id.to_string();

                    // Held to the end: two tabs can take the game from each other at
                    // the same time. The player's socket, the index and the rooms
                    // change together, or the slower tab evicts the one that plays.
                    let mut registry = registry.write().await;

                    if let Some(game_ref) = registry.get_game_by_id(&game_id) {
                        // send_player_state below takes the game lock again.
                        let mut new_team = false;
                        let update_result = {
                            let mut game = game_ref.lock().unwrap();

                            // #4: Anti-spoof: check if player_token was minted for this clientId
                            let mut pos_opt = if let Some(token) = player_token_opt {
                                // Token-based lookup (secure): require exact token match
                                game.players
                                    .iter()
                                    .position(|p| p.player_token.as_deref() == Some(token))
                            } else {
                                // Fallback to clientId (backward-compat), but only if no token was required
                                game.players.iter().position(|p| p.client_id == client_id)
                            };

                            // Reject regardless of which lookup path matched if the
                            // clientId-matched player already has a minted token that
                            // doesn't match the one supplied (or none was supplied) —
                            // mirrors Node's reconnectPlayer (game/index.ts:667-674):
                            // storedToken !== undefined && playerToken !== storedToken
                            // -> reject. Without this an omitted/wrong token could still
                            // hijack the clientId-fallback lookup for a player who
                            // already holds a real token.
                            if let Some(matched) =
                                game.players.iter().find(|p| p.client_id == client_id)
                            {
                                if matched.player_token.is_some()
                                    && matched.player_token.as_deref() != player_token_opt
                                {
                                    pos_opt = None;
                                }
                            }

                            // A dropped connection can still be alive until the server's
                            // heartbeat expires. The tab names its confirmed socket and
                            // sockets it tried since, whose replies it may have missed.
                            let old_socket = pos_opt
                                .filter(|&pos| game.players[pos].id != socket_id)
                                .and_then(|pos| game.players[pos].id.parse().ok())
                                .and_then(|sid| io_handle.get_socket(sid));
                            let same_tab = pos_opt.is_some_and(|pos| {
                                let current = game.players[pos].id.as_str();
                                previous_socket_id == Some(current)
                                    || reconnect_socket_ids.is_some_and(|ids| {
                                        ids.iter().any(|id| id.as_str() == Some(current))
                                    })
                            });
                            if old_socket.is_some()
                                && !same_tab
                                && payload.get("automatic").and_then(|v| v.as_bool()) == Some(true)
                            {
                                socket
                                    .emit(constants::game::RESET, "errors:game.openedInOtherTab")
                                    .ok();
                                return;
                            }

                            pos_opt.map(|pos| {
                                let old_socket_id = game.players[pos].id.clone();
                                let manager_socket_id = game.manager_socket_id.clone();
                                let player_client_id = game.players[pos].client_id.clone();
                                // The page asks for the state after every sign-in,
                                // still on the socket the player just joined with.
                                let is_return =
                                    !game.players[pos].connected || old_socket_id != socket_id;

                                game.players[pos].id = socket_id.clone();
                                game.players[pos].connected = true;

                                // Update engine players
                                if let Some(engine_pos) = game
                                    .engine
                                    .players
                                    .iter()
                                    .position(|p| p.client_id == game.players[pos].client_id)
                                {
                                    game.engine.players[engine_pos].id = socket_id.clone();
                                    game.engine.players[engine_pos].connected = true;
                                }
                                // Also in the lobby: an older snapshot holds
                                // children who joined before teams were named.
                                if game.engine.phase != GamePhase::Finished {
                                    new_team =
                                        super::login::assign_team_if_needed(&mut game, &socket_id)
                                            .is_some();
                                }

                                // Game-scoped: re-key cached SHOW_RESULT so setAuto
                                // mid-result still reaches this player after socket change.
                                migrate_socket_keyed_cache(
                                    &mut game.last_show_result_data,
                                    &old_socket_id,
                                    &socket_id,
                                );

                                (
                                    old_socket_id,
                                    old_socket,
                                    same_tab,
                                    manager_socket_id,
                                    player_client_id,
                                    is_return,
                                )
                            })
                        };

                        if let Some((
                            old_socket_id,
                            old_socket,
                            same_tab,
                            manager_socket_id,
                            player_client_id,
                            is_return,
                        )) = update_result
                        {
                            // Keep the O(1) socket_id -> game_id index (state.rs)
                            // current: this player's socket_id just changed.
                            registry.deindex_player_socket(&old_socket_id);
                            registry.index_player_socket(socket_id.clone(), game_id.clone());

                            // Join the room
                            socket.join(game_id.clone());

                            // Only the new socket receives game events. Whoever still
                            // listens on the old one must learn that it no longer has the
                            // player: a duplicated tab shares the ids of its original.
                            if let Some(old_socket) = old_socket {
                                old_socket.leave(game_id.clone());
                                old_socket
                                    .emit(constants::game::RESET, "errors:game.openedInOtherTab")
                                    .ok();
                            }

                            // The game may have moved on since the lock above, so the
                            // state is read only now.
                            let Some((username, total_players)) =
                                send_player_state(&socket, &game_ref, &game_id, &player_client_id)
                            else {
                                // Removed from the game in between.
                                socket
                                    .emit(constants::game::RESET, "errors:game.playerNotFound")
                                    .ok();
                                return;
                            };

                            // Notify manager of player reconnect (Node game-reconnect.ts:134)
                            if let (true, Ok(sid)) = (is_return, manager_socket_id.parse()) {
                                if let Some(mgr) = io_handle.get_socket(sid) {
                                    mgr.emit(
                                        constants::manager::PLAYER_RECONNECTED,
                                        &serde_json::json!({
                                            "id": socket_id,
                                            "oldId": old_socket_id,
                                            "username": username,
                                        }),
                                    )
                                    .ok();
                                }
                            }

                            // After PLAYER_RECONNECTED: the host knows the new
                            // socket id by then and fills that card.
                            if new_team {
                                let game = game_ref.lock().unwrap();
                                if let Some(player) =
                                    game.players.iter().find(|p| p.id == socket_id)
                                {
                                    broadcast_player_update(&io_handle, &game, player);
                                }
                            }

                            // Send total players to reconnecting socket only (Node game-reconnect.ts:138)
                            socket
                                .emit(constants::game::TOTAL_PLAYERS, &total_players)
                                .ok();
                        } else {
                            // #5: Emit GAME.RESET on reconnect failure (not ERROR_MESSAGE)
                            // This ensures the client navigates home instead of showing an error toast
                            socket
                                .emit(constants::game::RESET, "errors:game.playerNotFound")
                                .ok();
                        }
                    } else {
                        // #5: Emit GAME.RESET on game not found
                        socket
                            .emit(constants::game::RESET, "errors:game.notFound")
                            .ok();
                    }
                } else {
                    // Every reconnect gets an answer: success or RESET.
                    socket
                        .emit(constants::game::RESET, "errors:game.notFound")
                        .ok();
                }
            });
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::socket::status_emit;
    use crate::socket::status_emit::tests::PollingSocketClient;
    use crate::state::{GameRegistry, QuizFixture};
    use razzoozle_engine::state::{GamePhase, RecapStat};
    use razzoozle_protocol::game::ExperienceMode;
    use razzoozle_protocol::status::{FinishedData, GameStatus, TeamStanding};
    use tokio::sync::RwLock;

    #[test]
    fn lobby_reconnect_carries_the_players_avatar_and_team() {
        let quiz = QuizFixture::load().unwrap();
        let mut game = crate::state::Game::new(
            "game".into(),
            "1234".into(),
            "manager".into(),
            "quiz".into(),
            quiz,
        );
        let avatar = "dicebear:micah:Ada";
        game.add_player(
            "socket-a".into(),
            "client-a".into(),
            "Ada".into(),
            Some(avatar.into()),
        )
        .unwrap();

        let (payload, _) =
            build_reconnect_payload(&mut game, "game", "client-a", "socket-a").unwrap();
        let wire = serde_json::to_value(payload).unwrap();
        assert_eq!(wire["status"]["data"]["text"], "game:waitingForPlayers");
        assert_eq!(wire["player"]["avatar"], avatar);
        // Named even when empty, or the phone would keep an outdated team.
        assert_eq!(wire["player"].get("teamId"), Some(&serde_json::Value::Null));

        game.players[0].team_id = Some("green".into());
        let (payload, _) =
            build_reconnect_payload(&mut game, "game", "client-a", "socket-a").unwrap();
        let wire = serde_json::to_value(payload).unwrap();
        assert_eq!(wire["player"]["teamId"], "green");
    }

    /// Everything that changes while a reconnect waits for its turn must be in the
    /// payload: an older one would overwrite newer live events on the client
    /// (inventory, open question, answer lock).
    #[tokio::test]
    async fn reconnect_payload_carries_the_state_at_send_time() {
        use crate::socket::lifecycle::pyramid_items_emit::emit_pyramid_player_statuses;

        let (client, io, socket, server) = PollingSocketClient::connect().await;
        let quiz = QuizFixture::load().expect("fixture quiz loads");
        let mut registry = GameRegistry::new(&None, quiz.clone()).await;
        registry.quizzes.insert("test-quiz".into(), quiz);
        let (game_id, _invite_code, _host_token) = registry
            .create_game(
                "offline-manager".into(),
                Some("test-quiz".into()),
                "manager-client".into(),
                None,
                false,
                serde_json::json!({"enabled": false}),
                None,
            )
            .unwrap();
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        let token = {
            let mut game = game_ref.lock().unwrap();
            game.selected_modes.experience_mode = Some(ExperienceMode::PyramidClimb);
            let player = game
                .add_player("old-socket".into(), "client-a".into(), "Ada".into(), None)
                .unwrap();
            game.players[0].team_id = Some("red".into());
            game.engine.players[0].team_id = Some("red".into());
            game.pyramid_skipped_question_by_player
                .insert("client-a".into(), 0);
            player.player_token.unwrap()
        };
        let registry = Arc::new(RwLock::new(registry));
        register_reconnect(
            &socket,
            HandlerCtx {
                registry: registry.clone(),
                io: io.clone(),
                client_id: "client-a".into(),
                db_pool: None,
                session_token: None,
                satellite_token: None,
                user_cache: Arc::new(RwLock::new(None)),
            },
        );

        // The held read guard stops the handler at its registry write. From then
        // on the registry gives out no further read guards.
        let blocked = registry.read().await;
        client
            .emit(
                constants::player::RECONNECT,
                serde_json::json!({ "gameId": game_id, "playerToken": token }),
            )
            .await;
        tokio::time::timeout(std::time::Duration::from_secs(5), async {
            while registry.try_read().is_ok() {
                tokio::task::yield_now().await;
            }
        })
        .await
        .expect("handler waits for the registry");
        {
            let mut game = game_ref.lock().unwrap();
            game.player_item_inventories
                .entry("client-a".into())
                .or_default()
                .skip = 3;
            emit_pyramid_player_statuses(&io, &game_id, &game);
            // The next question opens. This player skipped only the first one.
            game.engine.current_question_index = 1;
            game.engine.phase = GamePhase::SelectAnswer;
            game.deadline_instant =
                Some(tokio::time::Instant::now() + std::time::Duration::from_secs(20));
        }
        let opened: GameStatus = serde_json::from_value(serde_json::json!({
            "name": "SELECT_ANSWER",
            "data": { "question": "Two?", "time": 20, "totalPlayer": 1 }
        }))
        .unwrap();
        status_emit::broadcast_status(&io, &game_ref, &game_id, &opened);
        drop(blocked);

        let payload = loop {
            let events = client.poll_events().await;
            if let Some((_, payload)) = events
                .into_iter()
                .find(|(event, _)| event == constants::player::SUCCESS_RECONNECT)
            {
                break payload;
            }
        };
        assert_eq!(payload["status"]["name"], "SELECT_ANSWER");
        assert_eq!(payload["status"]["data"]["question"], "Two?");
        assert_eq!(payload["currentQuestion"]["current"], 2);
        assert_eq!(payload["alreadyAnswered"], false, "{payload}");
        assert_eq!(
            payload["pyramidPlayerStatus"]["itemCounts"]["skip"], 3,
            "{payload}"
        );

        server.abort();
    }

    #[tokio::test]
    async fn automatic_reconnect_replaces_a_still_connected_socket_in_the_same_tab() {
        assert_same_tab_reconnect(false).await;
    }

    #[tokio::test]
    async fn automatic_reconnect_replaces_a_socket_whose_reply_was_lost() {
        assert_same_tab_reconnect(true).await;
    }

    async fn assert_same_tab_reconnect(lost_reply: bool) {
        let final_client = if lost_reply { 2 } else { 1 };
        let (clients, io, sockets, server) =
            PollingSocketClient::connect_many(final_client + 1).await;
        let quiz = QuizFixture::load().expect("fixture quiz loads");
        let mut registry = GameRegistry::new(&None, quiz.clone()).await;
        registry.quizzes.insert("test-quiz".into(), quiz);
        let (game_id, _, _) = registry
            .create_game(
                "offline-manager".into(),
                Some("test-quiz".into()),
                "manager-client".into(),
                None,
                false,
                serde_json::json!({ "enabled": false }),
                None,
            )
            .unwrap();
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        let old_socket_id = sockets[0].id.to_string();
        let token = game_ref
            .lock()
            .unwrap()
            .add_player(old_socket_id.clone(), "client-a".into(), "Ada".into(), None)
            .unwrap()
            .player_token
            .unwrap();
        registry.index_player_socket(old_socket_id.clone(), game_id.clone());
        sockets[0].join(game_id.clone()).unwrap();
        let ctx = HandlerCtx {
            registry: Arc::new(RwLock::new(registry)),
            io: io.clone(),
            client_id: "client-a".into(),
            db_pool: None,
            session_token: None,
            satellite_token: None,
            user_cache: Arc::new(RwLock::new(None)),
        };
        for socket in &sockets[1..] {
            register_reconnect(socket, ctx.clone());
        }

        let mut request = serde_json::json!({
            "gameId": game_id,
            "playerToken": token,
            "automatic": true,
            "previousSocketId": old_socket_id,
        });
        if lost_reply {
            clients[1]
                .emit(constants::player::RECONNECT, request.clone())
                .await;
            let intermediate_socket_id = sockets[1].id.to_string();
            // Wait for the server to switch sockets without reading the intermediate reply.
            tokio::time::timeout(std::time::Duration::from_secs(5), async {
                while game_ref.lock().unwrap().players[0].id != intermediate_socket_id {
                    tokio::task::yield_now().await;
                }
            })
            .await
            .expect("server switches to the intermediate socket");
            request["reconnectSocketIds"] = serde_json::json!([intermediate_socket_id]);
        }
        clients[final_client]
            .emit(constants::player::RECONNECT, request)
            .await;
        let mut events = Vec::new();
        while !events.iter().any(|(event, _)| {
            event == constants::game::RESET || event == constants::game::TOTAL_PLAYERS
        }) {
            events.extend(clients[final_client].poll_events().await);
        }
        assert!(
            events
                .iter()
                .any(|(event, _)| event == constants::player::SUCCESS_RECONNECT),
            "{events:?}"
        );
        assert!(!events
            .iter()
            .any(|(event, _)| event == constants::game::RESET));
        assert_eq!(
            game_ref.lock().unwrap().players[0].id,
            sockets[final_client].id.to_string()
        );

        io.to(game_id).emit("test:room", &true).unwrap();
        let previous_client = final_client - 1;
        sockets[previous_client].emit("test:done", &true).unwrap();
        let mut events = Vec::new();
        while !events.iter().any(|(event, _)| event == "test:done") {
            events.extend(clients[previous_client].poll_events().await);
        }
        if lost_reply {
            events.retain(|(event, _)| {
                event == constants::game::RESET || event == "test:room" || event == "test:done"
            });
        }
        assert_eq!(
            events,
            [
                (
                    constants::game::RESET.to_owned(),
                    serde_json::json!("errors:game.openedInOtherTab")
                ),
                ("test:done".to_owned(), serde_json::json!(true))
            ]
        );
        server.abort();
    }

    /// The same game opened in a second tab: the results go to that tab only, so
    /// the first one must learn that it no longer plays. It can take the game back.
    /// An answer it sent before must not count against the tab that plays now.
    #[tokio::test]
    async fn the_tab_that_loses_the_player_is_told_and_leaves_the_room() {
        let (clients, io, sockets, server) = PollingSocketClient::connect_many(2).await;
        let quiz = QuizFixture::load().expect("fixture quiz loads");
        let mut registry = GameRegistry::new(&None, quiz.clone()).await;
        registry.quizzes.insert("test-quiz".into(), quiz);
        let (game_id, _, _) = registry
            .create_game(
                "offline-manager".into(),
                Some("test-quiz".into()),
                "manager-client".into(),
                None,
                false,
                serde_json::json!({"enabled": false}),
                None,
            )
            .unwrap();
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        let first_socket = sockets[0].id.to_string();
        let token = {
            let mut game = game_ref.lock().unwrap();
            let player = game
                .add_player(first_socket.clone(), "client-a".into(), "Ada".into(), None)
                .unwrap();
            game.engine.start().unwrap();
            game.engine.show_question(0).unwrap();
            game.engine.open_answers().unwrap();
            game.deadline_instant =
                Some(tokio::time::Instant::now() + std::time::Duration::from_secs(60));
            player.player_token.unwrap()
        };
        registry.index_player_socket(first_socket, game_id.clone());
        sockets[0].join(game_id.clone()).unwrap();
        let registry = Arc::new(RwLock::new(registry));
        for socket in &sockets {
            let ctx = HandlerCtx {
                registry: registry.clone(),
                io: io.clone(),
                client_id: "client-a".into(),
                db_pool: None,
                session_token: None,
                satellite_token: None,
                user_cache: Arc::new(RwLock::new(None)),
            };
            register_reconnect(socket, ctx.clone());
            crate::socket::player::answer::register_selected_answer(socket, ctx);
        }
        let answer = |answer_key: i32| {
            serde_json::json!({ "gameId": game_id, "data": {
                "answerKey": answer_key,
                "clientMessageId": format!("tap-{answer_key}"),
                "playerToken": token,
                "questionIndex": 0,
            } })
        };

        for (playing, idle) in [(1, 0), (0, 1)] {
            clients[playing]
                .emit(
                    constants::player::RECONNECT,
                    serde_json::json!({ "gameId": game_id, "playerToken": token }),
                )
                .await;
            // The player count is the last event of the handler.
            let mut events = Vec::new();
            while !events
                .iter()
                .any(|(event, _)| event == constants::game::TOTAL_PLAYERS)
            {
                events.extend(clients[playing].poll_events().await);
            }
            assert!(
                events
                    .iter()
                    .any(|(event, _)| event == constants::player::SUCCESS_RECONNECT),
                "{events:?}"
            );
            assert!(
                !events
                    .iter()
                    .any(|(event, _)| event == constants::game::RESET),
                "{events:?}"
            );

            // The handler sets the engine clock and decides under one lock: once
            // the clock runs, the answer of the old tab has been dealt with.
            game_ref.lock().unwrap().engine.set_clock_ms(0);
            clients[idle]
                .emit(constants::player::SELECTED_ANSWER, answer(0))
                .await;
            tokio::time::timeout(std::time::Duration::from_secs(5), async {
                while game_ref.lock().unwrap().engine.clock_ms == 0 {
                    tokio::time::sleep(std::time::Duration::from_millis(5)).await;
                }
            })
            .await
            .expect("the late answer reaches the handler");
            assert!(
                game_ref.lock().unwrap().engine.current_answers.is_empty(),
                "the replaced tab still answered"
            );

            io.to(game_id.clone()).emit("test:room", &true).unwrap();
            sockets[idle].emit("test:done", &true).unwrap();
            let mut events = Vec::new();
            while !events.iter().any(|(event, _)| event == "test:done") {
                events.extend(clients[idle].poll_events().await);
            }
            assert_eq!(
                events,
                [
                    (
                        constants::game::RESET.to_owned(),
                        serde_json::json!("errors:game.openedInOtherTab")
                    ),
                    ("test:done".to_owned(), serde_json::json!(true)),
                ]
            );
            clients[playing].poll_events().await;

            // The other tab's automatic request was already on its way.
            clients[idle]
                .emit(
                    constants::player::RECONNECT,
                    serde_json::json!({
                        "gameId": game_id,
                        "playerToken": token,
                        "automatic": true,
                        "previousSocketId": sockets[idle].id.to_string(),
                    }),
                )
                .await;
            let events = clients[idle].poll_events().await;
            assert!(
                events.iter().any(|(event, message)| {
                    event == constants::game::RESET && message == "errors:game.openedInOtherTab"
                }),
                "{events:?}"
            );
            assert_eq!(
                game_ref.lock().unwrap().players[0].id,
                sockets[playing].id.to_string()
            );
        }

        // The first tab has the game back.
        clients[0]
            .emit(constants::player::SELECTED_ANSWER, answer(1))
            .await;
        let mut events = Vec::new();
        while !events
            .iter()
            .any(|(event, _)| event == constants::player::ANSWER_ACK)
        {
            events.extend(clients[0].poll_events().await);
        }
        assert_eq!(
            game_ref.lock().unwrap().engine.current_answers["client-a"]
                .answer_input
                .answer_key,
            Some(1.0),
            "{events:?}"
        );
        server.abort();
    }

    /// Both tabs ask for the game at the same moment, again and again. Whoever has
    /// it in the end was told so last, and only that tab is in the room.
    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn tabs_that_take_the_game_at_the_same_time_leave_one_player_socket() {
        let (clients, io, sockets, server) = PollingSocketClient::connect_many(2).await;
        let quiz = QuizFixture::load().expect("fixture quiz loads");
        let mut registry = GameRegistry::new(&None, quiz.clone()).await;
        registry.quizzes.insert("test-quiz".into(), quiz);
        let (game_id, _, _) = registry
            .create_game(
                "offline-manager".into(),
                Some("test-quiz".into()),
                "manager-client".into(),
                None,
                false,
                serde_json::json!({"enabled": false}),
                None,
            )
            .unwrap();
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        let token = game_ref
            .lock()
            .unwrap()
            .add_player("old-socket".into(), "client-a".into(), "Ada".into(), None)
            .unwrap()
            .player_token
            .unwrap();
        let registry = Arc::new(RwLock::new(registry));
        for socket in &sockets {
            register_reconnect(
                socket,
                HandlerCtx {
                    registry: registry.clone(),
                    io: io.clone(),
                    client_id: "client-a".into(),
                    db_pool: None,
                    session_token: None,
                    satellite_token: None,
                    user_cache: Arc::new(RwLock::new(None)),
                },
            );
        }

        for round in 0..100 {
            let request = serde_json::json!({ "gameId": game_id, "playerToken": token });
            tokio::join!(
                clients[0].emit(constants::player::RECONNECT, request.clone()),
                clients[1].emit(constants::player::RECONNECT, request.clone()),
            );
            // The player count is the last event of the handler.
            let mut events = [Vec::new(), Vec::new()];
            for (client, events) in clients.iter().zip(&mut events) {
                while !events
                    .iter()
                    .any(|(event, _)| event == constants::game::TOTAL_PLAYERS)
                {
                    events.extend(client.poll_events().await);
                }
            }
            io.to(game_id.clone()).emit("test:room", &true).unwrap();
            for ((client, socket), events) in clients.iter().zip(&sockets).zip(&mut events) {
                socket.emit("test:done", &true).unwrap();
                while !events.iter().any(|(event, _)| event == "test:done") {
                    events.extend(client.poll_events().await);
                }
            }

            let playing = game_ref.lock().unwrap().players[0].id.clone();
            for (socket, events) in sockets.iter().zip(&events) {
                let socket_id = socket.id.to_string();
                let plays = socket_id == playing;
                let verdict = events.iter().rev().find(|(event, _)| {
                    event == constants::player::SUCCESS_RECONNECT || event == constants::game::RESET
                });
                assert_eq!(
                    verdict.map(|(event, _)| event.as_str()),
                    Some(if plays {
                        constants::player::SUCCESS_RECONNECT
                    } else {
                        constants::game::RESET
                    }),
                    "round {round}: {events:?}"
                );
                assert_eq!(
                    events.iter().any(|(event, _)| event == "test:room"),
                    plays,
                    "round {round}: {events:?}"
                );
                assert_eq!(
                    registry.read().await.is_socket_indexed(&socket_id),
                    plays,
                    "round {round}"
                );
            }
        }
        server.abort();
    }

    /// "Answered 0" next to "Answer saved" after a reload: the live count only
    /// comes with the next answer, so the state has to carry the current one.
    #[test]
    fn reconnect_into_an_open_question_carries_the_answer_count() {
        let quiz = QuizFixture::load().unwrap();
        let mut game = crate::state::Game::new(
            "game".into(),
            "1234".into(),
            "manager".into(),
            "quiz".into(),
            quiz,
        );
        for name in ["a", "b", "c"] {
            game.add_player(
                format!("socket-{name}"),
                format!("client-{name}"),
                name.into(),
                None,
            )
            .unwrap();
        }
        game.engine.start().unwrap();
        game.engine.show_question(0).unwrap();
        game.engine.open_answers().unwrap();
        game.deadline_instant =
            Some(tokio::time::Instant::now() + std::time::Duration::from_secs(20));
        game.last_manager_status = Some((
            razzoozle_protocol::status::Status::SelectAnswer,
            serde_json::json!({ "question": "One?", "time": 20, "totalPlayer": 3 }),
        ));

        for (answers, client_id) in [(1, "client-a"), (2, "client-b")] {
            game.engine
                .record_answer(client_id, Some(0), None, None)
                .unwrap();
            let (payload, _) =
                build_reconnect_payload(&mut game, "game", "client-a", "socket-a").unwrap();
            assert_eq!(payload.already_answered, Some(true));
            assert_eq!(payload.status["name"], "SELECT_ANSWER");
            assert_eq!(payload.status["data"]["answeredCount"], answers);
        }
    }

    #[tokio::test]
    async fn set_avatar_rejects_every_data_uri_over_the_limit() {
        let (client, io, socket, server) = PollingSocketClient::connect().await;
        let quiz = QuizFixture::load().unwrap();
        let mut registry = GameRegistry::new(&None, quiz.clone()).await;
        registry.quizzes.insert("test-quiz".into(), quiz);
        let (game_id, _, _) = registry
            .create_game(
                "offline-manager".into(),
                Some("test-quiz".into()),
                "manager-client".into(),
                None,
                false,
                serde_json::json!({"enabled": false}),
                None,
            )
            .unwrap();
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        let socket_id = socket.id.to_string();
        game_ref
            .lock()
            .unwrap()
            .add_player(socket_id.clone(), "client-a".into(), "Ada".into(), None)
            .unwrap();
        registry.index_player_socket(socket_id, game_id.clone());
        socket.join(game_id).unwrap();
        register_set_avatar(
            &socket,
            HandlerCtx {
                registry: Arc::new(RwLock::new(registry)),
                io,
                client_id: "client-a".into(),
                db_pool: None,
                session_token: None,
                satellite_token: None,
                user_cache: Arc::new(RwLock::new(None)),
            },
        );

        let limit = crate::state::AVATAR_MAX_CHARS;
        for prefix in ["data:image/svg+xml;utf8,", "data:image/jpeg;base64,"] {
            for (length, accepted) in [(limit, true), (limit + 1, false)] {
                let avatar = format!("{prefix}{}", "A".repeat(length - prefix.len()));
                client
                    .emit(
                        constants::player::SET_AVATAR,
                        serde_json::json!({ "avatar": avatar }),
                    )
                    .await;
                let (event, payload) = client
                    .poll_events()
                    .await
                    .into_iter()
                    .find(|(event, _)| {
                        event == constants::game::ERROR_MESSAGE
                            || event == constants::player::UPDATE_LEADERBOARD
                    })
                    .expect("the player gets an answer");
                if accepted {
                    assert_eq!(event, constants::player::UPDATE_LEADERBOARD, "{prefix}");
                } else {
                    assert_eq!(event, constants::game::ERROR_MESSAGE, "{prefix}");
                    assert_eq!(payload, "errors:avatar.tooLarge");
                }
                let stored = game_ref.lock().unwrap().players[0].avatar.clone();
                assert_eq!(stored.unwrap().len(), limit, "{prefix}");
            }
        }

        server.abort();
    }

    #[tokio::test]
    async fn reconnect_reports_answer_without_low_latency() {
        for mode in [ExperienceMode::Classic, ExperienceMode::PyramidClimb] {
            let (client, io, socket, server) = PollingSocketClient::connect().await;
            let quiz = QuizFixture::load().unwrap();
            let mut registry = GameRegistry::new(&None, quiz.clone()).await;
            registry.quizzes.insert("test-quiz".into(), quiz);
            let (game_id, _, _) = registry
                .create_game(
                    "offline-manager".into(),
                    Some("test-quiz".into()),
                    "manager-client".into(),
                    None,
                    false,
                    serde_json::json!({"enabled": false}),
                    None,
                )
                .unwrap();
            let token = {
                let game_ref = registry.get_game_by_id(&game_id).unwrap();
                let mut game = game_ref.lock().unwrap();
                game.selected_modes.experience_mode = Some(mode);
                let player = game
                    .add_player("old-socket".into(), "client-a".into(), "Ada".into(), None)
                    .unwrap();
                game.engine.start().unwrap();
                game.engine.show_question(0).unwrap();
                game.engine.open_answers().unwrap();
                game.deadline_instant =
                    Some(tokio::time::Instant::now() + std::time::Duration::from_secs(20));
                game.engine
                    .record_answer("client-a", Some(1), None, None)
                    .unwrap();
                game.last_manager_status = Some((
                    razzoozle_protocol::status::Status::SelectAnswer,
                    serde_json::json!({ "question": "Open?" }),
                ));
                player.player_token.unwrap()
            };
            register_reconnect(
                &socket,
                HandlerCtx {
                    registry: Arc::new(RwLock::new(registry)),
                    io,
                    client_id: "client-a".into(),
                    db_pool: None,
                    session_token: None,
                    satellite_token: None,
                    user_cache: Arc::new(RwLock::new(None)),
                },
            );
            client
                .emit(
                    constants::player::RECONNECT,
                    serde_json::json!({ "gameId": game_id, "playerToken": token }),
                )
                .await;
            let (_, payload) = client
                .poll_events()
                .await
                .into_iter()
                .find(|(event, _)| event == constants::player::SUCCESS_RECONNECT)
                .expect("reconnecting player receives their status");
            assert_eq!(payload["status"]["name"], "SELECT_ANSWER");
            assert_eq!(payload["alreadyAnswered"], true, "mode={mode:?}");
            assert_eq!(payload.get("skipped"), None, "mode={mode:?}");

            server.abort();
        }
    }

    #[tokio::test]
    async fn r92a_teamless_child_reconnects_into_the_smaller_starting_team() {
        use crate::socket::test_support::{empty_registry, AbortOnDrop};
        use razzoozle_protocol::status::ScoringMode;
        use serde_json::json;

        let (client, io, socket, server) = PollingSocketClient::connect().await;
        let _server = AbortOnDrop(server);
        let registry = empty_registry().await;
        let (game_id, game_ref) = {
            let mut reg = registry.write().await;
            reg.reload_quizzes(std::collections::HashMap::from([(
                "q".into(),
                QuizFixture::load().unwrap(),
            )]));
            let (id, _, _) = reg
                .create_game(
                    "host".into(),
                    Some("q".into()),
                    "host".into(),
                    None,
                    false,
                    json!(null),
                    None,
                )
                .unwrap();
            let game_ref = reg.get_game_by_id(&id).unwrap();
            (id, game_ref)
        };
        let token = {
            let mut game = game_ref.lock().unwrap();
            let game = &mut *game;
            game.selected_modes.experience_mode = Some(ExperienceMode::PyramidClimb);
            game.starting_teams = [true, true, false, false];
            for (name, team) in [
                ("Ada", None),
                ("Red1", Some("red")),
                ("Red2", Some("red")),
                ("Blue", Some("blue")),
            ] {
                game.add_player(name.into(), name.into(), name.into(), None)
                    .unwrap();
                for players in [&mut game.players, &mut game.engine.players] {
                    let player = players.last_mut().unwrap();
                    player.connected = team.is_some();
                    player.team_id = team.map(str::to_owned);
                }
            }
            game.engine.start().unwrap();
            game.engine.show_question(0).unwrap();
            game.engine.open_answers().unwrap();
            game.players[0].player_token.clone().unwrap()
        };
        register_reconnect(
            &socket,
            crate::socket::HandlerCtx {
                registry,
                io,
                client_id: "Ada".into(),
                db_pool: None,
                session_token: None,
                satellite_token: None,
                user_cache: Arc::new(RwLock::new(None)),
            },
        );
        client
            .emit(
                constants::player::RECONNECT,
                json!({ "gameId": game_id, "playerToken": token }),
            )
            .await;
        let (_, payload) = client
            .poll_events()
            .await
            .into_iter()
            .find(|(event, _)| event == constants::player::SUCCESS_RECONNECT)
            .expect("reconnected child gets their team");
        assert_eq!(payload["player"]["teamId"], "blue");

        let mut game = game_ref.lock().unwrap();
        game.engine
            .record_answer("Ada", Some(1), None, None)
            .unwrap();
        game.engine.reveal(ScoringMode::Accuracy).unwrap();
        let standings = razzoozle_engine::team_vote::compute_team_standings(&game.engine.players);
        assert_eq!(
            standings
                .iter()
                .find(|team| team.team_id == "blue")
                .unwrap()
                .points,
            1100
        );
    }

    /// A lobby snapshot from before teams were named on join holds children
    /// without one. Their phone reconnects and never logs in again.
    #[tokio::test]
    async fn teamless_child_of_an_older_lobby_snapshot_gets_a_team_on_reconnect() {
        use crate::socket::test_support::{empty_registry, AbortOnDrop};
        use crate::state::snapshot::save_snapshot;
        let _config = crate::state::tests::ConfigPathGuard::acquire().unwrap();
        use serde_json::json;

        for mode in [ExperienceMode::FlowerBattle, ExperienceMode::PyramidClimb] {
            let (clients, io, sockets, server) = PollingSocketClient::connect_many(2).await;
            let _server = AbortOnDrop(server);
            let registry = empty_registry().await;
            let (game_id, game_ref) = {
                let mut reg = registry.write().await;
                reg.reload_quizzes(std::collections::HashMap::from([(
                    "q".into(),
                    QuizFixture::load().unwrap(),
                )]));
                let (id, _, _) = reg
                    .create_game(
                        "host".into(),
                        Some("q".into()),
                        "host".into(),
                        None,
                        false,
                        json!(null),
                        None,
                    )
                    .unwrap();
                let game_ref = reg.get_game_by_id(&id).unwrap();
                (id, game_ref)
            };
            let token = {
                let mut game = game_ref.lock().unwrap();
                game.selected_modes.experience_mode = Some(mode);
                game.add_player("old".into(), "Ada".into(), "Ada".into(), None)
                    .unwrap();
                game.players[0].connected = false;
                game.players[0].player_token.clone().unwrap()
            };
            // Boot from the file, as `main` does.
            save_snapshot(&registry).await.unwrap();
            let registry = empty_registry().await;
            let game_ref = {
                let mut reg = registry.write().await;
                reg.load_snapshot().await;
                reg.get_game_by_id(&game_id).expect("restored lobby")
            };
            game_ref.lock().unwrap().manager_socket_id = sockets[1].id.to_string();
            register_reconnect(
                &sockets[0],
                crate::socket::HandlerCtx {
                    registry,
                    io,
                    client_id: "Ada".into(),
                    db_pool: None,
                    session_token: None,
                    satellite_token: None,
                    user_cache: Arc::new(RwLock::new(None)),
                },
            );
            clients[0]
                .emit(
                    constants::player::RECONNECT,
                    json!({ "gameId": game_id, "playerToken": token }),
                )
                .await;
            let (_, payload) = clients[0]
                .poll_events()
                .await
                .into_iter()
                .find(|(event, _)| event == constants::player::SUCCESS_RECONNECT)
                .expect("reconnected child");
            assert_eq!(payload["player"]["teamId"], "red", "{mode:?}");
            assert_eq!(payload["status"]["data"]["teamId"], "red", "{mode:?}");
            // The host moves the card to the new socket first, then fills it.
            let mut host = Vec::new();
            while !host
                .iter()
                .any(|(event, _)| event == constants::manager::NEW_PLAYER)
            {
                host.extend(clients[1].poll_events().await);
            }
            let at = |name| host.iter().position(|(event, _)| event == name);
            let back = at(constants::manager::PLAYER_RECONNECTED).expect("reconnect notice");
            let update = at(constants::manager::NEW_PLAYER).unwrap();
            assert!(back < update, "{host:?}");
            assert_eq!(host[update].1["id"], sockets[0].id.to_string());
            assert_eq!(host[update].1["teamId"], "red");
            let game = game_ref.lock().unwrap();
            assert_eq!(game.engine.players[0].team_id.as_deref(), Some("red"));
        }
    }

    #[test]
    fn restart_keeps_each_flower_vote_once_and_replays_only_the_players_choice() {
        use crate::state::snapshot::{game_from_snapshot, game_to_snapshot};
        use razzoozle_engine::flower_battle::{VoteChoice, VoteState, VotingResult};
        use razzoozle_protocol::experience::PowerupOffer;

        let mut game = crate::state::Game::new(
            "game".into(),
            "1234".into(),
            "host".into(),
            "quiz".into(),
            QuizFixture::load().unwrap(),
        );
        game.selected_modes.experience_mode = Some(ExperienceMode::FlowerBattle);
        for name in ["Ada", "Ben"] {
            game.add_player(name.into(), name.into(), name.into(), None)
                .unwrap();
            game.players.last_mut().unwrap().team_id = Some("red".into());
        }
        let paused_at = crate::state::get_now_ms() as i64 - 30_000;
        let deadline = paused_at + 3200;
        game.engine.phase = GamePhase::ShowResult;
        game.paused_at_ms = Some(paused_at);
        game.flower_battle_offers.insert(
            ("game".into(), "red".into(), 0),
            PowerupOffer {
                id: "offer".into(),
                offer_type: "sunbeam,acid_rain,fertilizer".into(),
                expires_at: deadline,
            },
        );
        game.flower_battle_previous_attacker
            .insert("green".into(), Some("red".into()));
        let mut powerup = VoteState::new_powerup(
            deadline,
            42,
            vec!["sunbeam".into(), "acid_rain".into(), "fertilizer".into()],
            "red",
        );
        powerup.offer_id = "offer".into();
        powerup
            .vote("Ada", VoteChoice::PowerupOption(1), paused_at)
            .unwrap();
        game.flower_battle_votes.insert("red".into(), powerup);

        let choice = |game: &mut crate::state::Game, name: &str| {
            let (payload, _) = build_reconnect_payload(game, "game", name, name).unwrap();
            serde_json::to_value(payload).unwrap()["flowerBattleVote"].clone()
        };
        let mut snapshot = game_to_snapshot(&game);
        let mut restored = game_from_snapshot(&snapshot).unwrap();
        let offer = open_offer_for_reconnect("game", &restored, &restored.players[1])
            .expect("Ben can still vote");
        assert_eq!(
            offer.offer.expires_at,
            restored.flower_battle_votes["red"].deadline_ms
        );
        assert_eq!(
            offer.offer.expires_at - restored.last_activity_ms as i64,
            3200
        );
        assert_eq!(
            choice(&mut restored, "Ada"),
            serde_json::json!({"powerup":"acid_rain"})
        );
        assert!(choice(&mut restored, "Ben").is_null());
        let vote = restored.flower_battle_votes.get_mut("red").unwrap();
        assert_eq!(vote.votes.len(), 1);
        assert_eq!(vote.seed, 42);
        assert!(matches!(
            vote.evaluate_at(vote.deadline_ms),
            VotingResult::PowerupSelected {
                option_index: 1,
                ..
            }
        ));
        snapshot
            .as_object_mut()
            .unwrap()
            .remove("flowerBattleVotes");
        assert!(game_from_snapshot(&snapshot)
            .unwrap()
            .flower_battle_votes
            .is_empty());

        game.engine.phase = GamePhase::SelectAnswer;
        game.paused_at_ms = None;
        let now = crate::state::get_now_ms() as i64;
        let mut target = VoteState::new_target(
            now + 4000,
            43,
            vec!["blue".into(), "green".into()],
            "red",
            game.flower_battle_previous_attacker.clone(),
            "acid_rain",
        );
        target.offer_id = "offer".into();
        target
            .vote("Ada", VoteChoice::TargetTeam("blue".into()), now)
            .unwrap();
        game.flower_battle_votes.insert("red".into(), target);
        let mut restored = game_from_snapshot(&game_to_snapshot(&game)).unwrap();
        assert_eq!(
            choice(&mut restored, "Ada"),
            serde_json::json!({"targetTeam":"blue"})
        );
        let target = open_target_vote_for_reconnect("game", &restored, &restored.players[1])
            .unwrap()
            .target_vote
            .unwrap();
        assert!(target.candidates[0].selectable);
        assert!(!target.candidates[1].selectable);
        let vote = restored.flower_battle_votes.get_mut("red").unwrap();
        assert_eq!(vote.votes.len(), 1);
        assert_eq!(vote.offer_id, "offer");
        assert_eq!(
            vote.evaluate_at(vote.deadline_ms),
            VotingResult::TargetSelected {
                team_id: "blue".into(),
                option_id: "acid_rain".into(),
            }
        );
        assert!(matches!(
            vote.evaluate_at(vote.deadline_ms),
            VotingResult::AlreadyResolved(_)
        ));
    }

    /// A child who reloads during a Flower Battle vote gets the offer of their
    /// own team again, as long as their vote can still count.
    #[tokio::test]
    async fn reconnect_repeats_the_open_power_up_offer() {
        use razzoozle_engine::flower_battle::{VoteChoice, VoteState};
        use razzoozle_protocol::experience::PowerupOffer;

        let (client, io, socket, server) = PollingSocketClient::connect().await;
        let quiz = QuizFixture::load().unwrap();
        let mut registry = GameRegistry::new(&None, quiz.clone()).await;
        registry.quizzes.insert("test-quiz".into(), quiz);
        let (game_id, _, _) = registry
            .create_game(
                "offline-manager".into(),
                Some("test-quiz".into()),
                "manager-client".into(),
                None,
                false,
                serde_json::json!({"enabled": false}),
                None,
            )
            .unwrap();
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        let expires_at = crate::state::get_now_ms() as i64 + 60_000;
        let token = {
            let mut game = game_ref.lock().unwrap();
            game.selected_modes.experience_mode = Some(ExperienceMode::FlowerBattle);
            let player = game
                .add_player("old-socket".into(), "client-a".into(), "Ada".into(), None)
                .unwrap();
            game.players[0].team_id = Some("red".into());
            game.engine.players[0].team_id = Some("red".into());
            game.engine.phase = GamePhase::ShowResult;
            for (team, question) in [("red", 0), ("red", 1), ("blue", 1)] {
                game.flower_battle_offers.insert(
                    (game_id.clone(), team.into(), question),
                    PowerupOffer {
                        id: format!("{team}-{question}"),
                        offer_type: "fertilizer,sunbeam,acid_rain".into(),
                        expires_at,
                    },
                );
                game.flower_battle_votes.insert(
                    team.into(),
                    VoteState::new_powerup(expires_at, 1, vec!["fertilizer".into()], team),
                );
            }
            player.player_token.unwrap()
        };
        register_reconnect(
            &socket,
            HandlerCtx {
                registry: Arc::new(RwLock::new(registry)),
                io,
                client_id: "client-a".into(),
                db_pool: None,
                session_token: None,
                satellite_token: None,
                user_cache: Arc::new(RwLock::new(None)),
            },
        );
        // Names of the state events and the offer ids, in wire order.
        let reconnect = || async {
            client
                .emit(
                    constants::player::RECONNECT,
                    serde_json::json!({ "gameId": game_id, "playerToken": token }),
                )
                .await;
            let mut events = Vec::new();
            while !events
                .iter()
                .any(|(event, _)| event == constants::game::TOTAL_PLAYERS)
            {
                events.extend(client.poll_events().await);
            }
            events
                .into_iter()
                .filter_map(|(event, payload)| match event.as_str() {
                    constants::player::SUCCESS_RECONNECT => Some("state".to_string()),
                    constants::flower_battle::POWERUP_OFFERED => {
                        assert_eq!(payload["teamId"], "red");
                        payload["offer"]["id"].as_str().map(str::to_string)
                    }
                    _ => None,
                })
                .collect::<Vec<_>>()
        };
        let set_deadline = |deadline_ms: i64| {
            let mut game = game_ref.lock().unwrap();
            game.flower_battle_votes.get_mut("red").unwrap().deadline_ms = deadline_ms;
        };

        assert_eq!(reconnect().await, ["state", "red-1"]);

        set_deadline(1);
        assert_eq!(reconnect().await, ["state"], "window over");
        set_deadline(expires_at);

        game_ref.lock().unwrap().engine.phase = GamePhase::SelectAnswer;
        assert_eq!(reconnect().await, ["state"], "next question open");
        {
            // Sent, but the answers are not open yet.
            let mut game = game_ref.lock().unwrap();
            game.engine.phase = GamePhase::ShowQuestion;
            game.last_manager_status = Some((
                razzoozle_protocol::status::Status::ShowQuestion,
                serde_json::json!({ "question": "Next?" }),
            ));
        }
        assert_eq!(reconnect().await, ["state"], "next question shown");
        {
            let mut game = game_ref.lock().unwrap();
            game.engine.phase = GamePhase::ShowResult;
            game.last_manager_status = None;
        }

        game_ref
            .lock()
            .unwrap()
            .flower_battle_votes
            .get_mut("red")
            .unwrap()
            .vote("client-a", VoteChoice::PowerupOption(0), 1)
            .unwrap();
        assert_eq!(reconnect().await, ["state"], "already voted");

        server.abort();
    }

    /// A child who signs in while a question is open gets that question, not the
    /// lobby. The page then asks for the state once more on the same socket; the
    /// host must not be told about a reconnect that never happened.
    #[tokio::test]
    async fn login_delivers_the_running_game_instead_of_its_lobby() {
        for running in [false, true] {
            let (clients, io, sockets, server) = PollingSocketClient::connect_many(2).await;
            let quiz = QuizFixture::load().unwrap();
            let mut registry = GameRegistry::new(&None, quiz.clone()).await;
            registry.quizzes.insert("test-quiz".into(), quiz);
            let (game_id, _, _) = registry
                .create_game(
                    sockets[1].id.to_string(),
                    Some("test-quiz".into()),
                    "manager-client".into(),
                    None,
                    false,
                    serde_json::json!({"enabled": false}),
                    None,
                )
                .unwrap();
            let game_ref = registry.get_game_by_id(&game_id).unwrap();
            if running {
                {
                    let mut game = game_ref.lock().unwrap();
                    game.add_player("ben-socket".into(), "client-b".into(), "Ben".into(), None)
                        .unwrap();
                    game.engine.start().unwrap();
                    game.engine.show_question(0).unwrap();
                    game.engine.open_answers().unwrap();
                    game.deadline_instant =
                        Some(tokio::time::Instant::now() + std::time::Duration::from_secs(20));
                }
                let opened: GameStatus = serde_json::from_value(serde_json::json!({
                    "name": "SELECT_ANSWER",
                    "data": { "question": "Open?", "time": 20, "totalPlayer": 0 }
                }))
                .unwrap();
                status_emit::broadcast_status(&io, &game_ref, &game_id, &opened);
            }
            crate::socket::player::register(
                &sockets[0],
                HandlerCtx {
                    registry: Arc::new(RwLock::new(registry)),
                    io: io.clone(),
                    client_id: "client-a".into(),
                    db_pool: None,
                    session_token: None,
                    satellite_token: None,
                    user_cache: Arc::new(RwLock::new(None)),
                },
            );
            // Both handlers send the player count last.
            let answer = || async {
                let mut events = Vec::new();
                while !events
                    .iter()
                    .any(|(event, _)| event == constants::game::TOTAL_PLAYERS)
                {
                    events.extend(clients[0].poll_events().await);
                }
                events
            };
            let payload = |events: &[(String, serde_json::Value)], name: &str| {
                events
                    .iter()
                    .find(|(event, _)| event == name)
                    .map(|(_, payload)| payload.clone())
            };

            clients[0]
                .emit(
                    constants::player::LOGIN,
                    serde_json::json!({ "gameId": game_id, "data": { "username": "Alice" } }),
                )
                .await;
            let events = answer().await;
            let joined = payload(&events, constants::game::SUCCESS_JOIN).expect("joined");
            let lobby = payload(&events, constants::game::STATUS);
            let state = payload(&events, constants::player::SUCCESS_RECONNECT);
            if running {
                assert_eq!(lobby, None, "{events:?}");
                let state = state.expect("state of the running game");
                assert_eq!(state["status"]["name"], "SELECT_ANSWER");
                assert_eq!(state["status"]["data"]["question"], "Open?");
                assert_eq!(state["alreadyAnswered"], false);
            } else {
                assert_eq!(state, None, "{events:?}");
                assert_eq!(lobby.unwrap()["data"]["text"], "game:waitingForPlayers");
            }

            clients[0]
                .emit(
                    constants::player::RECONNECT,
                    serde_json::json!({ "gameId": game_id, "playerToken": joined["playerToken"] }),
                )
                .await;
            let events = answer().await;
            assert!(
                payload(&events, constants::player::SUCCESS_RECONNECT).is_some(),
                "{events:?}"
            );
            sockets[1].emit("test:done", &true).unwrap();
            let mut host_events = Vec::new();
            while payload(&host_events, "test:done").is_none() {
                host_events.extend(clients[1].poll_events().await);
            }
            assert!(payload(&host_events, constants::manager::NEW_PLAYER).is_some());
            assert_eq!(
                payload(&host_events, constants::manager::PLAYER_RECONNECTED),
                None
            );

            server.abort();
        }
    }

    #[tokio::test]
    async fn w0_private_finale_live_and_reconnect() {
        use crate::state::snapshot::{game_from_snapshot, game_to_snapshot};
        use razzoozle_protocol::game::EndScreen;
        let (_, io) = socketioxide::SocketIo::builder().build_layer();
        io.ns("/", |_socket: SocketRef| {});
        for (screen, size) in [
            (EndScreen::Full, 6),
            (EndScreen::Top3, 3),
            (EndScreen::Private, 1),
        ] {
            let mut game = crate::state::Game::new(
                "g".into(),
                "123456".into(),
                "host".into(),
                "wintertiere".into(),
                QuizFixture::load().unwrap(),
            );
            game.selected_modes.end_screen = Some(screen);
            for i in 0..7 {
                let id = format!("p{i}");
                game.add_player(id.clone(), id.clone(), id, None).unwrap();
                game.players[i].points = 100 - i as i32;
                game.players[i].is_bot = Some(i == 6);
                game.engine.players[i] = game.players[i].clone();
            }
            game.engine.recap_stats.insert(
                "p4".into(),
                RecapStat {
                    username: "p4".into(),
                    answered: 1,
                    correct: 1,
                    ..Default::default()
                },
            );
            let game = Arc::new(Mutex::new(game));
            crate::socket::lifecycle::finish_and_broadcast(&io, &game, "g", None).await;
            let mut snap = game_to_snapshot(&game.lock().unwrap());
            snap["lastManagerStatus"]["data"]
                .as_object_mut()
                .unwrap()
                .remove("quizId");
            for (visible, allowed) in [(true, true), (true, false), (false, false)] {
                snap["studyQuizVisible"] = visible.into();
                snap["studyAllowed"] = allowed.into();
                let mut restored = game_from_snapshot(&snap).unwrap();
                restored.players[4].connected = true;
                assert_eq!(
                    restored.manager_reconnect_status().1["quizId"],
                    "wintertiere"
                );
                assert!(restored.display_join_status().1.get("quizId").is_none());
                let (payload, transition) =
                    build_reconnect_payload(&mut restored, "g", "p4", "p4").unwrap();
                let data = &payload.status["data"];
                assert_eq!(data["playerCount"], 6);
                assert_eq!(data["top"].as_array().unwrap().len(), size);
                if screen == EndScreen::Private {
                    assert!(data.get("rank").is_none());
                    assert!(data["recap"]["myRecap"].get("rank").is_none());
                    assert_eq!(data["top"][0]["username"], "p4");
                    let projection = transition.unwrap().results_projection.unwrap();
                    assert_eq!(projection.player_rank, None);
                    assert!(projection.display_results.is_empty());
                } else {
                    assert_eq!(data["rank"], 5);
                    assert_eq!(data["recap"]["myRecap"]["rank"], 5);
                }
                assert_eq!(
                    data.get("quizId").and_then(|v| v.as_str()),
                    allowed.then_some("wintertiere")
                );
                assert_eq!(data["studyAllowed"], allowed);
                let mut again = game_from_snapshot(&game_to_snapshot(&restored)).unwrap();
                again.players[4].connected = true;
                assert_eq!(
                    build_reconnect_payload(&mut again, "g", "p4", "p4")
                        .unwrap()
                        .0
                        .status,
                    payload.status
                );
            }
        }
    }

    #[tokio::test]
    async fn finished_player_reconnect_wire_is_personalized_and_replays_safe_terminal() {
        for mode in [
            ExperienceMode::Classic,
            ExperienceMode::FlowerBattle,
            ExperienceMode::PyramidClimb,
            ExperienceMode::DeepSeaEscape,
        ] {
            let (client, io, socket, server) = PollingSocketClient::connect().await;
            let quiz = QuizFixture::load().expect("fixture quiz loads");
            let mut registry = GameRegistry::new(&None, quiz.clone()).await;
            let mut quizzes = std::collections::HashMap::new();
            quizzes.insert("test-quiz".to_string(), quiz);
            registry.reload_quizzes(quizzes);
            let (game_id, _invite_code, _host_token) = registry
                .create_game(
                    "offline-manager".into(),
                    Some("test-quiz".into()),
                    "manager-client".into(),
                    None,
                    false,
                    serde_json::json!({"enabled": false, "clockSync": true}),
                    None,
                )
                .unwrap();
            let game_ref = registry.get_game_by_id(&game_id).unwrap();
            let team_mode = matches!(
                mode,
                ExperienceMode::FlowerBattle | ExperienceMode::PyramidClimb
            );
            let (finished, alice_token) = {
                let mut game = game_ref.lock().unwrap();
                game.selected_modes.experience_mode = Some(mode);
                game.engine.phase = GamePhase::Finished;
                game.finish_broadcast_done = true;
                game.add_player(
                    "old-bob-socket".into(),
                    "client-bob".into(),
                    "Bob".into(),
                    None,
                )
                .unwrap();
                game.add_player(
                    "old-alice-socket".into(),
                    "client-alice".into(),
                    "Alice".into(),
                    None,
                )
                .unwrap();
                for player in &mut game.players {
                    player.points = if player.client_id == "client-bob" {
                        200
                    } else {
                        100
                    };
                    player.team_id = team_mode.then(|| {
                        if player.client_id == "client-bob" {
                            "red".to_string()
                        } else {
                            "blue".to_string()
                        }
                    });
                }
                for player in &mut game.engine.players {
                    player.points = if player.client_id == "client-bob" {
                        200
                    } else {
                        100
                    };
                    player.team_id = team_mode.then(|| {
                        if player.client_id == "client-bob" {
                            "red".to_string()
                        } else {
                            "blue".to_string()
                        }
                    });
                }
                game.players[1].connected = false;
                game.engine.players[1].connected = false;
                game.engine.recap_stats.insert(
                    "client-alice".into(),
                    RecapStat {
                        username: "Alice".into(),
                        correct: 2,
                        wrong: 1,
                        partial: 1,
                        answered: 4,
                        peak_streak: 2,
                        ..Default::default()
                    },
                );
                (
                    FinishedData {
                        player_count: None,
                        quiz_id: None,
                        study_allowed: None,
                        subject: "Manager-only subject".into(),
                        top: game.engine.players.clone(),
                        rank: None,
                        team_standings: team_mode.then(|| {
                            vec![TeamStanding {
                                team_id: "red".into(),
                                points: 200,
                                player_count: 1,
                                ..TeamStanding::default()
                            }]
                        }),
                        recap: Some(serde_json::json!({
                            "superlatives": [{ "key": "manager-only" }]
                        })),
                        auto_mode: Some(true),
                        end_screen: None,
                    },
                    game.players[1].player_token.clone().unwrap(),
                )
            };
            status_emit::send_status_to_manager(
                &io,
                &game_ref,
                &game_id,
                &GameStatus::Finished(finished),
            );
            let revision_before_reconnect = game_ref
                .lock()
                .unwrap()
                .experience_revision
                .load(std::sync::atomic::Ordering::Relaxed);
            let registry = Arc::new(RwLock::new(registry));
            register_reconnect(
                &socket,
                HandlerCtx {
                    registry,
                    io: io.clone(),
                    client_id: "client-alice".into(),
                    db_pool: None,
                    session_token: None,
                    satellite_token: None,
                    user_cache: Arc::new(RwLock::new(None)),
                },
            );

            client
                .emit(
                    constants::player::RECONNECT,
                    serde_json::json!({
                        "gameId": game_id,
                        "playerToken": alice_token,
                    }),
                )
                .await;
            let events = client.poll_events().await;
            let success = events
                .iter()
                .find(|(event, _)| event == constants::player::SUCCESS_RECONNECT)
                .map(|(_, payload)| payload)
                .unwrap_or_else(|| panic!("player:successReconnect wire event: {events:?}"));
            assert_eq!(success["status"]["name"], "FINISHED", "mode={mode:?}");
            assert_eq!(success["status"]["data"]["rank"], 2, "mode={mode:?}");
            assert_eq!(
                success["status"]["data"]["top"][1],
                serde_json::json!({ "id": "2", "username": "Alice", "points": 100 })
            );
            assert!(
                success["status"]["data"].get("autoMode").is_none(),
                "mode={mode:?}: {success}"
            );
            assert_eq!(
                success["status"]["data"]["recap"]["myRecap"]["correct"], 2,
                "mode={mode:?}: reconnect must carry own recap: {success}"
            );
            assert_eq!(success["status"]["data"]["recap"]["myRecap"]["partial"], 1);
            assert!(
                success["status"]["data"]["recap"]
                    .get("superlatives")
                    .is_none(),
                "mode={mode:?}: reconnect leaked manager recap: {success}"
            );

            let terminal = events
                .iter()
                .find(|(event, payload)| {
                    event == constants::experience::TRANSITION
                        && payload["phase"] == "game_complete"
                })
                .map(|(_, payload)| payload)
                .expect("direct reconnect game:experience terminal transition");
            assert_eq!(terminal["terminalView"], "final_results");
            assert_eq!(terminal["resultsProjection"]["playerRank"], 2);
            assert_eq!(
                terminal["resultsProjection"]["displayResults"]
                    .as_array()
                    .unwrap()
                    .len(),
                if mode == ExperienceMode::Classic {
                    0
                } else {
                    2
                }
            );
            assert_eq!(terminal["revision"], revision_before_reconnect);
            let wire = terminal.to_string();
            for forbidden in ["subject", "top", "recap", "autoMode", "endScreen"] {
                assert!(
                    !wire.contains(&format!("\"{forbidden}\"")),
                    "mode={mode:?}: terminal transition leaked {forbidden}: {terminal}"
                );
            }

            server.abort();
        }
    }

    /// A player who left the lobby keeps the socket and possibly the old view.
    /// Every player:reconnect must then be answered with a RESET, never silence.
    #[tokio::test]
    async fn reconnect_after_lobby_removal_is_answered_with_reset() {
        let (client, io, socket, server) = PollingSocketClient::connect().await;
        let quiz = QuizFixture::load().expect("fixture quiz loads");
        let mut registry = GameRegistry::new(&None, quiz.clone()).await;
        registry.reload_quizzes(std::collections::HashMap::from([(
            "test-quiz".to_string(),
            quiz,
        )]));
        let (game_id, _, _) = registry
            .create_game(
                "offline-manager".into(),
                Some("test-quiz".into()),
                "manager-client".into(),
                None,
                false,
                serde_json::json!({"enabled": false, "clockSync": true}),
                None,
            )
            .unwrap();
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        let token = game_ref
            .lock()
            .unwrap()
            .add_player(
                socket.id.to_string(),
                "client-alice".into(),
                "Alice".into(),
                None,
            )
            .unwrap()
            .player_token;
        registry.index_player_socket(socket.id.to_string(), game_id.clone());
        socket.join(game_id.clone()).unwrap();
        let ctx = HandlerCtx {
            registry: Arc::new(RwLock::new(registry)),
            io: io.clone(),
            client_id: "client-alice".into(),
            db_pool: None,
            session_token: None,
            satellite_token: None,
            user_cache: Arc::new(RwLock::new(None)),
        };
        register_leave(&socket, ctx.clone());
        register_reconnect(&socket, ctx);

        client
            .emit(
                constants::player::LEAVE,
                serde_json::json!({ "gameId": game_id }),
            )
            .await;
        assert_eq!(
            client.poll_events().await,
            vec![(constants::game::TOTAL_PLAYERS.into(), serde_json::json!(0))]
        );
        assert!(game_ref.lock().unwrap().players.is_empty());

        for (payload, expected) in [
            (
                serde_json::json!({ "gameId": game_id, "playerToken": token }),
                "errors:game.playerNotFound",
            ),
            (
                serde_json::json!({ "gameId": game_id }),
                "errors:game.playerNotFound",
            ),
            (serde_json::json!({}), "errors:game.notFound"),
        ] {
            client.emit(constants::player::RECONNECT, payload).await;
            assert_eq!(
                client.poll_events().await,
                vec![(constants::game::RESET.into(), serde_json::json!(expected))]
            );
        }
        server.abort();
    }

    /// Login, leave, reconnect and disconnect of one socket must run in arrival
    /// order even when an earlier one is still busy. A gate at the head of the
    /// queue stands in for the busy one, so the test does not depend on timing.
    #[tokio::test]
    async fn roster_operations_of_one_socket_run_in_arrival_order() {
        let (client, io, socket, server) = PollingSocketClient::connect().await;
        let quiz = QuizFixture::load().expect("fixture quiz loads");
        let mut registry = GameRegistry::new(&None, quiz.clone()).await;
        registry.reload_quizzes(std::collections::HashMap::from([(
            "test-quiz".to_string(),
            quiz,
        )]));
        let (game_id, _, _) = registry
            .create_game(
                "offline-manager".into(),
                Some("test-quiz".into()),
                "manager-client".into(),
                None,
                false,
                serde_json::json!({"enabled": false, "clockSync": true}),
                None,
            )
            .unwrap();
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        let token = game_ref
            .lock()
            .unwrap()
            .add_player(
                socket.id.to_string(),
                "client-alice".into(),
                "Alice".into(),
                None,
            )
            .unwrap()
            .player_token;
        registry.index_player_socket(socket.id.to_string(), game_id.clone());
        socket.join(game_id.clone()).unwrap();
        let ctx = HandlerCtx {
            registry: Arc::new(RwLock::new(registry)),
            io: io.clone(),
            client_id: "client-alice".into(),
            db_pool: None,
            session_token: None,
            satellite_token: None,
            user_cache: Arc::new(RwLock::new(None)),
        };
        crate::socket::player::register(&socket, ctx.clone());
        crate::socket::game::register(&socket, ctx);
        // Its reply proves that every event sent before it was dispatched.
        socket.on("test:ping", |socket: SocketRef| {
            socket.emit("test:pong", &true).ok();
        });
        let pong = vec![("test:pong".to_string(), serde_json::json!(true))];
        let ops = SocketOps::of(&socket);
        let close_gate = || {
            let gate = Arc::new(tokio::sync::Notify::new());
            let wait = gate.clone();
            ops.spawn(async move { wait.notified().await });
            gate
        };

        // Back and forward in quick succession: the leave removes the player, so
        // the reconnect right behind it must be refused.
        let gate = close_gate();
        client
            .emit(
                constants::player::LEAVE,
                serde_json::json!({ "gameId": game_id }),
            )
            .await;
        client
            .emit(
                constants::player::RECONNECT,
                serde_json::json!({ "gameId": game_id, "playerToken": token }),
            )
            .await;
        client.emit("test:ping", serde_json::json!({})).await;
        assert_eq!(client.poll_events().await, pong);
        assert_eq!(game_ref.lock().unwrap().players.len(), 1);
        gate.notify_one();
        let mut events = Vec::new();
        while events.len() < 2 {
            events.extend(client.poll_events().await);
        }
        assert_eq!(
            events,
            vec![
                (constants::game::TOTAL_PLAYERS.into(), serde_json::json!(0)),
                (
                    constants::game::RESET.into(),
                    serde_json::json!("errors:game.playerNotFound")
                ),
            ]
        );
        assert!(game_ref.lock().unwrap().players.is_empty());

        // A disconnect during a login must not leave a player marked connected.
        let gate = close_gate();
        client
            .emit(
                constants::player::LOGIN,
                serde_json::json!({ "gameId": game_id, "data": { "username": "Alice" } }),
            )
            .await;
        client.emit("test:ping", serde_json::json!({})).await;
        assert_eq!(client.poll_events().await, pong);
        assert!(game_ref.lock().unwrap().players.is_empty());
        socket.clone().disconnect().unwrap();
        gate.notify_one();
        let (done_tx, done_rx) = tokio::sync::oneshot::channel();
        ops.spawn(async move {
            done_tx.send(()).ok();
        });
        done_rx.await.unwrap();
        {
            let game = game_ref.lock().unwrap();
            assert_eq!(game.players.len(), 1);
            assert!(!game.players[0].connected);
        }
        server.abort();
    }

    #[tokio::test]
    async fn private_finale_has_no_rank() {
        use crate::state::snapshot::{game_from_snapshot, game_to_snapshot};
        use razzoozle_protocol::game::EndScreen;

        let assert_no_rank_wire = |status: &serde_json::Value,
                                   terminal: &serde_json::Value,
                                   mode: ExperienceMode,
                                   phase_label: &str| {
            assert_eq!(status["name"], "FINISHED", "{phase_label} {mode:?}");
            let data = status["data"]
                .as_object()
                .unwrap_or_else(|| panic!("{phase_label} {mode:?} status data: {status}"));
            assert!(
                !data.contains_key("rank"),
                "{phase_label} {mode:?} leaked data.rank: {status}"
            );
            assert_eq!(data["endScreen"], "private");
            assert_eq!(data["top"].as_array().unwrap().len(), 1);
            assert_eq!(data["top"][0]["username"], "Bob");
            let my_recap = data["recap"]["myRecap"]
                .as_object()
                .unwrap_or_else(|| panic!("{phase_label} {mode:?} missing myRecap: {status}"));
            assert!(
                !my_recap.contains_key("rank"),
                "{phase_label} {mode:?} leaked myRecap.rank: {status}"
            );
            assert_eq!(my_recap["correct"], 1);
            assert_eq!(
                my_recap["achievements"],
                serde_json::json!(["first_correct"])
            );

            let projection = terminal["resultsProjection"]
                .as_object()
                .unwrap_or_else(|| panic!("{phase_label} {mode:?} projection: {terminal}"));
            assert!(
                !projection.contains_key("playerRank"),
                "{phase_label} {mode:?} leaked playerRank: {terminal}"
            );
            assert_eq!(
                projection["displayResults"],
                serde_json::json!([]),
                "{phase_label} {mode:?} leaked displayResults: {terminal}"
            );
            assert!(
                !projection.contains_key("teamStandings"),
                "{phase_label} {mode:?} leaked teamStandings: {terminal}"
            );
            assert!(
                !projection.contains_key("winnerTeamIds"),
                "{phase_label} {mode:?} leaked winnerTeamIds: {terminal}"
            );
        };

        for mode in [
            ExperienceMode::Classic,
            ExperienceMode::FlowerBattle,
            ExperienceMode::PyramidClimb,
            ExperienceMode::DeepSeaEscape,
        ] {
            let (clients, io, sockets, server) = PollingSocketClient::connect_many(3).await;
            let quiz = QuizFixture::load().expect("fixture quiz loads");
            let mut registry = GameRegistry::new(&None, quiz.clone()).await;
            registry.quizzes.insert("test-quiz".into(), quiz);
            let (game_id, _invite_code, _host_token) = registry
                .create_game(
                    sockets[0].id.to_string(),
                    Some("test-quiz".into()),
                    "manager-client".into(),
                    None,
                    false,
                    serde_json::json!({"enabled": false, "clockSync": true}),
                    None,
                )
                .unwrap();
            let game_ref = registry.get_game_by_id(&game_id).unwrap();
            let assert_no_mode_rank_events =
                |events: &[(String, serde_json::Value)],
                 mode: ExperienceMode,
                 phase_label: &str| {
                    for (event, payload) in events {
                        assert_ne!(
                            event,
                            constants::game::TEAM_STANDING,
                            "{phase_label} {mode:?} leaked teamStanding: {payload}"
                        );
                        assert_ne!(
                            event,
                            constants::flower_battle::PLAYER_STATUS,
                            "{phase_label} {mode:?} leaked flowerBattle:playerStatus: {payload}"
                        );
                        assert_ne!(
                            event,
                            constants::flower_battle::GAME_COMPLETED,
                            "{phase_label} {mode:?} leaked flowerBattle:gameCompleted: {payload}"
                        );
                        assert_ne!(
                            event,
                            constants::flower_battle::SNAPSHOT,
                            "{phase_label} {mode:?} leaked flowerBattle:snapshot: {payload}"
                        );
                        if event == constants::player::SUCCESS_RECONNECT {
                            let obj = payload.as_object().unwrap();
                            for forbidden in [
                                "deepSeaPlayerStatus",
                                "pyramidPlayerStatus",
                                "flowerBattlePlayerStatus",
                                "flowerBattleVote",
                            ] {
                                assert!(
                                    !obj.contains_key(forbidden),
                                    "{phase_label} {mode:?} leaked {forbidden} on reconnect: {payload}"
                                );
                            }
                        }
                    }
                };

            async fn poll_reconnect_bundle(
                client: &crate::socket::status_emit::tests::PollingSocketClient,
            ) -> Vec<(String, serde_json::Value)> {
                let mut events = Vec::new();
                loop {
                    let batch = client.poll_events().await;
                    let done = batch
                        .iter()
                        .any(|(event, _)| event == constants::game::TOTAL_PLAYERS);
                    events.extend(batch);
                    if done {
                        break events;
                    }
                }
            }

            let team_mode = matches!(
                mode,
                ExperienceMode::FlowerBattle | ExperienceMode::PyramidClimb
            );
            sockets[0].join(game_id.clone()).unwrap();
            sockets[0].join(format!("display:{game_id}")).unwrap();
            sockets[1].join(game_id.clone()).unwrap();
            let bob_token = {
                let mut game = game_ref.lock().unwrap();
                game.selected_modes.experience_mode = Some(mode);
                game.selected_modes.end_screen = Some(EndScreen::Private);
                game.selected_modes.team_mode = team_mode.then_some(true);
                if mode == ExperienceMode::FlowerBattle {
                    game.flower_battle_effects.set_stage("red", 5);
                    game.flower_battle_effects.set_stage("blue", 3);
                }
                let alice = game
                    .add_player(
                        sockets[2].id.to_string(),
                        "client-alice".into(),
                        "Alice".into(),
                        None,
                    )
                    .unwrap();
                let bob = game
                    .add_player(
                        sockets[1].id.to_string(),
                        "client-bob".into(),
                        "Bob".into(),
                        None,
                    )
                    .unwrap();
                for (cid, name, pts, team) in [
                    ("client-alice", "Alice", 300, "red"),
                    ("client-bob", "Bob", 200, "blue"),
                ] {
                    for p in &mut game.players {
                        if p.client_id == cid {
                            p.points = pts;
                            p.team_id = team_mode.then_some(team.into());
                        }
                    }
                    for p in &mut game.engine.players {
                        if p.client_id == cid {
                            p.points = pts;
                            p.team_id = team_mode.then_some(team.into());
                        }
                    }
                    game.engine.recap_stats.insert(
                        cid.into(),
                        RecapStat {
                            username: name.into(),
                            answered: 1,
                            correct: 1,
                            achievement_ids: vec!["first_correct".into()],
                            ..Default::default()
                        },
                    );
                }
                let _ = alice;
                bob.player_token.unwrap()
            };

            // Mid-game (ShowResult) in private mode still keeps per-round mode rank.
            if matches!(
                mode,
                ExperienceMode::DeepSeaEscape | ExperienceMode::PyramidClimb
            ) {
                let mut mid_game = game_ref.lock().unwrap();
                let prev_phase = mid_game.engine.phase;
                mid_game.engine.phase = GamePhase::ShowResult;
                let (mid_payload, _) = build_reconnect_payload(
                    &mut mid_game,
                    &game_id,
                    "client-bob",
                    &sockets[1].id.to_string(),
                )
                .unwrap();
                let mid_wire = serde_json::to_value(mid_payload).unwrap();
                let field = if mode == ExperienceMode::DeepSeaEscape {
                    "deepSeaPlayerStatus"
                } else {
                    "pyramidPlayerStatus"
                };
                assert_eq!(mid_wire[field]["rank"], 2, "mid-game {mode:?}: {mid_wire}");
                mid_game.engine.phase = prev_phase;
            }

            // 1. Erstversand
            crate::socket::lifecycle::finish_and_broadcast(&io, &game_ref, &game_id, None).await;
            sockets[1].emit("test:done", &true).unwrap();
            let mut bob_events = Vec::new();
            loop {
                let batch = clients[1].poll_events().await;
                let done = batch.iter().any(|(event, _)| event == "test:done");
                bob_events.extend(batch);
                if done {
                    break;
                }
            }
            let live_status = bob_events
                .iter()
                .find(|(event, _)| event == constants::game::STATUS)
                .map(|(_, payload)| payload)
                .expect("live FINISHED status");
            let live_terminal = bob_events
                .iter()
                .find(|(event, payload)| {
                    event == constants::experience::TRANSITION
                        && payload["phase"] == "game_complete"
                })
                .map(|(_, payload)| payload)
                .expect("live terminal transition");
            assert_no_rank_wire(live_status, live_terminal, mode, "live");
            assert_no_mode_rank_events(&bob_events, mode, "live");

            // Host keeps all ranks (and FlowerBattle winners).
            let host_events = clients[0].poll_events().await;
            let host_status = host_events
                .iter()
                .find(|(event, _)| event == constants::game::STATUS)
                .map(|(_, payload)| payload)
                .expect("host FINISHED status");
            assert_eq!(host_status["data"]["top"].as_array().unwrap().len(), 2);
            assert_eq!(host_status["data"]["top"][0]["username"], "Alice");
            if mode == ExperienceMode::FlowerBattle {
                assert!(host_events
                    .iter()
                    .any(|(event, _)| event == constants::flower_battle::GAME_COMPLETED));
            }

            // 2. Wiederbeitritt
            let registry = Arc::new(RwLock::new(registry));
            register_reconnect(
                &sockets[1],
                HandlerCtx {
                    registry: registry.clone(),
                    io: io.clone(),
                    client_id: "client-bob".into(),
                    db_pool: None,
                    session_token: None,
                    satellite_token: None,
                    user_cache: Arc::new(RwLock::new(None)),
                },
            );
            clients[1]
                .emit(
                    constants::player::RECONNECT,
                    serde_json::json!({
                        "gameId": game_id,
                        "playerToken": bob_token,
                    }),
                )
                .await;
            let reconnect_events = poll_reconnect_bundle(&clients[1]).await;
            let success = reconnect_events
                .iter()
                .find(|(event, _)| event == constants::player::SUCCESS_RECONNECT)
                .map(|(_, payload)| payload)
                .expect("player:successReconnect");
            let reconnect_terminal = reconnect_events
                .iter()
                .find(|(event, payload)| {
                    event == constants::experience::TRANSITION
                        && payload["phase"] == "game_complete"
                })
                .map(|(_, payload)| payload)
                .expect("reconnect terminal transition");
            assert_no_rank_wire(&success["status"], reconnect_terminal, mode, "reconnect");
            assert_no_mode_rank_events(&reconnect_events, mode, "reconnect");

            // 3. Pre-10.1 snapshot with finalResultsProjection.playerRank set — full socket bundle
            let mut snap = game_to_snapshot(&game_ref.lock().unwrap());
            snap["finalResultsProjection"] = serde_json::json!({
                "playerRank": 2,
                "displayResults": [
                    { "username": "Alice", "points": 300, "rank": 1 },
                    { "username": "Bob", "points": 200, "rank": 2 },
                ],
            });
            let mut restored = game_from_snapshot(&snap).unwrap();
            restored.players[1].connected = true;
            // Display/Host retains full ranking, while stale playerRank is cleared.
            let restored_projection = restored.final_results_projection.as_ref().unwrap();
            assert_eq!(restored_projection.player_rank, None);
            assert_eq!(restored_projection.display_results.len(), 2);
            *game_ref.lock().unwrap() = restored;

            clients[1]
                .emit(
                    constants::player::RECONNECT,
                    serde_json::json!({
                        "gameId": game_id,
                        "playerToken": bob_token,
                    }),
                )
                .await;
            let snapshot_events = poll_reconnect_bundle(&clients[1]).await;
            let snapshot_success = snapshot_events
                .iter()
                .find(|(event, _)| event == constants::player::SUCCESS_RECONNECT)
                .map(|(_, payload)| payload)
                .expect("snapshot player:successReconnect");
            let snapshot_terminal = snapshot_events
                .iter()
                .find(|(event, payload)| {
                    event == constants::experience::TRANSITION
                        && payload["phase"] == "game_complete"
                })
                .map(|(_, payload)| payload)
                .expect("snapshot terminal transition");
            assert_no_rank_wire(
                &snapshot_success["status"],
                snapshot_terminal,
                mode,
                "pre-10.1 snapshot",
            );
            assert_no_mode_rank_events(&snapshot_events, mode, "pre-10.1 snapshot");

            // 4. Erreichbarer Rückfallpfad (ohne lastManagerStatus über den Socket)
            game_ref.lock().unwrap().last_manager_status = None;
            clients[1]
                .emit(
                    constants::player::RECONNECT,
                    serde_json::json!({
                        "gameId": game_id,
                        "playerToken": bob_token,
                    }),
                )
                .await;
            let fallback_events = poll_reconnect_bundle(&clients[1]).await;
            let fallback_success = fallback_events
                .iter()
                .find(|(event, _)| event == constants::player::SUCCESS_RECONNECT)
                .map(|(_, payload)| payload)
                .expect("fallback player:successReconnect");
            let fallback_terminal = fallback_events
                .iter()
                .find(|(event, payload)| {
                    event == constants::experience::TRANSITION
                        && payload["phase"] == "game_complete"
                })
                .map(|(_, payload)| payload)
                .expect("fallback terminal transition");
            assert_no_rank_wire(
                &fallback_success["status"],
                fallback_terminal,
                mode,
                "fallback without manager status",
            );
            assert_eq!(fallback_terminal["terminalView"], "final_results");
            let data = &fallback_success["status"]["data"];
            assert!(data["subject"].is_string(), "{fallback_success}");
            assert_eq!(
                data["top"],
                serde_json::json!([{ "id": "1", "username": "Bob", "points": 200 }])
            );
            assert_no_mode_rank_events(&fallback_events, mode, "fallback without manager status");

            server.abort();
        }

        // Full and Top3 stay unchanged.
        for (screen, expected_top, expected_display) in [
            (EndScreen::Full, 2usize, 2usize),
            (EndScreen::Top3, 2usize, 2usize),
        ] {
            let (clients, io, sockets, server) = PollingSocketClient::connect_many(3).await;
            let quiz = QuizFixture::load().expect("fixture quiz loads");
            let mut registry = GameRegistry::new(&None, quiz.clone()).await;
            registry.quizzes.insert("test-quiz".into(), quiz);
            let (game_id, _, _) = registry
                .create_game(
                    sockets[0].id.to_string(),
                    Some("test-quiz".into()),
                    "manager-client".into(),
                    None,
                    false,
                    serde_json::json!({"enabled": false}),
                    None,
                )
                .unwrap();
            let game_ref = registry.get_game_by_id(&game_id).unwrap();
            {
                let mut game = game_ref.lock().unwrap();
                game.selected_modes.experience_mode = Some(ExperienceMode::FlowerBattle);
                game.selected_modes.end_screen = Some(screen);
                game.selected_modes.team_mode = Some(true);
                game.add_player(
                    sockets[2].id.to_string(),
                    "client-alice".into(),
                    "Alice".into(),
                    None,
                )
                .unwrap();
                game.add_player(
                    sockets[1].id.to_string(),
                    "client-bob".into(),
                    "Bob".into(),
                    None,
                )
                .unwrap();
                for (cid, name, pts, team) in [
                    ("client-alice", "Alice", 300, "red"),
                    ("client-bob", "Bob", 200, "blue"),
                ] {
                    for p in &mut game.players {
                        if p.client_id == cid {
                            p.points = pts;
                            p.team_id = Some(team.into());
                        }
                    }
                    for p in &mut game.engine.players {
                        if p.client_id == cid {
                            p.points = pts;
                            p.team_id = Some(team.into());
                        }
                    }
                    game.engine.recap_stats.insert(
                        cid.into(),
                        RecapStat {
                            username: name.into(),
                            answered: 1,
                            correct: 1,
                            ..Default::default()
                        },
                    );
                }
            }
            crate::socket::lifecycle::finish_and_broadcast(&io, &game_ref, &game_id, None).await;
            let bob_events = clients[1].poll_events().await;
            let status = &bob_events
                .iter()
                .find(|(event, _)| event == constants::game::STATUS)
                .unwrap()
                .1;
            let terminal = &bob_events
                .iter()
                .find(|(event, payload)| {
                    event == constants::experience::TRANSITION
                        && payload["phase"] == "game_complete"
                })
                .unwrap()
                .1;
            assert_eq!(status["data"]["rank"], 2);
            assert_eq!(status["data"]["recap"]["myRecap"]["rank"], 2);
            assert_eq!(
                status["data"]["top"].as_array().unwrap().len(),
                expected_top
            );
            assert_eq!(terminal["resultsProjection"]["playerRank"], 2);
            assert_eq!(
                terminal["resultsProjection"]["displayResults"]
                    .as_array()
                    .unwrap()
                    .len(),
                expected_display
            );
            server.abort();
        }
    }

    #[tokio::test]
    async fn choosing_a_closed_team_is_ignored() {
        use crate::socket::test_support::{empty_registry, AbortOnDrop};
        use razzoozle_protocol::game::TeamAssignment;
        use serde_json::json;

        let (client, io, socket, server) = PollingSocketClient::connect().await;
        let _server = AbortOnDrop(server);
        let registry = empty_registry().await;
        let (game_id, game_ref) = {
            let mut reg = registry.write().await;
            reg.reload_quizzes(std::collections::HashMap::from([(
                "q".into(),
                QuizFixture::load().unwrap(),
            )]));
            let (id, _, _) = reg
                .create_game(
                    "host".into(),
                    Some("q".into()),
                    "host".into(),
                    None,
                    false,
                    json!(null),
                    None,
                )
                .unwrap();
            let game_ref = reg.get_game_by_id(&id).unwrap();
            let socket_id = socket.id.to_string();
            {
                let mut game = game_ref.lock().unwrap();
                game.selected_modes.team_mode = Some(true);
                game.selected_modes.team_assignment = TeamAssignment::SelfAssign;
                game.selected_modes.team_count = Some(2);
                game.add_player(socket_id.clone(), "client-a".into(), "Ada".into(), None)
                    .unwrap();
            }
            reg.index_player_socket(socket_id, id.clone());
            socket.join(id.clone()).unwrap();
            (id, game_ref)
        };
        register_select_team(
            &socket,
            HandlerCtx {
                registry,
                io,
                client_id: "client-a".into(),
                db_pool: None,
                session_token: None,
                satellite_token: None,
                user_cache: Arc::new(RwLock::new(None)),
            },
        );

        for closed in ["yellow", "green"] {
            client
                .emit(constants::player::SELECT_TEAM, json!({ "teamId": closed }))
                .await;
            let events = client.poll_events().await;
            let (_, payload) = events
                .into_iter()
                .find(|(event, _)| event == constants::player::UPDATE_LEADERBOARD)
                .unwrap_or_else(|| panic!("expected UPDATE_LEADERBOARD for rejected {closed}"));
            assert!(
                payload["leaderboard"][0].get("teamId").is_none(),
                "rejected {closed} must keep teamId unset: {payload:?}"
            );
        }
        {
            let game = game_ref.lock().unwrap();
            assert_eq!(game.players[0].team_id, None);
            assert_eq!(game.engine.players[0].team_id, None);
        }

        // Allowed team in 2-team mode works.
        client
            .emit(constants::player::SELECT_TEAM, json!({ "teamId": "blue" }))
            .await;
        let events = client.poll_events().await;
        assert!(
            events
                .iter()
                .any(|(event, _)| event == constants::player::UPDATE_LEADERBOARD),
            "{events:?}"
        );
        assert_eq!(
            game_ref.lock().unwrap().players[0].team_id.as_deref(),
            Some("blue")
        );

        // Closed team does not overwrite an existing choice and reconciles the phone back.
        client
            .emit(
                constants::player::SELECT_TEAM,
                json!({ "teamId": "yellow" }),
            )
            .await;
        let events = client.poll_events().await;
        let (_, payload) = events
            .into_iter()
            .find(|(event, _)| event == constants::player::UPDATE_LEADERBOARD)
            .expect("expected UPDATE_LEADERBOARD reconciling rejected yellow");
        assert_eq!(payload["leaderboard"][0]["teamId"], "blue");
        assert_eq!(
            game_ref.lock().unwrap().players[0].team_id.as_deref(),
            Some("blue")
        );

        // With 3 teams, green is allowed and yellow stays ignored.
        game_ref.lock().unwrap().selected_modes.team_count = Some(3);
        client
            .emit(constants::player::SELECT_TEAM, json!({ "teamId": "green" }))
            .await;
        let events = client.poll_events().await;
        assert!(
            events
                .iter()
                .any(|(event, _)| event == constants::player::UPDATE_LEADERBOARD),
            "{events:?}"
        );
        assert_eq!(
            game_ref.lock().unwrap().players[0].team_id.as_deref(),
            Some("green")
        );

        client
            .emit(
                constants::player::SELECT_TEAM,
                json!({ "teamId": "yellow" }),
            )
            .await;
        let events = client.poll_events().await;
        let (_, payload) = events
            .into_iter()
            .find(|(event, _)| event == constants::player::UPDATE_LEADERBOARD)
            .expect("expected UPDATE_LEADERBOARD reconciling rejected yellow in 3-team mode");
        assert_eq!(payload["leaderboard"][0]["teamId"], "green");
        assert_eq!(
            game_ref.lock().unwrap().players[0].team_id.as_deref(),
            Some("green")
        );
        let _ = game_id;
    }

    #[tokio::test]
    async fn unjoined_socket_rejected_team_select_does_not_receive_leaderboard() {
        use crate::socket::test_support::{empty_registry, AbortOnDrop};
        use razzoozle_protocol::game::TeamAssignment;
        use serde_json::json;

        let (clients, io, sockets, server) = PollingSocketClient::connect_many(2).await;
        let _server = AbortOnDrop(server);
        let registry = empty_registry().await;
        let (game_id, game_ref) = {
            let mut reg = registry.write().await;
            reg.reload_quizzes(std::collections::HashMap::from([(
                "q".into(),
                QuizFixture::load().unwrap(),
            )]));
            let (id, _, _) = reg
                .create_game(
                    "host".into(),
                    Some("q".into()),
                    "host".into(),
                    None,
                    false,
                    json!(null),
                    None,
                )
                .unwrap();
            let game_ref = reg.get_game_by_id(&id).unwrap();
            let member_socket_id = sockets[0].id.to_string();
            {
                let mut game = game_ref.lock().unwrap();
                game.selected_modes.team_mode = Some(true);
                game.selected_modes.team_assignment = TeamAssignment::SelfAssign;
                game.selected_modes.team_count = Some(2);
                game.add_player(
                    member_socket_id.clone(),
                    "client-member".into(),
                    "Ada".into(),
                    Some("dicebear:fox".into()),
                )
                .unwrap();
                game.players[0].points = 250;
                game.players[0].team_id = Some("red".into());
                game.engine.players[0].points = 250;
                game.engine.players[0].team_id = Some("red".into());
            }
            reg.index_player_socket(member_socket_id, id.clone());
            sockets[0].join(id.clone()).unwrap();
            (id, game_ref)
        };

        for (idx, socket) in sockets.iter().enumerate() {
            register_select_team(
                socket,
                HandlerCtx {
                    registry: registry.clone(),
                    io: io.clone(),
                    client_id: format!("client-{idx}"),
                    db_pool: None,
                    session_token: None,
                    satellite_token: None,
                    user_cache: Arc::new(RwLock::new(None)),
                },
            );
        }
        sockets[1].on("test:follow-up", |ack: socketioxide::extract::AckSender| {
            ack.send(&true).ok();
        });
        let idle_handles = Arc::strong_count(&registry);

        // Unjoined outsider socket must not obtain the leaderboard by sending a closed team.
        clients[1]
            .emit(
                constants::player::SELECT_TEAM,
                json!({ "teamId": "yellow" }),
            )
            .await;
        clients[1].emit_with_ack("test:follow-up", None).await;
        let mut outsider_packets = String::new();
        while !outsider_packets.contains("431[true]") {
            outsider_packets.push_str(&clients[1].poll_packets().await);
        }
        // The answered follow-up proves that the choice has reached its handler,
        // whose task keeps a registry handle until it is done.
        while Arc::strong_count(&registry) > idle_handles {
            tokio::task::yield_now().await;
        }
        sockets[1].emit("test:done", &true).unwrap();
        while !outsider_packets.contains("test:done") {
            outsider_packets.push_str(&clients[1].poll_packets().await);
        }
        assert!(
            !outsider_packets.contains(constants::player::UPDATE_LEADERBOARD),
            "unjoined socket must not receive leaderboard: {outsider_packets}"
        );

        // Joined member still gets reconciled on a rejected team choice.
        clients[0]
            .emit(
                constants::player::SELECT_TEAM,
                json!({ "teamId": "yellow" }),
            )
            .await;
        let member_events = clients[0].poll_events().await;
        assert!(
            member_events
                .iter()
                .any(|(e, _)| e == constants::player::UPDATE_LEADERBOARD),
            "joined member should receive reconciliation leaderboard: {member_events:?}"
        );
        assert_eq!(
            game_ref.lock().unwrap().players[0].team_id.as_deref(),
            Some("red")
        );
        let _ = game_id;
    }

    #[tokio::test]
    async fn team_choice_is_written_to_the_lobby_that_allowed_it() {
        use crate::socket::test_support::{empty_registry, AbortOnDrop};
        use razzoozle_protocol::game::TeamAssignment;
        use serde_json::json;

        let (client, io, socket, server) = PollingSocketClient::connect().await;
        let _server = AbortOnDrop(server);
        let socket_id = socket.id.to_string();
        let registry = empty_registry().await;
        let [(four_id, four_teams), (two_id, two_teams)] = {
            let mut reg = registry.write().await;
            reg.reload_quizzes(std::collections::HashMap::from([(
                "q".into(),
                QuizFixture::load().unwrap(),
            )]));
            [4u8, 2].map(|team_count| {
                let host = format!("host-{team_count}");
                let (id, _, _) = reg
                    .create_game(
                        host.clone(),
                        Some("q".into()),
                        host,
                        None,
                        false,
                        json!(null),
                        None,
                    )
                    .unwrap();
                let game_ref = reg.get_game_by_id(&id).unwrap();
                {
                    let mut game = game_ref.lock().unwrap();
                    game.selected_modes.team_mode = Some(true);
                    game.selected_modes.team_assignment = TeamAssignment::SelfAssign;
                    game.selected_modes.team_count = Some(team_count);
                }
                (id, game_ref)
            })
        };
        let join = |game_ref: &Arc<std::sync::Mutex<crate::state::Game>>| {
            game_ref
                .lock()
                .unwrap()
                .add_player(socket_id.clone(), "client-a".into(), "Ada".into(), None)
                .unwrap();
        };
        join(&four_teams);
        registry
            .write()
            .await
            .index_player_socket(socket_id.clone(), four_id);
        register_select_team(
            &socket,
            HandlerCtx {
                registry: registry.clone(),
                io,
                client_id: "client-a".into(),
                db_pool: None,
                session_token: None,
                satellite_token: None,
                user_cache: Arc::new(RwLock::new(None)),
            },
        );
        let idle_handles = Arc::strong_count(&registry);

        // The registry lock is fair: the choice queues first, the move to the
        // two-team lobby second. A handler that asks for it again comes third.
        let gate = registry.write().await;
        client
            .emit(
                constants::player::SELECT_TEAM,
                json!({ "teamId": "yellow" }),
            )
            .await;
        while Arc::strong_count(&registry) == idle_handles {
            tokio::task::yield_now().await;
        }
        tokio::task::yield_now().await;
        let change_lobby = async {
            let mut reg = registry.write().await;
            let left = {
                let mut game = four_teams.lock().unwrap();
                game.engine.players.clear();
                game.players.remove(0)
            };
            join(&two_teams);
            reg.index_player_socket(socket_id.clone(), two_id.clone());
            left
        };
        let (left, ()) = tokio::join!(change_lobby, async { drop(gate) });
        while Arc::strong_count(&registry) > idle_handles {
            tokio::task::yield_now().await;
        }

        let game = two_teams.lock().unwrap();
        assert_eq!(game.players[0].team_id, None, "closed team in this lobby");
        assert_eq!(game.engine.players[0].team_id, None);
        assert_eq!(left.team_id.as_deref(), Some("yellow"));
    }

    #[tokio::test]
    async fn late_joiner_stays_within_team_count() {
        use crate::socket::test_support::{empty_registry, AbortOnDrop};
        use razzoozle_protocol::game::TeamAssignment;
        use serde_json::json;

        for team_count in [2u8, 3u8] {
            let player_count = usize::from(team_count) + 2;
            let (clients, io, sockets, server) =
                PollingSocketClient::connect_many(player_count).await;
            let _server = AbortOnDrop(server);
            let registry = empty_registry().await;
            let (game_id, game_ref) = {
                let mut reg = registry.write().await;
                reg.reload_quizzes(std::collections::HashMap::from([(
                    "q".into(),
                    QuizFixture::load().unwrap(),
                )]));
                let (id, _, _) = reg
                    .create_game(
                        "host".into(),
                        Some("q".into()),
                        "host".into(),
                        None,
                        false,
                        json!(null),
                        None,
                    )
                    .unwrap();
                let game_ref = reg.get_game_by_id(&id).unwrap();
                {
                    let mut game = game_ref.lock().unwrap();
                    game.selected_modes.team_mode = Some(true);
                    game.selected_modes.team_assignment = TeamAssignment::Auto;
                    game.selected_modes.experience_mode = Some(ExperienceMode::PyramidClimb);
                    game.selected_modes.team_count = Some(team_count);
                }
                (id, game_ref)
            };

            for (idx, socket) in sockets.iter().enumerate() {
                crate::socket::player::register(
                    socket,
                    HandlerCtx {
                        registry: registry.clone(),
                        io: io.clone(),
                        client_id: format!("client-{idx}"),
                        db_pool: None,
                        session_token: None,
                        satellite_token: None,
                        user_cache: Arc::new(RwLock::new(None)),
                    },
                );
            }

            // First `team_count + 1` players join in the lobby before start.
            for (idx, client) in clients[..=usize::from(team_count)].iter().enumerate() {
                client
                    .emit(
                        constants::player::LOGIN,
                        json!({ "gameId": game_id, "data": { "username": format!("P{idx}") } }),
                    )
                    .await;
                let mut events = Vec::new();
                while !events
                    .iter()
                    .any(|(event, _)| event == constants::game::TOTAL_PLAYERS)
                {
                    events.extend(client.poll_events().await);
                }
            }

            {
                let mut game = game_ref.lock().unwrap();
                game.start().unwrap();
                game.engine.show_question(0).unwrap();
                game.engine.open_answers().unwrap();
                game.deadline_instant =
                    Some(tokio::time::Instant::now() + std::time::Duration::from_secs(20));
            }

            // Late joiner after start must stay within the first `team_count` teams.
            let late_client = &clients[usize::from(team_count) + 1];
            late_client
                .emit(
                    constants::player::LOGIN,
                    json!({ "gameId": game_id, "data": { "username": "Late" } }),
                )
                .await;
            let mut events = Vec::new();
            while !events
                .iter()
                .any(|(event, _)| event == constants::game::TOTAL_PLAYERS)
            {
                events.extend(late_client.poll_events().await);
            }

            let allowed = &crate::state::TEAMS[..usize::from(team_count)];
            let game = game_ref.lock().unwrap();
            for p in &game.players {
                let tid = p.team_id.as_deref().expect("assigned team");
                assert!(
                    allowed.contains(&tid),
                    "team_count={team_count}: player {} got {tid} outside {allowed:?}",
                    p.username
                );
            }
            let late = game.players.iter().find(|p| p.username == "Late").unwrap();
            assert!(
                allowed.contains(&late.team_id.as_deref().unwrap()),
                "late joiner escaped allowed teams"
            );
        }
    }

    #[tokio::test]
    async fn late_joiner_in_started_snapshot_with_closed_team_stays_within_team_count() {
        use crate::socket::test_support::{empty_registry, AbortOnDrop};
        use crate::state::snapshot::save_snapshot;
        use razzoozle_protocol::game::TeamAssignment;
        use serde_json::json;

        let _config = crate::state::tests::ConfigPathGuard::acquire().unwrap();
        for (team_count, initial_teams, starting_teams, expected_late_team) in [
            // Closed team "green" is smaller than "red" (1 vs 2), and "blue" is not open yet:
            // must open "blue" rather than placing the late joiner into "green".
            (
                2u8,
                vec!["red", "red", "green"],
                [true, false, true, false],
                "blue",
            ),
            // Both allowed teams already open (2 each) and closed "green" has fewer (1):
            // must pick "red" instead of the smaller closed team "green".
            (
                2u8,
                vec!["red", "red", "blue", "blue", "green"],
                [true, true, true, false],
                "red",
            ),
            // 3-team game with only "red" (2) and closed "yellow" (1):
            // must open "blue" instead of placing the late joiner into "yellow".
            (
                3u8,
                vec!["red", "red", "yellow"],
                [true, false, false, true],
                "blue",
            ),
            // 3-team game with "red" (2), "blue" (2) already open and closed "yellow" (1):
            // must pick "red" instead of the smaller closed team "yellow".
            (
                3u8,
                vec!["red", "red", "blue", "blue", "yellow"],
                [true, true, false, true],
                "red",
            ),
        ] {
            let (client, io, socket, server) = PollingSocketClient::connect().await;
            let _server = AbortOnDrop(server);
            let setup_registry = empty_registry().await;
            let game_id = {
                let mut setup_reg = setup_registry.write().await;
                setup_reg.reload_quizzes(std::collections::HashMap::from([(
                    "q".into(),
                    QuizFixture::load().unwrap(),
                )]));
                let (id, _, _) = setup_reg
                    .create_game(
                        "host".into(),
                        Some("q".into()),
                        "host".into(),
                        None,
                        false,
                        json!(null),
                        None,
                    )
                    .unwrap();
                let game_ref = setup_reg.get_game_by_id(&id).unwrap();
                let mut game = game_ref.lock().unwrap();
                game.selected_modes.team_mode = Some(true);
                game.selected_modes.team_assignment = TeamAssignment::Auto;
                game.selected_modes.experience_mode = Some(ExperienceMode::PyramidClimb);
                game.selected_modes.team_count = Some(team_count);
                for (idx, team) in initial_teams.iter().enumerate() {
                    game.add_player(
                        format!("p-{idx}"),
                        format!("c-{idx}"),
                        format!("Player{idx}"),
                        None,
                    )
                    .unwrap();
                    game.players[idx].team_id = Some((*team).to_string());
                    game.engine.players[idx].team_id = Some((*team).to_string());
                }
                game.start().unwrap();
                game.engine.show_question(0).unwrap();
                game.engine.open_answers().unwrap();
                game.starting_teams = starting_teams;
                id
            };
            save_snapshot(&setup_registry).await.unwrap();

            let registry = empty_registry().await;
            let game_ref = {
                let mut reg = registry.write().await;
                reg.reload_quizzes(std::collections::HashMap::from([(
                    "q".into(),
                    QuizFixture::load().unwrap(),
                )]));
                reg.load_snapshot().await;
                let game_ref = reg
                    .get_game_by_id(&game_id)
                    .expect("started snapshot restores");
                {
                    let mut game = game_ref.lock().unwrap();
                    for p in &mut game.players {
                        p.connected = true;
                    }
                    for p in &mut game.engine.players {
                        p.connected = true;
                    }
                    game.deadline_instant =
                        Some(tokio::time::Instant::now() + std::time::Duration::from_secs(20));
                }
                game_ref
            };

            crate::socket::player::register(
                &socket,
                HandlerCtx {
                    registry,
                    io,
                    client_id: "late-client".into(),
                    db_pool: None,
                    session_token: None,
                    satellite_token: None,
                    user_cache: Arc::new(RwLock::new(None)),
                },
            );

            client
                .emit(
                    constants::player::LOGIN,
                    json!({ "gameId": game_id, "data": { "username": "Late" } }),
                )
                .await;
            let mut events = Vec::new();
            while !events
                .iter()
                .any(|(event, _)| event == constants::game::TOTAL_PLAYERS)
            {
                events.extend(client.poll_events().await);
            }

            let game = game_ref.lock().unwrap();
            let late = game.players.iter().find(|p| p.username == "Late").unwrap();
            assert_eq!(
                late.team_id.as_deref(),
                Some(expected_late_team),
                "team_count={team_count} initial={initial_teams:?}"
            );
        }
    }

    #[tokio::test]
    async fn late_joiner_after_manager_start_game_stays_within_team_count() {
        use crate::socket::test_support::{empty_registry, AbortOnDrop};
        use razzoozle_protocol::game::TeamAssignment;
        use serde_json::json;

        for team_count in [2u8, 3u8] {
            let extra_late = usize::from(team_count) + 1;
            let (clients, io, sockets, server) =
                PollingSocketClient::connect_many(2 + extra_late).await;
            let _server = AbortOnDrop(server);
            let registry = empty_registry().await;
            let (game_id, game_ref) = {
                let mut reg = registry.write().await;
                reg.reload_quizzes(std::collections::HashMap::from([(
                    "q".into(),
                    QuizFixture::load().unwrap(),
                )]));
                let (id, _, _) = reg
                    .create_game(
                        sockets[0].id.to_string(),
                        Some("q".into()),
                        "host-client".into(),
                        Some(7),
                        false,
                        json!(null),
                        None,
                    )
                    .unwrap();
                let game_ref = reg.get_game_by_id(&id).unwrap();
                {
                    let mut game = game_ref.lock().unwrap();
                    game.selected_modes.team_mode = Some(true);
                    game.selected_modes.team_assignment = TeamAssignment::Auto;
                    game.selected_modes.experience_mode = Some(ExperienceMode::PyramidClimb);
                    game.selected_modes.team_count = Some(team_count);
                }
                (id, game_ref)
            };

            crate::socket::manager::game_flow::register(
                &sockets[0],
                HandlerCtx {
                    registry: registry.clone(),
                    io: io.clone(),
                    client_id: "host-client".into(),
                    db_pool: None,
                    session_token: Some(crate::socket::p1_test_session(7, "user")),
                    satellite_token: None,
                    user_cache: Arc::new(RwLock::new(None)),
                },
            );
            for (idx, socket) in sockets[1..].iter().enumerate() {
                crate::socket::player::register(
                    socket,
                    HandlerCtx {
                        registry: registry.clone(),
                        io: io.clone(),
                        client_id: format!("client-{idx}"),
                        db_pool: None,
                        session_token: None,
                        satellite_token: None,
                        user_cache: Arc::new(RwLock::new(None)),
                    },
                );
            }

            // Only one player joins before start so only "red" is open when manager:startGame runs.
            clients[1]
                .emit(
                    constants::player::LOGIN,
                    json!({ "gameId": game_id, "data": { "username": "First" } }),
                )
                .await;
            let mut events = Vec::new();
            while !events
                .iter()
                .any(|(event, _)| event == constants::game::TOTAL_PLAYERS)
            {
                events.extend(clients[1].poll_events().await);
            }
            assert_eq!(
                game_ref.lock().unwrap().players[0].team_id.as_deref(),
                Some("red")
            );

            clients[0]
                .emit_with_ack(
                    constants::manager::START_GAME,
                    Some(json!({
                        "gameId": game_id,
                        "screen": "SHOW_ROOM",
                        "questionIndex": 0,
                        "confirmed": true,
                    })),
                )
                .await;
            let mut packets = String::new();
            while !packets.contains("431[") {
                packets.push_str(&clients[0].poll_packets().await);
            }
            assert!(packets.contains("431[true]"), "{packets}");

            {
                let game = game_ref.lock().unwrap();
                assert_eq!(game.engine.phase, GamePhase::ShowStart);
                assert_eq!(game.starting_teams, [true, false, false, false]);
            }

            // Subsequent late joiners open "blue" (and "green" only for 3 teams), never escaping.
            let allowed = &crate::state::TEAMS[..usize::from(team_count)];
            for (offset, client) in clients[2..].iter().enumerate() {
                client
                    .emit(
                        constants::player::LOGIN,
                        json!({ "gameId": game_id, "data": { "username": format!("Late{offset}") } }),
                    )
                    .await;
                let mut events = Vec::new();
                while !events
                    .iter()
                    .any(|(event, _)| event == constants::game::TOTAL_PLAYERS)
                {
                    events.extend(client.poll_events().await);
                }
            }

            let game = game_ref.lock().unwrap();
            for p in &game.players {
                let tid = p.team_id.as_deref().expect("assigned team");
                assert!(
                    allowed.contains(&tid),
                    "team_count={team_count}: {} got {tid} outside {allowed:?}",
                    p.username
                );
            }
            assert_eq!(
                game.players[1].team_id.as_deref(),
                Some("blue"),
                "first late joiner must open second team"
            );
            assert_eq!(
                game.players[2].team_id.as_deref(),
                Some("red"),
                "second late joiner stays within opened allowed teams"
            );
        }
    }

    #[tokio::test]
    async fn missing_team_count_means_four() {
        use crate::socket::test_support::{empty_registry, AbortOnDrop};
        use razzoozle_protocol::game::TeamAssignment;
        use serde_json::json;

        let (client, io, socket, server) = PollingSocketClient::connect().await;
        let _server = AbortOnDrop(server);
        let registry = empty_registry().await;
        let (game_id, game_ref) = {
            let mut reg = registry.write().await;
            reg.reload_quizzes(std::collections::HashMap::from([(
                "q".into(),
                QuizFixture::load().unwrap(),
            )]));
            let (id, _, _) = reg
                .create_game(
                    "host".into(),
                    Some("q".into()),
                    "host".into(),
                    None,
                    false,
                    json!(null),
                    None,
                )
                .unwrap();
            let game_ref = reg.get_game_by_id(&id).unwrap();
            let socket_id = socket.id.to_string();
            {
                let mut game = game_ref.lock().unwrap();
                game.selected_modes.team_mode = Some(true);
                game.selected_modes.team_assignment = TeamAssignment::SelfAssign;
                assert_eq!(game.selected_modes.team_count, None);
                assert_eq!(game.selected_modes.team_count(), 4);
                game.add_player(socket_id.clone(), "client-a".into(), "Ada".into(), None)
                    .unwrap();
            }
            reg.index_player_socket(socket_id, id.clone());
            socket.join(id.clone()).unwrap();
            (id, game_ref)
        };
        register_select_team(
            &socket,
            HandlerCtx {
                registry,
                io,
                client_id: "client-a".into(),
                db_pool: None,
                session_token: None,
                satellite_token: None,
                user_cache: Arc::new(RwLock::new(None)),
            },
        );

        client
            .emit(
                constants::player::SELECT_TEAM,
                json!({ "teamId": "yellow" }),
            )
            .await;
        let events = client.poll_events().await;
        assert!(
            events
                .iter()
                .any(|(event, _)| event == constants::player::UPDATE_LEADERBOARD),
            "{events:?}"
        );
        assert_eq!(
            game_ref.lock().unwrap().players[0].team_id.as_deref(),
            Some("yellow")
        );
        let _ = game_id;
    }

    #[tokio::test]
    async fn auto_assign_two_teams_splits_seven_players_4_3() {
        use crate::socket::test_support::{empty_registry, AbortOnDrop};
        use razzoozle_protocol::game::TeamAssignment;
        use serde_json::json;

        let (clients, io, sockets, server) = PollingSocketClient::connect_many(7).await;
        let _server = AbortOnDrop(server);
        let registry = empty_registry().await;
        let (game_id, game_ref) = {
            let mut reg = registry.write().await;
            reg.reload_quizzes(std::collections::HashMap::from([(
                "q".into(),
                QuizFixture::load().unwrap(),
            )]));
            let (id, _, _) = reg
                .create_game(
                    "host".into(),
                    Some("q".into()),
                    "host".into(),
                    None,
                    false,
                    json!(null),
                    None,
                )
                .unwrap();
            let game_ref = reg.get_game_by_id(&id).unwrap();
            {
                let mut game = game_ref.lock().unwrap();
                game.selected_modes.team_mode = Some(true);
                game.selected_modes.team_assignment = TeamAssignment::Auto;
                game.selected_modes.team_count = Some(2);
            }
            (id, game_ref)
        };

        for (idx, socket) in sockets.iter().enumerate() {
            crate::socket::player::register(
                socket,
                HandlerCtx {
                    registry: registry.clone(),
                    io: io.clone(),
                    client_id: format!("client-{idx}"),
                    db_pool: None,
                    session_token: None,
                    satellite_token: None,
                    user_cache: Arc::new(RwLock::new(None)),
                },
            );
            clients[idx]
                .emit(
                    constants::player::LOGIN,
                    json!({ "gameId": game_id, "data": { "username": format!("Kind{idx}") } }),
                )
                .await;
            let mut events = Vec::new();
            while !events
                .iter()
                .any(|(event, _)| event == constants::game::TOTAL_PLAYERS)
            {
                events.extend(clients[idx].poll_events().await);
            }
        }

        {
            let game = game_ref.lock().unwrap();
            let red = game
                .players
                .iter()
                .filter(|p| p.team_id.as_deref() == Some("red"))
                .count();
            let blue = game
                .players
                .iter()
                .filter(|p| p.team_id.as_deref() == Some("blue"))
                .count();
            assert_eq!((red, blue), (4, 3));
        }

        // Emitting selectTeam in auto mode also stays within the two allowed teams.
        clients[0]
            .emit(
                constants::player::SELECT_TEAM,
                json!({ "teamId": "yellow" }),
            )
            .await;
        let events = clients[0].poll_events().await;
        assert!(
            events
                .iter()
                .any(|(event, _)| event == constants::player::UPDATE_LEADERBOARD),
            "{events:?}"
        );

        let game = game_ref.lock().unwrap();
        let mut counts = std::collections::HashMap::new();
        for p in &game.players {
            let tid = p.team_id.as_deref().expect("assigned team");
            assert!(
                matches!(tid, "red" | "blue"),
                "only red and blue allowed for team_count=2, got {tid}"
            );
            *counts.entry(tid.to_string()).or_insert(0usize) += 1;
        }
        assert_eq!(counts.get("red").copied().unwrap_or(0), 4);
        assert_eq!(counts.get("blue").copied().unwrap_or(0), 3);
    }
}
