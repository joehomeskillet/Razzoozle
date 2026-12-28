//! Migration 030 on a database with content, its repetition and the way back,
//! also from 031.

use super::*;
use crate::migrate::tests::{setup_isolated_schema_with_search_path, teardown_isolated_schema};

const UP: &str = include_str!("../../../../../../db/migrations/030_class_assignments.sql");
const DOWN: &str = include_str!("../../../../../../db/rollback/030_down.sql");
const DOWN_031: &str = include_str!("../../../../../../db/rollback/031_down.sql");

/// Every row of the tables that existed before, with the columns they had.
async fn content(pool: &PgPool) -> Vec<Option<Value>> {
    let mut content = Vec::new();
    for table in [
        "users",
        "quizzes",
        "classes",
        "students",
        "class_students",
        "solo_results",
        "solo_sessions",
        "assignments",
    ] {
        let rows = sqlx::query_scalar(&format!(
            "SELECT jsonb_agg(to_jsonb(t) - CASE WHEN '{table}' = 'assignments' \
               THEN ARRAY['class_id', 'class_name', 'quiz_subject', 'questions', 'max_score', \
                          'closes_at', 'max_attempts', 'show_solutions'] \
               ELSE '{{}}'::text[] END ORDER BY id) FROM {table} t"
        ))
        .fetch_one(pool)
        .await
        .unwrap();
        content.push(rows);
    }
    content
}

/// Columns, constraints and indexes of the assignments table.
async fn shape(pool: &PgPool) -> Vec<String> {
    sqlx::query_scalar(
        "SELECT concat_ws(' ', column_name, data_type, is_nullable, column_default) \
           FROM information_schema.columns \
           WHERE table_schema = current_schema() AND table_name = 'assignments' \
         UNION ALL SELECT concat_ws(' ', conname, pg_get_constraintdef(oid)) \
           FROM pg_constraint WHERE conrelid = 'assignments'::regclass \
         UNION ALL SELECT indexname FROM pg_indexes \
           WHERE schemaname = current_schema() AND tablename = 'assignments' ORDER BY 1",
    )
    .fetch_all(pool)
    .await
    .unwrap()
}

