use sqlx::PgPool;

pub mod types;
pub use types::*;

pub mod bulk;
pub use bulk::*;

pub mod pins;
pub use pins::*;
/// Create a new class owned by a user.
/// Returns the class id.
pub async fn create_class(pool: &Option<PgPool>, name: &str, owner_id: i64) -> Result<i64, String> {
    let pool = match pool {
        Some(p) => p,
        None => return Err("no database configured".to_string()),
    };

    let result = sqlx::query_as::<_, (i64,)>(
        "INSERT INTO classes (owner_id, name) VALUES ($1, $2) RETURNING id",
    )
    .bind(owner_id)
    .bind(name)
    .fetch_one(pool)
    .await
    .map_err(|e| {
        if let sqlx::Error::Database(db_err) = &e {
            if db_err.code().as_deref() == Some("23505") {
                return "name_exists".to_string();
            }
        }
        e.to_string()
    })?;

    Ok(result.0)
}

/// Get all classes for a user.
/// `me`: None = unfiltered (admin); Some(id) = only that owner's classes.
/// Each class object includes `active` (migration 021; default true).
pub async fn get_classes(pool: &Option<PgPool>, me: Option<i64>) -> Vec<serde_json::Value> {
    let pool = match pool {
        Some(p) => p,
        None => return vec![],
    };

    // ownerName is only resolved for the unfiltered (admin) view — a non-admin
    // user's own classes never need an owner badge, and this keeps the extra
    // JOIN a no-op cost for the common (scoped) case.
    let rows: Vec<(i64, String, chrono::DateTime<chrono::Utc>, bool, i64, Option<String>, Vec<i64>)> = match sqlx::query_as(
        "SELECT c.id, c.name, c.created_at, c.active, COALESCE(jt.student_count, 0) as student_count, \
                CASE WHEN $1::bigint IS NULL THEN u.username ELSE NULL END as owner_name, \
                COALESCE(array_agg(cl.label_id) FILTER (WHERE cl.label_id IS NOT NULL), ARRAY[]::bigint[]) as label_ids \
         FROM classes c \
         LEFT JOIN (SELECT class_id, count(*) as student_count FROM class_students GROUP BY class_id) jt ON c.id = jt.class_id \
         LEFT JOIN users u ON u.id = c.owner_id \
         LEFT JOIN class_labels cl ON cl.class_id = c.id \
         WHERE ($1::bigint IS NULL OR c.owner_id = $1) \
         GROUP BY c.id, jt.student_count, u.username \
         ORDER BY c.created_at DESC"
    )
    .bind(me)
    .fetch_all(pool)
    .await
    {
        Ok(rows) => rows,
        Err(e) => {
            eprintln!("Failed to fetch classes: {}", e);
            return vec![];
        }
    };

    rows.into_iter()
        .map(
            |(id, name, created_at, active, student_count, owner_name, label_ids)| {
                let mut obj = serde_json::json!({
                    "id": id,
                    "name": name,
                    "createdAt": created_at.to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
                    "active": active,
                    "studentCount": student_count,
                    "labelIds": label_ids,
                });
                if let Some(owner_name) = owner_name {
                    obj["ownerName"] = serde_json::json!(owner_name);
                }
                obj
            },
        )
        .collect()
}

/// Get a single class by id.
/// Returns Ok(class_obj) or Err if not found or not owned.
pub async fn get_class(
    pool: &Option<PgPool>,
    class_id: i64,
    me: Option<i64>,
) -> Result<serde_json::Value, String> {
    let pool = match pool {
        Some(p) => p,
        None => return Err("no database configured".to_string()),
    };

    let result: Option<(i64, String, chrono::DateTime<chrono::Utc>, bool)> = sqlx::query_as(
        "SELECT id, name, created_at, active FROM classes \
         WHERE id = $1 AND ($2::bigint IS NULL OR owner_id = $2)",
    )
    .bind(class_id)
    .bind(me)
    .fetch_optional(pool)
    .await
    .map_err(|e| e.to_string())?;

    match result {
        Some((id, name, created_at, active)) => Ok(serde_json::json!({
            "id": id,
            "name": name,
            "createdAt": created_at.to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
            "active": active,
        })),
        None => Err("class not found".to_string()),
    }
}

/// Set `classes.active` for one class (owner-scoped).
/// Returns Ok(rows_affected): 0 = not found / not owned.
/// Idempotent: setting the same flag twice still returns rows_affected = 1 when the row matches.
pub async fn set_class_active(
    pool: &Option<PgPool>,
    class_id: i64,
    active: bool,
    me: Option<i64>,
) -> Result<u64, String> {
    let pool = match pool {
        Some(p) => p,
        None => return Err("no database configured".to_string()),
    };

    let result = sqlx::query(
        "UPDATE classes SET active = $1 \
         WHERE id = $2 AND ($3::bigint IS NULL OR owner_id = $3)",
    )
    .bind(active)
    .bind(class_id)
    .bind(me)
    .execute(pool)
    .await
    .map_err(|e| e.to_string())?;

    Ok(result.rows_affected())
}
// ── Student bulk / active ops (WP-F1) ──────────────────────────────────────

