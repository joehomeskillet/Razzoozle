use sqlx::PgPool;

use super::types::{
    ClassBulkResult, ClassFailedEntry, StudentBulkAssignResult, StudentBulkResult,
    StudentFailedEntry, StudentSkippedEntry,
};

fn normalize_bulk_ids(ids: Vec<i64>) -> Vec<i64> {
    let mut seen = std::collections::HashSet::with_capacity(ids.len());
    let mut out = Vec::with_capacity(ids.len());
    for id in ids {
        if seen.insert(id) {
            out.push(id);
        }
    }
    out
}

/// Bulk-set `classes.active` (owner-scoped, single transaction).
/// Dedupes `ids`. Already-matching active values count as succeeded (idempotent).
/// Missing / not-owned ids land in `failed` with reason `not_found`.
/// Caller must enforce `ids.len() ≤ max` (typically [`super::types::BULK_MAX_IDS`]).
pub async fn bulk_set_class_active(
    pool: &Option<PgPool>,
    ids: Vec<i64>,
    active: bool,
    me: Option<i64>,
    max: usize,
) -> Result<ClassBulkResult, String> {
    let pool = match pool {
        Some(p) => p,
        None => return Err("no database configured".to_string()),
    };

    if ids.len() > max {
        return Err(format!("too many ids (max {max})"));
    }

    let ids = normalize_bulk_ids(ids);
    if ids.is_empty() {
        return Ok(ClassBulkResult {
            succeeded: Vec::new(),
            failed: Vec::new(),
        });
    }

    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;

    let updated: Vec<(i64,)> = sqlx::query_as(
        "UPDATE classes SET active = $1 WHERE id IN ( \
           SELECT id FROM classes \
           WHERE id = ANY($2) AND ($3::bigint IS NULL OR owner_id = $3) \
           ORDER BY id FOR UPDATE \
         ) RETURNING id",
    )
    .bind(active)
    .bind(&ids)
    .bind(me)
    .fetch_all(&mut *tx)
    .await
    .map_err(|e| e.to_string())?;

    let succeeded_set: std::collections::HashSet<i64> =
        updated.into_iter().map(|(id,)| id).collect();

    // Preserve request order for succeeded.
    let mut succeeded = Vec::with_capacity(succeeded_set.len());
    let mut failed = Vec::new();
    for id in ids {
        if succeeded_set.contains(&id) {
            succeeded.push(id);
        } else {
            failed.push(ClassFailedEntry {
                id,
                reason: "not_found",
            });
        }
    }

    tx.commit().await.map_err(|e| e.to_string())?;
    Ok(ClassBulkResult { succeeded, failed })
}

/// Bulk-delete classes (owner-scoped, single transaction).
///
/// Assertion: class_students CASCADE; legacy students.class_id SET NULL by FK.
/// class_labels CASCADE. Students rows and game results are retained.
/// Dedupes `ids`. Missing / not-owned → `failed` with reason `not_found`.
/// Caller must enforce `ids.len() ≤ max` (typically [`super::types::BULK_MAX_IDS`]).
pub async fn bulk_delete_classes(
    pool: &Option<PgPool>,
    ids: Vec<i64>,
    me: Option<i64>,
    max: usize,
) -> Result<ClassBulkResult, String> {
    let pool = match pool {
        Some(p) => p,
        None => return Err("no database configured".to_string()),
    };

    if ids.len() > max {
        return Err(format!("too many ids (max {max})"));
    }

    let ids = normalize_bulk_ids(ids);
    if ids.is_empty() {
        return Ok(ClassBulkResult {
            succeeded: Vec::new(),
            failed: Vec::new(),
        });
    }

    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;
    super::lock_class_deletion(&mut tx, &ids, me)
        .await
        .map_err(|e| e.to_string())?;

    // class_students CASCADE; legacy students.class_id SET NULL by FK
    let deleted: Vec<(i64,)> = sqlx::query_as(
        "DELETE FROM classes \
         WHERE id = ANY($1) AND ($2::bigint IS NULL OR owner_id = $2) \
         RETURNING id",
    )
    .bind(&ids)
    .bind(me)
    .fetch_all(&mut *tx)
    .await
    .map_err(|e| e.to_string())?;

    let succeeded_set: std::collections::HashSet<i64> =
        deleted.into_iter().map(|(id,)| id).collect();

    let mut succeeded = Vec::with_capacity(succeeded_set.len());
    let mut failed = Vec::new();
    for id in ids {
        if succeeded_set.contains(&id) {
            succeeded.push(id);
        } else {
            failed.push(ClassFailedEntry {
                id,
                reason: "not_found",
            });
        }
    }

    tx.commit().await.map_err(|e| e.to_string())?;
    Ok(ClassBulkResult { succeeded, failed })
}

