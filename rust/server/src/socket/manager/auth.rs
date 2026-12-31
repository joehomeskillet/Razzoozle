//! LOGOUT, RECONNECT — manager session handlers
//!
//! Reconnect accepts DB-session auth (host) **or** a valid satellite handshake
//! token (display kiosk). Satellite joins are display-only: they enter
//! `display:{gameId}` for `game:experience` and never steal `manager_socket_id`.
//! A display paired by code or PIN gets its join snapshot again, nothing else.

use super::super::HandlerCtx;
use crate::socket::auth;
use crate::socket::display;
use crate::socket::status_emit;
use crate::state::socket_role;
use razzoozle_protocol::constants;
use socketioxide::extract::{AckSender, Data, SocketRef};
use tracing::warn;

pub fn register(socket: &SocketRef, ctx: HandlerCtx) {
    register_logout(socket, ctx.clone());
    register_reconnect(socket, ctx.clone());
}

fn register_logout(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::manager::LOGOUT, {
        let ctx = ctx.clone();

        // The client emits `manager:logout` with no payload. A `Data<T>` extractor
        // then never calls the handler, so the session row and the socket cache
        // would stay valid. AckSender works with or without a payload.
        move |socket: SocketRef, ack: AckSender| {
            let ctx = ctx.clone();

            tokio::spawn(async move {
                // Revoke only the token from this handshake. Other sessions remain valid.
                let (Some(pool), Some(token)) = (&ctx.db_pool, &ctx.session_token) else {
                    ack.send(&false).ok();
                    return;
                };
                if crate::db::users::delete_session(pool, token).await.is_err() {
                    warn!("Failed to revoke manager session during logout");
                    ack.send(&false).ok();
                    return;
                }

                *ctx.user_cache.write().await = None;
                ack.send(&true).ok();
                // Close the namespace so an in-flight auth lookup cannot reuse this socket.
                socket.disconnect().ok();
            });
        }
    });
}

/// WP #959 — reconnect may proceed when either a session user or a valid
/// satellite token is present. Pure session-less sockets are denied.
pub(crate) fn reconnect_auth_allowed(has_user: bool, satellite_ok: bool) -> bool {
    has_user || satellite_ok
}

/// WP #959 — whether this reconnect should claim the single `manager_socket_id`.
///
/// - Display-only reconnects never claim the manager slot.
/// - Host claims when the previous manager socket is free or is this socket.
/// - Host with another live manager socket joins display-only (no hard RESET)
///   so a second tab / satellite SPA can still receive `game:experience`.
pub(crate) fn reconnect_claims_manager(
    display_only: bool,
    same_socket: bool,
    previous_manager_alive: bool,
) -> bool {
    if display_only {
        return false;
    }
    same_socket || !previous_manager_alive
}

fn register_reconnect(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::manager::RECONNECT, {
        let ctx = ctx.clone();
        let ops = crate::socket::SocketOps::of(socket);

        move |socket: SocketRef, Data::<serde_json::Value>(payload)| {
            let ctx = ctx.clone();

            ops.spawn(async move {
                // WP #959 — session host OR satellite token (handshake).
                // Previously require_user-only silently blocked pure kiosks
                // before they could join display:{gameId} / get the envelope.
                reconnect_session(&socket, &ctx, &payload).await;
            });
        }
    });
}

