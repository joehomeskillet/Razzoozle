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

/// Client id for one form submission. Blank means an old client: the server
/// mints an id and the insert still succeeds. A present id must fit `safe_id`
/// so the primary key can collapse a repeated retry.
pub fn resolve_submission_id(client_id: Option<&str>) -> Result<String, &'static str> {
    let Some(id) = client_id.map(str::trim).filter(|id| !id.is_empty()) else {
        return Ok(uuid::Uuid::new_v4().to_string());
    };
    if is_safe_submission_id(id) {
        Ok(id.to_string())
    } else {
        Err("errors:submission.invalid")
    }
}

fn is_safe_submission_id(id: &str) -> bool {
    (1..=100).contains(&id.len())
        && id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-')
}

pub const PENDING_SUBMISSION_CAP: i64 = 200;

/// How an existing row relates to this attempt. `Match` is the same submission
/// sent again. `Mismatch` reused the id for a different payload.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StoredRetry {
    Match,
    Mismatch,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SubmissionAdmission {
    ConfirmRetry,
    RejectConflict,
    RejectQueueFull,
    Insert,
}

/// Primary key for one recipient and one client submission id.
///
/// ponytail: a client id longer than `safe_id` once the recipient is prefixed
/// is folded with FNV-1a. Upgrade path: a composite primary key, which needs
/// a migration this package is not allowed to add.
pub fn storage_submission_id(owner_id: Option<i64>, client_id: &str) -> String {
    let Some(owner_id) = owner_id else {
        return client_id.to_string();
    };
    let scoped = format!("{owner_id}_{client_id}");
    if is_safe_submission_id(&scoped) {
        return scoped;
    }
    let material = format!("{owner_id}\0{client_id}");
    let left = fnv1a64(material.as_bytes());
    let mut seeded = Vec::with_capacity(material.len() + 1);
    seeded.push(0xff);
    seeded.extend_from_slice(material.as_bytes());
    format!("s{left:016x}{:016x}", fnv1a64(&seeded))
}

fn fnv1a64(bytes: &[u8]) -> u64 {
    let mut hash = 0xcbf29ce484222325u64;
    for byte in bytes {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x100000001b3);
    }
    hash
}

/// A stored matching retry is confirmed before the cap. The cap still rejects
/// a submission that is not already stored.
pub fn submission_admission(
    existing: Option<StoredRetry>,
    pending_count: i64,
) -> SubmissionAdmission {
    match existing {
        Some(StoredRetry::Match) => SubmissionAdmission::ConfirmRetry,
        Some(StoredRetry::Mismatch) => SubmissionAdmission::RejectConflict,
        None if pending_count >= PENDING_SUBMISSION_CAP => SubmissionAdmission::RejectQueueFull,
        None => SubmissionAdmission::Insert,
    }
}

#[derive(Debug, PartialEq, Eq)]
pub enum AcceptSubmissionError {
    QueueFull,
    Conflict,
    Store(String),
}

/// Persist a public question submission (status 'pending') into the shared DB.
///
/// The primary key is the submission id. A retry of the same id writes nothing
/// and leaves a reviewed row unchanged. Content and the time window are not a
/// duplicate key: a corrected category is a different id and a new row.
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
) -> Result<u64, String> {
    let pool = match pool {
        Some(p) => p,
        None => return Err("no database configured".to_string()),
    };

    // The primary key serializes two overlapping retries of the same id.
    let result = sqlx::query(
        "INSERT INTO submissions (id, status, submitted_by, submitted_at, question, source, category, owner_id) \
         VALUES ($1, 'pending', $2, now(), $3::jsonb, 'submission', $4, $5::bigint) \
         ON CONFLICT (id) DO NOTHING",
    )
    .bind(id)
    .bind(submitted_by)
    .bind(question)
    .bind(category)
    .bind(owner_id)
    .execute(pool)
    .await
    .map_err(|e| e.to_string())?;

    Ok(result.rows_affected())
}

