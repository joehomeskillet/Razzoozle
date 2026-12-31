use chrono::{DateTime, Utc};
use razzoozle_protocol::quizz::{Question, Quizz};
use serde_json::Value;
use sqlx::{PgConnection, PgExecutor, PgPool};
use tokio::sync::{Mutex, RwLock};

use crate::state::GameRegistry;

pub fn quiz_slug(title: &str, max_len: usize) -> String {
    let german = title
        .to_lowercase()
        .replace('ä', "ae")
        .replace('ö', "oe")
        .replace('ü', "ue")
        .replace("a\u{308}", "ae")
        .replace("o\u{308}", "oe")
        .replace("u\u{308}", "ue")
        .replace('ß', "ss");
    let ascii = razzoozle_engine::eval::normalize_text(&german)
        .replace(|c: char| !c.is_ascii_alphanumeric() && c != '_', "-");
    let slug = ascii
        .split('-')
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join("-");
    let slug = slug[..slug.len().min(max_len)].trim_end_matches('-');
    if slug.is_empty() {
        "quiz".into()
    } else {
        slug.into()
    }
}

/// Bring a question into the shape `Question` deserializes from: scalar `solutions` → `[n]`,
/// integral JSON floats like `6.0` on i32 fields → `6`.
pub fn normalize_question(question: &mut Value) {
    if let Some(solutions) = question
        .get_mut("solutions")
        .filter(|value| value.is_number())
    {
        *solutions = Value::Array(vec![solutions.take()]);
    }
    for key in ["decimals", "cooldown", "time"] {
        question.get_mut(key).map(normalize_i32);
    }
    for key in ["solutions", "disabledTokens"] {
        if let Some(indices) = question.get_mut(key).and_then(Value::as_array_mut) {
            indices.iter_mut().for_each(normalize_i32);
        }
    }
    for key in ["slots", "leftItems"] {
        if let Some(slots) = question.get_mut(key).and_then(Value::as_array_mut) {
            for slot in slots {
                slot.get_mut("correctIndex").map(normalize_i32);
            }
        }
    }
}

fn normalize_i32(value: &mut Value) {
    if let Some(float) = value.as_f64().filter(|_| value.is_f64()) {
        if float.fract() == 0.0 && (i32::MIN as f64..=i32::MAX as f64).contains(&float) {
            *value = Value::from(float as i32);
        }
    }
}

pub fn normalize_quiz_questions(questions: &mut Value) {
    if let Some(questions) = questions.as_array_mut() {
        questions.iter_mut().for_each(normalize_question);
    }
}

fn decode_questions(mut questions: Value) -> Result<Vec<Question>, serde_json::Error> {
    normalize_quiz_questions(&mut questions);
    serde_json::from_value(questions)
}

/// Check play rights separately from the owner-only editor rights. A caller
/// using a transaction keeps the quiz locked through assignment creation.
/// None means that the database does not know the quiz.
pub(crate) async fn quiz_usable_by<'e>(
    executor: impl sqlx::PgExecutor<'e>,
    quiz_id: &str,
    user: &super::users::AuthUser,
) -> Result<Option<bool>, sqlx::Error> {
    sqlx::query_scalar::<_, bool>(
        "SELECT $2 OR owner_id IS NULL OR owner_id = $3 OR visibility <> 'private' \
         FROM quizzes WHERE id = $1 FOR SHARE",
    )
    .bind(quiz_id)
    .bind(user.role == "admin")
    .bind(user.user_id)
    .fetch_optional(executor)
    .await
}

