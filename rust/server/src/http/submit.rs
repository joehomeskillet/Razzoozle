//! POST /api/submit/:token — public owner-scoped question submission.
//!
//! Resolves the manager via `users.submit_token`, stamps `owner_id` on the
//! pending submission so it shows up in that manager's moderation queue.

use axum::{
    extract::{ConnectInfo, Path, State},
    http::{HeaderMap, StatusCode},
    Json,
};
use serde::Deserialize;
use sqlx::PgPool;
use std::net::SocketAddr;

use crate::db;
use crate::socket::validation;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubmitRequest {
    pub submitted_by: String,
    pub question: serde_json::Value,
    #[serde(default)]
    pub category: Option<String>,
    /// One id per form submission. A retry repeats it. Old clients omit it.
    #[serde(default)]
    pub id: Option<String>,
}

/// The columns are `submitted_by VARCHAR(100)` and `category VARCHAR(50)`, and
/// PostgreSQL text cannot hold U+0000. Same name rule as `storedNameValidator`
/// in packages/common; the category is free text, as in `submissionValidator`.
fn sender_is_valid(submitted_by: &str, category: Option<&str>) -> bool {
    !submitted_by_rejected(submitted_by)
        && category.is_none_or(|c| c.chars().count() <= 50 && !c.contains('\0'))
}

/// POST /api/submit/:token
///
/// Public (no session). Token identifies the receiving manager.
/// 404 when the token is unknown or the user is inactive.
/// The same budget as the form on the socket. This path has no client id, so the
/// address counts; the prefix keeps it apart from the ids that clients choose.
pub async fn handle_submit(
    headers: HeaderMap,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    Path(token): Path<String>,
    State(db_pool): State<Option<PgPool>>,
    Json(req): Json<SubmitRequest>,
) -> Result<StatusCode, (StatusCode, String)> {
    let client = format!("ip:{}", super::request_throttle_key(addr, &headers));
    if !super::RATE_LIMITER.check_public_submission_rate(&client) {
        return Err((
            StatusCode::TOO_MANY_REQUESTS,
            "Too many requests".to_string(),
        ));
    }
    store_submission(token, db_pool, req).await
}

async fn store_submission(
    token: String,
    db_pool: Option<PgPool>,
    req: SubmitRequest,
) -> Result<StatusCode, (StatusCode, String)> {
    let owner_id = match db::users::owner_by_submit_token(&db_pool, &token).await {
        Ok(Some(id)) => id,
        Ok(None) => {
            return Err((StatusCode::NOT_FOUND, "Not found".to_string()));
        }
        Err(_) => {
            return Err((
                StatusCode::INTERNAL_SERVER_ERROR,
                "Database error".to_string(),
            ));
        }
    };

    let id = db::resolve_submission_id(req.id.as_deref())
        .map_err(|key| (StatusCode::BAD_REQUEST, key.to_string()))?;
    match db::accept_public_submission(&db_pool, &id, Some(owner_id), || validate_submission(req))
        .await
    {
        Ok(()) => Ok(StatusCode::CREATED),
        Err(db::AcceptSubmissionError::QueueFull) => {
            Err((StatusCode::TOO_MANY_REQUESTS, "Queue full".to_string()))
        }
        Err(db::AcceptSubmissionError::Invalid(key)) => {
            Err((StatusCode::BAD_REQUEST, key.to_string()))
        }
        Err(db::AcceptSubmissionError::Store(_)) => Err((
            StatusCode::INTERNAL_SERVER_ERROR,
            "Failed to save submission".to_string(),
        )),
    }
}

