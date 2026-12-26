//! One attempt: its saved answers and when it is final.

use super::{AnswerRequest, AnswerValue, Outcome, Verdict};
use crate::http::solo::decode_sequencing_wire_ids;
use chrono::{DateTime, Utc};
use razzoozle_engine::eval::AnswerInput;
use razzoozle_engine::state::is_scored_question;
use razzoozle_protocol::quizz::{Question, QuestionType};
use serde::{Deserialize, Serialize};
use sqlx::types::Json;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct StoredAnswer {
    pub(super) q: usize,
    pub(super) answer: AnswerValue,
    pub(super) correct: Option<bool>,
    pub(super) points: Option<i32>,
}

impl StoredAnswer {
    pub(super) fn verdict(&self) -> Verdict {
        Verdict {
            question_index: self.q,
            correct: self.correct,
            points: self.points,
        }
    }
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub(super) struct AttemptRow {
    pub(super) id: i64,
    pub(super) student_id: i64,
    pub(super) attempt_no: i32,
    pub(super) answers: Json<Vec<StoredAnswer>>,
    pub(super) score: i32,
    pub(super) submitted_at: Option<DateTime<Utc>>,
}

impl AttemptRow {
    pub(super) fn verdicts(&self) -> Vec<Verdict> {
        self.answers.iter().map(StoredAnswer::verdict).collect()
    }

    /// The result, once the attempt is final: submitted, or answered when the
    /// deadline came. A later deadline reopens the second kind.
    pub(super) fn outcome(
        &self,
        questions: &[Question],
        closes_at: Option<DateTime<Utc>>,
        now: DateTime<Utc>,
    ) -> Option<Outcome> {
        let ended_at = closes_at.filter(|at| *at <= now && !self.answers.is_empty());
        let scored_count = questions.iter().filter(|q| is_scored_question(q)).count();
        Some(Outcome {
            attempt_id: self.id,
            number: self.attempt_no,
            score: self.score,
            max_score: scored_count as i32 * 1000,
            correct_count: self
                .answers
                .iter()
                .filter(|answer| answer.correct == Some(true))
                .count(),
            partial_count: self
                .answers
                .iter()
                .filter(|answer| answer.correct == Some(false) && answer.points.unwrap_or(0) > 0)
                .count(),
            scored_count,
            answered_count: self.answers.len(),
            question_count: questions.len(),
            submitted_at: self.submitted_at.or(ended_at)?.timestamp_millis(),
            ended_by_deadline: self.submitted_at.is_none(),
        })
    }
}

/// Checks an answer against its question and brings it into the evaluator's form.
/// An unreadable sequencing answer is refused, not scored: its ids may come from
/// before a change of the wire key.
pub(super) fn answer_value(
    assignment_id: &str,
    question: &Question,
    request: &AnswerRequest,
) -> Option<AnswerValue> {
    let mut value = AnswerValue {
        answer_id: request.answer_id,
        answer_ids: request.answer_ids.clone(),
        answer_text: request.answer_text.clone(),
    };
    let option_count = question.answers.as_ref().map_or(0, Vec::len);
    if value
        .answer_ids
        .as_ref()
        .is_some_and(|ids| ids.len() > option_count)
    {
        return None;
    }
    if question.r#type != Some(QuestionType::Slider)
        && value.answer_id.is_some()
        && evaluator_input(&value).answer_index().is_none()
    {
        return None;
    }
    if let Some(text) = &value.answer_text {
        // PostgreSQL cannot store U+0000.
        if text.len() > crate::state::SOLO_SCORE_ANSWER_TEXT_MAX || text.contains('\0') {
            return None;
        }
        if let (Some(QuestionType::Sequencing), Some(items)) = (&question.r#type, &question.items) {
            let ids: Vec<String> = serde_json::from_str(text).ok()?;
            value.answer_text = Some(decode_sequencing_wire_ids(
                assignment_id,
                request.question_index,
                items,
                &ids,
            )?);
        }
    }
    Some(value)
}

pub(super) fn evaluator_input(value: &AnswerValue) -> AnswerInput {
    AnswerInput {
        answer_key: value.answer_id,
        answer_keys: value.answer_ids.clone(),
        answer_text: value.answer_text.clone(),
    }
}
