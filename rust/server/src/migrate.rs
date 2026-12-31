/// Database migration module.
///
/// Embeds SQLx migrations from `db/migrations/` and provides:
/// - `execute_migrate()`: Run pending migrations on the target database
/// - Migration status checking for readiness probes (DCK-05)
///
/// Idempotency: Once a migration is recorded in _sqlx_migrations, it is never re-run.
/// Parallel safety: SQLx's advisory lock prevents concurrent migration runs.
///
/// Ledger Semantics (Prod Baseline):
/// The embedded migrator creates and uses the _sqlx_migrations table (SQLx standard).
/// Existing production databases have already applied 22 migrations via the separate
/// bash-based apply-script (scripts/migrate-apply.sh), but have NO SQLx ledger table.
/// A database without a ledger is ready only if its schema meets the current
/// readiness checks. Earlier bash-managed baselines may still need upgrades.
///
/// Baseline Decision (open for user approval):
/// Before the embedded migrator is deployed to an environment where migrations were
/// previously applied via bash, a ONE-TIME baseline initialization is required:
/// manually insert the 22 applied migrations into the _sqlx_migrations table
/// (without re-running them). This prevents migration 001 (CREATE DOMAIN without
/// IF NOT EXISTS) from failing. This is a manual, gated decision in DCK-07/09.
use sqlx::migrate::{Migrate, MigrateError};
use sqlx::{Connection, PgConnection, PgPool};
use tracing::warn;

const MIGRATOR: sqlx::migrate::Migrator = sqlx::migrate!("../../db/migrations/");
// SQLx checksum of origin/main's 025, also used by the transactional repair in 028.
const LEGACY_025_CHECKSUM: &[u8] =
    b"\xe5\x97\x22\x6c\xdd\x65\xc8\xc9\x79\x8d\xd1\x33\xe9\x01\x71\x38\
    \x60\x18\x53\x47\x70\xb5\xa9\xc1\x93\x9d\x5a\xcb\xc6\x2b\x45\xaf\
    \x81\xab\x6f\xeb\x9f\x5c\xa8\x71\x0d\xc3\x4d\xf0\xf8\x24\x72\x92";

/// Core tables checked in `current_schema()` when `_sqlx_migrations` is missing.
const LEGACY_BASELINE_TABLES: &[&str] = &[
    "games_config",
    "quizzes",
    "users",
    "sessions",
    "classes",
    "students",
    "class_students",
    "solo_sessions",
    "assignments",
    "organizations",
    "organization_memberships",
    "class_memberships",
    "catalog_add_requests",
    "assignment_attempts",
    "assignment_access",
    "student_create_requests",
];

/// Migration status for readiness checks.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum MigrationStatus {
    /// Ledger table does not exist and required schema objects are absent
    /// (empty/fresh or incomplete database). Blocks readiness.
    Uninitialized,
    /// Ledger table does not exist, but the required schema is present.
    /// Readiness allowed with warning.
    PreSqlx,
    /// Ledger table exists but is incomplete (some migrations pending).
    /// Blocks readiness.
    Incomplete { applied: i64, expected: i64 },
    /// Ledger table exists and all migrations are applied.
    Complete,
}

/// Detect PostgreSQL `undefined_table` (`SQLSTATE 42P01`) cleanly without
/// relying on locale-dependent error message strings.
fn is_undefined_table_error(err: &sqlx::Error) -> bool {
    err.as_database_error()
        .and_then(|db_err| db_err.code())
        .is_some_and(|code| code == "42P01")
}

