//! The shapes of the HTTP contract (packages/common/src/validators/assignment.ts).

use razzoozle_protocol::quizz::Question;
use serde::{Deserialize, Deserializer, Serialize};

/// A nullable field that must be present.
fn required<'de, D: Deserializer<'de>, T: Deserialize<'de>>(
    deserializer: D,
) -> std::result::Result<T, D::Error> {
    T::deserialize(deserializer)
}

/// Tells an explicit null from a missing field.
fn given<'de, D: Deserializer<'de>, T: Deserialize<'de>>(
    deserializer: D,
) -> std::result::Result<Option<T>, D::Error> {
    T::deserialize(deserializer).map(Some)
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NewAssignment {
    pub id: String,
    pub quizz_id: String,
    pub class_id: i64,
    #[serde(deserialize_with = "required")]
    pub deadline: Option<i64>,
    #[serde(deserialize_with = "required")]
    pub max_attempts: Option<i32>,
    pub show_solutions: bool,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AssignmentPatch {
    #[serde(default, deserialize_with = "given")]
    pub deadline: Option<Option<i64>>,
    pub close_now: Option<bool>,
    #[serde(default, deserialize_with = "given")]
    pub max_attempts: Option<Option<i32>>,
    pub show_solutions: Option<bool>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AnswerRequest {
    pub attempt_id: i64,
    pub question_index: usize,
    pub answer_id: Option<f64>,
    pub answer_ids: Option<Vec<i32>>,
    pub answer_text: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct RosterEntry {
    pub student_id: i64,
    pub display_name: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AssignmentPublic {
    pub version: u8,
    pub id: String,
    pub quizz_id: String,
    pub quiz_subject: String,
    pub class_name: String,
    pub state: String,
    pub deadline: Option<i64>,
    pub max_attempts: Option<i32>,
    pub question_count: i64,
    pub roster: Vec<RosterEntry>,
}

/// roster_count and submitted_count refer to the active members of the class.
/// attempt_count covers every attempt with an answer, also those of former members.
#[derive(Debug, Clone, PartialEq, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct AssignmentSummary {
    pub id: String,
    pub quizz_id: String,
    pub quiz_subject: String,
    pub class_id: Option<i64>,
    pub class_name: String,
    pub created_at: i64,
    pub deadline: Option<i64>,
    pub max_attempts: Option<i32>,
    pub show_solutions: bool,
    pub state: String,
    pub question_count: i64,
    pub max_score: i32,
    pub roster_count: i64,
    pub submitted_count: i64,
    pub attempt_count: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Verdict {
    pub question_index: usize,
    pub correct: Option<bool>,
    pub points: Option<i32>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Outcome {
    pub attempt_id: i64,
    pub number: i32,
    pub score: i32,
    pub max_score: i32,
    pub correct_count: usize,
    pub partial_count: usize,
    pub scored_count: usize,
    pub answered_count: usize,
    pub question_count: usize,
    pub submitted_at: i64,
    pub ended_by_deadline: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenAttempt {
    pub attempt_id: i64,
    pub number: i32,
    pub answers: Vec<Verdict>,
    /// With solutions, so never sent as they are. The route adds them in the solo
    /// wire format, sequencing ids scoped to the assignment id (see [answer]).
    #[serde(skip_serializing)]
    pub questions: Vec<Question>,
}

/// An answer as the evaluator reads it: sequencing answers carry the stored item ids.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnswerValue {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub answer_id: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub answer_ids: Option<Vec<i32>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub answer_text: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ReviewAnswer {
    #[serde(flatten)]
    pub verdict: Verdict,
    pub answer: AnswerValue,
}

/// The questions with their solutions and the answers of the best attempt.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Review {
    pub questions: Vec<Question>,
    pub answers: Vec<ReviewAnswer>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct AttemptsUsed {
    pub used: usize,
    pub max: Option<i32>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Availability {
    pub attempts: AttemptsUsed,
    pub can_start: bool,
    pub blocked_reason: Option<&'static str>,
    pub review: Option<Review>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StudentSession {
    pub token: String,
    pub expires_at: i64,
    #[serde(flatten)]
    pub student_state: StudentState,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StudentState {
    pub student: RosterEntry,
    pub state: &'static str,
    pub deadline: Option<i64>,
    pub show_solutions: bool,
    pub outcomes: Vec<Outcome>,
    pub open: Option<OpenAttempt>,
    #[serde(flatten)]
    pub availability: Availability,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct AnswerResult {
    #[serde(flatten)]
    pub verdict: Verdict,
    /// The answer was saved before, by an earlier request.
    pub stored: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SubmitResult {
    pub outcome: Outcome,
    #[serde(flatten)]
    pub availability: Availability,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ReportQuestion {
    pub index: usize,
    pub title: String,
    pub r#type: &'static str,
    pub scored: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ReportAttempt {
    #[serde(flatten)]
    pub outcome: Outcome,
    pub answers: Vec<Verdict>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReportStudent {
    pub student_id: i64,
    pub display_name: String,
    pub active: bool,
    pub in_class: bool,
    pub locked_until: Option<i64>,
    pub state: &'static str,
    pub attempts_used: usize,
    pub attempts: Vec<ReportAttempt>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct AssignmentReport {
    pub assignment: AssignmentSummary,
    pub questions: Vec<ReportQuestion>,
    pub students: Vec<ReportStudent>,
}
