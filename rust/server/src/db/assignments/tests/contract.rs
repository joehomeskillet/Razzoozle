//! The results serialize to the shared examples the web tests read as well.

use super::*;

const CREATED: i64 = 1_800_201_600_000;
const STARTED: i64 = 1_800_288_000_000;
const DEADLINE: i64 = 1_800_291_600_000;

fn examples() -> Value {
    serde_json::from_str(include_str!(
        "../../../../../../packages/common/src/contracts/assignment-examples.json"
    ))
    .unwrap()
}

/// Ids and tokens differ in every run: only their type counts. 0 and 0.0 are the same in JSON.
fn comparable(value: &Value) -> Value {
    const PER_RUN: [&str; 6] = [
        "id",
        "quizzId",
        "classId",
        "studentId",
        "attemptId",
        "token",
    ];
    match value {
        Value::Object(fields) => fields
            .iter()
            .map(|(key, value)| {
                let value = match value {
                    Value::Number(_) if PER_RUN.contains(&key.as_str()) => json!("number"),
                    Value::String(_) if PER_RUN.contains(&key.as_str()) => json!("string"),
                    value => comparable(value),
                };
                (key.clone(), value)
            })
            .collect::<serde_json::Map<_, _>>()
            .into(),
        Value::Array(items) => items.iter().map(comparable).collect::<Vec<_>>().into(),
        Value::Number(number) => json!(number.as_f64()),
        value => value.clone(),
    }
}

#[track_caller]
fn assert_example(actual: impl serde::Serialize, route: &str, index: usize) {
    let mut example = examples()[route]["success"][index]["body"].clone();
    // The route adds the questions in the solo wire format, see OpenAttempt.
    match route {
        "attempt" => drop(example.as_object_mut().unwrap().remove("questions")),
        "login" => {
            if let Some(open) = example["open"].as_object_mut() {
                open.remove("questions");
            }
        }
        _ => {}
    }
    let actual = serde_json::to_value(actual).unwrap();
    assert_eq!(comparable(&actual), comparable(&example), "{route} {index}");
}

/// The quiz of the examples.
fn questions() -> Value {
    examples()["study"]["success"][0]["body"]["questions"].clone()
}

#[test]
fn every_error_code_belongs_to_its_routes() {
    use AssignmentError::*;
    let examples = examples();
    for (error, routes) in [
        (
            InvalidRequest,
            &["login", "answer", "submit", "create", "patch"][..],
        ),
        (DeadlineInPast, &["create", "patch"]),
        (AttemptsOutOfRange, &["create", "patch"]),
        (
            NotFound,
            &[
                "get", "login", "submit", "create", "results", "patch", "delete", "unlock",
            ],
        ),
        (QuizNotFound, &["create"]),
        (ClassNotFound, &["create"]),
        (ClassInactive, &["create"]),
        (ClassEmpty, &["create"]),
        (IdConflict, &["create"]),
        (Invalid, &["login"]),
        (
            Locked {
                retry_after_seconds: 1,
            },
            &["login"],
        ),
        (LoginRequired, &["attempt", "answer", "submit"]),
        (Closed, &["attempt"]),
        (AttemptLimit, &["attempt"]),
        (AttemptNotFound, &["answer"]),
        (AttemptSubmitted, &["answer"]),
        (AttemptEmpty, &["submit"]),
        (AssignmentClosed, &["answer", "submit"]),
        (
            Database(sqlx::Error::RowNotFound),
            &["login", "attempt", "answer", "submit", "create"],
        ),
    ] {
        for route in routes {
            let codes = examples[route]["errors"].as_array().unwrap();
            assert!(
                codes.iter().any(|example| example["code"] == error.code()),
                "{route}: {}",
                error.code()
            );
        }
    }
}