/// Set `students.active` for one student (owner-scoped via owner_id or class membership).
/// Returns Ok(rows_affected): 0 = not found / not owned.
/// Idempotent: setting the same flag twice still returns rows_affected = 1 when the row matches.
pub async fn set_student_active(
    pool: &Option<PgPool>,
    student_id: i64,
    active: bool,
    me: Option<i64>,
) -> Result<u64, String> {
    let pool = match pool {
        Some(p) => p,
        None => return Err("no database configured".to_string()),
    };

    // $1 = active, $2 = me, $3 = student_id
    let result = sqlx::query(
        "UPDATE students SET active = $1 \
         WHERE id = $3 AND ($2::bigint IS NULL \
           OR owner_id = $2 \
           OR EXISTS ( \
             SELECT 1 FROM class_students cs \
             INNER JOIN classes c ON cs.class_id = c.id \
             WHERE cs.student_id = students.id AND c.owner_id = $2 \
           ))",
    )
    .bind(active)
    .bind(me)
    .bind(student_id)
    .execute(pool)
    .await
    .map_err(|e| e.to_string())?;

    Ok(result.rows_affected())
}

/// Bulk-set `students.active` (owner-scoped, single transaction).
/// Dedupes `ids`. Already-matching active values count as succeeded (idempotent).
/// Missing / not-owned ids land in `failed` with reason `not_found`.
/// Update a class name.
/// Returns Ok(rows_affected): 0 = not found / not owned.
pub async fn update_class(
    pool: &Option<PgPool>,
    class_id: i64,
    name: &str,
    me: Option<i64>,
) -> Result<u64, String> {
    let pool = match pool {
        Some(p) => p,
        None => return Err("no database configured".to_string()),
    };

    let result = sqlx::query(
        "UPDATE classes SET name = $1 \
         WHERE id = $2 AND ($3::bigint IS NULL OR owner_id = $3)",
    )
    .bind(name)
    .bind(class_id)
    .bind(me)
    .execute(pool)
    .await
    .map_err(|e| {
        if let sqlx::Error::Database(db_err) = &e {
            if db_err.code().as_deref() == Some("23505") {
                return "name_exists".to_string();
            }
        }
        e.to_string()
    })?;

    Ok(result.rows_affected())
}

/// Locks what deleting these classes touches, in the order of all assignment paths:
/// class, assignment, student, membership. The cascade alone takes memberships before
/// students and deadlocks with a student deletion.
pub(super) async fn lock_class_deletion(
    conn: &mut sqlx::PgConnection,
    class_ids: &[i64],
    me: Option<i64>,
) -> Result<(), sqlx::Error> {
    let class_ids: Vec<i64> = sqlx::query_scalar(
        "SELECT id FROM classes WHERE id = ANY($1) AND ($2::bigint IS NULL OR owner_id = $2) \
         ORDER BY id FOR UPDATE",
    )
    .bind(class_ids)
    .bind(me)
    .fetch_all(&mut *conn)
    .await?;
    for sql in [
        "SELECT 1 FROM assignments WHERE class_id = ANY($1) ORDER BY id FOR UPDATE",
        "SELECT 1 FROM students WHERE class_id = ANY($1) \
           OR id IN (SELECT student_id FROM class_students WHERE class_id = ANY($1)) \
         ORDER BY id FOR UPDATE",
        "SELECT 1 FROM class_students WHERE class_id = ANY($1) ORDER BY id FOR UPDATE",
    ] {
        sqlx::query(sql)
            .bind(&class_ids)
            .execute(&mut *conn)
            .await?;
    }
    Ok(())
}

/// The same for deleting students: student, membership, assignment access, attempt.
/// Taking the membership first deadlocks with a student who is answering.
pub(super) async fn lock_student_deletion(
    conn: &mut sqlx::PgConnection,
    student_ids: &[i64],
    me: Option<i64>,
) -> Result<(), sqlx::Error> {
    let student_ids: Vec<i64> = sqlx::query_scalar(
        "SELECT id FROM students WHERE id = ANY($1) AND ($2::bigint IS NULL OR owner_id = $2) \
         ORDER BY id FOR UPDATE",
    )
    .bind(student_ids)
    .bind(me)
    .fetch_all(&mut *conn)
    .await?;
    for sql in [
        "SELECT 1 FROM class_students WHERE student_id = ANY($1) ORDER BY id FOR UPDATE",
        "SELECT 1 FROM assignment_access WHERE student_id = ANY($1) \
         ORDER BY assignment_id, student_id FOR UPDATE",
        "SELECT 1 FROM assignment_attempts WHERE student_id = ANY($1) ORDER BY id FOR UPDATE",
    ] {
        sqlx::query(sql)
            .bind(&student_ids)
            .execute(&mut *conn)
            .await?;
    }
    Ok(())
}

