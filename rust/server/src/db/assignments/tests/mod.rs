//! Require a migrated disposable PostgreSQL database (TEST_DATABASE_URL).
//! Run with: cargo test db::assignments -- --ignored --test-threads=1

mod access;
mod attempts;
mod console;
mod contract;
mod create;
mod migration;
mod overlap;
mod races;
mod snapshot;

use super::*;
use crate::db::users::AuthUser;
use crate::db::{class_set_student_pin, create_class, create_student};
use crate::http::emoji_pin::generate_pin;
use serde_json::{json, Value};
use sqlx::{PgPool, Postgres, Transaction};
use std::time::Duration;

fn choice() -> Value {
    json!({"question": "½ + ¼?", "type": "choice", "answers": ["¾", "⅔"], "solutions": [0],
           "cooldown": 5, "time": 20})
}

fn slider() -> Value {
    json!({"question": "Half of 100?", "type": "slider", "min": 0, "max": 100, "correct": 50,
           "step": 1, "cooldown": 5, "time": 20})
}

fn poll() -> Value {
    json!({"question": "Sure?", "type": "poll", "answers": ["Yes", "No"], "cooldown": 5, "time": 20})
}

/// Two seconds are plenty for PostgreSQL to report a deadlock. The rest is host load.
async fn within<T>(work: impl std::future::Future<Output = T>) -> T {
    tokio::time::timeout(Duration::from_secs(30), work)
        .await
        .expect("must not hang")
}

fn code<T>(result: &Result<T>) -> &'static str {
    result.as_ref().map_or_else(AssignmentError::code, |_| "ok")
}

#[derive(Clone, Copy, Debug)]
enum Row {
    Class,
    Assignment,
    Student,
    Membership,
    Access,
}

/// One teacher with a quiz and a class. Every row belongs to this run only.
#[derive(Clone)]
struct Fixture {
    pool: PgPool,
    db: Option<PgPool>,
    run: String,
    teacher: AuthUser,
    class_id: i64,
    /// Id and PIN.
    students: Vec<(i64, String)>,
    /// Schema with the clock this fixture sees instead of the real one.
    clock: Option<String>,
}

impl Fixture {
    async fn new(questions: Value) -> Self {
        Self::build(questions, None).await
    }

    /// The database clock stands still at `at_ms` until [Self::set_clock].
    async fn at(questions: Value, at_ms: i64) -> Self {
        let fixture = Self::build(questions, Some(at_ms)).await;
        // The real clock must not decide whether the students joined in time.
        sqlx::query("UPDATE class_students SET joined_at = 'epoch' WHERE class_id = $1")
            .bind(fixture.class_id)
            .execute(&fixture.pool)
            .await
            .unwrap();
        fixture
    }

    async fn build(questions: Value, at_ms: Option<i64>) -> Self {
        let url = crate::migrate::tests::test_database_url();
        let run = uuid::Uuid::new_v4().simple().to_string();
        let clock = at_ms.map(|_| format!("clock_{run}"));
        let mut options: sqlx::postgres::PgConnectOptions = url.parse().unwrap();
        options = options.application_name(&run);
        if let (Some(schema), Some(at_ms)) = (&clock, at_ms) {
            let admin = crate::migrate::tests::disposable_test_pool().await;
            sqlx::raw_sql(&format!(
                "CREATE SCHEMA {schema};
                 CREATE TABLE {schema}.clock (ms BIGINT NOT NULL);
                 INSERT INTO {schema}.clock VALUES ({at_ms});
                 CREATE FUNCTION {schema}.clock_timestamp() RETURNS timestamptz LANGUAGE sql
                   VOLATILE AS 'SELECT to_timestamp(ms / 1000.0) FROM {schema}.clock'"
            ))
            .execute(&admin)
            .await
            .unwrap();
            options = options.options([(
                "search_path",
                format!("{schema},pg_catalog,public").as_str(),
            )]);
        }
        let pool = sqlx::postgres::PgPoolOptions::new()
            .max_connections(30)
            .connect_with(options)
            .await
            .expect("test DB reachable");
        let db = Some(pool.clone());
        let user_id: i64 = sqlx::query_scalar(
            "INSERT INTO users (username, password_hash, role) VALUES ($1, '-', 'lehrkraft') \
             RETURNING id",
        )
        .bind(&run)
        .fetch_one(&pool)
        .await
        .unwrap();
        sqlx::query(
            "INSERT INTO quizzes (id, subject, questions, owner_id) \
             VALUES ($1, 'Bruchrechnen 1', $2, $3)",
        )
        .bind(&run)
        .bind(questions)
        .bind(user_id)
        .execute(&pool)
        .await
        .unwrap();
        let class_id = create_class(&db, "Klasse 4b", user_id).await.unwrap();
        let mut fixture = Self {
            pool,
            db,
            run,
            teacher: AuthUser {
                user_id,
                role: "lehrkraft".into(),
            },
            class_id,
            students: Vec::new(),
            clock,
        };
        fixture.add_student("Mia", "Keller").await;
        fixture
    }

    async fn add_student(&mut self, first: &str, last: &str) -> i64 {
        let pin = generate_pin();
        let owner = self.teacher.user_id;
        let classes = [self.class_id];
        let id = create_student(
            &self.db,
            first,
            last,
            &classes,
            owner,
            Some(owner),
            None,
            &pin,
        )
        .await
        .unwrap();
        self.students.push((id, pin));
        id
    }

