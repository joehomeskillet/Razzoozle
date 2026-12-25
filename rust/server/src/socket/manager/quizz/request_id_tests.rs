use super::{register, write_once, write_quiz, WriteSuccess, STORAGE_FAILED, WRITE_REQUESTS};
use crate::db::users::{self, AuthUser};
use crate::http::{solo::handle_get_quiz_solo, AppState};
use crate::socket::HandlerCtx;
use crate::state::GameRegistry;
use axum::body::{to_bytes, Body};
use axum::extract::ConnectInfo;
use axum::http::{Method, Request, StatusCode};
use axum::{routing::get, Extension, Router};
use serde_json::{json, Value};
use socketioxide::extract::{Data, SocketRef};
use socketioxide::SocketIo;
use sqlx::{postgres::PgPoolOptions, PgPool};
use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::RwLock;
use tower::ServiceExt;
use uuid::Uuid;

const POLLING: &str = "/socket.io/?EIO=4&transport=polling";
const REQUEST_ID: &str = "save_123-xyz";
const TIMEOUT: Duration = Duration::from_secs(15);

#[tokio::test]
async fn v13_write_capacity_is_isolated_per_person() {
    let user_id = i64::MIN;
    let success = || async {
        Ok(WriteSuccess {
            event: "quizz:saveSuccess",
            response: json!({ "id": "quiz" }),
        })
    };
    for index in 0..128 {
        let request_id = format!("request_{index}");
        let (_, replayed) = write_once(user_id, Some(&request_id), success())
            .await
            .unwrap();
        assert!(!replayed);
    }

    let extra = write_once(user_id, Some("request_extra"), success()).await;
    assert_eq!(extra.err(), Some(STORAGE_FAILED));
    // An import or a generated quiz sends no ID and is still written.
    let (_, replayed) = write_once(user_id, None, success()).await.unwrap();
    assert!(!replayed);
    let (_, replayed) = write_once(user_id, Some("request_0"), async {
        panic!("replayed write")
    })
    .await
    .unwrap();
    assert!(replayed);
    let (_, replayed) = write_once(user_id + 1, Some("request_extra"), success())
        .await
        .unwrap();
    assert!(!replayed);
}

fn quiz(subject: &str) -> Value {
    json!({
        "subject": subject,
        "questions": [{
            "question": "2+2?", "answers": ["3", "4"], "solutions": [1],
            "cooldown": 5, "time": 20
        }]
    })
}

#[tokio::test]
async fn quiz_writes_reject_blank_subjects_before_storage() {
    let (_, io) = SocketIo::builder().build_layer();
    let fixture = serde_json::from_value(quiz("Test")).unwrap();
    let ctx = HandlerCtx {
        registry: Arc::new(RwLock::new(GameRegistry::new(&None, fixture).await)),
        io,
        client_id: "quiz-subject-test".into(),
        db_pool: None,
        session_token: None,
        satellite_token: None,
        user_cache: Arc::new(RwLock::new(None)),
    };
    let owner = AuthUser {
        user_id: 1,
        role: "user".into(),
    };
    for subject in [" ", "\t\n\u{feff}", ""] {
        let mut payload = quiz(subject);
        payload["id"] = json!("some-quiz");
        for update in [false, true] {
            assert_eq!(
                write_quiz(&ctx, &payload, &owner, update).await.err(),
                Some("errors:quizz.subjectEmpty"),
                "subject={subject:?}, update={update}"
            );
        }
    }
}