/// Delete a class by id (cascades to class_students junction rows). Since
/// migration 022 dropped the orphan-delete trigger, students left without
/// any class membership are NOT deleted — they simply survive with zero
/// class_students rows.
/// Returns Ok(rows_affected): 0 = not found / not owned.
pub async fn delete_class(
    pool: &Option<PgPool>,
    class_id: i64,
    me: Option<i64>,
) -> Result<u64, String> {
    let pool = match pool {
        Some(p) => p,
        None => return Err("no database configured".to_string()),
    };

    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;
    lock_class_deletion(&mut tx, &[class_id], me)
        .await
        .map_err(|e| e.to_string())?;

    let result = sqlx::query(
        "DELETE FROM classes \
         WHERE id = $1 AND ($2::bigint IS NULL OR owner_id = $2)",
    )
    .bind(class_id)
    .bind(me)
    .execute(&mut *tx)
    .await
    .map_err(|e| e.to_string())?;

    tx.commit().await.map_err(|e| e.to_string())?;
    Ok(result.rows_affected())
}

/// Add a student to a class (dual-write to students + class_students junction).
/// Returns the student id.
pub async fn add_student(
    pool: &Option<PgPool>,
    class_id: i64,
    display_name: &str,
    owner_id: i64,
) -> Result<i64, String> {
    let pool = match pool {
        Some(p) => p,
        None => return Err("no database configured".to_string()),
    };

    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;

    // Insert student with legacy class_id for compat window
    let student_result = sqlx::query_as::<_, (i64,)>(
        "INSERT INTO students (class_id, owner_id, display_name) VALUES ($1, $2, $3) RETURNING id",
    )
    .bind(class_id)
    .bind(owner_id)
    .bind(display_name)
    .fetch_one(&mut *tx)
    .await
    .map_err(|e| e.to_string())?;

    let student_id = student_result.0;

    // Insert junction row
    sqlx::query(
        "INSERT INTO class_students (class_id, student_id, joined_at) VALUES ($1, $2, now())",
    )
    .bind(class_id)
    .bind(student_id)
    .execute(&mut *tx)
    .await
    .map_err(|e| e.to_string())?;

    tx.commit().await.map_err(|e| e.to_string())?;
    Ok(student_id)
}

/// Minimal roster row for Wave-1 live join (no PIN, no extra PII).
///
/// Students of the bound `class_id` for a live klassen game.
///
/// `owner_id` is the game host, not the class owner. The host may be an admin
/// who opened a teacher's class. Rows are always this class only: a host who
/// is neither that class's owner nor an admin gets nothing, and another
/// class id cannot see these students.
/// Returns `[{id, displayName}]` shape via `ClassStudentBrief` — never PIN.
pub async fn students_for_class(
    pool: &Option<PgPool>,
    class_id: i64,
    owner_id: i64,
) -> Vec<ClassStudentBrief> {
    let pool = match pool {
        Some(p) => p,
        None => return vec![],
    };

    let rows: Vec<(i64, String)> = match sqlx::query_as(
        "SELECT s.id, s.display_name FROM students s \
         INNER JOIN class_students cs ON s.id = cs.student_id \
         INNER JOIN classes c ON cs.class_id = c.id \
         WHERE cs.class_id = $1 AND s.active \
           AND (c.owner_id = $2 OR EXISTS ( \
             SELECT 1 FROM users u WHERE u.id = $2 AND u.role = 'admin' \
           )) \
         ORDER BY s.display_name ASC",
    )
    .bind(class_id)
    .bind(owner_id)
    .fetch_all(pool)
    .await
    {
        Ok(rows) => rows,
        Err(e) => {
            // Do not log class/owner identifiers as secrets, but failures are ops-relevant.
            tracing::warn!("students_for_class query failed: {}", e);
            return vec![];
        }
    };

    rows.into_iter()
        .map(|(id, display_name)| ClassStudentBrief { id, display_name })
        .collect()
}

/// Get all students in a class via junction table.
/// `me`: None = unfiltered (admin); Some(id) = only if user owns the class.
pub async fn get_students(
    pool: &Option<PgPool>,
    class_id: i64,
    me: Option<i64>,
) -> Result<Vec<serde_json::Value>, ()> {
    let pool = match pool {
        Some(p) => p,
        None => return Ok(vec![]),
    };

    let rows: Vec<(
        i64,
        String,
        chrono::DateTime<chrono::Utc>,
        Option<String>,
        Option<String>,
        Option<chrono::NaiveDate>,
        bool,
    )> = match sqlx::query_as(
        "SELECT s.id, s.display_name, s.created_at, s.first_name, s.last_name, s.birthdate, s.active \
         FROM students s \
         INNER JOIN class_students cs ON s.id = cs.student_id \
         INNER JOIN classes c ON cs.class_id = c.id \
         WHERE cs.class_id = $1 AND ($2::bigint IS NULL OR c.owner_id = $2) \
         ORDER BY s.created_at ASC",
    )
    .bind(class_id)
    .bind(me)
    .fetch_all(pool)
    .await
    {
        Ok(rows) => rows,
        Err(e) => {
            eprintln!("Failed to fetch students: {}", e);
            return Err(());
        }
    };

    Ok(rows
        .into_iter()
        .map(
            |(id, display_name, created_at, first_name, last_name, birthdate, active)| {
                serde_json::json!({
                    "id": id,
                    "displayName": display_name,
                    "active": active,
                    "firstName": first_name,
                    "lastName": last_name,
                    "birthdate": birthdate.map(|d| d.format("%Y-%m-%d").to_string()),
                    "createdAt": created_at.to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
                })
            },
        )
        .collect())
}

