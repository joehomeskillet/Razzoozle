//! CATALOG — reusable question bank handlers (auth-gated manager handlers)
//! catalog:list -> catalog:data (list all entries)
//! catalog:add (save entry)
//! catalog:update (update entry)
//! catalog:delete (delete entry)

use super::super::validation;
use super::super::HandlerCtx;
use super::quizz::valid_request_id;
use crate::db;
use razzoozle_protocol::constants;
use socketioxide::extract::{Data, SocketRef, TryData};
use std::sync::Arc;
use tokio::sync::Mutex;

const CATALOG_SOURCES: &[&str] = &["manual", "submission", "editor", "ai"];

pub fn register(socket: &SocketRef, ctx: HandlerCtx) {
    // Serialize requests for this list through mutation and refresh.
    let scope = Arc::new(Mutex::new("all"));
    register_catalog_list(socket, ctx.clone(), scope.clone());
    register_catalog_add(socket, ctx.clone(), scope.clone());
    register_catalog_update(socket, ctx.clone(), scope.clone());
    register_catalog_delete(socket, ctx.clone(), scope);
}

fn validate_tags(tags: &serde_json::Value) -> Result<(), &'static str> {
    match tags {
        serde_json::Value::Array(arr) => {
            if arr.len() > 20 {
                return Err("errors:catalog.invalid");
            }
            for tag in arr {
                match tag {
                    serde_json::Value::String(s) => {
                        // UTF-16 parity with JS string length: use scalar-count
                        // (chars) rather than UTF-8 byte length.
                        let n = s.chars().count();
                        if !(1..=40).contains(&n) {
                            return Err("errors:catalog.invalid");
                        }
                    }
                    _ => return Err("errors:catalog.invalid"),
                }
            }
            Ok(())
        }
        serde_json::Value::Null => Ok(()),
        _ => Err("errors:catalog.invalid"),
    }
}

fn validate_source(source: &str) -> Result<(), &'static str> {
    if CATALOG_SOURCES.contains(&source) {
        Ok(())
    } else {
        Err("errors:catalog.invalid")
    }
}

fn catalog_add_success(id: String, payload: &serde_json::Value) -> serde_json::Value {
    let mut response = serde_json::json!({ "id": id });
    if let Some(client_ref) = payload.get("clientRef").and_then(serde_json::Value::as_str) {
        response["clientRef"] = serde_json::json!(client_ref);
    }
    response
}

/// Sends the list, or the reason why it could not be read. An empty list would
/// look like an empty catalog.
async fn send_catalog(
    socket: &SocketRef,
    pool: &Option<sqlx::PgPool>,
    me: Option<i64>,
    owner_id: i64,
    scope: Option<&str>,
) {
    match db::get_catalog(pool, me, owner_id, scope).await {
        Ok(catalog) => socket.emit(constants::catalog::DATA, &catalog).ok(),
        Err(error) => socket.emit(constants::catalog::ERROR, &error).ok(),
    };
}

/// Answers a DELETE. The id tells the reply apart from a list that is only read again:
/// DATA and `loadFailed` with an id confirm the deletion, other errors refuse it.
async fn reply_to_delete(
    socket: &SocketRef,
    pool: &Option<sqlx::PgPool>,
    me: Option<i64>,
    owner_id: i64,
    scope: Option<&str>,
    id: &str,
    deleted: Result<u64, String>,
) {
    let send_error = |error: &str| socket.emit(constants::catalog::ERROR, &(error, id)).ok();
    match deleted {
        Ok(n) if n > 0 => {
            match db::get_catalog(pool, me, owner_id, scope).await {
                Ok(catalog) => socket.emit(constants::catalog::DATA, &(catalog, id)).ok(),
                Err(error) => send_error(&error),
            };
        }
        Ok(_) => {
            send_error("errors:catalog.notFound");
            send_catalog(socket, pool, me, owner_id, scope).await;
        }
        Err(error) => {
            send_error(&error);
        }
    }
}

