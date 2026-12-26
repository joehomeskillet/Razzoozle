//! What a student may do with the link.

use super::access::{lock_access, lock_token_access};
use super::attempt::{answer_value, evaluator_input, StoredAnswer};
use super::console::summaries;
use super::{
    AnswerRequest, AnswerResult, AssignmentError, AssignmentPublic, OpenAttempt, Result,
    StudentSession, StudentState, SubmitResult,
};
use crate::db::users::hash_token;
use crate::http::emoji_pin;
use chrono::Duration;
use razzoozle_engine::eval::evaluate_answer;
use razzoozle_engine::state::is_scored_question;
use sqlx::{types::Json, PgPool};

const TOKEN_MINUTES: i64 = 120;

/// Runs a student request again if PostgreSQL chose it as the victim of a deadlock.
async fn retry_deadlock<T, F: std::future::Future<Output = Result<T>>>(
    run: impl Fn() -> F,
) -> Result<T> {
    match run().await {
        Err(AssignmentError::Database(sqlx::Error::Database(error)))
            if error.code().as_deref() == Some("40P01") =>
        {
            run().await
        }
        result => result,
    }
}

/// None: no such assignment.
pub async fn public_view(pool: &PgPool, assignment_id: &str) -> Result<Option<AssignmentPublic>> {
    let Some(summary) = summaries(pool, None, Some(assignment_id), None, None)
        .await?
        .pop()
    else {
        return Ok(None);
    };
    let roster = if summary.state == "unavailable" {
        Vec::new()
    } else {
        sqlx::query_as(
            "SELECT s.id AS student_id, s.display_name FROM students s \
             JOIN class_students cs ON cs.student_id = s.id \
             WHERE cs.class_id = $1 AND s.active ORDER BY s.display_name, s.id",
        )
        .bind(summary.class_id)
        .fetch_all(pool)
        .await?
    };
    Ok(Some(AssignmentPublic {
        version: 2,
        id: summary.id,
        quizz_id: summary.quizz_id,
        quiz_subject: summary.quiz_subject,
        class_name: summary.class_name,
        state: summary.state,
        deadline: summary.deadline,
        max_attempts: summary.max_attempts,
        question_count: summary.question_count,
        roster,
    }))
}

/// Checks the PIN and issues a token, which replaces any earlier one.
pub async fn login(
    pool: &PgPool,
    assignment_id: &str,
    student_id: i64,
    pin: &str,
) -> Result<StudentSession> {
    retry_deadlock(|| login_once(pool, assignment_id, student_id, pin)).await
}

pub(super) async fn login_once(
    pool: &PgPool,
    assignment_id: &str,
    student_id: i64,
    pin: &str,
) -> Result<StudentSession> {
    let mut tx = pool.begin().await?;
    let locked = lock_access(&mut tx, assignment_id, student_id, true).await?;
    let now = locked.now;
    if let Some(until) = locked.access.locked_until.filter(|until| *until > now) {
        let wait_ms = (until - now).num_milliseconds();
        return Err(AssignmentError::Locked {
            retry_after_seconds: (wait_ms + 999).div_euclid(1000).max(1),
        });
    }
    if !emoji_pin::is_valid_pin(pin) || locked.pin.as_deref() != Some(pin) {
        let failures = locked.access.failures.saturating_add(1);
        let lock_seconds = match failures {
            ..=4 => None,
            5..=9 => Some(60),
            _ => Some(300),
        };
        sqlx::query(
            "UPDATE assignment_access SET failures = $3, locked_until = $4 \
             WHERE assignment_id = $1 AND student_id = $2",
        )
        .bind(assignment_id)
        .bind(student_id)
        .bind(failures)
        .bind(lock_seconds.map(|seconds| now + Duration::seconds(seconds)))
        .execute(&mut *tx)
        .await?;
        tx.commit().await?;
        // The failure that starts a lock already names the wait.
        return Err(
            lock_seconds.map_or(AssignmentError::Invalid, |retry_after_seconds| {
                AssignmentError::Locked {
                    retry_after_seconds,
                }
            }),
        );
    }

    let token = uuid::Uuid::new_v4().simple().to_string();
    let expires_at = now + Duration::minutes(TOKEN_MINUTES);
    sqlx::query(
        "UPDATE assignment_access SET token_hash = $3, token_expires_at = $4, \
         logged_in_at = $5, pin_hash = $6, joined_at = $7, failures = 0, locked_until = NULL \
         WHERE assignment_id = $1 AND student_id = $2",
    )
    .bind(assignment_id)
    .bind(student_id)
    .bind(hash_token(&token))
    .bind(expires_at)
    .bind(now)
    .bind(hash_token(pin))
    .bind(locked.joined_at)
    .execute(&mut *tx)
    .await?;
    let student_state = locked.student_state(&mut tx).await?;
    tx.commit().await?;
    Ok(StudentSession {
        token,
        expires_at: expires_at.timestamp_millis(),
        student_state,
    })
}

/// Reads what the student can see in this session.
pub async fn session(pool: &PgPool, assignment_id: &str, token: &str) -> Result<StudentState> {
    retry_deadlock(|| async {
        let mut tx = pool.begin().await?;
        let locked = lock_token_access(&mut tx, assignment_id, token).await?;
        let state = locked.student_state(&mut tx).await?;
        tx.commit().await?;
        Ok(state)
    })
    .await
}

/// The open attempt, or a new one.
pub async fn start_attempt(pool: &PgPool, assignment_id: &str, token: &str) -> Result<OpenAttempt> {
    retry_deadlock(|| start_attempt_once(pool, assignment_id, token)).await
}

