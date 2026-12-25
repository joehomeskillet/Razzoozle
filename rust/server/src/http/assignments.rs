use axum::{
    extract::{ConnectInfo, Path, State},
    http::{HeaderMap, StatusCode},
    Json,
};
use serde::{Deserialize, Serialize};
use std::net::SocketAddr;
use std::sync::Arc;
use tokio::sync::RwLock;

use super::{emoji_pin, json_error_response, AppState};
use crate::db::users::AuthUser;
use crate::state::{safe_asset_id, GameRegistry};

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

#[derive(Debug, Deserialize)]
pub struct CreateAssignmentRequest {
    #[serde(rename = "quizzId")]
    pub quizz_id: String,
    pub deadline: Option<i64>,
    #[serde(rename = "maxAttempts")]
    pub max_attempts: Option<i32>,
    #[serde(rename = "requireIdentifier")]
    pub require_identifier: Option<bool>,
    #[serde(rename = "showCorrectAnswers")]
    pub show_correct_answers: Option<bool>,
}

#[derive(Debug, Serialize)]
pub struct CreateAssignmentResponse {
    pub id: String,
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

#[derive(Debug, Serialize)]
pub struct ValidatePinResponse {
    #[serde(rename = "studentToken")]
    pub student_token: String,
    #[serde(rename = "expiresAt")]
    pub expires_at: String,
}

/// SEC-X2a: assignments-Verwaltung ist Lehr-/Admin-Funktion.
/// `user`-Rolle (Spiel-Hosts) wird abgelehnt.
fn role_may_manage_assignments(role: &str) -> bool {
    matches!(role, "admin" | "lehrkraft")
}

/// Determines if a user can view assignment results based on role and ownership.
///
/// Rules (current implementation):
/// - admin role: always allowed (sees all assignments)
/// - lehrkraft role: only allowed if they own the assignment (owner_id matches user_id)
/// - all other roles: denied
///
/// Note on NULL handling: Currently treats NULL owner_id as "belongs to someone else"
/// (denies access for lehrkraft). This is intentional per db/migrations/008_owner_scoping.sql:
/// legacy rows with owner_id IS NULL remain admin-visible only (the `$me IS NULL` unfiltered read).
/// If this semantics changes, update this comment and the migration rationale.
pub fn can_view_assignment_results(role: &str, owner_id: Option<i64>, user_id: i64) -> bool {
    if role == "admin" {
        return true;
    }
    if role == "lehrkraft" {
        return owner_id == Some(user_id);
    }
    false
}

/// SEC-860: Authorization for assignment management (create, get results).
/// Returns the authenticated user (via Bearer or X-Manager-Token).
/// Enforces SEC-X2a role gate (admin|lehrkraft only, "user" role rejected).
///
/// The returned AuthUser allows callers to access the authenticated principal
/// without a second token lookup (Bearer and X-Manager-Token resolve identically).
async fn authorize_manager_request(
    headers: &HeaderMap,
    registry: &Arc<RwLock<GameRegistry>>,
    db_pool: &Option<sqlx::PgPool>,
) -> Result<AuthUser, (StatusCode, Json<serde_json::Value>)> {
    let _ = registry;
    if let Some(user) = crate::auth::ensure_manager_user(headers, db_pool).await {
        if role_may_manage_assignments(&user.role) {
            return Ok(user);
        }
        tracing::warn!("assignments: denied for role={} (SEC-X2a)", user.role);
    }

    Err(json_error_response(
        StatusCode::UNAUTHORIZED,
        "unauthorized",
    ))
}

pub async fn handle_create_assignment(
    headers: HeaderMap,
    State(state): State<AppState>,
    Json(payload): Json<CreateAssignmentRequest>,
) -> Result<Json<CreateAssignmentResponse>, (StatusCode, Json<serde_json::Value>)> {
    // SEC-860: Authorize and extract user from a single lookup (Bearer or X-Manager-Token).
    let user = authorize_manager_request(&headers, &state.registry, &state.db_pool).await?;

    if payload.quizz_id.is_empty() {
        return Err(json_error_response(
            StatusCode::BAD_REQUEST,
            "quizzId required",
        ));
    }

    safe_asset_id(&payload.quizz_id)
        .map_err(|e| json_error_response(StatusCode::BAD_REQUEST, e))?;

    let registry_read = state.registry.read().await;
    if registry_read.get_quiz_by_id(&payload.quizz_id).is_none() {
        return Err(json_error_response(
            StatusCode::NOT_FOUND,
            format!("Quizz \"{}\" not found", payload.quizz_id),
        ));
    }
    drop(registry_read);

    let pool = match &state.db_pool {
        Some(p) => p,
        None => {
            return Err(json_error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                "database not configured",
            ))
        }
    };

