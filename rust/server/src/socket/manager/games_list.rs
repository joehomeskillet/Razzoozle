//! MANAGER.LIST_GAMES -> MANAGER.GAMES_DATA — admin panel to list running games
//! Lists currently running games with summary info (id, pin, quiz subject, player count, phase, etc.)

use super::super::HandlerCtx;
use crate::is_game_host;
use crate::state::socket_role;
use crate::state::{Game, GameRegistry};
use razzoozle_protocol::constants;
use serde_json::json;
use socketioxide::extract::{AckSender, Data, SocketRef};
use socketioxide::SocketIo;
use std::time::Duration;
use tokio::sync::RwLock;
use tracing::{info, warn};

/// Decision outcome for manager leave: what action to take based on game phase
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum LeaveAction {
    /// Game not started (ShowRoom): remove immediately
    LobbyRemove,
    /// Game started but not finished: park in empty-grace for reaper
    Park,
    /// Game finished: end immediately to prevent zombie
    EndNow,
}

/// Whether this manager may see the running game.
/// Games with `owner_user_id` use the same host check as end/leave.
/// A restored game without that id is admin-only: the browser id is shared,
/// so another teacher on the same browser must not receive the PIN.
/// The list event has no payload, so a client host token cannot widen it.
pub(crate) fn game_visible_to_manager(
    game: &crate::state::Game,
    client_id: &str,
    user: &crate::db::users::AuthUser,
) -> bool {
    if game.owner_user_id.is_none() {
        return user.role == "admin";
    }
    is_game_host(game, &json!({}), client_id, Some(user))
}

/// Pure function: determine leave action from game phase (W4-2 zombie-game fix)
fn leave_action(phase: razzoozle_engine::state::GamePhase) -> LeaveAction {
    use razzoozle_engine::state::GamePhase;
    match phase {
        GamePhase::ShowRoom => LeaveAction::LobbyRemove,
        GamePhase::Finished => LeaveAction::EndNow,
        _ => LeaveAction::Park,
    }
}

pub fn register(socket: &SocketRef, ctx: HandlerCtx) {
    register_list_games(socket, ctx.clone());
    register_end_game(socket, ctx.clone());
    register_result_id(socket, ctx.clone());
    register_leave(socket, ctx);
}

fn register_list_games(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::manager::LIST_GAMES, {
        let ctx = ctx.clone();

        move |socket: SocketRef| {
            let ctx = ctx.clone();

            tokio::spawn(async move {
                // Auth-gate
                let user = match ctx.require_user().await {
                    Some(user) => user,
                    None => {
                        socket
                            .emit(constants::manager::UNAUTHORIZED, &serde_json::json!([]))
                            .ok();
                        return;
                    }
                };

                // Claim Manager role — observe only, don't reject on conflict
                let socket_id = socket.id.to_string();
                if let Err(held_role) = socket_role::try_claim(&socket_id, socket_role::VerifiedRole::Manager) {
                    warn!(
                        "manager role conflict: socketId={} held_role={:?} requested=Manager",
                        socket_id, held_role
                    );
                }

                // Read the registry and build a list of game summaries
                let summaries = {
                    let registry = ctx.registry.read().await;
                    registry
                        .get_all_games()
                        .iter()
                        .filter_map(|game_ref| {
                            let game = game_ref.lock().unwrap();
                            if !game_visible_to_manager(&game, &ctx.client_id, &user) {
                                return None;
                            }

                            // Check if the manager socket is actually connected (mirrors Node's
                            // this._manager.connected check). Socket liveness is determined via
                            // the socket.io registry: if the manager_socket_id still resolves
                            // to a live socket, the manager is connected.
                            let manager_connected = {
                                if let Ok(sid) = game.manager_socket_id.parse() {
                                    ctx.io.get_socket(sid).is_some()
                                } else {
                                    false
                                }
                            };

                            Some(json!({
                                "gameId": game.game_id,
                                "inviteCode": game.invite_code,
                                "subject": game.engine.quiz.subject,
                                "playerCount": game.players.len(),
                                "started": game.engine.phase != razzoozle_engine::state::GamePhase::ShowRoom,
                                "managerConnected": manager_connected,
                                "createdAt": game.created_at_ms,
                                "own": game.owner_user_id == Some(user.user_id),
                            }))
                        })
                        .collect::<Vec<_>>()
                };

                socket.emit(constants::manager::GAMES_DATA, &summaries).ok();
            });
        }
    });
}

fn register_end_game(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::manager::END_GAME, {
        let ctx = ctx.clone();

        move |socket: SocketRef, ack: AckSender, Data::<serde_json::Value>(payload)| {
            let ctx = ctx.clone();

            tokio::spawn(async move {
                let game_id = match payload.get("gameId").and_then(|v| v.as_str()) {
                    Some(id) => id.to_string(),
                    None => {
                        ack.send(&false).ok();
                        return;
                    }
                };

                // Auth-gate
                let user = match ctx.require_user().await {
                    Some(user) => user,
                    None => {
                        socket
                            .emit(constants::manager::UNAUTHORIZED, &serde_json::json!([]))
                            .ok();
                        ack.send(&false).ok();
                        return;
                    }
                };

                // Ownership: require is_game_host check (W0-A3 with admin bypass + legacy fallback)
                let mut registry = ctx.registry.write().await;
                let owns_game = {
                    if let Some(game_ref) = registry.get_game_by_id(&game_id) {
                        let game = game_ref.lock().unwrap();
                        is_game_host(&game, &payload, &ctx.client_id, Some(&user))
                    } else {
                        // Already ended, for example by an attempt whose answer was lost.
                        ack.send(&true).ok();
                        return;
                    }
                };

                if !owns_game {
                    warn!(
                        "END_GAME denied: not game host (game={}, client_id={})",
                        game_id,
                        crate::http::logs::log_device_ref(&ctx.client_id)
                    );
                    ack.send(&false).ok();
                    return;
                }

                let removed = registry.remove_game_with_reason(&game_id, "hostEnded");
                if removed {
                    // The requester may still be reconnecting. Notify it once
                    // even if it has not joined the room yet.
                    let reset = ("errors:game.managerDisconnected", &game_id);
                    socket.emit(constants::game::RESET, &reset).ok();
                    socket
                        .to(game_id.clone())
                        .emit(constants::game::RESET, &reset)
                        .ok();
                }
                ack.send(&removed).ok();
            });
        }
    });
}

fn register_result_id(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(
        constants::manager::GET_RESULT_ID,
        move |ack: AckSender, Data::<serde_json::Value>(payload)| {
            let ctx = ctx.clone();
            async move {
                let result_id = match payload.get("gameId").and_then(|id| id.as_str()) {
                    Some(game_id) => result_id_for_manager(&ctx, game_id).await,
                    None => None,
                };
                ack.send(&result_id).ok();
            }
        },
    );
}

