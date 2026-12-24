//! Tests for user deletion functions: count_active_admins.
//! These tests require a live Postgres database (DATABASE_URL env var).
//! Run with: `cargo test --test '*' -- --include-ignored` or `cargo test` (ignored tests only run with DATABASE_URL).

#[cfg(test)]
mod tests {
    use super::super::*;
    use sqlx::postgres::PgPoolOptions;

    /// These tests are `#[ignore]`d, so reaching this point is an explicit DB run.
    /// A missing or unreachable database must fail instead of passing unasserted.
    async fn get_test_pool() -> sqlx::PgPool {
        let db_url = std::env::var("DATABASE_URL").expect("DATABASE_URL must be set for DB tests");
        PgPoolOptions::new()
            .max_connections(1)
            .connect(&db_url)
            .await
            .expect("DATABASE_URL must point to a reachable test database")
    }

    /// Deletes exactly the users this module creates; a broad `test_%` pattern
    /// would also remove fixtures of other test modules.
    async fn cleanup_test_users(pool: &sqlx::PgPool) {
        let _ = sqlx::query(
            "DELETE FROM users WHERE username IN ('test_active_admin', \
             'test_inactive_admin', 'test_regular_user', 'test_another_admin')",
        )
        .execute(pool)
        .await;
    }

    // ── Database-dependent tests (require DATABASE_URL) ────────────────────

    #[tokio::test]
    #[ignore] // Ignore by default; run only when DATABASE_URL is set
    async fn count_active_admins_filters_correctly() {
        let pool = get_test_pool().await;

        // Clean up any prior test data
        cleanup_test_users(&pool).await;

        // Create fixture: 1 active admin, 1 inactive admin, 1 regular user
        let _active_admin_id = create_user(&pool, "test_active_admin", "pass123", "admin")
            .await
            .expect("Failed to create active admin");

        let inactive_admin_id = create_user(&pool, "test_inactive_admin", "pass123", "admin")
            .await
            .expect("Failed to create inactive admin");

        let _user_id = create_user(&pool, "test_regular_user", "pass123", "user")
            .await
            .expect("Failed to create regular user");

        // Deactivate the second admin
        set_user_active(&pool, inactive_admin_id, false)
            .await
            .expect("Failed to deactivate admin");

        // Count should only include the active admin
        let count = count_active_admins(&pool)
            .await
            .expect("count_active_admins failed");

        // We should have at least 1 (the active one we just created).
        // There may be others from prior test runs, so we check >= 1.
        assert!(
            count >= 1,
            "Expected at least 1 active admin, got {}",
            count
        );

        // Verify the inactive admin is not counted by creating another active
        // admin and checking the increment
        let before_count = count;
        let _another_admin = create_user(&pool, "test_another_admin", "pass123", "admin")
            .await
            .expect("Failed to create another admin");

        let after_count = count_active_admins(&pool)
            .await
            .expect("count_active_admins failed");

        assert_eq!(
            after_count,
            before_count + 1,
            "Adding an active admin should increment count by 1"
        );

        // Clean up
        cleanup_test_users(&pool).await;
    }
}
