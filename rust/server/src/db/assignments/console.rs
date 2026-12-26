//! What a teacher does with assignments. Admins see all, teachers their own.

use super::{
    clock, is_closed, AssignmentError, AssignmentPatch, AssignmentSummary, NewAssignment, Result,
};
use crate::db::users::AuthUser;
use crate::db::{normalize_quiz_questions, quiz_usable_by};
use chrono::{DateTime, Utc};
use razzoozle_engine::state::is_scored_question;
use razzoozle_protocol::quizz::Question;
use sqlx::{types::Json, PgConnection, PgPool};

const MAX_ATTEMPTS: std::ops::RangeInclusive<i32> = 1..=20;

/// None = admin, sees every assignment. Some(id) = only the user's own.
pub(super) fn scope(user: &AuthUser) -> Option<i64> {
    (user.role != "admin").then_some(user.user_id)
}

fn deadline_from_wire(deadline: Option<i64>) -> Result<Option<DateTime<Utc>>> {
    deadline
        .map(|ms| DateTime::from_timestamp_millis(ms).ok_or(AssignmentError::InvalidRequest))
        .transpose()
}

fn check_attempt_limit(max_attempts: Option<i32>) -> Result<()> {
    match max_attempts {
        Some(max) if !MAX_ATTEMPTS.contains(&max) => Err(AssignmentError::AttemptsOutOfRange),
        _ => Ok(()),
    }
}

/// Assignments from before migration 030 have neither class nor questions. They are
/// listed as unavailable, so they can be deleted and stop blocking their quiz.
pub(super) async fn summaries(
    executor: impl sqlx::PgExecutor<'_>,
    me: Option<i64>,
    assignment_id: Option<&str>,
    quiz_id: Option<&str>,
    now: Option<DateTime<Utc>>,
) -> std::result::Result<Vec<AssignmentSummary>, sqlx::Error> {
    sqlx::query_as(
        "WITH t AS MATERIALIZED (SELECT COALESCE($4, clock_timestamp()) AS now) \
         SELECT a.id, a.quiz_id AS quizz_id, COALESCE(a.quiz_subject, q.subject) AS quiz_subject, \
                a.class_id, COALESCE(a.class_name, '') AS class_name, \
                floor(extract(epoch FROM a.created_at) * 1000)::bigint AS created_at, \
                floor(extract(epoch FROM a.closes_at) * 1000)::bigint AS deadline, \
                a.max_attempts, a.show_solutions, \
                CASE WHEN c.active IS NOT TRUE THEN 'unavailable' \
                     WHEN a.closes_at <= t.now THEN 'closed' ELSE 'open' END AS state, \
                COALESCE(jsonb_array_length(a.questions), 0)::bigint AS question_count, \
                COALESCE(a.max_score, 0) AS max_score, \
                (SELECT count(*) FROM class_students cs \
                 JOIN students s ON s.id = cs.student_id AND s.active \
                 WHERE cs.class_id = a.class_id) AS roster_count, \
                (SELECT count(*) FROM class_students cs \
                 JOIN students s ON s.id = cs.student_id AND s.active \
                 WHERE cs.class_id = a.class_id AND EXISTS ( \
                   SELECT 1 FROM assignment_attempts at \
                   WHERE at.assignment_id = a.id AND at.student_id = s.id \
                     AND (at.submitted_at IS NOT NULL \
                          OR (a.closes_at <= t.now AND at.answers <> '[]')))) AS submitted_count, \
                (SELECT count(*) FROM assignment_attempts at \
                 WHERE at.assignment_id = a.id AND at.answers <> '[]') AS attempt_count \
         FROM t CROSS JOIN assignments a \
         JOIN quizzes q ON q.id = a.quiz_id \
         LEFT JOIN classes c ON c.id = a.class_id \
         WHERE ($1::bigint IS NULL OR a.owner_id = $1) \
           AND ($2::text IS NULL OR a.id = $2) \
           AND ($3::text IS NULL OR a.quiz_id = $3) \
         ORDER BY a.created_at DESC, a.id",
    )
    .bind(me)
    .bind(assignment_id)
    .bind(quiz_id)
    .bind(now)
    .fetch_all(executor)
    .await
}

pub async fn list(
    pool: &PgPool,
    user: &AuthUser,
    quiz_id: Option<&str>,
) -> Result<Vec<AssignmentSummary>> {
    Ok(summaries(pool, scope(user), None, quiz_id, None).await?)
}

async fn summary(
    conn: &mut PgConnection,
    assignment_id: &str,
    now: Option<DateTime<Utc>>,
) -> Result<AssignmentSummary> {
    summaries(conn, None, Some(assignment_id), None, now)
        .await?
        .pop()
        .ok_or(AssignmentError::NotFound)
}

