//! POST /api/submit/:token — public owner-scoped question submission.
//!
//! Resolves the manager via `users.submit_token`, stamps `owner_id` on the
//! pending submission so it shows up in that manager's moderation queue.

use axum::{
    extract::{Path, State},
    http::StatusCode,
    Json,
};
use serde::Deserialize;
use sqlx::PgPool;
use uuid::Uuid;

use crate::db;
use crate::socket::validation;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubmitRequest {
    pub submitted_by: String,
    pub question: serde_json::Value,
    #[serde(default)]
    pub category: Option<String>,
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
pub async fn handle_submit(
    Path(token): Path<String>,
    State(db_pool): State<Option<PgPool>>,
    Json(req): Json<SubmitRequest>,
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
        return Err((StatusCode::BAD_REQUEST, "Invalid submission".to_string()));
    }

    validation::validate_and_normalize_question(&mut question)
        .map_err(|key| (StatusCode::BAD_REQUEST, key.to_string()))?;
    // The shared validator accepts a whitespace-only text; the public form does not.
    if q_text.is_empty() {
        return Err((
            StatusCode::BAD_REQUEST,
            "errors:quizz.questionEmpty".to_string(),
        ));
    }

    if db::count_pending_submissions(&db_pool).await >= 200 {
        return Err((StatusCode::TOO_MANY_REQUESTS, "Queue full".to_string()));
    }

    // A new id for every accepted submit. The same question text must not reuse
    // a row and set a reviewed status back to pending.
    let id = Uuid::new_v4().to_string();

    db::insert_submission(
        &db_pool,
        &id,
        &submitted_by,
        &question,
        req.category.as_deref(),
        Some(owner_id),
    )
    .await
    .map_err(|_| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            "Failed to save submission".to_string(),
        )
    })?;

    Ok(StatusCode::CREATED)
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

        let pool = PgPool::connect(&std::env::var("DATABASE_URL").unwrap())
            .await
            .unwrap();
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
            let result = handle_submit(
                Path(token.clone()),
                State(db_pool.clone()),
                Json(SubmitRequest {
                    submitted_by: "Anna".into(),
                    question,
                    category: None,
                }),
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

    async fn disposable_pool() -> PgPool {
        let url = std::env::var("DATABASE_URL")
            .or_else(|_| std::env::var("TEST_DATABASE_URL"))
            .expect("set disposable test DATABASE_URL");
        std::env::set_var("DATABASE_URL", &url);
        assert_eq!(crate::migrate::execute_migrate().await, 0);
        PgPool::connect(&url)
            .await
            .expect("connect disposable test database")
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
        let submit = |submitted_by: &str, question: serde_json::Value| {
            handle_submit(
                Path(token.clone()),
                State(db_pool.clone()),
                Json(SubmitRequest {
                    submitted_by: submitted_by.into(),
                    question,
                    category: None,
                }),
            )
        };

        submit("Anna", question.clone()).await.unwrap();
        let listed = || async {
            sqlx::query_as::<_, (String, String, String)>(
                "SELECT id, status, submitted_by FROM submissions \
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

        submit("Anna", question.clone()).await.unwrap();
        let after_double_click = listed().await.unwrap();

        submit("Ben", question.clone()).await.unwrap();
        let after_other_person = listed().await.unwrap();

        submit("Anna", other_answers).await.unwrap();
        let after_other_answers = listed().await.unwrap();

        sqlx::query(
            "UPDATE submissions SET submitted_at = now() - interval '61 seconds' WHERE id = $1",
        )
        .bind(&first_id)
        .execute(&pool)
        .await
        .unwrap();
        submit("Anna", question).await.unwrap();
        let after_window = listed().await.unwrap();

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
            after_double_click,
            vec![(first_id.clone(), "approved".to_string(), "Anna".to_string())]
        );
        assert_eq!(after_other_person.len(), 2, "{after_other_person:?}");
        assert_eq!(after_other_person[0].0, first_id);
        assert_eq!(after_other_person[0].1, "approved");
        assert_eq!(after_other_person[1].2, "Ben");
        assert_eq!(after_other_answers.len(), 3, "{after_other_answers:?}");
        assert_eq!(after_other_answers[0].1, "approved");
        assert_eq!(after_window.len(), 4, "{after_window:?}");
        assert_eq!(after_window[0].0, first_id);
        assert_eq!(after_window[0].1, "approved");
        assert_eq!(after_window[3].1, "pending");
        assert_eq!(after_window[3].2, "Anna");
    }
}
