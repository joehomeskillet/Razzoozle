use axum::{
    extract::{ConnectInfo, DefaultBodyLimit, Request, State},
    http::{header::CACHE_CONTROL, HeaderValue, StatusCode},
    middleware::{from_fn_with_state, Next},
    response::Response,
    routing::post,
    Json, Router,
};
use razzoozle_engine::chunks::shuffle_chunks_with_guard;
use razzoozle_protocol::{
    constants::quizz::TYPE_ANSWER_MAX_CHARS,
    quizz::{Question, QuestionType},
    status::SelectAnswerData,
};
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use std::{future::ready, net::SocketAddr};

use super::{
    solo::{
        answer_id_is_valid, check_answer_response, shuffled_sequencing_items, solo_answer_input,
        CheckAnswerResponse,
    },
    AppState, RATE_LIMITER,
};
use crate::{
    auth::manager_token, db::users::session_role_read_only,
    socket::lifecycle::build_select_answer_data,
};

const SCOPE: &str = "preview";
const QUESTION_INDEX: usize = 0;
const MAX_BODY_BYTES: usize = 256 * 1024;
const MAX_SCORING_ITEMS: usize = 256;

pub(super) fn authenticated_routes(pool: Option<PgPool>) -> Router<AppState> {
    routes().route_layer(from_fn_with_state(pool, require_editor_session))
}

fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/quizz-preview", post(select))
        .route("/api/quizz-preview/check-answer", post(check_answer))
        .layer(DefaultBodyLimit::max(MAX_BODY_BYTES))
}

async fn require_editor_session(
    State(pool): State<Option<PgPool>>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    request: Request,
    next: Next,
) -> Result<Response, StatusCode> {
    let token = manager_token(request.headers());
    if token.is_empty() {
        return Err(StatusCode::UNAUTHORIZED);
    }

    let client = super::request_throttle_key(addr, request.headers());
    if !RATE_LIMITER.check_solo_rate(&format!("preview:{client}")) {
        return Err(StatusCode::TOO_MANY_REQUESTS);
    }
    let pool = pool.as_ref().ok_or(StatusCode::UNAUTHORIZED)?;
    let role = session_role_read_only(pool, token)
        .await
        .map_err(|_| StatusCode::UNAUTHORIZED)?;
    if !matches!(role.as_deref(), Some("admin" | "lehrkraft" | "user")) {
        return Err(StatusCode::UNAUTHORIZED);
    }

    let mut response = next.run(request).await;
    response
        .headers_mut()
        .insert(CACHE_CONTROL, HeaderValue::from_static("no-store"));
    Ok(response)
}

