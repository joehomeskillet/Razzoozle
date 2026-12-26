use sqlx::PgPool;

/// Serializes transactions that share `key` until commit/rollback.
pub(super) async fn advisory_lock(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    key: &str,
) -> Result<(), String> {
    sqlx::query("SELECT pg_advisory_xact_lock(hashtext($1))")
        .bind(key)
        .execute(&mut **tx)
        .await
        .map(|_| ())
        .map_err(|e| format!("Failed to acquire advisory lock: {}", e))
}

/// One row for `solo_results`.
pub struct SoloResult<'a> {
    pub quiz_id: &'a str,
    /// Chosen by the player and shown in the public leaderboard.
    pub player_name: &'a str,
    pub score: i32,
    pub answered_at: chrono::DateTime<chrono::Utc>,
    pub submission_id: Option<uuid::Uuid>,
}

#[derive(Debug, PartialEq, Eq)]
pub enum SoloSubmitOutcome {
    Stored,
    SubmissionConflict,
}

fn submission_result_id(submission_id: uuid::Uuid) -> String {
    format!("run-{}", submission_id.simple())
}

/// Looks up an earlier delivery of the same submission and waits for one still
/// in flight. Some(false): the id belongs to another quiz or an old assignment.
async fn prior_submission_in_scope(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    result_id: &str,
    quiz_id: &str,
) -> Result<Option<bool>, String> {
    advisory_lock(tx, &format!("solo-result:{result_id}")).await?;
    sqlx::query_scalar(
        "SELECT quiz_id IS NOT DISTINCT FROM $2 AND assignment_id IS NULL
         FROM solo_results WHERE id = $1",
    )
    .bind(result_id)
    .bind(quiz_id)
    .fetch_optional(&mut **tx)
    .await
    .map_err(|e| format!("Failed to find prior submission: {}", e))
}

/// True if this free solo submission was already stored for the same quiz.
/// Lets a retry succeed although the quiz was edited in the meantime.
pub async fn solo_submission_is_stored(
    pool: &PgPool,
    quiz_id: &str,
    submission_id: uuid::Uuid,
) -> Result<bool, String> {
    let mut tx = pool
        .begin()
        .await
        .map_err(|e| format!("Failed to begin transaction: {}", e))?;
    let result_id = submission_result_id(submission_id);
    let prior = prior_submission_in_scope(&mut tx, &result_id, quiz_id).await?;
    Ok(prior == Some(true))
}

/// Store a free solo result, preserving idempotency for clients retrying an upload.
pub async fn store_solo_result(
    pool: &PgPool,
    result: &SoloResult<'_>,
) -> Result<SoloSubmitOutcome, String> {
    let mut tx = pool
        .begin()
        .await
        .map_err(|e| format!("Failed to begin transaction: {}", e))?;
    let result_id = submission_result_id(result.submission_id.unwrap_or_else(uuid::Uuid::new_v4));

    if result.submission_id.is_some() {
        if let Some(same_scope) =
            prior_submission_in_scope(&mut tx, &result_id, result.quiz_id).await?
        {
            return Ok(if same_scope {
                SoloSubmitOutcome::Stored
            } else {
                SoloSubmitOutcome::SubmissionConflict
            });
        }
    }
    sqlx::query(
        "INSERT INTO solo_results (id, quiz_id, player_name, score, answered_at)
         VALUES ($1, $2, $3, $4, $5)",
    )
    .bind(result_id)
    .bind(result.quiz_id)
    .bind(result.player_name)
    .bind(result.score)
    .bind(result.answered_at)
    .execute(&mut *tx)
    .await
    .map_err(|e| format!("Failed to insert result: {}", e))?;

    tx.commit()
        .await
        .map_err(|e| format!("Failed to commit transaction: {}", e))?;

    Ok(SoloSubmitOutcome::Stored)
}

/// Wave-1 §B: Fetch students in a class WITH stored PINs for klassen login validation.
/// Returns (id, display_name, stored_pin, active) tuples. PINs are required for credential checking.
/// `owner_id` is the game host. The class owner matches directly; an admin host
/// may open a class they do not own. The predicate never leaves `class_id`.
/// Includes inactive students so callers can reject with the same shape as wrong PIN.
/// A database error stays an error: an empty roster would look like a wrong PIN.
pub async fn students_with_pins(
    pool: &Option<PgPool>,
    class_id: i64,
    owner_id: i64,
) -> Result<Vec<(i64, String, String, bool)>, sqlx::Error> {
    let pool = match pool {
        Some(p) => p,
        None => return Ok(vec![]),
    };

    sqlx::query_as(
        "SELECT s.id, s.display_name, COALESCE(s.pin, ''), s.active FROM students s \
         INNER JOIN class_students cs ON s.id = cs.student_id \
         INNER JOIN classes c ON cs.class_id = c.id \
         WHERE cs.class_id = $1 \
           AND (c.owner_id = $2 OR EXISTS ( \
             SELECT 1 FROM users u WHERE u.id = $2 AND u.role = 'admin' \
           )) \
         ORDER BY s.display_name ASC",
    )
    .bind(class_id)
    .bind(owner_id)
    .fetch_all(pool)
    .await
}
