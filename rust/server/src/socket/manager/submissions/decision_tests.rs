use super::*;
use crate::migrate::tests::{setup_isolated_schema_with_search_path, teardown_isolated_schema};
use crate::socket::status_emit::tests::PollingSocketClient;
use crate::socket::test_support::{connect_with_role, empty_registry, AbortOnDrop};
use constants::manager::*;
use sqlx::PgPool;

const ID: &str = "suggestion";
const QUIZ: &str = "destination";

fn question(text: &str) -> Value {
    json!({
        "type": "choice", "question": text, "answers": ["A", "B"],
        "solutions": [0], "cooldown": 5, "time": 20
    })
}

struct TestDb {
    schema: String,
    admin: PgPool,
    pool: Option<PgPool>,
    owner: db::users::AuthUser,
}

impl TestDb {
    async fn new() -> Self {
        let schema = format!("e026_{}", uuid::Uuid::new_v4().simple());
        let (admin, connection) = setup_isolated_schema_with_search_path(&schema, true).await;
        sqlx::migrate!("../../db/migrations/")
            .run(&connection)
            .await
            .unwrap();
        let user_id = db::users::create_user(&connection, "teacher", "test-only", "user")
            .await
            .unwrap();
        let owner = db::users::AuthUser {
            user_id,
            role: "user".into(),
        };
        let db = Self {
            schema,
            admin,
            pool: Some(connection),
            owner,
        };
        db::create_quiz(
            &db.pool,
            QUIZ,
            "Destination",
            json!([question("Original")]),
            None,
            None,
            Some(user_id),
        )
        .await
        .unwrap();
        db
    }

    fn connection(&self) -> &PgPool {
        self.pool.as_ref().unwrap()
    }

    async fn seed(&self, id: &str) {
        db::insert_submission(
            &self.pool,
            id,
            "Learner",
            &question(id),
            Some("history"),
            Some(self.owner.user_id),
        )
        .await
        .unwrap();
    }

    async fn row(&self, id: &str) -> Value {
        db::get_submission_by_id(&self.pool, id, Some(self.owner.user_id))
            .await
            .unwrap()
    }

    async fn action(&self, event: &str, payload: Value) -> Result<i32, String> {
        decide(&self.pool, &self.owner, event, &payload)
            .await
            .map(|(version, _)| version)
    }

    async fn socket(&self, user: &db::users::AuthUser) -> (PollingSocketClient, AbortOnDrop) {
        let (client, socket, mut ctx, server) =
            connect_with_role(user.user_id, &user.role, "review", empty_registry().await).await;
        ctx.session_token = Some(
            db::users::mint_session(self.connection(), user.user_id, 1)
                .await
                .unwrap(),
        );
        ctx.db_pool = self.pool.clone();
        register(&socket, ctx);
        (client, AbortOnDrop(server))
    }

    async fn quiz_questions(&self, id: &str) -> Value {
        sqlx::query_scalar("SELECT questions FROM quizzes WHERE id = $1")
            .bind(id)
            .fetch_one(self.connection())
            .await
            .unwrap()
    }

    async fn close(self) {
        self.pool.unwrap().close().await;
        teardown_isolated_schema(&self.admin, &self.schema).await;
    }
}

async fn expect_decision(
    client: &PollingSocketClient,
    event: &str,
    payload: Value,
    expected: Value,
) {
    let (ack, reply) = receive_decision(client, event, payload).await;
    assert_eq!(ack, expected, "{event}");
    if let Some(error) = expected.get("error") {
        assert_eq!(reply, json!([SUBMISSION_ERROR, error]), "{event}");
    } else {
        assert_eq!(reply[0], CONFIG, "{event}");
    }
}