/// Verify the core tables and schema changes from migrations 023–033.
async fn has_verified_legacy_baseline(pool: &PgPool) -> Result<bool, String> {
    sqlx::query_scalar(
        "SELECT (SELECT COUNT(*) FROM information_schema.tables
                 WHERE table_schema = current_schema()
                   AND table_type = 'BASE TABLE'
                   AND table_name = ANY($1::text[])) = cardinality($1::text[])
           AND NOT EXISTS (
               VALUES ('games_config', 'experience_modes_enabled'),
                      ('games_config', 'flower_battle_target_level'),
                      ('games_config', 'flower_battle_powerups_enabled'),
                      ('games_config', 'flower_battle_acid_rain_enabled'),
                      ('games_config', 'flower_battle_powerup_threshold'),
                      ('quizzes', 'organization_id'),
                      ('users', 'organization_id'),
                      ('classes', 'organization_id'),
                      ('quizzes', 'visibility'),
                      ('quizzes', 'cover'),
                      ('solo_sessions', 'id'),
                      ('solo_sessions', 'token_hash'),
                      ('solo_sessions', 'consumed_at'),
                      ('assignments', 'show_solutions'),
                      ('student_create_requests', 'creator_id'),
                      ('student_create_requests', 'request_id'),
                      ('student_create_requests', 'student_id'),
                      ('student_create_requests', 'created_at'),
                      ('submissions', 'catalog_entry_id'),
                      ('submissions', 'decided_at'),
                      ('submissions', 'deleted_at')
               EXCEPT
               SELECT table_name, column_name FROM information_schema.columns
               WHERE table_schema = current_schema()
           )
           AND EXISTS (
               SELECT 1 FROM information_schema.table_constraints
               WHERE table_schema = current_schema()
                 AND table_name = 'solo_sessions'
                 AND constraint_name = 'solo_sessions_token_hash_key'
                 AND constraint_type = 'UNIQUE'
           )
           AND EXISTS (
               SELECT 1 FROM information_schema.triggers
               WHERE event_object_schema = current_schema()
                 AND event_object_table = 'submissions'
                 AND trigger_name = 'submission_target_loss_version'
           )",
    )
    .bind(LEGACY_BASELINE_TABLES)
    .fetch_one(pool)
    .await
    .map_err(|e| format!("failed to verify legacy schema baseline: {}", e))
}

/// Get the expected migration count from the embedded migrator.
/// This count is sourced from the actual compiled migrations at build time,
/// so it is automatically correct when new migrations are added.
fn get_expected_migration_count() -> i64 {
    MIGRATOR
        .iter()
        .filter(|migration| !migration.migration_type.is_down_migration())
        .count() as i64
}

async fn run_migrations(conn: &mut PgConnection) -> Result<(), MigrateError> {
    // Keep SQLx's database lock across the ledger lookup and all pending migrations.
    conn.lock().await?;
    let result = async {
        conn.ensure_migrations_table().await?;
        let mut migrator = MIGRATOR;
        migrator.set_locking(false);
        let applied = conn.list_applied_migrations().await?;
        if let Some(old) = applied
            .iter()
            .find(|row| row.version == 25 && row.checksum.as_ref() == LEGACY_025_CHECKSUM)
        {
            if applied.iter().any(|row| row.version == 28) {
                return Err(MigrateError::VersionMismatch(25));
            }
            // Replaying a missing prefix entry such as 014 can restore deleted student assignments.
            for migration in migrator
                .iter()
                .take_while(|migration| migration.version < 25)
            {
                let row = applied
                    .iter()
                    .find(|row| row.version == migration.version)
                    .ok_or(MigrateError::VersionTooOld(migration.version, old.version))?;
                if row.checksum != migration.checksum {
                    return Err(MigrateError::VersionMismatch(migration.version));
                }
            }
            let migration = migrator
                .migrations
                .to_mut()
                .iter_mut()
                .find(|m| m.version == 25)
                .ok_or(MigrateError::VersionMissing(25))?;
            // This acceptance is local to this run. 028 verifies the schema and
            // records the corrected checksum in the same transaction as the repair.
            migration.checksum = old.checksum.clone();
        }
        migrator.run_direct(conn).await
    }
    .await;
    let unlock = conn.unlock().await;
    result.and(unlock)
}

