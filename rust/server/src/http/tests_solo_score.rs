//! DB tests for POST /api/quizz/:id/solo-score: assignment binding, student
//! tokens and attempt limits.
//! Requires a migrated disposable PostgreSQL database (`TEST_DATABASE_URL`).
//! Run with: `cargo test tests_solo_score -- --ignored --test-threads=1`.

use super::assignments::{
    handle_get_assignment_results, handle_validate_pin, GetAssignmentResultsResponse,
    ValidatePinRequest,
};
use super::solo::{handle_check_answer, handle_solo_score, SoloScoreRequest, SoloScoreResponse};
use super::AppState;
use crate::db::pins::{create_solo_session, store_solo_result, SoloResult, SoloSubmitOutcome};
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
const OTHER_OWNER: &str = "test_solo_score_other_owner";
const STUDENT_A: &str = "test_solo_score_a";

type SubmitResult = Result<Json<SoloScoreResponse>, (StatusCode, String)>;

struct Fixture {
    pool: sqlx::PgPool,
    state: AppState,
    suffix: String,
    owner: i64,
    other_owner: Option<i64>,
    student_a: i64,
    student_b: i64,
}

impl Fixture {
    /// Quizzes X and Y; assignments LIMITED (max 1 attempt) and OPEN, both for X.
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
        for (id, metadata) in [(LIMITED, json!({"maxAttempts": 1})), (OPEN, json!({}))] {
            sqlx::query(
                "INSERT INTO assignments (id, quiz_id, assigned_at, metadata, owner_id) VALUES ($1, $2, now(), $3, $4)",
            )
            .bind(key(id))
            .bind(key(QUIZ_X))
            .bind(metadata)
            .bind(owner)
            .execute(&pool)
            .await
            .unwrap();
        }
        let class_id: i64 = sqlx::query_scalar(
            "INSERT INTO classes (owner_id, name) VALUES ($1, 'test_solo_score') RETURNING id",
        )
        .bind(owner)
        .fetch_one(&pool)
        .await
        .unwrap();
        let mut students = Vec::new();
        for name in [STUDENT_A, "test_solo_score_b"] {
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
            other_owner: None,
            student_a: students[0],
            student_b: students[1],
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
        // Assignments cascade to their tokens. Users cascade to rosters and sessions.
        sqlx::query("DELETE FROM users WHERE id = ANY($1)")
            .bind([Some(self.owner), self.other_owner])
            .execute(&mut *tx)
            .await
            .unwrap();
        tx.commit().await.unwrap();
    }

    async fn mint(&self, token: &str, assignment_id: &str, student_id: i64) {
        create_solo_session(
            &self.pool,
            &self.key(token),
            &self.key(assignment_id),
            student_id,
            120,
            None,
        )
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
        self.submit_run(quiz_id, assignment_id, token, None).await
    }