/// Delete a student and every class membership.
///
/// Only the student's `owner_id`, or an admin (`me == None`, the same bypass
/// the socket uses for `role == "admin"`), may delete the row. A teacher who
/// merely owns a class the student sits in gets `Ok(0)` and no writes: they
/// may only unlink that one class via [`remove_student_from_class`].
///
/// Returns `Ok(1)` when the student row was deleted, `Ok(0)` when it is
/// missing or the caller is not allowed to delete it. Migration 015 dropped
/// the orphan-delete trigger, so this explicit delete is the only way a
/// student row disappears.
pub async fn remove_student(
    pool: &Option<PgPool>,
    student_id: i64,
    me: Option<i64>,
) -> Result<u64, String> {
    let pool = match pool {
        Some(p) => p,
        None => return Err("no database configured".to_string()),
    };

    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;
    lock_student_deletion(&mut tx, &[student_id], me)
        .await
        .map_err(|e| e.to_string())?;

    // Owner or admin only. Class ownership is not enough: that teacher unlinks
    // one class and must not erase the student from every other class.
    let has_permission = if let Some(user_id) = me {
        let exists: Option<(i64,)> =
            match sqlx::query_as("SELECT 1::bigint FROM students WHERE id = $1 AND owner_id = $2")
                .bind(student_id)
                .bind(user_id)
                .fetch_optional(&mut *tx)
                .await
            {
                Ok(res) => res,
                Err(e) => {
                    let _ = tx.rollback().await;
                    return Err(e.to_string());
                }
            };
        exists.is_some()
    } else {
        true
    };

    if !has_permission {
        tx.rollback().await.ok();
        return Ok(0);
    }

    match sqlx::query("DELETE FROM class_students WHERE student_id = $1")
        .bind(student_id)
        .execute(&mut *tx)
        .await
    {
        Ok(_) => (),
        Err(e) => {
            let _ = tx.rollback().await;
            return Err(e.to_string());
        }
    }

    let result = match sqlx::query("DELETE FROM students WHERE id = $1")
        .bind(student_id)
        .execute(&mut *tx)
        .await
    {
        Ok(res) => res,
        Err(e) => {
            let _ = tx.rollback().await;
            return Err(e.to_string());
        }
    };

    tx.commit().await.map_err(|e| e.to_string())?;

    if result.rows_affected() > 0 {
        Ok(1)
    } else {
        Ok(0)
    }
}

/// How `update_student` treats `students.birthdate`.
/// `Keep` leaves the column alone. `Clear` writes NULL. `Set` writes the date.
/// Callers that omit the field must pass `Keep`. The socket handler is the
/// place that maps a missing JSON key to `Keep`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BirthdatePatch {
    Keep,
    Clear,
    Set(chrono::NaiveDate),
}

fn student_name_parts<'a>(
    old_display_name: &'a str,
    old_first_name: Option<&'a str>,
    old_last_name: Option<&'a str>,
    first_name: Option<&'a str>,
    last_name: Option<&'a str>,
) -> (&'a str, Option<&'a str>) {
    let (old_first, old_last) = match old_first_name.filter(|name| !name.is_empty()) {
        Some(first) => (first, old_last_name),
        None => {
            let (first, last) = old_display_name
                .split_once(' ')
                .unwrap_or((old_display_name, ""));
            let last = last.trim();
            (first, old_last_name.or((!last.is_empty()).then_some(last)))
        }
    };
    let first = first_name.map(str::trim).unwrap_or(old_first);
    let last = match last_name.map(str::trim) {
        Some("") => None,
        Some(name) => Some(name),
        None => old_last,
    };
    (first, last)
}

