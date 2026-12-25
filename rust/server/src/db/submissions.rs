use sqlx::PgPool;

/// Load submissions with the FULL question OBJECT (not the preview string) for the
/// Suggestions moderation panel (manager:submissionsData). Includes rejectionReason and category.
/// Shape mirrors Node's Submission: {id, submittedBy, submittedAt, status, question, rejectionReason?, category?}.
/// `me`: None = unfiltered (admin); Some(id) = only that owner's rows.
pub async fn get_submissions_full(
    pool: &Option<PgPool>,
    me: Option<i64>,
) -> Vec<serde_json::Value> {
    let pool = match pool {
        Some(p) => p,
        None => return Vec::new(),
    };

    let rows: Vec<(
        String,
        Option<String>,
        String,
        serde_json::Value,
        chrono::DateTime<chrono::Utc>,
        Option<String>,
        Option<String>,
    )> = match sqlx::query_as(
        "SELECT id, submitted_by, status, question, submitted_at, rejection_reason, category \
             FROM submissions WHERE ($1::bigint IS NULL OR owner_id = $1) \
             ORDER BY submitted_at DESC",
    )
    .bind(me)
    .fetch_all(pool)
    .await
    {
        Ok(rows) => rows,
        Err(e) => {
            eprintln!("Failed to fetch submissions (full): {}", e);
            return Vec::new();
        }
    };

    rows.into_iter()
        .map(|(id, submitted_by, status, question, submitted_at, rejection_reason, category)| {
            let mut obj = serde_json::json!({
                "id": id,
                "submittedBy": submitted_by,
                "submittedAt": submitted_at.to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
                "status": status,
                "question": question,
            });
            if let Some(rr) = rejection_reason {
                obj["rejectionReason"] = serde_json::json!(rr);
            }
            if let Some(cat) = category {
                obj["category"] = serde_json::json!(cat);
            }
            obj
        })
        .collect()
}

/// Load submissions from the database.
/// Returns a vector of serde_json objects with SubmissionMeta shape (or array of submission objects).
/// Returns empty vec if pool is None or DB query fails.
/// `me`: None = unfiltered (admin); Some(id) = only that owner's rows.
pub async fn get_submissions(pool: &Option<PgPool>, me: Option<i64>) -> Vec<serde_json::Value> {
    let pool = match pool {
        Some(p) => p,
        None => return Vec::new(),
    };

    let rows: Vec<(
        String,
        Option<String>,
        String,
        serde_json::Value,
        chrono::DateTime<chrono::Utc>,
    )> = match sqlx::query_as(
        "SELECT id, submitted_by, status, question, submitted_at \
             FROM submissions WHERE ($1::bigint IS NULL OR owner_id = $1) \
             ORDER BY submitted_at DESC",
    )
    .bind(me)
    .fetch_all(pool)
    .await
    {
        Ok(rows) => rows,
        Err(e) => {
            eprintln!("Failed to fetch submissions from database: {}", e);
            return Vec::new();
        }
    };

    let mut result = Vec::new();
    for (id, submitted_by, status, question, submitted_at) in rows {
        // SubmissionMeta.question is a STRING (the question text preview), not the full
        // Question object — the manager Suggestions list renders it directly, so sending
        // the object triggers React #31 ("objects are not valid as a child").
        let question_text = question
            .get("question")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let submission_obj = serde_json::json!({
            "id": id,
            "submittedBy": submitted_by,
            "submittedAt": submitted_at.to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
            "status": status,
            "question": question_text,
        });
        result.push(submission_obj);
    }

    result
}

/// Count pending submissions — flood cap for the public unauthenticated submit
/// path. Returns 0 if the pool is None or the query fails (fail-open).
pub async fn count_pending_submissions(pool: &Option<PgPool>) -> i64 {
    let pool = match pool {
        Some(p) => p,
        None => return 0,
    };

    let row: Option<(i64,)> =
        sqlx::query_as("SELECT count(*) FROM submissions WHERE status = 'pending'")
            .fetch_optional(pool)
            .await
            .ok()
            .flatten();

    row.map(|(c,)| c).unwrap_or(0)
}

