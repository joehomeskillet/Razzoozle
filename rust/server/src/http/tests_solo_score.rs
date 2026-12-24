//! DB tests for POST /api/quizz/:id/solo-score: assignment binding, student
//! tokens and attempt limits.
//! Requires a migrated Postgres test database (`DATABASE_URL`).
//! Run with: `cargo test tests_solo_score -- --ignored --test-threads=1`.

use super::solo::{handle_solo_score, SoloScoreRequest, SoloScoreResponse};
use super::AppState;
use crate::db::pins::{create_solo_session, store_solo_result, SoloResult, SoloSubmitOutcome};
use crate::state::GameRegistry;
use axum::extract::{ConnectInfo, Path, State};
use axum::http::StatusCode;
use axum::Json;
use razzoozle_protocol::quizz::Quizz;
use serde_json::json;
use std::net::SocketAddr;
use std::sync::atomic::{AtomicU8, Ordering};
use std::sync::Arc;
use tokio::sync::RwLock;

const QUIZ_X: &str = "test_solo_score_x";
const QUIZ_Y: &str = "test_solo_score_y";
const LIMITED: &str = "test_solo_score_limited";
const OPEN: &str = "test_solo_score_open";

type SubmitResult = Result<Json<SoloScoreResponse>, (StatusCode, String)>;

struct Fixture {
    pool: sqlx::PgPool,
    state: AppState,
    student_a: i64,
    student_b: i64,
}

impl Fixture {
    /// Quizzes X and Y; assignments LIMITED (max 1 attempt) and OPEN, both for X.
    async fn new() -> Self {
        let url = std::env::var("DATABASE_URL").expect("DATABASE_URL must point to a test DB");
        let pool = sqlx::postgres::PgPoolOptions::new()
            .max_connections(10)
            .connect(&url)
            .await
            .expect("test DB reachable");
        for sql in [
            "DELETE FROM solo_results WHERE quiz_id LIKE 'test_solo_score_%'",
            "DELETE FROM assignments WHERE id LIKE 'test_solo_score_%'",
            "DELETE FROM quizzes WHERE id LIKE 'test_solo_score_%'",
            "DELETE FROM users WHERE username LIKE 'test_solo_score_%'",
        ] {
            sqlx::query(sql).execute(&pool).await.unwrap();
        }
        for quiz_id in [QUIZ_X, QUIZ_Y] {
            sqlx::query("INSERT INTO quizzes (id, subject, questions) VALUES ($1, 't', '[]')")
                .bind(quiz_id)
                .execute(&pool)
                .await
                .unwrap();
        }
        for (id, metadata) in [(LIMITED, json!({"maxAttempts": 1})), (OPEN, json!({}))] {
            sqlx::query(
                "INSERT INTO assignments (id, quiz_id, assigned_at, metadata) VALUES ($1, $2, now(), $3)",
            )
            .bind(id)
            .bind(QUIZ_X)
            .bind(metadata)
            .execute(&pool)
            .await
            .unwrap();
        }
        let owner =
            crate::db::users::create_user(&pool, "test_solo_score_owner", "irrelevant-pw", "user")
                .await
                .unwrap();
        let class_id: i64 = sqlx::query_scalar(
            "INSERT INTO classes (owner_id, name) VALUES ($1, 'test_solo_score') RETURNING id",
        )
        .bind(owner)
        .fetch_one(&pool)
        .await
        .unwrap();
        let mut students = Vec::new();
        for name in ["test_solo_score_a", "test_solo_score_b"] {
            let id: i64 = sqlx::query_scalar(
                "INSERT INTO students (class_id, owner_id, display_name) VALUES ($1, $2, $3) RETURNING id",
            )
            .bind(class_id)
            .bind(owner)
            .bind(name)
            .fetch_one(&pool)
            .await
            .unwrap();
            students.push(id);
        }

        let quiz: Quizz = serde_json::from_value(json!({
            "subject": "t",
            "questions": [{
                "question": "?", "type": "choice", "answers": ["a", "b"], "solutions": [1],
                "cooldown": 5, "time": 20
            }]
        }))
        .unwrap();
        let mut registry = GameRegistry::new(&None, quiz.clone()).await;
        registry.reload_quizzes(
            [
                (QUIZ_X.to_string(), quiz.clone()),
                (QUIZ_Y.to_string(), quiz),
            ]
            .into(),
        );
        Self {
            state: AppState {
                registry: Arc::new(RwLock::new(registry)),
                db_pool: Some(pool.clone()),
                io: socketioxide::SocketIo::builder().build_layer().1,
            },
            pool,
            student_a: students[0],
            student_b: students[1],
        }
    }