/// True if an earlier request already created this assignment. Quiz and class identify
/// it. Everything else the teacher may have changed since.
async fn created_before(
    conn: &mut PgConnection,
    user: &AuthUser,
    new: &NewAssignment,
) -> Result<bool> {
    let existing: Option<(Option<i64>, String, Option<i64>)> =
        sqlx::query_as("SELECT owner_id, quiz_id, class_id FROM assignments WHERE id = $1")
            .bind(&new.id)
            .fetch_optional(conn)
            .await?;
    match existing {
        None => Ok(false),
        Some((owner, _, _)) if scope(user).is_some_and(|me| owner != Some(me)) => {
            Err(AssignmentError::NotFound)
        }
        Some((_, quiz, class)) if quiz == new.quizz_id && class == Some(new.class_id) => Ok(true),
        Some(_) => Err(AssignmentError::IdConflict),
    }
}

/// Creates the assignment with a copy of the quiz as it is now. Repeating the
/// request returns the same assignment.
pub async fn create(
    pool: &PgPool,
    user: &AuthUser,
    new: &NewAssignment,
) -> Result<AssignmentSummary> {
    use AssignmentError::*;

    if new.id.len() != 32 || !new.id.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return Err(InvalidRequest);
    }
    check_attempt_limit(new.max_attempts)?;
    let closes_at = deadline_from_wire(new.deadline)?;

    let mut tx = pool.begin().await?;
    // Requests with the same id take turns, so that the insert below never waits.
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))")
        .bind(&new.id)
        .execute(&mut *tx)
        .await?;
    // First, because class, quiz or deadline may have changed since the first request.
    if created_before(&mut tx, user, new).await? {
        return summary(&mut tx, &new.id, None).await;
    }
    // Deleting the account takes it before its quizzes and classes, so this does too.
    sqlx::query("SELECT 1 FROM users WHERE id = $1 FOR KEY SHARE")
        .bind(user.user_id)
        .execute(&mut *tx)
        .await?;
    let (class_name, class_active): (String, bool) = sqlx::query_as(
        "SELECT name, active FROM classes \
         WHERE id = $1 AND ($2::bigint IS NULL OR owner_id = $2) FOR SHARE",
    )
    .bind(new.class_id)
    .bind(scope(user))
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(ClassNotFound)?;
    if quiz_usable_by(&mut *tx, &new.quizz_id, user).await? != Some(true) {
        return Err(QuizNotFound);
    }
    if !class_active {
        return Err(ClassInactive);
    }
    // One active member stays until the commit. Whoever leaves meanwhile is skipped.
    let has_student = sqlx::query(
        "SELECT 1 FROM students s JOIN class_students cs ON cs.student_id = s.id \
         WHERE cs.class_id = $1 AND s.active ORDER BY s.id LIMIT 1 FOR SHARE OF s, cs",
    )
    .bind(new.class_id)
    .fetch_optional(&mut *tx)
    .await?
    .is_some();
    if !has_student {
        return Err(ClassEmpty);
    }
    let (subject, mut questions): (String, serde_json::Value) =
        sqlx::query_as("SELECT subject, questions FROM quizzes WHERE id = $1")
            .bind(&new.quizz_id)
            .fetch_one(&mut *tx)
            .await?;
    normalize_quiz_questions(&mut questions);
    let mut questions: Vec<Question> = serde_json::from_value(questions).map_err(|_| {
        // Like the quiz list, which leaves out a quiz it cannot read. The error itself
        // may quote the quiz.
        tracing::warn!("assignment: quiz={} error=quiz_unreadable", new.quizz_id);
        QuizNotFound
    })?;
    for question in &mut questions {
        question.submitted_by = None;
    }
    let scored = questions.iter().filter(|q| is_scored_question(q)).count();

    let now = clock(&mut tx).await?;
    if is_closed(closes_at, now) {
        return Err(DeadlineInPast);
    }
    sqlx::query(
        "INSERT INTO assignments (id, quiz_id, owner_id, assigned_at, created_at, updated_at, \
           class_id, class_name, quiz_subject, questions, max_score, closes_at, max_attempts, \
           show_solutions) \
         VALUES ($1, $2, $3, $4, $4, $4, $5, $6, $7, $8, $9, $10, $11, $12)",
    )
    .bind(&new.id)
    .bind(&new.quizz_id)
    .bind(user.user_id)
    .bind(now)
    .bind(new.class_id)
    .bind(class_name)
    .bind(subject)
    .bind(Json(&questions))
    .bind(scored as i32 * 1000)
    .bind(closes_at)
    .bind(new.max_attempts)
    .bind(new.show_solutions)
    .execute(&mut *tx)
    .await?;
    let summary = summary(&mut tx, &new.id, Some(now)).await?;
    tx.commit().await?;
    Ok(summary)
}

