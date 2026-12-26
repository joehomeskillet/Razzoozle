//! Contract checks against the application router, including extractors and headers.

mod access;
mod contract;
mod questions;

use crate::db;
use crate::http::{router, tests_security_headers::make_test_app_state};
use axum::{
    body::{to_bytes, Body},
    extract::ConnectInfo,
    http::{header, Request},
    Router,
};
use serde_json::{json, Value};
use sqlx::PgPool;
use std::{net::SocketAddr, sync::OnceLock};
use tower::ServiceExt;

const MANAGER: [&str; 6] = ["create", "list", "results", "patch", "delete", "unlock"];
const PROTECTED: [&str; 4] = ["attempt", "answer", "submit", "session"];

fn examples() -> &'static Value {
    static EXAMPLES: OnceLock<Value> = OnceLock::new();
    EXAMPLES.get_or_init(|| {
        serde_json::from_str(include_str!(
            "../../../../../../packages/common/src/contracts/assignment-examples.json"
        ))
        .unwrap()
    })
}

fn body(route: &str) -> Value {
    examples()[route]["request"]["body"].clone()
}

struct Client {
    app: Router,
    id: String,
}

impl Client {
    async fn send(&self, route: &str, token: &str, body: Value, status: u16) -> Value {
        self.send_with_student_state(route, token, body, status, true)
            .await
    }

    async fn send_with_student_state(
        &self,
        route: &str,
        token: &str,
        body: Value,
        status: u16,
        extended: bool,
    ) -> Value {
        let base = "/api/assignment";
        let (method, path) = match route {
            "list" => (
                "GET",
                body["quizzId"]
                    .as_str()
                    .map_or_else(|| base.to_string(), |id| format!("{base}?quizzId={id}")),
            ),
            "create" => ("POST", base.to_string()),
            "get" => ("GET", format!("{base}/{}", self.id)),
            "patch" => ("PATCH", format!("{base}/{}", self.id)),
            "delete" => ("DELETE", format!("{base}/{}", self.id)),
            "results" | "session" => ("GET", format!("{base}/{}/{route}", self.id)),
            _ => ("POST", format!("{base}/{}/{route}", self.id)),
        };
        let mut req = Request::builder().method(method).uri(path);
        if extended && matches!(route, "login" | "session" | "submit" | "results") {
            req = req.header("x-assignment-state", "2");
        }
        if !token.is_empty() {
            req = if matches!(route, "list" | "patch" | "unlock") {
                req.header("x-manager-token", token)
            } else {
                req.header(header::AUTHORIZATION, format!("Bearer {token}"))
            };
        }
        let peer = SocketAddr::from(([198, 51, 100, 197], 40003));
        let req = req
            .extension(ConnectInfo(peer))
            .header(header::CONTENT_TYPE, "application/json")
            .body(if body.is_null() || route == "list" {
                Body::empty()
            } else {
                Body::from(body.to_string())
            })
            .unwrap();
        let response = self.app.clone().oneshot(req).await.unwrap();
        assert_eq!(response.status().as_u16(), status, "{route}");
        let (parts, body) = response.into_parts();
        let bytes = to_bytes(body, 1 << 20).await.unwrap();
        if matches!(route, "get" | "login" | "session") {
            assert_eq!(parts.headers[header::CACHE_CONTROL], "no-store");
        }
        if status == 204 {
            assert!(bytes.is_empty());
            return Value::Null;
        }
        assert_eq!(parts.headers[header::CONTENT_TYPE], "application/json");
        let data: Value = serde_json::from_slice(&bytes).unwrap();
        if data["error"] == "locked" {
            assert!((1..=300).contains(&data["retryAfterSeconds"].as_i64().unwrap()));
            assert_eq!(
                parts.headers[header::RETRY_AFTER],
                data["retryAfterSeconds"].to_string()
            );
        }
        if status == 401 || status == 403 {
            let code = match status {
                403 => "invalid",
                _ if MANAGER.contains(&route) => "unauthorized",
                _ => "login_required",
            };
            let expected = serde_json::to_vec(&json!({"error": code})).unwrap();
            assert!(bytes[..] == expected, "{route}: non-uniform rejection");
        }
        data
    }

