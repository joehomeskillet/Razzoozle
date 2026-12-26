use super::*;

// Keep every key, null and array entry. Only clock values, generated IDs and tokens vary.
fn comparable(value: &Value) -> Value {
    match value {
        Value::Object(fields) => fields
            .iter()
            .map(|(key, value)| {
                let comparable = match key.as_str() {
                    "id" | "quizzId" | "token" => {
                        json!(value.as_str().is_some_and(|s| !s.is_empty()))
                    }
                    "classId" | "studentId" | "attemptId" | "createdAt" | "deadline"
                    | "expiresAt" | "submittedAt" => json!(value.as_i64().is_some_and(|n| n > 0)),
                    _ => comparable(value),
                };
                (key.clone(), comparable)
            })
            .collect(),
        Value::Array(items) => items.iter().map(comparable).collect(),
        Value::Number(n) => json!(n.as_f64()),
        v => v.clone(),
    }
}

impl Client {
    pub(super) async fn success(
        &self,
        route: &str,
        token: &str,
        request: Value,
        index: usize,
    ) -> Value {
        let case = &examples()[route]["success"][index];
        let data = self
            .send(
                route,
                token,
                request,
                case["status"].as_u64().unwrap() as u16,
            )
            .await;
        assert_eq!(
            comparable(&data),
            comparable(&case["body"]),
            "{route} {index}"
        );
        data
    }
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn partial_outcomes_are_opt_in_on_all_four_routes() {
    let f = Fixture::new().await;
    let c = &f.client;
    let mut questions = examples()["study"]["success"][0]["body"]["questions"]
        .as_array()
        .unwrap()
        .clone();
    questions.push(json!({
        "question": "Match the capitals", "type": "matching", "time": 20, "cooldown": 5,
        "leftItems": [
            {"label": "France", "options": ["Paris", "Rome"], "correctIndex": 0},
            {"label": "Italy", "options": ["Rome", "Paris"], "correctIndex": 0}
        ]
    }));
    questions.push(questions[2].clone());
    sqlx::query("UPDATE quizzes SET questions = $2 WHERE id = $1")
        .bind(&f.quiz)
        .bind(json!(questions))
        .execute(&f.pool)
        .await
        .unwrap();
    f.create().await;
    let login = f.login().await;
    let token = login["token"].as_str().unwrap();
    let attempt = c.send("attempt", token, json!({}), 200).await;
    let id = &attempt["attemptId"];
    for (index, input, correct, points) in [
        (0, json!({"answerId": 0}), json!(true), json!(1000)),
        (1, json!({"answerId": 1}), Value::Null, Value::Null),
        (2, json!({"answerText": "[0,1]"}), json!(false), json!(500)),
        (3, json!({"answerText": "[1,1]"}), json!(false), json!(0)),
    ] {
        let mut input = input;
        input["attemptId"] = id.clone();
        input["questionIndex"] = json!(index);
        let answer = c.send("answer", token, input, 200).await;
        assert_eq!(
            (answer["correct"].clone(), answer["points"].clone()),
            (correct, points)
        );
    }
    let submit = json!({"attemptId": id});
    let legacy = c
        .send_with_student_state("submit", token, submit.clone(), 200, false)
        .await;
    let extended = c.send("submit", token, submit, 200).await;
    assert_eq!(extended["outcome"]["partialCount"], 1);
    assert_eq!(
        legacy["outcome"],
        json!({
            "attemptId": id, "number": 1, "score": 1500, "maxScore": 3000, "correctCount": 1,
            "scoredCount": 3, "answeredCount": 4, "questionCount": 4,
            "submittedAt": extended["outcome"]["submittedAt"], "endedByDeadline": false
        })
    );

    let state = c.send("session", token, Value::Null, 200).await;
    assert_eq!(state["outcomes"][0], extended["outcome"]);
    let old_state = c
        .send_with_student_state("session", token, Value::Null, 200, false)
        .await;
    assert_eq!(old_state["outcomes"][0], legacy["outcome"]);
    let old_login = c
        .send_with_student_state("login", "", f.credentials(), 200, false)
        .await;
    assert_eq!(old_login["outcomes"][0], legacy["outcome"]);
    assert_eq!(f.login().await["outcomes"][0], extended["outcome"]);

    let old_report = c
        .send_with_student_state("results", &f.teacher, Value::Null, 200, false)
        .await;
    let report = c.send("results", &f.teacher, Value::Null, 200).await;
    let old_attempt = &old_report["students"][0]["attempts"][0];
    let attempt = &report["students"][0]["attempts"][0];
    assert_eq!(attempt["partialCount"], 1);
    assert!(old_attempt.get("partialCount").is_none());
    assert_eq!(old_attempt["answers"], attempt["answers"]);
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn open_attempt_resume_submit_limit_and_delete() {
    let f = Fixture::new().await;
    let c = &f.client;
    let teacher = &f.teacher;
    let create = f.create_body();
    let summary = c.success("create", teacher, create.clone(), 0).await;
    assert_eq!(c.success("create", teacher, create, 0).await, summary);
    c.success("list", teacher, json!({"quizzId":f.quiz}), 0)
        .await;
    c.success("get", "", Value::Null, 0).await;
    let mut login = c.success("login", "", f.credentials(), 0).await;
    for number in 1..=2 {
        let token = login["token"].as_str().unwrap();
        let attempt = if number == 1 {
            c.success("attempt", token, json!({}), 0).await
        } else {
            c.send("attempt", token, json!({}), 200).await
        };
        let id = &attempt["attemptId"];
        let submit = json!({"attemptId": id});
        c.error("submit", token, submit.clone(), "attempt_empty")
            .await;
        let mut answer = body("answer");
        answer["attemptId"] = id.clone();
        c.success("answer", token, answer.clone(), 0).await;
        answer["answerId"] = json!(1);
        c.success("answer", token, answer.clone(), 1).await;
        if number == 1 {
            c.success("attempt", token, json!({}), 1).await;
            login = c.success("login", "", f.credentials(), 1).await;
            assert_eq!(login["open"]["attemptId"], *id);
        }
        let token = login["token"].as_str().unwrap();
        answer["questionIndex"] = json!(1);
        c.success("answer", token, answer, 2).await;
        let result = if number == 1 {
            let result = c.success("submit", token, submit.clone(), 0).await;
            c.success("results", teacher, Value::Null, 0).await;
            result
        } else {
            c.send("submit", token, submit.clone(), 200).await
        };
        assert_eq!(c.send("submit", token, submit, 200).await, result);
    }
    let login = c.success("login", "", f.credentials(), 3).await;
    let token = login["token"].as_str().unwrap();
    c.error("attempt", token, json!({}), "attempt_limit").await;
    c.success("logout", token, json!({}), 0).await;
    c.success("delete", teacher, Value::Null, 0).await;
    c.error("get", "", Value::Null, "not_found").await;
    for table in ["assignment_access", "assignment_attempts"] {
        let count: i64 = sqlx::query_scalar(&format!(
            "SELECT count(*) FROM {table} WHERE assignment_id = $1"
        ))
        .bind(&c.id)
        .fetch_one(&f.pool)
        .await
        .unwrap();
        assert_eq!(count, 0, "{table}");
    }
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn login_and_session_report_the_teacher_setting_to_new_clients() {
    let f = Fixture::new().await;
    let c = &f.client;
    f.create().await;
    let legacy = c
        .send_with_student_state("login", "", f.credentials(), 200, false)
        .await;
    let old_token = legacy["token"].as_str().unwrap();
    let old_state = c
        .send_with_student_state("session", old_token, Value::Null, 200, false)
        .await;
    let login = f.login().await;
    let token = login["token"].as_str().unwrap();
    let enabled = c.send("session", token, Value::Null, 200).await;
    c.send("patch", &f.teacher, json!({"showSolutions": false}), 200)
        .await;
    let disabled = c.send("session", token, Value::Null, 200).await;
    let next_login = f.login().await;
    f.cleanup().await;

    assert!(legacy.get("showSolutions").is_none());
    assert!(old_state.get("showSolutions").is_none());
    assert_eq!(login["showSolutions"], true);
    assert_eq!(enabled["showSolutions"], true);
    assert_eq!(disabled["showSolutions"], false);
    assert_eq!(next_login["showSolutions"], false);
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn session_reports_the_contract_without_changing_access_or_attempts() {
    let f = Fixture::new().await;
    let c = &f.client;
    let request = f.create_body();
    c.send("create", &f.teacher, request.clone(), 200).await;
    let login = f.login().await;
    let token = login["token"].as_str().unwrap();
    let mut login_state = login.clone();
    let fields = login_state.as_object_mut().unwrap();
    fields.remove("token");
    fields.remove("expiresAt");
    let expiry = || {
        sqlx::query_scalar::<_, chrono::DateTime<chrono::Utc>>(
            "SELECT token_expires_at FROM assignment_access WHERE assignment_id = $1 AND student_id = $2",
        )
        .bind(&c.id)
        .bind(f.student)
        .fetch_one(&f.pool)
    };
    let before = expiry().await.unwrap();
    assert_eq!(
        c.success("session", token, body("session"), 0).await,
        login_state
    );
    assert_eq!(expiry().await.unwrap(), before);

    let open = c.success("attempt", token, json!({}), 0).await;
    let mut answer = body("answer");
    answer["attemptId"] = open["attemptId"].clone();
    c.success("answer", token, answer.clone(), 0).await;
    let before = expiry().await.unwrap();
    let answered = c.success("session", token, body("session"), 1).await;
    assert_eq!(answered["open"]["attemptId"], open["attemptId"]);
    for _ in 0..3 {
        assert_eq!(
            c.send("session", token, body("session"), 200).await,
            answered
        );
    }
    assert_eq!(expiry().await.unwrap(), before);

    answer["questionIndex"] = json!(1);
    answer["answerId"] = json!(1);
    c.success("answer", token, answer, 2).await;
    let before = expiry().await.unwrap();
    let closed = c.send("patch", &f.teacher, body("patch"), 200).await;
    let ended = c.success("session", token, body("session"), 2).await;
    assert_eq!(ended["outcomes"][0]["submittedAt"], closed["deadline"]);
    c.send(
        "patch",
        &f.teacher,
        json!({"deadline":request["deadline"]}),
        200,
    )
    .await;
    let reopened = c.send("session", token, body("session"), 200).await;
    assert_eq!(reopened["open"]["attemptId"], open["attemptId"]);
    assert_eq!(reopened["open"]["questions"], answered["open"]["questions"]);
    assert_eq!(reopened["open"]["answers"].as_array().unwrap().len(), 2);
    assert_eq!(reopened["outcomes"], json!([]));
    assert_eq!(reopened["review"], Value::Null);
    assert_eq!(expiry().await.unwrap(), before);

    c.success("submit", token, json!({"attemptId":open["attemptId"]}), 0)
        .await;
    let next = c.send("attempt", token, json!({}), 200).await;
    for (index, choice) in [(0, 0), (1, 1)] {
        c.send(
            "answer",
            token,
            json!({
                "attemptId":next["attemptId"], "questionIndex":index, "answerId":choice
            }),
            200,
        )
        .await;
    }
    c.send("submit", token, json!({"attemptId":next["attemptId"]}), 200)
        .await;
    c.success("session", token, body("session"), 3).await;
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn deadline_distinguishes_empty_and_answered_attempts() {
    let f = Fixture::new().await;
    let c = &f.client;
    f.create().await;
    let login = f.login().await;
    let token = login["token"].as_str().unwrap();
    let open = c.send("attempt", token, json!({}), 200).await;
    let submit = json!({"attemptId": open["attemptId"]});
    let mut answer = body("answer");
    answer["attemptId"] = open["attemptId"].clone();
    c.success("patch", &f.teacher, body("patch"), 0).await;
    c.error("attempt", token, json!({}), "closed").await;
    c.error("answer", token, answer.clone(), "assignment_closed")
        .await;
    c.error("submit", token, submit.clone(), "assignment_closed")
        .await;

    let reopened = c
        .send("patch", &f.teacher, json!({"deadline":null}), 200)
        .await;
    assert!(reopened["deadline"].is_null());
    c.success("answer", token, answer.clone(), 0).await;
    let mut poll = examples()["answer"]["success"][2]["request"]["body"].clone();
    poll["attemptId"] = open["attemptId"].clone();
    c.success("answer", token, poll, 2).await;
    let closed = c.send("patch", &f.teacher, body("patch"), 200).await;
    answer["answerId"] = json!(1);
    c.success("answer", token, answer, 1).await;
    let result = c.success("submit", token, submit, 1).await;
    assert_eq!(result["outcome"]["submittedAt"], closed["deadline"]);
    c.success("login", "", f.credentials(), 2).await;
    db::set_class_active(&Some(f.pool.clone()), f.class, false, None)
        .await
        .unwrap();
    c.success("get", "", Value::Null, 1).await;
    c.error("login", "", f.credentials(), "invalid").await;
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn attempt_errors_and_retries_keep_the_first_verdict() {
    let f = Fixture::new().await;
    let c = &f.client;
    f.create().await;
    let login = f.login().await;
    let token = login["token"].as_str().unwrap();
    let open = c.send("attempt", token, json!({}), 200).await;
    let id = &open["attemptId"];
    let missing = id.as_i64().unwrap() + 1;
    c.error(
        "answer",
        token,
        json!({"attemptId":missing,"questionIndex":0}),
        "attempt_not_found",
    )
    .await;
    c.error("submit", token, json!({"attemptId":missing}), "not_found")
        .await;
    c.error("submit", token, json!({}), "invalid_request").await;
    c.error("answer", token, json!({}), "invalid_request").await;
    assert_eq!(c.send("attempt", token, json!({}), 200).await, open);
    for request in [
        json!({"attemptId":id,"questionIndex":0,"answerId":null}),
        json!({"attemptId":id,"questionIndex":0,"correct":true}),
        json!({"attemptId":id,"questionIndex":99}),
    ] {
        c.error("answer", token, request, "invalid_request").await;
    }
    let mut answer = json!({"attemptId":id,"questionIndex":0,"answerId":0});
    c.success("answer", token, answer.clone(), 0).await;
    let request = json!({"attemptId":id});
    let result = c.send("submit", token, request.clone(), 200).await;
    c.send("patch", &f.teacher, body("patch"), 200).await;
    answer["answerId"] = json!(1);
    c.success("answer", token, answer.clone(), 1).await;
    answer["questionIndex"] = json!(1);
    c.error("answer", token, answer, "attempt_submitted").await;
    let retry = c.send("submit", token, request, 200).await;
    assert_eq!(result["outcome"], retry["outcome"]);
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn create_and_patch_reject_invalid_input_and_class_states() {
    let f = Fixture::new().await;
    let c = &f.client;
    let teacher = &f.teacher;
    let create = f.create_body();
    for (field, value, code) in [
        ("id", json!("bad"), "invalid_request"),
        ("ownerId", json!(f.owner), "invalid_request"),
        ("classId", json!(f.class + 1), "class_not_found"),
        ("quizzId", json!(unique()), "quiz_not_found"),
        ("deadline", json!(1), "deadline_in_past"),
        ("maxAttempts", json!(0), "attempts_out_of_range"),
    ] {
        let mut bad = create.clone();
        bad[field] = value;
        c.error("create", teacher, bad, code).await;
    }
    let db = Some(f.pool.clone());
    db::set_class_active(&db, f.class, false, None)
        .await
        .unwrap();
    c.error("create", teacher, create.clone(), "class_inactive")
        .await;
    db::set_class_active(&db, f.class, true, None)
        .await
        .unwrap();
    db::set_student_active(&db, f.student, false, None)
        .await
        .unwrap();
    c.error("create", teacher, create.clone(), "class_empty")
        .await;
    db::set_student_active(&db, f.student, true, None)
        .await
        .unwrap();

    let summary = f.create().await;
    let mut retry = create;
    retry["maxAttempts"] = Value::Null;
    retry["showSolutions"] = json!(false);
    assert_eq!(c.send("create", teacher, retry.clone(), 200).await, summary);
    retry["quizzId"] = json!(unique());
    c.error("create", teacher, retry, "id_conflict").await;
    for (patch, code) in [
        (json!({"closeNow":true,"deadline":null}), "invalid_request"),
        (json!({"closeNow":false}), "invalid_request"),
        (json!({"showSolutions":null}), "invalid_request"),
        (json!({"deadline":1}), "deadline_in_past"),
        (json!({"maxAttempts":21}), "attempts_out_of_range"),
    ] {
        c.error("patch", teacher, patch, code).await;
    }
    f.cleanup().await;
}