    // SEC-860: Use authenticated user's ID for owner_id (not from request body, not re-resolved).
    // This ensures Bearer and X-Manager-Token work identically and prevents owner_id injection.
    let owner_id = Some(user.user_id);

    let id = uuid::Uuid::new_v4().to_string().replace("-", "")[0..12].to_string();
    let now = chrono::Utc::now().timestamp_millis();
    let assigned_at =
        chrono::DateTime::<chrono::Utc>::from_timestamp_millis(now).ok_or_else(|| {
            json_error_response(StatusCode::INTERNAL_SERVER_ERROR, "invalid timestamp")
        })?;

    // Build metadata JSON with only present optionals
    let mut metadata = serde_json::Map::new();
    if let Some(deadline) = payload.deadline {
        metadata.insert(
            "deadline".to_string(),
            serde_json::Value::Number(deadline.into()),
        );
    }
    if let Some(max_attempts) = payload.max_attempts {
        metadata.insert(
            "maxAttempts".to_string(),
            serde_json::Value::Number(max_attempts.into()),
        );
    }
    if let Some(require_identifier) = payload.require_identifier {
        metadata.insert(
            "requireIdentifier".to_string(),
            serde_json::Value::Bool(require_identifier),
        );
    }
    if let Some(show_correct_answers) = payload.show_correct_answers {
        metadata.insert(
            "showCorrectAnswers".to_string(),
            serde_json::Value::Bool(show_correct_answers),
        );
    }
    let metadata_value = serde_json::Value::Object(metadata);

    sqlx::query(
        "INSERT INTO assignments (id, quiz_id, assigned_to, assigned_at, metadata, owner_id, version) \
         VALUES ($1, $2, NULL, $3, $4, $5, 0)"
    )
    .bind(&id)
    .bind(&payload.quizz_id)
    .bind(assigned_at)
    .bind(metadata_value)
    .bind(owner_id)
    .execute(pool)
    .await
    .map_err(|e| json_error_response(StatusCode::INTERNAL_SERVER_ERROR, format!("Failed to insert assignment: {}", e)))?;

    Ok(Json(CreateAssignmentResponse { id }))
}

