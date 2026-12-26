//! The fixed question set: scoring, evaluation and solutions read nothing else.

use super::*;
use crate::db::set_class_active;
use crate::http::solo::shuffled_sequencing_items;
use razzoozle_protocol::quizz::SequencingItem;

fn sequencing() -> Value {
    json!({"question": "Order?", "type": "sequencing", "cooldown": 5, "time": 20,
           "items": [{"id": "item-0", "label": "One"}, {"id": "item-1", "label": "Two"},
                     {"id": "item-2", "label": "Three"}],
           "correctOrder": ["item-0", "item-1", "item-2"]})
}

/// What a child sends: the wire ids for these labels, in this order.
fn sequencing_answer(assignment: &str, attempt_id: i64, labels: [&str; 3]) -> AnswerRequest {
    let items: Vec<SequencingItem> = serde_json::from_value(sequencing()["items"].clone()).unwrap();
    let wire = shuffled_sequencing_items(assignment, 0, &items);
    let ids: Vec<&str> = labels
        .iter()
        .map(|label| wire.iter().find(|item| item.label == *label).unwrap())
        .map(|item| item.id.as_str())
        .collect();
    AnswerRequest {
        attempt_id,
        answer_text: Some(serde_json::to_string(&ids).unwrap()),
        ..Default::default()
    }
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn later_quiz_changes_do_not_reach_the_assignment() {
    let f = Fixture::new(json!([choice(), slider(), poll()])).await;
    let assignment = f.assign(None, None).await;
    let (token, attempt) = f.begin(&assignment, &[0.0, 50.0]).await;
    sqlx::query("UPDATE quizzes SET subject = 'Neu', questions = $2 WHERE id = $1")
        .bind(&f.run)
        .bind(json!([poll(), choice()]))
        .execute(&f.pool)
        .await
        .unwrap();
    let last = f
        .answer(&assignment, &token, attempt, 2, 1.0)
        .await
        .unwrap();
    assert_eq!((last.verdict.correct, last.verdict.points), (None, None));
    submit(&f.pool, &assignment, &token, attempt).await.unwrap();

    let row = report(&f.pool, &f.teacher, &assignment).await.unwrap();
    assert_eq!(row.assignment.quiz_subject, "Bruchrechnen 1");
    let titles: Vec<_> = row
        .questions
        .iter()
        .map(|q| (q.title.as_str(), q.scored))
        .collect();
    assert_eq!(
        titles,
        [("½ + ¼?", true), ("Half of 100?", true), ("Sure?", false)]
    );
    let points: Vec<_> = row.students[0].attempts[0]
        .answers
        .iter()
        .map(|a| a.points)
        .collect();
    assert_eq!(points, [Some(1000), Some(1000), None]);
    f.close(&assignment).await;
    let session = f.login(&assignment).await.student_state;
    let review = session.availability.review.unwrap();
    assert_eq!(
        serde_json::to_value(&review.questions[0]).unwrap(),
        choice()
    );
    let given: Vec<_> = review.answers.iter().map(|a| a.answer.answer_id).collect();
    assert_eq!(given, [Some(0.0), Some(50.0), Some(1.0)]);

    // Even a closed assignment protects the quiz and its saved attempts.
    let delete_quiz = || crate::db::delete_quiz(&f.db, &f.run, Some(f.teacher.user_id));
    let refused = delete_quiz().await.unwrap_err();
    assert!(crate::db::get_quiz(&f.db, &f.run, Some(f.teacher.user_id))
        .await
        .unwrap()
        .is_some());
    let after = report(&f.pool, &f.teacher, &assignment).await.unwrap();
    assert_eq!(after.students, row.students);
    delete(&f.pool, &f.teacher, &assignment).await.unwrap();
    assert_eq!(delete_quiz().await.unwrap(), 1);
    f.cleanup().await;
    assert_eq!(refused, "errors:assignments.hasAssignments");
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn a_slider_within_the_tolerance_is_correct_below_full_points() {
    let f = Fixture::new(json!([slider()])).await;
    let assignment = f.assign(None, None).await;
    let (token, attempt) = f.begin(&assignment, &[52.0]).await;
    let done = submit(&f.pool, &assignment, &token, attempt).await.unwrap();
    assert_eq!((done.outcome.score, done.outcome.correct_count), (980, 1));
    let row = report(&f.pool, &f.teacher, &assignment).await.unwrap();
    let verdict = row.students[0].attempts[0].answers[0];
    assert_eq!((verdict.correct, verdict.points), (Some(true), Some(980)));
    f.cleanup().await;
}

/// The saved answer carries the stored ids, so a new wire key cannot change it.
#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn a_sequencing_answer_is_saved_without_wire_ids() {
    let f = Fixture::new(json!([sequencing()])).await;
    let assignment = f.assign(None, None).await;
    let (token, attempt) = f.begin(&assignment, &[]).await;

    // Ids from another key or quiz: refused instead of scored as wrong.
    for foreign in [
        r#"["v2:0000000000000000"]"#,
        r#"["item-0","item-1","item-2"]"#,
        "x",
    ] {
        let request = AnswerRequest {
            attempt_id: attempt,
            answer_text: Some(foreign.into()),
            ..Default::default()
        };
        let refused = answer(&f.pool, &assignment, &token, &request).await;
        assert_eq!(code(&refused), "invalid_request", "{foreign}");
    }
    let request = sequencing_answer(&assignment, attempt, ["One", "Two", "Three"]);
    let saved = answer(&f.pool, &assignment, &token, &request)
        .await
        .unwrap();
    assert_eq!((saved.stored, saved.verdict.points), (false, Some(1000)));
    submit(&f.pool, &assignment, &token, attempt).await.unwrap();
    f.close(&assignment).await;
    let session = f.login(&assignment).await.student_state;
    let review = session.availability.review.unwrap();
    assert_eq!(
        review.answers[0].answer.answer_text.as_deref(),
        Some(r#"["item-0","item-1","item-2"]"#)
    );
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn an_unusable_answer_is_not_saved() {
    let f = Fixture::new(json!([choice(), poll()])).await;
    let assignment = f.assign(None, None).await;
    let (token, attempt) = f.begin(&assignment, &[]).await;
    let long = "x".repeat(crate::state::SOLO_SCORE_ANSWER_TEXT_MAX + 1);
    for refused in [
        json!({"questionIndex": 2, "answerId": 0}),
        json!({"questionIndex": 0, "answerId": 0.5}),
        json!({"questionIndex": 0, "answerIds": [0, 1, 0]}),
        json!({"questionIndex": 0, "answerText": long}),
        json!({"questionIndex": 0, "answerText": "a\u{0}b"}),
    ] {
        let mut request = refused.clone();
        request["attemptId"] = attempt.into();
        let request = serde_json::from_value(request).unwrap();
        let result = answer(&f.pool, &assignment, &token, &request).await;
        assert_eq!(
            code(&result),
            "invalid_request",
            "{:.60}",
            refused.to_string()
        );
    }
    // Time ran out without an entry: a wrong answer, but an answer.
    let nothing = AnswerRequest {
        attempt_id: attempt,
        ..Default::default()
    };
    let saved = answer(&f.pool, &assignment, &token, &nothing)
        .await
        .unwrap();
    assert_eq!((saved.stored, saved.verdict.correct), (false, Some(false)));
    let open = start_attempt(&f.pool, &assignment, &token).await.unwrap();
    assert_eq!(open.answers.len(), 1);
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn unscored_questions_do_not_count() {
    let mut practice = choice();
    practice["practice"] = true.into();
    let f = Fixture::new(json!([poll(), practice])).await;
    let assignment = f.assign(None, Some(1)).await;
    let (token, attempt) = f.begin(&assignment, &[0.0, 1.0]).await;
    let done = submit(&f.pool, &assignment, &token, attempt)
        .await
        .unwrap()
        .outcome;
    assert_eq!((done.score, done.max_score, done.scored_count), (0, 0, 0));
    assert_eq!((done.answered_count, done.question_count), (2, 2));
    let row = report(&f.pool, &f.teacher, &assignment).await.unwrap();
    assert_eq!(
        (row.assignment.max_score, row.assignment.submitted_count),
        (0, 1)
    );
    assert!(row.students[0].attempts[0]
        .answers
        .iter()
        .all(|a| a.correct.is_none()));
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn the_review_shows_the_best_attempt_and_the_later_one_on_a_tie() {
    let f = Fixture::new(json!([choice(), poll()])).await;
    let assignment = f.assign(None, None).await;
    // Option of the unscored question tells the attempts apart.
    for answers in [[0.0, 0.0], [0.0, 1.0], [1.0, 0.0]] {
        let (token, attempt) = f.begin(&assignment, &answers).await;
        submit(&f.pool, &assignment, &token, attempt).await.unwrap();
    }
    let session = f.login(&assignment).await.student_state;
    assert_eq!(
        (session.outcomes.len(), session.availability.review),
        (3, None)
    );
    f.close(&assignment).await;
    let session = f.login(&assignment).await.student_state;
    let review = session.availability.review.unwrap();
    let given: Vec<_> = review.answers.iter().map(|a| a.answer.answer_id).collect();
    assert_eq!(given, [Some(0.0), Some(1.0)]);
    let numbers: Vec<_> = session
        .outcomes
        .iter()
        .map(|o| (o.number, o.score))
        .collect();
    assert_eq!(numbers, [(1, 1000), (2, 1000), (3, 0)]);
    f.cleanup().await;
}

/// Solutions appear once no assignment for the quiz is open, whichever class it is for.
#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn solutions_wait_for_every_assignment_of_the_quiz() {
    let f = Fixture::new(json!([choice()])).await;
    let locked = || async {
        quiz_locked_by_assignment(&f.pool, &f.run, None)
            .await
            .unwrap()
    };
    assert!(!locked().await);
    let assignment = f.assign(None, None).await;
    let other = f.assign(None, None).await;
    let (token, attempt) = f.begin(&assignment, &[1.0]).await;
    submit(&f.pool, &assignment, &token, attempt).await.unwrap();
    let review = || async {
        let result = submit(&f.pool, &assignment, &token, attempt).await;
        result.unwrap().availability.review
    };
    f.close(&assignment).await;
    assert!(locked().await && review().await.is_none());
    f.close(&other).await;
    assert!(!locked().await && review().await.is_some());

    f.patch(&assignment, json!({"showSolutions": false}))
        .await
        .unwrap();
    assert_eq!(review().await, None);

    // An assignment nobody can use any more still locks until it is closed or deleted.
    f.patch(&other, json!({"deadline": null})).await.unwrap();
    set_class_active(&f.db, f.class_id, false, None)
        .await
        .unwrap();
    assert!(locked().await);
    delete(&f.pool, &f.teacher, &other).await.unwrap();
    assert!(!locked().await);
    f.cleanup().await;
}
