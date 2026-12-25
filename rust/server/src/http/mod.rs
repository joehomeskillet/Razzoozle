mod achievements;
pub mod assets;
mod assignments;
mod client_events;
pub mod emoji_pin;
mod health_test;
mod login;
pub mod logs;
mod metrics;
mod observability;
mod plugins;
mod result_og;
mod security_headers;
pub mod skeleton;
pub mod solo;
mod static_files;
mod submit;
pub(crate) use submit::submitted_by_rejected;
mod templates;
#[cfg(test)]
mod tests_login_sessions;
#[cfg(test)]
mod tests_solo_score;
mod users;

use axum::{
    extract::{Request, State},
    http::{HeaderMap, StatusCode},
    routing::{delete, get, post},
    Json, Router,
};
use lazy_static::lazy_static;
use serde_json::json;
use std::sync::Arc;
use tokio::sync::RwLock;

use crate::state::{GameRegistry, RateLimiter};

// ── Shared HTTP state ────────────────────────────────────────────────────────
//
// AppState bundles everything the HTTP layer needs WITHOUT stuffing it into
// GameRegistry: the registry itself (games/quizzes/auth), an optional PgPool
// for DB-backed routes (/api/achievements), and the SocketIo handle so future
// routes (skeleton import, Wave gamma) can broadcast directly via state.io.
// DB queries never take the registry lock.

#[derive(Clone)]
pub struct AppState {
    pub registry: Arc<RwLock<GameRegistry>>,
    pub db_pool: Option<sqlx::PgPool>,
    pub io: socketioxide::SocketIo,
}

// Bridge so handlers still extracting State<Arc<RwLock<GameRegistry>>>
// (assignments.rs) keep working unchanged against the AppState router.
impl axum::extract::FromRef<AppState> for Arc<RwLock<GameRegistry>> {
    fn from_ref(state: &AppState) -> Self {
        Arc::clone(&state.registry)
    }
}

// Bridge so login handler can extract State<Option<PgPool>>
impl axum::extract::FromRef<AppState> for Option<sqlx::PgPool> {
    fn from_ref(state: &AppState) -> Self {
        state.db_pool.clone()
    }
}

#[derive(Debug, serde::Serialize)]
struct HealthResponse {
    status: String,
    ts: String,
}

#[derive(Debug, serde::Serialize)]
struct LivenessResponse {
    status: String,
    timestamp: String,
}

#[derive(Debug, serde::Serialize)]
struct ReadinessResponse {
    status: String,
    timestamp: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    db: Option<String>,
    /// Deploy identity for the live-probe (P02, #962 blocker 5): the git SHA
    /// the running binary was built from. "unknown" is a fail-closed signal
    /// (NO_DEPLOY_SHA) meaning the image was built without RAZZOOZLE_BUILD_SHA
    /// set — not a success value.
    build_sha: String,
}

// ── HTTP helpers (auth, error formatting, dev-gating) ──────────────────────

pub(crate) fn json_error_response(
    status: StatusCode,
    msg: impl Into<String>,
) -> (StatusCode, Json<serde_json::Value>) {
    (status, Json(json!({"error": msg.into()})))
}

fn internal_error(message: &str, error: impl std::fmt::Display) -> (StatusCode, String) {
    tracing::warn!(%error, "{message}");
    (StatusCode::INTERNAL_SERVER_ERROR, message.to_string())
}

fn json_internal_error(
    message: &str,
    error: impl std::fmt::Display,
) -> (StatusCode, Json<serde_json::Value>) {
    let (status, message) = internal_error(message, error);
    json_error_response(status, message)
}

pub(crate) fn is_dev_mode() -> bool {
    std::env::var("RAZZOOLE_DEV").ok() == Some("1".to_string())
}

/// Git SHA the running binary was built from, set at container build time
/// via the RAZZOOZLE_BUILD_SHA env var (see rust/Dockerfile). "unknown" if
/// unset — the fail-closed signal a deploy-identity probe must treat as
/// NO_DEPLOY_SHA, never as a passing value.
pub(crate) fn build_sha() -> String {
    std::env::var("RAZZOOZLE_BUILD_SHA").unwrap_or_else(|_| "unknown".to_string())
}

