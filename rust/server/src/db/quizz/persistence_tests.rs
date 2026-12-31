use super::*;
use crate::db::{self, users};
use serde_json::json;
use uuid::Uuid;

#[tokio::test]
#[ignore = "requires R1 disposable PostgreSQL"]
async fn r1_quiz_persistence_guards_revisions_and_approval() {
    let connection = crate::migrate::tests::disposable_test_pool().await;
    let id = format!("r1-{}", Uuid::new_v4());
    let owner = users::create_user(&connection, &id, "test-only", "user")
        .await
        .unwrap();
    let other = users::create_user(&connection, &format!("{id}-other"), "test-only", "user")
        .await
        .unwrap();
    let pool = Some(connection.clone());
    let legacy = json!({
        "question": "2+2?", "answers": ["3", "4"], "solutions": 1,
        "cooldown": 5, "time": 20
    });

    let created = create_quiz(
        &pool,
        &id,
        "Übung Brüche",
        json!([legacy]),
        None,
        Some("rz:books"),
        Some(owner),
    )
    .await
    .unwrap();
    let (original, revision) = get_quiz(&pool, &id, Some(owner)).await.unwrap().unwrap();
    assert_eq!(revision, created);
    assert_eq!(original.cover.as_deref(), Some("rz:books"));
    let meta = get_quizzes_meta(&pool, Some(owner)).await;
    assert_eq!(meta[0]["cover"], "rz:books");
    assert!(meta[0].get("questions").is_none());
    assert_eq!(original.subject, "Übung Brüche");
    assert_eq!(original.questions[0].solutions, Some(vec![1]));
    assert_eq!(
        get_quizzes(&pool, Some(owner)).await.get(&id),
        Some(&original)
    );
    assert_eq!(
        get_quiz(&pool, &id, None).await.unwrap().unwrap().0,
        original
    );
    assert!(get_quiz(&pool, &id, Some(other)).await.unwrap().is_none());

    let canonical = serde_json::to_value(&original.questions).unwrap();
    assert_eq!(
        update_quiz_archived(&pool, &id, true, Some(owner))
            .await
            .unwrap(),
        1
    );
    let archived_revision = get_quiz(&pool, &id, Some(owner)).await.unwrap().unwrap().1;
    assert!(archived_revision > created);
    let edit_token = archived_revision.to_rfc3339();
    let (a, b) = tokio::join!(
        update_quiz(
            &pool,
            &id,
            "Version A",
            canonical.clone(),
            None,
            None,
            Some(owner),
            Some(&edit_token)
        ),
        update_quiz(
            &pool,
            &id,
            "Version B",
            canonical.clone(),
            None,
            None,
            Some(owner),
            Some(&edit_token)
        ),
    );
    let (saved_revision, saved_subject) = match (a, b) {
        (Ok(updated), Err(error)) if error == "errors:quizz.conflict" => (updated, "Version A"),
        (Err(error), Ok(updated)) if error == "errors:quizz.conflict" => (updated, "Version B"),
        result => panic!("expected one update and one conflict: {result:?}"),
    };
    let (saved, actual_revision) = get_quiz(&pool, &id, Some(owner)).await.unwrap().unwrap();
    assert_eq!(saved.subject, saved_subject);
    assert_eq!(saved.cover, original.cover);
    assert_eq!(saved.archived, Some(true));
    assert_eq!(saved_revision, actual_revision);
    let edit_token = saved_revision.to_rfc3339();
    assert_eq!(
        update_quiz(
            &pool,
            &id,
            "Foreign",
            canonical.clone(),
            None,
            None,
            Some(other),
            Some(&edit_token)
        )
        .await,
        Err("errors:quizz.notFound".into())
    );
    assert_eq!(
        update_quiz(
            &pool,
            &id,
            "Invalid revision",
            canonical.clone(),
            None,
            None,
            Some(owner),
            Some("stale")
        )
        .await,
        Err("errors:quizz.conflict".into())
    );

    let copy = format!("{id}-copy");
    assert_eq!(
        duplicate_quiz(
            &pool,
            &id,
            Some(owner),
            &copy,
            "Copy",
            canonical.clone(),
            None,
            None,
            true,
            Some(owner),
            &[],
        )
        .await
        .unwrap(),
        copy
    );
    let copied = get_quiz(&pool, &copy, Some(owner))
        .await
        .unwrap()
        .unwrap()
        .0;
    assert_eq!(copied.archived, Some(true));
    assert_eq!(copied.questions, saved.questions);
    assert_eq!(delete_quiz(&pool, &copy, Some(owner)).await.unwrap(), 1);

    let submissions = [format!("{id}-a"), format!("{id}-b")];
    let mut questions = [canonical[0].clone(), canonical[0].clone()];
    for (index, (submission, question)) in submissions.iter().zip(&mut questions).enumerate() {
        question["question"] = json!(format!("New question {index}"));
        db::insert_submission(&pool, submission, "R1 test", question, None, Some(owner))
            .await
            .unwrap();
    }
    assert_eq!(
        append_question_to_quiz(&pool, "missing-r1-quiz", &submissions[0], Some(owner)).await,
        Err("errors:submission.quizzNotFound".into())
    );
    assert_eq!(
        db::get_submission_by_id(&pool, &submissions[0], Some(owner))
            .await
            .unwrap()["status"],
        "pending"
    );
    let (first, second) = tokio::join!(
        append_question_to_quiz(&pool, &id, &submissions[0], Some(owner)),
        append_question_to_quiz(&pool, &id, &submissions[1], Some(owner)),
    );
    first.unwrap();
    second.unwrap();
    assert!(
        append_question_to_quiz(&pool, &id, &submissions[0], Some(owner))
            .await
            .is_err()
    );
    assert_eq!(
        update_quiz(
            &pool,
            &id,
            "Stale editor",
            canonical,
            None,
            None,
            Some(owner),
            Some(&edit_token)
        )
        .await,
        Err("errors:quizz.conflict".into())
    );

    let (updated, updated_revision) = get_quiz(&pool, &id, Some(owner)).await.unwrap().unwrap();
    assert!(updated_revision > saved_revision);
    assert_eq!(updated.subject, saved_subject);
    assert_eq!(updated.questions.len(), 3);
    for (submission, question) in submissions.iter().zip(&questions) {
        assert!(updated
            .questions
            .iter()
            .any(|q| question["question"] == q.question));
        assert_eq!(
            db::get_submission_by_id(&pool, submission, Some(owner))
                .await
                .unwrap()["status"],
            "approved"
        );
    }
    let registry = RwLock::new(GameRegistry::new(&None, updated.clone()).await);
    refresh_quiz(&pool, &registry, &id).await;
    assert_eq!(
        registry.read().await.get_quiz_by_id(&id),
        Some(updated.clone())
    );

    let all_questions = serde_json::to_value(&updated.questions).unwrap();
    update_quiz(
        &pool,
        &id,
        "Legacy editor",
        all_questions.clone(),
        None,
        None,
        Some(owner),
        None,
    )
    .await
    .unwrap();
    assert_eq!(
        get_quiz(&pool, &id, Some(owner))
            .await
            .unwrap()
            .unwrap()
            .0
            .subject,
        "Legacy editor"
    );
    assert_eq!(delete_quiz(&pool, &id, Some(owner)).await.unwrap(), 1);
    assert_eq!(delete_quiz(&pool, &id, Some(owner)).await.unwrap(), 0);
    assert_eq!(
        update_quiz(
            &pool,
            &id,
            "Resurrected",
            all_questions,
            None,
            None,
            Some(owner),
            None
        )
        .await,
        Err("errors:quizz.notFound".into())
    );
    assert!(get_quiz(&pool, &id, Some(owner)).await.unwrap().is_none());

    sqlx::query("DELETE FROM submissions WHERE id = $1 OR id = $2")
        .bind(&submissions[0])
        .bind(&submissions[1])
        .execute(&connection)
        .await
        .unwrap();
    sqlx::query("DELETE FROM users WHERE id = $1 OR id = $2")
        .bind(owner)
        .bind(other)
        .execute(&connection)
        .await
        .unwrap();
    connection.close().await;
    refresh_quiz(&pool, &registry, &id).await;
    assert_eq!(registry.read().await.get_quiz_by_id(&id), Some(updated));
}