/// Load quizzes from the database, keyed by id.
/// Returns a HashMap of (quiz_id -> Quizz).
/// Returns empty map if pool is None or DB query fails.
/// `me`: None = unfiltered (admin / boot reload); Some(id) = only that owner's rows.
pub async fn get_quizzes(
    pool: &Option<PgPool>,
    me: Option<i64>,
) -> std::collections::HashMap<String, Quizz> {
    let mut result = std::collections::HashMap::new();

    let pool = match pool {
        Some(p) => p,
        None => return result,
    };

    // Load all quizzes including archived; theme_id is populated from the column.
    let rows: Vec<(
        String,
        String,
        serde_json::Value,
        Option<bool>,
        Option<String>,
        Option<String>,
    )> = match sqlx::query_as(
        "SELECT id, subject, questions, archived, theme_id, cover FROM quizzes \
             WHERE ($1::bigint IS NULL OR owner_id = $1) ORDER BY id",
    )
    .bind(me)
    .fetch_all(pool)
    .await
    {
        Ok(rows) => rows,
        Err(e) => {
            eprintln!("Failed to fetch quizzes from database: {}", e);
            return result;
        }
    };

    for (id, subject, questions_json, archived, theme_id, cover) in rows {
        // Deserialize questions from JSONB
        let questions = match decode_questions(questions_json) {
            Ok(q) => q,
            Err(e) => {
                eprintln!("Failed to deserialize questions for quiz {}: {}", id, e);
                continue;
            }
        };

        let quiz = Quizz {
            subject,
            questions,
            archived,
            theme_id,
            cover,
        };

        result.insert(id, quiz);
    }

    result
}

/// Fetch the editor content and its revision from the same owner-scoped row.
pub async fn get_quiz(
    pool: &Option<PgPool>,
    id: &str,
    me: Option<i64>,
) -> Result<Option<(Quizz, DateTime<Utc>)>, String> {
    let pool = pool.as_ref().ok_or("no database configured")?;
    let row: Option<(String, Value, Option<bool>, Option<String>, Option<String>, DateTime<Utc>)> = sqlx::query_as(
        "SELECT subject, questions, archived, theme_id, cover, COALESCE(updated_at, created_at, 'epoch') \
         FROM quizzes WHERE id = $1 AND ($2::bigint IS NULL OR owner_id = $2)",
    )
    .bind(id)
    .bind(me)
    .fetch_optional(pool)
    .await
    .map_err(|error| error.to_string())?;

    row.map(
        |(subject, questions, archived, theme_id, cover, updated_at)| {
            let questions = decode_questions(questions).map_err(|error| error.to_string())?;
            Ok((
                Quizz {
                    subject,
                    questions,
                    archived,
                    theme_id,
                    cover,
                },
                updated_at,
            ))
        },
    )
    .transpose()
}

pub async fn refresh_quiz(pool: &Option<PgPool>, registry: &RwLock<GameRegistry>, id: &str) {
    // Serialize fetch and publication so concurrent mutations cannot republish an older snapshot.
    static REFRESH: Mutex<()> = Mutex::const_new(());
    let _refresh = REFRESH.lock().await;
    let quiz = match get_quiz(pool, id, None).await {
        Ok(quiz) => quiz,
        Err(error) => {
            tracing::warn!(quiz_id = id, %error, "Failed to refresh quiz registry entry");
            return;
        }
    };

    let mut registry = registry.write().await;
    match quiz {
        Some((quiz, _)) => {
            registry.quizzes.insert(id.to_string(), quiz);
        }
        None => {
            registry.quizzes.remove(id);
        }
    }
}