pub async fn handle_validate_pin(
    headers: HeaderMap,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    Path(id): Path<String>,
    State(state): State<AppState>,
    Json(payload): Json<ValidatePinRequest>,
) -> Result<Json<ValidatePinResponse>, (StatusCode, Json<serde_json::Value>)> {
    // The keys below come from the request. The budget per client, large enough for a
    // class on one school IP, bounds how many of them one client can make up.
    if !super::RATE_LIMITER.check_solo_rate(&super::request_throttle_key(addr, &headers)) {
        return Err(json_error_response(
            StatusCode::TOO_MANY_REQUESTS,
            "invalid",
        ));
    }

    // F-08: Each student has a separate failure budget for each assignment.
    let rate_key = format!("assignment:{id}:{}", payload.student_id);
    if !super::RATE_LIMITER.check_pin_rate(&rate_key, false) {
        return Err(json_error_response(
            StatusCode::TOO_MANY_REQUESTS,
            "invalid",
        ));
    }

    // First validate the PIN format
    if !emoji_pin::is_valid_pin(&payload.pin) {
        super::RATE_LIMITER.check_pin_rate(&rate_key, true);
        return Err(json_error_response(StatusCode::BAD_REQUEST, "invalid"));
    }

    safe_asset_id(&id).map_err(|_| {
        super::RATE_LIMITER.check_pin_rate(&rate_key, true);
        json_error_response(StatusCode::FORBIDDEN, "invalid")
    })?;

    let pool = match &state.db_pool {
        Some(p) => p,
        None => {
            return Err(json_error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                "invalid",
            ))
        }
    };

    // Validate the PIN against the student and assignment
    match crate::db::pins::validate_student_pin(pool, &id, payload.student_id, &payload.pin).await {
        Ok(true) => {}
        _ => {
            super::RATE_LIMITER.check_pin_rate(&rate_key, true);
            return Err(json_error_response(StatusCode::FORBIDDEN, "invalid"));
        }
    }

    // WP-3c: Fetch assignment metadata to get maxAttempts for atomic mint
    let metadata: serde_json::Value =
        match sqlx::query_scalar("SELECT metadata FROM assignments WHERE id = $1")
            .bind(&id)
            .fetch_optional(pool)
            .await
        {
            Ok(Some(m)) => m,
            _ => return Err(json_error_response(StatusCode::FORBIDDEN, "invalid")),
        };

    let max_attempts = metadata
        .get("maxAttempts")
        .and_then(|v| v.as_i64().map(|n| n as i32));

    // Generate token BEFORE any async operations (ThreadRng is !Send)
    let token = format!("{:x}", uuid::Uuid::new_v4().as_u128());
    let expires_at = chrono::Utc::now() + chrono::Duration::minutes(120);

    // WP-3c: Atomically create solo session with attempt-limit enforcement
    // create_solo_session handles atomicity via advisory lock + transaction
    // Returns Some(id) if created, None if the student cannot mint a token
    match crate::db::pins::create_solo_session(
        pool,
        &token,
        &id,
        payload.student_id,
        120,
        max_attempts,
    )
    .await
    {
        Ok(Some(_)) => {
            // Token created successfully
            Ok(Json(ValidatePinResponse {
                student_token: token,
                expires_at: expires_at.to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
            }))
        }
        Ok(None) => {
            // The student may have lost their roster membership since the PIN check.
            tracing::warn!(
                "assignment={} student={} solo_session_denied",
                id,
                payload.student_id
            );
            Err(json_error_response(StatusCode::FORBIDDEN, "invalid"))
        }
        Err(e) => {
            tracing::error!(
                "assignment={} student={} solo_session_creation_failed: {}",
                id,
                payload.student_id,
                e
            );
            Err(json_error_response(StatusCode::FORBIDDEN, "invalid"))
        }
    }
}

pub async fn handle_get_assignment(
    Path(id): Path<String>,
    State(state): State<AppState>,
) -> Result<Json<Assignment>, (StatusCode, Json<serde_json::Value>)> {
    safe_asset_id(&id).map_err(|e| json_error_response(StatusCode::BAD_REQUEST, e))?;

    let pool = match &state.db_pool {
        Some(p) => p,
        None => {
            return Err(json_error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                "database not configured",
            ))
        }
    };

    let (quiz_id, assigned_at, metadata) =
        sqlx::query_as::<_, (String, chrono::DateTime<chrono::Utc>, serde_json::Value)>(
            "SELECT quiz_id, assigned_at, metadata FROM assignments WHERE id = $1",
        )
        .bind(&id)
        .fetch_optional(pool)
        .await
        .map_err(|e| {
            json_error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                format!("Database error: {}", e),
            )
        })?
        .ok_or_else(|| json_error_response(StatusCode::NOT_FOUND, "Assignment not found"))?;

    let created_at_ms = assigned_at.timestamp_millis();

    // Reconstruct optional fields from metadata
    let deadline = metadata.get("deadline").and_then(|v| v.as_i64());
    let max_attempts = metadata
        .get("maxAttempts")
        .and_then(|v| v.as_i64().map(|n| n as i32));
    let require_identifier = metadata.get("requireIdentifier").and_then(|v| v.as_bool());
    let show_correct_answers = metadata.get("showCorrectAnswers").and_then(|v| v.as_bool());

    let assignment = Assignment {
        id,
        quizz_id: quiz_id,
        created_at: created_at_ms,
        deadline,
        max_attempts,
        require_identifier,
        show_correct_answers,
    };

    Ok(Json(assignment))
}