pub(super) async fn start_attempt_once(
    pool: &PgPool,
    assignment_id: &str,
    token: &str,
) -> Result<OpenAttempt> {
    let mut tx = pool.begin().await?;
    let locked = lock_token_access(&mut tx, assignment_id, token).await?;
    if let Some(open) = locked.open_attempt() {
        return Ok(open);
    }
    if locked.closed() {
        return Err(AssignmentError::Closed);
    }
    if locked.limit_reached() {
        return Err(AssignmentError::AttemptLimit);
    }
    let number = locked
        .attempts
        .iter()
        .map(|attempt| attempt.attempt_no)
        .max()
        .unwrap_or(0)
        + 1;
    let attempt_id = sqlx::query_scalar(
        "INSERT INTO assignment_attempts (assignment_id, student_id, attempt_no, started_at) \
         VALUES ($1, $2, $3, $4) RETURNING id",
    )
    .bind(assignment_id)
    .bind(locked.student.student_id)
    .bind(number)
    .bind(locked.now)
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(OpenAttempt {
        attempt_id,
        number,
        answers: Vec::new(),
        questions: locked.assignment.questions.0,
    })
}

/// Scores and saves one answer. Sequencing ids arrive as
/// `shuffled_sequencing_items(assignment_id, question_index, items)` issued them.
pub async fn answer(
    pool: &PgPool,
    assignment_id: &str,
    token: &str,
    request: &AnswerRequest,
) -> Result<AnswerResult> {
    retry_deadlock(|| answer_once(pool, assignment_id, token, request)).await
}

pub(super) async fn answer_once(
    pool: &PgPool,
    assignment_id: &str,
    token: &str,
    request: &AnswerRequest,
) -> Result<AnswerResult> {
    let mut tx = pool.begin().await?;
    let locked = lock_token_access(&mut tx, assignment_id, token).await?;
    let attempt = locked
        .attempts
        .iter()
        .find(|attempt| attempt.id == request.attempt_id)
        .ok_or(AssignmentError::AttemptNotFound)?;
    if let Some(saved) = attempt
        .answers
        .iter()
        .find(|answer| answer.q == request.question_index)
    {
        return Ok(AnswerResult {
            verdict: saved.verdict(),
            stored: true,
        });
    }
    if attempt.submitted_at.is_some() {
        return Err(AssignmentError::AttemptSubmitted);
    }
    if locked.closed() {
        return Err(AssignmentError::AssignmentClosed);
    }
    let question = locked
        .assignment
        .questions
        .get(request.question_index)
        .ok_or(AssignmentError::InvalidRequest)?;
    let answer =
        answer_value(assignment_id, question, request).ok_or(AssignmentError::InvalidRequest)?;
    let verdict = is_scored_question(question)
        .then(|| evaluate_answer(question, &evaluator_input(&answer)))
        .map(|result| (result.correct, (result.base * 1000.0).round() as i32));
    let saved = StoredAnswer {
        q: request.question_index,
        answer,
        correct: verdict.map(|(correct, _)| correct),
        points: verdict.map(|(_, points)| points),
    };
    sqlx::query(
        "UPDATE assignment_attempts SET answers = answers || $2, score = score + $3 WHERE id = $1",
    )
    .bind(attempt.id)
    .bind(Json([&saved]))
    .bind(saved.points.unwrap_or(0))
    .execute(&mut *tx)
    .await?;
    sqlx::query(
        "UPDATE assignment_access SET token_expires_at = $3 \
         WHERE assignment_id = $1 AND student_id = $2",
    )
    .bind(assignment_id)
    .bind(locked.student.student_id)
    .bind(locked.now + Duration::minutes(TOKEN_MINUTES))
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(AnswerResult {
        verdict: saved.verdict(),
        stored: false,
    })
}

/// Hands in an attempt. A final attempt answers with its result again.
pub async fn submit(
    pool: &PgPool,
    assignment_id: &str,
    token: &str,
    attempt_id: i64,
) -> Result<SubmitResult> {
    retry_deadlock(|| submit_once(pool, assignment_id, token, attempt_id)).await
}

pub(super) async fn submit_once(
    pool: &PgPool,
    assignment_id: &str,
    token: &str,
    attempt_id: i64,
) -> Result<SubmitResult> {
    let mut tx = pool.begin().await?;
    let mut locked = lock_token_access(&mut tx, assignment_id, token).await?;
    let (closed, now) = (locked.closed(), locked.now);
    let attempt = locked
        .attempts
        .iter_mut()
        .find(|attempt| attempt.id == attempt_id)
        .ok_or(AssignmentError::NotFound)?;
    if attempt.submitted_at.is_none() && !closed && !attempt.answers.is_empty() {
        sqlx::query("UPDATE assignment_attempts SET submitted_at = $2 WHERE id = $1")
            .bind(attempt_id)
            .bind(now)
            .execute(&mut *tx)
            .await?;
        attempt.submitted_at = Some(now);
    }
    let attempt = attempt.clone();
    let outcome = locked.outcome(&attempt).ok_or(if closed {
        AssignmentError::AssignmentClosed
    } else {
        AssignmentError::AttemptEmpty
    })?;
    let availability = locked.availability(&mut tx).await?;
    tx.commit().await?;
    Ok(SubmitResult {
        outcome,
        availability,
    })
}

/// Ends the session of this token, if there is one.
pub async fn logout(pool: &PgPool, assignment_id: &str, token: &str) -> Result<()> {
    sqlx::query(
        "UPDATE assignment_access SET token_hash = NULL, token_expires_at = NULL \
         WHERE assignment_id = $1 AND token_hash = $2",
    )
    .bind(assignment_id)
    .bind(hash_token(token))
    .execute(pool)
    .await?;
    Ok(())
}
