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
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use tokio::sync::Mutex;

#[cfg(test)]
use std::sync::atomic::AtomicBool;
#[cfg(test)]
use std::sync::Mutex as StdMutex;

const CATALOG_SOURCES: &[&str] = &["manual", "submission", "editor", "ai"];

struct CatalogFilter {
    scope: Arc<Mutex<&'static str>>,
    /// Latest scoped list. An older task must not emit or replace the filter.
    list_ticket: AtomicU64,
}

pub fn register(socket: &SocketRef, ctx: HandlerCtx) {
    // Serialize requests for this list through mutation and refresh.
    let filter = Arc::new(CatalogFilter {
        scope: Arc::new(Mutex::new("all")),
        list_ticket: AtomicU64::new(0),
    });
    let scope = filter.scope.clone();
    register_catalog_list(socket, ctx.clone(), filter);
    register_catalog_add(socket, ctx.clone(), scope.clone());
    register_catalog_update(socket, ctx.clone(), scope.clone());
    register_catalog_delete(socket, ctx, scope);
}

fn ticket_is_stale(filter: &CatalogFilter, ticket: Option<u64>) -> bool {
    match ticket {
        Some(ticket) => filter.list_ticket.load(Ordering::Acquire) != ticket + 1,
        None => false,
    }
}

