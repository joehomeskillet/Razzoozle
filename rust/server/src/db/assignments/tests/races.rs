//! A teacher withdraws access while an answer is on its way. Locks order the two, so
//! the answer is either saved or refused. Nothing may hang or deadlock.

use super::super::student::answer_once;
use super::*;
use crate::db::{
    bulk_delete_classes, bulk_delete_students, delete_class, delete_quiz, get_quiz,
    move_student_to_class, remove_student, remove_student_from_class, set_class_active,
    set_student_active,
};

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn r9s3_account_deletion_serializes_with_answer_and_creation() {
    for bulk in [false, true] {
        for creating in [false, true] {
            let f = Fixture::new(json!([choice()])).await;
            let assignment = f.assign(None, None).await;
            let (token, attempt) = f.begin(&assignment, &[]).await;
            let admin: i64 = sqlx::query_scalar(
                "INSERT INTO users (username, password_hash, role) VALUES ($1, '-', 'admin') RETURNING id",
            )
            .bind(format!("{}-admin", f.run))
            .fetch_one(&f.pool)
            .await
            .unwrap();
            let mut gate = f.pool.begin().await.unwrap();
            // Let the other transaction share the class while deletion waits for it.
            sqlx::query("SELECT id FROM classes WHERE id = $1 FOR SHARE")
                .bind(f.class_id)
                .execute(&mut *gate)
                .await
                .unwrap();
            let deleter = f.clone();
            let deletion = tokio::spawn(async move {
                let owner = deleter.teacher.user_id;
                if bulk {
                    crate::db::users::bulk_delete(&deleter.pool, admin, vec![owner])
                        .await
                        .map(|result| result.succeeded == [owner])
                } else {
                    crate::db::users::delete_user_guarded(&deleter.pool, owner)
                        .await
                        .map(|outcome| outcome == crate::db::users::DeleteUserOutcome::Deleted)
                }
            });
            f.blocked(1).await;

            let participant = f.clone();
            let mut work = tokio::spawn(async move {
                if creating {
                    let admin = AuthUser {
                        user_id: admin,
                        role: "admin".into(),
                    };
                    create(&participant.pool, &admin, &participant.new_assignment())
                        .await
                        .map(|_| ())
                } else {
                    let request = AnswerRequest {
                        attempt_id: attempt,
                        question_index: 0,
                        answer_id: Some(0.0),
                        ..Default::default()
                    };
                    answer_once(&participant.pool, &assignment, &token, &request)
                        .await
                        .map(|_| ())
                }
            });
            // A successful participant under the shared gate proves deletion has not
            // already taken the quiz or assignment row ahead of the class.
            let completed = tokio::select! {
                result = &mut work => Some(result.unwrap()),
                () = f.blocked(2) => None,
            };
            gate.rollback().await.unwrap();
            let (worked, deleted) = within(async {
                let worked = match completed {
                    Some(result) => result,
                    None => work.await.unwrap(),
                };
                (worked, deletion.await.unwrap())
            })
            .await;
            sqlx::query("DELETE FROM users WHERE id = $1")
                .bind(admin)
                .execute(&f.pool)
                .await
                .unwrap();
            f.cleanup().await;
            assert!(
                matches!(deleted, Ok(true)),
                "bulk={bulk} creating={creating}: {deleted:?}"
            );
            if bulk && creating {
                // The last-admin guard already holds the creator's account in this case.
                assert!(
                    matches!(worked, Err(AssignmentError::ClassNotFound)),
                    "{worked:?}"
                );
            } else {
                assert!(
                    worked.is_ok(),
                    "bulk={bulk} creating={creating}: {worked:?}"
                );
            }
        }
    }
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn r9s4_assignment_creation_and_quiz_deletion_serialize() {
    for assignment_wins in [false, true] {
        let f = Fixture::new(json!([choice()])).await;
        let new = f.new_assignment();
        let id = new.id.clone();
        // Creation takes the class before the quiz and the student after it.
        let row = if assignment_wins {
            Row::Student
        } else {
            Row::Class
        };
        let gate = f.hold(row, &id).await;
        let creator = f.clone();
        let creation =
            tokio::spawn(async move { create(&creator.pool, &creator.teacher, &new).await });
        f.blocked(1).await;

        let deleter = f.clone();
        let deletion = tokio::spawn(async move {
            delete_quiz(&deleter.db, &deleter.run, Some(deleter.teacher.user_id)).await
        });
        let (created, deleted) = if assignment_wins {
            f.blocked(2).await;
            gate.commit().await.unwrap();
            (
                within(creation).await.unwrap(),
                within(deletion).await.unwrap(),
            )
        } else {
            let deleted = within(deletion).await.unwrap();
            gate.commit().await.unwrap();
            (within(creation).await.unwrap(), deleted)
        };

        let quiz = get_quiz(&f.db, &f.run, Some(f.teacher.user_id))
            .await
            .unwrap();
        assert_eq!(quiz.is_some(), assignment_wins);
        assert_eq!(
            f.count("SELECT count(*) FROM assignments WHERE id = $1", &id)
                .await,
            i64::from(assignment_wins)
        );
        f.cleanup().await;
        if assignment_wins {
            assert_eq!(created.unwrap().id, id);
            assert_eq!(deleted.unwrap_err(), "errors:assignments.hasAssignments");
        } else {
            assert_eq!(deleted, Ok(1));
            assert!(
                matches!(created, Err(AssignmentError::QuizNotFound)),
                "{created:?}"
            );
        }
    }
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn r9s4_single_and_bulk_student_deletion_cascade_only_the_selected_students() {
    let mut f = Fixture::new(json!([choice()])).await;
    let single = f.students[0].0;
    let bulk_a = f.add_student("Leon", "Huber").await;
    let bulk_b = f.add_student("Eva", "Meyer").await;
    let keep = f.add_student("Noah", "Graf").await;
    let assignment = f.assign(None, None).await;
    for (student, pin) in &f.students {
        let session = login(&f.pool, &assignment, *student, pin).await.unwrap();
        start_attempt(&f.pool, &assignment, &session.token)
            .await
            .unwrap();
    }

    let remaining = || {
        sqlx::query_as::<_, (Vec<i64>, Vec<i64>)>(
            "SELECT ARRAY(SELECT student_id FROM assignment_attempts
                          WHERE assignment_id = $1 ORDER BY student_id),
                    ARRAY(SELECT student_id FROM assignment_access
                          WHERE assignment_id = $1 ORDER BY student_id)",
        )
        .bind(&assignment)
        .fetch_one(&f.pool)
    };
    let me = Some(f.teacher.user_id);
    let all = vec![single, bulk_a, bulk_b, keep];
    assert_eq!(remaining().await.unwrap(), (all.clone(), all));

    assert_eq!(remove_student(&f.db, single, me).await, Ok(1));
    let after_single = vec![bulk_a, bulk_b, keep];
    assert_eq!(
        remaining().await.unwrap(),
        (after_single.clone(), after_single)
    );

    let deleted = bulk_delete_students(&f.db, vec![bulk_a, bulk_b], me, 10)
        .await
        .unwrap();
    assert_eq!(deleted.succeeded, [bulk_a, bulk_b]);
    assert_eq!(remaining().await.unwrap(), (vec![keep], vec![keep]));
    f.cleanup().await;
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Withdrawal {
    DeactivateStudent,
    LeaveClass,
    LeaveAndRejoin,
    NewPin,
    DeactivateClass,
    DeleteClass,
    DeleteClasses,
    DeleteStudent,
    DeleteStudents,
    DeleteAssignment,
    CloseNow,
}

impl Withdrawal {
    const ALL: [Self; 11] = [
        Self::DeactivateStudent,
        Self::LeaveClass,
        Self::LeaveAndRejoin,
        Self::NewPin,
        Self::DeactivateClass,
        Self::DeleteClass,
        Self::DeleteClasses,
        Self::DeleteStudent,
        Self::DeleteStudents,
        Self::DeleteAssignment,
        Self::CloseNow,
    ];

    /// The first row this withdrawal locks.
    fn first_row(self) -> Row {
        match self {
            Self::DeactivateStudent | Self::NewPin | Self::DeleteStudent | Self::DeleteStudents => {
                Row::Student
            }
            Self::LeaveClass | Self::LeaveAndRejoin => Row::Membership,
            Self::DeactivateClass | Self::DeleteClass | Self::DeleteClasses => Row::Class,
            Self::DeleteAssignment | Self::CloseNow => Row::Assignment,
        }
    }

    fn refusal(self) -> &'static str {
        match self {
            Self::CloseNow => "assignment_closed",
            _ => "login_required",
        }
    }

    /// Only deleting the student or the assignment takes the attempt with it.
    fn keeps_attempt(self) -> bool {
        !matches!(
            self,
            Self::DeleteStudent | Self::DeleteStudents | Self::DeleteAssignment
        )
    }

    async fn run(self, f: Fixture, assignment: String) {
        let me = Some(f.teacher.user_id);
        let student = f.students[0].0;
        match self {
            Self::DeactivateStudent => {
                let changed = set_student_active(&f.db, student, false, me).await;
                assert_eq!(changed, Ok(1));
            }
            Self::LeaveClass => {
                let left = remove_student_from_class(&f.db, student, f.class_id, me).await;
                assert_eq!(left, Ok(()));
            }
            Self::LeaveAndRejoin => {
                let left = remove_student_from_class(&f.db, student, f.class_id, me).await;
                assert_eq!(left, Ok(()));
                let back = move_student_to_class(&f.db, student, f.class_id, me).await;
                assert_eq!(back, Ok(()));
            }
            Self::NewPin => {
                f.new_pin().await;
            }
            Self::DeactivateClass => {
                assert_eq!(set_class_active(&f.db, f.class_id, false, me).await, Ok(1));
            }
            Self::DeleteClass => assert_eq!(delete_class(&f.db, f.class_id, me).await, Ok(1)),
            Self::DeleteClasses => {
                let deleted = bulk_delete_classes(&f.db, vec![f.class_id], me, 10).await;
                assert_eq!(deleted.unwrap().succeeded, [f.class_id]);
            }
            Self::DeleteStudent => assert_eq!(remove_student(&f.db, student, me).await, Ok(1)),
            Self::DeleteStudents => {
                let deleted = bulk_delete_students(&f.db, vec![student], me, 10).await;
                assert_eq!(deleted.unwrap().succeeded, [student]);
            }
            Self::DeleteAssignment => delete(&f.pool, &f.teacher, &assignment).await.unwrap(),
            Self::CloseNow => assert_eq!(f.close(&assignment).await.state, "closed"),
        }
    }
}

/// A student in an attempt, ready to answer question 0.
struct Scene {
    f: Fixture,
    assignment: String,
    token: String,
    attempt: i64,
}

impl Scene {
    async fn new() -> Self {
        let f = Fixture::new(json!([choice(), poll()])).await;
        let assignment = f.assign(None, None).await;
        let (token, attempt) = f.begin(&assignment, &[]).await;
        Self {
            f,
            assignment,
            token,
            attempt,
        }
    }

    /// Without the retry, so that a deadlock shows.
    fn spawn_answer(&self) -> tokio::task::JoinHandle<Result<AnswerResult>> {
        let (pool, assignment, token) = (
            self.f.pool.clone(),
            self.assignment.clone(),
            self.token.clone(),
        );
        let request = AnswerRequest {
            attempt_id: self.attempt,
            answer_id: Some(0.0),
            ..Default::default()
        };
        tokio::spawn(async move { answer_once(&pool, &assignment, &token, &request).await })
    }

    fn spawn(&self, withdrawal: Withdrawal) -> tokio::task::JoinHandle<()> {
        tokio::spawn(withdrawal.run(self.f.clone(), self.assignment.clone()))
    }

    async fn saved_answers(&self) -> Option<i32> {
        sqlx::query_scalar(
            "SELECT jsonb_array_length(answers) FROM assignment_attempts WHERE id = $1",
        )
        .bind(self.attempt)
        .fetch_optional(&self.f.pool)
        .await
        .unwrap()
    }
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "requires disposable PostgreSQL"]
async fn an_answer_behind_a_withdrawal_is_refused() {
    for withdrawal in Withdrawal::ALL {
        let scene = Scene::new().await;
        let gate = scene
            .f
            .hold(withdrawal.first_row(), &scene.assignment)
            .await;
        let teacher = scene.spawn(withdrawal);
        scene.f.blocked(1).await;
        let answer = scene.spawn_answer();
        scene.f.blocked(2).await;
        gate.commit().await.unwrap();

        within(teacher).await.expect("withdrawal");
        let answer = within(answer).await.unwrap();
        assert_eq!(
            code(&answer),
            withdrawal.refusal(),
            "{withdrawal:?}: {answer:?}"
        );
        assert_eq!(
            scene.saved_answers().await,
            withdrawal.keeps_attempt().then_some(0),
            "{withdrawal:?}: refused and saved"
        );
        scene.f.cleanup().await;
    }
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "requires disposable PostgreSQL"]
async fn an_answer_ahead_of_a_withdrawal_is_saved() {
    for withdrawal in Withdrawal::ALL {
        let scene = Scene::new().await;
        // The answer now holds everything up to its access row.
        let gate = scene.f.hold(Row::Access, &scene.assignment).await;
        let answer = scene.spawn_answer();
        scene.f.blocked(1).await;
        let teacher = scene.spawn(withdrawal);
        scene.f.blocked(2).await;
        gate.commit().await.unwrap();

        let answer = within(answer).await.unwrap();
        assert_eq!(code(&answer), "ok", "{withdrawal:?}: {answer:?}");
        within(teacher).await.expect("withdrawal");
        assert_eq!(
            scene.saved_answers().await,
            withdrawal.keeps_attempt().then_some(1),
            "{withdrawal:?}: confirmed and lost"
        );
        // From now on the same access is worth nothing.
        let next = scene
            .f
            .answer(&scene.assignment, &scene.token, scene.attempt, 1, 0.0)
            .await;
        assert_eq!(code(&next), withdrawal.refusal(), "{withdrawal:?}");
        scene.f.cleanup().await;
    }
}

/// The answer was on its way before the teacher closed, but had to wait. What counts is
/// the time after the wait, not the start of its transaction.
#[tokio::test(flavor = "multi_thread")]
#[ignore = "requires disposable PostgreSQL"]
async fn an_answer_that_waits_while_the_teacher_closes_is_refused() {
    let scene = Scene::new().await;
    let gate = scene.f.hold(Row::Class, &scene.assignment).await;
    let answer = scene.spawn_answer();
    scene.f.blocked(1).await;
    assert_eq!(scene.f.close(&scene.assignment).await.state, "closed");
    gate.commit().await.unwrap();
    let answer = within(answer).await.unwrap();
    assert_eq!(code(&answer), "assignment_closed", "{answer:?}");
    assert_eq!(scene.saved_answers().await, Some(0));
    scene.f.cleanup().await;
}

/// The deletion must already hold the student when it gets to the membership.
/// Taking the membership first deadlocks with the answer, which holds the student.
#[tokio::test(flavor = "multi_thread")]
#[ignore = "requires disposable PostgreSQL"]
async fn deleting_a_student_and_an_answer_meet_at_the_membership() {
    for withdrawal in [Withdrawal::DeleteStudent, Withdrawal::DeleteStudents] {
        let scene = Scene::new().await;
        let gate = scene.f.hold(Row::Membership, &scene.assignment).await;
        let teacher = scene.spawn(withdrawal);
        scene.f.blocked(1).await;
        let answer = scene.spawn_answer();
        scene.f.blocked(2).await;
        gate.commit().await.unwrap();

        let (teacher, answer) = within(async { (teacher.await, answer.await.unwrap()) }).await;
        assert_eq!(
            code(&answer),
            "login_required",
            "{withdrawal:?}: {answer:?}"
        );
        teacher.expect("withdrawal");
        scene.f.cleanup().await;
    }
}

/// Class, assignment and student deletions reach the same rows from different sides.
#[tokio::test(flavor = "multi_thread")]
#[ignore = "requires disposable PostgreSQL"]
async fn deletions_from_two_sides_do_not_deadlock() {
    for (first, row, second) in [
        (
            Withdrawal::DeleteClass,
            Row::Membership,
            Withdrawal::DeleteStudent,
        ),
        (
            Withdrawal::DeleteClasses,
            Row::Membership,
            Withdrawal::DeleteStudents,
        ),
        (
            Withdrawal::DeleteStudent,
            Row::Membership,
            Withdrawal::DeleteClass,
        ),
        (
            Withdrawal::DeleteAssignment,
            Row::Access,
            Withdrawal::DeleteStudent,
        ),
        (
            Withdrawal::DeleteStudent,
            Row::Access,
            Withdrawal::DeleteAssignment,
        ),
        (
            Withdrawal::DeleteClass,
            Row::Assignment,
            Withdrawal::DeleteAssignment,
        ),
    ] {
        let scene = Scene::new().await;
        // As class:addStudent still writes it. Deleting the class then also changes the student.
        sqlx::query("UPDATE students SET class_id = $1 WHERE owner_id = $2")
            .bind(scene.f.class_id)
            .bind(scene.f.teacher.user_id)
            .execute(&scene.f.pool)
            .await
            .unwrap();
        let gate = scene.f.hold(row, &scene.assignment).await;
        let first_run = scene.spawn(first);
        scene.f.blocked(1).await;
        let second_run = scene.spawn(second);
        scene.f.blocked(2).await;
        gate.commit().await.unwrap();
        let (a, b) = within(async { (first_run.await, second_run.await) }).await;
        assert!(
            a.is_ok() && b.is_ok(),
            "{first:?} / {second:?}: {a:?} {b:?}"
        );
        scene.f.cleanup().await;
    }
}

/// PostgreSQL may still pick the student's request as the victim of a deadlock with a
/// path that locks in another order.
#[tokio::test(flavor = "multi_thread")]
#[ignore = "requires disposable PostgreSQL"]
async fn a_student_request_survives_one_deadlock() {
    let scene = Scene::new().await;
    let mut backwards = scene.f.hold(Row::Membership, &scene.assignment).await;
    let (f, assignment, token, attempt) = (
        scene.f.clone(),
        scene.assignment.clone(),
        scene.token.clone(),
        scene.attempt,
    );
    let answer = tokio::spawn(async move { f.answer(&assignment, &token, attempt, 0, 0.0).await });
    scene.f.blocked(1).await;
    // The answer has waited longer, so its check finds the cycle first.
    within(
        sqlx::query("SELECT 1 FROM students WHERE id = $1 FOR UPDATE")
            .bind(scene.f.students[0].0)
            .execute(&mut *backwards),
    )
    .await
    .expect("the answer gives way");
    backwards.commit().await.unwrap();
    assert!(!within(answer).await.unwrap().unwrap().stored);
    assert_eq!(scene.saved_answers().await, Some(1));
    scene.f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn a_rejoined_student_continues_after_a_new_login() {
    let scene = Scene::new().await;
    let f = &scene.f;
    f.answer(&scene.assignment, &scene.token, scene.attempt, 0, 0.0)
        .await
        .unwrap();
    Withdrawal::LeaveAndRejoin
        .run(f.clone(), scene.assignment.clone())
        .await;
    let old = submit(&f.pool, &scene.assignment, &scene.token, scene.attempt).await;
    assert_eq!(code(&old), "login_required");
    let open = f.login(&scene.assignment).await.student_state.open.unwrap();
    assert_eq!((open.attempt_id, open.answers.len()), (scene.attempt, 1));
    scene.f.cleanup().await;
}