fn validate_submission(req: SubmitRequest) -> Result<db::PublicSubmission, &'static str> {
    let submitted_by = req.submitted_by.trim().to_string();
    let mut question = req.question;
    let q_text = question
        .get("question")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    let question_bytes = serde_json::to_string(&question)
        .map(|s| s.len())
        .unwrap_or(usize::MAX);

    if !sender_is_valid(&submitted_by, req.category.as_deref())
        || q_text.chars().count() > 1000
        || question_bytes > 16_384
    {
        return Err("Invalid submission");
    }

    validation::validate_and_normalize_question(&mut question)?;
    // The shared validator accepts a whitespace-only text; the public form does not.
    if q_text.is_empty() {
        return Err("errors:quizz.questionEmpty");
    }

    Ok(db::PublicSubmission {
        submitted_by,
        question,
        category: req.category,
    })
}

/// Player-name minimum after trim. The 100-character cap stays.
/// Unicode scalar values, same as `str::chars().count()`.
pub(crate) fn submitted_by_rejected(submitted_by: &str) -> bool {
    let name_len = submitted_by.trim().chars().count();
    !(crate::state::USERNAME_MIN_LEN..=100).contains(&name_len) || submitted_by.contains('\0')
}

#[cfg(test)]
mod tests {
    use super::submitted_by_rejected;

    #[test]
    fn submitted_by_minimum_is_two_after_trim() {
        assert!(submitted_by_rejected("A"));
        assert!(submitted_by_rejected("  A  "));
        // One emoji is one scalar and two UTF-16 units. The minimum counts scalars.
        assert!(submitted_by_rejected("😀"));
        assert!(!submitted_by_rejected("Li"));
        assert!(!submitted_by_rejected("👍a"));
        assert!(!submitted_by_rejected("  Li  "));
        assert!(!submitted_by_rejected(&"a".repeat(100)));
        assert!(submitted_by_rejected(&"a".repeat(101)));
    }

    use super::*;
    use serde_json::json;
    use uuid::Uuid;

    #[test]
    fn sender_follows_the_column_widths() {
        for (name, expected) in [
            ("A".to_string(), false),
            ("\u{85}😀\u{85}".to_string(), false),
            ("\u{85}😀a\u{85}".to_string(), true),
            ("🌳".repeat(100), true),
            (String::new(), false),
            ("🌳".repeat(101), false),
            ("An\0na".to_string(), false),
        ] {
            assert_eq!(sender_is_valid(&name, None), expected, "{name:?}");
        }
    }

    // submissionValidator in packages/common runs the same fixture.
    #[test]
    fn shared_submission_category_cases() {
        let cases: Vec<serde_json::Value> = serde_json::from_str(include_str!(
            "../../../../packages/common/src/validators/__fixtures__/submission-category-cases.json"
        ))
        .unwrap();
        assert!(!cases.is_empty());

        for case in cases {
            let request: SubmitRequest = serde_json::from_value(json!({
                "submittedBy": "Anna", "question": {}, "category": case["category"]
            }))
            .unwrap();
            assert_eq!(request.category.as_deref(), case["category"].as_str());
            assert_eq!(
                sender_is_valid(&request.submitted_by, request.category.as_deref()),
                case["valid"].as_bool().unwrap(),
                "{}",
                case["name"]
            );
        }
    }

