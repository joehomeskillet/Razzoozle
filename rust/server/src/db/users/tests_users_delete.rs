//! Tests for user deletion functions: count_active_admins.
//! These tests require a migrated disposable PostgreSQL database (TEST_DATABASE_URL env var).
//! Run with: `cargo test -- --ignored --test-threads=1` (TEST_DATABASE_URL set). Serial,
//! because the test compares exact admin counts and other tests also create admins.

#[cfg(test)]
mod tests {
    use super::super::*;
    use sqlx::postgres::PgPoolOptions;

    /// These tests are `#[ignore]`d, so reaching this point is an explicit DB run.
    /// A missing or unreachable database must fail instead of passing unasserted.
    async fn get_test_pool() -> sqlx::PgPool {
        let db_url = crate::migrate::tests::test_database_url();
        PgPoolOptions::new()
            .max_connections(1)
            .connect(&db_url)
            .await
            .expect("TEST_DATABASE_URL must point to a reachable test database")
    }

    /// Creates a user with a per-run unique name and returns its id.
    async fn create_test_user(pool: &sqlx::PgPool, tag: &str, role: &str) -> i64 {
        let username = format!("{tag}_{}", uuid::Uuid::new_v4());
        create_user(pool, &username, "pass123", role)
            .await
            .expect("Failed to create test user")
    }

    // ── Database-dependent tests (require TEST_DATABASE_URL) ────────────────────

    #[tokio::test]
    #[ignore] // Ignore by default; run only when TEST_DATABASE_URL is set
    async fn count_active_admins_filters_correctly() {
        let pool = get_test_pool().await;

        // Baseline before the fixture: a shared DB may already contain admins.
        let before = count_active_admins(&pool)
            .await
            .expect("count_active_admins failed");

        // Fixture: 1 active admin, 1 inactive admin, 1 regular user
        let active_admin_id = create_test_user(&pool, "test_active_admin", "admin").await;
        let inactive_admin_id = create_test_user(&pool, "test_inactive_admin", "admin").await;
        let user_id = create_test_user(&pool, "test_regular_user", "user").await;
        set_user_active(&pool, inactive_admin_id, false)
            .await
            .expect("Failed to deactivate admin");

        let after = count_active_admins(&pool)
            .await
            .expect("count_active_admins failed");

        // Clean up before asserting, so a failure leaves no active admin behind.
        sqlx::query("DELETE FROM users WHERE id = ANY($1)")
            .bind([active_admin_id, inactive_admin_id, user_id])
            .execute(&pool)
            .await
            .expect("clean up own users");

        assert_eq!(
            after,
            before + 1,
            "only the active admin may be counted, not the inactive admin or the regular user"
        );
    }
}