/// Execute pending database migrations.
///
/// - Requires DATABASE_URL or DATABASE_URL_FILE, resolved like in `serve`
/// - Runs migrations from db/migrations/ in order
/// - Records applied migrations in _sqlx_migrations table
/// - Returns 0 on success (or no migrations to run)
/// - Returns non-zero on any error
pub async fn execute_migrate() -> i32 {
    let database_url = match crate::config::resolve_secret("DATABASE_URL") {
        Ok(Some(url)) => url,
        Ok(None) => {
            eprintln!("migrate: DATABASE_URL not set");
            return 1;
        }
        Err(e) => {
            eprintln!("migrate: {}", e);
            return 1;
        }
    };

    let mut conn = match PgConnection::connect(&database_url).await {
        Ok(conn) => conn,
        Err(e) => {
            eprintln!("migrate: failed to connect to database: {}", e);
            return 1;
        }
    };

    if let Err(e) = run_migrations(&mut conn).await {
        eprintln!("migrate: migration failed: {}", e);
        return 1;
    }

    eprintln!("migrate: all migrations applied successfully");
    0
}

/// Determine the migration status of the database.
///
/// Returns:
/// - `Uninitialized`: Ledger table does not exist and the legacy schema is incomplete (blocks readiness, 503)
/// - `PreSqlx`: Ledger table does not exist, verified legacy baseline exists (NOT an error for readiness)
/// - `Incomplete`: Ledger exists but not all migrations applied (blocks readiness, 503)
/// - `Complete`: All migrations applied (readiness OK, 200)
async fn get_migration_status(pool: &PgPool) -> Result<MigrationStatus, String> {
    let expected_count = get_expected_migration_count();
    let entries: Vec<(i64, bool, Vec<u8>)> = match sqlx::query_as(
        "SELECT version, success, checksum FROM _sqlx_migrations ORDER BY version",
    )
    .fetch_all(pool)
    .await
    {
        Ok(entries) => entries,
        Err(e) => {
            if is_undefined_table_error(&e) {
                // Missing _sqlx_migrations ledger: distinguish a verified legacy
                // bash-migrated database (PreSqlx) from an empty/uninitialized DB.
                if has_verified_legacy_baseline(pool).await? {
                    return Ok(MigrationStatus::PreSqlx);
                }
                return Ok(MigrationStatus::Uninitialized);
            }
            // Other DB errors (connection, permission, etc.) are real errors.
            return Err(format!("failed to check migration status: {}", e));
        }
    };

    let mut previous = None;
    for (version, success, checksum) in &entries {
        if previous == Some(*version) {
            return Err(format!("duplicate SQLx migration version {version}"));
        }
        previous = Some(*version);
        let migration = MIGRATOR
            .iter()
            .find(|migration| {
                migration.version == *version && !migration.migration_type.is_down_migration()
            })
            .ok_or_else(|| format!("unexpected SQLx migration version {version}"))?;
        if !success {
            return Err(format!("SQLx migration {version} failed"));
        }
        if checksum.as_slice() != migration.checksum.as_ref() {
            if *version == 25 && checksum.as_slice() == LEGACY_025_CHECKSUM {
                return Err(
                    "SQLx migration 25 has the legacy checksum and requires repair by migrate"
                        .into(),
                );
            }
            return Err(format!("SQLx migration {version} checksum mismatch"));
        }
    }
    let count = entries.len() as i64;
    if count == expected_count {
        Ok(MigrationStatus::Complete)
    } else {
        Ok(MigrationStatus::Incomplete {
            applied: count,
            expected: expected_count,
        })
    }
}