/// Persist a public question submission (status 'pending') into the shared DB.
/// Only a matching, known owner can reuse an existing id. Returns Err on a
/// conflicting id or DB failure.
///
/// `category` is optional (WP-17 public topic); when `None` the column stays NULL.
/// `owner_id` stamps the receiving manager (from submit_token) when known.
pub async fn insert_submission(
    pool: &Option<PgPool>,
    id: &str,
    submitted_by: &str,
    question: &serde_json::Value,
    category: Option<&str>,
    owner_id: Option<i64>,
) -> Result<(), String> {
    let pool = match pool {
        Some(p) => p,
        None => return Err("no database configured".to_string()),
    };

    let result = sqlx::query(
        "INSERT INTO submissions (id, status, submitted_by, submitted_at, question, source, category, owner_id) \
         VALUES ($1, 'pending', $2, now(), $3, 'submission', $4, $5) \
         ON CONFLICT (id) DO UPDATE SET \
             status = 'pending', \
             submitted_by = EXCLUDED.submitted_by, \
             submitted_at = now(), \
             question = EXCLUDED.question, \
             category = EXCLUDED.category, \
             updated_at = now() \
         WHERE submissions.owner_id = EXCLUDED.owner_id",
    )
    .bind(id)
    .bind(submitted_by)
    .bind(question)
    .bind(category)
    .bind(owner_id)
    .execute(pool)
    .await
    .map_err(|e| e.to_string())?;

    if result.rows_affected() == 0 {
        return Err("submission id already in use".into());
    }
    Ok(())
}

/// Approve a pending submission and insert its catalog entry in one transaction.
///
/// The question is read under a row lock, then validated and normalized here.
/// A correction committed by another session is the copy that is checked and stored.
pub async fn approve_submission_to_catalog(
    pool: &Option<PgPool>,
    id: &str,
    user_id: i64,
    me: Option<i64>,
) -> Result<(), String> {
    let pool = pool.as_ref().ok_or("errors:catalog.saveFailed")?;
    let mut tx = pool
        .begin()
        .await
        .map_err(|_| "errors:catalog.saveFailed")?;
    let locked: Option<(serde_json::Value,)> = sqlx::query_as(
        "SELECT question FROM submissions \
         WHERE id = $1 AND ($2::bigint IS NULL OR owner_id = $2) AND status = 'pending' \
         FOR UPDATE",
    )
    .bind(id)
    .bind(me)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|_| "errors:submission.saveFailed")?;
    let Some((mut question,)) = locked else {
        return Err("errors:submission.notFound".into());
    };
    crate::socket::validation::validate_and_normalize_question(&mut question)
        .map_err(str::to_string)?;
    let approval = sqlx::query(
        "UPDATE submissions SET status = 'approved', updated_at = now() \
         WHERE id = $1 AND ($2::bigint IS NULL OR owner_id = $2) AND status = 'pending'",
    )
    .bind(id)
    .bind(me)
    .execute(&mut *tx)
    .await
    .map_err(|_| "errors:submission.saveFailed")?;

    if approval.rows_affected() == 0 {
        return Err("errors:submission.notFound".into());
    }

    super::catalog::insert_catalog_entry_on(
        &mut tx,
        &question,
        "submission",
        &serde_json::json!([]),
        chrono::Utc::now(),
        Some(user_id),
    )
    .await?;
    tx.commit()
        .await
        .map_err(|_| "errors:catalog.saveFailed".into())
}