    async fn error(&self, route: &str, token: &str, body: Value, code: &str) {
        let case = examples()[route]["errors"]
            .as_array()
            .unwrap()
            .iter()
            .find(|e| e["code"] == code)
            .unwrap_or_else(|| panic!("{route} {code}"));
        let actual = self
            .send(route, token, body, case["status"].as_u64().unwrap() as u16)
            .await;
        let mut expected = case["body"].clone();
        if code == "locked" {
            expected["retryAfterSeconds"] = actual["retryAfterSeconds"].clone();
        }
        assert_eq!(actual, expected, "{route}");
    }
}

#[tokio::test]
async fn missing_credentials_and_database_errors_use_the_contract() {
    let client = Client {
        app: router(make_test_app_state().await),
        id: examples()["get"]["request"]["params"]["id"]
            .as_str()
            .unwrap()
            .into(),
    };
    for route in MANAGER {
        client.error(route, "", body(route), "unauthorized").await;
    }
    for route in PROTECTED {
        client.error(route, "", body(route), "login_required").await;
    }
    for route in MANAGER.into_iter().chain(PROTECTED).chain(["get", "login"]) {
        client
            .error(route, "unavailable", body(route), "internal")
            .await;
    }
    client.send("logout", "", json!({}), 204).await;
}

fn unique() -> String {
    uuid::Uuid::new_v4().simple().to_string()
}

async fn user(pool: &PgPool, role: &str) -> (i64, String) {
    let id = sqlx::query_scalar(
        "INSERT INTO users (username, password_hash, role) VALUES ($1, '-', $2) RETURNING id",
    )
    .bind(unique())
    .bind(role)
    .fetch_one(pool)
    .await
    .unwrap();
    (id, db::users::mint_session(pool, id, 1).await.unwrap())
}

struct Fixture {
    client: Client,
    pool: PgPool,
    owner: i64,
    teacher: String,
    quiz: String,
    class: i64,
    student: i64,
}

impl Fixture {
    async fn new() -> Self {
        let pool = crate::migrate::tests::disposable_test_pool().await;
        let (owner, teacher) = user(&pool, "lehrkraft").await;
        let quiz = unique();
        sqlx::query("INSERT INTO quizzes (id, subject, questions, owner_id) VALUES ($1, 'Bruchrechnen 1', $2, $3)")
            .bind(&quiz).bind(&examples()["study"]["success"][0]["body"]["questions"])
            .bind(owner).execute(&pool).await.unwrap();
        let mut state = make_test_app_state().await;
        state.db_pool = Some(pool.clone());
        let class = db::create_class(&state.db_pool, "Klasse 4b", owner)
            .await
            .unwrap();
        let student = db::create_student(
            &state.db_pool,
            "Mia",
            "Keller",
            &[class],
            owner,
            Some(owner),
            None,
            body("login")["pin"].as_str().unwrap(),
        )
        .await
        .unwrap();
        let client = Client {
            app: router(state),
            id: unique(),
        };
        Self {
            client,
            pool,
            owner,
            teacher,
            quiz,
            class,
            student,
        }
    }

    fn create_body(&self) -> Value {
        let mut request = body("create");
        request["id"] = json!(self.client.id);
        request["classId"] = json!(self.class);
        request["quizzId"] = json!(self.quiz);
        request["deadline"] = json!(chrono::Utc::now().timestamp_millis() + 86_400_000);
        request
    }

    async fn create(&self) -> Value {
        self.client
            .send("create", &self.teacher, self.create_body(), 200)
            .await
    }

    fn credentials(&self) -> Value {
        let mut data = body("login");
        data["studentId"] = json!(self.student);
        data
    }

    async fn login(&self) -> Value {
        self.client.send("login", "", self.credentials(), 200).await
    }

    async fn cleanup(&self) {
        for sql in [
            "DELETE FROM assignments WHERE quiz_id = $1",
            "DELETE FROM quizzes WHERE id = $1",
        ] {
            sqlx::query(sql)
                .bind(&self.quiz)
                .execute(&self.pool)
                .await
                .unwrap();
        }
        for sql in [
            "DELETE FROM students WHERE owner_id = $1",
            "DELETE FROM classes WHERE owner_id = $1",
            "DELETE FROM users WHERE id = $1",
        ] {
            sqlx::query(sql)
                .bind(self.owner)
                .execute(&self.pool)
                .await
                .unwrap();
        }
    }
}