    async fn submit_run(
        &self,
        quiz_id: &str,
        assignment_id: Option<&str>,
        token: Option<&str>,
        submission_id: Option<uuid::Uuid>,
    ) -> SubmitResult {
        // Own client IP per call: the per-IP rate limit is not under test.
        static CLIENT: AtomicU8 = AtomicU8::new(0);
        let client = CLIENT.fetch_add(1, Ordering::Relaxed);
        let payload: SoloScoreRequest = serde_json::from_value(json!({
            "playerName": "Pi",
            "assignmentId": assignment_id.map(|label| self.key(label)),
            "studentToken": token.map(|label| self.key(label)),
            "submissionId": submission_id,
            "answers": [{"questionIndex": 0, "answerId": 1}]
        }))
        .unwrap();
        handle_solo_score(
            HeaderMap::new(),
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

    async fn unused_tokens(&self) -> i64 {
        sqlx::query_scalar(
            "SELECT COUNT(*) FROM solo_sessions WHERE assignment_id = ANY($1) AND NOT used",
        )
        .bind([self.key(LIMITED), self.key(OPEN)])
        .fetch_one(&self.pool)
        .await
        .unwrap()
    }
}

fn error(result: SubmitResult) -> (StatusCode, String) {
    result.expect_err("submission must be rejected")
}

#[tokio::test]
#[ignore]
async fn overlapping_fixtures_can_submit_with_the_same_token_label() {
    let first = Fixture::new().await;
    first.mint("tok-shared", LIMITED, first.student_a).await;
    let second = Fixture::new().await;
    second.mint("tok-shared", LIMITED, second.student_a).await;

    let (first_result, second_result) = tokio::join!(
        first.submit(QUIZ_X, Some(LIMITED), Some("tok-shared")),
        second.submit(QUIZ_X, Some(LIMITED), Some("tok-shared")),
    );
    assert!(first_result.is_ok() && second_result.is_ok());
    assert_eq!(first.result_count().await, 1);
    first.cleanup().await;
    assert_eq!(first.result_count().await, 0);
    assert_eq!(second.result_count().await, 1);
    second.cleanup().await;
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
    fx.cleanup().await;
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
    fx.cleanup().await;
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
    let minted = create_solo_session(
        &fx.pool,
        &fx.key("tok-b2"),
        &fx.key(LIMITED),
        fx.student_b,
        120,
        Some(1),
    )
    .await;
    assert_eq!(minted, Ok(None));
    fx.cleanup().await;
}

#[tokio::test]
#[ignore]
async fn failed_insert_leaves_the_token_usable() {
    let fx = Fixture::new().await;
    fx.mint("tok-retry", LIMITED, fx.student_a).await;
    let store = |player_name: String| {
        let fx = &fx;
        async move {
            let quiz = fx.key(QUIZ_X);
            let assignment = fx.key(LIMITED);
            let result = SoloResult {
                quiz_id: &quiz,
                player_name: &player_name,
                score: 0,
                answered_at: chrono::Utc::now(),
                assignment_id: Some(&assignment),
                submission_id: None,
            };
            store_solo_result(
                &fx.pool,
                &result,
                Some(&fx.key("tok-retry")),
                Some(1),
                false,
            )
            .await
        }
    };
    // Exceeds varchar(100), so the INSERT itself fails.
    assert!(store("P".repeat(101)).await.is_err());
    assert_eq!(fx.unused_tokens().await, 1);
    assert_eq!(store("P".to_string()).await, Ok(SoloSubmitOutcome::Stored));
    fx.cleanup().await;
}

#[tokio::test]
#[ignore]
async fn consumed_legacy_session_without_result_does_not_use_attempt() {
    let fx = Fixture::new().await;
    fx.mint("tok-legacy", LIMITED, fx.student_a).await;
    sqlx::query(
        "UPDATE solo_sessions SET used = true, consumed_at = now() WHERE assignment_id = $1",
    )
    .bind(fx.key(LIMITED))
    .execute(&fx.pool)
    .await
    .unwrap();
    // A new result without a token must not pass for that session's old one.
    assert!(fx.submit(QUIZ_X, Some(LIMITED), None).await.is_ok());

    assert!(create_solo_session(
        &fx.pool,
        &fx.key("tok-replacement"),
        &fx.key(LIMITED),
        fx.student_a,
        120,
        Some(1)
    )
    .await
    .unwrap()
    .is_some());
    assert!(fx
        .submit(QUIZ_X, Some(LIMITED), Some("tok-replacement"))
        .await
        .is_ok());
    assert_eq!(fx.result_count().await, 2);
    assert_eq!(
        create_solo_session(
            &fx.pool,
            &fx.key("tok-extra"),
            &fx.key(LIMITED),
            fx.student_a,
            120,
            Some(1),
        )
        .await,
        Ok(None)
    );
    fx.cleanup().await;
}

/// Before result ids named their session, the token was consumed first and the
/// result inserted afterwards, however late, under a random id.
#[tokio::test]
#[ignore]
async fn result_stored_before_the_upgrade_still_uses_its_attempt() {
    let fx = Fixture::new().await;
    // The first consumption never got a result: its INSERT failed.
    fx.mint("tok-failed", LIMITED, fx.student_a).await;
    fx.mint("tok-old", LIMITED, fx.student_a).await;
    sqlx::query(
        "UPDATE solo_sessions SET used = true, consumed_at = now() - INTERVAL '1 hour'
         WHERE assignment_id = $1",
    )
    .bind(fx.key(LIMITED))
    .execute(&fx.pool)
    .await
    .unwrap();
    fx.mint("tok-open", LIMITED, fx.student_a).await;
    let mint = |token: &str, student_id: i64, max: i32| {
        let (token, assignment) = (fx.key(token), fx.key(LIMITED));
        let pool = fx.pool.clone();
        async move { create_solo_session(&pool, &token, &assignment, student_id, 120, Some(max)).await }
    };
    let random_id = uuid::Uuid::new_v4().simple().to_string();
    sqlx::query(
        "INSERT INTO solo_results (id, quiz_id, player_name, score, answered_at, assignment_id)
         VALUES ($1, $2, 'P', 1000, now(), $3)",
    )
    .bind(format!("{}-{}", fx.key(QUIZ_X), &random_id[..12]))
    .bind(fx.key(QUIZ_X))
    .bind(fx.key(LIMITED))
    .execute(&fx.pool)
    .await
    .unwrap();

    // Nothing says whose result it is, so the old rule for the whole assignment
    // stays: the limit is reached for a classmate as well.
    fx.mint("tok-classmate", LIMITED, fx.student_b).await;
    for token in ["tok-open", "tok-classmate"] {
        let rejected = error(fx.submit(QUIZ_X, Some(LIMITED), Some(token)).await);
        assert_eq!(rejected.1, "Maximum number of attempts reached");
    }
    sqlx::query("DELETE FROM solo_sessions WHERE assignment_id = $1 AND NOT used")
        .bind(fx.key(LIMITED))
        .execute(&fx.pool)
        .await
        .unwrap();
    assert_eq!(mint("tok-a", fx.student_a, 1).await, Ok(None));
    // One result is one attempt, although two tokens were consumed.
    assert!(mint("tok-a", fx.student_a, 2).await.unwrap().is_some());
    assert_eq!(mint("tok-b", fx.student_b, 1).await, Ok(None));
    assert!(mint("tok-b", fx.student_b, 2).await.unwrap().is_some());

    // A result with a session counts for the assignment as well.
    sqlx::query("UPDATE assignments SET metadata = '{\"maxAttempts\": 2}' WHERE id = $1")
        .bind(fx.key(LIMITED))
        .execute(&fx.pool)
        .await
        .unwrap();
    assert!(fx
        .submit(QUIZ_X, Some(LIMITED), Some("tok-b"))
        .await
        .is_ok());
    let rejected = error(fx.submit(QUIZ_X, Some(LIMITED), Some("tok-a")).await);
    assert_eq!(rejected.1, "Maximum number of attempts reached");
    fx.cleanup().await;
}

#[tokio::test]
#[ignore]
async fn stored_submission_is_confirmed_after_the_quiz_was_shortened() {
    let fx = Fixture::new().await;
    fx.mint("tok-run", OPEN, fx.student_a).await;
    let run = Some(uuid::Uuid::new_v4());
    for token in [None, Some("tok-run")] {
        let first = fx.submit_run(QUIZ_X, Some(OPEN), token, run).await;
        assert!(first.is_ok());
    }

    // The teacher removes a question before the retry arrives.
    let quiz: Quizz = serde_json::from_value(json!({"subject": "t", "questions": []})).unwrap();
    let mut registry = fx.state.registry.write().await;
    registry.reload_quizzes([(fx.key(QUIZ_X), quiz)].into());
    drop(registry);

    for token in [None, Some("tok-run")] {
        let Json(retry) = fx.submit_run(QUIZ_X, Some(OPEN), token, run).await.unwrap();
        assert_eq!(retry.leaderboard.len(), 2);
    }
    // Neither a new submission nor a foreign assignment profits from it.
    let new_run = Some(uuid::Uuid::new_v4());
    for (assignment, run) in [(OPEN, new_run), (LIMITED, run)] {
        let rejected = error(fx.submit_run(QUIZ_X, Some(assignment), None, run).await);
        assert_eq!(rejected.0, StatusCode::BAD_REQUEST);
    }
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
        tokio::spawn(async move { fx.submit_run(QUIZ_X, Some(OPEN), None, Some(run)).await })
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

    let (quiz_id, assignment_id) = (fx.key(QUIZ_X), fx.key(OPEN));
    let first = SoloResult {
        quiz_id: &quiz_id,
        player_name: "P",
        score: 1000,
        answered_at: chrono::Utc::now(),
        assignment_id: Some(&assignment_id),
        submission_id: Some(run),
    };
    assert_eq!(
        store_solo_result(&fx.pool, &first, None, None, false).await,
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

#[tokio::test]
#[ignore]
async fn repeated_submission_uses_one_result_even_after_limit_or_deadline() {
    let fx = Fixture::new().await;
    fx.mint("tok-run", LIMITED, fx.student_a).await;
    let run = Some(uuid::Uuid::new_v4());
    let (first, retry) = tokio::join!(
        fx.submit_run(QUIZ_X, Some(LIMITED), None, run),
        fx.submit_run(QUIZ_X, Some(LIMITED), None, run)
    );
    assert!(first.is_ok() && retry.is_ok());
    assert_eq!(fx.result_count().await, 1);
    assert_eq!(
        error(fx.submit_run(QUIZ_Y, None, None, run).await).0,
        StatusCode::CONFLICT
    );

    let token_run = Some(uuid::Uuid::new_v4());
    assert!(fx
        .submit_run(QUIZ_X, Some(LIMITED), Some("tok-run"), token_run)
        .await
        .is_ok());
    assert_eq!(
        create_solo_session(
            &fx.pool,
            &fx.key("tok-extra"),
            &fx.key(LIMITED),
            fx.student_a,
            120,
            Some(1),
        )
        .await,
        Ok(None)
    );
    sqlx::query("UPDATE assignments SET metadata = metadata || '{\"deadline\": 1}' WHERE id = $1")
        .bind(fx.key(LIMITED))
        .execute(&fx.pool)
        .await
        .unwrap();
    assert!(fx
        .submit_run(QUIZ_X, Some(LIMITED), None, run)
        .await
        .is_ok());
    assert!(fx
        .submit_run(QUIZ_X, Some(LIMITED), Some("tok-run"), token_run)
        .await
        .is_ok());
    assert_eq!(fx.result_count().await, 2);
    assert_eq!(
        error(
            fx.submit_run(QUIZ_X, Some(LIMITED), None, Some(uuid::Uuid::new_v4()))
                .await
        )
        .1,
        "Assignment deadline has passed"
    );
    fx.cleanup().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore]
async fn parallel_submissions_with_one_student_token_store_one_result() {
    let fx = Fixture::new().await;
    fx.mint("shared-token", OPEN, fx.student_a).await;

    let (first, second) = tokio::join!(
        fx.submit_run(
            QUIZ_X,
            Some(OPEN),
            Some("shared-token"),
            Some(uuid::Uuid::new_v4())
        ),
        fx.submit_run(
            QUIZ_X,
            Some(OPEN),
            Some("shared-token"),
            Some(uuid::Uuid::new_v4())
        )
    );
    let stored = fx.result_count().await;
    fx.cleanup().await;

    let rejected = match (first, second) {
        (Ok(_), Err(error)) | (Err(error), Ok(_)) => error,
        outcomes => panic!("expected one accepted and one rejected submission: {outcomes:?}"),
    };
    assert_eq!(
        rejected,
        (
            StatusCode::FORBIDDEN,
            "Student token is invalid, expired, or has already been used".into(),
        )
    );
    assert_eq!(stored, 1);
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
    fx.cleanup().await;
}

#[tokio::test]
#[ignore]
async fn assignment_metadata_throttles_misses_and_keeps_school_links_open() {
    use axum::body::Body;
    use axum::http::{header::RETRY_AFTER, Request};
    use tower::ServiceExt;

    let fx = Fixture::new().await;
    let app = super::router(fx.state.clone());
    let peer = ConnectInfo(SocketAddr::from(([198, 51, 100, 195], 40003)));
    let get = |id: String, peer: ConnectInfo<SocketAddr>| {
        let mut req = Request::builder()
            .uri(format!("/api/assignment/{id}"))
            .body(Body::empty())
            .unwrap();
        req.extensions_mut().insert(peer);
        app.clone().oneshot(req)
    };
    for n in 0..crate::state::ASSIGNMENT_MISS_RATE_MAX_PER_CLIENT {
        assert_eq!(
            get(fx.key(&format!("missing-{n}")), peer)
                .await
                .unwrap()
                .status(),
            StatusCode::NOT_FOUND
        );
    }
    let limited = get(fx.key("missing-limited"), peer).await.unwrap();
    assert_eq!(limited.status(), StatusCode::TOO_MANY_REQUESTS);
    let retry_after: u64 = limited.headers()[RETRY_AFTER]
        .to_str()
        .unwrap()
        .parse()
        .unwrap();
    assert!((1..=60).contains(&retry_after));
    let other_peer = ConnectInfo(SocketAddr::from(([198, 51, 100, 196], 40003)));
    assert_eq!(
        get(fx.key("missing-limited"), other_peer)
            .await
            .unwrap()
            .status(),
        StatusCode::NOT_FOUND
    );

    for _ in 0..600 {
        assert_eq!(
            get(fx.key(OPEN), peer).await.unwrap().status(),
            StatusCode::OK
        );
    }
    fx.cleanup().await;
}

/// An anonymous caller cannot bypass the assignment by leaving its ID out.
#[tokio::test]
#[ignore]
async fn check_answer_keeps_the_solution_back_while_an_assignment_is_open() {
    use super::solo::{handle_get_quiz_solo, handle_get_quiz_study, handle_get_quizzes};
    let fx = Fixture::new().await;
    sqlx::query("UPDATE quizzes SET visibility = 'org' WHERE id = ANY($1)")
        .bind([fx.key(QUIZ_X), fx.key(QUIZ_Y)])
        .execute(&fx.pool)
        .await
        .unwrap();
    let state = State(fx.state.clone());
    let Json(ids) = handle_get_quizzes(HeaderMap::new(), state.clone()).await;
    assert!(!ids.contains(&fx.key(QUIZ_X)) && !ids.contains(&fx.key(QUIZ_Y)));
    let peer = ConnectInfo(SocketAddr::from(([10, 78, 1, 2], 1)));
    let Json(assignment) = super::assignments::handle_get_assignment(
        HeaderMap::new(),
        peer,
        Path(fx.key(OPEN)),
        state.clone(),
    )
    .await
    .unwrap();
    let assignment = serde_json::to_value(assignment).unwrap();
    assert_eq!(assignment["quizzId"], fx.key(QUIZ_X));
    assert!(assignment.get("questions").is_none());
    assert!(assignment.get("correctAnswer").is_none());
    for (label, allowed) in [(QUIZ_X, false), (QUIZ_Y, true)] {
        let id = || Path(fx.key(label));
        let Json(solo) = handle_get_quiz_solo(HeaderMap::new(), peer, id(), state.clone())
            .await
            .unwrap();
        let wire = serde_json::to_value(solo).unwrap();
        assert_eq!(wire["studyAllowed"], allowed);
        assert!(wire["questions"][0].get("solutions").is_none());
        let study = handle_get_quiz_study(HeaderMap::new(), peer, id(), state.clone()).await;
        if allowed {
            assert_eq!(study.unwrap().0["questions"][0]["solutions"], json!([1]));
        } else {
            assert_eq!(
                study.unwrap_err(),
                (StatusCode::FORBIDDEN, "assignment_open".into())
            );
        }
    }
    let solution = |quiz_id: &str| {
        let answer = handle_check_answer(
            HeaderMap::new(),
            ConnectInfo(SocketAddr::from(([10, 78, 1, 1], 1))),
            Path(fx.key(quiz_id)),
            State(fx.state.clone()),
            Json(serde_json::from_value(json!({"questionIndex": 0, "answerId": 0})).unwrap()),
        );
        async {
            let Json(response) = answer.await.unwrap();
            let body = serde_json::to_value(&response).unwrap();
            assert_eq!(body["correct"], false);
            body.get("correctAnswer").cloned()
        }
    };

    assert_eq!(solution(QUIZ_X).await, None);
    assert_eq!(solution(QUIZ_Y).await, Some(json!("b")));

    // One assignment past its deadline is not enough, both are.
    for (label, expected) in [(OPEN, None), (LIMITED, Some(json!("b")))] {
        sqlx::query(
            "UPDATE assignments SET metadata = metadata || '{\"deadline\": 1}' WHERE id = $1",
        )
        .bind(fx.key(label))
        .execute(&fx.pool)
        .await
        .unwrap();
        assert_eq!(solution(QUIZ_X).await, expected);
    }
    fx.cleanup().await;
}

/// The leaderboard answers every submitter, so it must not reveal who is behind
/// a token. Only the teacher's results name the verified student.
#[tokio::test]
#[ignore]
async fn only_the_teacher_sees_the_student_behind_a_token() {
    let fx = Fixture::new().await;
    fx.mint("tok-name", OPEN, fx.student_a).await;
    for token in [Some("tok-name"), None] {
        let Json(response) = fx.submit(QUIZ_X, Some(OPEN), token).await.unwrap();
        assert!(response.leaderboard.iter().all(|e| e.player_name == "Pi"));
        let body = serde_json::to_string(&response).unwrap();
        assert!(!body.contains(STUDENT_A), "roster name leaked: {body}");
    }

    let session = crate::db::users::mint_session(&fx.pool, fx.owner, 1)
        .await
        .unwrap();
    let mut headers = HeaderMap::new();
    headers.insert("x-manager-token", session.parse().unwrap());
    let Json(GetAssignmentResultsResponse { results }) =
        handle_get_assignment_results(headers, Path(fx.key(OPEN)), State(fx.state.clone()))
            .await
            .unwrap();
    assert_eq!(results.len(), 2);
    assert!(results.iter().all(|r| r["playerName"] == "Pi"));
    let (verified, anonymous): (Vec<_>, Vec<_>) =
        results.iter().partition(|r| r.get("studentId").is_some());
    assert_eq!((verified.len(), anonymous.len()), (1, 1));
    assert_eq!(verified[0]["studentId"], fx.student_a);
    assert_eq!(verified[0]["studentName"], STUDENT_A);
    assert!(anonymous[0].get("studentName").is_none());
    fx.cleanup().await;
}

#[tokio::test]
#[ignore]
async fn foreign_teacher_cannot_mint_or_see_the_student_identity() {
    let mut fx = Fixture::new().await;
    // This session predates the roster change.
    fx.mint("tok-foreign-legacy", OPEN, fx.student_a).await;
    let other =
        crate::db::users::create_user(&fx.pool, &fx.key(OTHER_OWNER), "irrelevant-pw", "lehrkraft")
            .await
            .unwrap();
    fx.other_owner = Some(other);
    sqlx::query("UPDATE assignments SET owner_id = $1 WHERE id = $2")
        .bind(other)
        .bind(fx.key(OPEN))
        .execute(&fx.pool)
        .await
        .unwrap();
    let pin = super::emoji_pin::generate_pin();
    sqlx::query("UPDATE students SET pin = $1 WHERE id = $2")
        .bind(&pin)
        .bind(fx.student_a)
        .execute(&fx.pool)
        .await
        .unwrap();
    let validate = |assignment: &str| {
        handle_validate_pin(
            HeaderMap::new(),
            ConnectInfo(SocketAddr::from(([10, 78, 1, 1], 1))),
            Path(fx.key(assignment)),
            State(fx.state.clone()),
            Json(ValidatePinRequest {
                student_id: fx.student_a,
                pin: pin.clone(),
            }),
        )
    };
    assert!(validate(LIMITED).await.is_ok());
    assert_eq!(validate(OPEN).await.err().unwrap().0, StatusCode::FORBIDDEN);

    assert_eq!(
        create_solo_session(
            &fx.pool,
            &fx.key("tok-foreign"),
            &fx.key(OPEN),
            fx.student_a,
            120,
            None,
        )
        .await,
        Ok(None)
    );
    // Existing sessions can still produce results, with the roster fields redacted.
    let _ = fx
        .submit(QUIZ_X, Some(OPEN), Some("tok-foreign-legacy"))
        .await
        .unwrap();
    let session = crate::db::users::mint_session(&fx.pool, other, 1)
        .await
        .unwrap();
    let mut headers = HeaderMap::new();
    headers.insert("x-manager-token", session.parse().unwrap());
    let Json(GetAssignmentResultsResponse { results }) =
        handle_get_assignment_results(headers, Path(fx.key(OPEN)), State(fx.state.clone()))
            .await
            .unwrap();
    assert_eq!(results.len(), 1);
    assert!(results[0].get("studentId").is_none());
    assert!(results[0].get("studentName").is_none());
    fx.cleanup().await;
}

/// A tokenless submission must not count past a token submission in flight.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore]
async fn tokenless_submission_waits_for_a_token_submission_in_flight() {
    let fx = Arc::new(Fixture::new().await);
    fx.mint("tok-mixed", LIMITED, fx.student_a).await;

    // Holding the session row stops the token submission midway.
    let mut blocker = fx.pool.begin().await.unwrap();
    sqlx::query("SELECT 1 FROM solo_sessions WHERE assignment_id = $1 FOR UPDATE")
        .bind(fx.key(LIMITED))
        .execute(&mut *blocker)
        .await
        .unwrap();
    let spawn = |token: Option<&'static str>| {
        let fx = fx.clone();
        tokio::spawn(async move { fx.submit(QUIZ_X, Some(LIMITED), token).await })
    };
    let blocked = |count: i64| {
        let fx = fx.clone();
        async move {
            let waiting: i64 = sqlx::query_scalar(
                "SELECT COUNT(*) FROM pg_stat_activity
                 WHERE datname = current_database() AND application_name = $1
                   AND wait_event_type = 'Lock'",
            )
            .bind(&fx.suffix)
            .fetch_one(&fx.pool)
            .await
            .unwrap();
            waiting >= count
        }
    };
    let deadline = std::time::Duration::from_secs(10);
    let pause = std::time::Duration::from_millis(10);

    let with_token = spawn(Some("tok-mixed"));
    tokio::time::timeout(deadline, async {
        while !blocked(1).await {
            tokio::time::sleep(pause).await;
        }
    })
    .await
    .expect("token submission must reach the held row");

    let anonymous = spawn(None);
    tokio::time::timeout(deadline, async {
        while !anonymous.is_finished() && !blocked(2).await {
            tokio::time::sleep(pause).await;
        }
    })
    .await
    .expect("tokenless submission must finish or wait");

    blocker.rollback().await.unwrap();
    assert!(with_token.await.unwrap().is_ok());
    let rejected = error(anonymous.await.unwrap());
    assert_eq!(rejected.1, "Maximum number of attempts reached");
    assert_eq!(fx.result_count().await, 1);
    fx.cleanup().await;
}