/// Update submission with a partial patch. Only updates fields present in the patch.
/// Supports: status, rejectionReason, category, question.
/// Returns Ok(rows_affected): 0 = not found / not owned (or empty patch).
/// `me`: None = admin/unguarded; Some(id) = only that owner's rows.
pub async fn update_submission(
    pool: &Option<PgPool>,
    id: &str,
    patch: &serde_json::Value,
    me: Option<i64>,
) -> Result<u64, String> {
    let pool = match pool {
        Some(p) => p,
        None => return Err("no database configured".to_string()),
    };

    let patch_obj = patch.as_object().ok_or("patch must be an object")?;

    if patch_obj.is_empty() {
        return Ok(0); // Nothing to update
    }

    let owner_clause = " AND ($3::bigint IS NULL OR owner_id = $3)";
    let mut max_affected: u64 = 0;

    if let Some(status) = patch_obj.get("status").and_then(|v| v.as_str()) {
        let result = sqlx::query(&format!(
            "UPDATE submissions SET status = $1, updated_at = now() WHERE id = $2{owner_clause}"
        ))
        .bind(status)
        .bind(id)
        .bind(me)
        .execute(pool)
        .await
        .map_err(|e| e.to_string())?;
        max_affected = max_affected.max(result.rows_affected());
    }

    if let Some(reason) = patch_obj.get("rejectionReason").and_then(|v| v.as_str()) {
        let result = sqlx::query(&format!(
            "UPDATE submissions SET rejection_reason = $1, updated_at = now() WHERE id = $2{owner_clause}"
        ))
        .bind(reason)
        .bind(id)
        .bind(me)
        .execute(pool)
        .await
        .map_err(|e| e.to_string())?;
        max_affected = max_affected.max(result.rows_affected());
    }

    if let Some(category) = patch_obj.get("category").and_then(|v| v.as_str()) {
        let result = sqlx::query(&format!(
            "UPDATE submissions SET category = $1, updated_at = now() WHERE id = $2{owner_clause}"
        ))
        .bind(category)
        .bind(id)
        .bind(me)
        .execute(pool)
        .await
        .map_err(|e| e.to_string())?;
        max_affected = max_affected.max(result.rows_affected());
    }

    if let Some(question) = patch_obj.get("question") {
        let result = sqlx::query(&format!(
            "UPDATE submissions SET question = $1, updated_at = now() WHERE id = $2{owner_clause}"
        ))
        .bind(question)
        .bind(id)
        .bind(me)
        .execute(pool)
        .await
        .map_err(|e| e.to_string())?;
        max_affected = max_affected.max(result.rows_affected());
    }

    Ok(max_affected)
}