    #[tokio::test]
    #[ignore = "requires R2 disposable PostgreSQL"]
    async fn r2_submit_returns_the_key_of_the_invalid_field() {
        let slider = json!({
            "question": "Guess?", "type": "slider", "min": 0, "max": 10,
            "correct": 5, "step": 1, "cooldown": 5, "time": 20
        });
        let with = |key: &str, value: serde_json::Value| {
            let mut question = slider.clone();
            question[key] = value;
            question
        };
        let cases = [
            (with("step", json!(0)), "errors:quizz.sliderStepPositive"),
            (with("question", json!(42)), "errors:quizz.questionEmpty"),
            (with("question", json!("")), "errors:quizz.questionEmpty"),
            (with("question", json!("  ")), "errors:quizz.questionEmpty"),
            (json!("no object"), "errors:quizz.invalidPayload"),
            (
                with("question", json!("x".repeat(1001))),
                "Invalid submission",
            ),
            (
                with("unit", json!("x".repeat(16_384))),
                "Invalid submission",
            ),
        ];

        let pool = crate::migrate::tests::disposable_test_pool().await;
        let name = format!("r2-submit-{}", Uuid::new_v4());
        let user_id = db::users::create_user(&pool, &name, "test-only", "user")
            .await
            .unwrap();
        let db_pool = Some(pool.clone());
        let token = db::users::get_submit_token(&db_pool, user_id)
            .await
            .unwrap();

        let mut results = Vec::new();
        for (question, expected) in cases {
            let result = store_submission(
                token.clone(),
                db_pool.clone(),
                SubmitRequest {
                    submitted_by: "Anna".into(),
                    question,
                    category: None,
                    id: None,
                },
            )
            .await;
            results.push((result, expected));
        }
        sqlx::query("DELETE FROM users WHERE id = $1")
            .bind(user_id)
            .execute(&pool)
            .await
            .unwrap();

        for (result, expected) in results {
            assert_eq!(
                result.unwrap_err(),
                (StatusCode::BAD_REQUEST, expected.to_string())
            );
        }
    }