/// Load quiz metadata from the database, including the last saved revision.
/// Efficiently computes question count using jsonb_array_length without deserializing.
/// Batch-aggregates label IDs via LEFT JOIN + array_agg (no N+1).
/// Results are sorted by id (deterministic ordering, required for consistency).
/// Returns empty vec if pool is None or DB query fails.
/// `me`: None = unfiltered (admin); Some(id) = only that owner's rows.
pub async fn get_quizzes_meta(pool: &Option<PgPool>, me: Option<i64>) -> Vec<serde_json::Value> {
    let pool = match pool {
        Some(p) => p,
        None => return Vec::new(),
    };

    let rows: Vec<(String, String, Option<bool>, Option<String>, i32, Vec<i64>, DateTime<Utc>)> =
        match sqlx::query_as(
            "SELECT q.id, q.subject, q.archived, q.cover, \
             CASE WHEN jsonb_typeof(q.questions) = 'array' \
                  THEN jsonb_array_length(q.questions) ELSE 0 END as question_count, \
             COALESCE(array_agg(ql.label_id) FILTER (WHERE ql.label_id IS NOT NULL), ARRAY[]::bigint[]) as label_ids, \
             COALESCE(q.updated_at, q.created_at, 'epoch') \
             FROM quizzes q \
             LEFT JOIN quiz_labels ql ON q.id = ql.quiz_id \
             WHERE ($1::bigint IS NULL OR q.owner_id = $1) \
             GROUP BY q.id \
             ORDER BY q.id"
        )
        .bind(me)
        .fetch_all(pool)
        .await
        {
            Ok(rows) => rows,
            Err(e) => {
                eprintln!("Failed to fetch quiz metadata from database: {}", e);
                return Vec::new();
            }
        };

    let mut result = Vec::new();
    for (id, subject, archived, cover, question_count, label_ids, updated_at) in rows {
        let mut quizz_obj = serde_json::json!({
            "id": id,
            "subject": subject,
            "archived": archived.unwrap_or(false),
            "questionCount": question_count,
            "labelIds": label_ids,
            "updatedAt": updated_at,
        });
        if let Some(cover) = cover {
            quizz_obj["cover"] = cover.into();
        }
        result.push(quizz_obj);
    }

    result
}

/// Insert a new quiz without replacing an existing row on an ID collision.
pub async fn create_quiz(
    pool: &Option<PgPool>,
    id: &str,
    subject: &str,
    questions: serde_json::Value,
    theme_id: Option<String>,
    cover: Option<&str>,
    owner_id: Option<i64>,
) -> Result<DateTime<Utc>, String> {
    let pool = match pool {
        Some(p) => p,
        None => return Err("errors:quizz.failedToSave".to_string()),
    };

    create_quiz_on(pool, id, subject, questions, theme_id, cover, owner_id).await
}

async fn create_quiz_on(
    executor: impl PgExecutor<'_>,
    id: &str,
    subject: &str,
    questions: Value,
    theme_id: Option<String>,
    cover: Option<&str>,
    owner_id: Option<i64>,
) -> Result<DateTime<Utc>, String> {
    sqlx::query_scalar(
        "INSERT INTO quizzes (id, subject, questions, archived, theme_id, cover, owner_id) \
         VALUES ($1, $2, $3, false, $4, $5, $6) RETURNING updated_at",
    )
    .bind(id)
    .bind(subject)
    .bind(questions)
    .bind(theme_id)
    .bind(cover)
    .bind(owner_id)
    .fetch_one(executor)
    .await
    .map_err(|e| e.to_string())
}

/// Lock the owner-scoped row while checking its revision and updating it in place.
/// Cached editors omit cover (keep). Explicit null resets to automatic.
#[allow(clippy::too_many_arguments)]
pub async fn update_quiz(
    pool: &Option<PgPool>,
    id: &str,
    subject: &str,
    questions: Value,
    theme_id: Option<String>,
    cover: Option<Option<&str>>,
    me: Option<i64>,
    expected_updated_at: Option<&str>,
) -> Result<DateTime<Utc>, String> {
    let pool = pool.as_ref().ok_or("no database configured")?;
    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;
    let current: DateTime<Utc> = sqlx::query_scalar(
        "SELECT COALESCE(updated_at, created_at, 'epoch') FROM quizzes \
         WHERE id = $1 AND ($2::bigint IS NULL OR owner_id = $2) FOR UPDATE",
    )
    .bind(id)
    .bind(me)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| e.to_string())?
    .ok_or("errors:quizz.notFound")?;

    if expected_updated_at
        .is_some_and(|expected| expected.parse::<DateTime<Utc>>().ok() != Some(current))
    {
        return Err("errors:quizz.conflict".into());
    }

    let updated_at = sqlx::query_scalar(
        "UPDATE quizzes SET subject = $2, questions = $3, theme_id = $4, \
         cover = CASE WHEN $6 THEN $7 ELSE cover END, \
         updated_at = GREATEST(clock_timestamp(), $5::timestamptz + interval '1 microsecond') \
         WHERE id = $1 RETURNING updated_at",
    )
    .bind(id)
    .bind(subject)
    .bind(questions)
    .bind(theme_id)
    .bind(current)
    .bind(cover.is_some())
    .bind(cover.flatten())
    .fetch_one(&mut *tx)
    .await
    .map_err(|e| e.to_string())?;
    tx.commit().await.map_err(|e| e.to_string())?;
    Ok(updated_at)
}