/// Store one public submission, or confirm the same payload already stored
/// for this recipient and client id.
///
/// Callers pass the client id. The row key is `storage_submission_id`, so two
/// recipients can reuse one client id. A second payload on the same key is not
/// confirmed. A matching retry is confirmed even when the pending cap is full.
pub async fn accept_public_submission(
    pool: &Option<PgPool>,
    client_id: &str,
    submitted_by: &str,
    question: &serde_json::Value,
    category: Option<&str>,
    owner_id: Option<i64>,
) -> Result<(), AcceptSubmissionError> {
    let Some(connection) = pool.as_ref() else {
        return Err(AcceptSubmissionError::Store(
            "no database configured".to_string(),
        ));
    };
    let id = storage_submission_id(owner_id, client_id);
    let existing = stored_retry(
        connection,
        &id,
        submitted_by,
        question,
        category,
        owner_id,
    )
    .await
    .map_err(AcceptSubmissionError::Store)?;
    let pending = count_pending_submissions(pool).await;
    match submission_admission(existing, pending) {
        SubmissionAdmission::ConfirmRetry => return Ok(()),
        SubmissionAdmission::RejectConflict => return Err(AcceptSubmissionError::Conflict),
        SubmissionAdmission::RejectQueueFull => return Err(AcceptSubmissionError::QueueFull),
        SubmissionAdmission::Insert => {}
    }

    let rows = insert_submission(pool, &id, submitted_by, question, category, owner_id)
        .await
        .map_err(AcceptSubmissionError::Store)?;
    if rows > 0 {
        return Ok(());
    }
    match stored_retry(
        connection,
        &id,
        submitted_by,
        question,
        category,
        owner_id,
    )
    .await
    .map_err(AcceptSubmissionError::Store)?
    {
        Some(StoredRetry::Match) => Ok(()),
        Some(StoredRetry::Mismatch) => Err(AcceptSubmissionError::Conflict),
        None => Err(AcceptSubmissionError::Store(
            "submission conflict left no row".to_string(),
        )),
    }
}

async fn stored_retry(
    pool: &PgPool,
    id: &str,
    submitted_by: &str,
    question: &serde_json::Value,
    category: Option<&str>,
    owner_id: Option<i64>,
) -> Result<Option<StoredRetry>, String> {
    let row: Option<(bool,)> = sqlx::query_as(
        "SELECT submitted_by = $2 \
            AND question = $3::jsonb \
            AND category IS NOT DISTINCT FROM $4 \
            AND owner_id IS NOT DISTINCT FROM $5::bigint \
         FROM submissions WHERE id = $1",
    )
    .bind(id)
    .bind(submitted_by)
    .bind(question)
    .bind(category)
    .bind(owner_id)
    .fetch_optional(pool)
    .await
    .map_err(|error| error.to_string())?;
    Ok(row.map(|(matches,)| {
        if matches {
            StoredRetry::Match
        } else {
            StoredRetry::Mismatch
        }
    }))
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

    // Edits stay on a still-pending row. An approval that landed first matches nothing.
    let owner_clause = " AND ($3::bigint IS NULL OR owner_id = $3) AND status = 'pending'";
    let mut max_affected: u64 = 0;

    // A status change, including rejection, may only move a still-pending row.
    if let Some(status) = patch_obj.get("status").and_then(|v| v.as_str()) {
        let reason = patch_obj.get("rejectionReason").and_then(|v| v.as_str());
        let category = patch_obj.get("category").and_then(|v| v.as_str());
        let question = patch_obj.get("question").cloned();
        let result = sqlx::query(
            "UPDATE submissions SET status = $1, \
                rejection_reason = COALESCE($4, rejection_reason), \
                category = COALESCE($5, category), \
                question = COALESCE($6, question), \
                updated_at = now() \
             WHERE id = $2 AND ($3::bigint IS NULL OR owner_id = $3) AND status = 'pending'",
        )
        .bind(status)
        .bind(id)
        .bind(me)
        .bind(reason)
        .bind(category)
        .bind(question)
        .execute(pool)
        .await
        .map_err(|e| e.to_string())?;
        if result.rows_affected() == 0 {
            return Err("errors:submission.notFound".into());
        }
        return Ok(result.rows_affected());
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
        if result.rows_affected() == 0 {
            return Err(submission_not_updated(pool, id, me).await);
        }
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
        if result.rows_affected() == 0 {
            return Err(submission_not_updated(pool, id, me).await);
        }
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
        if result.rows_affected() == 0 {
            return Err(submission_not_updated(pool, id, me).await);
        }
        max_affected = max_affected.max(result.rows_affected());
    }

    Ok(max_affected)
}