async fn result_id_for_manager(ctx: &HandlerCtx, game_id: &str) -> Option<uuid::Uuid> {
    tokio::time::timeout(Duration::from_secs(5), async {
        let requester = ctx.require_user().await?;
        let result_id =
            GameRegistry::wait_for_result_id(&ctx.registry, game_id, requester.user_id).await?;
        // The session can expire while waiting for a shareable result.
        let current_user = ctx.recheck_user().await.ok().flatten()?;
        (current_user.user_id == requester.user_id).then_some(result_id)
    })
    .await
    .ok()
    .flatten()
}

fn register_leave(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::manager::LEAVE, {
        let ctx = ctx.clone();
        // A RECONNECT still checking the session must finish before detaching.
        let ops = crate::socket::SocketOps::of(socket);

        // Legacy leave acknowledges even a denied host. The console switch
        // instead confirms that this socket released the controls.
        move |socket: SocketRef, ack: AckSender, Data::<serde_json::Value>(payload)| {
            let ctx = ctx.clone();

            ops.spawn(async move {
                // Keep the payloads disjoint: an older server must never interpret
                // a console switch as a request to delete the lobby.
                let detach = payload.get("detachGameId");
                let game_id = match detach.or_else(|| payload.get("gameId")).and_then(|v| v.as_str()) {
                    Some(id) => id.to_string(),
                    None => {
                        ack.send(&false).ok();
                        return;
                    }
                };

                // Auth-gate: must be authenticated to leave a game
                let user = match ctx.require_user().await {
                    Some(user) => user,
                    None => {
                        warn!("LEAVE denied: not authenticated (game={})", game_id);
                        if detach.is_some() {
                            socket.emit(constants::manager::UNAUTHORIZED, &json!([])).ok();
                        }
                        ack.send(&detach.is_none()).ok();
                        return;
                    }
                };

                if detach.is_some() {
                    let registry = ctx.registry.write().await;
                    if let Some(game_ref) = registry.get_game_by_id(&game_id) {
                        let mut game = game_ref.lock().unwrap();
                        if !is_game_host(&game, &payload, &ctx.client_id, Some(&user)) {
                            ack.send(&false).ok();
                            return;
                        }
                        if game.manager_socket_id == socket.id.to_string() {
                            game.touch();
                            game.console_detached_at_ms = Some(game.last_activity_ms);
                        }
                        detach_host(&socket, &mut game);
                    }
                    ack.send(&true).ok();
                    return;
                }

                // Ownership: require is_game_host check (W0-A3 with admin bypass + legacy fallback)
                // Also determine leave action based on game phase
                let (owns_game, action) = {
                    let registry = ctx.registry.read().await;
                    if let Some(game_ref) = registry.get_game_by_id(&game_id) {
                        let game = game_ref.lock().unwrap();
                        let owns = is_game_host(&game, &payload, &ctx.client_id, Some(&user));
                        let phase = game.engine.phase;
                        let act = leave_action(phase);
                        (owns, act)
                    } else {
                        (false, LeaveAction::Park)
                    }
                };

                if !owns_game {
                    warn!(
                        "LEAVE denied: not game host (game={}, client_id={})",
                        game_id, crate::http::logs::log_device_ref(&ctx.client_id)
                    );
                    ack.send(&true).ok();
                    return;
                }

                match action {
                    LeaveAction::LobbyRemove | LeaveAction::EndNow => {
                        if action == LeaveAction::EndNow {
                            info!(
                                "LEAVE on finished game: ending immediately (game={}, client_id={})",
                                game_id, crate::http::logs::log_device_ref(&ctx.client_id)
                            );
                        }
                        remove_game_and_reset(&ctx.registry, &ctx.io, &game_id).await;
                    }
                    LeaveAction::Park => {
                        let mut registry = ctx.registry.write().await;
                        let Some(game_ref) = registry.get_game_by_id(&game_id) else {
                            return;
                        };
                        let mut game = game_ref.lock().unwrap();
                        // Detach before the next broadcast can reach this tab.
                        detach_host(&socket, &mut game);
                        registry.mark_game_as_empty(game_id);
                    }
                }
                ack.send(&true).ok();
            });
        }
    });
}

/// Take this socket out of a game that goes on without it.
fn detach_host(socket: &SocketRef, game: &mut Game) {
    socket
        .leave([game.game_id.clone(), format!("display:{}", game.game_id)])
        .ok();
    if game.manager_socket_id == socket.id.to_string() {
        game.manager_socket_id.clear();
        game.manager_session = None;
    }
}

/// A host socket leads one game. Opening `game_id` detaches it from the game it
/// left for the console, whose events would otherwise reach the new one.
pub(in crate::socket) fn detach_from_other_games(
    socket: &SocketRef,
    registry: &GameRegistry,
    game_id: &str,
) {
    for room in socket.rooms().unwrap_or_default() {
        if room != game_id {
            if let Some(game_ref) = registry.get_game_by_id(&room) {
                detach_host(socket, &mut game_ref.lock().unwrap());
            }
        }
    }
}

