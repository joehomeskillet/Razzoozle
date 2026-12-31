use super::register;
use crate::db::users;
use crate::socket::HandlerCtx;
use crate::state::{GameRegistry, QuizFixture};
use axum::body::{to_bytes, Body};
use axum::http::{Method, Request, StatusCode};
use axum::Router;
use chrono::{DateTime, FixedOffset};
use serde_json::{json, Value};
use socketioxide::extract::{Data, SocketRef};
use socketioxide::SocketIo;
use sqlx::PgPool;
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::RwLock;
use tower::ServiceExt;
use uuid::Uuid;

const POLLING: &str = "/socket.io/?EIO=4&transport=polling";

async fn quiz_router(pool: Option<PgPool>) -> Router {
    let (layer, io) = SocketIo::builder().build_layer();
    let ctx = HandlerCtx {
        registry: Arc::new(RwLock::new(
            GameRegistry::new(&pool, QuizFixture::load().unwrap()).await,
        )),
        io: io.clone(),
        client_id: "r1-quiz-contract".into(),
        db_pool: pool,
        session_token: None,
        satellite_token: None,
        user_cache: Arc::new(RwLock::new(None)),
    };
    io.ns("/", move |socket: SocketRef, Data(auth): Data<Value>| {
        let ctx = HandlerCtx {
            session_token: auth["sessionToken"].as_str().map(str::to_owned),
            user_cache: Arc::new(RwLock::new(None)),
            ..ctx.clone()
        };
        socket.on("test:refreshConfig", {
            let ctx = ctx.clone();
            move |socket: SocketRef| {
                let ctx = ctx.clone();
                async move {
                    crate::socket::manager::config_helper::build_and_emit_config(&socket, &ctx)
                        .await;
                    socket.emit("test:refreshComplete", &()).unwrap();
                }
            }
        });
        super::super::catalog::register(&socket, ctx.clone());
        super::super::labels::register(&socket, ctx.clone());
        register(&socket, ctx);
    });
    Router::new().layer(layer)
}

async fn poll_request(router: &Router, method: Method, uri: &str, body: String) -> String {
    let request = Request::builder()
        .method(method)
        .uri(uri)
        .header("content-type", "text/plain")
        .body(Body::from(body))
        .unwrap();
    let response = tokio::time::timeout(Duration::from_secs(5), router.clone().oneshot(request))
        .await
        .expect("Socket.IO polling request timed out")
        .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    let bytes = to_bytes(response.into_body(), 1024 * 1024).await.unwrap();
    String::from_utf8(bytes.to_vec()).unwrap()
}

async fn connect(router: &Router, token: Option<&str>) -> String {
    let open = poll_request(router, Method::GET, POLLING, String::new()).await;
    let handshake: Value = serde_json::from_str(open.strip_prefix('0').unwrap()).unwrap();
    let uri = format!("{POLLING}&sid={}", handshake["sid"].as_str().unwrap());
    let auth = json!({ "sessionToken": token });
    poll_request(router, Method::POST, &uri, format!("40{auth}")).await;
    let connected = poll_request(router, Method::GET, &uri, String::new()).await;
    assert!(connected.starts_with("40"), "Socket.IO connect failed");
    uri
}

async fn quiz_event(router: &Router, uri: &str, event: &str, payload: Value) -> Value {
    poll_request(
        router,
        Method::POST,
        uri,
        format!("42{}", json!([event, payload])),
    )
    .await;
    loop {
        let batch = poll_request(router, Method::GET, uri, String::new()).await;
        for packet in batch.split('\x1e') {
            if let Some(event_json) = packet.strip_prefix("42") {
                let response: Value = serde_json::from_str(event_json).unwrap();
                if response[0] != "manager:config" {
                    return response;
                }
            }
        }
    }
}

fn revision(payload: &Value) -> DateTime<FixedOffset> {
    DateTime::parse_from_rfc3339(payload["updatedAt"].as_str().unwrap()).unwrap()
}

