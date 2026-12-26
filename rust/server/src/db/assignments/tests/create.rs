//! Creating an assignment while others change what it depends on.

use super::*;
use crate::db::users::{delete_user_guarded, DeleteUserOutcome};
use std::sync::{Arc, Mutex};

const NOW: i64 = 1_800_000_000_000;

fn spawn(f: &Fixture, new: &NewAssignment) -> tokio::task::JoinHandle<Result<AssignmentSummary>> {
    let (pool, teacher, new) = (f.pool.clone(), f.teacher.clone(), new.clone());
    tokio::spawn(async move { create(&pool, &teacher, &new).await })
}

/// The deletion holds the account and then wants quiz and class. The new assignment
/// refers to the account as its owner, so it must take the account first.
#[tokio::test(flavor = "multi_thread")]
#[ignore = "requires disposable PostgreSQL"]
async fn creating_and_deleting_the_account_do_not_deadlock() {
    let f = Fixture::new(json!([choice()])).await;
    let new = f.new_assignment();
    let gate = f.hold(Row::Class, &new.id).await;
    let created = spawn(&f, &new);
    f.blocked(1).await;
    let (pool, user) = (f.pool.clone(), f.teacher.user_id);
    let deleted = tokio::spawn(async move { delete_user_guarded(&pool, user).await });
    f.blocked(2).await;
    gate.commit().await.unwrap();
    let (created, deleted) =
        within(async { (created.await.unwrap(), deleted.await.unwrap()) }).await;
    assert_eq!(code(&created), "ok", "{created:?}");
    assert!(
        matches!(deleted, Ok(DeleteUserOutcome::Deleted)),
        "{deleted:?}"
    );
    f.cleanup().await;
}

/// The last student leaves while the assignment is on its way.
#[tokio::test(flavor = "multi_thread")]
#[ignore = "requires disposable PostgreSQL"]
async fn the_class_needs_a_student_when_the_assignment_is_saved() {
    for (row, leave) in [
        (
            Row::Student,
            "UPDATE students SET active = false WHERE id = $1",
        ),
        (
            Row::Membership,
            "DELETE FROM class_students WHERE student_id = $1",
        ),
    ] {
        for others in [false, true] {
            let mut f = Fixture::new(json!([choice()])).await;
            if others {
                f.add_student("Ben", "Kunz").await;
            }
            let new = f.new_assignment();
            let mut teacher = f.hold(row, &new.id).await;
            let created = spawn(&f, &new);
            f.blocked(1).await;
            sqlx::query(leave)
                .bind(f.students[0].0)
                .execute(&mut *teacher)
                .await
                .unwrap();
            teacher.commit().await.unwrap();
            let expected = if others { "ok" } else { "class_empty" };
            let created = within(created).await.unwrap();
            assert_eq!(code(&created), expected, "{row:?}, others: {others}");
            f.cleanup().await;
        }
    }
}

/// Two requests with one id: both waited past the deadline.
#[tokio::test(flavor = "multi_thread")]
#[ignore = "requires disposable PostgreSQL"]
async fn the_deadline_is_checked_after_every_wait() {
    let f = Fixture::at(json!([choice()]), NOW).await;
    let new = NewAssignment {
        deadline: Some(NOW + 1),
        ..f.new_assignment()
    };
    let gate = f.hold(Row::Student, &new.id).await;
    let requests = [spawn(&f, &new), spawn(&f, &new)];
    f.blocked(2).await;
    f.set_clock(NOW + 1).await;
    gate.commit().await.unwrap();
    for request in requests {
        let refused = within(request).await.unwrap();
        assert_eq!(code(&refused), "deadline_in_past");
    }
    assert!(list(&f.pool, &f.teacher, None).await.unwrap().is_empty());
    f.cleanup().await;
}

/// What a broken quiz contains stays out of the log.
#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn an_unreadable_quiz_is_logged_without_its_content() {
    #[derive(Clone, Default)]
    struct Log(Arc<Mutex<Vec<u8>>>);
    impl std::io::Write for Log {
        fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
            self.0.lock().unwrap().extend_from_slice(bytes);
            Ok(bytes.len())
        }
        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }
    let mut broken = choice();
    broken["time"] = "Mia Keller".into();
    let f = Fixture::new(json!([broken])).await;
    let log = Log::default();
    let refused = {
        let writer = log.clone();
        let _subscriber = tracing::subscriber::set_default(
            tracing_subscriber::fmt()
                .with_writer(move || writer.clone())
                .finish(),
        );
        create(&f.pool, &f.teacher, &f.new_assignment()).await
    };
    assert_eq!(code(&refused), "quiz_not_found");
    let log = String::from_utf8(log.0.lock().unwrap().clone()).unwrap();
    assert!(
        log.contains(&f.run) && log.contains("quiz_unreadable"),
        "{log}"
    );
    assert!(!log.contains("Mia"), "{log}");
    f.cleanup().await;
}
