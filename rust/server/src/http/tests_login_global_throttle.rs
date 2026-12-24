//! Integration test: Global login throttle DoS vulnerability (issue #705)
//!
//! This test demonstrates that the global login throttle allows one client to
//! lock out all other clients, even those with valid credentials.
//!
//! Vulnerability (BEFORE the fix): is_auth_throttled_global() checks a single
//! "global" key across ALL login attempts. Any client making 10+ failed
//! attempts triggers the throttle for everyone, causing a denial-of-service.
//! AFTER the fix, the throttle key is derived per-client (from the connecting
//! peer IP, or from X-Forwarded-For/X-Real-IP if the peer is a trusted proxy),
//! so an attacker's failures no longer affect other clients.
//!
//! Test requirements:
//! - A live PostgreSQL database (DATABASE_URL env var)
//! - Must be a separate test database (not razzoozle_postgres)
//! - Example: Start before running:
//!   docker run --rm -d --name test_razz \
//!     -e POSTGRES_PASSWORD=testpass \
//!     -p 5433:5432 \
//!     postgres:16-alpine
//!   Then: DATABASE_URL=postgres://postgres:testpass@localhost:5433/postgres \
//!     cargo test --bin razzoozle-server tests_login_global_throttle -- --ignored --nocapture
//!
//! Run with: cargo test --bin razzoozle-server tests_login_global_throttle -- --ignored

#[cfg(test)]
mod tests {
    use axum::{
        extract::{ConnectInfo, State},
        http::{HeaderMap, StatusCode},
        Json,
    };
    use sqlx::postgres::PgPoolOptions;
    use std::net::SocketAddr;
    use std::sync::Arc;
    use tokio::sync::RwLock;

    // Re-import the handlers and types from the parent module
    use crate::db::users;
    use crate::http::login::{handle_login_http, LoginRequest, LoginResponse};
    use crate::http::AppState;
    use crate::state::{GameRegistry, QuizFixture};

    /// These tests are `#[ignore]`d, so reaching this point is an explicit DB run.
    /// A missing or unreachable database must fail instead of passing unasserted.
    async fn get_test_pool() -> sqlx::PgPool {
        let db_url = std::env::var("DATABASE_URL").expect("DATABASE_URL must be set for DB tests");
        PgPoolOptions::new()
            .max_connections(10)
            .connect(&db_url)
            .await
            .expect("DATABASE_URL must point to a reachable test database")
    }

    /// Calls the production handler as a client connected from `peer`, without a proxy.
    async fn login_from(
        state: &AppState,
        peer: SocketAddr,
        username: &str,
        password: &str,
    ) -> Result<Json<LoginResponse>, (StatusCode, String)> {
        let request = LoginRequest {
            username: username.to_string(),
            password: password.to_string(),
        };
        handle_login_http(
            State(state.clone()),
            ConnectInfo(peer),
            HeaderMap::new(),
            Json(request),
        )
        .await
    }

    /// Regression test for the global throttle DoS vulnerability (issue #705).
    ///
    /// Both clients use the SAME account and differ only in their peer address, so
    /// the test fails if the production handler derives a shared key (global throttle)
    /// or a key from the account name instead of the client address.
    #[tokio::test]
    #[ignore] // Ignore by default; run only when DATABASE_URL is set
    async fn login_throttle_locks_out_attacker_but_not_other_clients() {
        let pool = get_test_pool().await;

        let username = format!("test_login_{}", uuid::Uuid::new_v4());
        let password = "correct_password_123";
        let user_id = users::create_user(&pool, &username, password, "user")
            .await
            .expect("Failed to create user");

        // Note: rate_limiter is a global lazy_static, not part of AppState
        let registry = GameRegistry::new(
            &Some(pool.clone()),
            QuizFixture::load().expect("Failed to load fixture quiz"),
        )
        .await;
        let app_state = AppState {
            db_pool: Some(pool.clone()),
            registry: Arc::new(RwLock::new(registry)),
            io: socketioxide::SocketIo::builder().build_layer().1,
        };

        // Documentation addresses (RFC 5737), no other test logs in from them.
        let attacker: SocketAddr = "198.51.100.77:40001".parse().unwrap();
        let victim: SocketAddr = "203.0.113.77:40002".parse().unwrap();

        // The attacker exceeds the threshold of 10 failed attempts.
        for attempt in 1..=11 {
            let result = login_from(&app_state, attacker, &username, "wrong_password").await;
            assert_eq!(
                result.err().map(|(code, _)| code),
                Some(StatusCode::UNAUTHORIZED),
                "attempt {attempt} with a wrong password must be denied"
            );
        }

        // A new connection of the same client: other source port, same address.
        let attacker_reconnected = SocketAddr::new(attacker.ip(), 40003);
        let attacker_login =
            login_from(&app_state, attacker_reconnected, &username, password).await;
        let victim_login = login_from(&app_state, victim, &username, password).await;

        // Clean up before asserting, so a failure leaves no user behind.
        sqlx::query("DELETE FROM users WHERE id = $1")
            .bind(user_id)
            .execute(&pool)
            .await
            .expect("clean up own user");

        assert_eq!(
            attacker_login.err().map(|(code, _)| code),
            Some(StatusCode::UNAUTHORIZED),
            "the attacker must be throttled on any port, even with the correct password"
        );
        let victim_login = victim_login
            .expect("a client from another address must not be locked out by the attacker");
        assert_eq!(victim_login.username, username);
        assert!(!victim_login.token.is_empty());
    }
}