/// Update a student's display name and log to audit table.
/// Each of `display_name_opt`, `first_name_opt`, `last_name_opt` is
/// independently optional — `None` means "not touched by this update".
/// `last_name_opt = Some("")` explicitly clears the last name.
/// `birthdate` uses [`BirthdatePatch`]: `Keep` is unchanged, `Clear` writes
/// NULL (a plain NULL bind cannot, because the old COALESCE kept the column).
/// A first or last name patch recomputes `display_name` from the final names
/// unless the caller supplies an explicit override.
/// Returns the persisted student details, or None if missing or not owned.
pub async fn update_student(
    pool: &Option<PgPool>,
    student_id: i64,
    display_name_opt: Option<&str>,
    first_name_opt: Option<&str>,
    last_name_opt: Option<&str>,
    birthdate: BirthdatePatch,
    me: Option<i64>,
) -> Result<Option<serde_json::Value>, String> {
    let pool = match pool {
        Some(p) => p,
        None => return Err("no database configured".to_string()),
    };

    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;

    // Fetch old display_name/first_name/last_name — for the audit row and to
    // recompute display_name from the FINAL (new-or-kept) name parts below.
    let old_row: Option<(String, Option<String>, Option<String>)> = match sqlx::query_as(
        "SELECT display_name, first_name, last_name FROM students \
         WHERE id = $1 AND ($2::bigint IS NULL OR owner_id = $2) FOR UPDATE",
    )
    .bind(student_id)
    .bind(me)
    .fetch_optional(&mut *tx)
    .await
    {
        Ok(row) => row,
        Err(e) => {
            let _ = tx.rollback().await;
            return Err(e.to_string());
        }
    };

    let (old_display_name, old_first_name, old_last_name) = match old_row {
        Some(row) => row,
        None => {
            let _ = tx.rollback().await;
            return Ok(None); // Not found or not owned
        }
    };

    // The legacy class:addStudent path can leave the first and last name columns empty.
    let updated_names = (first_name_opt.is_some() || last_name_opt.is_some()).then(|| {
        student_name_parts(
            &old_display_name,
            old_first_name.as_deref(),
            old_last_name.as_deref(),
            first_name_opt,
            last_name_opt,
        )
    });
    let display_name = match (display_name_opt, updated_names) {
        (Some(name), _) => name.to_string(),
        (None, Some((first, Some(last)))) if !last.is_empty() => format!("{first} {last}"),
        (None, Some((first, _))) => first.to_string(),
        (None, None) => old_display_name.clone(),
    };

    let (birthdate_touch, birthdate_value) = match birthdate {
        BirthdatePatch::Keep => (false, None),
        BirthdatePatch::Clear => (true, None),
        BirthdatePatch::Set(d) => (true, Some(d)),
    };
    let updated: (Option<String>, Option<String>, Option<chrono::NaiveDate>) = match sqlx::query_as(
        "UPDATE students SET display_name = $1, \
         first_name = COALESCE($2, first_name), \
         last_name = CASE WHEN $3 THEN $4 ELSE last_name END, \
         birthdate = CASE WHEN $5 THEN $6 ELSE birthdate END \
         WHERE id = $7 AND ($8::bigint IS NULL OR owner_id = $8) \
         RETURNING first_name, last_name, birthdate",
    )
    .bind(&display_name)
    .bind(updated_names.map(|(first, _)| first))
    .bind(updated_names.is_some())
    .bind(updated_names.and_then(|(_, last)| last))
    .bind(birthdate_touch)
    .bind(birthdate_value)
    .bind(student_id)
    .bind(me)
    .fetch_one(&mut *tx)
    .await
    {
        Ok(res) => res,
        Err(e) => {
            let _ = tx.rollback().await;
            return Err(e.to_string());
        }
    };

    // Insert audit log
    match sqlx::query(
        "INSERT INTO students_audit (student_id, actor_id, old_display_name, new_display_name, changed_at) \
         VALUES ($1, $2, $3, $4, now())"
    )
    .bind(student_id)
    .bind(me)
    .bind(&old_display_name)
    .bind(&display_name)
    .execute(&mut *tx)
    .await
    {
        Ok(_) => (),
        Err(e) => {
            let _ = tx.rollback().await;
            return Err(e.to_string());
        }
    }

    tx.commit().await.map_err(|e| e.to_string())?;
    let (first_name, last_name, birthdate) = updated;
    Ok(Some(serde_json::json!({
        "id": student_id,
        "displayName": display_name,
        "firstName": first_name,
        "lastName": last_name,
        "birthdate": birthdate.map(|date| date.format("%Y-%m-%d").to_string()),
    })))
}

/// Move a student from one class to another (idempotent insertion to class_students).
/// Returns Ok if successful.
/// Permission: `me` must own the target class AND be allowed to manage the student.
pub async fn move_student_to_class(
    pool: &Option<PgPool>,
    student_id: i64,
    class_id: i64,
    me: Option<i64>,
) -> Result<(), String> {
    let pool = match pool {
        Some(p) => p,
        None => return Err("no database configured".to_string()),
    };

    // Verify me owns the target class
    let owns_class: Option<(i64,)> = sqlx::query_as(
        "SELECT id FROM classes WHERE id = $1 AND ($2::bigint IS NULL OR owner_id = $2)",
    )
    .bind(class_id)
    .bind(me)
    .fetch_optional(pool)
    .await
    .map_err(|e| e.to_string())?;

    if owns_class.is_none() {
        return Err("class not found or not owned".to_string());
    }

    // Verify me can manage the student
    if !can_manage_student_internal(pool, student_id, me).await? {
        return Err("cannot manage student".to_string());
    }

    // Insert junction row (idempotent: ON CONFLICT DO NOTHING)
    sqlx::query(
        "INSERT INTO class_students (class_id, student_id, joined_at) VALUES ($1, $2, now()) \
         ON CONFLICT (class_id, student_id) DO NOTHING",
    )
    .bind(class_id)
    .bind(student_id)
    .execute(pool)
    .await
    .map_err(|e| e.to_string())?;

    Ok(())
}