pub(crate) fn dev_api_key() -> Option<String> {
    match crate::config::resolve_secret("DEV_API_KEY") {
        Ok(val) => val,
        Err(crate::config::SecretError::Conflict(v)) => {
            panic!("Configuration error: {} and {}_FILE both set", v, v);
        }
        Err(_) => None,
    }
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

/// Admin-only variant of the manager check, for privileged HTTP routes
/// (plugin import/export) that the socket layer gates with `ensure_admin`. The
/// `x-manager-token` (session token) must resolve to a user whose role is "admin";
/// a plain authenticated manager (role "user") is rejected. Closes the HTTP
/// privilege-escalation path around the admin-gated socket plugin handlers.
///
/// w2-7: delegates to the centralized `crate::auth::ensure_admin` (was
/// previously duplicated verbatim here, in `http::assignments`, and in
/// `http::skeleton`).
pub async fn authorize_admin_request(headers: &HeaderMap, db_pool: &Option<sqlx::PgPool>) -> bool {
    crate::auth::ensure_admin(headers, db_pool).await
}

/// Dev-route auth for `/metrics` (and similar): fail-closed on missing
/// `DEV_API_KEY`. When the key is set, require constant-time match on
/// `X-Manager-Token`. Registry is accepted for call-site parity with the
/// manager check (not used for session lookup here).
/// Dev-route auth for `/metrics` (and similar): fail-closed on missing
/// `DEV_API_KEY`. When the key is set, require constant-time match on
/// `Authorization: Bearer <key>` or `X-Manager-Token`. Registry is accepted
/// for call-site parity with the manager check (not used for session
/// lookup here).
pub async fn authorize_dev_request(
    headers: &HeaderMap,
    _registry: Arc<RwLock<GameRegistry>>,
) -> bool {
    let Some(key) = dev_api_key().filter(|k| !k.is_empty()) else {
        // No key configured → reject (fail closed; never serve metrics open).
        return false;
    };

    // Check Authorization: Bearer header first
    if let Some(auth_header) = headers.get("authorization") {
        if let Ok(auth_str) = auth_header.to_str() {
            if let Some(token) = auth_str.strip_prefix("Bearer ") {
                return constant_time_eq(token.as_bytes(), key.as_bytes());
            }
        }
    }

    // Fallback to X-Manager-Token header for backward compatibility
    let token = headers
        .get("x-manager-token")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    if token.is_empty() {
        return false;
    }
    constant_time_eq(token.as_bytes(), key.as_bytes())
}

// ── HTTP handlers ────────────────────────────────────────────────────────────

lazy_static! {
    pub static ref RATE_LIMITER: RateLimiter = RateLimiter::new();
}

/// Liveness probe: process is running and HTTP is serving.
/// No dependency checks (DB not required).
/// Returns 200 on success, 5xx only for internal process problems.
pub(crate) async fn handle_livez() -> Json<LivenessResponse> {
    Json(LivenessResponse {
        status: "alive".to_string(),
        timestamp: chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
    })
}

const READYZ_DB_TIMEOUT: std::time::Duration = std::time::Duration::from_millis(1500);

/// Readiness probe: process is alive AND ready to handle requests.
/// Checks DB connectivity if configured.
/// Returns 200 if ready, 503 Service Unavailable if not ready (e.g., DB unreachable).
pub(crate) async fn handle_readyz(
    State(state): State<AppState>,
) -> Result<Json<ReadinessResponse>, StatusCode> {
    let timestamp = chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true);

    // If DB pool exists, check connectivity and that all migrations have been applied (DCK-05).
    // Both share one budget below the 3 s limit of the deploy and smoke probes.
    let db_status = if let Some(ref pool) = state.db_pool {
        let check = async {
            sqlx::query_scalar::<_, i64>("SELECT 1::bigint")
                .fetch_one(pool)
                .await
                .map_err(|e| format!("database not reachable: {}", e))?;
            crate::migrate::check_migrations_applied(pool)
                .await
                .map_err(|e| format!("migrations not fully applied: {}", e))
        };
        let result = tokio::time::timeout(READYZ_DB_TIMEOUT, check)
            .await
            .unwrap_or_else(|_| Err("database check timed out".to_string()));
        if let Err(e) = result {
            tracing::warn!("readyz: {}", e);
            return Err(StatusCode::SERVICE_UNAVAILABLE);
        }
        Some("connected".to_string())
    } else {
        // No DB configured; readiness is OK (file-mode or standalone).
        None
    };

    Ok(Json(ReadinessResponse {
        status: "ready".to_string(),
        timestamp,
        db: db_status,
        build_sha: build_sha(),
    }))
}

