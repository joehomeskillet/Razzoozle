//! Assignment API. The database layer owns transactions, ownership checks and grading.

use super::{json_error_response, solo::solo_questions, AppState};
use crate::db::{assignments as db, users};
use axum::{
    extract::{rejection::JsonRejection, ConnectInfo, Path, Query, State},
    http::{header, HeaderMap, StatusCode},
    response::{IntoResponse, Response, Result},
    routing::{get, post},
    Json, Router,
};
use db::AssignmentError::{self, *};
use serde::{de::DeserializeOwned, Deserialize};
use serde_json::{json, Value};
use sqlx::PgPool;
use std::{collections::HashMap, net::SocketAddr};
use tower_http::set_header::SetResponseHeaderLayer;

#[cfg(test)]
mod tests;

pub(super) fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/assignment", get(list).post(create))
        .route(
            "/api/assignment/:id",
            get(handle_get_assignment).patch(update).delete(delete),
        )
        .route("/api/assignment/:id/results", get(results))
        .route("/api/assignment/:id/unlock", post(unlock))
        .route("/api/assignment/:id/login", post(login))
        .route("/api/assignment/:id/session", get(session))
        .route("/api/assignment/:id/attempt", post(attempt))
        .route("/api/assignment/:id/answer", post(answer))
        .route("/api/assignment/:id/submit", post(submit))
        .route("/api/assignment/:id/logout", post(logout))
        .layer(SetResponseHeaderLayer::overriding(
            header::CACHE_CONTROL,
            header::HeaderValue::from_static("no-store"),
        ))
}

impl IntoResponse for AssignmentError {
    fn into_response(self) -> Response {
        let status = match self {
            InvalidRequest | AttemptsOutOfRange | DeadlineInPast => StatusCode::BAD_REQUEST,
            LoginRequired => StatusCode::UNAUTHORIZED,
            Invalid => StatusCode::FORBIDDEN,
            NotFound | QuizNotFound | ClassNotFound | AttemptNotFound => StatusCode::NOT_FOUND,
            ClassInactive | ClassEmpty | IdConflict | Closed | AttemptLimit | AttemptSubmitted
            | AssignmentClosed | AttemptEmpty => StatusCode::CONFLICT,
            Locked {
                retry_after_seconds,
            } => {
                return (
                    StatusCode::TOO_MANY_REQUESTS,
                    [(header::RETRY_AFTER, retry_after_seconds.to_string())],
                    Json(json!({"error": self.code(), "retryAfterSeconds": retry_after_seconds})),
                )
                    .into_response();
            }
            Database(_) => StatusCode::INTERNAL_SERVER_ERROR,
        };
        json_error_response(status, self.code()).into_response()
    }
}

fn internal() -> (StatusCode, Json<Value>) {
    json_error_response(StatusCode::INTERNAL_SERVER_ERROR, "internal")
}

fn pool(state: &AppState) -> Result<&PgPool> {
    Ok(state.db_pool.as_ref().ok_or_else(internal)?)
}

// Keep JSON rejections inside the API contract. Only deadline and maxAttempts allow explicit null.
type Payload = std::result::Result<Json<Value>, JsonRejection>;

fn parse<T: DeserializeOwned>(payload: Payload) -> Result<T> {
    let Json(value) = payload.map_err(|_| InvalidRequest)?;
    let fields = value.as_object().ok_or(InvalidRequest)?;
    if fields.iter().any(|(key, v)| match key.as_str() {
        "studentId" | "classId" | "attemptId" => v.as_i64().is_none_or(|id| id <= 0),
        "deadline" | "maxAttempts" => false,
        _ => v.is_null(),
    }) {
        return Err(InvalidRequest.into());
    }
    Ok(serde_json::from_value(value).map_err(|_| InvalidRequest)?)
}

fn valid_id(id: &str) -> bool {
    id.len() == 32 && id.bytes().all(|b| b.is_ascii_hexdigit())
}

fn student_token<'a>(headers: &'a HeaderMap, id: &str) -> Result<&'a str> {
    if !valid_id(id) {
        return Err(LoginRequired.into());
    }
    Ok(headers
        .get(header::AUTHORIZATION)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.strip_prefix("Bearer "))
        .filter(|token| !token.is_empty())
        .ok_or(LoginRequired)?)
}

