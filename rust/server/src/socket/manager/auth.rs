//! LOGOUT, RECONNECT — manager session handlers
//!
//! Reconnect accepts DB-session auth (host) **or** a valid satellite handshake
//! token (display kiosk). Satellite joins are display-only: they enter
//! `display:{gameId}` for `game:experience` and never steal `manager_socket_id`.
//! A display paired by code or PIN gets its join snapshot again, nothing else.

use super::super::HandlerCtx;
use crate::db::users::AuthUser;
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

        move |socket: SocketRef, Data::<serde_json::Value>(payload)| {
            let ctx = ctx.clone();

            tokio::spawn(async move {
                // WP #959 — session host OR satellite token (handshake).
                // Previously require_user-only silently blocked pure kiosks
                // before they could join display:{gameId} / get the envelope.
                let _claim = crate::db::users::SESSION_CAP.read().await;
                let user = ctx.recheck_user().await;
                reconnect_session(&socket, &ctx, &payload, user.as_ref()).await;
            });
        }
    });
}

pub(in crate::socket) async fn reconnect_session(
    socket: &SocketRef,
    ctx: &HandlerCtx,
    payload: &serde_json::Value,
    user: Option<&AuthUser>,
) {
    let satellite_ok = auth::can_authorize_display_event(ctx);
    let game_id_opt = payload.get("gameId").and_then(|v| v.as_str());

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

    let socket_id = socket.id.to_string();
    let paired_display =
        socket_role::role_of(&socket_id) == Some(socket_role::VerifiedRole::Display);
    let display_only = satellite_ok
        || paired_display
        || payload.get("displayOnly").and_then(|v| v.as_bool()) == Some(true);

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
            crate::is_game_host(&game, payload, &ctx.client_id, user)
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
            registry.reactivate_game(game_id.to_owned());
            super::games_list::detach_from_other_games(socket, &registry, game_id);
            let mut game = game_ref.lock().unwrap();
            // Keep the verified host identity current across browser restarts.
            game.manager_client_id = Some(ctx.client_id.clone());
        }
    }

    let previous_socket_id = {
        let game = game_ref.lock().unwrap();
        game.manager_socket_id.clone()
    };

    let same_socket = previous_socket_id == socket_id;
    let previous_manager_alive = if same_socket {
        false
    } else if let Ok(sid) = previous_socket_id.parse() {
        ctx.io.get_socket(sid).is_some()
    } else {
        false
    };

    let claim_manager = reconnect_claims_manager(display_only, same_socket, previous_manager_alive);

    // Pre-#959 host dual-tab got hard RESET managerAlreadyConnected and
    // never joined display:{gameId} — so no live experience + no 939B
    // resend. Satellite and non-claiming host now fall through to the
    // display-room join + envelope resend below.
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
    let mut game = game_ref.lock().unwrap();
    if game.manager_socket_id == socket_id {
        game.manager_session = ctx.session_hash();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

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
        let user = host_ctx.require_user().await;
        reconnect_session(&host_socket, &host_ctx, &payload, user.as_ref()).await;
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

        // While a login drops excess sessions, nobody takes over a game.
        let cap = crate::db::users::SESSION_CAP.write().await;
        next.emit(constants::manager::RECONNECT, payload).await;
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
        let (leading, _) = registry.read().await.hosting_sessions(&host_ctx.io);
        assert_eq!(leading, vec![host_ctx.session_hash().unwrap()]);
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
}
