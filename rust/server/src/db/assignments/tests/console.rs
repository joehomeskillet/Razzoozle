//! Creating, changing, listing and evaluating as a teacher.

use super::*;
use crate::db::{delete_class, remove_student, remove_student_from_class, set_student_active};

#[tokio::test(flavor = "multi_thread")]
#[ignore = "requires disposable PostgreSQL"]
async fn repeating_the_creation_gives_one_assignment() {
    let f = Fixture::new(json!([choice()])).await;
    let new = NewAssignment {
        max_attempts: Some(2),
        deadline: Some(4_000_000_000_123),
        ..f.new_assignment()
    };
    let tasks: Vec<_> = (0..10)
        .map(|_| {
            let (f, new) = (f.clone(), new.clone());
            tokio::spawn(async move { create(&f.pool, &f.teacher, &new).await })
        })
        .collect();
    for task in tasks {
        let created = within(task).await.unwrap().unwrap();
        assert_eq!((&created.id, created.deadline), (&new.id, new.deadline));
    }
    assert_eq!(
        list(&f.pool, &f.teacher, Some(&f.run)).await.unwrap().len(),
        1
    );

    // The first request counts, also after the teacher changed the assignment.
    let changed = NewAssignment {
        max_attempts: Some(3),
        deadline: None,
        show_solutions: false,
        ..new.clone()
    };
    let same = create(&f.pool, &f.teacher, &changed).await.unwrap();
    assert_eq!((same.max_attempts, same.deadline), (Some(2), new.deadline));
    assert!(same.show_solutions);
    f.patch(&new.id, json!({"maxAttempts": 5, "deadline": null}))
        .await
        .unwrap();
    let same = create(&f.pool, &f.teacher, &new).await.unwrap();
    assert_eq!((same.max_attempts, same.deadline), (Some(5), None));
    // Another class or quiz is another assignment.
    let class_id = create_class(&f.db, "Klasse 5a", f.teacher.user_id)
        .await
        .unwrap();
    for other in [
        NewAssignment {
            class_id,
            ..new.clone()
        },
        NewAssignment {
            quizz_id: "other".into(),
            ..new.clone()
        },
    ] {
        let conflict = create(&f.pool, &f.teacher, &other).await;
        assert_eq!(code(&conflict), "id_conflict");
    }
    // The reply got lost, and meanwhile the class lost its only student.
    remove_student(&f.db, f.students[0].0, None).await.unwrap();
    assert_eq!(create(&f.pool, &f.teacher, &new).await.unwrap().id, new.id);
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn an_impossible_assignment_is_refused() {
    let f = Fixture::new(json!([choice()])).await;
    let stranger = Fixture::new(json!([choice()])).await;
    let empty = create_class(&f.db, "Leer", f.teacher.user_id)
        .await
        .unwrap();
    let idle = create_class(&f.db, "Pause", f.teacher.user_id)
        .await
        .unwrap();
    crate::db::set_class_active(&f.db, idle, false, None)
        .await
        .unwrap();
    let inactive_only = create_class(&f.db, "Weg", f.teacher.user_id).await.unwrap();
    let (student, _) = f.students[0];
    crate::db::move_student_to_class(&f.db, student, inactive_only, None)
        .await
        .unwrap();

    let new = || f.new_assignment();
    let cases = [
        (
            "invalid_request",
            NewAssignment {
                id: "kurz".into(),
                ..new()
            },
        ),
        (
            "invalid_request",
            NewAssignment {
                deadline: Some(i64::MAX),
                ..new()
            },
        ),
        (
            "deadline_in_past",
            NewAssignment {
                deadline: Some(1_000),
                ..new()
            },
        ),
        (
            "attempts_out_of_range",
            NewAssignment {
                max_attempts: Some(0),
                ..new()
            },
        ),
        (
            "attempts_out_of_range",
            NewAssignment {
                max_attempts: Some(21),
                ..new()
            },
        ),
        (
            "quiz_not_found",
            NewAssignment {
                quizz_id: "nope".into(),
                ..new()
            },
        ),
        (
            "quiz_not_found",
            NewAssignment {
                quizz_id: stranger.run.clone(),
                ..new()
            },
        ),
        (
            "class_not_found",
            NewAssignment {
                class_id: -1,
                ..new()
            },
        ),
        (
            "class_not_found",
            NewAssignment {
                class_id: stranger.class_id,
                ..new()
            },
        ),
        (
            "class_inactive",
            NewAssignment {
                class_id: idle,
                ..new()
            },
        ),
        (
            "class_empty",
            NewAssignment {
                class_id: empty,
                ..new()
            },
        ),
    ];
    sqlx::query("UPDATE quizzes SET visibility = 'private' WHERE id = $1")
        .bind(&stranger.run)
        .execute(&f.pool)
        .await
        .unwrap();
    for (expected, new) in &cases {
        let refused = create(&f.pool, &f.teacher, new).await;
        assert_eq!(code(&refused), *expected, "{new:?}");
    }
    set_student_active(&f.db, student, false, None)
        .await
        .unwrap();
    let nobody = NewAssignment {
        class_id: inactive_only,
        ..new()
    };
    assert_eq!(
        code(&create(&f.pool, &f.teacher, &nobody).await),
        "class_empty"
    );
    assert!(list(&f.pool, &f.teacher, None).await.unwrap().is_empty());
    stranger.cleanup().await;
    f.cleanup().await;
}

/// Another teacher's assignment looks like a missing one. An admin manages all.
#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn teachers_reach_only_their_own_assignments() {
    let f = Fixture::new(json!([choice()])).await;
    let assignment = f.assign(None, None).await;
    let student = f.students[0].0;
    f.login(&assignment).await;
    let other = Fixture::new(json!([choice()])).await;
    let patch = AssignmentPatch::default();
    let user = &other.teacher;
    assert_eq!(code(&report(&f.pool, user, &assignment).await), "not_found");
    assert_eq!(
        code(&update(&f.pool, user, &assignment, &patch).await),
        "not_found"
    );
    assert_eq!(
        code(&unlock(&f.pool, user, &assignment, student).await),
        "not_found"
    );
    assert_eq!(code(&delete(&f.pool, user, &assignment).await), "not_found");
    assert!(list(&f.pool, user, Some(&f.run)).await.unwrap().is_empty());
    let taken = NewAssignment {
        id: assignment.clone(),
        ..other.new_assignment()
    };
    assert_eq!(code(&create(&f.pool, user, &taken).await), "not_found");

    let admin = AuthUser {
        role: "admin".into(),
        ..other.teacher.clone()
    };
    assert_eq!(list(&f.pool, &admin, Some(&f.run)).await.unwrap().len(), 1);
    report(&f.pool, &admin, &assignment).await.unwrap();
    unlock(&f.pool, &admin, &assignment, student).await.unwrap();
    // A student from elsewhere has nothing to unlock here.
    let foreign = unlock(&f.pool, &admin, &assignment, other.students[0].0).await;
    assert_eq!(code(&foreign), "not_found");
    delete(&f.pool, &admin, &assignment).await.unwrap();
    assert_eq!(public_view(&f.pool, &assignment).await.unwrap(), None);
    for table in ["assignment_access", "assignment_attempts"] {
        let left = format!("SELECT count(*) FROM {table} WHERE assignment_id = $1");
        assert_eq!(f.count(&left, &assignment).await, 0);
    }
    other.cleanup().await;
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn changes_are_checked_and_closing_twice_keeps_the_deadline() {
    let f = Fixture::at(json!([choice()]), 1_800_000_000_000).await;
    let assignment = f.assign(None, None).await;
    for (expected, patch) in [
        (
            "deadline_in_past",
            json!({"deadline": 1_800_000_000_000_i64}),
        ),
        ("attempts_out_of_range", json!({"maxAttempts": 21})),
        (
            "invalid_request",
            json!({"closeNow": true, "deadline": null}),
        ),
        ("invalid_request", json!({"closeNow": false})),
    ] {
        let refused = f.patch(&assignment, patch.clone()).await;
        assert_eq!(code(&refused), expected, "{patch}");
    }
    let limited = f
        .patch(&assignment, json!({"maxAttempts": 2}))
        .await
        .unwrap();
    assert_eq!((limited.max_attempts, limited.deadline), (Some(2), None));
    let same = f.patch(&assignment, json!({})).await.unwrap();
    assert_eq!(same, limited);
    let unlimited = f
        .patch(&assignment, json!({"maxAttempts": null}))
        .await
        .unwrap();
    assert_eq!(unlimited.max_attempts, None);

    let closed = f.close(&assignment).await;
    assert_eq!(
        (closed.state.as_str(), closed.deadline),
        ("closed", Some(1_800_000_000_000))
    );
    f.set_clock(1_800_000_060_000).await;
    assert_eq!(f.close(&assignment).await, closed);
    f.cleanup().await;
}

/// Counts refer to the class as it is now. Whoever answered stays in the report.
#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn former_members_stay_in_the_report() {
    let mut f = Fixture::new(json!([choice()])).await;
    let ben = f.add_student("Ben", "Kunz").await;
    let anna = f.add_student("Anna", "Berger").await;
    let assignment = f.assign(None, None).await;
    let (token, attempt) = f.begin(&assignment, &[0.0]).await;
    submit(&f.pool, &assignment, &token, attempt).await.unwrap();
    let mia = f.students[0].0;
    let rows = |r: &AssignmentReport| -> Vec<(i64, bool, bool, &'static str)> {
        r.students
            .iter()
            .map(|s| (s.student_id, s.active, s.in_class, s.state))
            .collect()
    };
    let counts = |r: &AssignmentReport| {
        let a = &r.assignment;
        (a.submitted_count, a.roster_count, a.attempt_count)
    };

    let all = report(&f.pool, &f.teacher, &assignment).await.unwrap();
    assert_eq!(
        rows(&all),
        [
            (anna, true, true, "not_started"),
            (ben, true, true, "not_started"),
            (mia, true, true, "submitted")
        ]
    );
    assert_eq!(counts(&all), (1, 3, 1));

    // Mia answered and stays, Ben did not and disappears. Neither is on the roster.
    remove_student_from_class(&f.db, mia, f.class_id, None)
        .await
        .unwrap();
    set_student_active(&f.db, ben, false, None).await.unwrap();
    let left = report(&f.pool, &f.teacher, &assignment).await.unwrap();
    assert_eq!(
        rows(&left),
        [
            (anna, true, true, "not_started"),
            (mia, true, false, "submitted")
        ]
    );
    assert_eq!(counts(&left), (0, 1, 1));
    let public = public_view(&f.pool, &assignment).await.unwrap().unwrap();
    assert_eq!(
        public
            .roster
            .iter()
            .map(|s| s.student_id)
            .collect::<Vec<_>>(),
        [anna]
    );

    // Without the class nothing is lost but the students who never answered.
    delete_class(&f.db, f.class_id, None).await.unwrap();
    let gone = report(&f.pool, &f.teacher, &assignment).await.unwrap();
    assert_eq!(rows(&gone), [(mia, true, false, "submitted")]);
    assert_eq!(
        (gone.assignment.class_id, gone.assignment.state.as_str()),
        (None, "unavailable")
    );
    assert_eq!(gone.assignment.class_name, "Klasse 4b");
    let public = public_view(&f.pool, &assignment).await.unwrap().unwrap();
    assert_eq!(
        (public.state.as_str(), public.roster.len()),
        ("unavailable", 0)
    );

    // Deleting the student deletes the results.
    remove_student(&f.db, mia, None).await.unwrap();
    let nobody = report(&f.pool, &f.teacher, &assignment).await.unwrap();
    assert!(nobody.students.is_empty() && nobody.assignment.attempt_count == 0);
    f.cleanup().await;
}

/// Rows from before migration 030 block their quiz, so they must be visible and deletable.
#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn an_assignment_from_before_the_migration_can_be_listed_and_deleted() {
    let f = Fixture::new(json!([choice()])).await;
    let (id, (student, pin)) = (f.new_assignment().id, f.students[0].clone());
    sqlx::query(
        "INSERT INTO assignments (id, quiz_id, assigned_at, owner_id) VALUES ($1, $2, now(), $3)",
    )
    .bind(&id)
    .bind(&f.run)
    .bind(f.teacher.user_id)
    .execute(&f.pool)
    .await
    .unwrap();
    let listed = list(&f.pool, &f.teacher, None).await.unwrap();
    assert_eq!((listed.len(), listed[0].state.as_str()), (1, "unavailable"));
    assert_eq!(listed[0].quiz_subject, "Bruchrechnen 1");
    assert!(report(&f.pool, &f.teacher, &id)
        .await
        .unwrap()
        .students
        .is_empty());
    assert_eq!(code(&login(&f.pool, &id, student, &pin).await), "invalid");
    delete(&f.pool, &f.teacher, &id).await.unwrap();
    f.cleanup().await;
}
