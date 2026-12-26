//! Bulk changes and bulk deletions of the same classes and students. PostgreSQL changes
//! rows in the order it finds them, so every path has to lock by id first.

use super::*;
use crate::db::{
    bulk_assign_students, bulk_delete_classes, bulk_delete_students, bulk_remove_students,
    bulk_set_class_active, bulk_set_student_active,
};

/// Rewrites the first row until it lies behind the second one in the table.
async fn swap_places(pool: &PgPool, table: &str, first: i64, second: i64) {
    for _ in 0..1000 {
        sqlx::query(&format!("UPDATE {table} SET id = id WHERE id = $1"))
            .bind(first)
            .execute(pool)
            .await
            .unwrap();
        let behind: bool = sqlx::query_scalar(&format!(
            "SELECT (SELECT ctid FROM {table} WHERE id = $1) > \
                    (SELECT ctid FROM {table} WHERE id = $2)"
        ))
        .bind(first)
        .bind(second)
        .fetch_one(pool)
        .await
        .unwrap();
        if behind {
            return;
        }
    }
    panic!("{table}: rows keep their order");
}

#[derive(Clone, Copy, Debug)]
enum Change {
    ActivateClasses,
    CreateStudent,
    ActivateStudents,
    Enrol,
    Unenrol,
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "requires disposable PostgreSQL"]
async fn bulk_changes_and_bulk_deletions_do_not_deadlock() {
    let mut problems = Vec::new();
    for change in [
        Change::ActivateClasses,
        Change::CreateStudent,
        Change::ActivateStudents,
        Change::Enrol,
        Change::Unenrol,
    ] {
        let mut f = Fixture::new(json!([])).await;
        // Sequential scans meet the rows in the order they lie in the table.
        let options = (*f.pool.connect_options())
            .clone()
            .options([("enable_indexscan", "off"), ("enable_bitmapscan", "off")]);
        f.pool = sqlx::postgres::PgPoolOptions::new()
            .connect_with(options)
            .await
            .unwrap();
        f.db = Some(f.pool.clone());
        f.add_student("Ben", "Kunz").await;
        let owner = f.teacher.user_id;
        let second_class = create_class(&f.db, "Klasse 5a", owner).await.unwrap();
        let classes = vec![f.class_id, second_class];
        let students: Vec<i64> = f.students.iter().map(|(id, _)| *id).collect();
        let memberships: Vec<i64> =
            sqlx::query_scalar("SELECT id FROM class_students WHERE class_id = $1 ORDER BY id")
                .bind(f.class_id)
                .fetch_all(&f.pool)
                .await
                .unwrap();
        swap_places(&f.pool, "classes", classes[0], classes[1]).await;
        swap_places(&f.pool, "students", students[0], students[1]).await;
        swap_places(&f.pool, "class_students", memberships[0], memberships[1]).await;

        let of_classes = matches!(change, Change::ActivateClasses | Change::CreateStudent);
        let row = match change {
            Change::ActivateClasses | Change::CreateStudent => Row::Class,
            Change::ActivateStudents | Change::Enrol => Row::Student,
            Change::Unenrol => Row::Membership,
        };
        let gate = f.hold(row, "").await;
        // The deletion waits for the lower id and wants the higher one next.
        let (db, ids) = (f.db.clone(), [classes.clone(), students.clone()]);
        let deletion = tokio::spawn(async move {
            let [classes, students] = ids;
            if of_classes {
                let deleted = bulk_delete_classes(&db, classes, None, 10).await;
                deleted.map(|done| done.succeeded.len())
            } else {
                let deleted = bulk_delete_students(&db, students, None, 10).await;
                deleted.map(|done| done.succeeded.len())
            }
        });
        f.blocked(1).await;
        let (db, first_class) = (f.db.clone(), f.class_id);
        let backwards = |ids: &[i64]| ids.iter().rev().copied().collect::<Vec<i64>>();
        let (classes, students) = (backwards(&classes), backwards(&students));
        let changed = tokio::spawn(async move {
            match change {
                Change::ActivateClasses => bulk_set_class_active(&db, classes, true, None, 10)
                    .await
                    .err(),
                Change::CreateStudent => {
                    create_student(&db, "Lea", "Wyss", &classes, owner, None, None, "-")
                        .await
                        .err()
                }
                Change::ActivateStudents => bulk_set_student_active(&db, students, true, None, 10)
                    .await
                    .err(),
                Change::Enrol => bulk_assign_students(&db, students, second_class, None, 10)
                    .await
                    .err(),
                Change::Unenrol => bulk_remove_students(&db, students, first_class, None, 10)
                    .await
                    .err(),
            }
        });
        f.blocked(2).await;
        gate.commit().await.unwrap();
        let (deleted, error) =
            within(async { (deletion.await.unwrap(), changed.await.unwrap()) }).await;
        // The classes of a new student may be gone by now, which is an answer.
        if deleted != Ok(2) || error.as_ref().is_some_and(|e| e.contains("deadlock")) {
            problems.push(format!("{change:?}: {deleted:?} {error:?}"));
        }
        f.cleanup().await;
    }
    assert!(problems.is_empty(), "{problems:#?}");
}
