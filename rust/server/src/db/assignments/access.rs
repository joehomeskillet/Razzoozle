//! The locks every student request takes, and what it decides on afterwards.

use super::attempt::AttemptRow;
use super::{
    clock, is_closed, quiz_locked_by_assignment, AssignmentError, AttemptsUsed, Availability,
    OpenAttempt, Outcome, Result, Review, ReviewAnswer, RosterEntry, StudentState,
};
use crate::db::users::hash_token;
use chrono::{DateTime, Utc};
use razzoozle_protocol::quizz::Question;
use sqlx::{types::Json, PgConnection};

#[derive(sqlx::FromRow)]
pub(super) struct LockedAssignment {
    pub(super) quiz_id: String,
    pub(super) closes_at: Option<DateTime<Utc>>,
    pub(super) max_attempts: Option<i32>,
    pub(super) show_solutions: bool,
    pub(super) questions: Json<Vec<Question>>,
}

#[derive(sqlx::FromRow)]
pub(super) struct LockedAccess {
    pub(super) token_hash: Option<String>,
    pub(super) token_expires_at: Option<DateTime<Utc>>,
    pub(super) joined_at: Option<DateTime<Utc>>,
    pub(super) pin_hash: Option<String>,
    pub(super) failures: i32,
    pub(super) locked_until: Option<DateTime<Utc>>,
}

/// Everything a student request decides on. The locks last until the transaction ends.
pub(super) struct Access {
    pub(super) assignment: LockedAssignment,
    pub(super) student: RosterEntry,
    pub(super) pin: Option<String>,
    pub(super) joined_at: DateTime<Utc>,
    pub(super) access: LockedAccess,
    pub(super) attempts: Vec<AttemptRow>,
    pub(super) now: DateTime<Utc>,
}

/// Locks class, assignment, student, membership, access and attempts, then reads the
/// clock. NotFound: no such assignment. Invalid: the student may not use it (class or
/// student inactive or gone, not a member, assignment moved meanwhile).
/// Only PIN login can create the access row.
pub(super) async fn lock_access(
    conn: &mut PgConnection,
    assignment_id: &str,
    student_id: i64,
    create_access: bool,
) -> Result<Access> {
    use AssignmentError::{Invalid, NotFound};

    let class_id: Option<i64> =
        sqlx::query_scalar("SELECT class_id FROM assignments WHERE id = $1")
            .bind(assignment_id)
            .fetch_optional(&mut *conn)
            .await?
            .ok_or(NotFound)?;
    let class_active: Option<bool> =
        sqlx::query_scalar("SELECT active FROM classes WHERE id = $1 FOR SHARE")
            .bind(class_id)
            .fetch_optional(&mut *conn)
            .await?;
    if class_active != Some(true) {
        return Err(Invalid);
    }
    let assignment: LockedAssignment = sqlx::query_as(
        "SELECT quiz_id, closes_at, max_attempts, show_solutions, questions \
         FROM assignments WHERE id = $1 AND class_id = $2 FOR SHARE",
    )
    .bind(assignment_id)
    .bind(class_id)
    .fetch_optional(&mut *conn)
    .await?
    .ok_or(Invalid)?;
    let (display_name, active, pin): (String, bool, Option<String>) =
        sqlx::query_as("SELECT display_name, active, pin FROM students WHERE id = $1 FOR SHARE")
            .bind(student_id)
            .fetch_optional(&mut *conn)
            .await?
            .ok_or(Invalid)?;
    if !active {
        return Err(Invalid);
    }
    let joined_at: DateTime<Utc> = sqlx::query_scalar(
        "SELECT joined_at FROM class_students WHERE class_id = $1 AND student_id = $2 FOR SHARE",
    )
    .bind(class_id)
    .bind(student_id)
    .fetch_optional(&mut *conn)
    .await?
    .ok_or(Invalid)?;
    if create_access {
        sqlx::query(
            "INSERT INTO assignment_access (assignment_id, student_id) VALUES ($1, $2) \
             ON CONFLICT DO NOTHING",
        )
        .bind(assignment_id)
        .bind(student_id)
        .execute(&mut *conn)
        .await?;
    }
    let access: LockedAccess = sqlx::query_as(
        "SELECT token_hash, token_expires_at, joined_at, pin_hash, failures, locked_until \
         FROM assignment_access WHERE assignment_id = $1 AND student_id = $2 FOR UPDATE",
    )
    .bind(assignment_id)
    .bind(student_id)
    .fetch_optional(&mut *conn)
    .await?
    .ok_or(Invalid)?;
    let attempts: Vec<AttemptRow> = sqlx::query_as(
        "SELECT id, student_id, attempt_no, answers, score, submitted_at \
         FROM assignment_attempts WHERE assignment_id = $1 AND student_id = $2 \
         ORDER BY id FOR UPDATE",
    )
    .bind(assignment_id)
    .bind(student_id)
    .fetch_all(&mut *conn)
    .await?;
    Ok(Access {
        assignment,
        student: RosterEntry {
            student_id,
            display_name,
        },
        pin,
        joined_at,
        access,
        attempts,
        now: clock(conn).await?,
    })
}

