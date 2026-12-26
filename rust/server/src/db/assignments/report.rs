//! The evaluation of one assignment for its teacher.

use super::attempt::AttemptRow;
use super::console::{scope, summaries};
use super::{
    clock, AssignmentError, AssignmentReport, ReportAttempt, ReportQuestion, ReportStudent, Result,
};
use crate::db::users::AuthUser;
use chrono::{DateTime, Utc};
use razzoozle_engine::state::is_scored_question;
use razzoozle_protocol::quizz::Question;
use sqlx::{types::Json, PgPool};

#[derive(sqlx::FromRow)]
struct StudentRow {
    id: i64,
    display_name: String,
    active: bool,
    in_class: bool,
    locked_until: Option<DateTime<Utc>>,
}

/// Active members of the class, plus everyone else who answered something.
pub async fn report(
    pool: &PgPool,
    user: &AuthUser,
    assignment_id: &str,
) -> Result<AssignmentReport> {
    let mut tx = pool.begin().await?;
    // One snapshot, so that the counts match the students below.
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        .execute(&mut *tx)
        .await?;
    let now = clock(&mut tx).await?;
    let assignment = summaries(&mut *tx, scope(user), Some(assignment_id), None, Some(now))
        .await?
        .pop()
        .ok_or(AssignmentError::NotFound)?;
    let (closes_at, Json(questions)): (Option<DateTime<Utc>>, Json<Vec<Question>>) =
        sqlx::query_as(
            "SELECT closes_at, COALESCE(questions, '[]') FROM assignments WHERE id = $1",
        )
        .bind(assignment_id)
        .fetch_one(&mut *tx)
        .await?;
    let attempts: Vec<AttemptRow> = sqlx::query_as(
        "SELECT id, student_id, attempt_no, answers, score, submitted_at \
         FROM assignment_attempts WHERE assignment_id = $1 AND answers <> '[]' ORDER BY id",
    )
    .bind(assignment_id)
    .fetch_all(&mut *tx)
    .await?;
    let students: Vec<StudentRow> = sqlx::query_as(
        "SELECT s.id, s.display_name, s.active, cs.id IS NOT NULL AS in_class, ac.locked_until \
         FROM students s \
         LEFT JOIN class_students cs ON cs.student_id = s.id AND cs.class_id = $2 \
         LEFT JOIN assignment_access ac ON ac.student_id = s.id AND ac.assignment_id = $1 \
         WHERE (s.active AND cs.id IS NOT NULL) OR s.id = ANY($3) \
         ORDER BY s.display_name, s.id",
    )
    .bind(assignment_id)
    .bind(assignment.class_id)
    .bind(attempts.iter().map(|a| a.student_id).collect::<Vec<_>>())
    .fetch_all(&mut *tx)
    .await?;

    let students = students
        .into_iter()
        .map(|student| {
            let own = || attempts.iter().filter(|a| a.student_id == student.id);
            let finished: Vec<ReportAttempt> = own()
                .filter_map(|attempt| {
                    Some(ReportAttempt {
                        outcome: attempt.outcome(&questions, closes_at, now)?,
                        answers: attempt.verdicts(),
                    })
                })
                .collect();
            ReportStudent {
                student_id: student.id,
                display_name: student.display_name,
                active: student.active,
                in_class: student.in_class,
                locked_until: student
                    .locked_until
                    .filter(|until| *until > now)
                    .map(|until| until.timestamp_millis()),
                state: if !finished.is_empty() {
                    "submitted"
                } else if own().next().is_some() {
                    "started"
                } else {
                    "not_started"
                },
                attempts_used: own().filter(|a| a.submitted_at.is_some()).count(),
                attempts: finished,
            }
        })
        .collect();
    let questions = questions
        .iter()
        .enumerate()
        .map(|(index, question)| ReportQuestion {
            index,
            title: question.question.clone(),
            r#type: question
                .r#type
                .as_ref()
                .map_or("choice", crate::question_type_wire),
            scored: is_scored_question(question),
        })
        .collect();
    Ok(AssignmentReport {
        assignment,
        questions,
        students,
    })
}