/// Delete a quiz by id. Returns Ok(rows_affected): 0 = not found / not owned.
/// `me`: None = admin/unguarded; Some(id) = only that owner's rows.
pub async fn delete_quiz(pool: &Option<PgPool>, id: &str, me: Option<i64>) -> Result<u64, String> {
    let pool = match pool {
        Some(p) => p,
        None => return Err("errors:quizz.failedToDelete".to_string()),
    };

    let result =
        sqlx::query("DELETE FROM quizzes WHERE id = $1 AND ($2::bigint IS NULL OR owner_id = $2)")
            .bind(id)
            .bind(me)
            .execute(pool)
            .await
            .map_err(|error| {
                if error.as_database_error().is_some_and(|db| {
                    db.code().as_deref() == Some("23503")
                        && db.constraint() == Some("assignments_quiz_id_fkey")
                }) {
                    "errors:assignments.hasAssignments".to_string()
                } else {
                    error.to_string()
                }
            })?;

    Ok(result.rows_affected())
}

/// Read the source content and label assignments from one statement snapshot.
pub async fn get_quiz_for_duplication(
    pool: &Option<PgPool>,
    id: &str,
    me: Option<i64>,
) -> Result<Option<(Quizz, Vec<i64>)>, String> {
    let pool = pool.as_ref().ok_or("no database configured")?;
    let row: Option<(String, Value, Option<bool>, Option<String>, Option<String>, Vec<i64>)> = sqlx::query_as(
        "SELECT subject, questions, archived, theme_id, cover, \
                ARRAY(SELECT label_id FROM quiz_labels WHERE quiz_id = quizzes.id ORDER BY label_id) \
         FROM quizzes WHERE id = $1 AND ($2::bigint IS NULL OR owner_id = $2)",
    )
    .bind(id)
    .bind(me)
    .fetch_optional(pool)
    .await
    .map_err(|error| error.to_string())?;

    row.map(
        |(subject, questions, archived, theme_id, cover, label_ids)| {
            let questions = decode_questions(questions).map_err(|error| error.to_string())?;
            Ok((
                Quizz {
                    subject,
                    questions,
                    archived,
                    theme_id,
                    cover,
                },
                label_ids,
            ))
        },
    )
    .transpose()
}

