//! RESULTS.GET_SHARED / RESULTS.GET — game-result detail lookups.
//!
//! The shared DB (game_results) is the source of truth; a disk fallback covers
//! results not yet backfilled (e.g. solo-results still written to files).

use super::HandlerCtx;
use crate::db;
use razzoozle_protocol::constants;
use serde::Deserialize;
use socketioxide::extract::{Data, SocketRef};
use std::path::Path;

/// Max ids accepted per `results:bulkDelete` (matches users bulk cap).
const BULK_DELETE_MAX_IDS: usize = 200;

#[derive(Debug, Deserialize)]
struct BulkDeletePayload {
    ids: Vec<String>,
}

pub fn register(socket: &SocketRef, ctx: HandlerCtx) {
    register_get_shared(socket, ctx.clone());
    register_get(socket, ctx.clone());
    register_delete(socket, ctx.clone());
    register_bulk_delete(socket, ctx);
}

/// Public (no auth): the `/r/:id` share page. The client emits a BARE STRING id
/// (Node handler: `(id) => ...`), so the extractor is `Data::<String>`, NOT a
/// `{id}` object — the old object-extractor silently matched nothing and every
/// share link read as "not found".
fn register_get_shared(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::results::GET_SHARED, {
        let ctx = ctx.clone();

        move |socket: SocketRef, Data::<String>(id)| {
            let ctx = ctx.clone();

            tokio::spawn(async move {
                // Path-traversal guard before any filesystem fallback.
                if crate::state::safe_asset_id(&id).is_err() {
                    socket.emit(constants::results::SHARED_NOT_FOUND, &id).ok();
                    return;
                }

                let db_result = db::try_get_result_by_id(&ctx.db_pool, &id, None).await;
                let db_checked = db_result.is_ok();
                let result = match db_result {
                    Ok(Some(result)) => Ok(Some(result)),
                    // Disk fallback (solo-results / not-yet-backfilled results).
                    _ => read_shared_result(Path::new("config"), &id).await,
                };
                match result {
                    Ok(Some(mut result)) => {
                        if let serde_json::Value::Object(ref mut obj) = result {
                            obj.remove("questions");
                        }
                        socket.emit(constants::results::SHARED_DATA, &result).ok();
                    }
                    Ok(None) if db_checked => {
                        socket.emit(constants::results::SHARED_NOT_FOUND, &id).ok();
                    }
                    _ => tracing::warn!("shared result lookup incomplete"),
                }
            });
        }
    });
}

async fn read_shared_result(config: &Path, id: &str) -> std::io::Result<Option<serde_json::Value>> {
    let name = format!("{id}.json");
    let mut read_error = None;
    for dir in ["solo-results", "results"] {
        match tokio::fs::read_to_string(config.join(dir).join(&name)).await {
            Ok(contents) => {
                return serde_json::from_str(&contents)
                    .map(Some)
                    .map_err(std::io::Error::other)
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => read_error = Some(error),
        }
    }
    read_error.map_or(Ok(None), Err)
}

/// Manager (auth-gated): full result detail for the Results tab.
fn register_get(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::results::GET, {
        let ctx = ctx.clone();

        move |socket: SocketRef, Data::<String>(id)| {
            let ctx = ctx.clone();

            tokio::spawn(async move {
                let user = match ctx.require_user().await {
                    Some(user) => user,
                    None => {
                        socket
                            .emit(constants::manager::UNAUTHORIZED, &serde_json::json!([]))
                            .ok();
                        return;
                    }
                };
                let me = if user.role == "admin" {
                    None
                } else {
                    Some(user.user_id)
                };

                if crate::state::safe_asset_id(&id).is_err() {
                    return;
                }

                if let Some(result) = db::get_result_by_id(&ctx.db_pool, &id, me).await {
                    socket.emit(constants::results::DATA, &result).ok();
                } else {
                    socket
                        .emit(constants::manager::ERROR_MESSAGE, "errors:results.notFound")
                        .ok();
                }
            });
        }
    });
}

