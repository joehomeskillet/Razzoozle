//! Assignments to a class: rules and persistence.
//!
//! Every transaction locks in one order and skips what it does not need: class,
//! assignment, student, membership, access, attempt. The instant that decides about
//! deadline, PIN lock and token is read once, after the last lock. See
//! docs/sdd/2026-12-26-auftraege-an-klassen.md.

mod access;
mod attempt;
mod console;
mod report;
mod student;
#[cfg(test)]
mod tests;
mod wire;

pub use console::{create, delete, list, unlock, update};
pub use report::report;
pub use student::{answer, login, logout, public_view, start_attempt, submit};
pub use wire::*;

use chrono::{DateTime, Utc};
use sqlx::PgConnection;

#[derive(Debug)]
pub enum AssignmentError {
    InvalidRequest,
    DeadlineInPast,
    AttemptsOutOfRange,
    NotFound,
    QuizNotFound,
    ClassNotFound,
    ClassInactive,
    ClassEmpty,
    IdConflict,
    /// Login refused. Never says why.
    Invalid,
    Locked {
        retry_after_seconds: i64,
    },
    /// No valid access. Never says why.
    LoginRequired,
    /// No new attempt after the deadline.
    Closed,
    AttemptLimit,
    AttemptNotFound,
    AttemptSubmitted,
    AttemptEmpty,
    /// No answer or submission after the deadline.
    AssignmentClosed,
    Database(sqlx::Error),
}

impl AssignmentError {
    /// The error code of the HTTP contract.
    pub fn code(&self) -> &'static str {
        match self {
            Self::InvalidRequest => "invalid_request",
            Self::DeadlineInPast => "deadline_in_past",
            Self::AttemptsOutOfRange => "attempts_out_of_range",
            Self::NotFound => "not_found",
            Self::QuizNotFound => "quiz_not_found",
            Self::ClassNotFound => "class_not_found",
            Self::ClassInactive => "class_inactive",
            Self::ClassEmpty => "class_empty",
            Self::IdConflict => "id_conflict",
            Self::Invalid => "invalid",
            Self::Locked { .. } => "locked",
            Self::LoginRequired => "login_required",
            Self::Closed => "closed",
            Self::AttemptLimit => "attempt_limit",
            Self::AttemptNotFound => "attempt_not_found",
            Self::AttemptSubmitted => "attempt_submitted",
            Self::AttemptEmpty => "attempt_empty",
            Self::AssignmentClosed => "assignment_closed",
            Self::Database(_) => "internal",
        }
    }
}

impl From<sqlx::Error> for AssignmentError {
    fn from(error: sqlx::Error) -> Self {
        Self::Database(error)
    }
}

type Result<T> = std::result::Result<T, AssignmentError>;

/// Open until, but not including, the deadline.
fn is_closed(closes_at: Option<DateTime<Utc>>, now: DateTime<Utc>) -> bool {
    closes_at.is_some_and(|closes_at| closes_at <= now)
}

/// True while any assignment for the quiz is open, also one whose class is gone.
/// Without `at` the database clock decides.
pub async fn quiz_locked_by_assignment(
    executor: impl sqlx::PgExecutor<'_>,
    quiz_id: &str,
    at: Option<DateTime<Utc>>,
) -> std::result::Result<bool, sqlx::Error> {
    sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM assignments WHERE quiz_id = $1 \
         AND (closes_at IS NULL OR closes_at > COALESCE($2, clock_timestamp())))",
    )
    .bind(quiz_id)
    .bind(at)
    .fetch_one(executor)
    .await
}

async fn clock(conn: &mut PgConnection) -> std::result::Result<DateTime<Utc>, sqlx::Error> {
    sqlx::query_scalar("SELECT clock_timestamp()")
        .fetch_one(conn)
        .await
}
