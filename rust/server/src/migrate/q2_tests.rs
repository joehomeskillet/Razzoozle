use super::tests::{
    make_app_state, setup_isolated_schema_with_search_path, teardown_isolated_schema,
};
use super::*;
use axum::body::Body;
use axum::http::{Request, StatusCode};
use tower::ServiceExt;

#[test]
fn origin_main_025_fixture_matches_the_supported_checksum() {
    let migrator = origin_main_migrator(25);
    assert_eq!(
        migrator.iter().last().unwrap().checksum.as_ref(),
        LEGACY_025_CHECKSUM
    );
}

#[tokio::test]
#[ignore]
async fn test_origin_main_025_depends_on_student_id_overlap() {
    for (seed, succeeds) in [(None, true), (Some(99), true), (Some(500), false)] {
        let schema = &format!("q2_origin_{}", uuid::Uuid::new_v4().simple());
        let (admin, pool) = setup_isolated_schema_with_search_path(schema, true).await;
        origin_main_migrator(24).run(&pool).await.unwrap();
        if let Some(student) = seed {
            seed_legacy_class(&pool, student).await;
        }

        let result = origin_main_migrator(25).run(&pool).await;
        if succeeds {
            result.expect("origin/main 025 can succeed");
        } else {
            assert!(matches!(
                result,
                Err(sqlx::migrate::MigrateError::Execute(error))
                    if error.as_database_error().unwrap().code().as_deref() == Some("23503")
            ));
        }
        let version: i64 = sqlx::query_scalar("SELECT max(version) FROM _sqlx_migrations")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(version, if succeeds { 25 } else { 24 });
        pool.close().await;
        teardown_isolated_schema(&admin, schema).await;
    }
}

fn origin_main_migrator(version: i64) -> sqlx::migrate::Migrator {
    let mut migrator = sqlx::migrate!("../../db/migrations/");
    let migrations = migrator.migrations.to_mut();
    migrations.retain(|migration| migration.version <= version);
    if let Some(migration) = migrations.iter_mut().find(|m| m.version == 25) {
        *migration = sqlx::migrate::Migration::new(
            25,
            migration.description.clone(),
            migration.migration_type,
            include_str!("../../tests/fixtures/025_organizations_origin_main.sql").into(),
        );
    }
    migrator
}

async fn seed_legacy_class(pool: &PgPool, student: i64) {
    sqlx::raw_sql(
        "INSERT INTO users (id, username, password_hash, role)
         VALUES (10, 'q2_teacher', 'fixture', 'lehrkraft'),
                (99, 'q2_unrelated', 'fixture', 'user');
         INSERT INTO classes (id, owner_id, name) VALUES (1, 10, 'Q2 Class');",
    )
    .execute(pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO students (id, class_id, owner_id, display_name)
         VALUES ($1, 1, 10, 'Q2 Student')",
    )
    .bind(student)
    .execute(pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO class_students (class_id, student_id) VALUES (1, $1)
         ON CONFLICT DO NOTHING",
    )
    .bind(student)
    .execute(pool)
    .await
    .unwrap();
}

