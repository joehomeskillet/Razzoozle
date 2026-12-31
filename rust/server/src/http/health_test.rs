//! REL-023: Red test for readiness-aware health endpoint
//!
//! This module specifies the expected behavior of the `/health` endpoint:
//! it should perform a readiness check (validating DB connectivity) rather
//! than merely returning liveness (a static 200 response).
//!
//! Currently, `/health` returns a static 200 regardless of DB state. The test
//! below documents the desired behavior and will be enabled once REL-024
//! (Readiness Handler Implementation) is complete.

#[cfg(test)]
mod health_readiness {
    use crate::http::router;
    use crate::http::AppState;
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

    async fn make_test_app_state_no_db() -> AppState {
        let empty_quiz = razzoozle_protocol::quizz::Quizz {
            subject: "Test".to_string(),
            questions: vec![],
            archived: None,
            theme_id: None,
            cover: None,
        };
        let registry = GameRegistry::new(&None, empty_quiz).await;

        AppState {
            registry: Arc::new(RwLock::new(registry)),
            db_pool: None, // Simulates DB unavailable / unreachable
            io: make_socket_io(),
        }
    }

    /// REL-023: Readiness test for /health endpoint.
    ///
    /// **Current Status: RED (ignored)**
    ///
    /// The `/health` endpoint currently returns a static 200 (liveness only).
    /// This test specifies the desired behavior: when the database is
    /// unreachable, `/health` should return 503 Service Unavailable to
    /// indicate the server is NOT ready to handle requests that require
    /// database connectivity.
    ///
    /// Once REL-024 (Readiness Handler Implementation) is complete,
    /// this test will be enabled and should pass.
    #[tokio::test]
    #[ignore = "REL-023: rot bis Readiness-Implementierung (REL-024)"]
    async fn test_health_returns_service_unavailable_when_db_unreachable() {
        let app = router(make_test_app_state_no_db().await);
        let response = app
            .oneshot(
                Request::builder()
                    .uri("/health")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();

        // Expected behavior (REL-023): When DB is not configured/unreachable,
        // /health should return 503 Service Unavailable to signal readiness failure.
        assert_eq!(
            response.status(),
            axum::http::StatusCode::SERVICE_UNAVAILABLE,
            "expected /health to return 503 when database is unreachable, \
             but got {}. Current implementation returns static 200 (liveness). \
             See REL-024 for readiness-aware handler implementation.",
            response.status()
        );
    }

    /// REL-023: Additional readiness test for /healthz endpoint.
    ///
    /// **Current Status: RED (ignored)**
    ///
    /// Similar to `/health`, the `/healthz` endpoint currently returns
    /// a static 200. Like `/health`, it should perform a readiness check
    /// once REL-024 is implemented.
    #[tokio::test]
    #[ignore = "REL-023: rot bis Readiness-Implementierung (REL-024)"]
    async fn test_healthz_returns_service_unavailable_when_db_unreachable() {
        let app = router(make_test_app_state_no_db().await);
        let response = app
            .oneshot(
                Request::builder()
                    .uri("/healthz")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();

        // Expected behavior (REL-023): When DB is not configured/unreachable,
        // /healthz should return 503 Service Unavailable to signal readiness failure.
        assert_eq!(
            response.status(),
            axum::http::StatusCode::SERVICE_UNAVAILABLE,
            "expected /healthz to return 503 when database is unreachable, \
             but got {}. Current implementation returns static 200 (liveness). \
             See REL-024 for readiness-aware handler implementation.",
            response.status()
        );
    }

    /// REL-023: Control test for /livez endpoint.
    ///
    /// **Current Status: GREEN**
    ///
    /// The `/livez` endpoint should always return 200 (pure liveness check),
    /// regardless of database state. This test verifies that the existing
    /// liveness logic is not affected by REL-023/024 changes.
    #[tokio::test]
    async fn test_livez_always_returns_ok_regardless_of_db_state() {
        let app = router(make_test_app_state_no_db().await);
        let response = app
            .oneshot(
                Request::builder()
                    .uri("/livez")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();

        // Expected behavior: /livez is pure liveness, always 200.
        assert_eq!(
            response.status(),
            axum::http::StatusCode::OK,
            "expected /livez to always return 200 (liveness only), got {}",
            response.status()
        );
    }

    /// REL-023: Control test for /readyz endpoint.
    ///
    /// **Current Status: GREEN**
    ///
    /// The `/readyz` endpoint already implements readiness checks
    /// (DB connectivity, migrations). This test verifies that the existing
    /// readiness behavior is preserved as a reference for the /health
    /// and /healthz implementations.
    #[tokio::test]
    async fn test_readyz_returns_ok_when_db_pool_is_none() {
        let app = router(make_test_app_state_no_db().await);
        let response = app
            .oneshot(
                Request::builder()
                    .uri("/readyz")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();

        // Existing behavior: /readyz returns 200 when db_pool is None
        // (because no DB check is performed in that case).
        assert_eq!(
            response.status(),
            axum::http::StatusCode::OK,
            "expected /readyz to return 200 when db_pool=None (no DB configured), got {}",
            response.status()
        );
    }
}