pub async fn bulk_set_student_active(
    pool: &Option<PgPool>,
    ids: Vec<i64>,
    active: bool,
    me: Option<i64>,
    max: usize,
) -> Result<StudentBulkResult, String> {
    let pool = match pool {
        Some(p) => p,
        None => return Err("no database configured".to_string()),
    };

    if ids.len() > max {
        return Err(format!("too many ids (max {max})"));
    }

    let ids = normalize_bulk_ids(ids);
    if ids.is_empty() {
        return Ok(StudentBulkResult {
            succeeded: Vec::new(),
            failed: Vec::new(),
        });
    }

    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;

    // $1 = active, $2 = me, $3 = ids
    let updated: Vec<(i64,)> = sqlx::query_as(
        "UPDATE students SET active = $1 WHERE id IN ( \
           SELECT id FROM students \
           WHERE id = ANY($3) AND ($2::bigint IS NULL \
             OR owner_id = $2 \
             OR EXISTS ( \
               SELECT 1 FROM class_students cs \
               INNER JOIN classes c ON cs.class_id = c.id \
               WHERE cs.student_id = students.id AND c.owner_id = $2 \
             )) \
           ORDER BY id FOR UPDATE \
         ) RETURNING id",
    )
    .bind(active)
    .bind(me)
    .bind(&ids)
    .fetch_all(&mut *tx)
    .await
    .map_err(|e| e.to_string())?;

    let succeeded_set: std::collections::HashSet<i64> =
        updated.into_iter().map(|(id,)| id).collect();

    let mut succeeded = Vec::with_capacity(succeeded_set.len());
    let mut failed = Vec::new();
    for id in ids {
        if succeeded_set.contains(&id) {
            succeeded.push(id);
        } else {
            failed.push(StudentFailedEntry {
                id,
                reason: "not_found",
            });
        }
    }

    tx.commit().await.map_err(|e| e.to_string())?;
    Ok(StudentBulkResult { succeeded, failed })
}

/// Bulk-delete students in one transaction.
///
/// Same rule as [`super::remove_student`]: only the student's `owner_id`, or an
/// admin (`me == None`), may delete the row. A teacher who merely owns a class
/// the student sits in gets `not_found` and no writes. They unlink that class
/// via [`super::remove_student_from_class`] instead.
/// `class_students` CASCADE by FK.
pub async fn bulk_delete_students(
    pool: &Option<PgPool>,
    ids: Vec<i64>,
    me: Option<i64>,
    max: usize,
) -> Result<StudentBulkResult, String> {
    let pool = match pool {
        Some(p) => p,
        None => return Err("no database configured".to_string()),
    };

    if ids.len() > max {
        return Err(format!("too many ids (max {max})"));
    }

    let ids = normalize_bulk_ids(ids);
    if ids.is_empty() {
        return Ok(StudentBulkResult {
            succeeded: Vec::new(),
            failed: Vec::new(),
        });
    }

    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;
    super::lock_student_deletion(&mut tx, &ids, me)
        .await
        .map_err(|e| e.to_string())?;

    // $1 = ids, $2 = me. Class ownership is not enough (see remove_student).
    let deleted: Vec<(i64,)> = sqlx::query_as(
        "DELETE FROM students \
         WHERE id = ANY($1) AND ($2::bigint IS NULL OR owner_id = $2) \
         RETURNING id",
    )
    .bind(&ids)
    .bind(me)
    .fetch_all(&mut *tx)
    .await
    .map_err(|e| e.to_string())?;

    let succeeded_set: std::collections::HashSet<i64> =
        deleted.into_iter().map(|(id,)| id).collect();

    let mut succeeded = Vec::with_capacity(succeeded_set.len());
    let mut failed = Vec::new();
    for id in ids {
        if succeeded_set.contains(&id) {
            succeeded.push(id);
        } else {
            failed.push(StudentFailedEntry {
                id,
                reason: "not_found",
            });
        }
    }

    tx.commit().await.map_err(|e| e.to_string())?;
    Ok(StudentBulkResult { succeeded, failed })
}