#[derive(Deserialize)]
struct PreviewRequest {
    question: Question,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CheckPreviewRequest {
    question: Question,
    answer_id: Option<f64>,
    answer_ids: Option<Vec<i32>>,
    answer_text: Option<String>,
}

#[derive(Serialize)]
struct PreviewResponse {
    select: SelectAnswerData,
}

fn validate_question_size(question: &Question) -> Result<(), StatusCode> {
    // Sequencing and word-class scoring compare entries against other entries.
    if question
        .items
        .as_ref()
        .is_some_and(|items| items.len() > MAX_SCORING_ITEMS)
        || question
            .correct_order
            .as_ref()
            .is_some_and(|order| order.len() > MAX_SCORING_ITEMS)
        || question
            .solutions
            .as_ref()
            .is_some_and(|solutions| solutions.len() > MAX_SCORING_ITEMS)
        || question
            .disabled_tokens
            .as_ref()
            .is_some_and(|tokens| tokens.len() > MAX_SCORING_ITEMS)
    {
        return Err(StatusCode::BAD_REQUEST);
    }
    // Keep fuzzy matching within the existing editor's text limits.
    if question.r#type == Some(QuestionType::TypeAnswer)
        && question.accepted_answers.as_ref().is_some_and(|answers| {
            answers.len() > 20
                || answers
                    .iter()
                    .any(|answer| answer.chars().nth(TYPE_ANSWER_MAX_CHARS).is_some())
        })
    {
        return Err(StatusCode::BAD_REQUEST);
    }
    Ok(())
}

async fn select(
    Json(PreviewRequest { question }): Json<PreviewRequest>,
) -> Result<Json<PreviewResponse>, StatusCode> {
    validate_question_size(&question)?;
    let shuffled_chunks = match (&question.r#type, &question.chunks) {
        (Some(QuestionType::SentenceBuilder), Some(chunks)) => {
            Some(shuffle_chunks_with_guard(chunks, &mut rand::thread_rng()))
        }
        _ => None,
    };
    let shuffled_items = match (&question.r#type, &question.items) {
        (Some(QuestionType::Sequencing), Some(items)) => {
            Some(shuffled_sequencing_items(SCOPE, QUESTION_INDEX, items))
        }
        _ => None,
    };
    let select = SelectAnswerData {
        server_now_ms: None,
        question_start_at_server_ms: None,
        answer_deadline_at_server_ms: None,
        ..build_select_answer_data(
            &question,
            1,
            0,
            0,
            0,
            None,
            None,
            shuffled_chunks,
            shuffled_items,
        )
    };
    Ok(Json(PreviewResponse { select }))
}

async fn check_answer(
    Json(payload): Json<CheckPreviewRequest>,
) -> Result<Json<CheckAnswerResponse>, StatusCode> {
    let CheckPreviewRequest {
        mut question,
        answer_id,
        answer_ids,
        answer_text,
    } = payload;
    validate_question_size(&question)?;
    if !answer_id_is_valid(Some(&question), answer_id)
        || answer_ids
            .as_ref()
            .is_some_and(|ids| ids.len() > MAX_SCORING_ITEMS)
        || (question.r#type == Some(QuestionType::TypeAnswer)
            && answer_text
                .as_ref()
                .is_some_and(|text| text.chars().nth(TYPE_ANSWER_MAX_CHARS).is_some()))
    {
        return Err(StatusCode::BAD_REQUEST);
    }
    if matches!(
        question.r#type,
        None | Some(QuestionType::Choice | QuestionType::Boolean | QuestionType::MultipleSelect)
    ) {
        let answers = question.answers.as_deref().unwrap_or_default();
        question.solutions = question.solutions.take().and_then(|mut solutions| {
            solutions.retain(|&index| {
                answers
                    .get(index as usize)
                    .is_some_and(|answer| !answer.trim().is_empty())
            });
            (!solutions.is_empty()).then_some(solutions)
        });
    }
    let input = solo_answer_input(
        SCOPE,
        QUESTION_INDEX,
        &question,
        answer_id,
        answer_ids,
        answer_text,
    );
    let mut response = check_answer_response(&question, input, ready(Ok(()))).await;
    if question.bonus == Some(true) {
        response.points = response.points.map(|points| points * 2);
    }
    Ok(Json(response))
}

#[cfg(test)]
mod tests;

#[tokio::test]
async fn local_preview_matches_the_server() {
    use serde_json::Value;

    let cases: Vec<Value> = serde_json::from_str(include_str!(
        "../../../../packages/common/src/validators/__fixtures__/preview-cases.json"
    ))
    .unwrap();
    assert_eq!(cases.len(), 11);
    for case in cases {
        let input = serde_json::from_value(case.clone()).unwrap();
        let mut actual = serde_json::to_value(select(Json(input)).await.unwrap().0).unwrap();
        let mut expected = case["select"].clone();
        for data in [&mut actual["select"], &mut expected] {
            if let Some(chunks) = data.get_mut("shuffledChunks").and_then(Value::as_array_mut) {
                chunks.sort_by(|a, b| a.as_str().cmp(&b.as_str()));
            }
        }
        assert_eq!(actual["select"], expected);
    }
}