async fn quiz_router(pool: Option<PgPool>) -> (Router, Arc<RwLock<GameRegistry>>) {
    let (layer, io) = SocketIo::builder().build_layer();
    let fixture = serde_json::from_value(quiz("Test")).unwrap();
    let registry = Arc::new(RwLock::new(GameRegistry::new(&None, fixture).await));
    let state = AppState {
        registry: registry.clone(),
        db_pool: pool.clone(),
        io: io.clone(),
    };
    let ctx = HandlerCtx {
        registry: registry.clone(),
        io: io.clone(),
        client_id: "v1s-quiz-contract".into(),
        db_pool: pool,
        session_token: None,
        satellite_token: None,
        user_cache: Arc::new(RwLock::new(None)),
    };
    io.ns("/", move |socket: SocketRef, Data(auth): Data<Value>| {
        register(
            &socket,
            HandlerCtx {
                session_token: auth["sessionToken"].as_str().map(str::to_owned),
                user_cache: Arc::new(RwLock::new(None)),
                ..ctx.clone()
            },
        );
    });
    let router = Router::new()
        .route("/api/quizz/:id/solo", get(handle_get_quiz_solo))
        .with_state(state)
        .layer(Extension(ConnectInfo(SocketAddr::from((
            [10, 13, 1, 1],
            1,
        )))))
        .layer(layer);
    (router, registry)
}

async fn poll(router: &Router, method: Method, uri: &str, body: String) -> String {
    let request = Request::builder()
        .method(method)
        .uri(uri)
        .header("content-type", "text/plain")
        .body(Body::from(body))
        .unwrap();
    let response = tokio::time::timeout(TIMEOUT, router.clone().oneshot(request))
        .await
        .expect("Socket.IO polling request timed out")
        .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    let bytes = to_bytes(response.into_body(), 1024 * 1024).await.unwrap();
    String::from_utf8(bytes.to_vec()).unwrap()
}

async fn connect(router: &Router, token: Option<&str>) -> String {
    let open = poll(router, Method::GET, POLLING, String::new()).await;
    let handshake: Value = serde_json::from_str(open.strip_prefix('0').unwrap()).unwrap();
    let uri = format!("{POLLING}&sid={}", handshake["sid"].as_str().unwrap());
    let auth = json!({ "sessionToken": token });
    poll(router, Method::POST, &uri, format!("40{auth}")).await;
    assert!(poll(router, Method::GET, &uri, String::new())
        .await
        .starts_with("40"));
    uri
}

async fn send(router: &Router, socket: &str, name: &str, payload: Value) {
    poll(
        router,
        Method::POST,
        socket,
        format!("42{}", json!([name, payload])),
    )
    .await;
}

async fn response(router: &Router, socket: &str) -> Value {
    loop {
        let batch = poll(router, Method::GET, socket, String::new()).await;
        for packet in batch
            .split('\x1e')
            .filter_map(|packet| packet.strip_prefix("42"))
        {
            let event: Value = serde_json::from_str(packet).unwrap();
            if event[0] != "manager:config" {
                return event;
            }
        }
    }
}

async fn event(router: &Router, socket: &str, name: &str, payload: Value) -> Value {
    send(router, socket, name, payload).await;
    response(router, socket).await
}

#[tokio::test]
async fn v13_rejects_malformed_ids_and_correlates_unauthorized_replies() {
    let (router, _) = quiz_router(None).await;
    let anonymous = connect(&router, None).await;
    for name in ["quizz:save", "quizz:update"] {
        for invalid_id in [
            json!("short"),
            json!("x".repeat(65)),
            json!("invalid!"),
            json!(null),
            json!(42),
        ] {
            assert_eq!(
                event(
                    &router,
                    &anonymous,
                    name,
                    json!({ "requestId": invalid_id })
                )
                .await,
                json!(["quizz:error", "errors:quizz.invalidPayload", invalid_id])
            );
        }
        for request_id in ["x".repeat(8), "X_".repeat(32)] {
            let payload = json!({ "requestId": request_id });
            assert_eq!(
                event(&router, &anonymous, name, payload).await,
                json!(["manager:unauthorized", { "requestId": request_id }])
            );
        }
        assert_eq!(
            event(&router, &anonymous, name, json!({})).await,
            json!(["manager:unauthorized", []])
        );
    }
}

async fn test_pool() -> PgPool {
    // A single connection keeps the temporary table private to this test.
    let pool = PgPoolOptions::new()
        .max_connections(1)
        .connect(&std::env::var("DATABASE_URL").expect("set disposable DATABASE_URL"))
        .await
        .unwrap();
    for statement in [
        "CREATE TEMP TABLE users (LIKE public.users INCLUDING ALL)",
        "CREATE TEMP TABLE sessions (LIKE public.sessions INCLUDING ALL)",
    ] {
        sqlx::query(statement).execute(&pool).await.unwrap();
    }
    pool
}