    async fn mint(&self, token: &str, assignment_id: &str, student_id: i64) {
        create_solo_session(&self.pool, token, assignment_id, student_id, 120, None)
            .await
            .unwrap()
            .unwrap();
    }

    async fn submit(
        &self,
        quiz_id: &str,
        assignment_id: Option<&str>,
        token: Option<&str>,
    ) -> SubmitResult {
        // Own client IP per call: the per-IP rate limit is not under test.
        static CLIENT: AtomicU8 = AtomicU8::new(0);
        let client = CLIENT.fetch_add(1, Ordering::Relaxed);
        let payload: SoloScoreRequest = serde_json::from_value(json!({
            "playerName": "P",
            "assignmentId": assignment_id,
            "studentToken": token,
            "answers": [{"questionIndex": 0, "answerId": 1}]
        }))
        .unwrap();
        handle_solo_score(
            ConnectInfo(SocketAddr::from(([10, 78, 0, client], 1))),
            Path(quiz_id.to_string()),
            State(self.state.clone()),
            Json(payload),
        )
        .await
    }

    async fn result_count(&self) -> i64 {
        sqlx::query_scalar(
            "SELECT COUNT(*) FROM solo_results WHERE quiz_id LIKE 'test_solo_score_%'",
        )
        .fetch_one(&self.pool)
        .await
        .unwrap()
    }

    async fn unused_tokens(&self) -> i64 {
        sqlx::query_scalar(
            "SELECT COUNT(*) FROM solo_sessions WHERE assignment_id LIKE 'test_solo_score_%' AND NOT used",
        )
        .fetch_one(&self.pool)
        .await
        .unwrap()
    }
}

fn error(result: SubmitResult) -> (StatusCode, String) {
    result.err().expect("submission must be rejected")
}

#[tokio::test]
#[ignore]
async fn foreign_and_unknown_assignments_are_rejected_alike() {
    let fx = Fixture::new().await;
    let foreign = error(fx.submit(QUIZ_Y, Some(OPEN), None).await);
    let unknown = error(fx.submit(QUIZ_Y, Some("test_solo_score_none"), None).await);
    assert_eq!(foreign.0, StatusCode::NOT_FOUND);
    assert_eq!(foreign, unknown);
    assert_eq!(fx.result_count().await, 0);

    assert!(fx.submit(QUIZ_X, Some(OPEN), None).await.is_ok());
    assert!(fx.submit(QUIZ_Y, None, None).await.is_ok());
    assert_eq!(fx.result_count().await, 2);
}

#[tokio::test]
#[ignore]
async fn token_is_only_valid_for_its_own_assignment() {
    let fx = Fixture::new().await;
    fx.mint("tok-limited", LIMITED, fx.student_a).await;
    for assignment_id in [Some(OPEN), None] {
        let rejected = error(fx.submit(QUIZ_X, assignment_id, Some("tok-limited")).await);
        assert_eq!(rejected.0, StatusCode::FORBIDDEN);
    }
    assert_eq!((fx.result_count().await, fx.unused_tokens().await), (0, 1));

    assert!(fx
        .submit(QUIZ_X, Some(LIMITED), Some("tok-limited"))
        .await
        .is_ok());
    let replay = error(fx.submit(QUIZ_X, Some(LIMITED), Some("tok-limited")).await);
    assert_eq!(replay.0, StatusCode::FORBIDDEN);
    assert_eq!((fx.result_count().await, fx.unused_tokens().await), (1, 0));
}