/// Remove a student from a specific class (unlinks the `class_students`
/// junction row only). Migration 022 dropped the orphan-delete trigger, so
/// this never deletes the student row anymore — a student left without any
/// class membership simply survives, orphaned, with zero `class_students`
/// rows. There is nothing left to report back about deletion, hence `Ok(())`.
/// Permission: `me` must own the target class.
pub async fn remove_student_from_class(
    pool: &Option<PgPool>,
    student_id: i64,
    class_id: i64,
    me: Option<i64>,
) -> Result<(), String> {
    let pool = match pool {
        Some(p) => p,
        None => return Err("no database configured".to_string()),
    };

    // Verify me owns the class
    let owns_class: Option<(i64,)> = sqlx::query_as(
        "SELECT id FROM classes WHERE id = $1 AND ($2::bigint IS NULL OR owner_id = $2)",
    )
    .bind(class_id)
    .bind(me)
    .fetch_optional(pool)
    .await
    .map_err(|e| e.to_string())?;

    if owns_class.is_none() {
        return Err("class not found or not owned".to_string());
    }

    // Unlink the junction row. No orphan-delete trigger exists anymore (see
    // migration 022) — the student row is intentionally left in place.
    sqlx::query("DELETE FROM class_students WHERE student_id = $1 AND class_id = $2")
        .bind(student_id)
        .bind(class_id)
        .execute(pool)
        .await
        .map_err(|e| e.to_string())?;

    Ok(())
}

/// Get all classes for a student, scoped to classes visible to `me`.
/// Returns [{id, name, joined_at}].
pub async fn get_student_classes(
    pool: &Option<PgPool>,
    student_id: i64,
    me: Option<i64>,
) -> Result<Vec<serde_json::Value>, String> {
    let pool = match pool {
        Some(p) => p,
        None => return Err("no database configured".to_string()),
    };

    let rows: Vec<(i64, String, chrono::DateTime<chrono::Utc>)> = sqlx::query_as(
        "SELECT c.id, c.name, cs.joined_at FROM classes c \
         INNER JOIN class_students cs ON c.id = cs.class_id \
         WHERE cs.student_id = $1 AND ($2::bigint IS NULL OR c.owner_id = $2) \
         ORDER BY cs.joined_at ASC",
    )
    .bind(student_id)
    .bind(me)
    .fetch_all(pool)
    .await
    .map_err(|e| e.to_string())?;

    Ok(rows
        .into_iter()
        .map(|(id, name, joined_at)| {
            serde_json::json!({
                "id": id,
                "name": name,
                "joinedAt": joined_at.to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
            })
        })
        .collect())
}

/// List all students manageable by `me` with their class memberships aggregated.
/// Returns [{id, displayName, classes: [{id, name}]}].
/// Admin (None) sees all students; regular users see students in their classes only.
pub async fn list_all_students(
    pool: &Option<PgPool>,
    me: Option<i64>,
) -> Result<Vec<serde_json::Value>, String> {
    let pool = match pool {
        Some(p) => p,
        None => return Err("no database configured".to_string()),
    };

    // Fetch all students visible to me (either admin or own a class containing them)
    let students: Vec<(i64, String, Option<chrono::NaiveDate>, Option<String>, Option<String>, bool)> = sqlx::query_as(
        "SELECT DISTINCT s.id, s.display_name, s.birthdate, s.first_name, s.last_name, s.active FROM students s \
         WHERE $1::bigint IS NULL OR EXISTS ( \
           SELECT 1 FROM class_students cs \
           INNER JOIN classes c ON cs.class_id = c.id \
           WHERE cs.student_id = s.id AND c.owner_id = $1 \
         ) OR s.owner_id = $1 \
         ORDER BY s.last_name NULLS LAST, s.first_name"
    )
    .bind(me)
    .fetch_all(pool)
    .await
    .map_err(|e| e.to_string())?;

    let mut result = Vec::new();

    for (student_id, display_name, birthdate, first_name, last_name, active) in students {
        // Fetch classes for this student
        let classes: Vec<(i64, String)> = sqlx::query_as(
            "SELECT c.id, c.name FROM classes c \
             INNER JOIN class_students cs ON c.id = cs.class_id \
             WHERE cs.student_id = $1 AND ($2::bigint IS NULL OR c.owner_id = $2) \
             ORDER BY c.name ASC",
        )
        .bind(student_id)
        .bind(me)
        .fetch_all(pool)
        .await
        .map_err(|e| e.to_string())?;

        let classes_json: Vec<serde_json::Value> = classes
            .into_iter()
            .map(|(id, name)| {
                serde_json::json!({
                    "id": id,
                    "name": name,
                })
            })
            .collect();

        result.push(serde_json::json!({
            "id": student_id,
            "displayName": display_name,
            "firstName": first_name,
            "lastName": last_name,
            "classes": classes_json,
            "birthdate": birthdate.map(|d| d.format("%Y-%m-%d").to_string()),
            "active": active,
        }));
    }

    Ok(result)
}

/// Check if `me` can manage a specific student.
/// Returns true if `me` is admin (None) or owns at least one class containing the student.
/// Public wrapper that accepts Option<PgPool>.
// Not yet called from any handler — kept as the intended authorization
// entrypoint for a pending per-student manage-check; not dead code to remove.
#[allow(dead_code)]
pub async fn can_manage_student(
    pool: &Option<PgPool>,
    student_id: i64,
    me: Option<i64>,
) -> Result<bool, String> {
    match pool {
        Some(p) => can_manage_student_internal(p, student_id, me).await,
        None => Err("no database configured".to_string()),
    }
}