/// Insert a checked quiz copy and the label IDs captured with its questions.
/// new_subject should be the original subject with " (Kopie)" appended (handled by caller).
/// `archived` is preserved from the source; `owner_id` is stamped on the new row.
/// `me`: None = admin; Some(id) = source must belong to that owner.
/// Returns Ok(new_id) on success.
#[allow(clippy::too_many_arguments)]
pub async fn duplicate_quiz(
    pool: &Option<PgPool>,
    source_id: &str,
    me: Option<i64>,
    new_id: &str,
    new_subject: &str,
    questions: Value,
    theme_id: Option<String>,
    cover: Option<&str>,
    archived: bool,
    owner_id: Option<i64>,
    label_ids: &[i64],
) -> Result<String, String> {
    let pool = match pool {
        Some(p) => p,
        None => return Err("errors:quizz.failedToSave".to_string()),
    };
    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;

    let inserted = sqlx::query(
        "INSERT INTO quizzes (id, subject, questions, archived, theme_id, owner_id, cover) \
         SELECT $1, $2, $3, $4, $5, $6, $9 FROM quizzes \
         WHERE id = $7 AND ($8::bigint IS NULL OR owner_id = $8) FOR SHARE",
    )
    .bind(new_id)
    .bind(new_subject)
    .bind(questions)
    .bind(archived)
    .bind(theme_id)
    .bind(owner_id)
    .bind(source_id)
    .bind(me)
    .bind(cover)
    .execute(&mut *tx)
    .await
    .map_err(|e| e.to_string())?;
    if inserted.rows_affected() == 0 {
        return Err("errors:quizz.notFound".into());
    }

    sqlx::query(
        "INSERT INTO quiz_labels (quiz_id, label_id) \
         SELECT $1, label_id FROM UNNEST($2::bigint[]) AS labels(label_id)",
    )
    .bind(new_id)
    .bind(label_ids)
    .execute(&mut *tx)
    .await
    .map_err(|e| e.to_string())?;

    tx.commit().await.map_err(|e| e.to_string())?;
    Ok(new_id.to_string())
}

/// Update the archived flag on a quiz by id. Returns Ok(rows_affected): 0 = not found / not owned.
/// `me`: None = admin/unguarded; Some(id) = only that owner's rows.
pub async fn update_quiz_archived(
    pool: &Option<PgPool>,
    id: &str,
    archived: bool,
    me: Option<i64>,
) -> Result<u64, String> {
    let pool = match pool {
        Some(p) => p,
        None => return Err("errors:quizz.failedToUpdate".to_string()),
    };

    let result = sqlx::query(
        "UPDATE quizzes SET archived = $1, \
         updated_at = GREATEST(clock_timestamp(), COALESCE(updated_at, created_at, 'epoch') + interval '1 microsecond') \
         WHERE id = $2 AND ($3::bigint IS NULL OR owner_id = $3)",
    )
    .bind(archived)
    .bind(id)
    .bind(me)
    .execute(pool)
    .await
    .map_err(|e| e.to_string())?;

    Ok(result.rows_affected())
}

pub(crate) enum SubmissionQuiz<'a> {
    Existing(&'a str),
    New {
        id: &'a str,
        subject: &'a str,
        owner: i64,
    },
}

/// Approve and write the destination in one transaction. Lock an existing
/// quiz first because deleting it can update the submissions referencing it.
pub(crate) async fn approve_submission_to_quiz(
    moderation: &super::submissions::Moderation<'_>,
    destination: SubmissionQuiz<'_>,
) -> Result<i32, String> {
    use super::submissions::save_failed;
    let mut tx = moderation.begin().await?;
    if let SubmissionQuiz::Existing(id) = &destination {
        let locked = sqlx::query_scalar::<_, String>(
            "SELECT id FROM quizzes
             WHERE id = $1 AND ($2::bigint IS NULL OR owner_id = $2)
               AND jsonb_typeof(questions) = 'array' FOR UPDATE",
        )
        .bind(id)
        .bind(moderation.owner)
        .fetch_optional(&mut *tx)
        .await
        .map_err(save_failed)?;
        if locked.is_none() {
            return Err("errors:submission.quizzNotFound".into());
        }
    }

    let row = moderation.lock(&mut tx, true).await?;
    let question = row.approved_question(true)?;
    let questions = serde_json::json!([question]);
    let quiz_id = match destination {
        SubmissionQuiz::Existing(id) => {
            sqlx::query(
                "UPDATE quizzes SET questions = questions || $2::jsonb,
                 updated_at = GREATEST(clock_timestamp(), COALESCE(updated_at, created_at, 'epoch') + interval '1 microsecond')
                 WHERE id = $1",
            )
            .bind(id)
            .bind(questions)
            .execute(&mut *tx)
            .await
            .map_err(save_failed)?;
            id
        }
        SubmissionQuiz::New { id, subject, owner } => {
            create_quiz_on(&mut *tx, id, subject, questions, None, None, Some(owner))
                .await
                .map_err(|error| {
                    tracing::warn!(%error, "Could not create quiz for submission");
                    "errors:submission.saveFailed"
                })?;
            id
        }
    };
    let version = moderation
        .mark_approved(&mut tx, &question, Some(quiz_id), None)
        .await?;
    tx.commit().await.map_err(save_failed)?;
    Ok(version)
}