/// Fetch a submission by id. Returns the full submission including question, rejectionReason, and category.
/// `me`: None = unfiltered (admin); Some(id) = only that owner's rows.
pub async fn get_submission_by_id(
    pool: &Option<PgPool>,
    id: &str,
    me: Option<i64>,
) -> Option<serde_json::Value> {
    let pool = match pool {
        Some(p) => p,
        None => return None,
    };

    let row: Option<(
        String,
        Option<String>,
        String,
        serde_json::Value,
        chrono::DateTime<chrono::Utc>,
        Option<String>,
        Option<String>,
    )> = sqlx::query_as(
        "SELECT id, submitted_by, status, question, submitted_at, rejection_reason, category \
             FROM submissions WHERE id = $1 AND ($2::bigint IS NULL OR owner_id = $2)",
    )
    .bind(id)
    .bind(me)
    .fetch_optional(pool)
    .await
    .ok()
    .flatten();

    row.map(
        |(id, submitted_by, status, question, submitted_at, rejection_reason, category)| {
            let mut obj = serde_json::json!({
                "id": id,
                "submittedBy": submitted_by,
                "submittedAt": submitted_at.to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
                "status": status,
                "question": question,
            });
            if let Some(rr) = rejection_reason {
                obj["rejectionReason"] = serde_json::json!(rr);
            }
            if let Some(cat) = category {
                obj["category"] = serde_json::json!(cat);
            }
            obj
        },
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[tokio::test]
    async fn update_without_pool_returns_err() {
        let patch = serde_json::json!({ "status": "approved" });
        assert!(super::update_submission(&None, "id", &patch, Some(1))
            .await
            .is_err());
    }

    #[tokio::test]
    #[ignore = "requires disposable PostgreSQL"]
    async fn submission_upsert_preserves_ownership() {
        let connection = PgPool::connect(&std::env::var("DATABASE_URL").unwrap())
            .await
            .unwrap();
        let id = format!("t7-upsert-{}", uuid::Uuid::new_v4());
        let owner = crate::db::users::create_user(&connection, &id, "test-only", "user")
            .await
            .unwrap();
        let pool = Some(connection.clone());
        let original = json!({ "question": "Original" });
        let revision = json!({ "question": "Revised" });

        insert_submission(&pool, &id, "Author", &original, None, Some(owner))
            .await
            .unwrap();
        update_submission(&pool, &id, &json!({ "status": "approved" }), Some(owner))
            .await
            .unwrap();
        let before = get_submission_by_id(&pool, &id, Some(owner)).await.unwrap();

        assert!(
            insert_submission(&pool, &id, "Guest", &revision, None, None)
                .await
                .is_err()
        );
        assert_eq!(
            get_submission_by_id(&pool, &id, Some(owner)).await,
            Some(before)
        );

        insert_submission(&pool, &id, "Author", &revision, None, Some(owner))
            .await
            .unwrap();
        let updated = get_submission_by_id(&pool, &id, Some(owner)).await.unwrap();
        assert_eq!(updated["question"], revision);
        assert_eq!(updated["status"], "pending");

        let guest_id = format!("{id}-guest");
        insert_submission(&pool, &guest_id, "Guest", &original, None, None)
            .await
            .unwrap();
        assert!(
            insert_submission(&pool, &guest_id, "Guest", &revision, None, None)
                .await
                .is_err()
        );
        assert_eq!(
            get_submission_by_id(&pool, &guest_id, None).await.unwrap()["question"],
            original
        );

        sqlx::query("DELETE FROM submissions WHERE id IN ($1, $2)")
            .bind(&id)
            .bind(&guest_id)
            .execute(&connection)
            .await
            .unwrap();
        sqlx::query("DELETE FROM users WHERE id = $1")
            .bind(owner)
            .execute(&connection)
            .await
            .unwrap();
    }

    #[tokio::test]
    #[ignore = "requires disposable PostgreSQL"]
    async fn catalog_approval_stores_the_question_locked_in_the_transaction() {
        let pool = PgPool::connect(&std::env::var("DATABASE_URL").unwrap())
            .await
            .unwrap();
        let id = format!("k2-lock-{}", uuid::Uuid::new_v4());
        let owner = crate::db::users::create_user(&pool, &id, "test-only", "user")
            .await
            .unwrap();
        let original = json!({
            "question": "Old text",
            "type": "choice",
            "answers": ["No", "Yes"],
            "solutions": 1,
            "cooldown": 5,
            "time": 20
        });
        let corrected = json!({
            "question": "Corrected text",
            "type": "choice",
            "answers": ["No", "Yes"],
            "solutions": 0,
            "cooldown": 5,
            "time": 20
        });
        let expected = json!({
            "question": "Corrected text",
            "type": "choice",
            "answers": ["No", "Yes"],
            "solutions": [0],
            "cooldown": 5,
            "time": 20
        });
        let scoped = Some(pool.clone());
        insert_submission(&scoped, &id, "Author", &original, None, Some(owner))
            .await
            .unwrap();

        let mut hold = pool.begin().await.unwrap();
        sqlx::query_as::<_, (serde_json::Value,)>(
            "SELECT question FROM submissions WHERE id = $1 FOR UPDATE",
        )
        .bind(&id)
        .fetch_one(&mut *hold)
        .await
        .unwrap();
        let (holder_pid,): (i32,) = sqlx::query_as("SELECT pg_backend_pid()")
            .fetch_one(&mut *hold)
            .await
            .unwrap();

        let approve_pool = Some(pool.clone());
        let approve_id = id.clone();
        let approve = tokio::spawn(async move {
            crate::socket::manager::submissions::approve_submission_to_catalog(
                &approve_pool,
                &approve_id,
                owner,
                Some(owner),
            )
            .await
        });

        let mut waiting = false;
        for _ in 0..500 {
            waiting = sqlx::query_scalar(
                "SELECT EXISTS(\
                     SELECT 1 FROM pg_stat_activity \
                     WHERE wait_event_type = 'Lock' AND $1 = ANY (pg_blocking_pids(pid))\
                 )",
            )
            .bind(holder_pid)
            .fetch_one(&pool)
            .await
            .unwrap();
            if waiting {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        }
        if !waiting {
            hold.rollback().await.ok();
            let _ = approve.await;
            panic!("approval did not wait for the submission row lock");
        }

        sqlx::query("UPDATE submissions SET question = $2, updated_at = now() WHERE id = $1")
            .bind(&id)
            .bind(&corrected)
            .execute(&mut *hold)
            .await
            .unwrap();
        hold.commit().await.unwrap();

        let approval = approve.await.unwrap();
        let stored: Option<(serde_json::Value,)> = sqlx::query_as(
            "SELECT question FROM catalog_entries \
             WHERE owner_id = $1 AND source = 'submission'",
        )
        .bind(owner)
        .fetch_optional(&pool)
        .await
        .unwrap();
        sqlx::query("DELETE FROM catalog_entries WHERE owner_id = $1")
            .bind(owner)
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("DELETE FROM submissions WHERE id = $1")
            .bind(&id)
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("DELETE FROM users WHERE id = $1")
            .bind(owner)
            .execute(&pool)
            .await
            .unwrap();

        approval.unwrap();
        assert_eq!(stored.map(|(question,)| question), Some(expected));
    }
}