fn register_catalog_list(socket: &SocketRef, ctx: HandlerCtx, scope: Arc<Mutex<&'static str>>) {
    socket.on(constants::catalog::LIST, {
        let ctx = ctx.clone();

        // TryData runs when the client emits no payload. Data<Option<Value>> does not.
        move |socket: SocketRef, TryData(payload): TryData<serde_json::Value>| {
            let ctx = ctx.clone();
            let scope = scope.clone();

            tokio::spawn(async move {
                let mut scope = scope.lock().await;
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

                // Picker requests without a scope leave the manager filter intact.
                let requested_scope = payload.as_ref().ok().and_then(super::list_scope);
                if let Some(requested) = requested_scope {
                    *scope = requested;
                }

                send_catalog(&socket, &ctx.db_pool, me, user.user_id, requested_scope).await;
            });
        }
    });
}

fn register_catalog_add(socket: &SocketRef, ctx: HandlerCtx, scope: Arc<Mutex<&'static str>>) {
    socket.on(constants::catalog::ADD, {
        let ctx = ctx.clone();

        move |socket: SocketRef, Data::<serde_json::Value>(payload)| {
            let ctx = ctx.clone();
            let scope = scope.clone();

            tokio::spawn(async move {
                let mut scope = scope.lock().await;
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
                if let Some(requested) = super::list_scope(&payload) {
                    *scope = requested;
                }

                match add_catalog_entry_from_payload(&ctx.db_pool, &payload, user.user_id).await {
                    Ok(id) => {
                        socket
                            .emit(
                                constants::catalog::ADD_SUCCESS,
                                &catalog_add_success(id, &payload),
                            )
                            .ok();
                        send_catalog(&socket, &ctx.db_pool, me, user.user_id, Some(*scope)).await;
                    }
                    Err(e) => {
                        socket.emit(constants::catalog::ERROR, &e).ok();
                    }
                }
            });
        }
    });
}

fn register_catalog_update(socket: &SocketRef, ctx: HandlerCtx, scope: Arc<Mutex<&'static str>>) {
    socket.on(constants::catalog::UPDATE, {
        let ctx = ctx.clone();

        move |socket: SocketRef, Data::<serde_json::Value>(payload)| {
            let ctx = ctx.clone();
            let scope = scope.clone();

            tokio::spawn(async move {
                let mut scope = scope.lock().await;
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
                if let Some(requested) = super::list_scope(&payload) {
                    *scope = requested;
                }

                // Extract and validate id
                let id = match payload.get("id").and_then(|v| v.as_str()) {
                    Some(i) => i.to_string(),
                    None => {
                        socket
                            .emit(constants::catalog::ERROR, "errors:catalog.invalid")
                            .ok();
                        return;
                    }
                };

                // Extract and validate question
                let mut question = match payload.get("question") {
                    Some(q) => q.clone(),
                    None => {
                        socket
                            .emit(constants::catalog::ERROR, "errors:catalog.invalid")
                            .ok();
                        return;
                    }
                };

                if let Err(e) = validation::validate_and_normalize_question(&mut question) {
                    socket.emit(constants::catalog::ERROR, e).ok();
                    return;
                }

                // Extract and validate tags
                let tags = payload
                    .get("tags")
                    .cloned()
                    .unwrap_or_else(|| serde_json::json!([]));

                if let Err(e) = validate_tags(&tags) {
                    socket.emit(constants::catalog::ERROR, e).ok();
                    return;
                }

                // Persist to DB (owner-scoped)
                match db::update_catalog_entry(&ctx.db_pool, &id, &question, &tags, me).await {
                    Ok(n) if n > 0 => {
                        socket
                            .emit(constants::catalog::ADD_SUCCESS, &serde_json::json!({}))
                            .ok();
                        send_catalog(&socket, &ctx.db_pool, me, user.user_id, Some(*scope)).await;
                    }
                    Ok(_) => {
                        socket
                            .emit(constants::catalog::ERROR, "errors:catalog.notFound")
                            .ok();
                        send_catalog(&socket, &ctx.db_pool, me, user.user_id, Some(*scope)).await;
                    }
                    Err(e) => {
                        socket.emit(constants::catalog::ERROR, &e).ok();
                    }
                }
            });
        }
    });
}