/// [lock_access] for a request with a token. Every reason to refuse looks the same.
pub(super) async fn lock_token_access(
    conn: &mut PgConnection,
    assignment_id: &str,
    token: &str,
) -> Result<Access> {
    use AssignmentError::{Database, LoginRequired};

    let token_hash = hash_token(token);
    let student_id: i64 = sqlx::query_scalar(
        "SELECT student_id FROM assignment_access WHERE assignment_id = $1 AND token_hash = $2",
    )
    .bind(assignment_id)
    .bind(&token_hash)
    .fetch_optional(&mut *conn)
    .await?
    .ok_or(LoginRequired)?;
    let locked = lock_access(conn, assignment_id, student_id, false)
        .await
        .map_err(|error| match error {
            Database(_) => error,
            _ => LoginRequired,
        })?;
    let access = &locked.access;
    // A new PIN ends every session. So does leaving the class, even after coming back.
    let valid = access.token_hash.as_ref() == Some(&token_hash)
        && access.token_expires_at.is_some_and(|at| at > locked.now)
        && access.pin_hash == locked.pin.as_deref().map(hash_token)
        && access.joined_at == Some(locked.joined_at);
    valid.then_some(locked).ok_or(LoginRequired)
}

impl Access {
    pub(super) fn closed(&self) -> bool {
        is_closed(self.assignment.closes_at, self.now)
    }

    pub(super) fn outcome(&self, attempt: &AttemptRow) -> Option<Outcome> {
        attempt.outcome(
            &self.assignment.questions,
            self.assignment.closes_at,
            self.now,
        )
    }

    /// Only submitted attempts count, not those that ended with the deadline.
    pub(super) fn used(&self) -> usize {
        self.attempts
            .iter()
            .filter(|attempt| attempt.submitted_at.is_some())
            .count()
    }

    pub(super) fn limit_reached(&self) -> bool {
        self.assignment
            .max_attempts
            .is_some_and(|max| self.used() >= max as usize)
    }

    /// The attempt that can still take answers.
    fn open_row(&self) -> Option<&AttemptRow> {
        self.attempts
            .iter()
            .find(|attempt| attempt.submitted_at.is_none() && !self.closed())
    }

    pub(super) fn open_attempt(&self) -> Option<OpenAttempt> {
        let open = self.open_row()?;
        Some(OpenAttempt {
            attempt_id: open.id,
            number: open.attempt_no,
            answers: open.verdicts(),
            questions: self.assignment.questions.0.clone(),
        })
    }

    pub(super) async fn student_state(self, conn: &mut PgConnection) -> Result<StudentState> {
        let availability = self.availability(conn).await?;
        Ok(StudentState {
            state: if self.closed() { "closed" } else { "open" },
            deadline: self.assignment.closes_at.map(|at| at.timestamp_millis()),
            show_solutions: self.assignment.show_solutions,
            outcomes: self
                .attempts
                .iter()
                .filter_map(|attempt| self.outcome(attempt))
                .collect(),
            open: self.open_attempt(),
            student: self.student,
            availability,
        })
    }

    pub(super) async fn availability(&self, conn: &mut PgConnection) -> Result<Availability> {
        let has_open = self.open_row().is_some();
        let blocked_reason = if self.closed() {
            Some("closed")
        } else if !has_open && self.limit_reached() {
            Some("attempt_limit")
        } else {
            None
        };
        // The best attempt counts, the later one on a tie.
        let best = self
            .attempts
            .iter()
            .filter(|attempt| self.outcome(attempt).is_some())
            .max_by_key(|attempt| (attempt.score, attempt.attempt_no));
        let review = match best {
            Some(best)
                if self.assignment.show_solutions
                    && !quiz_locked_by_assignment(
                        conn,
                        &self.assignment.quiz_id,
                        Some(self.now),
                    )
                    .await? =>
            {
                Some(Review {
                    questions: self.assignment.questions.0.clone(),
                    answers: best
                        .answers
                        .iter()
                        .map(|answer| ReviewAnswer {
                            verdict: answer.verdict(),
                            answer: answer.answer.clone(),
                        })
                        .collect(),
                })
            }
            _ => None,
        };
        Ok(Availability {
            attempts: AttemptsUsed {
                used: self.used(),
                max: self.assignment.max_attempts,
            },
            can_start: !has_open && blocked_reason.is_none(),
            blocked_reason,
            review,
        })
    }
}