    /// The quiz id is the run id.
    fn new_assignment(&self) -> NewAssignment {
        NewAssignment {
            id: uuid::Uuid::new_v4().simple().to_string(),
            quizz_id: self.run.clone(),
            class_id: self.class_id,
            deadline: None,
            max_attempts: None,
            show_solutions: true,
        }
    }

    async fn assign(&self, deadline: Option<i64>, max_attempts: Option<i32>) -> String {
        let new = NewAssignment {
            deadline,
            max_attempts,
            ..self.new_assignment()
        };
        create(&self.pool, &self.teacher, &new).await.unwrap().id
    }

    async fn login(&self, assignment: &str) -> StudentSession {
        let (student, pin) = &self.students[0];
        login(&self.pool, assignment, *student, pin).await.unwrap()
    }

    async fn answer(
        &self,
        assignment: &str,
        token: &str,
        attempt_id: i64,
        question_index: usize,
        answer_id: f64,
    ) -> Result<AnswerResult> {
        let request = AnswerRequest {
            attempt_id,
            question_index,
            answer_id: Some(answer_id),
            ..Default::default()
        };
        answer(&self.pool, assignment, token, &request).await
    }

    /// Logs the first student in, starts an attempt and answers with these option ids.
    async fn begin(&self, assignment: &str, answers: &[f64]) -> (String, i64) {
        let token = self.login(assignment).await.token;
        let attempt = start_attempt(&self.pool, assignment, &token).await.unwrap();
        for (index, answer_id) in answers.iter().enumerate() {
            self.answer(assignment, &token, attempt.attempt_id, index, *answer_id)
                .await
                .unwrap();
        }
        (token, attempt.attempt_id)
    }

    async fn patch(&self, assignment: &str, patch: Value) -> Result<AssignmentSummary> {
        let patch = serde_json::from_value(patch).unwrap();
        update(&self.pool, &self.teacher, assignment, &patch).await
    }

    async fn close(&self, assignment: &str) -> AssignmentSummary {
        self.patch(assignment, json!({"closeNow": true}))
            .await
            .unwrap()
    }

    async fn new_pin(&self) -> String {
        let pin = generate_pin();
        class_set_student_pin(&self.db, self.students[0].0, &pin, None)
            .await
            .unwrap();
        pin
    }

    async fn set_clock(&self, at_ms: i64) {
        let schema = self.clock.as_ref().expect("fixture with its own clock");
        sqlx::query(&format!("UPDATE {schema}.clock SET ms = $1"))
            .bind(at_ms)
            .execute(&self.pool)
            .await
            .unwrap();
    }

    async fn count(&self, sql: &str, assignment: &str) -> i64 {
        sqlx::query_scalar(sql)
            .bind(assignment)
            .fetch_one(&self.pool)
            .await
            .unwrap()
    }

    /// Holds one row for writing until the transaction ends.
    async fn hold(&self, row: Row, assignment: &str) -> Transaction<'static, Postgres> {
        let mut tx = self.pool.begin().await.unwrap();
        let from = match row {
            Row::Class => "classes WHERE id = $1",
            Row::Assignment => "assignments WHERE id = $3",
            Row::Student => "students WHERE id = $2",
            Row::Membership => "class_students WHERE class_id = $1 AND student_id = $2",
            Row::Access => "assignment_access WHERE assignment_id = $3 AND student_id = $2",
        };
        let held = sqlx::query(&format!(
            "SELECT $1::bigint, $2::bigint, $3::text FROM {from} FOR UPDATE"
        ))
        .bind(self.class_id)
        .bind(self.students[0].0)
        .bind(assignment)
        .execute(&mut *tx)
        .await
        .unwrap();
        assert_eq!(held.rows_affected(), 1, "{row:?}");
        tx
    }

    /// Returns once `count` requests of this fixture wait for a lock.
    async fn blocked(&self, count: i64) {
        within(async {
            loop {
                let waiting: i64 = sqlx::query_scalar(
                    "SELECT count(*) FROM pg_stat_activity \
                     WHERE application_name = $1 AND wait_event_type = 'Lock'",
                )
                .bind(&self.run)
                .fetch_one(&self.pool)
                .await
                .unwrap();
                if waiting >= count {
                    return;
                }
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
        })
        .await;
    }

    async fn cleanup(self) {
        for sql in [
            "DELETE FROM assignments WHERE quiz_id = $1",
            "DELETE FROM quizzes WHERE id = $1",
        ] {
            sqlx::query(sql)
                .bind(&self.run)
                .execute(&self.pool)
                .await
                .unwrap();
        }
        for sql in [
            "DELETE FROM students WHERE owner_id = $1",
            "DELETE FROM classes WHERE owner_id = $1",
            "DELETE FROM users WHERE id = $1",
        ] {
            sqlx::query(sql)
                .bind(self.teacher.user_id)
                .execute(&self.pool)
                .await
                .unwrap();
        }
        if let Some(schema) = &self.clock {
            sqlx::raw_sql(&format!("DROP SCHEMA {schema} CASCADE"))
                .execute(&self.pool)
                .await
                .unwrap();
        }
        self.pool.close().await;
    }
}