pub(in crate::socket) async fn reconnect_session(
    socket: &SocketRef,
    ctx: &HandlerCtx,
    payload: &serde_json::Value,
) {
    let satellite_ok = auth::can_authorize_display_event(ctx);
    let game_id_opt = payload.get("gameId").and_then(|v| v.as_str());
    let socket_id = socket.id.to_string();
    let paired_display =
        socket_role::role_of(&socket_id) == Some(socket_role::VerifiedRole::Display);
    let display_only = satellite_ok
        || paired_display
        || payload.get("displayOnly").and_then(|v| v.as_bool()) == Some(true);
    let (user, _claim) = if display_only {
        (ctx.recheck_user().await.ok().flatten(), None)
    } else {
        match ctx.claim_host_session().await {
            Ok(Some((user, claim))) => (Some(user), Some(claim)),
            _ => (None, None),
        }
    };

    if !reconnect_auth_allowed(user.is_some(), satellite_ok) {
        // A beamer paired by code or PIN has neither, but its
        // pairing entitles it to the snapshot of that one game.
        if let Some(game_id) = game_id_opt {
            if display::resend_join_snapshot(socket, &ctx.registry, game_id).await {
                return;
            }
        }
        warn!(
            "manager:unauthorized event=reconnect check=require_user_or_satellite socketId={} satellite={}",
            socket.id, satellite_ok
        );
        socket
            .emit(constants::manager::UNAUTHORIZED, &serde_json::json!([]))
            .ok();
        return;
    }

    let Some(game_id) = game_id_opt else {
        return;
    };

    // Serialize lookup through room join and session assignment with game
    // removal, creation and other takeovers on the same socket.
    let mut registry = ctx.registry.write().await;
    let Some(game_ref) = registry.get_game_by_id(game_id) else {
        socket
            .emit(constants::game::RESET, &("errors:game.expired", game_id))
            .ok();

        return;
    };

    // The replay validates an existing pairing against the target game.
    // Without a pairing or satellite token, require game ownership.
    if !satellite_ok && !paired_display {
        let is_owner = {
            let game = game_ref.lock().unwrap();
            crate::is_game_host(&game, payload, &ctx.client_id, user.as_ref())
        };

        if !is_owner {
            // Beamer browser signed in as somebody other than the host.
            drop(registry);
            if display::resend_join_snapshot(socket, &ctx.registry, game_id).await {
                return;
            }
            socket
                .emit(constants::game::RESET, &("errors:game.expired", game_id))
                .ok();

            return;
        }

        if !display_only {
            if !socket.connected() {
                return;
            }
            if let Err(held_role) =
                socket_role::try_claim(&socket_id, socket_role::VerifiedRole::Manager)
            {
                warn!(?held_role, "manager reconnect role conflict");
                socket
                    .emit(constants::manager::UNAUTHORIZED, &serde_json::json!([]))
                    .ok();
                return;
            }
        }
    }

    let previous_socket_id = {
        let game = game_ref.lock().unwrap();
        game.manager_socket_id.clone()
    };

    // `previousSocketId` is the last connection the server confirmed to this very
    // tab. After a network drop the server may keep it alive until the ping
    // timeout; the returning host must replace it, or its commands stay denied.
    let same_socket = previous_socket_id == socket_id
        || payload.get("previousSocketId").and_then(|v| v.as_str())
            == Some(previous_socket_id.as_str());
    let previous_manager_alive = if same_socket {
        false
    } else if let Ok(sid) = previous_socket_id.parse() {
        ctx.io.get_socket(sid).is_some()
    } else {
        false
    };

    // A duplicate's first request can arrive just after the old socket closes.
    // Keep its ID available for the original tab's handoff.
    let preserve_host = !previous_socket_id.is_empty()
        && payload.get("preserveHost").and_then(|v| v.as_bool()) == Some(true);
    let claim_manager = reconnect_claims_manager(
        display_only,
        same_socket,
        previous_manager_alive || preserve_host,
    );

    if !claim_manager {
        if let Some(other) = registry.get_game_by_socket_id(&socket_id) {
            let other = other.lock().unwrap();
            if other.game_id != game_id && other.manager_socket_id == socket_id {
                socket
                    .emit(
                        constants::game::RESET,
                        &(
                            "errors:game.managerAlreadyConnected",
                            game_id,
                            other.game_id.as_str(),
                        ),
                    )
                    .ok();
                return;
            }
        }
    }

    // Paired displays switch rooms through pairing. For other authorized
    // reconnects, finish old-room broadcasts before sending the new snapshot.
    if !paired_display {
        super::games_list::detach_from_other_games(socket, &registry, game_id);
    }

    // Pre-#959 host dual-tab got hard RESET managerAlreadyConnected and
    // never joined display:{gameId} — so no live experience + no 939B
    // resend. A satellite or a non-claiming host without another game
    // falls through to the display-room join + envelope resend below.
    if !claim_manager && !display_only && previous_manager_alive {
        // Host second view: do not steal the manager slot; still join
        // display rooms so the garden envelope reaches this socket.
        tracing::info!(
            "manager:reconnect display-only join (manager slot held) gameId={} socketId={}",
            game_id,
            socket_id
        );
    }

    // No await below: manager slot update, room membership,
    // SUCCESS_RECONNECT/player count, and current experience replay
    // serialize with live experience emits under one Game guard.
    // Keep auth role separate from manager-slot ownership: a second
    // host tab may be display-only but still owns authoritative STATUS,
    // while a display gets only the projected state.
    status_emit::complete_manager_reconnect(socket, &game_ref, claim_manager, !display_only);

    // Of two hosts that take over at once, the one that holds the controls counts.
    if claim_manager {
        let mut game = game_ref.lock().unwrap();
        if game.manager_socket_id != socket_id {
            return;
        }
        // Keep the verified host identity current across browser restarts.
        game.manager_client_id = Some(ctx.client_id.clone());
        game.manager_session = ctx.session_hash();
        game.console_detached_at_ms = None;
        drop(game);
        registry.reactivate_game(game_id.to_owned());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn read_only_tab_stops_receiving_events_from_the_previous_game() {
        use crate::socket::status_emit::tests::PollingSocketClient;
        use crate::socket::test_support::{empty_registry, AbortOnDrop};
        use razzoozle_protocol::quizz::Quizz;
        use razzoozle_protocol::status::{GameStatus, ShowRoomData};
        use std::sync::Arc;
        use tokio::sync::RwLock;

        let (clients, io, sockets, server) = PollingSocketClient::connect_many(3).await;
        let _server = AbortOnDrop(server);
        let registry = empty_registry().await;
        let games = {
            let mut reg = registry.write().await;
            reg.quizzes.insert(
                "q".into(),
                Quizz {
                    subject: "Switch".into(),
                    questions: vec![],
                    archived: None,
                    theme_id: None,
                    cover: None,
                },
            );
            [&sockets[0], &sockets[1]].map(|host| {
                reg.create_game(
                    host.id.to_string(),
                    Some("q".into()),
                    "host-client".into(),
                    Some(7),
                    false,
                    serde_json::json!({"enabled": false}),
                    None,
                )
                .unwrap()
                .0
            })
        };
        let ctx = HandlerCtx {
            registry,
            io,
            client_id: "host-client".into(),
            db_pool: None,
            session_token: Some(crate::socket::p1_test_session(7, "user")),
            satellite_token: None,
            user_cache: Arc::new(RwLock::new(None)),
        };
        let spectator = &sockets[2];
        for game_id in &games {
            reconnect_session(spectator, &ctx, &serde_json::json!({"gameId": game_id})).await;
            let events = clients[2].poll_events().await;
            let (_, reply) = events
                .iter()
                .find(|(event, _)| event == constants::manager::SUCCESS_RECONNECT)
                .unwrap();
            assert_eq!(reply["gameId"], game_id.as_str());
            assert_eq!(reply["hasControl"], false);
        }
        for (game_id, host) in games.iter().zip(&sockets) {
            let game = ctx.registry.read().await.get_game_by_id(game_id).unwrap();
            assert_eq!(game.lock().unwrap().manager_socket_id, host.id.to_string());
            status_emit::broadcast_status(
                &ctx.io,
                &game,
                game_id,
                &GameStatus::ShowRoom(ShowRoomData {
                    text: game_id.clone(),
                    invite_code: None,
                    team_mode: None,
                    team_count: None,
                }),
            );
            ctx.io
                .to(format!("display:{game_id}"))
                .emit("test:display-room", game_id)
                .unwrap();
        }
        let events = clients[2].poll_events().await;
        assert_eq!(events.len(), 2, "{events:?}");
        assert_eq!(events[0].0, constants::game::STATUS);
        assert_eq!(events[0].1["data"]["text"], games[1].as_str());
        assert_eq!(
            events[1],
            ("test:display-room".into(), serde_json::json!(games[1]))
        );
        socket_role::release(&spectator.id.to_string());
    }

    #[tokio::test]
    async fn busy_game_keeps_the_previous_game_under_control() {
        use crate::socket::status_emit::tests::PollingSocketClient;
        use crate::socket::test_support::{empty_registry, AbortOnDrop};
        use razzoozle_protocol::quizz::Quizz;
        use razzoozle_protocol::status::{GameStatus, ShowRoomData};
        use std::sync::Arc;
        use tokio::sync::RwLock;

        let (clients, io, sockets, server) = PollingSocketClient::connect_many(2).await;
        let _server = AbortOnDrop(server);
        let registry = empty_registry().await;
        let create = |reg: &mut crate::state::GameRegistry, socket: &SocketRef| {
            reg.create_game(
                socket.id.to_string(),
                Some("q".into()),
                "host-client".into(),
                Some(7),
                false,
                serde_json::json!({"enabled": false}),
                None,
            )
            .unwrap()
            .0
        };
        let (game_a, game_b) = {
            let mut reg = registry.write().await;
            reg.quizzes.insert(
                "q".into(),
                Quizz {
                    subject: "Switch".into(),
                    questions: vec![],
                    archived: None,
                    theme_id: None,
                    cover: None,
                },
            );
            (create(&mut reg, &sockets[0]), create(&mut reg, &sockets[1]))
        };
        let ctx = HandlerCtx {
            registry,
            io,
            client_id: "host-client".into(),
            db_pool: None,
            session_token: Some(crate::socket::p1_test_session(7, "user")),
            satellite_token: None,
            user_cache: Arc::new(RwLock::new(None)),
        };
        let reconnect = |id: &str| serde_json::json!({"gameId": id});
        reconnect_session(&sockets[0], &ctx, &reconnect(&game_a)).await;
        clients[0].poll_events().await;
        let (a, b) = {
            let reg = ctx.registry.read().await;
            (
                reg.get_game_by_id(&game_a).unwrap(),
                reg.get_game_by_id(&game_b).unwrap(),
            )
        };
        let socket_id = sockets[0].id.to_string();
        reconnect_session(&sockets[0], &ctx, &reconnect(&game_b)).await;
        status_emit::broadcast_status(
            &ctx.io,
            &a,
            &game_a,
            &GameStatus::ShowRoom(ShowRoomData {
                text: "Still in A".into(),
                invite_code: None,
                team_mode: None,
                team_count: None,
            }),
        );
        let packets = clients[0].poll_packets().await;
        let events: Vec<serde_json::Value> = packets
            .split('\u{1e}')
            .filter_map(|packet| packet.strip_prefix("42"))
            .map(|packet| serde_json::from_str(packet).unwrap())
            .collect();
        assert_eq!(events.len(), 2, "{packets}");
        assert_eq!(
            events[0],
            serde_json::json!([
                constants::game::RESET,
                "errors:game.managerAlreadyConnected",
                game_b,
                game_a,
            ])
        );
        assert_eq!(events[1][0], constants::game::STATUS);
        assert_eq!(events[1][1]["data"]["text"], "Still in A");
        assert_eq!(
            b.lock().unwrap().manager_socket_id,
            sockets[1].id.to_string()
        );
        {
            let a = a.lock().unwrap();
            assert_eq!(a.manager_socket_id, socket_id);
            assert!(a.manager_session.is_some());
        }
        let display_a = format!("display:{game_a}");
        let display_b = format!("display:{game_b}");
        let rooms = sockets[0].rooms().unwrap();
        assert!(rooms.iter().any(|room| room == game_a.as_str()));
        assert!(rooms.iter().any(|room| room == display_a.as_str()));
        assert!(!rooms.iter().any(|room| room == game_b.as_str()));
        assert!(!rooms.iter().any(|room| room == display_b.as_str()));

        sockets[1].clone().disconnect().unwrap();
        let socket = sockets[0].clone();
        status_emit::set_reconnect_join_hook(
            &game_b,
            Arc::new(move || {
                let rooms = socket.rooms().unwrap();
                assert!(!rooms.iter().any(|room| room == game_a.as_str()));
                assert!(!rooms.iter().any(|room| room == display_a.as_str()));
                let a = a.lock().unwrap();
                assert!(a.manager_socket_id.is_empty());
                assert!(a.manager_session.is_none());
            }),
        );
        reconnect_session(&sockets[0], &ctx, &reconnect(&game_b)).await;
        status_emit::clear_reconnect_join_hook(&game_b);
        let events = clients[0].poll_events().await;
        let (_, reply) = events
            .iter()
            .find(|(event, _)| event == constants::manager::SUCCESS_RECONNECT)
            .unwrap();
        assert_eq!(reply["gameId"], game_b);
        assert_eq!(reply["hasControl"], true);
        assert_eq!(b.lock().unwrap().manager_socket_id, socket_id);
        socket_role::release(&socket_id);
    }

    /// After a network drop the server can still hold the host's old connection.
    /// The returning tab replaces it; another tab of the same host does not.
    #[tokio::test]
    async fn returning_host_replaces_its_own_half_open_connection() {
        use crate::socket::manager::game_flow;
        use crate::socket::status_emit::tests::PollingSocketClient;
        use crate::state::{GameRegistry, QuizFixture};
        use std::sync::Arc;
        use tokio::sync::RwLock;

        let (clients, io, sockets, server) = PollingSocketClient::connect_many(3).await;
        let _server = crate::socket::test_support::AbortOnDrop(server);
        let quiz = QuizFixture::load().unwrap();
        let mut registry = GameRegistry::new(&None, quiz.clone()).await;
        registry.quizzes.insert("quiz".into(), quiz);
        let old_socket_id = sockets[0].id.to_string();
        let (game_id, _, _) = registry
            .create_game(
                old_socket_id.clone(),
                Some("quiz".into()),
                "host-client".into(),
                Some(7),
                false,
                serde_json::json!({ "enabled": false }),
                None,
            )
            .unwrap();
        let game_ref = registry.get_game_by_id(&game_id).unwrap();
        let ctx = HandlerCtx {
            registry: Arc::new(RwLock::new(registry)),
            io,
            client_id: "host-client".into(),
            db_pool: None,
            session_token: Some(crate::socket::p1_test_session(7, "user")),
            satellite_token: None,
            user_cache: Arc::new(RwLock::new(None)),
        };
        let manager_socket = || game_ref.lock().unwrap().manager_socket_id.clone();

        let second_tab = serde_json::json!({ "gameId": game_id });
        reconnect_session(&sockets[1], &ctx, &second_tab).await;
        assert_eq!(manager_socket(), old_socket_id);

        let returning = serde_json::json!({
            "gameId": game_id,
            "previousSocketId": old_socket_id,
        });
        reconnect_session(&sockets[2], &ctx, &returning).await;
        assert_eq!(manager_socket(), sockets[2].id.to_string());

        // B took over from A but its reply never reached the tab. C still names A.
        clients[1].poll_events().await;
        for has_control in [false, true] {
            if has_control {
                sockets[2].clone().disconnect().unwrap();
                let read_only = serde_json::json!({ "gameId": game_id, "displayOnly": true });
                reconnect_session(&sockets[1], &ctx, &read_only).await;
                let events = clients[1].poll_events().await;
                assert!(events.iter().any(|(event, reply)| {
                    event == constants::manager::SUCCESS_RECONNECT && reply["hasControl"] == false
                }));
                assert_eq!(manager_socket(), sockets[2].id.to_string());
            }
            reconnect_session(&sockets[1], &ctx, &returning).await;
            let events = clients[1].poll_events().await;
            let (_, reply) = events
                .iter()
                .find(|(event, _)| event == constants::manager::SUCCESS_RECONNECT)
                .unwrap();
            assert_eq!(reply["hasControl"], has_control);
            assert_eq!(manager_socket() == sockets[1].id.to_string(), has_control);
        }

        // The host's commands work again.
        game_flow::register(&sockets[1], ctx.clone());
        clients[1]
            .emit(
                constants::manager::SET_AUTO,
                serde_json::json!({ "gameId": game_id, "auto": true }),
            )
            .await;
        tokio::time::timeout(std::time::Duration::from_secs(2), async {
            while !game_ref.lock().unwrap().auto_mode {
                tokio::time::sleep(std::time::Duration::from_millis(10)).await;
            }
        })
        .await
        .expect("command of the returned host was denied");
        for socket in &sockets {
            socket_role::release(&socket.id.to_string());
        }
    }

    #[tokio::test]
    async fn first_reconnect_of_a_copy_preserves_a_disconnected_host() {
        use crate::socket::status_emit::tests::PollingSocketClient;
        use crate::socket::test_support::{empty_registry, AbortOnDrop};
        use razzoozle_protocol::quizz::Quizz;
        use std::sync::Arc;
        use tokio::sync::RwLock;

        let (clients, io, sockets, server) = PollingSocketClient::connect_many(3).await;
        let _server = AbortOnDrop(server);
        let registry = empty_registry().await;
        let old_socket_id = sockets[0].id.to_string();
        let (game_id, game) = {
            let mut reg = registry.write().await;
            reg.quizzes.insert(
                "q".into(),
                Quizz {
                    subject: "Reload".into(),
                    questions: vec![],
                    archived: None,
                    theme_id: None,
                    cover: None,
                },
            );
            let (id, _, _) = reg
                .create_game(
                    old_socket_id.clone(),
                    Some("q".into()),
                    "host-client".into(),
                    Some(7),
                    false,
                    serde_json::json!({"enabled": false}),
                    None,
                )
                .unwrap();
            let game = reg.get_game_by_id(&id).unwrap();
            (id, game)
        };
        let ctx = HandlerCtx {
            registry,
            io,
            client_id: "host-client".into(),
            db_pool: None,
            session_token: Some(crate::socket::p1_test_session(7, "user")),
            satellite_token: None,
            user_cache: Arc::new(RwLock::new(None)),
        };

        let first_request = serde_json::json!({"gameId": game_id, "preserveHost": true});
        sockets[0].clone().disconnect().unwrap();
        reconnect_session(&sockets[1], &ctx, &first_request).await;
        let copy_events = clients[1].poll_events().await;
        assert!(copy_events.iter().any(|(event, reply)| {
            event == constants::manager::SUCCESS_RECONNECT && reply["hasControl"] == false
        }));
        assert_eq!(game.lock().unwrap().manager_socket_id, old_socket_id);

        let reload = serde_json::json!({"gameId": game_id, "previousSocketId": old_socket_id});
        reconnect_session(&sockets[2], &ctx, &reload).await;
        let host_events = clients[2].poll_events().await;
        assert!(host_events.iter().any(|(event, reply)| {
            event == constants::manager::SUCCESS_RECONNECT && reply["hasControl"] == true
        }));
        assert_eq!(
            game.lock().unwrap().manager_socket_id,
            sockets[2].id.to_string()
        );
        for socket in &sockets[1..] {
            socket_role::release(&socket.id.to_string());
        }
    }

    #[test]
    fn reconnect_auth_requires_user_or_satellite() {
        assert!(!reconnect_auth_allowed(false, false));
        assert!(reconnect_auth_allowed(true, false));
        assert!(reconnect_auth_allowed(false, true));
        assert!(reconnect_auth_allowed(true, true));
    }

    /// WP #959 — satellite never steals the manager slot (phone stays controller).
    #[test]
    fn satellite_never_claims_manager_slot() {
        assert!(!reconnect_claims_manager(true, false, true));
        assert!(!reconnect_claims_manager(true, true, false));
        assert!(!reconnect_claims_manager(true, false, false));
    }

    /// Host claims when free or same socket; dual-tab host does not claim.
    #[test]
    fn host_claims_only_when_slot_free_or_same_socket() {
        assert!(reconnect_claims_manager(false, true, false)); // same socket
        assert!(reconnect_claims_manager(false, false, false)); // free
        assert!(!reconnect_claims_manager(false, false, true)); // other alive → display-only
    }

    /// Regression: the pre-#959 path hard-RESET on dual manager and skipped
    /// display-room join + envelope resend. Display-only is the intended
    /// fallback whenever claim is false (satellite or dual host view).
    #[test]
    fn display_only_path_covers_satellite_and_dual_host() {
        let satellite_display_only = !reconnect_claims_manager(true, false, true);
        let dual_host_display_only = !reconnect_claims_manager(false, false, true);
        assert!(satellite_display_only);
        assert!(dual_host_display_only);
        // Auth still required before that path is reachable.
        assert!(reconnect_auth_allowed(false, true));
        assert!(reconnect_auth_allowed(true, false));
    }

    /// The session cap at login spares the session that controls a game, so a
    /// host who returns with a new login must replace the old one.
    #[tokio::test]
    async fn reconnect_marks_the_session_that_controls_the_game() {
        use crate::socket::test_support::{connect_with_role, empty_registry, AbortOnDrop};
        use razzoozle_protocol::quizz::Quizz;
        use std::collections::HashMap;

        let registry = empty_registry().await;
        let game_id = {
            let mut reg = registry.write().await;
            let quiz = Quizz {
                subject: "Sessions".into(),
                questions: vec![],
                archived: None,
                theme_id: None,
                cover: None,
            };
            reg.reload_quizzes(HashMap::from([("q".into(), quiz)]));
            let low = serde_json::json!({ "enabled": false });
            reg.create_game(
                "closed-socket".into(),
                Some("q".into()),
                "old-browser".into(),
                Some(7),
                false,
                low,
                None,
            )
            .unwrap()
            .0
        };
        let payload = serde_json::json!({ "gameId": game_id });

        // Two logins of one account: the test session token differs by role.
        let (_host, host_socket, host_ctx, host_server) =
            connect_with_role(7, "lehrkraft", "browser-1", registry.clone()).await;
        let _host_server = AbortOnDrop(host_server);
        reconnect_session(&host_socket, &host_ctx, &payload).await;
        let (leading, _) = registry.read().await.hosting_sessions(&host_ctx.io);
        assert_eq!(leading, vec![host_ctx.session_hash().unwrap()]);

        // The host's socket belongs to another server instance here, so the
        // second login finds the controls free and takes them over.
        let (next, next_socket, next_ctx, next_server) =
            connect_with_role(7, "user", "browser-2", registry.clone()).await;
        let _next_server = AbortOnDrop(next_server);
        let next_session = next_ctx.session_hash().unwrap();
        let next_io = next_ctx.io.clone();
        register(&next_socket, next_ctx);

        let (other, other_socket, other_ctx, other_server) =
            connect_with_role(8, "user", "browser-3", registry.clone()).await;
        let _other_server = AbortOnDrop(other_server);
        crate::socket::game::register(&other_socket, other_ctx);
        let (display, display_socket, display_ctx, display_server) =
            connect_with_role(7, "user", "display", registry.clone()).await;
        let _display_server = AbortOnDrop(display_server);
        register(&display_socket, display_ctx);

        // While this account drops excess sessions, displays and other accounts proceed.
        let cap = crate::db::users::session_cap_for(7).write_owned().await;
        next.emit(constants::manager::RECONNECT, payload).await;
        other
            .emit(constants::game::CREATE, serde_json::json!("q"))
            .await;
        display
            .emit(
                constants::manager::RECONNECT,
                serde_json::json!({"gameId": game_id, "displayOnly": true}),
            )
            .await;
        let (other_events, display_events) =
            tokio::join!(other.poll_events(), display.poll_events());
        assert!(other_events
            .iter()
            .any(|(event, _)| event == constants::manager::GAME_CREATED));
        assert!(display_events.iter().any(|(event, reply)| {
            event == constants::manager::SUCCESS_RECONNECT && reply["hasControl"] == false
        }));
        let game_ref = registry.read().await.get_game_by_id(&game_id).unwrap();
        assert_eq!(
            game_ref.lock().unwrap().manager_session,
            host_ctx.session_hash()
        );
        drop(cap);

        while !next
            .poll_events()
            .await
            .iter()
            .any(|(event, _)| event == constants::manager::SUCCESS_RECONNECT)
        {}
        let (leading, _) = registry.read().await.hosting_sessions(&next_io);
        assert_eq!(leading, vec![next_session.clone()]);
        assert_ne!(host_ctx.session_hash(), Some(next_session));
        for socket in [&host_socket, &next_socket, &other_socket] {
            socket_role::release(&socket.id.to_string());
        }
    }

    /// A client tells a lost session from other refusals by this answer alone.
    #[tokio::test]
    async fn get_config_acknowledges_whether_the_session_is_signed_in() {
        use crate::socket::test_support::{connect_with_role, empty_registry, AbortOnDrop};

        for signed_in in [true, false] {
            let (client, socket, mut ctx, server) =
                connect_with_role(7, "lehrkraft", "browser", empty_registry().await).await;
            let _server = AbortOnDrop(server);
            let cache = ctx.user_cache.clone();
            let _parallel_request = if signed_in {
                Some(cache.write().await)
            } else {
                ctx.require_user().await.unwrap();
                ctx.session_token = None;
                None
            };
            crate::socket::manager::register(&socket, ctx);

            client
                .emit_with_ack(constants::manager::GET_CONFIG, None)
                .await;

            let ack = if signed_in {
                r#"431[true,"7"]"#
            } else {
                "431[false]"
            };
            let mut packets = String::new();
            while !packets.contains("431[") {
                packets = client.poll_packets().await;
            }
            assert!(packets.split('\u{1e}').any(|p| p == ack), "{packets}");
            if !signed_in {
                assert!(cache.read().await.is_none());
            }
        }
    }

    #[tokio::test]
    async fn get_config_leaves_an_unavailable_session_check_unanswered() {
        use crate::socket::test_support::{connect_with_role, empty_registry, AbortOnDrop};
        use sqlx::postgres::{PgConnectOptions, PgPoolOptions};
        use std::time::Duration;

        let (client, socket, mut ctx, server) =
            connect_with_role(7, "lehrkraft", "browser", empty_registry().await).await;
        let _server = AbortOnDrop(server);
        let pool = PgPoolOptions::new().connect_lazy_with(PgConnectOptions::new());
        pool.close().await;
        ctx.db_pool = Some(pool);
        crate::socket::manager::register(&socket, ctx);

        client
            .emit_with_ack(constants::manager::GET_CONFIG, None)
            .await;
        let response =
            tokio::time::timeout(Duration::from_millis(250), client.poll_packets()).await;
        assert!(
            response.is_err(),
            "unexpected session response: {response:?}"
        );
    }
}