async fn receive_decision(
    client: &PollingSocketClient,
    event: &str,
    payload: Value,
) -> (Value, Value) {
    client.emit_with_ack(event, Some(payload)).await;
    let mut ack = None;
    let mut reply = None;
    for _ in 0..2 {
        let packets = client.poll_packets().await;
        for packet in packets.split('\u{1e}') {
            if let Some(data) = packet.strip_prefix("431") {
                ack = Some(serde_json::from_str::<Value>(data).unwrap()[0].clone());
            } else if let Some(data) = packet.strip_prefix("42") {
                let data: Value = serde_json::from_str(data).unwrap();
                reply = Some(data);
            }
        }
        if ack.is_some() && reply.is_some() {
            break;
        }
    }
    (
        ack.expect("decision acknowledgement"),
        reply.expect("legacy manager event"),
    )
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn ten_proposals_go_into_the_newly_acknowledged_quiz() {
    let db = TestDb::new().await;
    let (client, _server) = db.socket(&db.owner).await;
    db.seed("proposal-0").await;
    let (ack, config) = receive_decision(
        &client,
        APPROVE_SUBMISSION,
        json!({ "id": "proposal-0", "version": 0, "newQuizTitle": "From proposals" }),
    )
    .await;
    assert_eq!(config[0], CONFIG);
    assert_eq!(ack["ok"], true);
    assert_eq!(ack["version"], 1);
    let quiz_id = ack["quizId"].as_str().expect("new quiz ID");
    for index in 1..10 {
        let id = format!("proposal-{index}");
        db.seed(&id).await;
        expect_decision(
            &client,
            APPROVE_SUBMISSION,
            json!({ "id": id, "version": 0, "quizzId": quiz_id }),
            json!({ "ok": true, "version": 1 }),
        )
        .await;
    }

    let ids: Vec<String> =
        sqlx::query_scalar("SELECT id FROM quizzes WHERE subject = 'From proposals'")
            .fetch_all(db.connection())
            .await
            .unwrap();
    assert_eq!(ids, [quiz_id]);
    let questions = db.quiz_questions(quiz_id).await;
    let questions = questions.as_array().unwrap();
    assert_eq!(questions.len(), 10);
    for (index, question) in questions.iter().enumerate() {
        assert_eq!(question["question"], format!("proposal-{index}"));
    }
    db.close().await;
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn approve_refuses_an_unseen_version() {
    let db = TestDb::new().await;
    let (tab_a, _a) = db.socket(&db.owner).await;
    let (tab_b, _b) = db.socket(&db.owner).await;
    for (id, target) in [
        ("existing", json!({ "quizzId": QUIZ })),
        ("new", json!({ "newQuizTitle": "New from submission" })),
        ("catalog", json!({ "toCatalog": true })),
    ] {
        db.seed(id).await;
        expect_decision(
            &tab_a,
            EDIT_SUBMISSION,
            json!({ "id": id, "version": 0, "question": question("First revision") }),
            json!({ "ok": true, "version": 1 }),
        )
        .await;
        expect_decision(
            &tab_b,
            EDIT_SUBMISSION,
            json!({ "id": id, "version": 1, "question": question("Second revision") }),
            json!({ "ok": true, "version": 2 }),
        )
        .await;
        let mut payload = target;
        payload["id"] = json!(id);
        payload["version"] = json!(1);
        expect_decision(
            &tab_a,
            APPROVE_SUBMISSION,
            payload.clone(),
            json!({ "error": "errors:submission.changed" }),
        )
        .await;
        let row = db.row(id).await;
        assert_eq!(row["status"], "pending");
        assert_eq!(row["version"], 2);
        assert!(row.get("target").is_none());
        let counts: (i64, i64) = sqlx::query_as(
            "SELECT (SELECT count(*) FROM quizzes), (SELECT count(*) FROM catalog_entries)",
        )
        .fetch_one(db.connection())
        .await
        .unwrap();
        assert_eq!(counts, (1 + i64::from(id == "catalog"), 0));
        assert_eq!(
            db.quiz_questions(QUIZ).await.as_array().unwrap().len(),
            if id == "existing" { 1 } else { 2 }
        );

        payload.as_object_mut().unwrap().remove("version");
        expect_decision(
            &tab_a,
            APPROVE_SUBMISSION,
            payload,
            json!({ "ok": true, "version": 3 }),
        )
        .await;
        assert_eq!(db.row(id).await["question"]["question"], "Second revision");
    }
    db.close().await;
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn every_decision_is_acknowledged() {
    let db = TestDb::new().await;
    db.seed(ID).await;
    let (client, _server) = db.socket(&db.owner).await;
    let error = |key| json!({ "error": key });
    let ok = |version| json!({ "ok": true, "version": version });
    let expect = |event, payload, outcome| expect_decision(&client, event, payload, outcome);
    expect(
        REOPEN_SUBMISSION,
        json!({ "id": ID }),
        error("errors:submission.notDecided"),
    )
    .await;
    expect(
        DELETE_SUBMISSION,
        json!({ "id": ID }),
        error("errors:submission.notDecided"),
    )
    .await;
    expect(
        EDIT_SUBMISSION,
        json!({ "id": ID, "version": 0, "submittedBy": "  Zoe " }),
        ok(1),
    )
    .await;
    expect(
        APPROVE_SUBMISSION,
        json!({ "id": ID, "version": 1, "quizzId": QUIZ }),
        ok(2),
    )
    .await;
    assert_eq!(
        db::get_quiz(&db.pool, QUIZ, Some(db.owner.user_id))
            .await
            .unwrap()
            .unwrap()
            .0
            .questions[1]
            .submitted_by
            .as_deref(),
        Some("Zoe")
    );
    for (event, payload) in [
        (EDIT_SUBMISSION, json!({ "id": ID, "version": 1 })),
        (APPROVE_SUBMISSION, json!({ "id": ID, "toCatalog": true })),
        (REJECT_SUBMISSION, json!({ "id": ID })),
    ] {
        expect(event, payload, error("errors:submission.notPending")).await;
    }
    expect(REOPEN_SUBMISSION, json!({ "id": ID, "version": 2 }), ok(3)).await;
    expect(
        EDIT_SUBMISSION,
        json!({ "id": ID, "version": 3, "submittedBy": null, "category": null }),
        ok(4),
    )
    .await;
    assert_eq!(db.row(ID).await["submittedBy"], "");
    assert!(db.row(ID).await.get("category").is_none());
    let (ack, config) = receive_decision(
        &client,
        APPROVE_SUBMISSION,
        json!({ "id": ID, "version": 4, "newQuizTitle": "Anonymous" }),
    )
    .await;
    let row = db.row(ID).await;
    assert_eq!(row["target"]["subject"], "Anonymous");
    let quiz_id = row["target"]["id"].as_str().unwrap();
    assert_eq!(ack, json!({ "ok": true, "version": 5, "quizId": quiz_id }));
    assert_eq!(config[0], CONFIG);
    assert!(db.quiz_questions(quiz_id).await[0]
        .get("submittedBy")
        .is_none());
    expect(
        REOPEN_SUBMISSION,
        json!({ "id": ID, "keepInTarget": true }),
        ok(6),
    )
    .await;
    expect(
        REJECT_SUBMISSION,
        json!({ "id": ID, "version": 6, "reason": "duplicate" }),
        ok(7),
    )
    .await;
    assert_eq!(db.row(ID).await["rejectionReason"], "duplicate");
    expect(REOPEN_SUBMISSION, json!({ "id": ID, "version": 7 }), ok(8)).await;
    assert!(db.row(ID).await.get("rejectionReason").is_none());

    // The cached UI uses the manager event, without an acknowledgement ID.
    client.emit(REJECT_SUBMISSION, json!({ "id": ID })).await;
    let replies = client.poll_events().await;
    assert_eq!(replies[0].0, CONFIG);
    assert_eq!(replies[0].1["submissions"][0]["status"], "rejected");
    client
        .emit(
            EDIT_SUBMISSION,
            json!({ "id": ID, "question": question("Late") }),
        )
        .await;
    assert_eq!(
        client.poll_events().await,
        vec![(
            SUBMISSION_ERROR.into(),
            json!("errors:submission.notPending")
        )]
    );
    expect(DELETE_SUBMISSION, json!({ "id": ID, "version": 9 }), ok(10)).await;
    expect(
        DELETE_SUBMISSION,
        json!({ "id": ID }),
        error("errors:submission.notFound"),
    )
    .await;
    db.close().await;
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn other_teacher_cannot_touch_a_submission() {
    let db = TestDb::new().await;
    db.seed(ID).await;
    let user_id = db::users::create_user(db.connection(), "other-teacher", "test-only", "user")
        .await
        .unwrap();
    let other = db::users::AuthUser {
        user_id,
        role: "user".into(),
    };
    let (client, _server) = db.socket(&other).await;
    for (event, payload) in [
        (
            EDIT_SUBMISSION,
            json!({ "id": ID, "question": question("Foreign edit") }),
        ),
        (APPROVE_SUBMISSION, json!({ "id": ID, "toCatalog": true })),
        (REJECT_SUBMISSION, json!({ "id": ID })),
    ] {
        expect_decision(
            &client,
            event,
            payload,
            json!({ "error": "errors:submission.notFound" }),
        )
        .await;
    }
    assert_eq!(db.row(ID).await["version"], 0);
    let admin = db::users::AuthUser {
        user_id,
        role: "admin".into(),
    };
    assert_eq!(
        decide(&db.pool, &admin, REJECT_SUBMISSION, &json!({ "id": ID })).await,
        Ok((1, None))
    );
    for event in [REOPEN_SUBMISSION, DELETE_SUBMISSION] {
        expect_decision(
            &client,
            event,
            json!({ "id": ID }),
            json!({ "error": "errors:submission.notFound" }),
        )
        .await;
    }
    assert_eq!(db.row(ID).await["status"], "rejected");
    assert_eq!(db.row(ID).await["version"], 1);
    db.close().await;
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn reopen_takes_the_question_back() {
    let db = TestDb::new().await;
    db.seed(ID).await;
    let action = |event, payload| db.action(event, payload);
    let original = db.quiz_questions(QUIZ).await;
    assert_eq!(
        action(APPROVE_SUBMISSION, json!({ "id": ID, "quizzId": QUIZ })).await,
        Ok(1)
    );
    let appended = db.quiz_questions(QUIZ).await;
    assert_eq!(appended.as_array().unwrap().len(), 2);
    sqlx::query(
        "UPDATE quizzes SET questions = questions || jsonb_build_array(questions->1) WHERE id = $1",
    )
    .bind(QUIZ)
    .execute(db.connection())
    .await
    .unwrap();
    assert_eq!(
        action(REOPEN_SUBMISSION, json!({ "id": ID, "version": 1 })).await,
        Err("errors:submission.targetChanged".into())
    );
    sqlx::query("UPDATE quizzes SET questions = $2 WHERE id = $1")
        .bind(QUIZ)
        .bind(&appended)
        .execute(db.connection())
        .await
        .unwrap();
    assert_eq!(
        action(REOPEN_SUBMISSION, json!({ "id": ID, "version": 1 })).await,
        Ok(2)
    );
    assert_eq!(db.quiz_questions(QUIZ).await, original);
    assert!(db.row(ID).await.get("target").is_none());

    let tags = json!({ "id": ID, "toCatalog": true, "tags": ["extra", "history"] });
    let bad_tags = json!({ "id": ID, "toCatalog": true, "tags": [false] });
    assert_eq!(
        action(APPROVE_SUBMISSION, bad_tags).await,
        Err("errors:catalog.invalid".into())
    );
    assert_eq!(db.row(ID).await["version"], 2);
    assert_eq!(action(APPROVE_SUBMISSION, tags).await, Ok(3));
    let row = db.row(ID).await;
    assert_eq!(row["target"]["kind"], "catalog");
    let catalog_id = row["target"]["id"].as_str().unwrap();
    let tags: Value = sqlx::query_scalar("SELECT tags FROM catalog_entries WHERE id = $1")
        .bind(catalog_id)
        .fetch_one(db.connection())
        .await
        .unwrap();
    assert_eq!(tags, json!(["extra", "history"]));
    assert_eq!(
        action(REOPEN_SUBMISSION, json!({ "id": ID, "version": 3 })).await,
        Ok(4)
    );
    let exists: bool =
        sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM catalog_entries WHERE id = $1)")
            .bind(catalog_id)
            .fetch_one(db.connection())
            .await
            .unwrap();
    assert!(!exists);

    assert_eq!(
        action(APPROVE_SUBMISSION, json!({ "id": ID, "quizzId": QUIZ })).await,
        Ok(5)
    );
    sqlx::query("UPDATE quizzes SET questions = jsonb_set(questions, '{1,question}', to_jsonb('Edited'::text)) WHERE id = $1")
        .bind(QUIZ).execute(db.connection()).await.unwrap();
    let edited = db.quiz_questions(QUIZ).await;
    assert_ne!(edited, appended);
    assert_eq!(
        action(REOPEN_SUBMISSION, json!({ "id": ID, "version": 5 })).await,
        Err("errors:submission.targetChanged".into())
    );
    assert_eq!(db.row(ID).await["status"], "approved");
    assert_eq!(db.row(ID).await["version"], 5);
    assert_eq!(
        action(
            REOPEN_SUBMISSION,
            json!({ "id": ID, "version": 5, "keepInTarget": true })
        )
        .await,
        Ok(6)
    );
    assert_eq!(db.quiz_questions(QUIZ).await, edited);

    assert_eq!(
        action(
            APPROVE_SUBMISSION,
            json!({ "id": ID, "newQuizTitle": "Only question" })
        )
        .await,
        Ok(7)
    );
    let row = db.row(ID).await;
    let new_id = row["target"]["id"].as_str().unwrap();
    assert_eq!(
        action(REOPEN_SUBMISSION, json!({ "id": ID, "version": 7 })).await,
        Err("errors:submission.targetChanged".into())
    );
    assert_eq!(db.quiz_questions(new_id).await.as_array().unwrap().len(), 1);
    sqlx::query("DELETE FROM quizzes WHERE id = $1")
        .bind(new_id)
        .execute(db.connection())
        .await
        .unwrap();
    let row = db.row(ID).await;
    assert_eq!(row["targetDeleted"], true);
    assert_eq!(row["version"], 8);
    assert!(row.get("target").is_none());
    assert_eq!(
        action(REOPEN_SUBMISSION, json!({ "id": ID, "version": 7 })).await,
        Err("errors:submission.changed".into())
    );
    assert_eq!(
        action(REOPEN_SUBMISSION, json!({ "id": ID, "version": 8 })).await,
        Err("errors:submission.targetChanged".into())
    );
    assert_eq!(
        action(REOPEN_SUBMISSION, json!({ "id": ID, "keepInTarget": true })).await,
        Ok(9)
    );

    assert_eq!(
        action(APPROVE_SUBMISSION, json!({ "id": ID, "toCatalog": true })).await,
        Ok(10)
    );
    let catalog = db.row(ID).await;
    let catalog_id = catalog["target"]["id"].as_str().unwrap();
    sqlx::query("UPDATE catalog_entries SET question = $2 WHERE id = $1")
        .bind(catalog_id)
        .bind(question("Changed in catalog"))
        .execute(db.connection())
        .await
        .unwrap();
    assert_eq!(
        action(REOPEN_SUBMISSION, json!({ "id": ID, "version": 10 })).await,
        Err("errors:submission.targetChanged".into())
    );
    db.close().await;
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn pending_submission_cannot_be_deleted() {
    let db = TestDb::new().await;
    db.seed(ID).await;
    let before = db.row(ID).await;
    assert_eq!(
        db.action(DELETE_SUBMISSION, json!({ "id": ID })).await,
        Err("errors:submission.notDecided".into())
    );
    assert_eq!(db.row(ID).await, before);
    db.close().await;
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn deleted_submission_stays_deleted() {
    let db = TestDb::new().await;
    let owner = Some(db.owner.user_id);
    let token = db::users::get_submit_token(&db.pool, db.owner.user_id)
        .await
        .unwrap();
    let (guest, socket, mut ctx, server) =
        connect_with_role(0, "user", "submission-retry", empty_registry().await).await;
    let _server = AbortOnDrop(server);
    ctx.session_token = None;
    ctx.db_pool = db.pool.clone();
    super::super::public::register(&socket, ctx);
    guest
        .emit_with_ack(CHECK_SUBMIT_LINK, Some(json!({ "token": token })))
        .await;
    assert_eq!(guest.poll_packets().await, r#"431[{"ok":true}]"#);
    let payload = json!({
        "id": ID, "token": token, "submittedBy": "Learner",
        "category": "history", "question": question("Original suggestion"),
    });
    let id = db::storage_submission_id(owner, ID);
    guest.emit(SUBMIT_QUESTION, payload.clone()).await;
    let initial = guest.poll_events().await;
    assert_eq!(initial, vec![(SUBMIT_SUCCESS.into(), json!({ "id": ID }))]);
    assert_eq!(
        db.action(
            REJECT_SUBMISSION,
            json!({ "id": id, "reason": "duplicate" })
        )
        .await,
        Ok(1)
    );
    assert_eq!(
        db.action(DELETE_SUBMISSION, json!({ "id": id, "version": 1 }))
            .await,
        Ok(2)
    );
    // A sender that missed the first confirmation repeats the same request.
    guest.emit(SUBMIT_QUESTION, payload).await;
    assert_eq!(guest.poll_events().await, initial);
    assert!(db::get_submissions(&db.pool, owner)
        .await
        .unwrap()
        .is_empty());
    assert!(db::get_submissions_full(&db.pool, owner)
        .await
        .unwrap()
        .is_empty());
    assert!(db::get_submission_by_id(&db.pool, &id, owner)
        .await
        .is_none());
    let (manager, _manager) = db.socket(&db.owner).await;
    manager.emit_without_payload(LIST_SUBMISSIONS).await;
    assert_eq!(
        manager.poll_events().await,
        vec![(SUBMISSIONS_DATA.into(), json!([]))]
    );
    let erased: (Value, bool, bool, bool, bool, i32) = sqlx::query_as(
        "SELECT question, submitted_by IS NULL, category IS NULL, rejection_reason IS NULL,
                deleted_at IS NOT NULL, version FROM submissions WHERE id = $1",
    )
    .bind(&id)
    .fetch_one(db.connection())
    .await
    .unwrap();
    assert_eq!(erased, (json!({}), true, true, true, true, 2));
    db.close().await;
}