pub(super) async fn handle_get_assignment(
    headers: HeaderMap,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    Path(id): Path<String>,
    State(state): State<AppState>,
) -> Result<Json<db::AssignmentPublic>> {
    // Existing links may predate the 32-hex format. Their class is unavailable.
    if id.len() <= 64 && crate::state::safe_asset_id(&id).is_ok() {
        if let Some(view) = db::public_view(pool(&state)?, &id).await? {
            return Ok(Json(view));
        }
    }
    // A school can open or reload a valid link from one shared address, even after misses.
    let client = super::request_throttle_key(addr, &headers);
    if let Err(wait_ms) = super::RATE_LIMITER.check_assignment_miss(&client) {
        return Err((
            [(
                header::RETRY_AFTER,
                wait_ms.div_ceil(1000).max(1).to_string(),
            )],
            json_error_response(StatusCode::TOO_MANY_REQUESTS, "rate_limited"),
        )
            .into());
    }
    Err(NotFound.into())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Login {
    student_id: i64,
    pin: String,
}

fn open_attempt(id: &str, open: &db::OpenAttempt) -> Value {
    let mut data = json!(open);
    data["questions"] = json!(solo_questions(id, &open.questions));
    data
}

// Cached Release 9 clients validate the original response strictly.
fn extended_state(headers: &HeaderMap) -> bool {
    headers
        .get("x-assignment-state")
        .is_some_and(|state| state == "2")
}

fn remove_partial_count(outcome: &mut Value) {
    outcome
        .as_object_mut()
        .expect("outcome is an object")
        .remove("partialCount");
}

fn student_state_response(
    headers: &HeaderMap,
    id: &str,
    mut data: Value,
    open: Option<&db::OpenAttempt>,
) -> Value {
    if let Some(open) = open {
        data["open"] = open_attempt(id, open);
    }
    if !extended_state(headers) {
        data.as_object_mut()
            .expect("student state is an object")
            .remove("showSolutions");
        for outcome in data["outcomes"]
            .as_array_mut()
            .expect("outcomes is an array")
        {
            remove_partial_count(outcome);
        }
    }
    data
}

async fn login(
    headers: HeaderMap,
    Path(id): Path<String>,
    State(state): State<AppState>,
    payload: Payload,
) -> Result<Json<Value>> {
    let login: Login = parse(payload)?;
    if login.pin.is_empty() {
        return Err(InvalidRequest.into());
    }
    if !valid_id(&id) {
        return Err(NotFound.into());
    }
    let session = db::login(pool(&state)?, &id, login.student_id, &login.pin).await?;
    Ok(Json(student_state_response(
        &headers,
        &id,
        json!(session),
        session.student_state.open.as_ref(),
    )))
}

async fn session(
    headers: HeaderMap,
    Path(id): Path<String>,
    State(state): State<AppState>,
) -> Result<Json<Value>> {
    let token = student_token(&headers, &id)?;
    let state = db::session(pool(&state)?, &id, token).await?;
    Ok(Json(student_state_response(
        &headers,
        &id,
        json!(state),
        state.open.as_ref(),
    )))
}

async fn attempt(
    headers: HeaderMap,
    Path(id): Path<String>,
    State(state): State<AppState>,
) -> Result<Json<Value>> {
    let token = student_token(&headers, &id)?;
    let open = db::start_attempt(pool(&state)?, &id, token).await?;
    Ok(Json(open_attempt(&id, &open)))
}

async fn attempt_request<T: DeserializeOwned>(
    pool: &PgPool,
    id: &str,
    token: &str,
    payload: Payload,
) -> Result<T> {
    let invalid = match parse(payload) {
        Ok(request) => return Ok(request),
        Err(error) => error,
    };
    // shortcut: access checks are private to the transactions, use a dedicated check once exposed.
    // Authentication must precede even a malformed body. No question can have this index,
    // so the answer transaction cannot write anything, even on a legacy attempt numbered zero.
    let probe = db::AnswerRequest {
        question_index: usize::MAX,
        ..Default::default()
    };
    match db::answer(pool, id, token, &probe).await {
        Err(error @ (LoginRequired | Database(_))) => Err(error.into()),
        _ => Err(invalid),
    }
}

async fn answer(
    headers: HeaderMap,
    Path(id): Path<String>,
    State(state): State<AppState>,
    payload: Payload,
) -> Result<Json<db::AnswerResult>> {
    let token = student_token(&headers, &id)?;
    let pool = pool(&state)?;
    let request = attempt_request(pool, &id, token, payload).await?;
    Ok(Json(db::answer(pool, &id, token, &request).await?))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Submit {
    attempt_id: i64,
}

async fn submit(
    headers: HeaderMap,
    Path(id): Path<String>,
    State(state): State<AppState>,
    payload: Payload,
) -> Result<Json<Value>> {
    let token = student_token(&headers, &id)?;
    let pool = pool(&state)?;
    let request: Submit = attempt_request(pool, &id, token, payload).await?;
    let mut data = json!(db::submit(pool, &id, token, request.attempt_id).await?);
    if !extended_state(&headers) {
        remove_partial_count(&mut data["outcome"]);
    }
    Ok(Json(data))
}

async fn logout(
    headers: HeaderMap,
    Path(id): Path<String>,
    State(state): State<AppState>,
) -> StatusCode {
    if let (Some(pool), Ok(token)) = (&state.db_pool, student_token(&headers, &id)) {
        if db::logout(pool, &id, token).await.is_err() {
            tracing::warn!("assignment logout failed");
        }
    }
    StatusCode::NO_CONTENT
}

/// One session lookup for both manager headers. Keep database failures distinct from a missing login.
async fn authorize_manager_request<'a>(
    headers: &HeaderMap,
    state: &'a AppState,
) -> Result<(&'a PgPool, users::AuthUser)> {
    let unauthorized = || json_error_response(StatusCode::UNAUTHORIZED, "unauthorized");
    let token = crate::auth::manager_token(headers);
    if token.is_empty() {
        return Err(unauthorized().into());
    }
    let pool = pool(state)?;
    let user = users::session_user(pool, token)
        .await
        .map_err(|_| internal())?
        .filter(|user| matches!(user.role.as_str(), "admin" | "lehrkraft"))
        .ok_or_else(unauthorized)?;
    Ok((pool, user))
}

async fn create(
    headers: HeaderMap,
    State(state): State<AppState>,
    payload: Payload,
) -> Result<Json<db::AssignmentSummary>> {
    let (pool, user) = authorize_manager_request(&headers, &state).await?;
    let new: db::NewAssignment = parse(payload)?;
    if crate::state::safe_asset_id(&new.quizz_id).is_err() {
        return Err(InvalidRequest.into());
    }
    Ok(Json(db::create(pool, &user, &new).await?))
}

async fn list(
    headers: HeaderMap,
    State(state): State<AppState>,
    Query(query): Query<HashMap<String, String>>,
) -> Result<Json<Value>> {
    let (pool, user) = authorize_manager_request(&headers, &state).await?;
    let rows = db::list(pool, &user, query.get("quizzId").map(String::as_str)).await?;
    Ok(Json(json!({"assignments": rows})))
}

async fn results(
    headers: HeaderMap,
    Path(id): Path<String>,
    State(state): State<AppState>,
) -> Result<Json<Value>> {
    let (pool, user) = authorize_manager_request(&headers, &state).await?;
    let mut data = json!(db::report(pool, &user, &id).await?);
    if !extended_state(&headers) {
        for student in data["students"]
            .as_array_mut()
            .expect("students is an array")
        {
            for attempt in student["attempts"]
                .as_array_mut()
                .expect("attempts is an array")
            {
                remove_partial_count(attempt);
            }
        }
    }
    Ok(Json(data))
}

async fn update(
    headers: HeaderMap,
    Path(id): Path<String>,
    State(state): State<AppState>,
    payload: Payload,
) -> Result<Json<db::AssignmentSummary>> {
    let (pool, user) = authorize_manager_request(&headers, &state).await?;
    Ok(Json(db::update(pool, &user, &id, &parse(payload)?).await?))
}

async fn delete(
    headers: HeaderMap,
    Path(id): Path<String>,
    State(state): State<AppState>,
) -> Result<StatusCode> {
    let (pool, user) = authorize_manager_request(&headers, &state).await?;
    db::delete(pool, &user, &id).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Unlock {
    student_id: i64,
}

async fn unlock(
    headers: HeaderMap,
    Path(id): Path<String>,
    State(state): State<AppState>,
    payload: Payload,
) -> Result<StatusCode> {
    let (pool, user) = authorize_manager_request(&headers, &state).await?;
    let request: Unlock = parse(payload).map_err(|_| NotFound)?;
    db::unlock(pool, &user, &id, request.student_id).await?;
    Ok(StatusCode::NO_CONTENT)
}
