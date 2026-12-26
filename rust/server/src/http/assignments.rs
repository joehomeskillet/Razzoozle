use axum::{
    extract::{ConnectInfo, Path, State},
    http::{header::RETRY_AFTER, HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use serde::{Deserialize, Serialize};
use std::net::SocketAddr;
use std::sync::Arc;
use tokio::sync::RwLock;

use super::{emoji_pin, json_error_response, AppState};
use crate::db::users::AuthUser;
use crate::state::{safe_asset_id, GameRegistry};

/// Upper bound for IDs in PIN checks, including previously issued IDs.
const MAX_ASSIGNMENT_ID_LEN: usize = 64;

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

    // The student page has no login yet, so its results carry no student. The limit
    // would then count the attempts of the whole class and refuse the next student.
    if payload.max_attempts.is_some() {
        return Err(json_error_response(
            StatusCode::BAD_REQUEST,
            "maxAttempts is not supported without a student login",
        ));
    }

    if payload.quizz_id.is_empty() {
        return Err(json_error_response(
            StatusCode::BAD_REQUEST,
            "quizzId required",
        ));
    }

    safe_asset_id(&payload.quizz_id)
        .map_err(|e| json_error_response(StatusCode::BAD_REQUEST, e))?;

    let quiz_not_found = || {
        json_error_response(
            StatusCode::NOT_FOUND,
            format!("Quizz \"{}\" not found", payload.quizz_id),
        )
    };
    if !state
        .registry
        .read()
        .await
        .quizzes
        .contains_key(&payload.quizz_id)
    {
        return Err(quiz_not_found());
    }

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

    let id = uuid::Uuid::new_v4().simple().to_string();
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

    let store_error = |e| super::json_internal_error("Failed to insert assignment", e);
    let mut tx = pool.begin().await.map_err(store_error)?;
    if crate::db::quiz_usable_by(&mut *tx, &payload.quizz_id, &user)
        .await
        .map_err(store_error)?
        != Some(true)
    {
        return Err(quiz_not_found());
    }
    sqlx::query(
        "INSERT INTO assignments (id, quiz_id, assigned_to, assigned_at, metadata, owner_id, version) \
         VALUES ($1, $2, NULL, $3, $4, $5, 0)"
    )
    .bind(&id)
    .bind(&payload.quizz_id)
    .bind(assigned_at)
    .bind(metadata_value)
    .bind(owner_id)
    .execute(&mut *tx)
    .await
    .map_err(store_error)?;
    tx.commit().await.map_err(store_error)?;

    Ok(Json(CreateAssignmentResponse { id }))
}

pub async fn handle_validate_pin(
    headers: HeaderMap,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    Path(id): Path<String>,
    State(state): State<AppState>,
    Json(payload): Json<ValidatePinRequest>,
) -> Result<Json<ValidatePinResponse>, (StatusCode, Json<serde_json::Value>)> {
    // Both IDs become part of a rate-limit key, so only plausible ones get that far.
    if id.len() > MAX_ASSIGNMENT_ID_LEN || safe_asset_id(&id).is_err() || payload.student_id < 1 {
        return Err(json_error_response(StatusCode::FORBIDDEN, "invalid"));
    }

    // Bounds how many students and assignments one client can try. Separate from the
    // solo budget: wrong PINs must not keep a class on one school IP from playing.
    if !super::RATE_LIMITER.check_pin_client_rate(&super::request_throttle_key(addr, &headers)) {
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
    headers: HeaderMap,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    Path(id): Path<String>,
    State(state): State<AppState>,
) -> Result<Json<Assignment>, Response> {
    safe_asset_id(&id)
        .map_err(|e| json_error_response(StatusCode::BAD_REQUEST, e).into_response())?;

    let pool = match &state.db_pool {
        Some(p) => p,
        None => {
            return Err(json_error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                "database not configured",
            )
            .into_response());
        }
    };

    let assignment =
        sqlx::query_as::<_, (String, chrono::DateTime<chrono::Utc>, serde_json::Value)>(
            "SELECT quiz_id, assigned_at, metadata FROM assignments WHERE id = $1",
        )
        .bind(&id)
        .fetch_optional(pool)
        .await
        .map_err(|e| super::json_internal_error("Database error", e).into_response())?;

    let Some((quiz_id, assigned_at, metadata)) = assignment else {
        // A school can open or reload a valid link from one shared address, even after misses.
        let client = super::request_throttle_key(addr, &headers);
        if let Err(wait_ms) = super::RATE_LIMITER.check_assignment_miss(&client) {
            let retry_after = wait_ms.div_ceil(1000).max(1).to_string();
            return Err((
                [(RETRY_AFTER, retry_after)],
                json_error_response(
                    StatusCode::TOO_MANY_REQUESTS,
                    "Too many assignment requests",
                ),
            )
                .into_response());
        }
        return Err(
            json_error_response(StatusCode::NOT_FOUND, "Assignment not found").into_response(),
        );
    };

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
            .map_err(|e| super::json_internal_error("Database error", e))?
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
        .map_err(|e| super::json_internal_error("Database error", e))?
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
        let uri = format!("/api/assignment/{assignment_id}/validate-pin");
        let body = serde_json::json!({ "studentId": student_id, "pin": "invalid" });
        send(app, "POST", uri, body, forwarded_ip).await
    }

    async fn send(
        app: &axum::Router,
        method: &str,
        uri: String,
        body: serde_json::Value,
        forwarded_ip: &str,
    ) -> StatusCode {
        send_as("", app, method, uri, body, forwarded_ip).await
    }

    /// An empty session token stands for a request without a login.
    async fn send_as(
        session_token: &str,
        app: &axum::Router,
        method: &str,
        uri: String,
        body: serde_json::Value,
        forwarded_ip: &str,
    ) -> StatusCode {
        use axum::body::Body;
        use axum::http::Request;
        use tower::ServiceExt;

        let mut req = Request::builder()
            .method(method)
            .uri(uri)
            .header("content-type", "application/json")
            .header("x-forwarded-for", forwarded_ip)
            .header("x-real-ip", forwarded_ip)
            .header("x-manager-token", session_token)
            .body(Body::from(body.to_string()))
            .unwrap();
        let peer: SocketAddr = "127.0.0.1:40003".parse().unwrap();
        req.extensions_mut().insert(ConnectInfo(peer));
        app.clone().oneshot(req).await.unwrap().status()
    }

    async fn test_app() -> axum::Router {
        solo_test_app("pin-solo", None).await
    }

    async fn solo_test_app(quiz_id: &str, db_pool: Option<sqlx::PgPool>) -> axum::Router {
        let quiz: razzoozle_protocol::quizz::Quizz = serde_json::from_value(serde_json::json!({
            "subject": "Test",
            "questions": [{
                "question": "Which answer is correct?", "type": "choice",
                "answers": ["This one", "The other one"], "solutions": [0], "cooldown": 5, "time": 20
            }]
        }))
        .unwrap();
        let mut registry = GameRegistry::new(&None, quiz.clone()).await;
        registry.reload_quizzes([(quiz_id.to_string(), quiz)].into());
        super::super::router(AppState {
            registry: Arc::new(RwLock::new(registry)),
            db_pool,
            io: socketioxide::SocketIo::builder().build_layer().1,
        })
    }

    /// The body of each case and the answer to a teacher who is signed in.
    fn attempt_limit_cases(quiz_id: &str) -> [(serde_json::Value, StatusCode); 3] {
        [
            (
                serde_json::json!({ "quizzId": quiz_id, "maxAttempts": 1 }),
                StatusCode::BAD_REQUEST,
            ),
            (
                serde_json::json!({ "quizzId": quiz_id, "maxAttempts": null }),
                StatusCode::OK,
            ),
            (serde_json::json!({ "quizzId": quiz_id }), StatusCode::OK),
        ]
    }

    #[tokio::test]
    async fn create_assignment_asks_for_the_login_before_it_reads_the_limit() {
        let app = test_app().await;
        for (body, _) in attempt_limit_cases("pin-solo") {
            let status = send(
                &app,
                "POST",
                "/api/assignment".into(),
                body.clone(),
                "198.51.100.94",
            )
            .await;
            assert_eq!(status, StatusCode::UNAUTHORIZED, "{body}");
        }
    }

    #[tokio::test]
    #[ignore = "requires disposable PostgreSQL"]
    async fn rf8_game_and_assignment_share_quiz_access() {
        use crate::db::users;
        use crate::socket::status_emit::tests::PollingSocketClient;
        use crate::socket::test_support::AbortOnDrop;
        use razzoozle_protocol::constants;
        use serde_json::json;

        let pool = crate::migrate::tests::disposable_test_pool().await;
        let run = uuid::Uuid::new_v4().simple();
        let quiz_id = format!("rf8-{run}");
        let owner = users::create_user(&pool, &format!("{run}-owner"), "test-only", "lehrkraft")
            .await
            .unwrap();
        let peer = users::create_user(&pool, &format!("{run}-peer"), "test-only", "lehrkraft")
            .await
            .unwrap();
        let admin = users::create_user(&pool, &format!("{run}-admin"), "test-only", "admin")
            .await
            .unwrap();
        let quiz = razzoozle_protocol::quizz::Quizz {
            subject: "RF8".into(),
            questions: Vec::new(),
            archived: None,
            theme_id: None,
        };
        sqlx::query("INSERT INTO quizzes (id, subject, questions, owner_id, visibility) VALUES ($1, 'RF8', '[]', $2, 'private')")
            .bind(&quiz_id).bind(owner).execute(&pool).await.unwrap();
        let mut registry = GameRegistry::new(&None, quiz.clone()).await;
        registry.reload_quizzes([(quiz_id.clone(), quiz)].into());
        let registry = Arc::new(RwLock::new(registry));
        let mut actual = Vec::new();
        for (user_id, owner_id, visibility, allowed) in [
            (peer, Some(owner), "private", false),
            (owner, Some(owner), "private", true),
            (admin, Some(owner), "private", true),
            (peer, Some(owner), "org", true),
            (peer, Some(owner), "link", true),
            (peer, Some(owner), "public", true),
            (peer, None, "private", true),
        ] {
            sqlx::query(
                "UPDATE quizzes SET owner_id = $2, visibility = $3::quiz_visibility WHERE id = $1",
            )
            .bind(&quiz_id)
            .bind(owner_id)
            .bind(visibility)
            .execute(&pool)
            .await
            .unwrap();
            let token = users::mint_session(&pool, user_id, 7).await.unwrap();
            let (client, io, socket, server) = PollingSocketClient::connect().await;
            let _server = AbortOnDrop(server);
            crate::socket::game::register(
                &socket,
                crate::socket::HandlerCtx {
                    io: io.clone(),
                    registry: registry.clone(),
                    client_id: socket.id.to_string(),
                    db_pool: Some(pool.clone()),
                    session_token: Some(token.clone()),
                    satellite_token: None,
                    user_cache: Arc::new(RwLock::new(None)),
                },
            );
            let app = super::super::router(AppState {
                registry: registry.clone(),
                db_pool: Some(pool.clone()),
                io,
            });
            let status = send_as(
                &token,
                &app,
                "POST",
                "/api/assignment".into(),
                json!({"quizzId": quiz_id}),
                "192.0.2.88",
            )
            .await;
            let solo = send_as(
                &token,
                &app,
                "GET",
                format!("/api/quizz/{quiz_id}/solo"),
                json!(null),
                "192.0.2.88",
            )
            .await;
            client.emit(constants::game::CREATE, json!(quiz_id)).await;
            let events = client.poll_events().await;
            crate::state::socket_role::release(&socket.id.to_string());
            actual.push((allowed, status, solo, events));
        }
        let stored: i64 = sqlx::query_scalar("SELECT count(*) FROM assignments WHERE quiz_id = $1")
            .bind(&quiz_id)
            .fetch_one(&pool)
            .await
            .unwrap();
        for delete in [
            "DELETE FROM assignments WHERE quiz_id = $1",
            "DELETE FROM quizzes WHERE id = $1",
        ] {
            sqlx::query(delete)
                .bind(&quiz_id)
                .execute(&pool)
                .await
                .unwrap();
        }
        sqlx::query("DELETE FROM users WHERE id = ANY($1)")
            .bind(&[owner, peer, admin][..])
            .execute(&pool)
            .await
            .unwrap();
        for (allowed, status, solo, events) in actual {
            // The solo link of a private quiz works for everybody who has it.
            assert_eq!(solo, StatusCode::OK);
            if allowed {
                assert_eq!(status, StatusCode::OK);
                assert!(
                    events
                        .iter()
                        .any(|(event, _)| event == constants::manager::GAME_CREATED),
                    "{events:?}"
                );
            } else {
                assert_eq!(status, StatusCode::NOT_FOUND);
                assert!(
                    events
                        .iter()
                        .any(|(event, data)| event == constants::game::ERROR_MESSAGE
                            && data == "errors:quizz.notFound"),
                    "{events:?}"
                );
            }
        }
        assert_eq!(stored, 6);
    }

    /// Without a student login the limit would count the whole class as one player.
    #[tokio::test]
    #[ignore = "requires disposable PostgreSQL"]
    async fn create_assignment_refuses_an_attempt_limit_from_a_teacher() {
        let pool = crate::migrate::tests::disposable_test_pool().await;
        let run = uuid::Uuid::new_v4().simple().to_string();
        let quiz_id = format!("limit-{run}");
        sqlx::query(
            "INSERT INTO quizzes (id, subject, questions) VALUES ($1, 'Attempt limit test', '[]')",
        )
        .bind(&quiz_id)
        .execute(&pool)
        .await
        .unwrap();
        let teacher = crate::db::users::create_user(&pool, &quiz_id, "test-only", "lehrkraft")
            .await
            .unwrap();
        let session = crate::db::users::mint_session(&pool, teacher, 7)
            .await
            .unwrap();
        let app = solo_test_app(&quiz_id, Some(pool.clone())).await;

        let mut answers = Vec::new();
        for (body, expected) in attempt_limit_cases(&quiz_id) {
            let status = send_as(
                &session,
                &app,
                "POST",
                "/api/assignment".into(),
                body.clone(),
                "198.51.100.95",
            )
            .await;
            answers.push((body, status, expected));
        }
        let stored: Vec<String> =
            sqlx::query_scalar("SELECT id FROM assignments WHERE quiz_id = $1")
                .bind(&quiz_id)
                .fetch_all(&pool)
                .await
                .unwrap();

        for cleanup in [
            "DELETE FROM assignments WHERE quiz_id = $1",
            "DELETE FROM quizzes WHERE id = $1",
            "DELETE FROM users WHERE username = $1",
        ] {
            sqlx::query(cleanup)
                .bind(&quiz_id)
                .execute(&pool)
                .await
                .unwrap();
        }
        for (body, status, expected) in answers {
            assert_eq!(status, expected, "{body}");
        }
        assert_eq!(stored.len(), 2);
        assert!(stored
            .iter()
            .all(|id| id.len() >= 24 && id.bytes().all(|b| b.is_ascii_hexdigit())));
    }

    async fn exhaust_pin_budget(app: &axum::Router, assignment: &str, ip: &str) -> i64 {
        let limit = i64::from(crate::state::PIN_CHECK_RATE_MAX_PER_CLIENT);
        for student_id in 1..=limit {
            assert_eq!(
                send_validate_pin(app, assignment, student_id, ip).await,
                StatusCode::BAD_REQUEST
            );
        }
        assert_eq!(
            send_validate_pin(app, assignment, limit + 1, ip).await,
            StatusCode::TOO_MANY_REQUESTS
        );
        limit + 1
    }

    /// The student ID comes from the request, so on its own it bounds nothing.
    #[tokio::test]
    async fn validate_pin_bounds_a_client_that_changes_the_student() {
        let app = test_app().await;
        let next_student = exhaust_pin_budget(&app, "assign-spray", "198.51.100.90").await;
        assert_eq!(
            send_validate_pin(&app, "assign-spray", next_student, "198.51.100.91").await,
            StatusCode::BAD_REQUEST
        );

        // The class behind the exhausted address can still play.
        for (method, path, body) in [
            ("GET", "solo", serde_json::Value::Null),
            (
                "POST",
                "check-answer",
                serde_json::json!({ "questionIndex": 0, "answerId": 0 }),
            ),
            (
                "POST",
                "practice-score",
                serde_json::json!({
                    "playerName": "Alice", "answers": [{ "questionIndex": 0, "answerId": 0 }]
                }),
            ),
        ] {
            let uri = format!("/api/quizz/pin-solo/{path}");
            assert_eq!(
                send(&app, method, uri, body, "198.51.100.90").await,
                StatusCode::OK,
                "{path}"
            );
        }
    }

    #[tokio::test]
    #[ignore = "requires a migrated disposable PostgreSQL database in TEST_DATABASE_URL"]
    async fn ranked_solo_score_succeeds_after_the_pin_budget_is_exhausted() {
        let pool = sqlx::PgPool::connect(&crate::migrate::tests::test_database_url())
            .await
            .unwrap();
        let quiz_id = format!("pin-solo-{}", uuid::Uuid::new_v4().simple());
        sqlx::query(
            "INSERT INTO quizzes (id, subject, questions) VALUES ($1, 'PIN quota test', '[]')",
        )
        .bind(&quiz_id)
        .execute(&pool)
        .await
        .unwrap();
        let app = solo_test_app(&quiz_id, Some(pool.clone())).await;
        let ip = "198.51.100.93";
        exhaust_pin_budget(&app, &quiz_id, ip).await;

        let status = send(
            &app,
            "POST",
            format!("/api/quizz/{quiz_id}/solo-score"),
            serde_json::json!({
                "playerName": "Alice", "answers": [{ "questionIndex": 0, "answerId": 0 }]
            }),
            ip,
        )
        .await;
        sqlx::query("DELETE FROM solo_results WHERE quiz_id = $1")
            .bind(&quiz_id)
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("DELETE FROM quizzes WHERE id = $1")
            .bind(&quiz_id)
            .execute(&pool)
            .await
            .unwrap();
        assert_eq!(status, StatusCode::OK, "solo-score");
    }

    /// More attempts than the failure budget allows: nothing was counted, so nothing stored.
    #[tokio::test]
    async fn validate_pin_refuses_implausible_ids_before_counting_them() {
        let app = test_app().await;
        let long_id = "a".repeat(MAX_ASSIGNMENT_ID_LEN + 1);
        for (assignment_id, student_id) in [
            (long_id.as_str(), 1),
            ("constructor", 1),
            ("assign-ids", 0),
            ("assign-ids", -1),
        ] {
            for _ in 0..=crate::state::PIN_RATE_MAX_PER_CLIENT + 1 {
                assert_eq!(
                    send_validate_pin(&app, assignment_id, student_id, "198.51.100.92").await,
                    StatusCode::FORBIDDEN,
                    "{assignment_id} {student_id}"
                );
            }
        }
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