pub(super) async fn lock_submission_quiz(
    connection: &mut PgConnection,
    moderation: &super::submissions::Moderation<'_>,
) -> Result<Option<(String, Value)>, String> {
    sqlx::query_as(
        "SELECT q.id, q.questions FROM quizzes q
         JOIN submissions s ON s.quiz_id = q.id
         WHERE s.id = $1 AND s.deleted_at IS NULL AND s.decided_at IS NOT NULL
           AND s.status = 'approved' AND ($2::bigint IS NULL OR (s.owner_id = $2 AND q.owner_id = $2))
         FOR UPDATE OF q",
    )
    .bind(moderation.id)
    .bind(moderation.owner)
    .fetch_optional(connection)
    .await
    .map_err(super::submissions::save_failed)
}

pub(super) async fn remove_submission_question(
    connection: &mut PgConnection,
    quiz_id: &str,
    mut questions: Value,
    approved: &Value,
) -> Result<(), String> {
    const TARGET_CHANGED: &str = "errors:submission.targetChanged";
    let items = questions
        .as_array_mut()
        .filter(|items| items.len() > 1)
        .ok_or(TARGET_CHANGED)?;
    let mut matches = items
        .iter()
        .enumerate()
        .filter(|(_, question)| *question == approved);
    let index = matches.next().ok_or(TARGET_CHANGED)?.0;
    // Identical copies are ambiguous. Leave them for the moderator to handle.
    if matches.next().is_some() {
        return Err(TARGET_CHANGED.into());
    }
    items.remove(index);
    sqlx::query(
        "UPDATE quizzes SET questions = $2,
         updated_at = GREATEST(clock_timestamp(), COALESCE(updated_at, created_at, 'epoch') + interval '1 microsecond')
         WHERE id = $1",
    )
    .bind(quiz_id)
    .bind(questions)
    .execute(connection)
    .await
    .map_err(super::submissions::save_failed)?;
    Ok(())
}

#[cfg(test)]
pub(crate) async fn append_question_to_quiz(
    pool: &Option<PgPool>,
    quiz_id: &str,
    submission_id: &str,
    me: Option<i64>,
) -> Result<(), String> {
    let moderation = super::submissions::Moderation {
        pool,
        id: submission_id,
        owner: me,
        version: None,
    };
    approve_submission_to_quiz(&moderation, SubmissionQuiz::Existing(quiz_id)).await?;
    Ok(())
}

#[cfg(test)]
mod persistence_tests;