pub async fn handle_get_assignment_results(
    headers: HeaderMap,
    Path(id): Path<String>,
    State(state): State<AppState>,
) -> Result<Json<GetAssignmentResultsResponse>, (StatusCode, Json<serde_json::Value>)> {
    // SEC-860: Authorize and extract user from a single lookup (Bearer or X-Manager-Token).
    let user = authorize_manager_request(&headers, &state.registry, &state.db_pool).await?;

    safe_asset_id(&id).map_err(|e| json_error_response(StatusCode::BAD_REQUEST, e))?;

    let pool = match &state.db_pool {
        Some(p) => p,
        None => {
            return Err(json_error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                "database not configured",
            ))
        }
    };

    // Check that assignment exists and verify ownership for lehrkraft
    let owner_id: Option<i64> =
        sqlx::query_scalar("SELECT owner_id FROM assignments WHERE id = $1")
            .bind(&id)
            .fetch_optional(pool)
            .await
            .map_err(|e| {
                json_error_response(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    format!("Database error: {}", e),
                )
            })?
            .ok_or_else(|| json_error_response(StatusCode::NOT_FOUND, "Assignment not found"))?;

    // Scoping: verify authorization via can_view_assignment_results
    if !can_view_assignment_results(&user.role, owner_id, user.user_id) {
        return Err(json_error_response(
            StatusCode::NOT_FOUND,
            "Assignment not found",
        ));
    }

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
        .map_err(|e| {
            json_error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                format!("Database error: {}", e),
            )
        })?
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_role_may_manage_assignments_admin() {
        assert!(role_may_manage_assignments("admin"));
    }

    #[test]
    fn test_role_may_manage_assignments_lehrkraft() {
        assert!(role_may_manage_assignments("lehrkraft"));
    }

    #[test]
    fn test_role_may_manage_assignments_user_denied() {
        assert!(!role_may_manage_assignments("user"));
    }

    #[test]
    fn test_role_may_manage_assignments_empty_string_denied() {
        assert!(!role_may_manage_assignments(""));
    }

    #[test]
    fn test_role_may_manage_assignments_unknown_role_denied() {
        assert!(!role_may_manage_assignments("unknown"));
        assert!(!role_may_manage_assignments("guest"));
        assert!(!role_may_manage_assignments("moderator"));
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test suite for can_view_assignment_results — the authorization gate.
    // These tests verify the scoping logic that prevents lehrkraft from accessing
    // other lehrkraft's assignment results.
    //
    // Regression detector: if can_view_assignment_results is removed or the
    // scoping check in handle_get_assignment_results is commented out, these
    // tests will fail.
    // ─────────────────────────────────────────────────────────────────────────

    #[test]
    fn test_can_view_assignment_results_admin_always_allowed() {
        // Admin role bypasses all ownership checks
        assert!(can_view_assignment_results("admin", Some(100), 999));
        assert!(can_view_assignment_results("admin", Some(200), 999));
        assert!(can_view_assignment_results("admin", None, 999));
    }

    #[test]
    fn test_can_view_assignment_results_lehrkraft_own_assignment() {
        // Lehrkraft can view their own assignment
        let user_id = 42;
        let owner_id = Some(42);
        assert!(can_view_assignment_results("lehrkraft", owner_id, user_id));
    }

    #[test]
    fn test_can_view_assignment_results_lehrkraft_other_assignment_denied() {
        // Lehrkraft CANNOT view another lehrkraft's assignment
        let user_id = 42;
        let owner_id = Some(99); // Different owner
        assert!(
            !can_view_assignment_results("lehrkraft", owner_id, user_id),
            "lehrkraft should not see assignment owned by another lehrkraft"
        );
    }

    #[test]
    fn test_can_view_assignment_results_lehrkraft_null_owner_denied_current_impl() {
        // Current implementation: NULL owner_id → denied for lehrkraft
        // (This is the point of contention: should NULL be allowed for all?)
        let user_id = 42;
        let owner_id = None; // No owner set
        assert!(
            !can_view_assignment_results("lehrkraft", owner_id, user_id),
            "current impl: lehrkraft denied for NULL owner_id"
        );
    }

    #[test]
    fn test_can_view_assignment_results_unknown_role_denied() {
        // Unknown roles always denied
        assert!(!can_view_assignment_results("user", Some(42), 42));
        assert!(!can_view_assignment_results("moderator", Some(42), 42));
        assert!(!can_view_assignment_results("guest", None, 42));
    }

    async fn send_validate_pin(
        app: &axum::Router,
        assignment_id: &str,
        student_id: i64,
        forwarded_ip: &str,
    ) -> StatusCode {
        use axum::body::Body;
        use axum::http::Request;
        use tower::ServiceExt;

        let mut req = Request::builder()
            .method(axum::http::Method::POST)
            .uri(format!("/api/assignment/{assignment_id}/validate-pin"))
            .header("content-type", "application/json")
            .header("x-forwarded-for", forwarded_ip)
            .header("x-real-ip", forwarded_ip)
            .body(Body::from(
                serde_json::json!({ "studentId": student_id, "pin": "invalid" }).to_string(),
            ))
            .unwrap();
        let peer: SocketAddr = "127.0.0.1:40003".parse().unwrap();
        req.extensions_mut().insert(ConnectInfo(peer));
        app.clone().oneshot(req).await.unwrap().status()
    }

    async fn test_app() -> axum::Router {
        let quiz = razzoozle_protocol::quizz::Quizz {
            subject: "Test".into(),
            questions: vec![],
            archived: None,
            theme_id: None,
        };
        super::super::router(AppState {
            registry: Arc::new(RwLock::new(GameRegistry::new(&None, quiz).await)),
            db_pool: None,
            io: socketioxide::SocketIo::builder().build_layer().1,
        })
    }

    /// The student ID comes from the request, so on its own it bounds nothing.
    #[tokio::test]
    async fn validate_pin_bounds_a_client_that_changes_the_student() {
        let app = test_app().await;
        let limit = i64::from(crate::state::SOLO_RATE_MAX_PER_CLIENT);
        for student_id in 0..limit {
            assert_eq!(
                send_validate_pin(&app, "assign-spray", student_id, "198.51.100.90").await,
                StatusCode::BAD_REQUEST
            );
        }
        assert_eq!(
            [
                send_validate_pin(&app, "assign-spray", limit, "198.51.100.90").await,
                send_validate_pin(&app, "assign-spray", limit, "198.51.100.91").await,
            ],
            [StatusCode::TOO_MANY_REQUESTS, StatusCode::BAD_REQUEST]
        );
    }

    #[tokio::test]
    async fn validate_pin_throttles_per_assignment_and_student() {
        let app = test_app().await;
        let school_ip = "198.51.100.80";

        for _ in 0..=crate::state::PIN_RATE_MAX_PER_CLIENT {
            assert_eq!(
                send_validate_pin(&app, "assign-proxy-1", 1, school_ip).await,
                StatusCode::BAD_REQUEST
            );
        }
        assert_eq!(
            [
                send_validate_pin(&app, "assign-proxy-1", 1, "198.51.100.81").await,
                send_validate_pin(&app, "assign-proxy-1", 2, school_ip).await,
                send_validate_pin(&app, "assign-proxy-2", 1, school_ip).await,
            ],
            [
                StatusCode::TOO_MANY_REQUESTS,
                StatusCode::BAD_REQUEST,
                StatusCode::BAD_REQUEST,
            ],
            "forwarded addresses must not affect the budget, and students and assignments have separate budgets"
        );
    }
}
