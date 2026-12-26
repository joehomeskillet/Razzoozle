//! DB tests for free solo play, practice, study, and repeat score delivery.
//! Requires a migrated disposable PostgreSQL database (`TEST_DATABASE_URL`).

use super::solo::{handle_get_quizzes, handle_solo_score, SoloScoreRequest, SoloScoreResponse};
use super::AppState;
use crate::db::pins::{store_solo_result, SoloResult, SoloSubmitOutcome};
use crate::state::GameRegistry;
use axum::extract::{ConnectInfo, Path, State};
use axum::http::{HeaderMap, StatusCode};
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
const OWNER: &str = "test_solo_score_owner";

type SubmitResult = Result<Json<SoloScoreResponse>, (StatusCode, String)>;

struct Fixture {
    pool: sqlx::PgPool,
    state: AppState,
    suffix: String,
    owner: i64,
}

impl Fixture {
    async fn new() -> Self {
        let url = crate::migrate::tests::test_database_url();
        let suffix = uuid::Uuid::new_v4().simple().to_string();
        let key = |label| format!("{label}_{suffix}");
        let options: sqlx::postgres::PgConnectOptions = url.parse().expect("valid test DB URL");
        let pool = sqlx::postgres::PgPoolOptions::new()
            .max_connections(10)
            .connect_with(options.application_name(&suffix))
            .await
            .expect("test DB reachable");
        let owner = crate::db::users::create_user(&pool, &key(OWNER), "irrelevant-pw", "lehrkraft")
            .await
            .unwrap();
        for quiz_id in [QUIZ_X, QUIZ_Y] {
            sqlx::query("INSERT INTO quizzes (id, subject, questions) VALUES ($1, 't', '[]')")
                .bind(key(quiz_id))
                .execute(&pool)
                .await
                .unwrap();
        }
        sqlx::query("INSERT INTO classes (owner_id, name) VALUES ($1, 'test_solo_score')")
            .bind(owner)
            .execute(&pool)
            .await
            .unwrap();

        let quiz: Quizz = serde_json::from_value(json!({
            "subject": "t",
            "questions": [{
                "question": "?", "type": "choice", "answers": ["a", "b"], "solutions": [1],
                "cooldown": 5, "time": 20
            }]
        }))
        .unwrap();
        let mut registry = GameRegistry::new(&None, quiz.clone()).await;
        registry.reload_quizzes([(key(QUIZ_X), quiz.clone()), (key(QUIZ_Y), quiz)].into());
        Self {
            state: AppState {
                registry: Arc::new(RwLock::new(registry)),
                db_pool: Some(pool.clone()),
                io: socketioxide::SocketIo::builder().build_layer().1,
            },
            pool,
            suffix,
            owner,
        }
    }

    fn key(&self, label: &str) -> String {
        format!("{label}_{}", self.suffix)
    }

    async fn cleanup(&self) {
        let quizzes = [self.key(QUIZ_X), self.key(QUIZ_Y)];
        let mut tx = self.pool.begin().await.unwrap();
        for (sql, ids) in [
            ("DELETE FROM solo_results WHERE quiz_id = ANY($1)", &quizzes),
            ("DELETE FROM assignments WHERE quiz_id = ANY($1)", &quizzes),
            ("DELETE FROM quizzes WHERE id = ANY($1)", &quizzes),
        ] {
            sqlx::query(sql).bind(ids).execute(&mut *tx).await.unwrap();
        }
        sqlx::query("DELETE FROM users WHERE id = $1")
            .bind(self.owner)
            .execute(&mut *tx)
            .await
            .unwrap();
        tx.commit().await.unwrap();
    }

    async fn submit_run(&self, quiz_id: &str, submission_id: uuid::Uuid) -> SubmitResult {
        self.submit_run_with_headers(quiz_id, submission_id, HeaderMap::new())
            .await
    }

    async fn submit_run_with_headers(
        &self,
        quiz_id: &str,
        submission_id: uuid::Uuid,
        headers: HeaderMap,
    ) -> SubmitResult {
        // Own client IP per call: the per-IP rate limit is not under test.
        static CLIENT: AtomicU8 = AtomicU8::new(0);
        let client = CLIENT.fetch_add(1, Ordering::Relaxed);
        let payload: SoloScoreRequest = serde_json::from_value(json!({
            "playerName": "Pi",
            "submissionId": submission_id,
            "answers": [{"questionIndex": 0, "answerId": 1}]
        }))
        .unwrap();
        handle_solo_score(
            headers,
            ConnectInfo(SocketAddr::from(([10, 78, 0, client], 1))),
            Path(self.key(quiz_id)),
            State(self.state.clone()),
            Json(payload),
        )
        .await
    }

