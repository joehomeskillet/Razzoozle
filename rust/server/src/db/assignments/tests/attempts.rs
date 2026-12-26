//! Attempts, answers, submission and the deadline.

use super::*;

const NOW: i64 = 1_800_000_000_000;
const HOUR: i64 = 3_600_000;

/// Runs the same request ten times at once.
async fn ten_times<T: Send + 'static, F>(request: impl Fn() -> F) -> Vec<Result<T>>
where
    F: std::future::Future<Output = Result<T>> + Send + 'static,
{
    let tasks: Vec<_> = (0..10).map(|_| tokio::spawn(request())).collect();
    let mut results = Vec::new();
    for task in tasks {
        results.push(within(task).await.unwrap());
    }
    results
}

const ATTEMPTS: &str = "SELECT count(*) FROM assignment_attempts WHERE assignment_id = $1";

#[tokio::test(flavor = "multi_thread")]
#[ignore = "requires disposable PostgreSQL"]
async fn parallel_requests_give_one_attempt_one_answer_and_one_result() {
    let f = Fixture::new(json!([choice(), poll()])).await;
    let assignment = f.assign(None, Some(1)).await;
    let token = f.login(&assignment).await.token;
    let start = || {
        let (pool, assignment, token) = (f.pool.clone(), assignment.clone(), token.clone());
        async move { start_attempt(&pool, &assignment, &token).await }
    };
    let started = ten_times(start).await;
    let attempt = started[0].as_ref().unwrap().clone();
    assert!(started.iter().all(|a| a.as_ref().unwrap() == &attempt));
    assert_eq!(f.count(ATTEMPTS, &assignment).await, 1);

    // Ten different answers: whichever came first is the one everybody is told.
    let nth = std::sync::atomic::AtomicUsize::new(0);
    let answers = ten_times(|| {
        let (f, assignment, token) = (f.clone(), assignment.clone(), token.clone());
        let option = (nth.fetch_add(1, std::sync::atomic::Ordering::Relaxed) % 2) as f64;
        async move {
            f.answer(&assignment, &token, attempt.attempt_id, 0, option)
                .await
        }
    })
    .await;
    let answers: Vec<AnswerResult> = answers.into_iter().map(|a| a.unwrap()).collect();
    assert_eq!(answers.iter().filter(|a| !a.stored).count(), 1);
    assert!(answers.iter().all(|a| a.verdict == answers[0].verdict));

    let submitted = ten_times(|| {
        let (pool, assignment, token) = (f.pool.clone(), assignment.clone(), token.clone());
        async move { submit(&pool, &assignment, &token, attempt.attempt_id).await }
    })
    .await;
    let result = submitted[0].as_ref().unwrap();
    assert!(submitted.iter().all(|s| s.as_ref().unwrap() == result));
    assert_eq!(result.outcome.answered_count, 1);
    assert_eq!(result.outcome.score, answers[0].verdict.points.unwrap());

    // The only attempt is used up.
    for refused in ten_times(start).await {
        assert_eq!(code(&refused), "attempt_limit");
    }
    assert_eq!(f.count(ATTEMPTS, &assignment).await, 1);
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn a_repeated_answer_returns_the_first_verdict() {
    let f = Fixture::new(json!([choice(), poll()])).await;
    let assignment = f.assign(None, None).await;
    let (token, attempt) = f.begin(&assignment, &[1.0]).await;
    let again = f
        .answer(&assignment, &token, attempt, 0, 0.0)
        .await
        .unwrap();
    assert_eq!((again.stored, again.verdict.correct), (true, Some(false)));

    // Also after submitting and closing. A new answer is refused in the contract's order.
    submit(&f.pool, &assignment, &token, attempt).await.unwrap();
    let new = f.answer(&assignment, &token, attempt, 1, 0.0).await;
    assert_eq!(code(&new), "attempt_submitted");
    f.close(&assignment).await;
    let new = f.answer(&assignment, &token, attempt, 1, 0.0).await;
    assert_eq!(code(&new), "attempt_submitted");
    let again = f
        .answer(&assignment, &token, attempt, 0, 0.0)
        .await
        .unwrap();
    assert_eq!((again.stored, again.verdict.correct), (true, Some(false)));
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn attempts_of_others_are_unknown() {
    let mut f = Fixture::new(json!([choice()])).await;
    let assignment = f.assign(None, None).await;
    let (token, attempt) = f.begin(&assignment, &[]).await;
    f.add_student("Ben", "Kunz").await;
    let (ben, pin) = f.students[1].clone();
    let ben = login(&f.pool, &assignment, ben, &pin).await.unwrap().token;
    let other = f.assign(None, None).await;
    let (_, elsewhere) = f.begin(&other, &[]).await;
    for (token, attempt) in [(&ben, attempt), (&token, elsewhere), (&token, -1)] {
        let answer = f.answer(&assignment, token, attempt, 0, 0.0).await;
        assert_eq!(code(&answer), "attempt_not_found");
        let submitted = submit(&f.pool, &assignment, token, attempt).await;
        assert_eq!(code(&submitted), "not_found");
    }
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn submitting_repeats_the_result_after_limit_and_deadline() {
    let f = Fixture::new(json!([choice()])).await;
    let assignment = f.assign(None, Some(1)).await;
    let (token, attempt) = f.begin(&assignment, &[]).await;
    let empty = submit(&f.pool, &assignment, &token, attempt).await;
    assert_eq!(code(&empty), "attempt_empty");
    f.answer(&assignment, &token, attempt, 0, 0.0)
        .await
        .unwrap();

    let first = submit(&f.pool, &assignment, &token, attempt).await.unwrap();
    assert_eq!((first.outcome.score, first.outcome.max_score), (1000, 1000));
    assert!(!first.outcome.ended_by_deadline);
    let limit = &first.availability;
    assert_eq!(
        (limit.can_start, limit.blocked_reason),
        (false, Some("attempt_limit"))
    );
    f.close(&assignment).await;
    let again = submit(&f.pool, &assignment, &token, attempt).await.unwrap();
    assert_eq!(again.outcome, first.outcome);
    assert_eq!(again.availability.blocked_reason, Some("closed"));
    let next = start_attempt(&f.pool, &assignment, &token).await;
    assert_eq!(code(&next), "closed");
    f.cleanup().await;
}

/// The reply to the submission got lost. The next login shows the result, also after
/// the assignment was closed.
#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn a_new_login_shows_earlier_results() {
    let f = Fixture::new(json!([choice()])).await;
    let assignment = f.assign(None, Some(1)).await;
    let (token, attempt) = f.begin(&assignment, &[0.0]).await;
    let lost = submit(&f.pool, &assignment, &token, attempt).await.unwrap();
    let earlier = f.login(&assignment).await.student_state.outcomes;
    assert_eq!(earlier, std::slice::from_ref(&lost.outcome));
    f.close(&assignment).await;
    let session = f.login(&assignment).await.student_state;
    assert_eq!(
        (session.state, session.outcomes),
        ("closed", vec![lost.outcome])
    );
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn the_deadline_itself_is_too_late() {
    let f = Fixture::at(json!([choice(), poll()]), NOW).await;
    let deadline = NOW + HOUR;
    let assignment = f.assign(Some(deadline), Some(1)).await;
    let (token, attempt) = f.begin(&assignment, &[]).await;

    f.set_clock(deadline - 1).await;
    let last = f
        .answer(&assignment, &token, attempt, 0, 0.0)
        .await
        .unwrap();
    assert!(!last.stored);
    f.set_clock(deadline).await;
    let late = f.answer(&assignment, &token, attempt, 1, 0.0).await;
    assert_eq!(code(&late), "assignment_closed");

    // The attempt ended with what it had, and it did not use up the limit.
    let ended = submit(&f.pool, &assignment, &token, attempt).await.unwrap();
    assert!(ended.outcome.ended_by_deadline);
    assert_eq!(ended.outcome.submitted_at, deadline);
    assert_eq!(ended.outcome.answered_count, 1);
    assert_eq!(ended.availability.attempts.used, 0);
    let row = report(&f.pool, &f.teacher, &assignment).await.unwrap();
    assert_eq!(
        (row.students[0].state, row.students[0].attempts.len()),
        ("submitted", 1)
    );

    // A later deadline reopens the same attempt, even below a lowered limit.
    let reopened = f
        .patch(&assignment, json!({"deadline": deadline + HOUR}))
        .await;
    assert_eq!(reopened.unwrap().state, "open");
    let session = f.login(&assignment).await;
    assert!(session.student_state.outcomes.is_empty());
    assert_eq!(session.student_state.open.unwrap().attempt_id, attempt);
    let row = report(&f.pool, &f.teacher, &assignment).await.unwrap();
    assert_eq!(
        (row.students[0].state, row.students[0].attempts.len()),
        ("started", 0)
    );
    let next = f
        .answer(&assignment, &session.token, attempt, 1, 0.0)
        .await
        .unwrap();
    assert!(!next.stored);
    let done = submit(&f.pool, &assignment, &session.token, attempt)
        .await
        .unwrap();
    assert_eq!(done.outcome.answered_count, 2);

    // A submitted attempt stays final when the deadline moves again.
    f.patch(&assignment, json!({"deadline": null, "maxAttempts": 2}))
        .await
        .unwrap();
    let session = f.login(&assignment).await.student_state;
    assert_eq!(session.outcomes, [done.outcome]);
    assert!(session.availability.can_start);
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn an_empty_attempt_counts_as_not_started_after_the_deadline() {
    let f = Fixture::at(json!([choice()]), NOW).await;
    let assignment = f.assign(Some(NOW + HOUR), Some(1)).await;
    let (token, attempt) = f.begin(&assignment, &[]).await;
    f.set_clock(NOW + HOUR).await;
    let submitted = submit(&f.pool, &assignment, &token, attempt).await;
    assert_eq!(code(&submitted), "assignment_closed");
    let session = f.login(&assignment).await;
    assert!(session.student_state.outcomes.is_empty() && session.student_state.open.is_none());
    assert_eq!(session.student_state.availability.attempts.used, 0);
    let row = report(&f.pool, &f.teacher, &assignment).await.unwrap();
    assert_eq!(row.students[0].state, "not_started");
    assert_eq!(
        (row.assignment.submitted_count, row.assignment.attempt_count),
        (0, 0)
    );

    // Reopened, it is still there, although the limit is one attempt.
    f.patch(&assignment, json!({"deadline": null}))
        .await
        .unwrap();
    let open = start_attempt(&f.pool, &assignment, &session.token)
        .await
        .unwrap();
    assert_eq!((open.attempt_id, open.number), (attempt, 1));
    f.cleanup().await;
}

/// Fewer attempts than already used only stop new ones.
#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn a_lowered_limit_keeps_the_open_attempt() {
    let f = Fixture::new(json!([choice()])).await;
    let assignment = f.assign(None, Some(3)).await;
    let (token, first) = f.begin(&assignment, &[0.0]).await;
    submit(&f.pool, &assignment, &token, first).await.unwrap();
    let second = start_attempt(&f.pool, &assignment, &token).await.unwrap();
    assert_eq!((second.number, second.answers.len()), (2, 0));
    f.patch(&assignment, json!({"maxAttempts": 1}))
        .await
        .unwrap();

    let open = start_attempt(&f.pool, &assignment, &token).await.unwrap();
    assert_eq!(open, second);
    f.answer(&assignment, &token, second.attempt_id, 0, 1.0)
        .await
        .unwrap();
    let done = submit(&f.pool, &assignment, &token, second.attempt_id)
        .await
        .unwrap();
    assert_eq!((done.outcome.number, done.outcome.score), (2, 0));
    let third = start_attempt(&f.pool, &assignment, &token).await;
    assert_eq!(code(&third), "attempt_limit");
    f.cleanup().await;
}
