use super::*;
use crate::db::{self, users};
use serde_json::json;
use uuid::Uuid;

#[tokio::test]
#[ignore = "requires R1 disposable PostgreSQL"]
async fn r1_quiz_persistence_guards_revisions_and_approval() {
    let connection = PgPool::connect(&std::env::var("DATABASE_URL").unwrap())
        .await
        .unwrap();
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
        Some(owner),
    )
    .await
    .unwrap();
    let (original, revision) = get_quiz(&pool, &id, Some(owner)).await.unwrap().unwrap();
    assert_eq!(revision, created);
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
            Some(owner),
            Some(&edit_token)
        ),
        update_quiz(
            &pool,
            &id,
            "Version B",
            canonical.clone(),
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
            Some(owner),
            Some("stale")
        )
        .await,
        Err("errors:quizz.conflict".into())
    );

    let copy = format!("{id}-copy");
    assert_eq!(
        duplicate_quiz(&pool, &id, &copy, "Copy", Some(other), Some(other)).await,
        Err("errors:quizz.notFound".into())
    );
    assert_eq!(
        duplicate_quiz(&pool, &id, &copy, "Copy", Some(owner), Some(owner))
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
        append_question_to_quiz(
            &pool,
            "missing-r1-quiz",
            &submissions[0],
            &questions[0],
            Some(owner)
        )
        .await,
        Err("errors:submission.quizzNotFound".into())
    );
    assert_eq!(
        db::get_submission_by_id(&pool, &submissions[0], Some(owner))
            .await
            .unwrap()["status"],
        "pending"
    );
    let (first, second) = tokio::join!(
        append_question_to_quiz(&pool, &id, &submissions[0], &questions[0], Some(owner)),
        append_question_to_quiz(&pool, &id, &submissions[1], &questions[1], Some(owner)),
    );
    first.unwrap();
    second.unwrap();
    assert!(
        append_question_to_quiz(&pool, &id, &submissions[0], &questions[0], Some(owner))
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