#[test]
fn requests_are_read_as_in_the_examples() {
    let examples = examples();
    let body = |route: &str| examples[route]["request"]["body"].clone();
    let new: NewAssignment = serde_json::from_value(body("create")).unwrap();
    assert_eq!((new.deadline, new.max_attempts), (Some(DEADLINE), Some(2)));
    let patch: AssignmentPatch = serde_json::from_value(body("patch")).unwrap();
    assert_eq!((patch.close_now, patch.deadline), (Some(true), None));
    let answer: AnswerRequest = serde_json::from_value(body("answer")).unwrap();
    assert_eq!((answer.attempt_id, answer.answer_id), (19, Some(0.0)));

    // null and missing mean different things, and unknown fields are refused.
    let patch: AssignmentPatch = serde_json::from_value(json!({"deadline": null})).unwrap();
    assert_eq!((patch.deadline, patch.max_attempts), (Some(None), None));
    let mut create = body("create");
    create["deadline"] = Value::Null;
    assert!(serde_json::from_value::<NewAssignment>(create.clone()).is_ok());
    create.as_object_mut().unwrap().remove("deadline");
    assert!(serde_json::from_value::<NewAssignment>(create).is_err());
    let extra = json!({"attemptId": 1, "questionIndex": 0, "correct": true});
    assert!(serde_json::from_value::<AnswerRequest>(extra).is_err());
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn an_assignment_in_progress_matches_the_examples() {
    let f = Fixture::at(questions(), CREATED).await;
    let new = NewAssignment {
        deadline: Some(DEADLINE),
        max_attempts: Some(2),
        ..f.new_assignment()
    };
    assert_example(
        create(&f.pool, &f.teacher, &new).await.unwrap(),
        "create",
        0,
    );
    let listed = list(&f.pool, &f.teacher, Some(&f.run)).await.unwrap();
    assert_example(json!({"assignments": listed}), "list", 0);
    let id = &new.id;
    assert_example(public_view(&f.pool, id).await.unwrap(), "get", 0);

    f.set_clock(STARTED).await;
    let session = f.login(id).await;
    assert_example(&session, "login", 0);
    let token = &session.token;
    let open = start_attempt(&f.pool, id, token).await.unwrap();
    assert_example(&open, "attempt", 0);
    assert_eq!(serde_json::to_value(&open.questions).unwrap(), questions());
    let first = open.attempt_id;
    assert_example(
        f.answer(id, token, first, 0, 0.0).await.unwrap(),
        "answer",
        0,
    );
    assert_example(
        f.answer(id, token, first, 0, 0.0).await.unwrap(),
        "answer",
        1,
    );
    assert_example(
        start_attempt(&f.pool, id, token).await.unwrap(),
        "attempt",
        1,
    );
    let session = f.login(id).await;
    assert_example(&session, "login", 1);
    let token = &session.token;
    assert_example(
        f.answer(id, token, first, 1, 1.0).await.unwrap(),
        "answer",
        2,
    );
    assert_example(
        submit(&f.pool, id, token, first).await.unwrap(),
        "submit",
        0,
    );
    assert_example(report(&f.pool, &f.teacher, id).await.unwrap(), "results", 0);

    let (token, second) = f.begin(id, &[0.0, 1.0]).await;
    submit(&f.pool, id, &token, second).await.unwrap();
    assert_example(f.login(id).await, "login", 3);
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn an_assignment_after_its_deadline_matches_the_examples() {
    let f = Fixture::at(questions(), CREATED).await;
    let id = f.assign(Some(DEADLINE), Some(2)).await;
    let untouched = f.assign(Some(DEADLINE), Some(2)).await;
    f.set_clock(STARTED).await;
    assert_example(f.close(&untouched).await, "patch", 0);
    let (token, attempt) = f.begin(&id, &[0.0, 1.0]).await;
    f.set_clock(DEADLINE).await;
    let ended = submit(&f.pool, &id, &token, attempt).await.unwrap();
    assert_example(ended, "submit", 1);
    let mut session = f.login(&id).await;
    // The example logs in before the deadline it shows as over.
    assert_eq!(session.expires_at, DEADLINE + 7_200_000);
    session.expires_at = STARTED + 7_200_000;
    assert_example(session, "login", 2);

    crate::db::set_class_active(&f.db, f.class_id, false, None)
        .await
        .unwrap();
    assert_example(public_view(&f.pool, &id).await.unwrap(), "get", 1);
    f.cleanup().await;
}