/// Health endpoint (legacy, used by CD gate rust-cd-poll.sh).
/// Routes: /health, /healthz, /api/v1/health
/// ALIAS DECISION (DCK-04): These aliases use liveness logic, NOT readiness,
/// because rust-cd-poll.sh::78 requires /healthz == 200 immediately after deploy.
/// If /healthz were readiness-strict (503 if DB down), the CD gate would roll back
/// on any DB transient, breaking every deploy. Liveness ensures the server can serve
/// before DB dependencies are guaranteed ready (migrations run separately, DCK-05).
pub(crate) async fn handle_health() -> Json<HealthResponse> {
    Json(HealthResponse {
        status: "ok".to_string(),
        ts: chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
    })
}

pub async fn handle_healthz() -> (StatusCode, &'static str) {
    (StatusCode::OK, "ok")
}

// ── Static file helpers ─────────────────────────────────────────────────

/// Derive per-client rate-limit key from peer address and trusted-proxy headers.
pub(crate) fn request_throttle_key(addr: std::net::SocketAddr, headers: &HeaderMap) -> String {
    let xff = headers.get("x-forwarded-for").and_then(|v| v.to_str().ok());
    let real_ip = headers.get("x-real-ip").and_then(|v| v.to_str().ok());
    crate::state::client_throttle_key(addr.ip(), xff, real_ip)
}

pub fn get_config_path() -> String {
    if let Ok(config_path) = std::env::var("CONFIG_PATH") {
        config_path
    } else {
        let cwd = std::env::current_dir().unwrap();
        cwd.parent()
            .and_then(|p| p.parent())
            .map(|p| p.join("config").to_string_lossy().to_string())
            .unwrap_or_else(|| "config".to_string())
    }
}

/// Build and return the HTTP router for solo play and health check endpoints
pub fn router(state: AppState) -> Router {
    Router::new()
        .route("/health", get(handle_health))
        .route("/healthz", get(handle_healthz))
        .route("/api/v1/health", get(handle_health))
        .route("/livez", get(handle_livez))
        .route("/readyz", get(handle_readyz))
        .route("/api/login", post(login::handle_login))
        .route("/api/users", get(users::list).post(users::create))
        .route("/api/users/bulk-activate", post(users::bulk_activate))
        .route("/api/users/bulk-deactivate", post(users::bulk_deactivate))
        .route("/api/users/bulk-delete", post(users::bulk_delete))
        .route("/api/users/:id", delete(users::delete_user_handler))
        .route("/api/users/:id/disable", post(users::disable))
        .route("/api/users/:id/enable", post(users::enable))
        .route("/api/users/:id/reset-password", post(users::reset_password))
        .route("/api/profile/change-password", post(users::change_password))
        .route("/api/submit/:token", post(submit::handle_submit))
        .route("/api/achievements", get(achievements::handle_achievements))
        .route("/api/quizzes", get(solo::handle_get_quizzes))
        .route("/api/quizz/:id/solo", get(solo::handle_get_quiz_solo))
        .route(
            "/api/quizz/:id/check-answer",
            post(solo::handle_check_answer),
        )
        .route("/api/quizz/:id/solo-score", post(solo::handle_solo_score))
        .route("/api/quizz/:id/study", get(solo::handle_get_quiz_study))
        .route(
            "/api/quizz/:id/practice-score",
            post(solo::handle_practice_score),
        )
        .route(
            "/api/templates",
            get(templates::handle_list_templates).post(templates::handle_create_template),
        )
        .route(
            "/api/templates/:id",
            get(templates::handle_get_template)
                .put(templates::handle_update_template)
                .delete(templates::handle_delete_template),
        )
        .route(
            "/api/templates/create-from",
            post(templates::handle_create_from_template),
        )
        .route(
            "/api/assignment",
            post(assignments::handle_create_assignment),
        )
        .route(
            "/api/assignment/:id",
            get(assignments::handle_get_assignment),
        )
        .route(
            "/api/assignment/:id/results",
            get(assignments::handle_get_assignment_results),
        )
        .route(
            "/api/assignment/:id/validate-pin",
            post(assignments::handle_validate_pin),
        )
        // A4: curated emoji set for class-mode PIN picker (single source: emoji_pin.rs)
        .route("/api/emoji-pin-set", get(emoji_pin::handle_emoji_pin_set))
        .route(
            "/api/skeleton/export",
            get(skeleton::handle_skeleton_export),
        )
        .route(
            "/api/skeleton/import",
            post(skeleton::handle_skeleton_import)
                .layer(axum::extract::DefaultBodyLimit::disable()),
        )
        .route(
            "/api/v1/client-events",
            post(client_events::handle_client_events),
        )
        .route(
            "/api/plugins/import",
            post(plugins::handle_plugin_import).layer(axum::extract::DefaultBodyLimit::disable()),
        )
        .route(
            "/api/plugins/:id/export",
            get(plugins::handle_plugin_export),
        )
        .route(
            "/api/v1/observability/events",
            get(observability::handle_observability_events),
        )
        .route(
            "/api/v1/observability/schema",
            get(observability::handle_observability_schema),
        )
        .route(
            "/api/v1/observability/logs/server",
            get(logs::handle_logs_server),
        )
        .route(
            "/api/v1/observability/logs/client",
            get(logs::handle_logs_client),
        )
        .route("/theme/*path", get(assets::handle_theme_asset))
        .route("/plugins/:id/*path", get(assets::handle_plugin_asset))
        .route("/sounds/*path", get(assets::handle_sounds_asset))
        .route("/r/:id", get(result_og::handle_result_og))
        .route("/metrics", get(metrics::handle_metrics))
        // Static file serving routes (added before fallback so explicit API routes take precedence)
        .route(
            "/sw.js",
            get(|request: Request| static_files::handle_spa_static("sw.js", request)),
        )
        .route(
            "/registerSW.js",
            get(|request: Request| static_files::handle_spa_static("registerSW.js", request)),
        )
        .route(
            "/manifest.webmanifest",
            get(|request: Request| {
                static_files::handle_spa_static("manifest.webmanifest", request)
            }),
        )
        .route("/media/*path", get(static_files::handle_media_asset))
        .route("/assets/*path", get(static_files::handle_assets))
        .route("/", get(static_files::handle_root))
        .layer(axum::middleware::from_fn(metrics::track_metrics))
        // SPA fallback for unknown routes
        .fallback(static_files::handle_spa_fallback)
        // Security headers layer goes LAST (after .fallback()): axum's
        // Router::layer wraps the path router *and* whatever fallback is set
        // at the time of the call. Adding it here -- rather than next to the
        // metrics layer above -- means it also covers the SPA fallback and
        // any 404/error response, not just the explicitly listed routes.
        .layer(axum::middleware::from_fn(
            security_headers::apply_security_headers,
        ))
        .with_state(state)
}