/// Manager (auth-gated): delete a result by id. The client emits a BARE STRING id
/// (not a {id} object), so extractor is Data::<String>.
fn register_delete(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::results::DELETE, {
        let ctx = ctx.clone();

        move |socket: SocketRef, Data::<String>(id)| {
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
                let me = if user.role == "admin" {
                    None
                } else {
                    Some(user.user_id)
                };

                // Path-traversal guard
                if crate::state::safe_asset_id(&id).is_err() {
                    return;
                }

                // Attempt to delete the result (owner-scoped)
                if db::delete_result(&ctx.db_pool, &id, me).await {
                    // On success, re-emit config so the manager sees the updated results list
                    crate::socket::manager::config_helper::build_and_emit_config(&socket, &ctx)
                        .await;
                } else {
                    // Missing or not owned. Do not emit manager:unauthorized — that
                    // drops the open session on the client.
                    socket
                        .emit(constants::manager::ERROR_MESSAGE, "errors:results.notFound")
                        .ok();
                    crate::socket::manager::config_helper::build_and_emit_config(&socket, &ctx)
                        .await;
                }
            });
        }
    });
}

/// Manager (auth-gated): bulk-delete results by id list.
/// Payload is a typed `{ids: string[]}` object (not bare Value — socketioxide
/// would otherwise fail to extract and silently drop the event).
fn register_bulk_delete(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::results::BULK_DELETE, {
        let ctx = ctx.clone();

        move |socket: SocketRef, Data::<BulkDeletePayload>(payload)| {
            let ctx = ctx.clone();

            tokio::spawn(async move {
                // Auth-gate — exact same logic as results:delete
                let user = match ctx.require_user().await {
                    Some(user) => user,
                    None => {
                        socket
                            .emit(constants::manager::UNAUTHORIZED, &serde_json::json!([]))
                            .ok();
                        return;
                    }
                };
                let me = if user.role == "admin" {
                    None
                } else {
                    Some(user.user_id)
                };

                if payload.ids.is_empty() {
                    socket
                        .emit(
                            constants::manager::ERROR_MESSAGE,
                            "errors:results.bulkEmpty",
                        )
                        .ok();
                    return;
                }
                if payload.ids.len() > BULK_DELETE_MAX_IDS {
                    socket
                        .emit(
                            constants::manager::ERROR_MESSAGE,
                            "errors:results.bulkTooMany",
                        )
                        .ok();
                    return;
                }

                let pool = match &ctx.db_pool {
                    Some(p) => p,
                    None => {
                        socket
                            .emit(
                                constants::manager::ERROR_MESSAGE,
                                "errors:results.bulkFailed",
                            )
                            .ok();
                        return;
                    }
                };

                let outcome = match db::delete_results(pool, &payload.ids, me).await {
                    Ok(outcome) => outcome,
                    Err(_) => {
                        socket
                            .emit(
                                constants::manager::ERROR_MESSAGE,
                                "errors:results.bulkFailed",
                            )
                            .ok();
                        return;
                    }
                };

                socket.emit(constants::results::BULK_DELETED, &outcome).ok();
                // Same list refresh as single-delete
                crate::socket::manager::config_helper::build_and_emit_config(&socket, &ctx).await;
            });
        }
    });
}

#[tokio::test]
async fn disk_fallback_prefers_solo_and_does_not_replace_malformed_json() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path();
    for dir in ["results", "solo-results"] {
        std::fs::create_dir(root.join(dir)).unwrap();
        std::fs::write(root.join(dir).join("round.json"), format!(r#""{dir}""#)).unwrap();
        assert_eq!(
            read_shared_result(root, "round").await.unwrap().unwrap(),
            dir
        );
    }
    std::fs::write(root.join("solo-results/round.json"), "{").unwrap();
    assert!(read_shared_result(root, "round").await.is_err());
    assert!(read_shared_result(root, "missing").await.unwrap().is_none());
}

#[tokio::test]
async fn shared_lookup_reports_a_missing_id_on_the_wire() {
    use crate::socket::status_emit::tests::PollingSocketClient;
    use crate::state::{GameRegistry, QuizFixture};
    use std::sync::Arc;
    use tokio::sync::RwLock;

    let (client, io, socket, server) = PollingSocketClient::connect().await;
    let registry = GameRegistry::new(&None, QuizFixture::load().unwrap()).await;
    register_get_shared(
        &socket,
        HandlerCtx {
            registry: Arc::new(RwLock::new(registry)),
            io,
            client_id: "test-client".into(),
            db_pool: None,
            session_token: None,
            satellite_token: None,
            user_cache: Arc::new(RwLock::new(None)),
        },
    );
    let id = uuid::Uuid::new_v4().to_string();
    client
        .emit(constants::results::GET_SHARED, serde_json::json!(id))
        .await;
    assert_eq!(
        client.poll_events().await,
        vec![(
            constants::results::SHARED_NOT_FOUND.into(),
            serde_json::json!(id)
        )],
    );
    server.abort();
}