/// Locks an assignment the user may manage.
async fn lock_own(conn: &mut PgConnection, user: &AuthUser, assignment_id: &str) -> Result<()> {
    sqlx::query(
        "SELECT 1 FROM assignments WHERE id = $1 AND ($2::bigint IS NULL OR owner_id = $2) \
         FOR UPDATE",
    )
    .bind(assignment_id)
    .bind(scope(user))
    .fetch_optional(conn)
    .await?
    .map(|_| ())
    .ok_or(AssignmentError::NotFound)
}

/// Changes deadline, attempt limit or solutions. A later deadline reopens the
/// assignment. Closing a closed assignment again keeps its deadline.
pub async fn update(
    pool: &PgPool,
    user: &AuthUser,
    assignment_id: &str,
    patch: &AssignmentPatch,
) -> Result<AssignmentSummary> {
    let close_now = patch.close_now.is_some();
    if patch.close_now == Some(false) || (close_now && patch.deadline.is_some()) {
        return Err(AssignmentError::InvalidRequest);
    }
    check_attempt_limit(patch.max_attempts.flatten())?;
    let closes_at = deadline_from_wire(patch.deadline.flatten())?;

    let mut tx = pool.begin().await?;
    lock_own(&mut tx, user, assignment_id).await?;
    let now = clock(&mut tx).await?;
    if is_closed(closes_at, now) {
        return Err(AssignmentError::DeadlineInPast);
    }
    sqlx::query(
        "UPDATE assignments SET updated_at = $2, \
           closes_at = CASE WHEN $3 THEN LEAST(closes_at, $2) WHEN $4 THEN $5 ELSE closes_at END, \
           max_attempts = CASE WHEN $6 THEN $7 ELSE max_attempts END, \
           show_solutions = COALESCE($8, show_solutions) \
         WHERE id = $1",
    )
    .bind(assignment_id)
    .bind(now)
    .bind(close_now)
    .bind(patch.deadline.is_some())
    .bind(closes_at)
    .bind(patch.max_attempts.is_some())
    .bind(patch.max_attempts.flatten())
    .bind(patch.show_solutions)
    .execute(&mut *tx)
    .await?;
    let summary = summary(&mut tx, assignment_id, Some(now)).await?;
    tx.commit().await?;
    Ok(summary)
}

/// Deletes the assignment with every access and attempt.
pub async fn delete(pool: &PgPool, user: &AuthUser, assignment_id: &str) -> Result<()> {
    let mut tx = pool.begin().await?;
    lock_own(&mut tx, user, assignment_id).await?;
    // In the order a student deletion takes them, which the cascade does not promise.
    for sql in [
        "SELECT 1 FROM assignment_access WHERE assignment_id = $1 ORDER BY student_id FOR UPDATE",
        "SELECT 1 FROM assignment_attempts WHERE assignment_id = $1 ORDER BY id FOR UPDATE",
        "DELETE FROM assignments WHERE id = $1",
    ] {
        sqlx::query(sql)
            .bind(assignment_id)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok(())
}

/// Clears the wrong PINs of one student. NotFound also for a student who has
/// nothing to do with the assignment.
pub async fn unlock(
    pool: &PgPool,
    user: &AuthUser,
    assignment_id: &str,
    student_id: i64,
) -> Result<()> {
    let mut tx = pool.begin().await?;
    let known: Option<bool> = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM class_students cs \
                        WHERE cs.class_id = a.class_id AND cs.student_id = $3) \
         FROM assignments a WHERE a.id = $1 AND ($2::bigint IS NULL OR a.owner_id = $2) \
         FOR SHARE",
    )
    .bind(assignment_id)
    .bind(scope(user))
    .bind(student_id)
    .fetch_optional(&mut *tx)
    .await?;
    let in_class = known.ok_or(AssignmentError::NotFound)?;
    let unlocked = sqlx::query(
        "UPDATE assignment_access SET failures = 0, locked_until = NULL \
         WHERE assignment_id = $1 AND student_id = $2",
    )
    .bind(assignment_id)
    .bind(student_id)
    .execute(&mut *tx)
    .await?
    .rows_affected();
    if unlocked == 0 && !in_class {
        return Err(AssignmentError::NotFound);
    }
    tx.commit().await?;
    Ok(())
}