fn register_catalog_delete(socket: &SocketRef, ctx: HandlerCtx, scope: Arc<Mutex<&'static str>>) {
    socket.on(constants::catalog::DELETE, {
        let ctx = ctx.clone();

        move |socket: SocketRef, Data::<serde_json::Value>(payload)| {
            let ctx = ctx.clone();
            let scope = scope.clone();

            tokio::spawn(async move {
                let mut scope = scope.lock().await;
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
                if let Some(requested) = super::list_scope(&payload) {
                    *scope = requested;
                }

                // Validate payload: { id: string }
                let id = match payload.get("id").and_then(|v| v.as_str()) {
                    Some(i) => i.to_string(),
                    None => {
                        socket
                            .emit(constants::catalog::ERROR, "errors:catalog.invalid")
                            .ok();
                        return;
                    }
                };

                // Delete from DB (owner-scoped)
                let deleted = db::delete_catalog_entry(&ctx.db_pool, &id, me).await;
                reply_to_delete(
                    &socket,
                    &ctx.db_pool,
                    me,
                    user.user_id,
                    Some(*scope),
                    &id,
                    deleted,
                )
                .await;
            });
        }
    });
}

/// Adds the entry. A payload with a `clientRef` adds at most one, however often it is sent.
/// Servers that do not store the `clientRef` refuse the form `{ entry, clientRef }`,
/// so only that form is safe to repeat.
pub(super) async fn add_catalog_entry_from_payload(
    pool: &Option<sqlx::PgPool>,
    payload: &serde_json::Value,
    user_id: i64,
) -> Result<String, String> {
    let client_ref = match payload.get("clientRef") {
        Some(value) => Some(
            value
                .as_str()
                .filter(|_| valid_request_id(value))
                .ok_or("errors:catalog.invalid")?,
        ),
        None => None,
    };
    let entry = payload.get("entry").unwrap_or(payload);
    let mut question = entry
        .get("question")
        .cloned()
        .ok_or_else(|| "errors:catalog.invalid".to_string())?;
    validation::validate_and_normalize_question(&mut question).map_err(str::to_string)?;

    let tags = entry
        .get("tags")
        .cloned()
        .unwrap_or_else(|| serde_json::json!([]));
    validate_tags(&tags).map_err(str::to_string)?;

    let source = entry
        .get("source")
        .and_then(|v| v.as_str())
        .unwrap_or("manual")
        .to_string();
    validate_source(&source).map_err(str::to_string)?;

    let added_at = chrono::Utc::now();
    match client_ref {
        Some(client_ref) => {
            db::insert_catalog_entry_once(
                pool, user_id, client_ref, &question, &source, &tags, added_at,
            )
            .await
        }
        None => {
            db::insert_catalog_entry_with_tags(
                pool,
                &question,
                &source,
                &tags,
                added_at,
                Some(user_id),
            )
            .await
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{add_catalog_entry_from_payload, catalog_add_success};
    use serde_json::{json, Value};

    async fn closed_pool() -> Option<sqlx::PgPool> {
        let pool = sqlx::postgres::PgPoolOptions::new()
            .connect_lazy("postgres://localhost/unavailable")
            .unwrap();
        pool.close().await;
        Some(pool)
    }

    #[tokio::test]
    async fn an_unreadable_catalog_is_an_error_and_not_an_empty_list() {
        use crate::socket::status_emit::tests::PollingSocketClient;
        use razzoozle_protocol::constants::catalog::ERROR;

        let (client, _io, socket, server) = PollingSocketClient::connect().await;
        let pool = closed_pool().await;

        for scope in ["all", "own", "global"] {
            super::send_catalog(&socket, &pool, Some(1), 1, Some(scope)).await;
            assert_eq!(
                client.poll_events().await,
                [(ERROR.to_string(), json!("errors:catalog.loadFailed"))],
                "{scope}"
            );
        }
        server.abort();
    }

    #[tokio::test]
    async fn a_delete_reply_names_the_entry_and_a_reread_list_does_not() {
        use crate::socket::status_emit::tests::PollingSocketClient;

        let (client, _io, socket, server) = PollingSocketClient::connect().await;
        // Without a database the list cannot be read.
        let load_failed = "errors:catalog.loadFailed";
        for (deleted, expected) in [
            (Ok(1), vec![json!(["catalog:error", load_failed, "igel"])]),
            (
                Ok(0),
                vec![
                    json!(["catalog:error", "errors:catalog.notFound", "igel"]),
                    json!(["catalog:error", load_failed]),
                ],
            ),
            (
                Err("errors:catalog.deleteFailed".to_string()),
                vec![json!([
                    "catalog:error",
                    "errors:catalog.deleteFailed",
                    "igel"
                ])],
            ),
        ] {
            super::reply_to_delete(
                &socket,
                &closed_pool().await,
                None,
                1,
                None,
                "igel",
                deleted,
            )
            .await;
            let mut replies: Vec<Value> = Vec::new();
            while replies.len() < expected.len() {
                replies.extend(
                    client
                        .poll_packets()
                        .await
                        .split('\u{1e}')
                        .filter_map(|packet| packet.strip_prefix("42"))
                        .map(|packet| serde_json::from_str::<Value>(packet).unwrap()),
                );
            }
            assert_eq!(replies, expected);
        }
        server.abort();
    }

    fn valid_question() -> Value {
        json!({
            "question": "2+2?", "answers": ["3", "4"], "solutions": [1],
            "cooldown": 5, "time": 20
        })
    }

    #[tokio::test]
    async fn catalog_add_rejects_slider_step_zero() {
        let payload = json!({
            "question": {
                "question": "Guess?",
                "type": "slider",
                "min": 0,
                "max": 10,
                "correct": 5,
                "step": 0,
                "cooldown": 5,
                "time": 20
            }
        });

        let err = add_catalog_entry_from_payload(&None, &payload, 1)
            .await
            .unwrap_err();
        assert_eq!(err, "errors:quizz.sliderStepPositive");
    }

    #[tokio::test]
    async fn catalog_add_rejects_malformed_client_refs() {
        for client_ref in [json!("short"), json!("x".repeat(65)), json!(null), json!(7)] {
            let payload = json!({ "question": valid_question(), "clientRef": client_ref });
            assert_eq!(
                add_catalog_entry_from_payload(&None, &payload, 1).await,
                Err("errors:catalog.invalid".into()),
                "{client_ref}"
            );
        }
        // A well-formed one reaches the storage.
        let payload = json!({ "question": valid_question(), "clientRef": "request-1" });
        assert_eq!(
            add_catalog_entry_from_payload(&None, &payload, 1).await,
            Err("errors:catalog.saveFailed".into())
        );
    }

    #[tokio::test]
    async fn catalog_add_reads_a_nested_entry() {
        let payload = json!({
            "entry": { "question": valid_question(), "source": "editor" },
            "clientRef": "request-1"
        });
        assert_eq!(
            add_catalog_entry_from_payload(&None, &payload, 1).await,
            Err("errors:catalog.saveFailed".into())
        );

        let payload = json!({
            "entry": { "question": valid_question(), "source": "unknown" },
            "clientRef": "request-1"
        });
        assert_eq!(
            add_catalog_entry_from_payload(&None, &payload, 1).await,
            Err("errors:catalog.invalid".into())
        );
    }

    #[test]
    fn add_success_echoes_optional_client_ref() {
        assert_eq!(
            catalog_add_success("question".into(), &json!({ "clientRef": "request-1" })),
            json!({ "id": "question", "clientRef": "request-1" })
        );
        assert_eq!(
            catalog_add_success("question".into(), &json!({})),
            json!({ "id": "question" })
        );
    }
}