async fn run(pool: &PgPool, sql: &str) {
    sqlx::raw_sql(sql).execute(pool).await.unwrap();
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn the_migration_keeps_every_row_and_can_be_undone() {
    let schema = format!("test_mig_030_{}", uuid::Uuid::new_v4().simple());
    let (admin, pool) = setup_isolated_schema_with_search_path(&schema, true).await;
    let mut before = sqlx::migrate!("../../db/migrations/");
    before.migrations = before
        .migrations
        .iter()
        .filter(|migration| migration.version < 30)
        .cloned()
        .collect::<Vec<_>>()
        .into();
    before.run(&pool).await.unwrap();
    run(
        &pool,
        r#"INSERT INTO users (id, username, password_hash, role) VALUES (10, 't', '-', 'lehrkraft');
        INSERT INTO quizzes (id, subject, questions, owner_id) VALUES ('q', 'Quiz', '[]', 10);
        INSERT INTO classes (id, owner_id, name) VALUES (1, 10, '4b');
        INSERT INTO students (id, class_id, owner_id, display_name, pin) VALUES
          (1, 1, 10, 'Mia', '-'), (2, NULL, 10, 'Ben', NULL);
        INSERT INTO class_students (class_id, student_id) VALUES (1, 1), (1, 2);
        INSERT INTO assignments (id, quiz_id, assigned_at, owner_id, metadata) VALUES
          ('open', 'q', now(), 10, '{}'),
          ('limited', 'q', now(), NULL, '{"deadline": 1700000000000, "maxAttempts": 3}');
        INSERT INTO solo_sessions (token_hash, assignment_id, student_id, expires_at)
          VALUES ('h', 'open', 1, now());
        INSERT INTO solo_results (id, quiz_id, player_name, score, answered_at, assignment_id) VALUES
          ('r1', 'q', 'Mia', 1000, now(), 'open'), ('r2', 'q', 'Gast', 500, now(), NULL)"#,
    )
    .await;
    let (old_content, old_shape) = (content(&pool).await, shape(&pool).await);
    assert!(
        old_content.iter().all(Option::is_some),
        "a table without rows"
    );

    let mut through_30 = sqlx::migrate!("../../db/migrations/");
    through_30.migrations.to_mut().retain(|m| m.version <= 30);
    through_30.run(&pool).await.unwrap();
    assert_eq!(content(&pool).await, old_content);
    let new_shape = shape(&pool).await;
    assert_ne!(new_shape, old_shape);
    // The deploy script applies every file again, one statement at a time. The quiz is
    // protected after each of them.
    for statement in UP.split(";\n") {
        run(&pool, statement).await;
        let guarded: bool = sqlx::query_scalar(
            "SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE confdeltype = 'r' \
             AND conrelid = 'assignments'::regclass AND conname = 'assignments_quiz_id_fkey')",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        assert!(guarded, "{statement}");
    }
    assert_eq!(
        (content(&pool).await, shape(&pool).await),
        (old_content.clone(), new_shape.clone())
    );
    let refused = sqlx::query("DELETE FROM quizzes")
        .execute(&pool)
        .await
        .unwrap_err();
    let refused = refused.as_database_error().unwrap();
    assert_eq!(refused.constraint(), Some("assignments_quiz_id_fkey"));
    run(
        &pool,
        "INSERT INTO assignment_attempts (assignment_id, student_id, attempt_no) VALUES ('open', 1, 1);
         INSERT INTO assignment_access (assignment_id, student_id) VALUES ('open', 1)",
    )
    .await;
    let second = "INSERT INTO assignment_attempts (assignment_id, student_id, attempt_no) \
                  VALUES ('open', 1, 2)";
    assert!(
        sqlx::raw_sql(second).execute(&pool).await.is_err(),
        "two open attempts"
    );

    // Back to 8.2: only assignments and their sessions are gone.
    run(&pool, DOWN).await;
    assert_eq!(shape(&pool).await, old_shape);
    let mut left = old_content;
    (left[6], left[7]) = (None, None);
    assert_eq!(content(&pool).await, left);
    let tables: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM information_schema.tables WHERE table_schema = current_schema() \
         AND table_name IN ('assignment_attempts', 'assignment_access')",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(tables, 0);
    // The ledger is the one 8.2 expects.
    let newest: i64 = sqlx::query_scalar("SELECT max(version) FROM _sqlx_migrations")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(newest, 29);
    before.run(&pool).await.unwrap();

    through_30.run(&pool).await.unwrap();
    assert_eq!(
        (content(&pool).await, shape(&pool).await),
        (left, new_shape)
    );
    pool.close().await;
    teardown_isolated_schema(&admin, &schema).await;
}

/// Runs a script that must refuse and returns its message.
async fn refused(pool: &PgPool, sql: &str) -> String {
    let error = sqlx::raw_sql(sql).execute(pool).await.unwrap_err();
    // The script stopped inside its own transaction.
    run(pool, "ROLLBACK").await;
    error.to_string()
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn the_ways_back_run_only_in_order_and_031_keeps_the_children() {
    let schema = format!("test_mig_031_{}", uuid::Uuid::new_v4().simple());
    let (admin, pool) = setup_isolated_schema_with_search_path(&schema, true).await;
    let through = |last: i64| {
        let mut migrator = sqlx::migrate!("../../db/migrations/");
        migrator.migrations.to_mut().retain(|m| m.version <= last);
        migrator
    };
    through(31).run(&pool).await.unwrap();
    run(
        &pool,
        "INSERT INTO users (id, username, password_hash, role) VALUES (10, 't', '-', 'lehrkraft');
         INSERT INTO quizzes (id, subject, questions, owner_id) VALUES ('q', 'Quiz', '[]', 10);
         INSERT INTO classes (id, owner_id, name) VALUES (1, 10, '4b');
         INSERT INTO students (id, class_id, owner_id, display_name) VALUES (1, 1, 10, 'Mia');
         INSERT INTO class_students (class_id, student_id) VALUES (1, 1);
         INSERT INTO assignments (id, quiz_id, owner_id) VALUES ('a', 'q', 10);
         INSERT INTO student_create_requests (creator_id, request_id, student_id)
           VALUES (10, 'row-1', 1)",
    )
    .await;
    let all = content(&pool).await;

    // 030 first would delete the assignments and leave a ledger no release accepts.
    let message = refused(&pool, DOWN).await;
    assert!(message.contains("migration 30"), "{message}");
    run(
        &pool,
        "UPDATE _sqlx_migrations SET success = false WHERE version = 31",
    )
    .await;
    let message = refused(&pool, DOWN_031).await;
    assert!(message.contains("migration 31"), "{message}");
    run(
        &pool,
        "UPDATE _sqlx_migrations SET success = true WHERE version = 31",
    )
    .await;
    assert_eq!(content(&pool).await, all);
    through(31).run(&pool).await.unwrap();

    // Back to 9.2: nothing but the notes is gone, and the ledger is the one 9.2 expects.
    run(&pool, DOWN_031).await;
    assert_eq!(content(&pool).await, all);
    let notes: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM information_schema.tables WHERE table_schema = current_schema() \
         AND table_name = 'student_create_requests'",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(notes, 0);
    through(30).run(&pool).await.unwrap();
    let message = refused(&pool, DOWN_031).await;
    assert!(message.contains("migration 31"), "{message}");

    // On to 8.x, then forward again.
    run(&pool, DOWN).await;
    through(29).run(&pool).await.unwrap();
    through(31).run(&pool).await.unwrap();
    assert_eq!(content(&pool).await[..5], all[..5]);
    pool.close().await;
    teardown_isolated_schema(&admin, &schema).await;
}