async fn duplicate_fixture() -> (Option<PgPool>, String, i64, [i64; 2]) {
    let connection = crate::migrate::tests::disposable_test_pool().await;
    let source = format!("cx02-{}", Uuid::new_v4());
    let owner = users::create_user(&connection, &source, "test-only", "user")
        .await
        .unwrap();
    let pool = Some(connection);
    create_quiz(&pool, &source, "Source", json!([]), None, None, Some(owner))
        .await
        .unwrap();
    let mut labels = [0; 2];
    for (index, label) in labels.iter_mut().enumerate() {
        *label = db::create_label(&pool, &format!("{source}-{index}"), "gray")
            .await
            .unwrap();
    }
    db::assign_labels(&pool, "quizz", &source, &labels)
        .await
        .unwrap();
    (pool, source, owner, labels)
}

async fn assigned_labels(pool: &PgPool, quiz_id: &str) -> Vec<i64> {
    sqlx::query_scalar("SELECT label_id FROM quiz_labels WHERE quiz_id = $1 ORDER BY label_id")
        .bind(quiz_id)
        .fetch_all(pool)
        .await
        .unwrap()
}

async fn remove_duplicate_fixture(
    pool: &Option<PgPool>,
    source: &str,
    copy: &str,
    users: &[i64],
    labels: &[i64],
) {
    for id in [copy, source] {
        delete_quiz(pool, id, None).await.unwrap();
    }
    for label in labels {
        db::delete_label(pool, *label).await.unwrap();
    }
    sqlx::query("DELETE FROM users WHERE id = ANY($1)")
        .bind(users)
        .execute(pool.as_ref().unwrap())
        .await
        .unwrap();
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn duplicate_copies_both_labels_and_preserves_the_source() {
    let (pool, source, owner, labels) = duplicate_fixture().await;
    let copy = format!("{source}-copy");
    let theme = Some("cx02-theme".to_string());
    let (_, label_ids) = get_quiz_for_duplication(&pool, &source, Some(owner))
        .await
        .unwrap()
        .unwrap();
    let result = duplicate_quiz(
        &pool,
        &source,
        Some(owner),
        &copy,
        "Copy",
        json!([]),
        theme.clone(),
        None,
        false,
        Some(owner),
        &label_ids,
    )
    .await;
    let connection = pool.as_ref().unwrap();
    let source_labels = assigned_labels(connection, &source).await;
    let copied_labels = assigned_labels(connection, &copy).await;
    let saved_copy = get_quiz(&pool, &copy, Some(owner)).await.unwrap();
    remove_duplicate_fixture(&pool, &source, &copy, &[owner], &labels).await;

    assert_eq!(result, Ok(copy));
    assert_eq!(source_labels, labels);
    assert_eq!(copied_labels, labels);
    assert_eq!(saved_copy.unwrap().0.theme_id, theme);
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn duplicate_keeps_the_labels_from_the_validated_question_snapshot() {
    let (pool, source, owner, labels) = duplicate_fixture().await;
    let copy = format!("{source}-copy");
    let old_questions = json!([{"question": "Old", "time": 20, "cooldown": 5}]);
    update_quiz(
        &pool,
        &source,
        "Source",
        old_questions,
        None,
        None,
        Some(owner),
        None,
    )
    .await
    .unwrap();
    let (quiz, label_ids) = get_quiz_for_duplication(&pool, &source, Some(owner))
        .await
        .unwrap()
        .unwrap();
    let questions = serde_json::to_value(&quiz.questions).unwrap();

    update_quiz(
        &pool,
        &source,
        "Updated",
        json!([{"question": "New", "time": 20, "cooldown": 5}]),
        None,
        None,
        Some(owner),
        None,
    )
    .await
    .unwrap();
    db::assign_labels(&pool, "quizz", &source, &labels[1..])
        .await
        .unwrap();

    let result = duplicate_quiz(
        &pool,
        &source,
        Some(owner),
        &copy,
        "Copy",
        questions,
        None,
        None,
        false,
        Some(owner),
        &label_ids,
    )
    .await;
    let copied_labels = assigned_labels(pool.as_ref().unwrap(), &copy).await;
    let saved_copy = get_quiz(&pool, &copy, Some(owner)).await.unwrap();
    remove_duplicate_fixture(&pool, &source, &copy, &[owner], &labels).await;

    assert_eq!(result, Ok(copy));
    assert_eq!(saved_copy.unwrap().0.questions, quiz.questions);
    assert_eq!(copied_labels, labels);
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn duplicate_rejects_a_source_owned_by_someone_else() {
    let (pool, source, owner, labels) = duplicate_fixture().await;
    let copy = format!("{source}-copy");
    let other = users::create_user(
        pool.as_ref().unwrap(),
        &format!("{source}-other"),
        "test-only",
        "user",
    )
    .await
    .unwrap();
    assert!(get_quiz_for_duplication(&pool, &source, Some(other))
        .await
        .unwrap()
        .is_none());
    let result = duplicate_quiz(
        &pool,
        &source,
        Some(other),
        &copy,
        "Copy",
        json!([]),
        None,
        None,
        false,
        Some(other),
        &labels,
    )
    .await;
    let saved_copy = get_quiz(&pool, &copy, None).await.unwrap();
    let copied_labels = assigned_labels(pool.as_ref().unwrap(), &copy).await;
    remove_duplicate_fixture(&pool, &source, &copy, &[owner, other], &labels).await;

    assert_eq!(result, Err("errors:quizz.notFound".into()));
    assert!(saved_copy.is_none());
    assert!(copied_labels.is_empty());
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn duplicate_rolls_back_when_copying_labels_fails() {
    let (pool, source, owner, labels) = duplicate_fixture().await;
    let copy = format!("{source}-copy");
    let connection = pool.as_ref().unwrap();
    let constraint = format!("cx02_reject_copy_{}", Uuid::new_v4().simple());
    // Reject one copied assignment at the database, after the quiz insert has succeeded.
    sqlx::query(&format!(
        "ALTER TABLE quiz_labels ADD CONSTRAINT {constraint} \
         CHECK (quiz_id <> '{copy}' OR label_id <> {}) NOT VALID",
        labels[1]
    ))
    .execute(connection)
    .await
    .unwrap();
    let result = duplicate_quiz(
        &pool,
        &source,
        Some(owner),
        &copy,
        "Copy",
        json!([]),
        None,
        None,
        false,
        Some(owner),
        &labels,
    )
    .await;
    sqlx::query(&format!(
        "ALTER TABLE quiz_labels DROP CONSTRAINT {constraint}"
    ))
    .execute(connection)
    .await
    .unwrap();
    let saved_copy = get_quiz(&pool, &copy, None).await.unwrap();
    let copied_labels = assigned_labels(connection, &copy).await;
    remove_duplicate_fixture(&pool, &source, &copy, &[owner], &labels).await;

    assert!(result.unwrap_err().contains(&constraint));
    assert!(saved_copy.is_none());
    assert!(copied_labels.is_empty());
}