#[cfg(test)]
mod tests_health {
    use super::*;

    #[tokio::test]
    async fn test_handle_livez() {
        let response = handle_livez().await;
        assert_eq!(response.status, "alive");
        assert!(!response.timestamp.is_empty());
    }

    #[tokio::test]
    async fn test_handle_health() {
        let response = handle_health().await;
        assert_eq!(response.status, "ok");
        assert!(!response.ts.is_empty());
    }

    #[tokio::test]
    async fn test_handle_healthz() {
        let (status, msg) = handle_healthz().await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(msg, "ok");
    }

    /// FLB-T7 (#962 blocker 5): readyz must expose build_sha so a
    /// deploy-identity probe (P02) can fail-closed on a missing/unset
    /// value ("unknown") rather than silently treating any 200 as proof
    /// of a specific deploy.
    #[tokio::test]
    async fn test_handle_readyz_exposes_build_sha() {
        // No DB pool configured -> readyz takes the no-DB-check path and
        // returns Ok without touching the network (see handle_readyz above).
        let state = AppState {
            registry: Arc::new(RwLock::new(
                GameRegistry::new(&None, empty_test_quiz()).await,
            )),
            db_pool: None,
            io: {
                let (_layer, io) = socketioxide::SocketIo::builder().build_layer();
                io
            },
        };

        let result = handle_readyz(axum::extract::State(state)).await;
        let response = result.expect("readyz should succeed with no DB configured");
        assert_eq!(response.status, "ready");
        assert!(
            !response.build_sha.is_empty(),
            "build_sha must never be empty"
        );
    }