/// Bulk-assign students to a class (owner-scoped, single transaction).
/// Target class must be owned. Already-member → skipped. Unmanageable student → failed not_found.
pub async fn bulk_assign_students(
    pool: &Option<PgPool>,
    ids: Vec<i64>,
    class_id: i64,
    me: Option<i64>,
    max: usize,
) -> Result<StudentBulkAssignResult, String> {
    let pool = match pool {
        Some(p) => p,
        None => return Err("no database configured".to_string()),
    };

    if ids.len() > max {
        return Err(format!("too many ids (max {max})"));
    }

    let ids = normalize_bulk_ids(ids);
    if ids.is_empty() {
        return Ok(StudentBulkAssignResult {
            succeeded: Vec::new(),
            skipped: Vec::new(),
            failed: Vec::new(),
        });
    }

    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;

    // Target class must be owned by me (or admin). The new rows refer to class and
    // students, so both are locked in the order a deletion takes them.
    let owns_class: Option<(i64,)> = sqlx::query_as(
        "SELECT id FROM classes WHERE id = $1 AND ($2::bigint IS NULL OR owner_id = $2) \
         FOR KEY SHARE",
    )
    .bind(class_id)
    .bind(me)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| e.to_string())?;

    if owns_class.is_none() {
        // Class missing / not owned → every id fails as not_found (no ownership leak).
        let failed = ids
            .into_iter()
            .map(|id| StudentFailedEntry {
                id,
                reason: "not_found",
            })
            .collect();
        tx.rollback().await.ok();
        return Ok(StudentBulkAssignResult {
            succeeded: Vec::new(),
            skipped: Vec::new(),
            failed,
        });
    }

    // Manageable students among the request set.
    let manageable: Vec<(i64,)> = sqlx::query_as(
        "SELECT id FROM students \
         WHERE id = ANY($1) AND ($2::bigint IS NULL \
           OR owner_id = $2 \
           OR EXISTS ( \
             SELECT 1 FROM class_students cs \
             INNER JOIN classes c ON cs.class_id = c.id \
             WHERE cs.student_id = students.id AND c.owner_id = $2 \
           )) \
         ORDER BY id FOR KEY SHARE",
    )
    .bind(&ids)
    .bind(me)
    .fetch_all(&mut *tx)
    .await
    .map_err(|e| e.to_string())?;

    let manageable_set: std::collections::HashSet<i64> =
        manageable.into_iter().map(|(id,)| id).collect();

    // Already enrolled in the target class.
    let already: Vec<(i64,)> = sqlx::query_as(
        "SELECT student_id FROM class_students \
         WHERE class_id = $1 AND student_id = ANY($2)",
    )
    .bind(class_id)
    .bind(&ids)
    .fetch_all(&mut *tx)
    .await
    .map_err(|e| e.to_string())?;

    let already_set: std::collections::HashSet<i64> = already.into_iter().map(|(id,)| id).collect();

    let mut to_insert = Vec::new();
    let mut succeeded = Vec::new();
    let mut skipped = Vec::new();
    let mut failed = Vec::new();

    for id in ids {
        if !manageable_set.contains(&id) {
            failed.push(StudentFailedEntry {
                id,
                reason: "not_found",
            });
        } else if already_set.contains(&id) {
            skipped.push(StudentSkippedEntry {
                id,
                reason: "already_member",
            });
        } else {
            to_insert.push(id);
            succeeded.push(id);
        }
    }

    if !to_insert.is_empty() {
        to_insert.sort_unstable();
        sqlx::query(
            "INSERT INTO class_students (class_id, student_id, joined_at) \
             SELECT $1, unnest($2::bigint[]), now() \
             ON CONFLICT (class_id, student_id) DO NOTHING",
        )
        .bind(class_id)
        .bind(&to_insert)
        .execute(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;
    }

    tx.commit().await.map_err(|e| e.to_string())?;
    Ok(StudentBulkAssignResult {
        succeeded,
        skipped,
        failed,
    })
}

/// Bulk-remove students from a class (owner-scoped, single transaction).
/// Only removes the class_students row; student rows are retained.
/// Target class must be owned. Not enrolled / not owned → failed not_found.
pub async fn bulk_remove_students(
    pool: &Option<PgPool>,
    ids: Vec<i64>,
    class_id: i64,
    me: Option<i64>,
    max: usize,
) -> Result<StudentBulkResult, String> {
    let pool = match pool {
        Some(p) => p,
        None => return Err("no database configured".to_string()),
    };

    if ids.len() > max {
        return Err(format!("too many ids (max {max})"));
    }

    let ids = normalize_bulk_ids(ids);
    if ids.is_empty() {
        return Ok(StudentBulkResult {
            succeeded: Vec::new(),
            failed: Vec::new(),
        });
    }

    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;

    let owns_class: Option<(i64,)> = sqlx::query_as(
        "SELECT id FROM classes WHERE id = $1 AND ($2::bigint IS NULL OR owner_id = $2)",
    )
    .bind(class_id)
    .bind(me)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| e.to_string())?;

    if owns_class.is_none() {
        let failed = ids
            .into_iter()
            .map(|id| StudentFailedEntry {
                id,
                reason: "not_found",
            })
            .collect();
        tx.rollback().await.ok();
        return Ok(StudentBulkResult {
            succeeded: Vec::new(),
            failed,
        });
    }

    let removed: Vec<(i64,)> = sqlx::query_as(
        "DELETE FROM class_students WHERE id IN ( \
           SELECT id FROM class_students \
           WHERE class_id = $1 AND student_id = ANY($2) \
           ORDER BY id FOR UPDATE \
         ) RETURNING student_id",
    )
    .bind(class_id)
    .bind(&ids)
    .fetch_all(&mut *tx)
    .await
    .map_err(|e| e.to_string())?;

    let succeeded_set: std::collections::HashSet<i64> =
        removed.into_iter().map(|(id,)| id).collect();

    let mut succeeded = Vec::with_capacity(succeeded_set.len());
    let mut failed = Vec::new();
    for id in ids {
        if succeeded_set.contains(&id) {
            succeeded.push(id);
        } else {
            failed.push(StudentFailedEntry {
                id,
                reason: "not_found",
            });
        }
    }

    tx.commit().await.map_err(|e| e.to_string())?;
    Ok(StudentBulkResult { succeeded, failed })
}