    async fn result_count(&self) -> i64 {
        sqlx::query_scalar("SELECT COUNT(*) FROM solo_results WHERE quiz_id = ANY($1)")
            .bind([self.key(QUIZ_X), self.key(QUIZ_Y)])
            .fetch_one(&self.pool)
            .await
            .unwrap()
    }
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn solo_score_marks_only_the_confirmed_run_for_opted_in_clients() {
    let fx = Fixture::new().await;
    let old = uuid::Uuid::new_v4();
    let new = uuid::Uuid::new_v4();
    let _ = fx.submit_run(QUIZ_X, old).await.unwrap();
    sqlx::query("UPDATE solo_results SET answered_at = '2020-01-01T00:00:00Z' WHERE quiz_id = $1")
        .bind(fx.key(QUIZ_X))
        .execute(&fx.pool)
        .await
        .unwrap();

    let mut headers = HeaderMap::new();
    headers.insert("x-solo-score-state", "2".parse().unwrap());
    let Json(first) = fx
        .submit_run_with_headers(QUIZ_X, new, headers.clone())
        .await
        .unwrap();
    let Json(retry) = fx
        .submit_run_with_headers(QUIZ_X, new, headers)
        .await
        .unwrap();
    let Json(legacy) = fx.submit_run(QUIZ_X, new).await.unwrap();
    fx.cleanup().await;

    for response in [first, retry] {
        let data = serde_json::to_value(response).unwrap();
        let rows = data["leaderboard"].as_array().unwrap();
        assert_eq!(rows.len(), 2);
        for row in rows {
            assert_eq!(row["playerName"], "Pi");
            assert_eq!(row["score"], 1000);
            let older = row["answeredAt"] == "2020-01-01T00:00:00.000Z";
            assert_eq!(row["isOwnResult"], json!(!older));
        }
    }
    let legacy = serde_json::to_value(legacy).unwrap();
    assert!(legacy["leaderboard"]
        .as_array()
        .unwrap()
        .iter()
        .all(|row| row.get("isOwnResult").is_none()));
}

async fn solo_request(
    state: &AppState,
    quiz: &str,
    route: &str,
    token: Option<&str>,
    body: Option<serde_json::Value>,
) -> (StatusCode, String) {
    use axum::body::{to_bytes, Body};
    use axum::http::Request;
    use std::sync::atomic::AtomicU32;
    use tower::ServiceExt;

    static CLIENT: AtomicU32 = AtomicU32::new(0);
    let mut request = Request::builder().uri(format!("/api/quizz/{quiz}/{route}"));
    if let Some(token) = token {
        request = request.header("authorization", format!("Bearer {token}"));
    }
    let body = body.map_or_else(Body::empty, |body| Body::from(body.to_string()));
    if !matches!(route, "solo" | "study") {
        request = request
            .method("POST")
            .header("content-type", "application/json");
    }
    let mut request = request.body(body).unwrap();
    let ip = std::net::Ipv4Addr::from(0xc6120000 + CLIENT.fetch_add(1, Ordering::Relaxed));
    request
        .extensions_mut()
        .insert(ConnectInfo(SocketAddr::from((ip, 1))));
    let response = super::router(state.clone()).oneshot(request).await.unwrap();
    let status = response.status();
    let body = to_bytes(response.into_body(), 100_000).await.unwrap();
    (status, String::from_utf8(body.to_vec()).unwrap())
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn r9s3_solo_assignment_matrix() {
    let fx = Fixture::new().await;
    let quiz = fx.key(QUIZ_X);
    let owner = fx.owner;
    let role = |label: &str| fx.key(label);
    sqlx::query("UPDATE quizzes SET owner_id = $1, visibility = 'org' WHERE id = $2")
        .bind(owner)
        .bind(&quiz)
        .execute(&fx.pool)
        .await
        .unwrap();
    let Json(ids) = handle_get_quizzes(HeaderMap::new(), State(fx.state.clone())).await;
    assert!(!ids.contains(&quiz));
    let class: i64 = sqlx::query_scalar("SELECT id FROM classes WHERE owner_id = $1")
        .bind(owner)
        .fetch_one(&fx.pool)
        .await
        .unwrap();
    let mut tokens = Vec::new();
    for name in ["foreign", "owner", "admin"] {
        let user = if name == "owner" {
            owner
        } else {
            sqlx::query_scalar(
                "INSERT INTO users (username, password_hash, role) VALUES ($1, '-', $2) RETURNING id",
            )
            .bind(role(name)).bind(if name == "admin" { "admin" } else { "lehrkraft" })
            .fetch_one(&fx.pool).await.unwrap()
        };
        tokens.push(
            crate::db::users::mint_session(&fx.pool, user, 1)
                .await
                .unwrap(),
        );
    }
    let mut mismatches = Vec::new();
    for (lage, locked) in [
        ("none", false),
        ("open", true),
        ("mixed", true),
        ("closed", false),
        ("reopened", true),
        ("inactive_class", true),
        ("deleted_class", true),
    ] {
        let open = fx.key(OPEN);
        let other = fx.key(LIMITED);
        match lage {
            "none" => {}
            "open" | "mixed" => {
                sqlx::query(
                    "INSERT INTO assignments (id, quiz_id, assigned_at, owner_id, class_id, closes_at) \
                     VALUES ($1, $2, now(), $3, $4, CASE WHEN $5 THEN 'epoch'::timestamptz END)",
                )
                .bind(if lage == "open" { &open } else { &other })
                .bind(&quiz).bind(owner).bind(class).bind(lage == "mixed")
                .execute(&fx.pool).await.unwrap();
            }
            "closed" | "reopened" => {
                sqlx::query("UPDATE assignments SET closes_at = CASE WHEN $2 THEN clock_timestamp() + interval '1 day' ELSE 'epoch' END WHERE id = $1")
                    .bind(&open).bind(lage == "reopened").execute(&fx.pool).await.unwrap();
            }
            "inactive_class" => {
                sqlx::query("UPDATE classes SET active = false WHERE id = $1")
                    .bind(class)
                    .execute(&fx.pool)
                    .await
                    .unwrap();
            }
            "deleted_class" => {
                sqlx::query("DELETE FROM classes WHERE id = $1")
                    .bind(class)
                    .execute(&fx.pool)
                    .await
                    .unwrap();
            }
            _ => unreachable!(),
        }
        let mut scores = 0;
        let prior = fx.result_count().await;
        for (role, token) in ["foreign", "owner", "admin"].into_iter().zip(&tokens) {
            let denied = locked && role == "foreign";
            for (route, practice, body) in [
                ("solo", false, None),
                (
                    "check-answer",
                    false,
                    Some(json!({"questionIndex": 0, "answerId": 0})),
                ),
                (
                    "solo-score",
                    false,
                    Some(json!({"playerName": "Pi", "answers": []})),
                ),
                ("study", false, None),
                ("solo", true, None),
                (
                    "check-answer",
                    true,
                    Some(json!({"questionIndex": 0, "answerId": 1})),
                ),
                ("practice-score", true, Some(json!({"score": 1000}))),
            ] {
                let (status, body) = solo_request(&fx.state, &quiz, route, Some(token), body).await;
                let expected = if denied {
                    StatusCode::FORBIDDEN
                } else {
                    StatusCode::OK
                };
                if status != expected || (denied && body != "assignment_open") {
                    mismatches.push(format!(
                        "{lage}/{role}/{route} (practice={practice}): wanted {expected}, got {status} {body}"
                    ));
                }
                if !denied && status == StatusCode::OK {
                    let body: serde_json::Value = serde_json::from_str(&body).unwrap();
                    match route {
                        "solo" => {
                            assert_eq!(body["studyAllowed"], true);
                            assert!(body["questions"][0].get("solutions").is_none());
                        }
                        "check-answer" if practice => assert_eq!(body["correct"], true),
                        "check-answer" => assert_eq!(body["correctAnswer"], "b"),
                        "study" => assert_eq!(body["questions"][0]["solutions"], json!([1])),
                        "practice-score" => assert_eq!(body["leaderboard"], json!([])),
                        "solo-score" => scores += 1,
                        _ => unreachable!(),
                    }
                }
            }
        }
        let written = fx.result_count().await - prior;
        if written != scores {
            mismatches.push(format!("{lage}: wrote {written} scores, wanted {scores}"));
        }
    }
    sqlx::query("DELETE FROM users WHERE username = ANY($1)")
        .bind([role("foreign"), role("admin")])
        .execute(&fx.pool)
        .await
        .unwrap();
    fx.cleanup().await;
    assert!(mismatches.is_empty(), "{}", mismatches.join("\n"));
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn r9s3_cached_assignment_submission_is_rejected_without_writes() {
    let fx = Fixture::new().await;
    sqlx::query("INSERT INTO assignments (id, quiz_id, assigned_at) VALUES ($1, $2, now())")
        .bind(fx.key(OPEN))
        .bind(fx.key(QUIZ_X))
        .execute(&fx.pool)
        .await
        .unwrap();
    let mut responses = Vec::new();
    for id in [json!(fx.key(OPEN)), json!(null), json!(123)] {
        responses.push(
            solo_request(
                &fx.state,
                &fx.key(QUIZ_X),
                "solo-score",
                None,
                Some(json!({
                    "playerName": "Pi", "assignmentId": id, "studentToken": "old-client",
                })),
            )
            .await,
        );
    }
    let rows = fx.result_count().await;
    fx.cleanup().await;
    assert_eq!(rows, 0);
    for (status, body) in responses {
        assert_eq!(
            (status, body.as_str()),
            (StatusCode::BAD_REQUEST, "assignment_not_supported")
        );
    }
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn stored_submission_is_confirmed_after_the_quiz_was_shortened() {
    let fx = Fixture::new().await;
    let run = uuid::Uuid::new_v4();
    let Json(first) = fx.submit_run(QUIZ_X, run).await.unwrap();
    assert_eq!(first.leaderboard[0].score, 1000);
    let conflict = fx.submit_run(QUIZ_Y, run).await.unwrap_err();
    assert_eq!(conflict.0, StatusCode::CONFLICT);

    // Results retained for rollback stay out of the free leaderboard.
    sqlx::query("INSERT INTO assignments (id, quiz_id, assigned_at, closes_at) VALUES ($1, $2, now(), 'epoch')")
        .bind(fx.key(OPEN)).bind(fx.key(QUIZ_X)).execute(&fx.pool).await.unwrap();
    sqlx::query("INSERT INTO solo_results (id, quiz_id, player_name, score, answered_at, assignment_id) VALUES ($1, $2, 'Old', 1000, now(), $3)")
        .bind(fx.key("old-score")).bind(fx.key(QUIZ_X)).bind(fx.key(OPEN)).execute(&fx.pool).await.unwrap();

    // The teacher removes a question before the retry arrives.
    let quiz: Quizz = serde_json::from_value(json!({"subject": "t", "questions": []})).unwrap();
    fx.state
        .registry
        .write()
        .await
        .reload_quizzes([(fx.key(QUIZ_X), quiz)].into());

    let Json(retry) = fx.submit_run(QUIZ_X, run).await.unwrap();
    assert_eq!(retry.leaderboard.len(), 1);
    assert_eq!(
        retry.leaderboard[0].answered_at,
        first.leaderboard[0].answered_at
    );
    let invalid = fx
        .submit_run(QUIZ_X, uuid::Uuid::new_v4())
        .await
        .unwrap_err();
    assert_eq!(invalid.0, StatusCode::BAD_REQUEST);
    assert_eq!(fx.result_count().await, 2);
    fx.cleanup().await;
}

/// The retry finds no result yet, then the first delivery is stored and the quiz
/// loses the question before the retry reads it.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore]
async fn retry_overtaken_by_its_first_delivery_and_a_quiz_edit_is_confirmed() {
    let fx = Arc::new(Fixture::new().await);
    let run = uuid::Uuid::new_v4();
    let mut registry = fx.state.registry.write().await;
    // Own connection: polling over the pool would reuse the one being watched.
    let mut watcher = fx.pool.acquire().await.unwrap();
    let retry = {
        let fx = fx.clone();
        tokio::spawn(async move { fx.submit_run(QUIZ_X, run).await })
    };
    // The lookup ends in a rollback; after it the retry waits for the registry.
    tokio::time::timeout(std::time::Duration::from_secs(10), async {
        loop {
            let looked_up: bool = sqlx::query_scalar(
                "SELECT EXISTS (SELECT 1 FROM pg_stat_activity
                 WHERE application_name = $1 AND state = 'idle' AND query ILIKE 'rollback%')",
            )
            .bind(&fx.suffix)
            .fetch_one(&mut *watcher)
            .await
            .unwrap();
            if looked_up {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
    })
    .await
    .expect("the retry must look for its first delivery");

    let quiz_id = fx.key(QUIZ_X);
    let first = SoloResult {
        quiz_id: &quiz_id,
        player_name: "P",
        score: 1000,
        answered_at: chrono::Utc::now(),
        submission_id: Some(run),
    };
    assert_eq!(
        store_solo_result(&fx.pool, &first).await,
        Ok(SoloSubmitOutcome::Stored)
    );
    let quiz: Quizz = serde_json::from_value(json!({"subject": "t", "questions": []})).unwrap();
    registry.reload_quizzes([(quiz_id.clone(), quiz)].into());
    drop(registry);

    let Json(confirmed) = retry.await.unwrap().unwrap();
    assert_eq!(confirmed.leaderboard.len(), 1);
    assert_eq!(fx.result_count().await, 1);
    fx.cleanup().await;
}
