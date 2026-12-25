use sqlx::PgPool;

/// Batch-fetch student PINs for one class (owner-scoped).
/// `me`: None = unfiltered (admin); Some(id) = only students in a class owned by that user.
/// Missing / null PIN → empty string (no lazy generation; single-student path does that).
/// Unowned or missing class → empty vec (no oracle).
pub async fn get_class_pins(
    pool: &Option<PgPool>,
    class_id: i64,
    me: Option<i64>,
) -> Result<Vec<serde_json::Value>, String> {
    let pool = match pool {
        Some(p) => p,
        None => return Err("no database configured".to_string()),
    };

    let rows: Vec<(i64, String, String, bool)> = sqlx::query_as(
        "SELECT s.id, s.display_name, COALESCE(s.pin, ''), s.active \
         FROM students s \
         INNER JOIN class_students cs ON s.id = cs.student_id \
         INNER JOIN classes c ON cs.class_id = c.id \
         WHERE cs.class_id = $1 AND ($2::bigint IS NULL OR c.owner_id = $2) \
         ORDER BY s.display_name ASC",
    )
    .bind(class_id)
    .bind(me)
    .fetch_all(pool)
    .await
    .map_err(|e| e.to_string())?;

    Ok(rows
        .into_iter()
        .map(|(student_id, display_name, pin, active)| {
            serde_json::json!({
                "studentId": student_id,
                "displayName": display_name,
                "pin": pin,
                "active": active,
            })
        })
        .collect())
}

pub async fn class_get_student_pin(
    pool: &Option<PgPool>,
    student_id: i64,
    me: Option<i64>,
) -> Result<Option<String>, String> {
    let pool = match pool {
        Some(p) => p,
        None => return Err("no database configured".to_string()),
    };

    if !super::can_manage_student_internal(pool, student_id, me).await? {
        return Err("cannot manage student".to_string());
    }

    let result: Option<(Option<String>,)> =
        sqlx::query_as("SELECT pin FROM students WHERE id = $1")
            .bind(student_id)
            .fetch_optional(pool)
            .await
            .map_err(|e| e.to_string())?;

    match result {
        Some((pin,)) => Ok(pin),
        None => Err("student not found".to_string()),
    }
}

/// The PIN of a student that `owner_id` created. `None` when the student is gone.
pub async fn class_created_student_pin(
    pool: &Option<PgPool>,
    student_id: i64,
    owner_id: i64,
) -> Result<Option<String>, String> {
    let pool = pool.as_ref().ok_or("no database configured")?;
    let pin: Option<Option<String>> =
        sqlx::query_scalar("SELECT pin FROM students WHERE id = $1 AND owner_id = $2")
            .bind(student_id)
            .bind(owner_id)
            .fetch_optional(pool)
            .await
            .map_err(|e| e.to_string())?;
    Ok(pin.map(Option::unwrap_or_default))
}

pub async fn class_set_student_pin(
    pool: &Option<PgPool>,
    student_id: i64,
    pin: &str,
    me: Option<i64>,
) -> Result<u64, String> {
    let pool = match pool {
        Some(p) => p,
        None => return Err("no database configured".to_string()),
    };

    if !super::can_manage_student_internal(pool, student_id, me).await? {
        return Ok(0);
    }

    let result = sqlx::query("UPDATE students SET pin = $1 WHERE id = $2")
        .bind(pin)
        .bind(student_id)
        .execute(pool)
        .await
        .map_err(|e| e.to_string())?;

    Ok(result.rows_affected())
}