    /// Deploy and smoke probes give up after 3 s, so a silent database must not hold
    /// /readyz for the whole pool timeout.
    #[tokio::test]
    async fn test_handle_readyz_reports_a_silent_database_in_time() {
        // Bound but never accepted: the connection opens and stays silent.
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("postgres://u:p@{}/db", listener.local_addr().unwrap());
        let state = AppState {
            registry: Arc::new(RwLock::new(
                GameRegistry::new(&None, empty_test_quiz()).await,
            )),
            db_pool: Some(sqlx::PgPool::connect_lazy(&url).unwrap()),
            io: socketioxide::SocketIo::builder().build_layer().1,
        };

        let result = tokio::time::timeout(
            std::time::Duration::from_secs(2),
            handle_readyz(axum::extract::State(state)),
        )
        .await
        .expect("readyz must answer before a probe gives up");
        assert_eq!(result.unwrap_err(), StatusCode::SERVICE_UNAVAILABLE);
    }

    fn empty_test_quiz() -> razzoozle_protocol::quizz::Quizz {
        razzoozle_protocol::quizz::Quizz {
            subject: "Test".to_string(),
            questions: vec![],
            archived: None,
            theme_id: None,
        }
    }
}

#[cfg(test)]
mod tests_security_headers {
    //! ISSUE: #709, #710, #711 — the original version of this test (commit
    //! f9b1b5493) never called any handler: it was an unconditional
    //! `panic!()` used as a documentation placeholder, so no header fix
    //! could ever turn it green. Replaced with a real request against the
    //! actual `router()` (the same axum `Service` `main.rs` serves), which
    //! is what the commit's own description said the test did.
    use super::{router, AppState};
    use crate::state::GameRegistry;
    use axum::body::Body;
    use axum::http::Request;
    use socketioxide::SocketIo;
    use std::sync::Arc;
    use tokio::sync::RwLock;
    use tower::ServiceExt;

    fn make_socket_io() -> SocketIo {
        let (_layer, io) = SocketIo::builder().build_layer();
        io.ns("/", |_socket: socketioxide::extract::SocketRef| {});
        io
    }

    pub(super) async fn make_test_app_state() -> AppState {
        let empty_quiz = razzoozle_protocol::quizz::Quizz {
            subject: "Test".to_string(),
            questions: vec![],
            archived: None,
            theme_id: None,
        };
        let registry = GameRegistry::new(&None, empty_quiz).await;

        AppState {
            registry: Arc::new(RwLock::new(registry)),
            db_pool: None,
            io: make_socket_io(),
        }
    }

    /// Drives one request through the real router and asserts the three
    /// baseline security headers are present — regardless of status code.
    /// WEB_DIST/config fixtures don't exist in the test sandbox, so most of
    /// these come back 404; that is the point, not a limitation: the
    /// headers must wrap every response the router produces (including the
    /// SPA fallback and other error paths), not just handlers that return
    /// 200 with a real file body.
    async fn assert_security_headers(uri: &str) {
        let app = router(make_test_app_state().await);
        let response = app
            .oneshot(Request::builder().uri(uri).body(Body::empty()).unwrap())
            .await
            .unwrap();

        let headers = response.headers();
        assert_eq!(
            headers
                .get("x-content-type-options")
                .and_then(|v| v.to_str().ok()),
            Some("nosniff"),
            "missing X-Content-Type-Options on {uri} (status {})",
            response.status()
        );
        assert_eq!(
            headers.get("x-frame-options").and_then(|v| v.to_str().ok()),
            Some("SAMEORIGIN"),
            "missing X-Frame-Options on {uri} (status {})",
            response.status()
        );
        assert_eq!(
            headers.get("referrer-policy").and_then(|v| v.to_str().ok()),
            Some("strict-origin-when-cross-origin"),
            "missing Referrer-Policy on {uri} (status {})",
            response.status()
        );
    }

    #[tokio::test]
    async fn test_root_has_security_headers() {
        // handle_root() (static_files.rs)
        assert_security_headers("/").await;
    }

    #[tokio::test]
    async fn test_spa_fallback_has_security_headers() {
        // handle_spa_fallback() (static_files.rs) via .fallback()
        assert_security_headers("/some/unknown/route").await;
    }

    #[tokio::test]
    async fn test_assets_has_security_headers() {
        // handle_assets() (static_files.rs)
        assert_security_headers("/assets/whatever.js").await;
    }

    #[tokio::test]
    async fn test_media_asset_has_security_headers() {
        // handle_media_asset() (static_files.rs)
        assert_security_headers("/media/whatever.png").await;
    }

    #[tokio::test]
    async fn test_guarded_fallback_prefix_still_has_security_headers() {
        // Path under a protected prefix -> handle_spa_fallback()'s explicit
        // 404, not even an attempted file read. Still must carry the headers.
        assert_security_headers("/api/does-not-exist").await;
    }
}

mod tests_login_global_throttle;