    #[tokio::test]
    async fn the_rest_path_has_the_budget_of_the_form() {
        use axum::{body::Body, http::Request};
        use tower::ServiceExt;

        let app = crate::http::router(crate::http::AppState {
            registry: crate::socket::test_support::empty_registry().await,
            db_pool: None,
            io: socketioxide::SocketIo::builder().build_layer().1,
        });
        let submit = |ip: &'static str| {
            let app = app.clone();
            async move {
                let body = json!({ "submittedBy": "Anna", "question": choice_question("Why?") });
                let mut request = Request::post("/api/submit/unknown")
                    .header("content-type", "application/json")
                    .header("x-forwarded-for", ip)
                    .body(Body::from(body.to_string()))
                    .unwrap();
                let peer: SocketAddr = "127.0.0.1:40003".parse().unwrap();
                request.extensions_mut().insert(ConnectInfo(peer));
                app.oneshot(request).await.unwrap().status()
            }
        };
        for _ in 0..crate::state::SUBMISSION_RATE_MAX_PER_CLIENT {
            assert_eq!(submit("198.51.100.120").await, StatusCode::NOT_FOUND);
        }
        assert_eq!(
            submit("198.51.100.120").await,
            StatusCode::TOO_MANY_REQUESTS
        );
        assert_eq!(submit("198.51.100.121").await, StatusCode::NOT_FOUND);
    }

    async fn disposable_pool() -> PgPool {
        crate::migrate::tests::disposable_test_pool().await
    }

    #[tokio::test]
    #[ignore = "requires disposable PostgreSQL"]
    async fn g2_submission_same_text_keeps_reviewed_status() {
        let pool = disposable_pool().await;
        let name = format!("g2-submit-{}", Uuid::new_v4());
        let user_id = db::users::create_user(&pool, &name, "test-only", "user")
            .await
            .unwrap();
        let db_pool = Some(pool.clone());
        let token = db::users::get_submit_token(&db_pool, user_id)
            .await
            .unwrap();
        let question = json!({
            "question": "What is 2+2?",
            "type": "choice",
            "answers": ["3", "4"],
            "solutions": [1],
            "cooldown": 5,
            "time": 20
        });
        let other_answers = json!({
            "question": "What is 2+2?",
            "type": "choice",
            "answers": ["4", "5"],
            "solutions": [0],
            "cooldown": 5,
            "time": 20
        });
        let retry_id = format!("g2-retry-{}", Uuid::new_v4());
        let corrected_id = format!("g2-cat-{}", Uuid::new_v4());
        let submit = |submitted_by: &str,
                      question: serde_json::Value,
                      id: Option<String>,
                      category: Option<String>| {
            store_submission(
                token.clone(),
                db_pool.clone(),
                SubmitRequest {
                    submitted_by: submitted_by.into(),
                    question,
                    category,
                    id,
                },
            )
        };

        submit("Anna", question.clone(), Some(retry_id.clone()), None)
            .await
            .unwrap();
        let listed = || async {
            sqlx::query_as::<_, (String, String, String, Option<String>)>(
                "SELECT id, status, submitted_by, category FROM submissions \
                 WHERE owner_id = $1 AND question->>'question' = 'What is 2+2?' \
                 ORDER BY submitted_at ASC, id ASC",
            )
            .bind(user_id)
            .fetch_all(&pool)
            .await
        };
        let first = listed().await.unwrap();
        assert_eq!(first.len(), 1);
        let first_id = first[0].0.clone();
        sqlx::query("UPDATE submissions SET status = 'approved' WHERE id = $1")
            .bind(&first_id)
            .execute(&pool)
            .await
            .unwrap();

        submit("Anna", question.clone(), Some(retry_id.clone()), None)
            .await
            .unwrap();
        let after_retry = listed().await.unwrap();

        submit(
            "Anna",
            question.clone(),
            Some(corrected_id.clone()),
            Some("science".into()),
        )
        .await
        .unwrap();
        let after_category = listed().await.unwrap();

        submit("Anna", other_answers, None, None).await.unwrap();
        let after_old_client = listed().await.unwrap();

        sqlx::query("DELETE FROM submissions WHERE owner_id = $1")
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
            first_id,
            db::storage_submission_id(Some(user_id), &retry_id)
        );
        assert_eq!(
            after_retry,
            vec![(
                first_id.clone(),
                "approved".to_string(),
                "Anna".to_string(),
                None,
            )]
        );
        assert_eq!(after_category.len(), 2, "{after_category:?}");
        assert_eq!(after_category[0].1, "approved");
        assert_eq!(
            after_category[1].0,
            db::storage_submission_id(Some(user_id), &corrected_id)
        );
        assert_eq!(after_category[1].3.as_deref(), Some("science"));
        assert_eq!(after_old_client.len(), 3, "{after_old_client:?}");
        assert_eq!(after_old_client[0].1, "approved");
        assert_ne!(after_old_client[2].0, retry_id);
        assert_eq!(after_old_client[2].1, "pending");
    }

    fn choice_question(text: &str) -> serde_json::Value {
        json!({
            "question": text,
            "type": "choice",
            "answers": ["No", "Yes"],
            "solutions": [1],
            "cooldown": 5,
            "time": 20
        })
    }

    fn submit_for(
        token: &str,
        pool: &Option<PgPool>,
        text: &str,
        id: Option<String>,
        category: Option<String>,
    ) -> impl std::future::Future<Output = Result<StatusCode, (StatusCode, String)>> + Send {
        let token = token.to_string();
        let pool = pool.clone();
        let text = text.to_string();
        async move {
            store_submission(
                token,
                pool,
                SubmitRequest {
                    submitted_by: "Anna".into(),
                    question: choice_question(&text),
                    category,
                    id,
                },
            )
            .await
        }
    }

    #[tokio::test]
    #[ignore = "requires disposable PostgreSQL"]
    async fn rr2_parallel_first_requests_store_one_row_per_recipient_and_client_id() {
        let pool = disposable_pool().await;
        let db_pool = Some(pool.clone());
        let name_a = format!("rr2a-{}", Uuid::new_v4());
        let name_b = format!("rr2b-{}", Uuid::new_v4());
        let owner_a = db::users::create_user(&pool, &name_a, "test-only", "user")
            .await
            .unwrap();
        let owner_b = db::users::create_user(&pool, &name_b, "test-only", "user")
            .await
            .unwrap();
        let token_a = db::users::get_submit_token(&db_pool, owner_a)
            .await
            .unwrap();
        let token_b = db::users::get_submit_token(&db_pool, owner_b)
            .await
            .unwrap();
        let shared = "shared-client-id";

        let barrier = tokio::sync::Barrier::new(2);
        let first_request = || async {
            barrier.wait().await;
            submit_for(
                &token_a,
                &db_pool,
                "Question for A",
                Some(shared.into()),
                Some("history".into()),
            )
            .await
        };
        let (left, twin) = tokio::join!(first_request(), first_request());
        let first_count = db::get_submissions_full(&db_pool, Some(owner_a))
            .await
            .unwrap()
            .len();
        let right = submit_for(
            &token_b,
            &db_pool,
            "Question for B",
            Some(shared.into()),
            None,
        )
        .await;
        let mismatch = submit_for(
            &token_a,
            &db_pool,
            "A different question",
            Some(shared.into()),
            None,
        )
        .await;
        let old_one = submit_for(&token_a, &db_pool, "Old client one", None, None).await;
        let old_two = submit_for(&token_a, &db_pool, "Old client two", None, None).await;
        let corrected = submit_for(
            &token_a,
            &db_pool,
            "Question for A",
            Some("corrected-client-id".into()),
            Some("science".into()),
        )
        .await;

        let list_a = db::get_submissions_full(&db_pool, Some(owner_a))
            .await
            .unwrap();
        let list_b = db::get_submissions_full(&db_pool, Some(owner_b))
            .await
            .unwrap();
        let texts = |rows: &[serde_json::Value]| -> Vec<String> {
            rows.iter()
                .filter_map(|row| {
                    row.get("question")
                        .and_then(|question| question.get("question"))
                        .and_then(|text| text.as_str())
                        .map(str::to_string)
                })
                .collect()
        };
        let texts_a = texts(&list_a);
        let texts_b = texts(&list_b);
        let shared_rows: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM submissions WHERE id = $1 OR id = $2")
                .bind(db::storage_submission_id(Some(owner_a), shared))
                .bind(db::storage_submission_id(Some(owner_b), shared))
                .fetch_one(&pool)
                .await
                .unwrap();
        let old_rows: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM submissions WHERE owner_id = $1 AND question->>'question' IN ('Old client one', 'Old client two')",
        )
        .bind(owner_a)
        .fetch_one(&pool)
        .await
        .unwrap();

        sqlx::query("DELETE FROM submissions WHERE owner_id = $1 OR owner_id = $2")
            .bind(owner_a)
            .bind(owner_b)
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("DELETE FROM users WHERE id = $1 OR id = $2")
            .bind(owner_a)
            .bind(owner_b)
            .execute(&pool)
            .await
            .unwrap();

        assert_eq!(left.unwrap(), StatusCode::CREATED);
        assert_eq!(right.unwrap(), StatusCode::CREATED);
        assert_eq!(twin.unwrap(), StatusCode::CREATED);
        assert_eq!(first_count, 1);
        assert_eq!(shared_rows, 2);
        assert!(texts_a.iter().any(|text| text == "Question for A"));
        assert!(!texts_a.iter().any(|text| text == "Question for B"));
        assert!(texts_b.iter().any(|text| text == "Question for B"));
        assert_eq!(mismatch.unwrap(), StatusCode::CREATED);
        assert!(!texts_a.iter().any(|text| text == "A different question"));
        assert_eq!(old_one.unwrap(), StatusCode::CREATED);
        assert_eq!(old_two.unwrap(), StatusCode::CREATED);
        assert_eq!(old_rows, 2);
        assert_eq!(corrected.unwrap(), StatusCode::CREATED);
        for category in ["history", "science"] {
            assert!(list_a.iter().any(|row| {
                row["question"]["question"] == "Question for A" && row["category"] == category
            }));
        }
    }

    #[tokio::test]
    #[ignore = "requires disposable PostgreSQL"]
    async fn rr2_full_queue_still_confirms_the_stored_retry() {
        let pool = disposable_pool().await;
        let db_pool = Some(pool.clone());
        let name = format!("rr2cap-{}", Uuid::new_v4());
        let owner = db::users::create_user(&pool, &name, "test-only", "user")
            .await
            .unwrap();
        let token = db::users::get_submit_token(&db_pool, owner).await.unwrap();
        let stored = submit_for(
            &token,
            &db_pool,
            "Last free slot",
            Some("slot-id".into()),
            None,
        )
        .await;
        // The other rows belong to nobody, so that only the global cap is reached.
        let prefix = format!("fill{}", Uuid::new_v4().simple());
        sqlx::query(
            "INSERT INTO submissions (id, status, submitted_by, submitted_at, question, source) \
             SELECT $1 || g::text, 'pending', 'Fill', now(), '{\"question\":\"filler\"}'::jsonb, 'submission' \
             FROM generate_series(1, 599 - (SELECT count(*) FROM submissions WHERE status = 'pending')) AS g",
        )
        .bind(&prefix)
        .execute(&pool)
        .await
        .unwrap();
        let last = submit_for(&token, &db_pool, "Last global place", None, None).await;
        let retry = submit_for(&token, &db_pool, "", Some("slot-id".into()), None).await;
        let fresh = submit_for(&token, &db_pool, "One more", Some("fresh-id".into()), None).await;

        sqlx::query("DELETE FROM submissions WHERE owner_id = $1 OR id LIKE $2 || '%'")
            .bind(owner)
            .bind(&prefix)
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("DELETE FROM users WHERE id = $1")
            .bind(owner)
            .execute(&pool)
            .await
            .unwrap();

        assert_eq!(stored.unwrap(), StatusCode::CREATED);
        assert_eq!(last.unwrap(), StatusCode::CREATED);
        assert_eq!(retry.unwrap(), StatusCode::CREATED);
        assert_eq!(
            fresh.unwrap_err(),
            (StatusCode::TOO_MANY_REQUESTS, "Queue full".to_string())
        );
    }

    /// One link must not take the queue away from the other teachers.
    #[tokio::test]
    #[ignore = "requires disposable PostgreSQL"]
    async fn the_cap_of_one_recipient_holds_for_parallel_requests() {
        let pool = disposable_pool().await;
        let db_pool = Some(pool.clone());
        let run = Uuid::new_v4().simple().to_string();
        let mut tokens = Vec::new();
        let mut owners = Vec::new();
        for name in ["full", "free"] {
            let owner =
                db::users::create_user(&pool, &format!("{name}-{run}"), "test-only", "user")
                    .await
                    .unwrap();
            owners.push(owner);
            tokens.push(db::users::get_submit_token(&db_pool, owner).await.unwrap());
        }
        sqlx::query(
            "INSERT INTO submissions (id, status, submitted_by, submitted_at, question, source, owner_id) \
             SELECT $1 || g::text, 'pending', 'Fill', now(), '{\"question\":\"filler\"}'::jsonb, 'submission', $2 \
             FROM generate_series(1, 199) AS g",
        )
        .bind(format!("fill{run}"))
        .bind(owners[0])
        .execute(&pool)
        .await
        .unwrap();

        let barrier = tokio::sync::Barrier::new(4);
        let request = || async {
            barrier.wait().await;
            submit_for(&tokens[0], &db_pool, "Last place", None, None).await
        };
        let (a, b, c, d) = tokio::join!(request(), request(), request(), request());
        let other = submit_for(&tokens[1], &db_pool, "Other teacher", None, None).await;
        let stored: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM submissions WHERE owner_id = $1")
                .bind(owners[0])
                .fetch_one(&pool)
                .await
                .unwrap();

        sqlx::query("DELETE FROM submissions WHERE owner_id = ANY($1)")
            .bind(&owners)
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("DELETE FROM users WHERE id = ANY($1)")
            .bind(&owners)
            .execute(&pool)
            .await
            .unwrap();

        let (accepted, refused): (Vec<_>, Vec<_>) =
            [a, b, c, d].into_iter().partition(|result| result.is_ok());
        assert_eq!(accepted, [Ok(StatusCode::CREATED)]);
        let full = Err((StatusCode::TOO_MANY_REQUESTS, "Queue full".to_string()));
        assert_eq!(refused, [full.clone(), full.clone(), full]);
        assert_eq!(stored, 200);
        assert_eq!(other, Ok(StatusCode::CREATED));
    }

    #[tokio::test]
    #[ignore = "requires disposable PostgreSQL"]
    async fn rr2_quiz_release_and_edit_both_orders_keep_the_released_question() {
        let pool = disposable_pool().await;
        let db_pool = Some(pool.clone());
        let name = format!("rr2mod-{}", Uuid::new_v4());
        let owner = db::users::create_user(&pool, &name, "test-only", "user")
            .await
            .unwrap();
        let token = db::users::get_submit_token(&db_pool, owner).await.unwrap();
        let quiz_id = format!("rr2q{}", Uuid::new_v4().simple());
        db::create_quiz(
            &db_pool,
            &quiz_id,
            "Moderation",
            json!([]),
            None,
            None,
            Some(owner),
        )
        .await
        .unwrap();

        let approved_client = "approved-client";
        let pending_client = "pending-client";
        submit_for(
            &token,
            &db_pool,
            "Approved text",
            Some(approved_client.into()),
            None,
        )
        .await
        .unwrap();
        let approved_id = db::storage_submission_id(Some(owner), approved_client);
        db::append_question_to_quiz(&db_pool, &quiz_id, &approved_id, Some(owner))
            .await
            .unwrap();
        let late_edit = crate::socket::manager::submissions::apply_pending_question_edit(
            &db_pool,
            &approved_id,
            choice_question("Later edit"),
            Some(owner),
        )
        .await;

        submit_for(
            &token,
            &db_pool,
            "Still pending",
            Some(pending_client.into()),
            None,
        )
        .await
        .unwrap();
        let pending_id = db::storage_submission_id(Some(owner), pending_client);
        let early_edit = crate::socket::manager::submissions::apply_pending_question_edit(
            &db_pool,
            &pending_id,
            choice_question("Edited before release"),
            Some(owner),
        )
        .await;
        let early_release =
            db::append_question_to_quiz(&db_pool, &quiz_id, &pending_id, Some(owner)).await;

        let quiz_texts: Vec<String> = sqlx::query_scalar(
            "SELECT elem.value->>'question' FROM quizzes \
             CROSS JOIN LATERAL jsonb_array_elements(questions) WITH ORDINALITY AS elem(value, ord) \
             WHERE id = $1 ORDER BY elem.ord",
        )
        .bind(&quiz_id)
        .fetch_all(&pool)
        .await
        .unwrap();
        let approved_row: (String, String) =
            sqlx::query_as("SELECT status, question->>'question' FROM submissions WHERE id = $1")
                .bind(&approved_id)
                .fetch_one(&pool)
                .await
                .unwrap();
        let pending_row: (String, String) =
            sqlx::query_as("SELECT status, question->>'question' FROM submissions WHERE id = $1")
                .bind(&pending_id)
                .fetch_one(&pool)
                .await
                .unwrap();

        sqlx::query("DELETE FROM submissions WHERE owner_id = $1")
            .bind(owner)
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("DELETE FROM quizzes WHERE id = $1")
            .bind(&quiz_id)
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("DELETE FROM users WHERE id = $1")
            .bind(owner)
            .execute(&pool)
            .await
            .unwrap();

        assert_eq!(
            late_edit.unwrap_err(),
            "errors:submission.notPending".to_string()
        );
        assert_eq!(early_edit.unwrap(), ());
        assert_eq!(early_release.unwrap(), ());
        assert_eq!(
            quiz_texts,
            vec![
                "Approved text".to_string(),
                "Edited before release".to_string()
            ]
        );
        assert_eq!(
            approved_row,
            ("approved".to_string(), "Approved text".to_string())
        );
        assert_eq!(
            pending_row,
            ("approved".to_string(), "Edited before release".to_string())
        );
    }
}