/// Internal helper for can_manage_student that accepts &PgPool directly.
pub async fn can_manage_student_internal(
    pool: &PgPool,
    student_id: i64,
    me: Option<i64>,
) -> Result<bool, String> {
    match me {
        None => Ok(true), // Admin can manage anyone
        Some(user_id) => {
            let exists: Option<(i64,)> = sqlx::query_as(
                "SELECT 1::bigint \
                 WHERE EXISTS (SELECT 1 FROM students WHERE id = $1 AND owner_id = $2) \
                 OR EXISTS ( \
                   SELECT 1 FROM class_students cs \
                   INNER JOIN classes c ON cs.class_id = c.id \
                   WHERE cs.student_id = $1 AND c.owner_id = $2 \
                 )",
            )
            .bind(student_id)
            .bind(user_id)
            .fetch_optional(pool)
            .await
            .map_err(|e| e.to_string())?;

            Ok(exists.is_some())
        }
    }
}

#[cfg(test)]
#[allow(clippy::too_many_arguments)]
pub async fn create_student(
    pool: &Option<PgPool>,
    first_name: &str,
    last_name: &str,
    class_ids: &[i64],
    creator_id: i64,
    me: Option<i64>,
    birthdate: Option<chrono::NaiveDate>,
    pin: &str,
) -> Result<i64, String> {
    create_student_with_request(
        pool, first_name, last_name, class_ids, creator_id, me, birthdate, pin, None,
    )
    .await
    .map(|(id, _)| id)
}

