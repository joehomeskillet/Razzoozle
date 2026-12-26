//! Login, PIN lock and tokens.

use super::*;
use crate::db::{move_student_to_class, remove_student_from_class, set_class_active};

const NOW: i64 = 1_800_000_000_000;
const MINUTE: i64 = 60_000;
const FAILURES: &str =
    "SELECT failures::bigint FROM assignment_access WHERE assignment_id = $1 ORDER BY student_id";

/// A valid PIN that belongs to nobody here.
fn wrong_pin(f: &Fixture) -> String {
    loop {
        let pin = generate_pin();
        if f.students.iter().all(|(_, own)| *own != pin) {
            return pin;
        }
    }
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn five_wrong_pins_lock_for_a_minute_and_ten_for_five() {
    let f = Fixture::at(json!([choice()]), NOW).await;
    let assignment = f.assign(None, None).await;
    let (student, pin) = f.students[0].clone();
    let wrong = wrong_pin(&f);
    let mut now = NOW;
    for failure in 1..=10 {
        let refused = login(&f.pool, &assignment, student, &wrong).await;
        let seconds = match failure {
            1..=4 => {
                assert_eq!(code(&refused), "invalid", "failure {failure}");
                continue;
            }
            5..=9 => 60,
            _ => 300,
        };
        assert!(
            matches!(refused, Err(AssignmentError::Locked { retry_after_seconds }) if retry_after_seconds == seconds),
            "failure {failure}: {refused:?}"
        );
        // While locked, the right PIN has to wait as well, and nothing is counted.
        for (elapsed_ms, left) in [(0, seconds), (1, seconds), (seconds * 1000 - 1, 1)] {
            f.set_clock(now + elapsed_ms).await;
            let locked = login(&f.pool, &assignment, student, &pin).await;
            assert!(
                matches!(locked, Err(AssignmentError::Locked { retry_after_seconds }) if retry_after_seconds == left),
                "failure {failure} after {elapsed_ms} ms: {locked:?}"
            );
        }
        let row = report(&f.pool, &f.teacher, &assignment).await.unwrap();
        assert_eq!(row.students[0].locked_until, Some(now + seconds * 1000));
        now += seconds * 1000;
        f.set_clock(now).await;
        assert_eq!(f.count(FAILURES, &assignment).await, failure);
    }
    login(&f.pool, &assignment, student, &pin).await.unwrap();
    assert_eq!(f.count(FAILURES, &assignment).await, 0);
    let row = report(&f.pool, &f.teacher, &assignment).await.unwrap();
    assert_eq!(row.students[0].locked_until, None);
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn the_teacher_unlocks_at_once() {
    let f = Fixture::new(json!([choice()])).await;
    let assignment = f.assign(None, None).await;
    let (student, pin) = f.students[0].clone();
    let wrong = wrong_pin(&f);
    for _ in 0..5 {
        login(&f.pool, &assignment, student, &wrong)
            .await
            .unwrap_err();
    }
    let locked = login(&f.pool, &assignment, student, &pin).await;
    assert_eq!(code(&locked), "locked");
    unlock(&f.pool, &f.teacher, &assignment, student)
        .await
        .unwrap();
    login(&f.pool, &assignment, student, &pin).await.unwrap();
    f.cleanup().await;
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "requires disposable PostgreSQL"]
async fn parallel_wrong_pins_are_all_counted_and_none_is_checked_while_locked() {
    let f = Fixture::new(json!([choice()])).await;
    let assignment = f.assign(None, None).await;
    let student = f.students[0].0;
    let wrong = wrong_pin(&f);
    for (requests, counted) in [(4, 4), (20, 5)] {
        let tasks: Vec<_> = (0..requests)
            .map(|_| {
                let (pool, assignment, wrong) = (f.pool.clone(), assignment.clone(), wrong.clone());
                tokio::spawn(async move { login(&pool, &assignment, student, &wrong).await })
            })
            .collect();
        for task in tasks {
            assert!(matches!(
                code(&within(task).await.unwrap()),
                "invalid" | "locked"
            ));
        }
        assert_eq!(f.count(FAILURES, &assignment).await, counted);
    }
    f.cleanup().await;
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "requires disposable PostgreSQL"]
async fn a_whole_class_logs_in_at_once() {
    let mut f = Fixture::new(json!([choice()])).await;
    for number in 1..30 {
        f.add_student("Kind", &number.to_string()).await;
    }
    let assignment = f.assign(None, None).await;
    let tasks: Vec<_> = f
        .students
        .iter()
        .cloned()
        .map(|(student, pin)| {
            let (pool, assignment) = (f.pool.clone(), assignment.clone());
            tokio::spawn(async move { login(&pool, &assignment, student, &pin).await })
        })
        .collect();
    let mut tokens = std::collections::HashSet::new();
    for task in tasks {
        tokens.insert(within(task).await.unwrap().unwrap().token);
    }
    assert_eq!(tokens.len(), 30);
    f.cleanup().await;
}

/// Every reason looks the same, and only a wrong PIN counts as one.
#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn a_refused_login_gives_no_reason() {
    let mut f = Fixture::new(json!([choice()])).await;
    let assignment = f.assign(None, None).await;
    let (student, pin) = f.students[0].clone();
    let outsider = Fixture::new(json!([choice()])).await;
    let (stranger, strange_pin) = outsider.students[0].clone();
    for (student, pin) in [
        (stranger, strange_pin.as_str()),
        (-1, pin.as_str()),
        (student, ""),
        (student, "1234"),
    ] {
        let refused = login(&f.pool, &assignment, student, pin).await;
        assert_eq!(code(&refused), "invalid");
    }
    // A student without a PIN cannot be opened with an empty one.
    let bare = f.add_student("Ohne", "PIN").await;
    for stored in [None, Some("")] {
        sqlx::query("UPDATE students SET pin = $2 WHERE id = $1")
            .bind(bare)
            .bind(stored)
            .execute(&f.pool)
            .await
            .unwrap();
        assert_eq!(
            code(&login(&f.pool, &assignment, bare, "").await),
            "invalid"
        );
    }
    set_class_active(&f.db, f.class_id, false, None)
        .await
        .unwrap();
    let refused = login(&f.pool, &assignment, student, &pin).await;
    assert_eq!(code(&refused), "invalid");
    let missing = login(&f.pool, &"0".repeat(32), student, &pin).await;
    assert_eq!(code(&missing), "not_found");
    outsider.cleanup().await;
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn only_the_latest_login_counts_until_logout() {
    let f = Fixture::new(json!([choice()])).await;
    let assignment = f.assign(None, None).await;
    let other = f.assign(None, None).await;
    let first = f.login(&assignment).await.token;
    let second = f.login(&assignment).await.token;
    let start = |assignment: &str, token: &str| {
        let (pool, assignment, token) = (f.pool.clone(), assignment.to_string(), token.to_string());
        async move { code(&start_attempt(&pool, &assignment, &token).await) }
    };
    assert_eq!(start(&assignment, &first).await, "login_required");
    assert_eq!(start(&assignment, "").await, "login_required");
    assert_eq!(start(&other, &second).await, "login_required");
    assert_eq!(start(&assignment, &second).await, "ok");

    // An outdated token must not log the current device out.
    logout(&f.pool, &assignment, &first).await.unwrap();
    assert_eq!(start(&assignment, &second).await, "ok");
    logout(&f.pool, &assignment, &second).await.unwrap();
    logout(&f.pool, &assignment, &second).await.unwrap();
    assert_eq!(start(&assignment, &second).await, "login_required");

    let stored: Option<String> =
        sqlx::query_scalar("SELECT token_hash FROM assignment_access WHERE assignment_id = $1")
            .bind(&assignment)
            .fetch_one(&f.pool)
            .await
            .unwrap();
    assert_eq!(stored, None);
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn a_new_answer_extends_the_session_and_a_repeated_one_does_not() {
    let f = Fixture::at(json!([choice(), poll()]), NOW).await;
    let assignment = f.assign(None, None).await;
    let session = f.login(&assignment).await;
    assert_eq!(session.expires_at, NOW + 120 * MINUTE);
    let attempt = start_attempt(&f.pool, &assignment, &session.token)
        .await
        .unwrap();
    let answer = |index| f.answer(&assignment, &session.token, attempt.attempt_id, index, 0.0);

    f.set_clock(NOW + 100 * MINUTE).await;
    answer(0).await.unwrap();
    f.set_clock(NOW + 200 * MINUTE).await;
    assert!(answer(0).await.unwrap().stored);
    f.set_clock(NOW + 220 * MINUTE - 1).await;
    assert!(answer(0).await.unwrap().stored);
    f.set_clock(NOW + 220 * MINUTE).await;
    assert_eq!(code(&answer(1).await), "login_required");
    f.cleanup().await;
}

/// A bulk enrolment stamps the start of its transaction. If that lies before the login,
/// a comparison by time would take the new membership for the old one.
#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn a_new_membership_ends_the_session_even_with_an_earlier_date() {
    let f = Fixture::new(json!([choice()])).await;
    let assignment = f.assign(None, None).await;
    let student = f.students[0].0;
    let mut enrolment = f.pool.begin().await.unwrap();
    sqlx::query("SELECT now()")
        .execute(&mut *enrolment)
        .await
        .unwrap();
    let (token, attempt) = f.begin(&assignment, &[]).await;
    remove_student_from_class(&f.db, student, f.class_id, None)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO class_students (class_id, student_id, joined_at) VALUES ($1, $2, now())",
    )
    .bind(f.class_id)
    .bind(student)
    .execute(&mut *enrolment)
    .await
    .unwrap();
    enrolment.commit().await.unwrap();

    let old = f.answer(&assignment, &token, attempt, 0, 0.0).await;
    assert_eq!(code(&old), "login_required");
    let token = f.login(&assignment).await.token;
    f.answer(&assignment, &token, attempt, 0, 0.0)
        .await
        .unwrap();
    f.cleanup().await;
}

/// The id comes from the client, so a deleted assignment can return for another class.
#[tokio::test(flavor = "multi_thread")]
#[ignore = "requires disposable PostgreSQL"]
async fn a_login_does_not_reach_an_assignment_that_moved_to_another_class() {
    let mut f = Fixture::new(json!([choice()])).await;
    let ben = f.add_student("Ben", "Kunz").await;
    let other = create_class(&f.db, "Klasse 5a", f.teacher.user_id)
        .await
        .unwrap();
    move_student_to_class(&f.db, ben, other, None)
        .await
        .unwrap();
    let assignment = f.assign(None, None).await;
    let gate = f.hold(Row::Class, &assignment).await;
    let (pool, id, (student, pin)) = (f.pool.clone(), assignment.clone(), f.students[0].clone());
    let request = tokio::spawn(async move { login(&pool, &id, student, &pin).await });
    f.blocked(1).await;
    delete(&f.pool, &f.teacher, &assignment).await.unwrap();
    let again = NewAssignment {
        id: assignment.clone(),
        class_id: other,
        ..f.new_assignment()
    };
    create(&f.pool, &f.teacher, &again).await.unwrap();
    gate.commit().await.unwrap();
    let refused = within(request).await.unwrap();
    assert_eq!(code(&refused), "invalid");
    f.cleanup().await;
}