/// Ownership guard predicate (unit-tested without a live DB).
/// `me = None` (admin) always allows; otherwise row must belong to `me`.
#[cfg(test)]
pub(crate) fn ownership_allows(me: Option<i64>, owner_id: Option<i64>) -> bool {
    match me {
        None => true,
        Some(uid) => owner_id == Some(uid),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stored_quiz_ignores_legacy_slider_precision() {
        let stored_questions = serde_json::json!([
            {
                "question": "Guess", "type": "slider", "min": 0, "max": 100,
                "correct": 26, "step": 1, "cooldown": 5, "time": 20, "precision": "medium"
            },
            {
                "question": "Guess again", "type": "slider", "min": 0, "max": 100,
                "correct": 42, "step": 1, "cooldown": 5, "time": 20, "precision": "exact"
            }
        ]);
        let mut new_question = stored_questions[0].clone();
        assert_eq!(
            crate::socket::validation::validate_and_normalize_question(&mut new_question),
            Err("errors:quizz.invalidPayload")
        );
        let questions = decode_questions(stored_questions).unwrap();
        assert_eq!(questions.len(), 2);
        assert_eq!(questions[0].correct, Some(26.0));
        assert_eq!(questions[0].precision, None);
        assert_eq!(
            questions[1].precision,
            Some(razzoozle_protocol::quizz::SliderPrecision::Exact)
        );
    }

    #[test]
    fn ownership_admin_unguarded() {
        assert!(ownership_allows(None, Some(1)));
        assert!(ownership_allows(None, Some(99)));
        assert!(ownership_allows(None, None));
    }

    #[test]
    fn ownership_owner_matches() {
        assert!(ownership_allows(Some(42), Some(42)));
    }

    #[test]
    fn ownership_non_owner_denied() {
        assert!(!ownership_allows(Some(42), Some(7)));
        assert!(!ownership_allows(Some(42), None));
    }

    #[tokio::test]
    async fn mutation_without_pool_returns_err_or_zero() {
        // No DATABASE_URL / pool: mutations must not silently succeed.
        assert!(
            create_quiz(&None, "x", "s", serde_json::json!([]), None, None, Some(1))
                .await
                .is_err()
        );
        assert!(delete_quiz(&None, "x", Some(1)).await.is_err());
        assert!(update_quiz_archived(&None, "x", true, Some(1))
            .await
            .is_err());
        assert!(append_question_to_quiz(&None, "x", "submission", Some(1))
            .await
            .is_err());
    }

    async fn disposable_pool() -> sqlx::PgPool {
        crate::migrate::tests::disposable_test_pool().await
    }

    #[tokio::test]
    #[ignore = "requires disposable PostgreSQL"]
    async fn quiz_metadata_counts_arrays_alongside_legacy_non_arrays() {
        let pool = disposable_pool().await;
        let prefix = format!("quiz-meta-{}", uuid::Uuid::new_v4());
        let owner = crate::db::users::create_user(&pool, &prefix, "test-only", "user")
            .await
            .unwrap();
        let scoped = Some(pool.clone());
        let quizzes = [
            ("array", serde_json::json!([{}, {}]), 2),
            ("null", serde_json::json!(null), 0),
            ("object", serde_json::json!({"legacy": true}), 0),
            ("scalar", serde_json::json!(42), 0),
        ];
        let mut expected = Vec::new();
        for (name, questions, count) in quizzes {
            let id = format!("{prefix}-{name}");
            let updated_at = create_quiz(&scoped, &id, name, questions, None, None, Some(owner))
                .await
                .unwrap();
            expected.push(serde_json::json!({
                "id": id, "subject": name, "archived": false, "questionCount": count, "labelIds": [],
                "updatedAt": updated_at,
            }));
        }

        let actual = get_quizzes_meta(&scoped, Some(owner)).await;
        for row in &expected {
            delete_quiz(&scoped, row["id"].as_str().unwrap(), Some(owner))
                .await
                .unwrap();
        }
        sqlx::query("DELETE FROM users WHERE id = $1")
            .bind(owner)
            .execute(&pool)
            .await
            .unwrap();
        assert_eq!(actual, expected);
    }

    #[tokio::test]
    #[ignore = "requires disposable PostgreSQL"]
    async fn g2_submission_quiz_approval_uses_locked_question() {
        let pool = disposable_pool().await;
        let id = format!("g2-quiz-{}", uuid::Uuid::new_v4());
        let owner = crate::db::users::create_user(&pool, &id, "test-only", "user")
            .await
            .unwrap();
        let quiz_id = format!("{id}-quiz");
        let original = serde_json::json!({
            "question": "Old text",
            "type": "choice",
            "answers": ["No", "Yes"],
            "solutions": [1],
            "cooldown": 5,
            "time": 20
        });
        let corrected = serde_json::json!({
            "question": "Corrected text",
            "type": "choice",
            "answers": ["No", "Yes"],
            "solutions": [0],
            "cooldown": 5,
            "time": 20
        });
        let scoped = Some(pool.clone());
        create_quiz(
            &scoped,
            &quiz_id,
            "Freigabe",
            serde_json::json!([{
                "question": "Existing",
                "answers": ["A", "B"],
                "solutions": [0],
                "cooldown": 5,
                "time": 20
            }]),
            None,
            None,
            Some(owner),
        )
        .await
        .unwrap();
        crate::db::insert_submission(&scoped, &id, "Author", &original, None, Some(owner))
            .await
            .unwrap();

        let mut hold = pool.begin().await.unwrap();
        sqlx::query_as::<_, (serde_json::Value,)>(
            "SELECT question FROM submissions WHERE id = $1 FOR UPDATE",
        )
        .bind(&id)
        .fetch_one(&mut *hold)
        .await
        .unwrap();
        let (holder_pid,): (i32,) = sqlx::query_as("SELECT pg_backend_pid()")
            .fetch_one(&mut *hold)
            .await
            .unwrap();

        let approve_pool = Some(pool.clone());
        let approve_quiz = quiz_id.clone();
        let approve_id = id.clone();
        let approve = tokio::spawn(async move {
            append_question_to_quiz(&approve_pool, &approve_quiz, &approve_id, Some(owner)).await
        });

        let mut waiting = false;
        for _ in 0..500 {
            waiting = sqlx::query_scalar(
                "SELECT EXISTS(\
                     SELECT 1 FROM pg_stat_activity \
                     WHERE wait_event_type = 'Lock' AND $1 = ANY (pg_blocking_pids(pid))\
                 )",
            )
            .bind(holder_pid)
            .fetch_one(&pool)
            .await
            .unwrap();
            if waiting {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        }
        if !waiting {
            hold.rollback().await.ok();
            let _ = approve.await;
            panic!("quiz approval did not wait for the submission row lock");
        }

        sqlx::query("UPDATE submissions SET question = $2, updated_at = now() WHERE id = $1")
            .bind(&id)
            .bind(&corrected)
            .execute(&mut *hold)
            .await
            .unwrap();
        hold.commit().await.unwrap();

        let approval = approve.await.unwrap();
        let stored: Option<(serde_json::Value,)> =
            sqlx::query_as("SELECT questions FROM quizzes WHERE id = $1")
                .bind(&quiz_id)
                .fetch_optional(&pool)
                .await
                .unwrap();

        let bad_id = format!("{id}-bad");
        let bad = serde_json::json!({
            "question": "Bad slider",
            "type": "slider",
            "min": 0,
            "max": 10,
            "correct": 5,
            "step": 0,
            "cooldown": 5,
            "time": 20
        });
        crate::db::insert_submission(&scoped, &bad_id, "Author", &bad, None, Some(owner))
            .await
            .unwrap();
        let bad_approval = append_question_to_quiz(&scoped, &quiz_id, &bad_id, Some(owner)).await;
        let bad_status = crate::db::get_submission_by_id(&scoped, &bad_id, Some(owner)).await;
        let after_bad: Option<(serde_json::Value,)> =
            sqlx::query_as("SELECT questions FROM quizzes WHERE id = $1")
                .bind(&quiz_id)
                .fetch_optional(&pool)
                .await
                .unwrap();

        sqlx::query("DELETE FROM quizzes WHERE id = $1")
            .bind(&quiz_id)
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("DELETE FROM submissions WHERE owner_id = $1")
            .bind(owner)
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("DELETE FROM users WHERE id = $1")
            .bind(owner)
            .execute(&pool)
            .await
            .unwrap();

        approval.unwrap();
        let stored = stored.unwrap().0;
        let texts: Vec<&str> = stored
            .as_array()
            .unwrap()
            .iter()
            .map(|question| question["question"].as_str().unwrap())
            .collect();
        assert_eq!(texts, ["Existing", "Corrected text"]);
        assert_eq!(bad_approval, Err("errors:quizz.sliderStepPositive".into()));
        assert_eq!(bad_status.unwrap()["status"], "pending");
        assert_eq!(after_bad.unwrap().0.as_array().unwrap().len(), texts.len());
    }
}