pub(crate) fn validate_tags(tags: &serde_json::Value) -> Result<(), &'static str> {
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
/// look like an empty catalog. Names the area the list covers after the place
/// for a deleted id: the console may have moved on to another area meanwhile.
async fn send_catalog(
    socket: &SocketRef,
    pool: &Option<sqlx::PgPool>,
    me: Option<i64>,
    owner_id: i64,
    scope: Option<&str>,
) {
    match db::get_catalog(pool, me, owner_id, scope).await {
        Ok(catalog) => socket
            .emit(
                constants::catalog::DATA,
                &(catalog, None::<&str>, scope.unwrap_or("all")),
            )
            .ok(),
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
                Ok(catalog) => socket
                    .emit(
                        constants::catalog::DATA,
                        &(catalog, id, scope.unwrap_or("all")),
                    )
                    .ok(),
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

fn register_catalog_list(socket: &SocketRef, ctx: HandlerCtx, filter: Arc<CatalogFilter>) {
    socket.on(constants::catalog::LIST, {
        let ctx = ctx.clone();

        // TryData runs when the client emits no payload. Data<Option<Value>> does not.
        move |socket: SocketRef, TryData(payload): TryData<serde_json::Value>| {
            let ctx = ctx.clone();
            let filter = filter.clone();
            // Count before the task starts. The scope mutex is taken only inside it,
            // so a later list can pass an earlier one that has not locked yet.
            let ticket = payload
                .as_ref()
                .ok()
                .and_then(super::list_scope)
                .map(|_| filter.list_ticket.fetch_add(1, Ordering::AcqRel));

            tokio::spawn(async move {
                let _finished = ListFinished::arm(&socket);
                hold_first_catalog_list(&socket).await;
                let mut scope = filter.scope.lock().await;
                if ticket_is_stale(&filter, ticket) {
                    return;
                }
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
                if ticket_is_stale(&filter, ticket) {
                    return;
                }
                let me = if user.role == "admin" {
                    None
                } else {
                    Some(user.user_id)
                };

                // Picker requests without a scope leave the manager filter intact.
                let requested_scope = payload.as_ref().ok().and_then(super::list_scope);
                let catalog =
                    db::get_catalog(&ctx.db_pool, me, user.user_id, requested_scope).await;
                if ticket_is_stale(&filter, ticket) {
                    return;
                }
                if let Some(requested) = requested_scope {
                    *scope = requested;
                }
                match catalog {
                    Ok(catalog) => {
                        let area = requested_scope.unwrap_or("all");
                        socket
                            .emit(constants::catalog::DATA, &(catalog, None::<&str>, area))
                            .ok()
                    }
                    Err(error) => socket.emit(constants::catalog::ERROR, &error).ok(),
                };
                note_catalog_list(&socket, requested_scope);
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
#[derive(Clone)]
struct CatalogListHold {
    arm: Arc<AtomicBool>,
    entered: Arc<AtomicBool>,
    release: Arc<tokio::sync::Notify>,
    applied: Arc<StdMutex<Vec<&'static str>>>,
    finished: Arc<AtomicU64>,
    replies: Arc<AtomicU64>,
}

#[cfg(test)]
impl CatalogListHold {
    fn armed() -> Self {
        Self {
            arm: Arc::new(AtomicBool::new(true)),
            entered: Arc::new(AtomicBool::new(false)),
            release: Arc::new(tokio::sync::Notify::new()),
            applied: Arc::new(StdMutex::new(Vec::new())),
            finished: Arc::new(AtomicU64::new(0)),
            replies: Arc::new(AtomicU64::new(0)),
        }
    }
}

#[cfg(test)]
struct ListFinished(Option<Arc<AtomicU64>>);

#[cfg(test)]
impl ListFinished {
    fn arm(socket: &SocketRef) -> Self {
        Self(
            socket
                .extensions
                .get::<CatalogListHold>()
                .map(|hold| hold.finished.clone()),
        )
    }
}

#[cfg(test)]
impl Drop for ListFinished {
    fn drop(&mut self) {
        if let Some(finished) = &self.0 {
            finished.fetch_add(1, Ordering::Release);
        }
    }
}

#[cfg(not(test))]
struct ListFinished;

#[cfg(not(test))]
impl ListFinished {
    fn arm(_socket: &SocketRef) -> Self {
        Self
    }
}

async fn hold_first_catalog_list(socket: &SocketRef) {
    #[cfg(test)]
    {
        let Some(hold) = socket.extensions.get::<CatalogListHold>() else {
            return;
        };
        if !hold.arm.swap(false, Ordering::AcqRel) {
            return;
        }
        hold.entered.store(true, Ordering::Release);
        hold.release.notified().await;
    }
    #[cfg(not(test))]
    {
        let _ = socket;
    }
}

fn note_catalog_list(socket: &SocketRef, requested: Option<&'static str>) {
    #[cfg(test)]
    if let Some(hold) = socket.extensions.get::<CatalogListHold>() {
        hold.replies.fetch_add(1, Ordering::Release);
        if let Some(scope) = requested {
            hold.applied
                .lock()
                .unwrap_or_else(|err| err.into_inner())
                .push(scope);
        }
    }
    #[cfg(not(test))]
    {
        let _ = (socket, requested);
    }
}

#[cfg(test)]
mod tests {
    use super::{add_catalog_entry_from_payload, catalog_add_success};
    use crate::socket::test_support::closed_pool;
    use serde_json::{json, Value};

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

    /// A late list of another area must not pass for the complete one.
    #[tokio::test]
    async fn every_list_names_the_area_it_covers() {
        use crate::socket::test_support::{connect_with_role, empty_registry, AbortOnDrop};
        use razzoozle_protocol::constants::catalog::LIST;

        let (client, socket, ctx, server) =
            connect_with_role(5, "user", "area", empty_registry().await).await;
        let _server = AbortOnDrop(server);
        super::register(&socket, ctx);
        for (payload, scope) in [
            (json!({"scope": "own"}), "own"),
            (json!({"scope": "all"}), "all"),
            // The picker of the editor asks for no area and gets everything.
            (json!({}), "all"),
        ] {
            client.emit(LIST, payload).await;
            let expected = json!(["catalog:data", [], null, scope]);
            assert_eq!(client.poll_packets().await, format!("42{expected}"));
        }

        super::reply_to_delete(&socket, &None, None, 5, Some("own"), "igel", Ok(1)).await;
        let expected = json!(["catalog:data", [], "igel", "own"]);
        assert_eq!(client.poll_packets().await, format!("42{expected}"));
        super::send_catalog(&socket, &None, None, 5, Some("global")).await;
        let expected = json!(["catalog:data", [], null, "global"]);
        assert_eq!(client.poll_packets().await, format!("42{expected}"));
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

    #[tokio::test]
    async fn stale_catalog_filter_does_not_replace_the_newer_scope() {
        use crate::socket::test_support::{connect_with_role, empty_registry, AbortOnDrop};
        use razzoozle_protocol::constants;
        use std::sync::atomic::Ordering;
        use std::time::Duration;

        let registry = empty_registry().await;
        let (client, socket, ctx, server) = connect_with_role(5, "user", "rr5", registry).await;
        let _server = AbortOnDrop(server);
        super::register(&socket, ctx);
        let hold = super::CatalogListHold::armed();
        socket.extensions.insert(hold.clone());

        client
            .emit(constants::catalog::LIST, json!({"scope": "own"}))
            .await;
        for _ in 0..100 {
            if hold.entered.load(Ordering::Acquire) {
                break;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        assert!(
            hold.entered.load(Ordering::Acquire),
            "first list did not reach the gate"
        );

        client.emit(constants::catalog::LIST, json!({})).await;
        client
            .emit(constants::catalog::LIST, json!({"scope": "global"}))
            .await;
        let mut applied = Vec::new();
        for _ in 0..100 {
            applied = hold
                .applied
                .lock()
                .unwrap_or_else(|err| err.into_inner())
                .clone();
            if hold.replies.load(Ordering::Acquire) >= 2 && applied.as_slice() == ["global"] {
                break;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        assert_eq!(applied, ["global"]);
        assert_eq!(hold.replies.load(Ordering::Acquire), 2);

        hold.release.notify_one();
        for _ in 0..100 {
            if hold.finished.load(Ordering::Acquire) >= 3 {
                break;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        assert!(hold.finished.load(Ordering::Acquire) >= 3);
        assert_eq!(
            hold.applied
                .lock()
                .unwrap_or_else(|err| err.into_inner())
                .as_slice(),
            ["global"]
        );
        assert_eq!(hold.replies.load(Ordering::Acquire), 2);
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