#[tokio::test]
async fn r1_quiz_socket_requires_session() {
    let router = quiz_router(None).await;
    let client = connect(&router, None).await;
    let response = quiz_event(&router, &client, "quizz:delete", json!("missing")).await;
    assert_eq!(response[0], "manager:unauthorized");
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn r9s4_quiz_socket_distinguishes_assignment_and_other_delete_errors() {
    let pool = crate::migrate::tests::disposable_test_pool().await;
    let run = Uuid::new_v4().simple().to_string();
    let owner = users::create_user(&pool, &run, "test-only", "user")
        .await
        .unwrap();
    let token = users::mint_session(&pool, owner, 1).await.unwrap();
    let db = Some(pool.clone());
    crate::db::create_quiz(&db, &run, "Quiz", json!([]), None, None, Some(owner))
        .await
        .unwrap();
    // A legacy assignment from before migration 030 also blocks deletion.
    sqlx::query("INSERT INTO assignments (id, quiz_id) VALUES ($1, $1)")
        .bind(&run)
        .execute(&pool)
        .await
        .unwrap();
    let router = quiz_router(db.clone()).await;
    let client = connect(&router, Some(&token)).await;
    let assignment_error = quiz_event(&router, &client, "quizz:delete", json!(run)).await;

    sqlx::query("DELETE FROM assignments WHERE id = $1")
        .bind(&run)
        .execute(&pool)
        .await
        .unwrap();
    let schema = format!("r9s4_{run}");
    sqlx::raw_sql(&format!(
        "CREATE SCHEMA {schema};
         CREATE TABLE {schema}.quiz_reference (
             quiz_id safe_id CONSTRAINT other_quiz_fkey REFERENCES quizzes(id) ON DELETE RESTRICT
         )"
    ))
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query(&format!("INSERT INTO {schema}.quiz_reference VALUES ($1)"))
        .bind(&run)
        .execute(&pool)
        .await
        .unwrap();
    let other_error = quiz_event(&router, &client, "quizz:delete", json!(run)).await;
    let other_db_error = crate::db::delete_quiz(&db, &run, Some(owner)).await;
    sqlx::raw_sql(&format!("DROP SCHEMA {schema} CASCADE"))
        .execute(&pool)
        .await
        .unwrap();

    let deleted = quiz_event(&router, &client, "quizz:delete", json!(run)).await;
    sqlx::query("DELETE FROM users WHERE id = $1")
        .bind(owner)
        .execute(&pool)
        .await
        .unwrap();

    assert_eq!(
        assignment_error,
        json!(["quizz:error", "errors:assignments.hasAssignments"])
    );
    assert_eq!(
        other_error,
        json!(["quizz:error", "errors:quizz.failedToDelete"])
    );
    assert!(other_db_error.unwrap_err().contains("other_quiz_fkey"));
    assert_eq!(deleted, json!(["quizz:deleteSuccess", {"id": run}]));
}

async fn refresh_config(router: &Router, uri: &str) -> Option<Value> {
    poll_request(
        router,
        Method::POST,
        uri,
        "42[\"test:refreshConfig\"]".into(),
    )
    .await;
    let mut config = None;
    loop {
        let batch = poll_request(router, Method::GET, uri, String::new()).await;
        for packet in batch.split('\x1e').filter_map(|p| p.strip_prefix("42")) {
            let event: Value = serde_json::from_str(packet).unwrap();
            match event[0].as_str() {
                Some("manager:config") => config = Some(event[1].clone()),
                Some("test:refreshComplete") => return config,
                _ => panic!("unexpected refresh event"),
            }
        }
    }
}

#[tokio::test]
async fn v2_config_refresh_without_session_emits_no_config() {
    let router = quiz_router(None).await;
    let client = connect(&router, None).await;
    assert!(refresh_config(&router, &client).await.is_none());
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn v2_config_refresh_respects_current_session_and_role() {
    let pool = crate::migrate::tests::disposable_test_pool().await;
    let fixture = Uuid::new_v4();
    let admin = users::create_user(&pool, &format!("v2-admin-{fixture}"), "test-only", "admin")
        .await
        .unwrap();
    let owner = users::create_user(&pool, &format!("v2-owner-{fixture}"), "test-only", "user")
        .await
        .unwrap();
    let own_quiz = format!("v2-own-{fixture}");
    let foreign_quiz = format!("v2-foreign-{fixture}");
    for (quiz, user) in [(&own_quiz, admin), (&foreign_quiz, owner)] {
        crate::db::create_quiz(
            &Some(pool.clone()),
            quiz,
            quiz,
            json!([]),
            None,
            None,
            Some(user),
        )
        .await
        .unwrap();
    }

    let token = users::mint_session(&pool, admin, 1).await.unwrap();
    let router = quiz_router(Some(pool.clone())).await;
    let client = connect(&router, Some(&token)).await;
    let admin_config = refresh_config(&router, &client).await.unwrap();

    sqlx::query("UPDATE users SET role = 'lehrkraft' WHERE id = $1")
        .bind(admin)
        .execute(&pool)
        .await
        .unwrap();
    let teacher_config = refresh_config(&router, &client).await.unwrap();

    sqlx::query("UPDATE sessions SET expires_at = now() WHERE user_id = $1")
        .bind(admin)
        .execute(&pool)
        .await
        .unwrap();
    let expired_config = refresh_config(&router, &client).await;

    sqlx::query("DELETE FROM quizzes WHERE id IN ($1, $2)")
        .bind(&own_quiz)
        .bind(&foreign_quiz)
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("DELETE FROM users WHERE id IN ($1, $2)")
        .bind(admin)
        .bind(owner)
        .execute(&pool)
        .await
        .unwrap();

    let contains_quiz = |config: &Value, id: &str| {
        config["quizz"]
            .as_array()
            .unwrap()
            .iter()
            .any(|quiz| quiz["id"] == id)
    };
    assert!(contains_quiz(&admin_config, &own_quiz));
    assert!(contains_quiz(&admin_config, &foreign_quiz));
    assert!(contains_quiz(&teacher_config, &own_quiz));
    assert!(!contains_quiz(&teacher_config, &foreign_quiz));
    assert!(
        expired_config.is_none(),
        "expired session received manager:config"
    );
}

#[tokio::test]
#[ignore = "requires R1 disposable PostgreSQL"]
async fn r1_quiz_socket_emits_versioned_payloads_and_owner_errors() {
    let pool = crate::migrate::tests::disposable_test_pool().await;
    let router = quiz_router(Some(pool.clone())).await;
    let fixture = Uuid::new_v4();
    let mut clients = Vec::new();
    let mut user_ids = Vec::new();
    for (name, role) in [("owner", "user"), ("other", "user"), ("admin", "admin")] {
        let username = format!("r1-{name}-{fixture}");
        let id = users::create_user(&pool, &username, "test-only", role)
            .await
            .unwrap();
        let token = users::mint_session(&pool, id, 1).await.unwrap();
        clients.push(connect(&router, Some(&token)).await);
        user_ids.push(id);
    }
    let [owner, other, admin] = clients.as_slice() else {
        unreachable!()
    };

    let quiz = json!({
        "subject": "Übung Brüche",
        "questions": [{
            "question": "2+2?", "answers": ["3", "4"], "solutions": 1,
            "cooldown": 5, "time": 20
        }]
    });
    let saved = quiz_event(&router, owner, "quizz:save", quiz.clone()).await;
    assert_eq!(saved[0], "quizz:saveSuccess", "{saved}");
    let id = saved[1]["id"].as_str().unwrap();
    let saved_at = revision(&saved[1]);
    assert_eq!(
        saved,
        json!(["quizz:saveSuccess", {
            "id": id, "updatedAt": saved[1]["updatedAt"]
        }])
    );

    let data = quiz_event(&router, owner, "quizz:get", json!(id)).await;
    assert_eq!(data[0], "quizz:data", "{data}");
    assert_eq!(data[1]["id"], id);
    assert_eq!(data[1]["subject"], quiz["subject"]);
    assert_eq!(data[1]["questions"][0]["solutions"], json!([1]));
    assert_eq!(data[1]["updatedAt"], saved[1]["updatedAt"]);
    assert_eq!(
        quiz_event(&router, admin, "quizz:get", json!(id)).await,
        data
    );

    let mut edit = quiz;
    edit["id"] = json!(id);
    edit["subject"] = json!("Neue Fassung");
    edit["expectedUpdatedAt"] = data[1]["updatedAt"].clone();
    let not_found = json!(["quizz:error", "errors:quizz.notFound"]);
    for (event, payload) in [
        ("quizz:get", json!(id)),
        ("quizz:update", edit.clone()),
        ("quizz:duplicate", json!(id)),
        ("quizz:delete", json!(id)),
    ] {
        assert_eq!(
            quiz_event(&router, other, event, payload).await,
            not_found,
            "{event}"
        );
    }

    let updated = quiz_event(&router, owner, "quizz:update", edit.clone()).await;
    assert_eq!(updated[0], "quizz:updateSuccess", "{updated}");
    assert!(revision(&updated[1]) > saved_at);
    assert_eq!(
        updated,
        json!(["quizz:updateSuccess", {
            "id": id, "updatedAt": updated[1]["updatedAt"]
        }])
    );
    edit["subject"] = json!("Veraltete Fassung");
    assert_eq!(
        quiz_event(&router, owner, "quizz:update", edit.clone()).await,
        json!(["quizz:error", "errors:quizz.conflict"])
    );
    let data = quiz_event(&router, owner, "quizz:get", json!(id)).await;
    assert_eq!(data[0], "quizz:data");
    assert_eq!(data[1]["subject"], "Neue Fassung");
    assert_eq!(data[1]["updatedAt"], updated[1]["updatedAt"]);

    let duplicate = quiz_event(&router, owner, "quizz:duplicate", json!(id)).await;
    assert_eq!(duplicate[0], "quizz:duplicateSuccess", "{duplicate}");
    let copy = duplicate[1]["id"].as_str().unwrap();
    assert_ne!(copy, id);
    assert_eq!(
        duplicate,
        json!(["quizz:duplicateSuccess", { "id": copy, "sourceId": id }])
    );
    for quiz_id in [copy, id] {
        assert_eq!(
            quiz_event(&router, owner, "quizz:delete", json!(quiz_id)).await,
            json!(["quizz:deleteSuccess", { "id": quiz_id }])
        );
    }
    for event in ["quizz:delete", "quizz:duplicate", "quizz:get"] {
        assert_eq!(
            quiz_event(&router, owner, event, json!(id)).await,
            not_found,
            "{event}"
        );
    }
    edit.as_object_mut().unwrap().remove("expectedUpdatedAt");
    assert_eq!(
        quiz_event(&router, owner, "quizz:update", edit).await,
        not_found
    );

    sqlx::query("DELETE FROM users WHERE id = ANY($1)")
        .bind(user_ids)
        .execute(&pool)
        .await
        .unwrap();
}

#[tokio::test]
#[ignore = "requires R2 disposable PostgreSQL"]
async fn r2_quiz_socket_persists_the_normalized_questions_and_limits_theme_id() {
    let pool = crate::migrate::tests::disposable_test_pool().await;
    let router = quiz_router(Some(pool.clone())).await;
    let user_id = users::create_user(
        &pool,
        &format!("r2-{}", Uuid::new_v4()),
        "test-only",
        "user",
    )
    .await
    .unwrap();
    let token = users::mint_session(&pool, user_id, 1).await.unwrap();
    let owner = connect(&router, Some(&token)).await;

    // 6.0 and 20.0 stay floats on the wire and would not load back as i32.
    let mut quiz = json!({
        "subject": "Rechnen",
        "themeId": "ä".repeat(80),
        "cover": "/media/questions/map.png",
        "questions": [{
            "question": "2+2?", "type": "mathematik", "correct": 4, "tolerance": 0,
            "decimals": 6.0, "cooldown": 5, "time": 20.0
        }, {
            "question": "Wetter", "type": "micro-lesson", "answers": ["Eine Zeile"],
            "cooldown": 5, "time": 20
        }]
    });
    let saved = quiz_event(&router, &owner, "quizz:save", quiz.clone()).await;
    assert_eq!(saved[0], "quizz:saveSuccess", "{saved}");
    let id = saved[1]["id"].clone();
    quiz["id"] = id.clone();
    quiz.as_object_mut().unwrap().remove("cover"); // Legacy update.
    for event in ["", "quizz:update"] {
        if !event.is_empty() {
            let updated = quiz_event(&router, &owner, event, quiz.clone()).await;
            assert_eq!(updated[0], "quizz:updateSuccess", "{updated}");
        }
        let stored: Value = sqlx::query_scalar("SELECT questions FROM quizzes WHERE id = $1")
            .bind(id.as_str())
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(stored[0]["decimals"].as_i64(), Some(6), "{stored}");
        assert_eq!(stored[0]["time"].as_i64(), Some(20), "{stored}");
        let data = quiz_event(&router, &owner, "quizz:get", id.clone()).await;
        assert_eq!(data[0], "quizz:data", "{data}");
        assert_eq!(data[1]["questions"][0]["decimals"], 6);
        assert_eq!(data[1]["cover"], "/media/questions/map.png");
        assert_eq!(data[1]["questions"][1]["answers"], json!(["Eine Zeile"]));
    }

    quiz["cover"] = Value::Null;
    assert_eq!(
        quiz_event(&router, &owner, "quizz:update", quiz.clone()).await[0],
        "quizz:updateSuccess"
    );
    let data = quiz_event(&router, &owner, "quizz:get", id.clone()).await;
    assert!(data[1].get("cover").is_none());
    quiz.as_object_mut().unwrap().remove("cover");
    quiz["themeId"] = json!("ä".repeat(81));
    for event in ["quizz:save", "quizz:update"] {
        assert_eq!(
            quiz_event(&router, &owner, event, quiz.clone()).await,
            json!(["quizz:error", "errors:quizz.themeIdTooLong"]),
            "{event}"
        );
    }
    for theme_id in [json!(42), json!(null)] {
        quiz["themeId"] = theme_id;
        for event in ["quizz:save", "quizz:update"] {
            assert_eq!(
                quiz_event(&router, &owner, event, quiz.clone()).await,
                json!(["quizz:error", "errors:quizz.invalidPayload"]),
                "{event}"
            );
        }
    }
    let data = quiz_event(&router, &owner, "quizz:get", id.clone()).await;
    assert_eq!(data[1]["themeId"], "ä".repeat(80), "{data}");

    quiz["themeId"] = json!("theme");
    quiz["questions"] = json!([]);
    for event in ["quizz:save", "quizz:update"] {
        assert_eq!(
            quiz_event(&router, &owner, event, quiz.clone()).await,
            json!(["quizz:error", "errors:quizz.noQuestions"]),
            "{event}"
        );
    }

    let deleted = quiz_event(&router, &owner, "quizz:delete", id).await;
    assert_eq!(deleted[0], "quizz:deleteSuccess");
    sqlx::query("DELETE FROM users WHERE id = $1")
        .bind(user_id)
        .execute(&pool)
        .await
        .unwrap();
}

#[tokio::test]
#[ignore = "requires R2 disposable PostgreSQL"]
async fn r2_socket_normalizes_legacy_quiz_edits_and_catalog_adds() {
    let pool = crate::migrate::tests::disposable_test_pool().await;
    let fixture = format!("r2-legacy-{}", Uuid::new_v4());
    let user = users::create_user(&pool, &fixture, "test-only", "user")
        .await
        .unwrap();
    let question = json!({
        "question": fixture,
        "type": "boolean",
        "answers": ["True", "False"],
        "solutions": [0],
        "segments": ["", ""],
        "slots": [{ "options": ["", ""], "correctIndex": 0 }],
        "cooldown": 5.0,
        "time": 20
    });
    crate::db::create_quiz(
        &Some(pool.clone()),
        &fixture,
        "Original",
        json!([question.clone()]),
        None,
        None,
        Some(user),
    )
    .await
    .unwrap();
    let token = users::mint_session(&pool, user, 1).await.unwrap();
    let router = quiz_router(Some(pool.clone())).await;
    let owner = connect(&router, Some(&token)).await;
    let loaded = quiz_event(&router, &owner, "quizz:get", json!(fixture)).await;
    assert_eq!(loaded[0], "quizz:data", "{loaded}");
    assert_eq!(loaded[1]["questions"][0]["slots"], question["slots"]);
    let mut edit = loaded[1].clone();
    edit["expectedUpdatedAt"] = edit["updatedAt"].clone();
    edit["subject"] = json!("Renamed");
    let updated = quiz_event(&router, &owner, "quizz:update", edit).await;
    let (subject, stored): (String, Value) =
        sqlx::query_as("SELECT subject, questions FROM quizzes WHERE id = $1")
            .bind(&fixture)
            .fetch_one(&pool)
            .await
            .unwrap();

    let added = quiz_event(
        &router,
        &owner,
        "catalog:add",
        json!({
            "question": question, "clientRef": "request-1"
        }),
    )
    .await;
    let catalog_question: Option<Value> =
        sqlx::query_scalar("SELECT question FROM catalog_entries WHERE id = $1 AND owner_id = $2")
            .bind(added[1]["id"].as_str())
            .bind(user)
            .fetch_optional(&pool)
            .await
            .unwrap();

    sqlx::query("DELETE FROM catalog_entries WHERE owner_id = $1")
        .bind(user)
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("DELETE FROM quizzes WHERE id = $1")
        .bind(&fixture)
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("DELETE FROM users WHERE id = $1")
        .bind(user)
        .execute(&pool)
        .await
        .unwrap();

    let expected = json!({
        "question": fixture, "type": "boolean", "answers": ["True", "False"],
        "solutions": [0], "cooldown": 5, "time": 20
    });
    assert_eq!(updated[0], "quizz:updateSuccess", "{updated}");
    assert_eq!(subject, "Renamed");
    assert_eq!(stored, json!([expected]));
    assert_eq!(added[0], "catalog:addSuccess", "{added}");
    assert_eq!(added[1]["clientRef"], "request-1");
    assert_eq!(catalog_question, Some(expected));
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn q4_catalog_adds_a_request_once_and_never_reuses_an_entry_id() {
    async fn reply(router: &Router, uri: &str, event: &str, payload: Value, name: &str) -> Value {
        let packet = format!("42{}", json!([event, payload]));
        poll_request(router, Method::POST, uri, packet).await;
        loop {
            let batch = poll_request(router, Method::GET, uri, String::new()).await;
            for packet in batch.split('\x1e').filter_map(|p| p.strip_prefix("42")) {
                let response: Value = serde_json::from_str(packet).unwrap();
                if response[0] == name {
                    return response;
                }
            }
        }
    }

    let pool = crate::migrate::tests::disposable_test_pool().await;
    let fixture = format!("q4-{}", Uuid::new_v4());
    let user = users::create_user(&pool, &fixture, "test-only", "user")
        .await
        .unwrap();
    let token = users::mint_session(&pool, user, 1).await.unwrap();
    let router = quiz_router(Some(pool.clone())).await;
    let tab_a = connect(&router, Some(&token)).await;
    let tab_b = connect(&router, Some(&token)).await;
    let add = |client_ref: &str| {
        json!({
            "entry": {
                "question": {
                    "question": fixture.repeat(3), "answers": ["a", "b"], "solutions": [0],
                    "cooldown": 5, "time": 20
                }
            },
            "clientRef": client_ref
        })
    };
    let success = "catalog:addSuccess";
    let entries = || async {
        sqlx::query_scalar::<_, i64>("SELECT count(*) FROM catalog_entries WHERE owner_id = $1")
            .bind(user)
            .fetch_one(&pool)
            .await
            .unwrap()
    };
    let label = crate::db::create_label(&Some(pool.clone()), &fixture, "blue")
        .await
        .unwrap();
    let klassen_enabled: Option<bool> =
        sqlx::query_scalar("SELECT klassen_enabled FROM games_config WHERE id = 1")
            .fetch_one(&pool)
            .await
            .unwrap();
    let set_klassen = |enabled: Option<bool>| {
        sqlx::query("UPDATE games_config SET klassen_enabled = $1 WHERE id = 1")
            .bind(enabled)
            .execute(&pool)
    };
    set_klassen(Some(true)).await.unwrap();

    let first = reply(&router, &tab_a, "catalog:add", add("request-a"), success).await;
    let equal = reply(&router, &tab_b, "catalog:add", add("request-b"), success).await;
    // Tab A lost the reply and asks again on a new connection.
    let tab_a = connect(&router, Some(&token)).await;
    let replayed = reply(&router, &tab_a, "catalog:add", add("request-a"), success).await;
    let after_replay = entries().await;

    // A server that has since been restarted left only this row behind.
    sqlx::query(
        "INSERT INTO catalog_add_requests (user_id, client_ref, entry_id, created_at) \
         VALUES ($1, 'request-old', $2, now() - interval '1 day')",
    )
    .bind(user)
    .bind(equal[1]["id"].as_str())
    .execute(&pool)
    .await
    .unwrap();
    let old = reply(&router, &tab_a, "catalog:add", add("request-old"), success).await;
    let after_old = entries().await;

    // Both attempts of one request run at the same time.
    let (left, right) = tokio::join!(
        reply(&router, &tab_a, "catalog:add", add("request-d"), success),
        reply(&router, &tab_b, "catalog:add", add("request-d"), success),
    );
    let after_parallel = entries().await;

    // Tab B deletes the entry of tab A, adds an equal one and labels it.
    let id = first[1]["id"].clone();
    // A new connection has no earlier list waiting.
    let tab_b = connect(&router, Some(&token)).await;
    let delete = json!({ "id": id });
    let deleted = reply(&router, &tab_b, "catalog:delete", delete, "catalog:data").await;
    let added = reply(&router, &tab_b, "catalog:add", add("request-c"), success).await;
    let assign = |entry: &Value, labels: Value| json!({ "entityType": "catalog", "entityId": entry, "labelIds": labels });
    let labelled = reply(
        &router,
        &tab_b,
        "label:assign",
        assign(&added[1]["id"], json!([label])),
        "label:assigned",
    )
    .await;

    // Tab A repeats its add and then uses the id from its first reply.
    let before_repeat = entries().await;
    let repeated = reply(
        &router,
        &tab_a,
        "catalog:add",
        add("request-a"),
        "catalog:error",
    )
    .await;
    let after_repeat = entries().await;
    let refused = reply(
        &router,
        &tab_a,
        "label:assign",
        assign(&id, json!([])),
        "label:error",
    )
    .await;
    let labels_of_b: Vec<i64> =
        sqlx::query_scalar("SELECT label_id FROM catalog_labels WHERE catalog_id = $1")
            .bind(added[1]["id"].as_str())
            .fetch_all(&pool)
            .await
            .unwrap();

    set_klassen(klassen_enabled).await.unwrap();
    crate::db::delete_label(&Some(pool.clone()), label)
        .await
        .unwrap();
    sqlx::query("DELETE FROM catalog_entries WHERE owner_id = $1")
        .bind(user)
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("DELETE FROM users WHERE id = $1")
        .bind(user)
        .execute(&pool)
        .await
        .unwrap();

    let new_id = added[1]["id"].as_str().unwrap();
    let (_, suffix) = new_id.rsplit_once('-').unwrap();
    assert!(new_id.len() <= 100);
    assert_eq!(suffix.len(), 32);
    assert_eq!(Uuid::parse_str(suffix).unwrap().get_version_num(), 4);
    assert_ne!(equal[1]["id"], id);
    assert_eq!(replayed, first);
    assert_eq!(after_replay, 2);
    assert_eq!(old[1]["id"], equal[1]["id"]);
    assert_eq!(after_old, 2);
    assert_eq!(left, right);
    assert_eq!(after_parallel, 3);
    assert_eq!(deleted[2], id, "{deleted}");
    assert_ne!(added[1]["id"], id);
    assert_eq!(labelled[1]["entityId"], added[1]["id"]);
    assert_eq!(
        repeated,
        json!(["catalog:error", "errors:catalog.notFound"])
    );
    assert_eq!(after_repeat, before_repeat);
    assert_eq!(refused[1]["message"], "errors:label.entityNotOwned");
    assert_eq!(labels_of_b, vec![label]);
}

#[tokio::test]
#[ignore = "requires R2 disposable PostgreSQL"]
async fn r2_quiz_duplicate_checks_and_stores_one_source_version() {
    let pool = crate::migrate::tests::disposable_test_pool().await;
    let db_pool = Some(pool.clone());
    let router = quiz_router(db_pool.clone()).await;
    let fixture = format!("r2-copy-{}", Uuid::new_v4());
    let user_id = users::create_user(&pool, &fixture, "test-only", "user")
        .await
        .unwrap();
    let token = users::mint_session(&pool, user_id, 1).await.unwrap();
    let owner = connect(&router, Some(&token)).await;

    // Stored before the write rules existed: scalar solutions, 20.0 and a long theme id.
    let questions = json!([{
        "question": "2+2?", "answers": ["3", "4"], "solutions": 1,
        "cooldown": 5, "time": 20.0
    }]);
    let too_long = format!("{fixture}-long");
    for (id, theme_id) in [(&fixture, 80), (&too_long, 81)] {
        crate::db::create_quiz(
            &db_pool,
            id,
            "Alt",
            questions.clone(),
            Some("ä".repeat(theme_id)),
            Some("rz:lab"),
            Some(user_id),
        )
        .await
        .unwrap();
    }
    crate::db::update_quiz_archived(&db_pool, &fixture, true, Some(user_id))
        .await
        .unwrap();

    let rejected = quiz_event(&router, &owner, "quizz:duplicate", json!(too_long)).await;
    let duplicate = quiz_event(&router, &owner, "quizz:duplicate", json!(fixture)).await;
    let copies: Vec<(String, String, Value, String, bool, String)> = sqlx::query_as(
        "SELECT id, subject, questions, theme_id, archived, cover FROM quizzes \
         WHERE owner_id = $1 AND subject <> 'Alt'",
    )
    .bind(user_id)
    .fetch_all(&pool)
    .await
    .unwrap();

    sqlx::query("DELETE FROM quizzes WHERE owner_id = $1")
        .bind(user_id)
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("DELETE FROM users WHERE id = $1")
        .bind(user_id)
        .execute(&pool)
        .await
        .unwrap();

    assert_eq!(
        rejected,
        json!(["quizz:error", "errors:quizz.themeIdTooLong"])
    );
    assert_eq!(duplicate[0], "quizz:duplicateSuccess", "{duplicate}");
    let [(id, subject, stored, theme_id, archived, cover)] = copies.as_slice() else {
        panic!("expected exactly one copy: {copies:?}");
    };
    assert_eq!(duplicate[1]["id"], json!(id));
    assert_eq!(subject, "Alt (Kopie)");
    assert_eq!(stored[0]["solutions"], json!([1]));
    assert_eq!(stored[0]["time"].as_i64(), Some(20));
    assert_eq!(theme_id, &"ä".repeat(80));
    assert_eq!(cover, "rz:lab");
    assert!(archived);
}