pub(crate) async fn remove_game_and_reset(
    registry: &RwLock<GameRegistry>,
    io: &SocketIo,
    game_id: &str,
) {
    let mut registry = registry.write().await;
    if registry.remove_game(game_id) {
        io.to(game_id.to_owned())
            .emit(
                constants::game::RESET,
                &("errors:game.managerDisconnected", game_id),
            )
            .ok();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use razzoozle_engine::state::GamePhase;

    #[test]
    fn test_leave_action_showroom() {
        // Lobby (not started): remove immediately
        assert_eq!(leave_action(GamePhase::ShowRoom), LeaveAction::LobbyRemove);
    }

    #[test]
    fn test_leave_action_finished() {
        // Game finished: end immediately (W4-2 zombie-game fix)
        assert_eq!(leave_action(GamePhase::Finished), LeaveAction::EndNow);
    }

    #[test]
    fn test_leave_action_running() {
        // Game started but not finished: park for reaper
        assert_eq!(leave_action(GamePhase::ShowQuestion), LeaveAction::Park);
        assert_eq!(leave_action(GamePhase::SelectAnswer), LeaveAction::Park);
        assert_eq!(leave_action(GamePhase::ShowResult), LeaveAction::Park);
        assert_eq!(leave_action(GamePhase::ShowRoundRecap), LeaveAction::Park);
        assert_eq!(leave_action(GamePhase::ShowLeaderboard), LeaveAction::Park);
        assert_eq!(leave_action(GamePhase::ShowStart), LeaveAction::Park);
    }

    /// The host only leaves the screen, or reads "ended", once this answer is there.
    #[tokio::test]
    async fn ending_and_leaving_a_game_is_confirmed_after_it_happened() {
        use crate::socket::status_emit::tests::PollingSocketClient;
        use crate::state::{GameRegistry, QuizFixture};

        let (clients, io, sockets, server) = PollingSocketClient::connect_many(2).await;
        let _server = crate::socket::test_support::AbortOnDrop(server);
        let quiz = QuizFixture::load().unwrap();
        let mut registry = GameRegistry::new(&None, quiz.clone()).await;
        registry.quizzes.insert("quiz".into(), quiz);
        let mut create = |owner| {
            registry
                .create_game(
                    format!("socket-{owner}"),
                    Some("quiz".into()),
                    format!("client-{owner}"),
                    Some(owner),
                    false,
                    serde_json::json!({ "enabled": false }),
                    None,
                )
                .unwrap()
                .0
        };
        let (ended, left, foreign) = (create(7), create(7), create(9));
        let registry = std::sync::Arc::new(RwLock::new(registry));
        let ctx = HandlerCtx {
            registry: registry.clone(),
            io,
            client_id: "host-client".into(),
            db_pool: None,
            session_token: Some(crate::socket::p1_test_session(7, "user")),
            satellite_token: None,
            user_cache: std::sync::Arc::new(RwLock::new(None)),
        };
        register(&sockets[0], ctx);
        sockets[0].join(ended.clone()).unwrap();
        sockets[1].join(ended.clone()).unwrap();

        let reset = json!([
            constants::game::RESET,
            "errors:game.managerDisconnected",
            ended
        ]);
        let confirmed = format!("42{reset}\u{1e}431[true]");
        for (event, game_id, answer, still_there) in [
            (
                constants::manager::END_GAME,
                &ended,
                confirmed.as_str(),
                false,
            ),
            // The answer to the first attempt was lost, the host tries again.
            (constants::manager::END_GAME, &ended, "431[true]", false),
            (constants::manager::END_GAME, &foreign, "431[false]", true),
            (constants::manager::LEAVE, &left, "431[true]", false),
        ] {
            clients[0]
                .emit_with_ack(event, Some(serde_json::json!({ "gameId": game_id })))
                .await;
            assert_eq!(through_ack(&clients[0]).await, answer, "{event}");
            assert_eq!(
                registry.read().await.get_game_by_id(game_id).is_some(),
                still_there
            );
        }
        assert_reset(&clients[1], "errors:game.managerDisconnected", &ended).await;
    }

    async fn through_ack(
        client: &crate::socket::status_emit::tests::PollingSocketClient,
    ) -> String {
        let mut packets = client.poll_packets().await;
        while !packets.contains("431[") {
            packets.push('\u{1e}');
            packets.push_str(&client.poll_packets().await);
        }
        packets
    }

    mod result_id {
        use super::*;
        use crate::socket::status_emit::tests::PollingSocketClient;
        use crate::socket::test_support::{connect_with_role, empty_registry, AbortOnDrop};
        use constants::manager::{END_GAME, GET_RESULT_ID};

        async fn scored_game(
            registry: &RwLock<GameRegistry>,
            owner: Option<i64>,
        ) -> (String, String) {
            let mut registry = registry.write().await;
            registry
                .quizzes
                .entry("quiz".into())
                .or_insert_with(|| crate::state::QuizFixture::load().unwrap());
            let (game_id, _, host_token) = registry
                .create_game(
                    "manager-socket".into(),
                    Some("quiz".into()),
                    "same-browser".into(),
                    owner,
                    false,
                    json!({ "enabled": false }),
                    None,
                )
                .unwrap();
            {
                let game = registry.get_game_by_id(&game_id).unwrap();
                let mut game = game.lock().unwrap();
                game.add_player("player-socket".into(), "player".into(), "Ada".into(), None)
                    .unwrap();
                game.engine.players[0].points = 700;
                game.engine.phase = GamePhase::ShowLeaderboard;
            }
            (game_id, host_token)
        }

        async fn acknowledge(registry: &RwLock<GameRegistry>, game_id: &str) -> String {
            let mut registry = registry.write().await;
            let result_id = registry.pending_result(game_id).unwrap().result_id;
            registry.acknowledge_result(game_id);
            result_id.to_string()
        }

        async fn request(client: &PollingSocketClient, game_id: &str) {
            client
                .emit_with_ack(GET_RESULT_ID, Some(json!({ "gameId": game_id })))
                .await;
        }

        #[tokio::test]
        async fn host_gets_the_result_id_after_ending_early() {
            let registry = empty_registry().await;
            let (game_id, _) = scored_game(&registry, Some(7)).await;
            let (client, socket, ctx, server) =
                connect_with_role(7, "user", "host", registry.clone()).await;
            let _server = AbortOnDrop(server);
            register(&socket, ctx);
            client
                .emit_with_ack(END_GAME, Some(json!({ "gameId": game_id })))
                .await;
            assert!(through_ack(&client).await.ends_with("431[true]"));
            assert!(registry.read().await.get_game_by_id(&game_id).is_none());
            let result_id = acknowledge(&registry, &game_id).await;
            assert_ne!(result_id, game_id);
            request(&client, &game_id).await;
            assert_eq!(
                through_ack(&client).await,
                format!("431{}", json!([result_id]))
            );
        }

        #[tokio::test]
        async fn another_teacher_and_a_foreign_admin_get_null() {
            let registry = empty_registry().await;
            let (game_id, host_token) = scored_game(&registry, Some(7)).await;
            assert!(registry
                .write()
                .await
                .remove_game_with_reason(&game_id, "hostEnded"));
            acknowledge(&registry, &game_id).await;
            for (user_id, role, signed_in) in
                [(8, "user", true), (9, "admin", true), (7, "user", false)]
            {
                let (client, socket, mut ctx, server) =
                    connect_with_role(user_id, role, "same-browser", registry.clone()).await;
                let _server = AbortOnDrop(server);
                if !signed_in {
                    assert!(ctx.require_user().await.is_some());
                    ctx.session_token = None;
                }
                register(&socket, ctx);
                client
                    .emit_with_ack(
                        GET_RESULT_ID,
                        Some(json!({ "gameId": game_id, "hostToken": host_token })),
                    )
                    .await;
                assert_eq!(through_ack(&client).await, "431[null]");
            }
        }

        #[tokio::test]
        async fn game_without_owner_gives_null() {
            let registry = empty_registry().await;
            let (game_id, _) = scored_game(&registry, None).await;
            assert!(registry
                .write()
                .await
                .remove_game_with_reason(&game_id, "hostEnded"));
            acknowledge(&registry, &game_id).await;
            let (client, socket, ctx, server) =
                connect_with_role(7, "admin", "same-browser", registry).await;
            let _server = AbortOnDrop(server);
            register(&socket, ctx);
            request(&client, &game_id).await;
            assert_eq!(through_ack(&client).await, "431[null]");
        }

        #[tokio::test]
        async fn answer_waits_for_the_database() {
            let registry = empty_registry().await;
            let (game_id, _) = scored_game(&registry, Some(7)).await;
            assert!(registry
                .write()
                .await
                .remove_game_with_reason(&game_id, "hostEnded"));
            let (client, socket, ctx, server) =
                connect_with_role(7, "user", "host", registry.clone()).await;
            let _server = AbortOnDrop(server);
            register(&socket, ctx);
            request(&client, &game_id).await;
            let answer = through_ack(&client);
            tokio::pin!(answer);
            assert!(tokio::time::timeout(Duration::from_millis(30), &mut answer)
                .await
                .is_err());
            let result_id = acknowledge(&registry, &game_id).await;
            assert_eq!(answer.await, format!("431{}", json!([result_id])));
        }

        #[tokio::test]
        async fn unconfirmed_result_times_out_after_five_seconds() {
            let registry = empty_registry().await;
            let (game_id, _) = scored_game(&registry, Some(7)).await;
            assert!(registry
                .write()
                .await
                .remove_game_with_reason(&game_id, "hostEnded"));
            let (_, _, ctx, server) = connect_with_role(7, "user", "host", registry).await;
            let _server = AbortOnDrop(server);
            tokio::time::pause();
            let started = tokio::time::Instant::now();

            assert_eq!(result_id_for_manager(&ctx, &game_id).await, None);
            assert!(
                (Duration::from_secs(5)..Duration::from_millis(5010)).contains(&started.elapsed())
            );
        }

        #[tokio::test]
        async fn only_the_last_500_confirmed_result_ids_are_retained() {
            let registry = empty_registry().await;
            let mut games = Vec::new();
            for _ in 0..501 {
                let (game_id, _) = scored_game(&registry, Some(7)).await;
                assert!(registry.write().await.remove_game(&game_id));
                let result_id = acknowledge(&registry, &game_id).await;
                games.push((game_id, result_id));
            }
            assert_eq!(
                GameRegistry::wait_for_result_id(&registry, &games[0].0, 7).await,
                None
            );
            for (game_id, result_id) in &games[1..] {
                let found = GameRegistry::wait_for_result_id(&registry, game_id, 7)
                    .await
                    .unwrap();
                assert_eq!(&found.to_string(), result_id);
            }
        }

        #[tokio::test]
        async fn finished_status_never_contains_the_result_id() {
            let registry = empty_registry().await;
            let (game_id, _) = scored_game(&registry, Some(7)).await;
            let (clients, io, sockets, server) = PollingSocketClient::connect_many(3).await;
            let _server = AbortOnDrop(server);
            let game = registry.read().await.get_game_by_id(&game_id).unwrap();
            {
                let mut game = game.lock().unwrap();
                game.manager_socket_id = sockets[0].id.to_string();
                game.players[0].id = sockets[1].id.to_string();
                game.engine.players[0].id = sockets[1].id.to_string();
            }
            sockets[2].join(format!("display:{game_id}")).unwrap();
            crate::socket::lifecycle::finish_and_broadcast(&io, &game, &game_id, None).await;

            assert!(registry.write().await.remove_game(&game_id));
            let result_id = acknowledge(&registry, &game_id).await;
            for client in clients {
                let packets = client.poll_events().await;
                assert!(
                    packets
                        .iter()
                        .any(|(event, data)| *event == constants::game::STATUS
                            && data["name"] == "FINISHED"),
                    "{packets:?}"
                );
                let wire = json!(packets).to_string();
                assert!(
                    !wire.contains(&result_id) && !wire.contains("resultId"),
                    "{wire}"
                );
            }
        }
    }

    #[tokio::test]
    async fn console_releases_control_without_removing_or_parking_the_game() {
        use crate::socket::manager::auth;
        use crate::socket::status_emit::tests::PollingSocketClient;
        use crate::socket::test_support::{empty_registry, AbortOnDrop};
        use crate::state::{
            get_now_ms,
            snapshot::{game_from_snapshot, game_to_snapshot},
        };
        use constants::manager::{LEAVE, RECONNECT, SUCCESS_RECONNECT};

        let (clients, io, sockets, server) = PollingSocketClient::connect_many(2).await;
        let _server = AbortOnDrop(server);
        let registry = empty_registry().await;
        let quiz = crate::state::QuizFixture::load().unwrap();
        let ctx = HandlerCtx {
            registry: registry.clone(),
            io,
            client_id: "console".into(),
            db_pool: None,
            session_token: Some(crate::socket::p1_test_session(7, "user")),
            satellite_token: None,
            user_cache: std::sync::Arc::new(RwLock::new(None)),
        };
        let phone = HandlerCtx {
            client_id: "phone".into(),
            ..ctx.clone()
        };
        auth::register(&sockets[0], ctx.clone());
        auth::register(&sockets[1], phone);
        register(&sockets[0], ctx.clone());
        for (phase, reclaim) in [
            (GamePhase::ShowRoom, false),
            (GamePhase::SelectAnswer, false),
            (GamePhase::SelectAnswer, true),
        ] {
            let id = {
                let mut reg = registry.write().await;
                reg.quizzes.insert("q".into(), quiz.clone());
                let (id, _, _) = reg
                    .create_game(
                        sockets[0].id.to_string(),
                        Some("q".into()),
                        ctx.client_id.clone(),
                        Some(7),
                        false,
                        json!({ "enabled": false }),
                        None,
                    )
                    .unwrap();
                let game = reg.get_game_by_id(&id).unwrap();
                let mut game = game.lock().unwrap();
                game.engine.phase = phase;
                game.last_activity_ms = 0;
                id
            };
            // A slow session lookup must not reclaim the controls after the switch.
            let cap = crate::db::users::session_cap_for(7).write_owned().await;
            clients[0].emit(RECONNECT, json!({ "gameId": id })).await;
            clients[0]
                .emit_with_ack(LEAVE, Some(json!({ "detachGameId": id })))
                .await;
            drop(cap);
            let packets = through_ack(&clients[0]).await;
            assert!(packets.contains(SUCCESS_RECONNECT), "{packets}");
            assert!(packets.ends_with("431[true]"), "{packets}");
            assert!(!packets.contains(constants::game::RESET));
            {
                let mut reg = registry.write().await;
                reg.evict_stale_games(&ctx.io);
                assert!(!reg.empty_games_contains(&id));
                assert_eq!(reg.hosting_sessions(&ctx.io), (vec![], vec![]));
                let game = reg
                    .get_game_by_id(&id)
                    .expect("game must survive the console switch");
                {
                    let mut game = game.lock().unwrap();
                    assert_eq!(game.engine.phase, phase);
                    assert!(game.manager_socket_id.is_empty());
                    assert!(game.manager_session.is_none());
                    assert!(game.last_activity_ms > 0);
                    assert_eq!(game.console_detached_at_ms, Some(game.last_activity_ms));
                    let restored = game_from_snapshot(&game_to_snapshot(&game)).unwrap();
                    assert_eq!(restored.console_detached_at_ms, game.console_detached_at_ms);

                    // A stale game is still resumable near the end of the console grace.
                    game.last_activity_ms = 0;
                    game.console_detached_at_ms = Some(get_now_ms() - 59 * 60 * 1_000);
                }
                reg.evict_stale_games(&ctx.io);
                assert!(reg.get_game_by_id(&id).is_some());
            }
            assert!(sockets[0].connected());
            let display = format!("display:{id}");
            assert!(sockets[0]
                .rooms()
                .unwrap()
                .iter()
                .all(|r| r.as_ref() != id && r.as_ref() != display));
            if reclaim {
                clients[1].emit(RECONNECT, json!({ "gameId": id })).await;
                assert_eq!(
                    wait_for(&clients[1], SUCCESS_RECONNECT).await["hasControl"],
                    true
                );
                let mut reg = registry.write().await;
                let game = reg.get_game_by_id(&id).unwrap();
                assert!(game.lock().unwrap().console_detached_at_ms.is_none());
                reg.evict_stale_games(&ctx.io);
                assert!(reg.remove_game(&id));
            } else {
                sockets[1].join(id.clone()).unwrap();
                let mut reg = registry.write().await;
                let game = reg.get_game_by_id(&id).unwrap();
                let now = get_now_ms();
                {
                    let mut game = game.lock().unwrap();
                    // The detach deadline holds even with recent game activity.
                    game.last_activity_ms = now;
                    game.console_detached_at_ms = Some(now - 60 * 60 * 1_000);
                }
                reg.evict_stale_games(&ctx.io);
                assert!(reg.get_game_by_id(&id).is_none());
                drop(reg);
                assert_reset(&clients[1], "errors:game.managerDisconnected", &id).await;
            }
        }
    }

    #[tokio::test]
    async fn leave_detaches_host_from_parked_game() {
        use crate::socket::status_emit::broadcast_status;
        use crate::socket::test_support::{connect_with_role, empty_registry, AbortOnDrop};
        use constants::game::{RESET, STATUS};
        use constants::manager::{GAMES_DATA, LEAVE, LIST_GAMES};
        use razzoozle_protocol::quizz::Quizz;
        use razzoozle_protocol::status::{GameStatus, ShowRoomData};
        use std::collections::HashMap;
        use std::time::Duration;

        let registry = empty_registry().await;
        let (client, socket, ctx, server) =
            connect_with_role(7, "lehrkraft", "host-browser", registry.clone()).await;
        let _server = AbortOnDrop(server);
        register(&socket, ctx.clone());

        let create_game = |registry: &mut GameRegistry| {
            registry
                .create_game(
                    socket.id.to_string(),
                    Some("q".into()),
                    "host-browser".into(),
                    Some(7),
                    false,
                    json!({ "enabled": false }),
                    None,
                )
                .unwrap()
                .0
        };
        let (old_game_id, old_game) = {
            let mut registry = registry.write().await;
            registry.reload_quizzes(HashMap::from([(
                "q".into(),
                Quizz {
                    subject: "GX2".into(),
                    questions: vec![],
                    archived: None,
                    theme_id: None,
                    cover: None,
                },
            )]));
            let id = create_game(&mut registry);
            let game = registry.get_game_by_id(&id).unwrap();
            (id, game)
        };
        {
            let mut game = old_game.lock().unwrap();
            game.engine.phase = GamePhase::SelectAnswer;
            for player in 0..30 {
                let id = format!("player-{player}");
                game.add_player(id.clone(), id.clone(), id, None).unwrap();
            }
        }
        let old_display_room = format!("display:{old_game_id}");
        socket
            .join([old_game_id.clone(), old_display_room.clone()])
            .unwrap();
        client.emit(LEAVE, json!({ "gameId": old_game_id })).await;
        tokio::time::timeout(Duration::from_secs(2), async {
            while !registry.read().await.empty_games_contains(&old_game_id) {
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
        })
        .await
        .expect("running game was not parked");

        let new_game_id = {
            let mut registry = registry.write().await;
            create_game(&mut registry)
        };
        socket
            .join([new_game_id.clone(), format!("display:{new_game_id}")])
            .unwrap();

        client.emit_without_payload(LIST_GAMES).await;
        let (_, rows) = client
            .poll_events()
            .await
            .into_iter()
            .find(|(name, _)| name == GAMES_DATA)
            .expect("games list never arrived");
        let parked = rows
            .as_array()
            .unwrap()
            .iter()
            .find(|row| row["gameId"] == old_game_id)
            .expect("parked game missing from the list");
        assert_eq!(parked["playerCount"], 30);

        let old_room_count = socket
            .rooms()
            .unwrap()
            .iter()
            .filter(|room| room.as_ref() == old_game_id || room.as_ref() == old_display_room)
            .count();
        broadcast_status(
            &ctx.io,
            &old_game,
            &old_game_id,
            &GameStatus::ShowRoom(ShowRoomData {
                text: "game:waitingForPlayers".into(),
                invite_code: None,
                team_mode: None,
                team_count: None,
            }),
        );
        remove_game_and_reset(&registry, &ctx.io, &old_game_id).await;
        socket.emit("gx2:probe", &true).unwrap();

        let received_old_events = tokio::time::timeout(Duration::from_secs(2), async {
            let mut count = 0;
            loop {
                let events = client.poll_events().await;
                count += events
                    .iter()
                    .filter(|(name, _)| name == STATUS || name == RESET)
                    .count();
                if events.iter().any(|(name, _)| name == "gx2:probe") {
                    break count;
                }
            }
        })
        .await
        .expect("probe never arrived");
        assert_eq!(
            (
                parked["managerConnected"].as_bool(),
                old_room_count,
                received_old_events,
            ),
            (Some(false), 0, 0),
            "the host must be disconnected from the parked game, its rooms and its events",
        );
    }

    /// Even without a console switch, opening another game must end this
    /// socket's tie to the previous one, whichever way it is opened.
    #[tokio::test]
    async fn opening_another_game_detaches_the_host_from_the_previous_one() {
        use crate::socket::test_support::{connect_with_role, empty_registry, AbortOnDrop};
        use constants::game::{CREATE, RESET};
        use constants::manager::{END_GAME, GAME_CREATED, RECONNECT, SUCCESS_RECONNECT};
        use razzoozle_protocol::quizz::Quizz;
        use std::collections::HashMap;

        let registry = empty_registry().await;
        let quiz = Quizz {
            subject: "TE4".into(),
            questions: vec![],
            archived: None,
            theme_id: None,
            cover: None,
        };
        registry
            .write()
            .await
            .reload_quizzes(HashMap::from([("q".into(), quiz)]));
        let (client, socket, ctx, server) =
            connect_with_role(7, "lehrkraft", "host-browser", registry.clone()).await;
        let _server = AbortOnDrop(server);
        crate::socket::game::register(&socket, ctx.clone());
        crate::socket::manager::auth::register(&socket, ctx.clone());
        register(&socket, ctx.clone());

        let answer = |event: &'static str| {
            let client = &client;
            async move {
                loop {
                    let events = client.poll_events().await;
                    assert!(events.iter().all(|(name, _)| name != RESET), "{events:?}");
                    if let Some((_, data)) = events.into_iter().find(|(name, _)| name == event) {
                        break data["gameId"].as_str().unwrap().to_string();
                    }
                }
            }
        };
        let session = ctx.session_hash().unwrap();
        let assert_leads_only = |game_id: String| {
            let (registry, socket, io, session) = (&registry, &socket, &ctx.io, &session);
            async move {
                let registry = registry.read().await;
                let mut rooms: Vec<String> = socket
                    .rooms()
                    .unwrap()
                    .iter()
                    .map(ToString::to_string)
                    .filter(|room| *room != socket.id.to_string())
                    .collect();
                rooms.sort_by_key(String::len);
                assert_eq!(rooms, [game_id.clone(), format!("display:{game_id}")]);
                assert_eq!(
                    registry.hosting_sessions(io),
                    (vec![session.clone()], vec![])
                );
            }
        };

        client.emit(CREATE, json!("q")).await;
        let first = answer(GAME_CREATED).await;
        assert_leads_only(first.clone()).await;
        client.emit(CREATE, json!("q")).await;
        let second = answer(GAME_CREATED).await;
        assert_leads_only(second.clone()).await;

        // A reader queued between two takeovers must see the first one complete.
        let guard = registry.write().await;
        let first_payload = json!({ "gameId": first });
        let second_payload = json!({ "gameId": second });
        use crate::socket::manager::auth::reconnect_session;
        tokio::join!(biased;
            reconnect_session(&socket, &ctx, &first_payload),
            assert_leads_only(first.clone()),
            reconnect_session(&socket, &ctx, &second_payload),
            async { drop(guard) },
        );
        assert_leads_only(second.clone()).await;
        socket.emit("te4:ready", &true).unwrap();
        wait_for(&client, "te4:ready").await;

        client.emit(RECONNECT, json!({ "gameId": first })).await;
        assert_eq!(answer(SUCCESS_RECONNECT).await, first);
        assert_leads_only(first.clone()).await;

        // An explicit END_GAME also confirms the off-screen game by ID.
        for id in [second, first] {
            client.emit(END_GAME, json!({ "gameId": id })).await;
            assert_reset(&client, "errors:game.managerDisconnected", &id).await;
        }
    }

    #[tokio::test]
    async fn p1_teacher_sees_only_own_games() {
        use crate::db::users::AuthUser;
        use crate::state::GameRegistry;
        use razzoozle_protocol::quizz::Quizz;
        use std::collections::HashMap;

        let quiz = Quizz {
            subject: "P1".into(),
            questions: vec![],
            archived: None,
            theme_id: None,
            cover: None,
        };
        let mut registry = GameRegistry::new(&None, quiz.clone()).await;
        registry.reload_quizzes(HashMap::from([("q".into(), quiz)]));
        let low = serde_json::json!({ "enabled": false });
        let (_, pin_own, _) = registry
            .create_game(
                "sock-own".into(),
                Some("q".into()),
                "client-own".into(),
                Some(7),
                false,
                low.clone(),
                None,
            )
            .unwrap();
        let (_, pin_other, _) = registry
            .create_game(
                "sock-other".into(),
                Some("q".into()),
                "client-other".into(),
                Some(9),
                false,
                low.clone(),
                None,
            )
            .unwrap();
        let (_, pin_legacy, _) = registry
            .create_game(
                "sock-legacy".into(),
                Some("q".into()),
                "client-own".into(),
                None,
                false,
                low,
                None,
            )
            .unwrap();

        let pins = |user: &AuthUser, client: &str| {
            registry
                .get_all_games()
                .iter()
                .filter_map(|game_ref| {
                    let game = game_ref.lock().unwrap();
                    game_visible_to_manager(&game, client, user).then(|| game.invite_code.clone())
                })
                .collect::<Vec<_>>()
        };

        let teacher = AuthUser {
            user_id: 7,
            role: "lehrkraft".into(),
        };
        let seen = pins(&teacher, "client-own");
        assert!(seen.contains(&pin_own));
        assert!(
            !seen.contains(&pin_legacy),
            "game without owner_user_id leaked via the browser id"
        );
        assert!(
            !seen.contains(&pin_other),
            "foreign running game pin leaked"
        );
        let same_browser = AuthUser {
            user_id: 8,
            role: "lehrkraft".into(),
        };
        let seen_other_teacher = pins(&same_browser, "client-own");
        assert!(
            seen_other_teacher.is_empty(),
            "another teacher on the same browser saw pins: {seen_other_teacher:?}"
        );

        let admin = AuthUser {
            user_id: 1,
            role: "admin".into(),
        };
        let seen_admin = pins(&admin, "client-admin");
        assert!(seen_admin.contains(&pin_own));
        assert!(seen_admin.contains(&pin_other));
        assert!(seen_admin.contains(&pin_legacy));
    }

    fn invite_pins(payload: &serde_json::Value) -> Vec<String> {
        payload
            .as_array()
            .unwrap()
            .iter()
            .map(|row| row["inviteCode"].as_str().unwrap().to_string())
            .collect()
    }

    #[tokio::test]
    async fn p1_list_games_event_returns_only_owned_pins() {
        use crate::socket::test_support::{connect_with_role, empty_registry, AbortOnDrop};
        use razzoozle_protocol::constants::manager::{GAMES_DATA, LIST_GAMES};
        use razzoozle_protocol::quizz::Quizz;
        use std::collections::HashMap;

        let registry = empty_registry().await;
        let (pin_own, pin_other, pin_legacy) = {
            let mut reg = registry.write().await;
            let quiz = Quizz {
                subject: "P1".into(),
                questions: vec![],
                archived: None,
                theme_id: None,
                cover: None,
            };
            reg.reload_quizzes(HashMap::from([("q".into(), quiz)]));
            let low = serde_json::json!({ "enabled": false });
            let (_, pin_own, _) = reg
                .create_game(
                    "sock-own".into(),
                    Some("q".into()),
                    "shared-browser".into(),
                    Some(7),
                    false,
                    low.clone(),
                    None,
                )
                .unwrap();
            let (_, pin_other, _) = reg
                .create_game(
                    "sock-other".into(),
                    Some("q".into()),
                    "shared-browser".into(),
                    Some(9),
                    false,
                    low.clone(),
                    None,
                )
                .unwrap();
            let (_, pin_legacy, _) = reg
                .create_game(
                    "sock-legacy".into(),
                    Some("q".into()),
                    "shared-browser".into(),
                    None,
                    false,
                    low,
                    None,
                )
                .unwrap();
            (pin_own, pin_other, pin_legacy)
        };

        let (teacher, teacher_socket, teacher_ctx, teacher_server) =
            connect_with_role(7, "lehrkraft", "shared-browser", registry.clone()).await;
        let _teacher_server = AbortOnDrop(teacher_server);
        super::register(&teacher_socket, teacher_ctx);
        teacher.emit_without_payload(LIST_GAMES).await;
        let teacher_pins = invite_pins(
            &teacher
                .poll_events()
                .await
                .into_iter()
                .find(|(event, _)| event == GAMES_DATA)
                .unwrap()
                .1,
        );
        assert_eq!(teacher_pins, vec![pin_own.clone()]);

        let (other, other_socket, other_ctx, other_server) =
            connect_with_role(8, "lehrkraft", "shared-browser", registry.clone()).await;
        let _other_server = AbortOnDrop(other_server);
        super::register(&other_socket, other_ctx);
        other.emit_without_payload(LIST_GAMES).await;
        let other_pins = invite_pins(
            &other
                .poll_events()
                .await
                .into_iter()
                .find(|(event, _)| event == GAMES_DATA)
                .unwrap()
                .1,
        );
        assert!(
            other_pins.is_empty(),
            "same browser, other teacher, pins: {other_pins:?}"
        );

        let (admin, admin_socket, admin_ctx, admin_server) =
            connect_with_role(1, "admin", "shared-browser", registry).await;
        let _admin_server = AbortOnDrop(admin_server);
        super::register(&admin_socket, admin_ctx);
        admin.emit_without_payload(LIST_GAMES).await;
        let admin_pins = invite_pins(
            &admin
                .poll_events()
                .await
                .into_iter()
                .find(|(event, _)| event == GAMES_DATA)
                .unwrap()
                .1,
        );
        assert!(admin_pins.contains(&pin_own));
        assert!(admin_pins.contains(&pin_other));
        assert!(admin_pins.contains(&pin_legacy));
    }

    /// «Spielen» only offers these to go on with. An admin also sees the others.
    #[tokio::test]
    async fn list_games_marks_the_games_of_the_requester() {
        use crate::socket::test_support::{connect_with_role, empty_registry, AbortOnDrop};
        use razzoozle_protocol::constants::manager::{GAMES_DATA, LIST_GAMES};
        use razzoozle_protocol::quizz::Quizz;
        use std::collections::HashMap;

        let registry = empty_registry().await;
        let mut expected = HashMap::new();
        {
            let mut registry = registry.write().await;
            let quiz = Quizz {
                subject: "Brüche".into(),
                questions: vec![],
                archived: None,
                theme_id: None,
                cover: None,
            };
            registry.reload_quizzes(HashMap::from([("q".into(), quiz)]));
            for (owner, own) in [(Some(1), true), (Some(9), false), (None, false)] {
                let (game_id, _, _) = registry
                    .create_game(
                        format!("sock-{owner:?}"),
                        Some("q".into()),
                        "shared-browser".into(),
                        owner,
                        false,
                        json!({ "enabled": false }),
                        None,
                    )
                    .unwrap();
                expected.insert(game_id, own);
            }
        }

        let (admin, socket, ctx, server) =
            connect_with_role(1, "admin", "shared-browser", registry).await;
        let _server = AbortOnDrop(server);
        super::register(&socket, ctx);
        admin.emit_without_payload(LIST_GAMES).await;
        let games = wait_for(&admin, GAMES_DATA).await;
        let marked: HashMap<String, bool> = games
            .as_array()
            .unwrap()
            .iter()
            .map(|game| {
                let id = game["gameId"].as_str().unwrap().to_string();
                (id, game["own"].as_bool().expect("own"))
            })
            .collect();
        assert_eq!(marked, expected);
    }

    async fn wait_for(
        client: &crate::socket::status_emit::tests::PollingSocketClient,
        event: &str,
    ) -> serde_json::Value {
        loop {
            let events = client.poll_events().await;
            if let Some((_, payload)) = events.into_iter().find(|(name, _)| name == event) {
                return payload;
            }
        }
    }

    async fn assert_reset(
        client: &crate::socket::status_emit::tests::PollingSocketClient,
        reason: &str,
        game_id: &str,
    ) {
        let expected = json!([constants::game::RESET, reason, game_id]);
        loop {
            let packets = client.poll_packets().await;
            assert!(
                !packets.contains(constants::manager::SUCCESS_RECONNECT),
                "{packets}"
            );
            let resets: Vec<_> = packets
                .split('\u{1e}')
                .filter(|packet| packet.contains(constants::game::RESET))
                .collect();
            if !resets.is_empty() {
                assert_eq!(resets, [format!("42{expected}")]);
                return;
            }
        }
    }

    /// The host ends a game mid-question: it is gone, and the host and the
    /// child that joined both get the reset that shows them the end.
    #[tokio::test]
    async fn r93a_end_game_saves_scored_rounds_and_tells_the_player() {
        check_host_end_result(false).await;
    }

    #[tokio::test]
    async fn r94a_host_end_saves_flower_battle_winner_below_stage_10() {
        check_host_end_result(true).await;
    }

    async fn check_host_end_result(flower_battle: bool) {
        use crate::socket::status_emit::tests::PollingSocketClient;
        use crate::socket::test_support::{empty_registry, AbortOnDrop};
        use razzoozle_protocol::constants::{game, manager, player};

        let registry = empty_registry().await;
        let quiz = crate::state::QuizFixture::load().unwrap();
        let game_id = {
            let mut reg = registry.write().await;
            reg.reload_quizzes(std::collections::HashMap::from([("q".into(), quiz)]));
            let low = json!({ "enabled": false });
            reg.create_game(
                "closed-socket".into(),
                Some("q".into()),
                "host-browser".into(),
                Some(7),
                false,
                low,
                None,
            )
            .unwrap()
            .0
        };
        let (clients, io, sockets, server) = PollingSocketClient::connect_many(2).await;
        let _server = AbortOnDrop(server);
        let ctx = |client_id: &str, session_token| HandlerCtx {
            registry: registry.clone(),
            io: io.clone(),
            client_id: client_id.into(),
            db_pool: None,
            session_token,
            satellite_token: None,
            user_cache: std::sync::Arc::new(RwLock::new(None)),
        };
        let session = crate::socket::p1_test_session(7, "lehrkraft");
        crate::socket::manager::register(&sockets[0], ctx("host-browser", Some(session)));
        crate::socket::player::register(&sockets[1], ctx("tablet", None));

        let login = json!({ "gameId": game_id, "data": { "username": "Ada" } });
        clients[1].emit(player::LOGIN, login).await;
        wait_for(&clients[1], game::SUCCESS_JOIN).await;
        let expected_player_id = {
            let reg = registry.read().await;
            let game_ref = reg.get_game_by_id(&game_id).unwrap();
            let mut running = game_ref.lock().unwrap();
            running.engine.start().unwrap();
            running.engine.show_question(0).unwrap();
            running.engine.open_answers().unwrap();
            running
                .engine
                .record_answer("tablet", Some(1), None, None)
                .unwrap();
            running
                .engine
                .reveal(razzoozle_protocol::status::ScoringMode::Speed)
                .unwrap();
            running.engine.leaderboard_view().unwrap();
            running.engine.next_or_finish().unwrap();
            running.engine.open_answers().unwrap();
            running
                .engine
                .record_answer("tablet", Some(0), None, None)
                .unwrap();
            assert_eq!(leave_action(running.engine.phase), LeaveAction::Park);
            if flower_battle {
                running.selected_modes.experience_mode =
                    Some(razzoozle_protocol::game::ExperienceMode::FlowerBattle);
                running.engine.players[0].team_id = Some("red".into());
                running.flower_battle_effects.set_stage("red", 3);
                running.flower_battle_effects.set_stage("blue", 6);
            }
            running.engine.result_player_ids["tablet"].clone()
        };

        // The host is still authenticating and has not rejoined the room.
        let cap = crate::db::users::session_cap_for(7).write_owned().await;
        clients[0]
            .emit(manager::RECONNECT, json!({ "gameId": game_id }))
            .await;
        clients[0]
            .emit(manager::END_GAME, json!({ "gameId": game_id }))
            .await;

        for client in &clients {
            assert_reset(client, "errors:game.managerDisconnected", &game_id).await;
        }
        drop(cap);
        assert_reset(&clients[0], "errors:game.expired", &game_id).await;
        let registry = registry.read().await;
        assert!(registry.get_game_by_id(&game_id).is_none());
        let result = serde_json::to_value(registry.pending_result(&game_id).unwrap()).unwrap();
        let player_id = &result["players"][0]["playerId"];
        assert_eq!(player_id, &json!(expected_player_id));
        assert_eq!(
            result["players"],
            json!([{"username": "Ada", "points": 1100, "rank": 1, "playerId": player_id}])
        );
        assert_eq!(result["questions"].as_array().unwrap().len(), 1);
        assert_eq!(result["recap"]["endReason"], "hostEnded");
        if flower_battle {
            let teams = &result["recap"]["flowerBattleStandings"];
            assert_eq!(
                teams[0],
                json!({"teamId": "blue", "points": 0, "playerCount": 0, "growthStage": 6, "rank": 1})
            );
            assert_eq!(teams[1]["teamId"], "red");
        }
    }

    #[tokio::test]
    async fn r92a_ended_question_cannot_overwrite_the_next_lobby() {
        use crate::socket::test_support::{connect_with_role, empty_registry, AbortOnDrop};
        use constants::{game, manager};
        use std::time::Duration;

        let registry = empty_registry().await;
        let mut quiz = crate::state::QuizFixture::load().unwrap();
        quiz.questions[0].time = 12;
        registry
            .write()
            .await
            .reload_quizzes(std::collections::HashMap::from([("q".into(), quiz)]));
        let (client, socket, ctx, server) =
            connect_with_role(7, "lehrkraft", "host-browser", registry.clone()).await;
        let _server = AbortOnDrop(server);
        let io = ctx.io.clone();
        crate::socket::game::register(&socket, ctx.clone());
        register(&socket, ctx);

        client.emit(game::CREATE, json!("q")).await;
        let created = wait_for(&client, manager::GAME_CREATED).await;
        let first = created["gameId"].as_str().unwrap().to_owned();
        let game_ref = registry.read().await.get_game_by_id(&first).unwrap();
        {
            let mut game = game_ref.lock().unwrap();
            game.add_player("child-socket".into(), "child".into(), "Ada".into(), None)
                .unwrap();
            game.engine.start().unwrap();
        }

        tokio::time::pause();
        let mut lifecycle = tokio::spawn(crate::socket::lifecycle::run_game_lifecycle(
            io,
            registry.clone(),
            first.clone(),
        ));
        tokio::time::sleep(Duration::from_secs(7)).await;
        assert_eq!(
            game_ref.lock().unwrap().engine.phase,
            GamePhase::SelectAnswer
        );
        tokio::time::resume();
        client
            .emit(manager::END_GAME, json!({ "gameId": first }))
            .await;
        assert_reset(&client, "errors:game.managerDisconnected", &first).await;

        tokio::time::pause();
        let stopped = tokio::time::timeout(Duration::from_millis(100), &mut lifecycle).await;
        tokio::time::resume();
        client.emit(game::CREATE, json!("q")).await;
        let created = wait_for(&client, manager::GAME_CREATED).await;
        let second = created["gameId"].as_str().unwrap();
        assert_ne!(second, first);
        tokio::time::pause();
        tokio::time::sleep(Duration::from_secs(12)).await;
        tokio::time::resume();
        socket.emit("r92a:probe", &true).unwrap();
        loop {
            let events = client.poll_events().await;
            assert!(
                !events.iter().any(|(event, _)| event == game::STATUS),
                "the old game sent a status to the new lobby: {events:?}"
            );
            if events.iter().any(|(event, _)| event == "r92a:probe") {
                break;
            }
        }
        assert_eq!(
            game_ref.lock().unwrap().engine.phase,
            GamePhase::SelectAnswer,
            "the ended question was revealed after the new lobby opened"
        );
        assert_eq!(
            registry
                .read()
                .await
                .get_game_by_id(second)
                .unwrap()
                .lock()
                .unwrap()
                .engine
                .phase,
            GamePhase::ShowRoom
        );
        stopped
            .expect("END_GAME must wake the current wait")
            .unwrap();
    }
}