async fn test_user(pool: &PgPool) -> (i64, String) {
    let user_id = users::create_user(
        pool,
        &format!("v1s-{}", Uuid::new_v4()),
        "test-only",
        "user",
    )
    .await
    .unwrap();
    let token = users::mint_session(pool, user_id, 1).await.unwrap();
    (user_id, token)
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn v13_replays_in_flight_save_and_completed_update_for_the_same_person() {
    let pool = test_pool().await;
    sqlx::query("CREATE TEMP TABLE quizzes (LIKE public.quizzes INCLUDING ALL)")
        .execute(&pool)
        .await
        .unwrap();
    let (router, registry) = quiz_router(Some(pool.clone())).await;
    let (user_id, token) = test_user(&pool).await;
    let (_, other_token) = test_user(&pool).await;
    let first = connect(&router, Some(&token)).await;
    let reconnect = connect(&router, Some(&token)).await;
    let other = connect(&router, Some(&other_token)).await;
    let mut payload = quiz("First write");
    payload["requestId"] = json!(REQUEST_ID);

    // Block publication so the write has happened but the reply is still pending.
    let lock = registry.write().await;
    send(&router, &first, "quizz:save", payload.clone()).await;
    tokio::time::timeout(TIMEOUT, async {
        while sqlx::query_scalar::<_, i64>("SELECT count(*) FROM quizzes")
            .fetch_one(&pool)
            .await
            .unwrap()
            == 0
        {
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    })
    .await
    .expect("first write did not reach PostgreSQL");
    send(&router, &reconnect, "quizz:save", payload.clone()).await;
    let key = (user_id, REQUEST_ID.to_owned());
    tokio::time::timeout(TIMEOUT, async {
        loop {
            if WRITE_REQUESTS
                .lock()
                .await
                .get(&key)
                .is_some_and(|entry| Arc::strong_count(entry) == 3)
            {
                break;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    })
    .await
    .expect("retry did not join the in-flight write");
    drop(lock);

    let saved = response(&router, &first).await;
    assert_eq!(saved[0], "quizz:saveSuccess");
    assert_eq!(saved[1]["requestId"], REQUEST_ID);
    assert!(saved[1]["updatedAt"].is_string());
    assert_eq!(response(&router, &reconnect).await, saved);
    assert_eq!(
        event(&router, &reconnect, "quizz:save", payload.clone()).await,
        saved
    );

    let independent = event(&router, &other, "quizz:save", payload).await;
    assert_eq!(independent[0], "quizz:saveSuccess");
    assert_eq!(independent[1]["requestId"], REQUEST_ID);
    assert_ne!(independent[1]["id"], saved[1]["id"]);
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM quizzes")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(count, 2);

    let id = &saved[1]["id"];
    let mut update = quiz("Changed");
    update["id"] = id.clone();
    update["expectedUpdatedAt"] = saved[1]["updatedAt"].clone();
    update["requestId"] = json!("update_123");
    let updated = event(&router, &first, "quizz:update", update.clone()).await;
    assert_eq!(updated[0], "quizz:updateSuccess");
    assert_eq!(updated[1]["id"], *id);
    assert_eq!(updated[1]["requestId"], "update_123");
    let data = event(&router, &first, "quizz:get", id.clone()).await;
    assert_eq!(updated[1]["updatedAt"], data[1]["updatedAt"]);
    update["subject"] = json!("Unexpected rewrite");
    assert_eq!(
        event(&router, &reconnect, "quizz:update", update).await,
        updated
    );
    assert_eq!(event(&router, &first, "quizz:get", id.clone()).await, data);
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn v13_database_errors_are_neutral_and_a_failed_request_can_retry() {
    let pool = test_pool().await;
    sqlx::query(
        "CREATE TEMP TABLE quizzes (LIKE public.quizzes INCLUDING ALL,
         CONSTRAINT private_storage_error CHECK
            (subject <> 'Rejected' AND subject NOT LIKE '% (Kopie)' AND NOT archived))",
    )
    .execute(&pool)
    .await
    .unwrap();
    let (router, _) = quiz_router(Some(pool.clone())).await;
    let (_, token) = test_user(&pool).await;
    let owner = connect(&router, Some(&token)).await;
    for name in ["quizz:save", "quizz:update"] {
        assert_eq!(
            event(&router, &owner, name, json!({})).await,
            json!(["quizz:error", "errors:quizz.invalidPayload"])
        );
        let mut long = quiz(&"🌳".repeat(256));
        long["id"] = json!("some-quiz");
        long["requestId"] = json!(REQUEST_ID);
        assert_eq!(
            event(&router, &owner, name, long).await,
            json!(["quizz:error", "errors:quizz.subjectTooLong", REQUEST_ID])
        );
    }
    let mut payload = quiz("Rejected");
    payload["requestId"] = json!(REQUEST_ID);
    let storage_failed = "errors:quizz.storageFailed";
    assert_eq!(
        event(&router, &owner, "quizz:save", payload.clone()).await,
        json!(["quizz:error", storage_failed, REQUEST_ID])
    );
    payload["subject"] = json!("🌳".repeat(255));
    let saved = event(&router, &owner, "quizz:save", payload).await;
    assert_eq!(saved[0], "quizz:saveSuccess");
    let id = saved[1]["id"].clone();
    let mut update = quiz("Rejected");
    update["id"] = id.clone();
    update["requestId"] = json!("update_123");
    assert_eq!(
        event(&router, &owner, "quizz:update", update).await,
        json!(["quizz:error", storage_failed, "update_123"])
    );
    for (name, payload) in [
        ("quizz:duplicate", id.clone()),
        ("quizz:setArchived", json!({ "id": id, "archived": true })),
    ] {
        assert_eq!(
            event(&router, &owner, name, payload).await,
            json!(["quizz:error", storage_failed])
        );
    }

    sqlx::query("ALTER TABLE quizzes DROP CONSTRAINT private_storage_error")
        .execute(&pool)
        .await
        .unwrap();
    let duplicated = event(&router, &owner, "quizz:duplicate", id).await;
    assert_eq!(duplicated[0], "quizz:duplicateSuccess", "{duplicated}");
    let copy = event(&router, &owner, "quizz:get", duplicated[1]["id"].clone()).await;
    assert_eq!(copy[1]["subject"], format!("{} (Kopie)", "🌳".repeat(247)));
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn delete_removes_quiz_from_solo_even_when_registry_refresh_fails() {
    let pool = test_pool().await;
    // DELETE needs only these columns. The real refresh SELECT needs the quiz body too.
    sqlx::query("CREATE TEMP TABLE quizzes (id text PRIMARY KEY, owner_id bigint)")
        .execute(&pool)
        .await
        .unwrap();
    let (user_id, token) = test_user(&pool).await;
    sqlx::query("INSERT INTO quizzes (id, owner_id) VALUES ('removed-quiz', $1)")
        .bind(user_id)
        .execute(&pool)
        .await
        .unwrap();
    assert!(
        crate::db::get_quiz(&Some(pool.clone()), "removed-quiz", None)
            .await
            .is_err()
    );

    let (router, registry) = quiz_router(Some(pool.clone())).await;
    registry.write().await.quizzes.insert(
        "removed-quiz".into(),
        serde_json::from_value(quiz("Removed quiz")).unwrap(),
    );
    let solo = || async {
        router
            .clone()
            .oneshot(
                Request::get("/api/quizz/removed-quiz/solo")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap()
            .status()
    };
    assert_eq!(solo().await, StatusCode::OK);
    let owner = connect(&router, Some(&token)).await;
    assert_eq!(
        event(&router, &owner, "quizz:delete", json!("removed-quiz")).await,
        json!(["quizz:deleteSuccess", { "id": "removed-quiz" }])
    );
    assert_eq!(solo().await, StatusCode::NOT_FOUND);
}
