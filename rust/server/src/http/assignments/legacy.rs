//! Direct callers in tests_solo_score.rs and solo.rs still exercise the 8.2 API.
//! Remove with those tests in S3. None of these functions are registered on the router.

use super::*;
use serde::Serialize;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Assignment {
    pub id: String,
    #[serde(rename = "quizzId")]
    pub quizz_id: String,
    #[serde(rename = "createdAt")]
    pub created_at: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub deadline: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none", rename = "maxAttempts")]
    pub max_attempts: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none", rename = "requireIdentifier")]
    pub require_identifier: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none", rename = "showCorrectAnswers")]
    pub show_correct_answers: Option<bool>,
}

#[derive(Debug, Serialize)]
pub struct GetAssignmentResultsResponse {
    pub results: Vec<serde_json::Value>,
}

#[derive(Debug, Deserialize)]
pub struct ValidatePinRequest {
    #[serde(rename = "studentId")]
    pub student_id: i64,
    pub pin: String,
}

pub async fn handle_validate_pin(
    _: HeaderMap,
    _: ConnectInfo<SocketAddr>,
    Path(id): Path<String>,
    State(state): State<AppState>,
    Json(payload): Json<ValidatePinRequest>,
) -> std::result::Result<(), (StatusCode, Json<Value>)> {
    let invalid = || json_error_response(StatusCode::FORBIDDEN, "invalid");
    let pool = state.db_pool.as_ref().ok_or_else(invalid)?;
    match crate::db::pins::validate_student_pin(pool, &id, payload.student_id, &payload.pin).await {
        Ok(true) => Ok(()),
        _ => Err(invalid()),
    }
}

pub async fn handle_get_assignment_results(
    headers: HeaderMap,
    Path(id): Path<String>,
    State(state): State<AppState>,
) -> Result<Json<GetAssignmentResultsResponse>> {
    let (pool, user) = authorize_manager_request(&headers, &state).await?;
    let owner_id: Option<i64> = sqlx::query_scalar(
        "SELECT owner_id FROM assignments WHERE id = $1 AND ($2 OR owner_id = $3)",
    )
    .bind(&id)
    .bind(user.role == "admin")
    .bind(user.user_id)
    .fetch_optional(pool)
    .await
    .map_err(|_| internal())?
    .ok_or(NotFound)?;

    // Fetch solo_results for this assignment. playerName is freely chosen; the
    // verified student comes from the token session named in the result id
    // (see store_solo_result) and is only shown here, never in the leaderboard.
    #[allow(clippy::type_complexity)]
    let results: Vec<(
        String,
        i32,
        chrono::DateTime<chrono::Utc>,
        Option<String>,
        Option<i64>,
        Option<String>,
    )> = {
        use crate::db::pins::{SOLO_RESULT_SESSION_MATCH, STUDENT_IN_ASSIGNMENT_SCOPE};
        sqlx::query_as(&format!(
            "SELECT r.player_name, r.score, r.answered_at, r.assignment_id, st.id, st.display_name
             FROM solo_results r JOIN assignments a ON a.id = r.assignment_id
             LEFT JOIN solo_sessions s ON {SOLO_RESULT_SESSION_MATCH}
             LEFT JOIN students st ON st.id = s.student_id AND {STUDENT_IN_ASSIGNMENT_SCOPE}
             WHERE r.assignment_id = $1 AND a.owner_id IS NOT DISTINCT FROM $2"
        ))
        .bind(&id)
        .bind(owner_id)
        .fetch_all(pool)
        .await
        .map_err(|_| internal())?
    };

    // Convert to entry JSON format
    let results = results
        .into_iter()
        .map(
            |(player_name, score, answered_at, assignment_id, student_id, student_name)| {
                let mut entry = serde_json::json!({
                    "playerName": player_name,
                    "score": score,
                    "answeredAt": answered_at.to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
                });
                if let Some(aid) = assignment_id {
                    entry["assignmentId"] = serde_json::Value::String(aid);
                }
                if let (Some(id), Some(name)) = (student_id, student_name) {
                    entry["studentId"] = id.into();
                    entry["studentName"] = name.into();
                }
                entry
            },
        )
        .collect();

    Ok(Json(GetAssignmentResultsResponse { results }))
}