#[tokio::test]
#[ignore]
async fn attempt_limit_counts_per_student() {
    let fx = Fixture::new().await;
    for (token, student) in [
        ("tok-a1", fx.student_a),
        ("tok-a2", fx.student_a),
        ("tok-b", fx.student_b),
    ] {
        fx.mint(token, LIMITED, student).await;
    }
    assert!(fx
        .submit(QUIZ_X, Some(LIMITED), Some("tok-a1"))
        .await
        .is_ok());
    assert!(fx
        .submit(QUIZ_X, Some(LIMITED), Some("tok-b"))
        .await
        .is_ok());
    let rejected = error(fx.submit(QUIZ_X, Some(LIMITED), Some("tok-a2")).await);
    assert_eq!(rejected.1, "Maximum number of attempts reached");
    // The rejected submission rolled its token consumption back.
    assert_eq!((fx.result_count().await, fx.unused_tokens().await), (2, 1));

    // A used attempt must not free a slot for a new token.
    let minted = create_solo_session(&fx.pool, "tok-b2", LIMITED, fx.student_b, 120, Some(1)).await;
    assert_eq!(minted, Ok(None));
}

#[tokio::test]
#[ignore]
async fn failed_insert_leaves_the_token_usable() {
    let fx = Fixture::new().await;
    fx.mint("tok-retry", LIMITED, fx.student_a).await;
    let store = |id: &'static str| {
        let pool = fx.pool.clone();
        async move {
            let result = SoloResult {
                id,
                quiz_id: QUIZ_X,
                player_name: "P",
                score: 0,
                answered_at: chrono::Utc::now(),
                assignment_id: Some(LIMITED),
            };
            store_solo_result(&pool, &result, Some("tok-retry"), Some(1)).await
        }
    };
    // Violates the safe_id domain, so the INSERT itself fails.
    assert!(store("not a safe id").await.is_err());
    assert_eq!(fx.unused_tokens().await, 1);
    assert_eq!(
        store("test_solo_score_r1").await,
        Ok(SoloSubmitOutcome::Stored)
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore]
async fn parallel_submissions_cannot_exceed_the_limit() {
    let fx = Fixture::new().await;
    let count_ok = |results: Vec<SubmitResult>| results.iter().filter(|r| r.is_ok()).count();

    let anonymous = tokio::join!(
        fx.submit(QUIZ_X, Some(LIMITED), None),
        fx.submit(QUIZ_X, Some(LIMITED), None),
        fx.submit(QUIZ_X, Some(LIMITED), None),
        fx.submit(QUIZ_X, Some(LIMITED), None),
    );
    assert_eq!(
        count_ok(vec![anonymous.0, anonymous.1, anonymous.2, anonymous.3]),
        1
    );

    for token in ["tok-1", "tok-2", "tok-3", "tok-4"] {
        fx.mint(token, LIMITED, fx.student_a).await;
    }
    let with_token = tokio::join!(
        fx.submit(QUIZ_X, Some(LIMITED), Some("tok-1")),
        fx.submit(QUIZ_X, Some(LIMITED), Some("tok-2")),
        fx.submit(QUIZ_X, Some(LIMITED), Some("tok-3")),
        fx.submit(QUIZ_X, Some(LIMITED), Some("tok-4")),
    );
    assert_eq!(
        count_ok(vec![with_token.0, with_token.1, with_token.2, with_token.3]),
        1
    );
    assert_eq!((fx.result_count().await, fx.unused_tokens().await), (2, 3));
}