#[tokio::test]
#[ignore]
async fn test_origin_main_025_upgrade_from_026_and_027() {
    for version in [26, 27] {
        let schema = &format!("q2_upgrade_{}", uuid::Uuid::new_v4().simple());
        let (admin, pool) = setup_isolated_schema_with_search_path(schema, true).await;
        origin_main_migrator(24).run(&pool).await.unwrap();
        seed_legacy_class(&pool, 99).await;
        sqlx::query(
            "INSERT INTO students (id, class_id, owner_id, display_name)
             VALUES (10, 1, 10, 'Q2 Student with owner ID')",
        )
        .execute(&pool)
        .await
        .unwrap();
        origin_main_migrator(version).run(&pool).await.unwrap();
        let before: Vec<(i64, String)> =
            sqlx::query_as("SELECT user_id, role FROM class_memberships ORDER BY user_id")
                .fetch_all(&pool)
                .await
                .unwrap();
        assert_eq!(before, [(10, "student".into()), (99, "student".into())]);

        // A genuine membership added after 025 survives the repair.
        sqlx::raw_sql(
            "INSERT INTO users (id, username, password_hash, role)
             VALUES (123, 'q2_member', 'fixture', 'user');
             INSERT INTO class_memberships (class_id, user_id, role)
             VALUES (1, 123, 'student');",
        )
        .execute(&pool)
        .await
        .unwrap();

        let app = crate::http::router(make_app_state(pool.clone()).await);
        let readyz = || Request::get("/readyz").body(Body::empty()).unwrap();
        let response = app.clone().oneshot(readyz()).await.unwrap();
        assert_eq!(response.status(), StatusCode::SERVICE_UNAVAILABLE);
        let reason = check_migrations_applied(&pool).await.unwrap_err();
        assert!(reason.contains("legacy checksum"), "{reason}");

        let mut conn = pool.acquire().await.unwrap();
        assert!(matches!(
            MIGRATOR.run_direct(&mut *conn).await,
            Err(MigrateError::VersionMismatch(25))
        ));
        conn.unlock().await.unwrap();
        let last_version: i64 = sqlx::query_scalar("SELECT max(version) FROM _sqlx_migrations")
            .fetch_one(&mut *conn)
            .await
            .unwrap();
        assert_eq!(last_version, version);
        if version == 27 {
            sqlx::query(
                "ALTER TABLE class_memberships DROP CONSTRAINT class_memberships_user_id_fkey",
            )
            .execute(&mut *conn)
            .await
            .unwrap();
            let error = run_migrations(&mut conn).await.unwrap_err();
            assert!(error
                .to_string()
                .contains("unexpected foreign key for class_memberships.user_id"));
            let stored: Vec<u8> =
                sqlx::query_scalar("SELECT checksum FROM _sqlx_migrations WHERE version = 25")
                    .fetch_one(&mut *conn)
                    .await
                    .unwrap();
            assert_eq!(stored, LEGACY_025_CHECKSUM);
            sqlx::query("ALTER TABLE class_memberships ADD FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE")
                .execute(&mut *conn)
                .await
                .unwrap();
        } else {
            sqlx::query(
                "ALTER TABLE classes DROP CONSTRAINT IF EXISTS classes_organization_id_fkey",
            )
            .execute(&mut *conn)
            .await
            .unwrap();
        }
        run_migrations(&mut conn).await.unwrap();
        run_migrations(&mut conn).await.unwrap();
        drop(conn);

        let after: Vec<(i64, String)> =
            sqlx::query_as("SELECT user_id, role FROM class_memberships ORDER BY user_id")
                .fetch_all(&pool)
                .await
                .unwrap();
        assert_eq!(after, [(10, "teacher".into()), (123, "student".into())]);
        let student: i64 =
            sqlx::query_scalar("SELECT student_id FROM class_students WHERE class_id = 1")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(student, 99);
        let response = app.oneshot(readyz()).await.unwrap();
        assert_eq!(response.status(), StatusCode::OK);

        pool.close().await;
        teardown_isolated_schema(&admin, schema).await;
    }
}

#[tokio::test]
#[ignore]
async fn test_origin_main_025_rejects_a_later_ledger_timestamp() {
    let schema = &format!("q2_manual_ledger_{}", uuid::Uuid::new_v4().simple());
    let (admin, pool) = setup_isolated_schema_with_search_path(schema, true).await;
    origin_main_migrator(24).run(&pool).await.unwrap();
    seed_legacy_class(&pool, 99).await;
    origin_main_migrator(27).run(&pool).await.unwrap();
    sqlx::query(
        "UPDATE _sqlx_migrations SET installed_on = installed_on + interval '1 day'
         WHERE version = 25",
    )
    .execute(&pool)
    .await
    .unwrap();

    let mut conn = pool.acquire().await.unwrap();
    let error = run_migrations(&mut conn).await.unwrap_err();
    assert!(
        error.to_string().contains("025 ledger timestamp"),
        "{error}"
    );
    let stored: Vec<u8> =
        sqlx::query_scalar("SELECT checksum FROM _sqlx_migrations WHERE version = 25")
            .fetch_one(&mut *conn)
            .await
            .unwrap();
    assert_eq!(stored, LEGACY_025_CHECKSUM);
    let version: i64 = sqlx::query_scalar("SELECT max(version) FROM _sqlx_migrations")
        .fetch_one(&mut *conn)
        .await
        .unwrap();
    assert_eq!(version, 27);
    let role: String = sqlx::query_scalar("SELECT role FROM class_memberships WHERE user_id = 99")
        .fetch_one(&mut *conn)
        .await
        .unwrap();
    assert_eq!(role, "student");
    drop(conn);

    pool.close().await;
    teardown_isolated_schema(&admin, schema).await;
}