/// Check if all migrations have been applied to the given pool.
///
/// Used by /readyz to verify database readiness.
/// Returns `Ok(())` if database is ready (all migrations applied OR verified pre-sqlx baseline).
/// Returns `Err` if the database is uninitialized or the ledger is incomplete or invalid.
pub async fn check_migrations_applied(pool: &PgPool) -> Result<(), String> {
    match get_migration_status(pool).await? {
        MigrationStatus::Uninitialized => Err(
            "database not ready: missing _sqlx_migrations ledger and required schema objects"
                .to_string(),
        ),
        MigrationStatus::PreSqlx => {
            // Verified legacy pre-sqlx database (bash-applied migrations, no ledger).
            // Log a warning so operators know the state, but don't block readiness.
            warn!(
                "readyz: migration ledger not initialized (pre-sqlx database) — \
                 baseline decision pending, see #796"
            );
            Ok(())
        }
        MigrationStatus::Complete => {
            // All migrations applied, ledger is up-to-date.
            Ok(())
        }
        MigrationStatus::Incomplete { applied, expected } => {
            // Ledger exists but is incomplete — database is not ready.
            // This is a genuine not-ready state (fresh DB, migrations pending, or failed).
            Err(format!(
                "incomplete migrations: {} / {} applied",
                applied, expected
            ))
        }
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use axum::body::Body;
    use axum::http::{Request, StatusCode};
    use sqlx::postgres::PgPoolOptions;
    use std::sync::Arc;
    use tokio::sync::RwLock;
    use tower::ServiceExt;

    #[test]
    fn test_migration_status_enum_exists() {
        let _uninit = MigrationStatus::Uninitialized;
        let _pre = MigrationStatus::PreSqlx;
        let _incomplete = MigrationStatus::Incomplete {
            applied: 10,
            expected: get_expected_migration_count(),
        };
        let _complete = MigrationStatus::Complete;
    }

    #[test]
    fn test_is_undefined_table_error_rejects_non_db_errors() {
        assert!(!is_undefined_table_error(&sqlx::Error::RowNotFound));
    }

    pub(crate) fn test_database_url() -> String {
        std::env::var("TEST_DATABASE_URL")
            .ok()
            .filter(|url| !url.trim().is_empty())
            .expect("TEST_DATABASE_URL must be set to a disposable PostgreSQL database")
    }

    pub(crate) async fn disposable_test_pool() -> PgPool {
        PgPool::connect(&test_database_url())
            .await
            .expect("TEST_DATABASE_URL must point to a reachable test database")
    }

    #[test]
    fn test_database_url_requires_explicit_configuration() {
        const PROBE: &str = "RAZZOOOZLE_TEST_DATABASE_URL_PROBE";
        if std::env::var_os(PROBE).is_some() {
            test_database_url();
            return;
        }

        let output = std::process::Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                "migrate::tests::test_database_url_requires_explicit_configuration",
            ])
            .env_clear()
            .env(PROBE, "1")
            .env("DATABASE_URL", "postgres://example.invalid/disposable")
            .output()
            .unwrap();
        assert!(!output.status.success());
        assert!(String::from_utf8_lossy(&output.stdout)
            .contains("TEST_DATABASE_URL must be set to a disposable PostgreSQL database"));
    }

    /// These tests are `#[ignore]`d, so reaching this point is an explicit DB run.
    /// A missing or unreachable database must fail instead of passing unasserted.
    /// Callers pass a per-run unique schema name, so teardown only drops its own.
    pub(crate) async fn setup_isolated_schema_with_search_path(
        schema: &str,
        include_public: bool,
    ) -> (PgPool, PgPool) {
        let db_url = test_database_url();
        let admin_pool = PgPoolOptions::new()
            .max_connections(1)
            .connect(&db_url)
            .await
            .expect("TEST_DATABASE_URL must point to a reachable test database");

        sqlx::query(&format!("CREATE SCHEMA {schema}"))
            .execute(&admin_pool)
            .await
            .expect("create isolated test schema");

        let search_path = if include_public {
            format!("{schema}, public")
        } else {
            schema.to_string()
        };
        let schema_pool = PgPoolOptions::new()
            .max_connections(1)
            .after_connect(move |conn, _meta| {
                let sp = search_path.clone();
                Box::pin(async move {
                    sqlx::query(&format!("SET search_path TO {sp}"))
                        .execute(conn)
                        .await?;
                    Ok(())
                })
            })
            .connect(&db_url)
            .await
            .expect("connect isolated schema pool");

        (admin_pool, schema_pool)
    }

    async fn setup_isolated_schema(schema: &str) -> (PgPool, PgPool) {
        setup_isolated_schema_with_search_path(schema, false).await
    }

    pub(crate) async fn teardown_isolated_schema(admin_pool: &PgPool, schema: &str) {
        sqlx::query(&format!("DROP SCHEMA IF EXISTS {schema} CASCADE"))
            .execute(admin_pool)
            .await
            .expect("drop isolated test schema");
    }

    pub(super) async fn make_app_state(pool: PgPool) -> crate::http::AppState {
        let empty_quiz = razzoozle_protocol::quizz::Quizz {
            subject: "Test".to_string(),
            questions: vec![],
            archived: None,
            theme_id: None,
            cover: None,
        };
        let registry = crate::state::GameRegistry::new(&None, empty_quiz).await;
        let (_layer, io) = socketioxide::SocketIo::builder().build_layer();
        crate::http::AppState {
            registry: Arc::new(RwLock::new(registry)),
            db_pool: Some(pool),
            io,
        }
    }

    #[tokio::test]
    #[ignore]
    async fn test_empty_db_without_ledger_is_uninitialized_and_readyz_returns_503() {
        let schema = &format!("test_mig_empty_db_{}", uuid::Uuid::new_v4().simple());
        let (admin_pool, schema_pool) = setup_isolated_schema(schema).await;

        let status = get_migration_status(&schema_pool)
            .await
            .expect("empty DB status check should not error");
        assert_eq!(status, MigrationStatus::Uninitialized);
        assert!(
            check_migrations_applied(&schema_pool).await.is_err(),
            "empty DB without ledger must NOT be ready"
        );

        let app = crate::http::router(make_app_state(schema_pool.clone()).await);
        let response = app
            .oneshot(
                Request::builder()
                    .uri("/readyz")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(
            response.status(),
            StatusCode::SERVICE_UNAVAILABLE,
            "/readyz must return 503 on an empty DB without ledger"
        );

        schema_pool.close().await;
        teardown_isolated_schema(&admin_pool, schema).await;
    }

    #[tokio::test]
    #[ignore]
    async fn test_legacy_presqlx_readiness_requires_current_schema() {
        let schema = &format!("test_mig_presqlx_{}", uuid::Uuid::new_v4().simple());
        let (admin_pool, schema_pool) = setup_isolated_schema(schema).await;

        let app = crate::http::router(make_app_state(schema_pool.clone()).await);
        for migration in sqlx::migrate!("../../db/migrations/").iter() {
            let mut tx = schema_pool.begin().await.unwrap();
            // Migrations use pgcrypto in public. Readiness uses only the isolated schema.
            sqlx::query(&format!("SET LOCAL search_path TO {schema}, public"))
                .execute(&mut *tx)
                .await
                .unwrap();
            sqlx::raw_sql(&migration.sql)
                .execute(&mut *tx)
                .await
                .unwrap_or_else(|e| panic!("apply migration {}: {e}", migration.version));
            tx.commit().await.unwrap();

            let expected = match migration.version {
                24 | 26 | 27 | 29 | 30 | 31 | 32 => StatusCode::SERVICE_UNAVAILABLE,
                33 => StatusCode::OK,
                _ => continue,
            };
            let response = app
                .clone()
                .oneshot(Request::get("/readyz").body(Body::empty()).unwrap())
                .await
                .unwrap();
            assert_eq!(
                response.status(),
                expected,
                "legacy migration {}",
                migration.version
            );
        }

        let status = get_migration_status(&schema_pool)
            .await
            .expect("pre-sqlx status check should not error");
        assert_eq!(status, MigrationStatus::PreSqlx);
        assert!(
            check_migrations_applied(&schema_pool).await.is_ok(),
            "verified pre-sqlx baseline without ledger must stay ready"
        );

        schema_pool.close().await;
        teardown_isolated_schema(&admin_pool, schema).await;
    }

    #[tokio::test]
    #[ignore = "requires disposable PostgreSQL"]
    async fn old_rows_keep_working_and_032_rolls_back() {
        use crate::db;
        use serde_json::{json, Value};

        let schema = format!("e026_migrate_{}", uuid::Uuid::new_v4().simple());
        let (admin_pool, pool) = setup_isolated_schema_with_search_path(&schema, true).await;
        let mut old = MIGRATOR;
        old.migrations
            .to_mut()
            .retain(|migration| migration.version < 32);
        old.run(&pool).await.unwrap();

        let question = json!({ "question": "Old question", "time": 20, "cooldown": 5 });
        let questions = json!([question]);
        sqlx::query(
            "INSERT INTO quizzes (id, subject, questions) VALUES ('old-quiz', 'Old quiz', $1)",
        )
        .bind(&questions)
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query("INSERT INTO catalog_entries (id, question) VALUES ('old-entry', $1)")
            .bind(&question)
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query(
            "INSERT INTO submissions (id, status, submitted_by, question, submitted_at, updated_at, version, quiz_id)
             SELECT id, status, 'Original author', $1, '2026-01-01T00:00:00Z', '2026-01-02T00:00:00Z', NULL,
                    CASE WHEN id = 'legacy-approved' THEN 'old-quiz' END
             FROM (VALUES ('legacy-pending', 'pending'), ('legacy-approved', 'approved'), ('legacy-rejected', 'rejected')) AS old(id, status)",
        ).bind(&question).execute(&pool).await.unwrap();
        assert!(check_migrations_applied(&pool).await.is_err());

        let mut conn = pool.acquire().await.unwrap();
        run_migrations(&mut conn).await.unwrap();
        drop(conn);
        assert_eq!(
            get_migration_status(&pool).await.unwrap(),
            MigrationStatus::Complete
        );
        let scoped = Some(pool.clone());
        let full = db::get_submissions_full(&scoped, None).await.unwrap();
        let meta = db::get_submissions(&scoped, None).await.unwrap();
        assert_eq!(full.len(), 3);
        assert_eq!(meta.len(), 3);
        for row in &full {
            assert_eq!(row["question"], question);
            assert_eq!(row["version"], 0);
            assert!(row.get("target").is_none());
            assert!(row.get("targetDeleted").is_none());
            assert_eq!(row["decidedAt"], "2026-01-02T00:00:00.000Z");
        }
        assert!(meta.iter().all(|row| row["version"] == 0));

        let approval = db::Moderation {
            pool: &scoped,
            id: "legacy-approved",
            owner: None,
            version: Some(0),
        };
        assert_eq!(approval.reopen(false).await, Ok((1, None)));
        let visible = db::get_submissions_full(&scoped, None).await.unwrap();
        assert!(visible
            .iter()
            .any(|row| row["id"] == "legacy-approved" && row["status"] == "pending"));
        let remaining_quiz: Value =
            sqlx::query_scalar("SELECT questions FROM quizzes WHERE id = 'old-quiz'")
                .fetch_one(&pool)
                .await
                .unwrap();
        let remaining_catalog: Value =
            sqlx::query_scalar("SELECT question FROM catalog_entries WHERE id = 'old-entry'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(remaining_quiz, questions);
        assert_eq!(remaining_catalog, question);

        let rejected = db::Moderation {
            id: "legacy-rejected",
            ..approval
        };
        assert_eq!(rejected.delete().await, Ok(1));
        assert_eq!(
            db::get_submissions_full(&scoped, None).await.unwrap().len(),
            2
        );
        let cover: Option<String> =
            sqlx::query_scalar("SELECT cover FROM quizzes WHERE id = 'old-quiz'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(cover, None);
        sqlx::raw_sql(include_str!("../../../db/rollback/033_down.sql"))
            .execute(&pool)
            .await
            .unwrap();
        sqlx::raw_sql(include_str!("../../../db/rollback/032_down.sql"))
            .execute(&pool)
            .await
            .unwrap();
        let versions: Vec<i64> =
            sqlx::query_scalar("SELECT version FROM _sqlx_migrations ORDER BY version")
                .fetch_all(&pool)
                .await
                .unwrap();
        assert_eq!(versions, (1..=31).collect::<Vec<_>>());
        old.run(&pool).await.unwrap();
        let visible_before_032: Vec<(String, Value)> =
            sqlx::query_as("SELECT id, question FROM submissions ORDER BY id")
                .fetch_all(&pool)
                .await
                .unwrap();
        assert_eq!(
            visible_before_032,
            vec![
                ("legacy-approved".into(), question.clone()),
                ("legacy-pending".into(), question),
            ]
        );
        assert_eq!(
            get_migration_status(&pool).await.unwrap(),
            MigrationStatus::Incomplete {
                applied: 31,
                expected: 33
            }
        );
        pool.close().await;
        teardown_isolated_schema(&admin_pool, &schema).await;
    }

    #[tokio::test]
    #[ignore]
    async fn test_incomplete_and_complete_ledger_readiness() {
        let schema = &format!("test_mig_ledger_{}", uuid::Uuid::new_v4().simple());
        let (admin_pool, schema_pool) = setup_isolated_schema(schema).await;

        sqlx::query(
            "CREATE TABLE _sqlx_migrations (
                version BIGINT PRIMARY KEY,
                description TEXT NOT NULL,
                installed_on TIMESTAMPTZ NOT NULL DEFAULT now(),
                success BOOLEAN NOT NULL,
                checksum BYTEA NOT NULL,
                execution_time BIGINT NOT NULL
            )",
        )
        .execute(&schema_pool)
        .await
        .expect("create _sqlx_migrations");

        let status = get_migration_status(&schema_pool)
            .await
            .expect("incomplete ledger status");
        assert_eq!(
            status,
            MigrationStatus::Incomplete {
                applied: 0,
                expected: get_expected_migration_count(),
            }
        );
        assert!(check_migrations_applied(&schema_pool).await.is_err());

        for migration in sqlx::migrate!("../../db/migrations/").iter() {
            sqlx::query(
                "INSERT INTO _sqlx_migrations (version, description, success, checksum, execution_time)
                 VALUES ($1, 'm', true, $2, 0)",
            )
            .bind(migration.version)
            .bind(migration.checksum.as_ref())
            .execute(&schema_pool)
            .await
            .expect("insert remaining ledger row");
        }

        let status = get_migration_status(&schema_pool)
            .await
            .expect("complete ledger status");
        assert_eq!(status, MigrationStatus::Complete);
        assert!(check_migrations_applied(&schema_pool).await.is_ok());

        let app = crate::http::router(make_app_state(schema_pool.clone()).await);
        for (statement, issue) in [
            (
                "UPDATE _sqlx_migrations SET version = 999 WHERE version = 1",
                "999",
            ),
            (
                "UPDATE _sqlx_migrations SET version = 1, checksum = '' WHERE version = 999",
                "checksum",
            ),
            (
                "UPDATE _sqlx_migrations SET success = false WHERE version = 1",
                "failed",
            ),
        ] {
            sqlx::query(statement).execute(&schema_pool).await.unwrap();
            let response = app
                .clone()
                .oneshot(Request::get("/readyz").body(Body::empty()).unwrap())
                .await
                .unwrap();
            assert_eq!(
                response.status(),
                StatusCode::SERVICE_UNAVAILABLE,
                "{issue}"
            );
            let error = check_migrations_applied(&schema_pool).await.unwrap_err();
            assert!(error.contains(issue), "{error}");
        }

        schema_pool.close().await;
        teardown_isolated_schema(&admin_pool, schema).await;
    }

    #[tokio::test]
    #[ignore]
    async fn test_migration_025_upgrade_skips_student_ids_in_class_memberships() {
        let schema = &format!("test_mig_025_upgrade_{}", uuid::Uuid::new_v4().simple());
        let (admin_pool, schema_pool) = setup_isolated_schema_with_search_path(schema, true).await;

        // 1. Apply embedded migrations 001..=024 (pre-025 state).
        let mut up_to_24 = sqlx::migrate!("../../db/migrations/");
        up_to_24.migrations = std::borrow::Cow::Owned(
            up_to_24
                .migrations
                .iter()
                .filter(|m| m.version <= 24)
                .cloned()
                .collect(),
        );
        up_to_24
            .run(&schema_pool)
            .await
            .expect("apply migrations 001..=024");

        // 2. Seed pre-025 data:
        //    - teacher (user id=10) owning class (id=1)
        //    - unrelated user (user id=99) colliding with a student's ID
        //    - student id=99 (ID collision with unrelated user)
        //    - student id=500 (foreign ID absent from users)
        sqlx::query(
            "INSERT INTO users (id, username, password_hash, role) VALUES
             (10, 'teacher_r6', 'hash10', 'lehrkraft'),
             (99, 'unrelated_user', 'hash99', 'user')",
        )
        .execute(&schema_pool)
        .await
        .expect("insert users");

        sqlx::query("INSERT INTO classes (id, owner_id, name) VALUES (1, 10, 'Klasse 1A')")
            .execute(&schema_pool)
            .await
            .expect("insert class");

        sqlx::query(
            "INSERT INTO students (id, class_id, owner_id, display_name) VALUES
             (99, 1, 10, 'Schueler Gleichstand'),
             (500, 1, 10, 'Schueler Fremde ID')",
        )
        .execute(&schema_pool)
        .await
        .expect("insert students");

        sqlx::query(
            "INSERT INTO class_students (class_id, student_id) VALUES
             (1, 99),
             (1, 500)
             ON CONFLICT (class_id, student_id) DO NOTHING",
        )
        .execute(&schema_pool)
        .await
        .expect("insert class_students");

        // 3. Apply the remaining migrations through the CLI's migration runner.
        run_migrations(&mut schema_pool.acquire().await.unwrap())
            .await
            .expect("apply migrations 025 and later");

        // 4. Verify class_memberships contains ONLY the teacher owner (no student rows,
        //    and no colliding user_id=99), while class_students keeps both students.
        let memberships: Vec<(i64, i64, String)> = sqlx::query_as(
            "SELECT class_id, user_id, role FROM class_memberships ORDER BY user_id",
        )
        .fetch_all(&schema_pool)
        .await
        .expect("query class_memberships");
        assert_eq!(memberships, vec![(1, 10, "teacher".to_string())]);

        let student_links: Vec<(i64, i64)> =
            sqlx::query_as("SELECT class_id, student_id FROM class_students ORDER BY student_id")
                .fetch_all(&schema_pool)
                .await
                .expect("query class_students");
        assert_eq!(student_links, vec![(1, 99), (1, 500)]);

        let status = get_migration_status(&schema_pool)
            .await
            .expect("post-upgrade migration status");
        assert_eq!(status, MigrationStatus::Complete);

        schema_pool.close().await;
        teardown_isolated_schema(&admin_pool, schema).await;
    }
}

#[cfg(test)]
mod q2_tests;