async fn submission_not_updated(pool: &sqlx::PgPool, id: &str, me: Option<i64>) -> String {
    let status: Result<Option<(String,)>, sqlx::Error> = sqlx::query_as(
        "SELECT status FROM submissions WHERE id = $1 AND ($2::bigint IS NULL OR owner_id = $2)",
    )
    .bind(id)
    .bind(me)
    .fetch_optional(pool)
    .await;
    match status {
        Err(_) => "errors:submission.saveFailed".to_string(),
        Ok(Some((status,))) if status != "pending" => "errors:submission.notPending".to_string(),
        _ => "errors:submission.notFound".to_string(),
    }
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

    #[test]
    fn client_submission_id_is_kept_and_a_missing_id_still_submits() {
        assert_eq!(
            resolve_submission_id(Some("retry_1-A")).as_deref(),
            Ok("retry_1-A")
        );
        assert_eq!(
            resolve_submission_id(Some("  retry_1-A  ")).as_deref(),
            Ok("retry_1-A")
        );
        let minted = resolve_submission_id(None).unwrap();
        let blank = resolve_submission_id(Some("   ")).unwrap();
        assert_ne!(minted, blank);
        assert!(is_safe_submission_id(&minted));
        assert!(is_safe_submission_id(&blank));
        assert_eq!(
            resolve_submission_id(Some("bad id")),
            Err("errors:submission.invalid")
        );
        assert_eq!(
            resolve_submission_id(Some("bad/id")),
            Err("errors:submission.invalid")
        );
        assert_eq!(
            resolve_submission_id(Some(&"a".repeat(101))),
            Err("errors:submission.invalid")
        );
    }

    #[test]
    fn recipient_scopes_the_submission_key_and_a_full_queue_confirms_a_match() {
        let shared = "same-client-id";
        let first = storage_submission_id(Some(11), shared);
        let second = storage_submission_id(Some(22), shared);
        assert_ne!(first, second);
        assert_eq!(first, storage_submission_id(Some(11), shared));
        assert!(is_safe_submission_id(&first));
        assert!(is_safe_submission_id(&second));
        assert_eq!(storage_submission_id(None, shared), shared);

        let long = "a".repeat(100);
        let folded = storage_submission_id(Some(7), &long);
        assert!(is_safe_submission_id(&folded));
        assert_ne!(folded, storage_submission_id(Some(8), &long));
        assert_eq!(folded, storage_submission_id(Some(7), &long));

        assert_eq!(
            submission_admission(Some(StoredRetry::Match), PENDING_SUBMISSION_CAP),
            SubmissionAdmission::ConfirmRetry
        );
        assert_eq!(
            submission_admission(None, PENDING_SUBMISSION_CAP),
            SubmissionAdmission::RejectQueueFull
        );
        assert_eq!(
            submission_admission(None, PENDING_SUBMISSION_CAP - 1),
            SubmissionAdmission::Insert
        );
        assert_eq!(
            submission_admission(Some(StoredRetry::Mismatch), PENDING_SUBMISSION_CAP),
            SubmissionAdmission::RejectConflict
        );
    }

    #[tokio::test]
    async fn update_without_pool_returns_err() {
        let patch = serde_json::json!({ "status": "approved" });
        assert!(super::update_submission(&None, "id", &patch, Some(1))
            .await
            .is_err());
    }

    #[tokio::test]
    #[ignore = "requires disposable PostgreSQL"]
    async fn repeated_submission_id_does_not_replace_a_reviewed_row() {
        let connection = disposable_pool().await;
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
                .is_ok()
        );
        assert_eq!(
            get_submission_by_id(&pool, &id, Some(owner)).await,
            Some(before.clone())
        );

        assert!(
            insert_submission(&pool, &id, "Author", &revision, None, Some(owner))
                .await
                .is_ok()
        );
        assert_eq!(
            get_submission_by_id(&pool, &id, Some(owner)).await,
            Some(before)
        );

        let guest_id = format!("{id}-guest");
        insert_submission(&pool, &guest_id, "Guest", &original, None, None)
            .await
            .unwrap();
        assert!(
            insert_submission(&pool, &guest_id, "Guest", &revision, None, None)
                .await
                .is_ok()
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

    async fn disposable_pool() -> PgPool {
        let url = std::env::var("DATABASE_URL")
            .or_else(|_| std::env::var("TEST_DATABASE_URL"))
            .expect("set disposable test DATABASE_URL");
        std::env::set_var("DATABASE_URL", &url);
        assert_eq!(crate::migrate::execute_migrate().await, 0);
        PgPool::connect(&url)
            .await
            .expect("connect disposable test database")
    }

    #[tokio::test]
    #[ignore = "requires disposable PostgreSQL"]
    async fn g2_submission_reject_does_not_overwrite_approval() {
        let pool = disposable_pool().await;
        let id = format!("g2-reject-{}", uuid::Uuid::new_v4());
        let owner = crate::db::users::create_user(&pool, &id, "test-only", "user")
            .await
            .unwrap();
        let scoped = Some(pool.clone());
        let question = json!({ "question": "Keep the approval" });
        insert_submission(&scoped, &id, "Author", &question, None, Some(owner))
            .await
            .unwrap();
        update_submission(&scoped, &id, &json!({ "status": "approved" }), Some(owner))
            .await
            .unwrap();

        let rejected = update_submission(
            &scoped,
            &id,
            &json!({
                "status": "rejected",
                "rejectionReason": "too late",
                "category": "other"
            }),
            Some(owner),
        )
        .await;
        let after_reject = get_submission_by_id(&scoped, &id, Some(owner)).await;

        let pending_id = format!("{id}-pending");
        let pending_question = json!({ "question": "Still pending" });
        insert_submission(
            &scoped,
            &pending_id,
            "Author",
            &pending_question,
            None,
            Some(owner),
        )
        .await
        .unwrap();
        let pending_reject = update_submission(
            &scoped,
            &pending_id,
            &json!({ "status": "rejected", "rejectionReason": "duplicate" }),
            Some(owner),
        )
        .await;
        let pending_row = get_submission_by_id(&scoped, &pending_id, Some(owner)).await;

        sqlx::query("DELETE FROM submissions WHERE id IN ($1, $2)")
            .bind(&id)
            .bind(&pending_id)
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("DELETE FROM users WHERE id = $1")
            .bind(owner)
            .execute(&pool)
            .await
            .unwrap();

        assert_eq!(rejected, Err("errors:submission.notFound".into()));
        let after_reject = after_reject.unwrap();
        assert_eq!(after_reject["status"], "approved");
        assert!(after_reject.get("rejectionReason").is_none());
        assert!(after_reject.get("category").is_none());
        assert_eq!(pending_reject, Ok(1));
        let pending_row = pending_row.unwrap();
        assert_eq!(pending_row["status"], "rejected");
        assert_eq!(pending_row["rejectionReason"], "duplicate");
    }

}