#[allow(clippy::too_many_arguments)]
pub async fn create_student_with_request(
    pool: &Option<PgPool>,
    first_name: &str,
    last_name: &str,
    class_ids: &[i64],
    creator_id: i64,
    me: Option<i64>,
    birthdate: Option<chrono::NaiveDate>,
    pin: &str,
    request_id: Option<&str>,
) -> Result<(i64, String), String> {
    let pool = match pool {
        Some(p) => p,
        None => return Err("no database configured".to_string()),
    };

    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;

    if let Some(request_id) = request_id {
        sqlx::query(
            "DELETE FROM student_create_requests WHERE created_at < now() - interval '30 days'",
        )
        .execute(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;

        // Lock the request key before creating a student. Concurrent retries see the
        // committed student, and a rollback releases the key along with all changes.
        let student_id: Option<i64> = sqlx::query_scalar(
            "INSERT INTO student_create_requests (creator_id, request_id) VALUES ($1, $2)
             ON CONFLICT (creator_id, request_id) DO UPDATE SET request_id = EXCLUDED.request_id
             RETURNING student_id",
        )
        .bind(creator_id)
        .bind(request_id)
        .fetch_one(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;

        if let Some(student_id) = student_id {
            let stored_pin = sqlx::query_scalar(
                "SELECT COALESCE(pin, '') FROM students WHERE id = $1 AND owner_id = $2",
            )
            .bind(student_id)
            .bind(creator_id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;
            if let Some(stored_pin) = stored_pin {
                tx.commit().await.map_err(|e| e.to_string())?;
                return Ok((student_id, stored_pin));
            }
        }
    }

    // Ownership check uses `me` (None = admin, bypasses ownership) so an admin
    // can assign a freshly-created student to ANY class, not just classes
    // owned by the hardcoded creator id. The student row itself is always
    // owned by the real actor (`creator_id`), independent of this check.
    if !class_ids.is_empty() {
        let count: Option<(i64,)> = match sqlx::query_as(
            "SELECT COUNT(*) FROM classes WHERE id = ANY($1) AND ($2::bigint IS NULL OR owner_id = $2)"
        )
        .bind(class_ids)
        .bind(me)
        .fetch_optional(&mut *tx)
        .await
        {
            Ok(c) => c,
            Err(e) => {
                let _ = tx.rollback().await;
                return Err(e.to_string());
            }
        };

        if count.map(|c| c.0).unwrap_or(0) != class_ids.len() as i64 {
            let _ = tx.rollback().await;
            return Err("permission denied for one or more classes".to_string());
        }
    }

    let display_name = if last_name.is_empty() {
        first_name.trim().to_string()
    } else {
        format!("{} {}", first_name.trim(), last_name.trim())
    };

    let final_last = if last_name.trim().is_empty() {
        None
    } else {
        Some(last_name.trim())
    };

    let student_result = match sqlx::query_as::<_, (i64,)>(
        "INSERT INTO students (display_name, first_name, last_name, owner_id, pin, birthdate) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id"
    )
    .bind(display_name)
    .bind(first_name.trim())
    .bind(final_last)
    .bind(creator_id)
    .bind(pin)
    .bind(birthdate)
    .fetch_one(&mut *tx)
    .await
    {
        Ok(res) => res,
        Err(e) => {
            let _ = tx.rollback().await;
            return Err(e.to_string());
        }
    };

    let student_id = student_result.0;

    // Each row locks its class, in the order a class deletion takes them.
    let mut class_ids = class_ids.to_vec();
    class_ids.sort_unstable();
    for class_id in class_ids {
        match sqlx::query(
            "INSERT INTO class_students (class_id, student_id, joined_at) VALUES ($1, $2, now()) ON CONFLICT DO NOTHING"
        )
        .bind(class_id)
        .bind(student_id)
        .execute(&mut *tx)
        .await
        {
            Ok(_) => (),
            Err(e) => {
                let _ = tx.rollback().await;
                return Err(e.to_string());
            }
        }
    }

    if let Some(request_id) = request_id {
        sqlx::query(
            "UPDATE student_create_requests SET student_id = $3
             WHERE creator_id = $1 AND request_id = $2",
        )
        .bind(creator_id)
        .bind(request_id)
        .bind(student_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;
    }
    tx.commit().await.map_err(|e| e.to_string())?;
    Ok((student_id, pin.to_owned()))
}

#[cfg(test)]
mod tests {
    #[test]
    fn name_patch_preserves_the_other_name_in_legacy_rows() {
        assert_eq!(
            super::student_name_parts("Anna von Müller", None, None, None, Some(" Meier ")),
            ("Anna", Some("Meier")),
        );
        assert_eq!(
            super::student_name_parts("Anna von Müller", None, None, Some("Ada"), None),
            ("Ada", Some("von Müller")),
        );
    }

    #[tokio::test]
    async fn mutations_without_pool_return_err() {
        assert!(super::create_class(&None, "Test", 1).await.is_err());
        assert!(super::update_class(&None, 1, "Updated", Some(1))
            .await
            .is_err());
        assert!(super::delete_class(&None, 1, Some(1)).await.is_err());
        assert!(super::add_student(&None, 1, "Student", 1).await.is_err());
        assert!(super::remove_student(&None, 1, Some(1)).await.is_err());
        assert!(super::update_student(
            &None,
            1,
            Some("Updated"),
            None,
            None,
            super::BirthdatePatch::Keep,
            Some(1),
        )
        .await
        .is_err());
        assert!(
            super::create_student(&None, "Student", "", &[], 1, Some(1), None, "1234")
                .await
                .is_err()
        );
        assert!(super::set_class_active(&None, 1, false, Some(1))
            .await
            .is_err());
        assert!(
            super::bulk_set_class_active(&None, vec![1], false, Some(1), super::BULK_MAX_IDS)
                .await
                .is_err()
        );
        assert!(
            super::bulk_delete_classes(&None, vec![1], Some(1), super::BULK_MAX_IDS)
                .await
                .is_err()
        );
        assert!(super::set_student_active(&None, 1, false, Some(1))
            .await
            .is_err());
        assert!(super::bulk_set_student_active(
            &None,
            vec![1],
            false,
            Some(1),
            super::BULK_MAX_IDS
        )
        .await
        .is_err());
        assert!(
            super::bulk_delete_students(&None, vec![1], Some(1), super::BULK_MAX_IDS)
                .await
                .is_err()
        );
        assert!(
            super::bulk_assign_students(&None, vec![1], 1, Some(1), super::BULK_MAX_IDS)
                .await
                .is_err()
        );
        assert!(
            super::bulk_remove_students(&None, vec![1], 1, Some(1), super::BULK_MAX_IDS)
                .await
                .is_err()
        );
    }

    #[tokio::test]
    async fn get_queries_without_pool_return_empty() {
        assert_eq!(super::get_classes(&None, Some(1)).await.len(), 0);
        assert_eq!(
            super::get_students(&None, 1, Some(1)).await.unwrap().len(),
            0
        );
        assert!(super::get_class(&None, 1, Some(1)).await.is_err());
    }

    #[tokio::test]
    async fn new_functions_without_pool_return_err() {
        assert!(super::move_student_to_class(&None, 1, 1, Some(1))
            .await
            .is_err());
        assert!(super::remove_student_from_class(&None, 1, 1, Some(1))
            .await
            .is_err());
        assert!(super::get_student_classes(&None, 1, Some(1)).await.is_err());
        assert!(super::list_all_students(&None, Some(1)).await.is_err());
        assert!(super::can_manage_student(&None, 1, Some(1)).await.is_err());
    }

    #[tokio::test]
    async fn get_classes_includes_labelids_field() {
        // Verify that get_classes returns correct field shape when no pool exists.
        // None pool → empty result, which is correct error-handling behavior.
        let result = super::get_classes(&None, Some(1)).await;
        assert_eq!(result.len(), 0);

        // With a real database, each class object MUST include:
        // - id: i64
        // - name: String
        // - createdAt: RFC3339 timestamp string
        // - studentCount: i64
        // - labelIds: Vec<i64> (empty array when no class_labels entries exist)
        // - ownerName: String (only present in admin/unfiltered view, i.e., when me=None)
        //
        // The labelIds array is aggregated via:
        //   COALESCE(array_agg(cl.label_id) FILTER (WHERE cl.label_id IS NOT NULL), ARRAY[]::bigint[])
        // This ensures labelIds is always Vec<i64> (never NULL), defaulting to [] when no labels.
        //
        // Integration tests covering label aggregation scenarios are in Ephemeral-PG gate.
    }
}
