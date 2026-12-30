use chrono::{DateTime, SecondsFormat, Utc};
use serde_json::{json, Value};
use sqlx::{PgConnection, PgPool, Postgres, Transaction};

#[derive(sqlx::FromRow)]
struct SubmissionRow {
    id: String,
    submitted_by: Option<String>,
    status: String,
    question: Value,
    submitted_at: DateTime<Utc>,
    rejection_reason: Option<String>,
    category: Option<String>,
    version: i32,
    decided_at: Option<DateTime<Utc>>,
    display_decided_at: Option<DateTime<Utc>>,
    quiz_id: Option<String>,
    subject: Option<String>,
    catalog_entry_id: Option<String>,
}

impl SubmissionRow {
    fn into_wire(self, full: bool) -> Value {
        let mut row = json!({
            "id": self.id,
            "submittedBy": self.submitted_by.unwrap_or_default(),
            "submittedAt": self.submitted_at.to_rfc3339_opts(SecondsFormat::Millis, true),
            "status": self.status,
            "question": self.question,
            "version": self.version,
        });
        if full {
            if let Some(reason) = self.rejection_reason {
                row["rejectionReason"] = json!(reason);
            }
            if let Some(category) = self.category {
                row["category"] = json!(category);
            }
            if let Some(date) = self.display_decided_at {
                row["decidedAt"] = json!(date.to_rfc3339_opts(SecondsFormat::Millis, true));
            }
            if self.status == "approved" && self.decided_at.is_some() {
                if let Some(id) = self.quiz_id {
                    row["target"] = json!({ "kind": "quiz", "id": id });
                    if let Some(subject) = self.subject {
                        row["target"]["subject"] = json!(subject);
                    }
                } else if let Some(id) = self.catalog_entry_id {
                    row["target"] = json!({ "kind": "catalog", "id": id });
                } else {
                    // A legacy approval never had a recorded destination.
                    row["targetDeleted"] = json!(true);
                }
            }
        }
        row
    }
}

async fn read_submissions(
    pool: &PgPool,
    me: Option<i64>,
    full: bool,
    id: Option<&str>,
) -> Result<Vec<Value>, sqlx::Error> {
    let rows = sqlx::query_as::<_, SubmissionRow>(
        "SELECT s.id, s.submitted_by, COALESCE(s.status, 'pending') AS status, \
                COALESCE(s.submitted_at, s.created_at, s.updated_at, 'epoch') AS submitted_at, \
                s.rejection_reason, s.category, \
                CASE WHEN $2 THEN s.question ELSE to_jsonb(COALESCE(s.question->>'question', '')) END AS question, \
                COALESCE(s.version, 0) AS version, s.decided_at, \
                COALESCE(s.decided_at, s.updated_at) AS display_decided_at, \
                s.quiz_id, q.subject, s.catalog_entry_id \
         FROM submissions s \
         LEFT JOIN quizzes q ON $2 AND s.quiz_id = q.id AND ($1::bigint IS NULL OR q.owner_id = $1) \
         WHERE s.deleted_at IS NULL AND ($1::bigint IS NULL OR s.owner_id = $1) \
           AND ($3::safe_id IS NULL OR s.id = $3) \
         ORDER BY s.submitted_at DESC",
    )
    .bind(me)
    .bind(full)
    .bind(id)
    .fetch_all(pool)
    .await?;

    Ok(rows.into_iter().map(|row| row.into_wire(full)).collect())
}

/// Full moderation list. An error preserves the last list on the client.
/// `me`: None = admin; Some(id) = only that owner's rows.
pub async fn get_submissions_full(pool: &Option<PgPool>, me: Option<i64>) -> Option<Vec<Value>> {
    let pool = pool.as_ref()?;
    read_submissions(pool, me, true, None)
        .await
        .map_err(save_failed)
        .ok()
}

/// Short config list. A failed query preserves the last config.
pub async fn get_submissions(pool: &Option<PgPool>, me: Option<i64>) -> Option<Vec<Value>> {
    let Some(pool) = pool else {
        return Some(Vec::new());
    };
    read_submissions(pool, me, false, None)
        .await
        .map_err(save_failed)
        .ok()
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
    // safe_id has 100 characters. Reserve 26 for rest_, an i64 and its delimiter.
    (1..=74).contains(&id.len())
        && id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-')
}

pub const PENDING_SUBMISSION_CAP: i64 = 600;
/// One link must not fill the queue of all teachers. Submissions without a
/// recipient share one such budget.
pub const PENDING_SUBMISSION_CAP_PER_OWNER: i64 = 200;

/// Primary key for one recipient and client submission id, scoped to its submit route.
pub fn storage_submission_id(owner_id: Option<i64>, client_id: &str) -> String {
    match owner_id {
        Some(owner_id) => format!("rest_{owner_id}_{client_id}"),
        None => format!("guest_{client_id}"),
    }
}

#[derive(Debug, PartialEq, Eq)]
pub enum AcceptSubmissionError {
    QueueFull,
    Invalid(&'static str),
    Store(String),
}

pub struct PublicSubmission {
    pub submitted_by: String,
    pub question: serde_json::Value,
    pub category: Option<String>,
}

/// Persist a public question submission (status 'pending') into the shared DB.
///
/// The primary key is the submission id. A retry of the same id writes nothing
/// and leaves a reviewed row unchanged. Content and the time window are not a
/// duplicate key: a corrected category is a different id and a new row.
///
/// `category` is optional (WP-17 public topic); when `None` the column stays NULL.
/// `owner_id` stamps the receiving manager (from submit_token) when known.
async fn insert_submission_on(
    executor: impl sqlx::PgExecutor<'_>,
    id: &str,
    submitted_by: &str,
    question: &serde_json::Value,
    category: Option<&str>,
    owner_id: Option<i64>,
) -> Result<u64, String> {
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
    .execute(executor)
    .await
    .map_err(|e| e.to_string())?;

    Ok(result.rows_affected())
}

/// Stores a row without the caps of the public form.
#[cfg(test)]
pub async fn insert_submission(
    pool: &Option<PgPool>,
    id: &str,
    submitted_by: &str,
    question: &serde_json::Value,
    category: Option<&str>,
    owner_id: Option<i64>,
) -> Result<u64, String> {
    let pool = pool.as_ref().ok_or("no database configured")?;
    insert_submission_on(pool, id, submitted_by, question, category, owner_id).await
}

/// Confirm an existing id before validating a new submission or checking the queue.
pub async fn accept_public_submission(
    pool: &Option<PgPool>,
    client_id: &str,
    owner_id: Option<i64>,
    prepare: impl FnOnce() -> Result<PublicSubmission, &'static str>,
) -> Result<(), AcceptSubmissionError> {
    let Some(connection) = pool.as_ref() else {
        return Err(AcceptSubmissionError::Store(
            "no database configured".to_string(),
        ));
    };
    let id = storage_submission_id(owner_id, client_id);
    if submission_exists(connection, &id).await? {
        return Ok(());
    }

    let submission = prepare().map_err(AcceptSubmissionError::Invalid)?;
    let store_error = |error: sqlx::Error| AcceptSubmissionError::Store(error.to_string());
    let mut tx = connection.begin().await.map_err(store_error)?;
    // Until the commit no other submission may count or insert.
    super::pins::advisory_lock(&mut tx, "pending-submissions")
        .await
        .map_err(AcceptSubmissionError::Store)?;
    let (pending, pending_of_owner): (i64, i64) = sqlx::query_as(
        "SELECT count(*), count(*) FILTER (WHERE owner_id IS NOT DISTINCT FROM $1::bigint) \
         FROM submissions WHERE status = 'pending' AND deleted_at IS NULL",
    )
    .bind(owner_id)
    .fetch_one(&mut *tx)
    .await
    .map_err(store_error)?;
    if pending >= PENDING_SUBMISSION_CAP || pending_of_owner >= PENDING_SUBMISSION_CAP_PER_OWNER {
        // A concurrent insert of this id may have taken the last free slot.
        return if submission_exists(&mut *tx, &id).await? {
            Ok(())
        } else {
            Err(AcceptSubmissionError::QueueFull)
        };
    }

    insert_submission_on(
        &mut *tx,
        &id,
        &submission.submitted_by,
        &submission.question,
        submission.category.as_deref(),
        owner_id,
    )
    .await
    .map_err(AcceptSubmissionError::Store)?;
    tx.commit().await.map_err(store_error)
}

async fn submission_exists(
    executor: impl sqlx::PgExecutor<'_>,
    id: &str,
) -> Result<bool, AcceptSubmissionError> {
    sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM submissions WHERE id = $1)")
        .bind(id)
        .fetch_one(executor)
        .await
        .map_err(|error| AcceptSubmissionError::Store(error.to_string()))
}

/// The scope and optional revision sent by the manager. A missing version
/// preserves the behaviour of cached clients.
pub(crate) struct Moderation<'a> {
    pub pool: &'a Option<PgPool>,
    pub id: &'a str,
    pub owner: Option<i64>,
    pub version: Option<i32>,
}

#[derive(sqlx::FromRow)]
pub(super) struct LockedSubmission {
    status: String,
    version: i32,
    pub question: Value,
    submitted_by: Option<String>,
    category: Option<String>,
    decided_at: Option<DateTime<Utc>>,
    quiz_id: Option<String>,
    catalog_entry_id: Option<String>,
}

impl LockedSubmission {
    pub(super) fn approved_question(&self, for_quiz: bool) -> Result<Value, String> {
        let mut question = self.question.clone();
        if let Some(fields) = question.as_object_mut() {
            // Only the moderator's separate name field supplies the in-game credit.
            fields.remove("submittedBy");
            if let Some(name) = self
                .submitted_by
                .as_ref()
                .filter(|name| for_quiz && !name.is_empty())
            {
                fields.insert("submittedBy".into(), json!(name));
            }
        }
        crate::socket::validation::validate_and_normalize_question(&mut question)?;
        Ok(question)
    }
}

impl Moderation<'_> {
    pub(super) async fn begin(&self) -> Result<Transaction<'_, Postgres>, String> {
        self.pool
            .as_ref()
            .ok_or("errors:submission.saveFailed")?
            .begin()
            .await
            .map_err(save_failed)
    }

    pub(super) async fn lock(
        &self,
        connection: &mut PgConnection,
        pending: bool,
    ) -> Result<LockedSubmission, String> {
        let row = sqlx::query_as::<_, LockedSubmission>(
            "SELECT COALESCE(status, 'pending') AS status, COALESCE(version, 0) AS version,
                    question, submitted_by, category, decided_at, quiz_id, catalog_entry_id
             FROM submissions
             WHERE id = $1 AND ($2::bigint IS NULL OR owner_id = $2) AND deleted_at IS NULL
             FOR UPDATE",
        )
        .bind(self.id)
        .bind(self.owner)
        .fetch_optional(connection)
        .await
        .map_err(save_failed)?
        .ok_or("errors:submission.notFound")?;
        match (pending, row.status.as_str()) {
            (true, "pending") | (false, "approved" | "rejected") => (),
            (true, _) => return Err("errors:submission.notPending".into()),
            (false, _) => return Err("errors:submission.notDecided".into()),
        }
        if self.version.is_some_and(|version| version != row.version) {
            return Err("errors:submission.changed".into());
        }
        Ok(row)
    }

    pub(crate) async fn change_pending(&self, patch: &Value, reject: bool) -> Result<i32, String> {
        let mut tx = self.begin().await?;
        let row = self.lock(&mut tx, true).await?;
        if !reject && patch == &json!({}) {
            return Ok(row.version);
        }
        let version = sqlx::query_scalar(
            "UPDATE submissions
             SET question = COALESCE($2::jsonb->'question', question),
                 submitted_by = CASE WHEN $2::jsonb ? 'submittedBy' THEN $2::jsonb->>'submittedBy' ELSE submitted_by END,
                 category = CASE WHEN $2::jsonb ? 'category' THEN $2::jsonb->>'category' ELSE category END,
                 status = CASE WHEN $3 THEN 'rejected' ELSE status END,
                 rejection_reason = CASE WHEN $3 THEN $2::jsonb->>'reason' ELSE rejection_reason END,
                 decided_at = CASE WHEN $3 THEN now() ELSE decided_at END,
                 quiz_id = CASE WHEN $3 THEN NULL ELSE quiz_id END,
                 catalog_entry_id = CASE WHEN $3 THEN NULL ELSE catalog_entry_id END,
                 updated_at = now(), version = COALESCE(version, 0) + 1
             WHERE id = $1 RETURNING version",
        )
        .bind(self.id)
        .bind(patch)
        .bind(reject)
        .fetch_one(&mut *tx)
        .await
        .map_err(save_failed)?;
        tx.commit().await.map_err(save_failed)?;
        Ok(version)
    }

    pub(super) async fn mark_approved(
        &self,
        connection: &mut PgConnection,
        question: &Value,
        quiz_id: Option<&str>,
        catalog_id: Option<&str>,
    ) -> Result<i32, String> {
        sqlx::query_scalar(
            "UPDATE submissions
             SET status = 'approved', decided_at = now(), updated_at = now(),
                 question = $2, quiz_id = $3, catalog_entry_id = $4,
                 rejection_reason = NULL, version = COALESCE(version, 0) + 1
             WHERE id = $1 RETURNING version",
        )
        .bind(self.id)
        .bind(question)
        .bind(quiz_id)
        .bind(catalog_id)
        .fetch_one(connection)
        .await
        .map_err(save_failed)
    }

    pub(crate) async fn approve_to_catalog(
        &self,
        user_id: i64,
        mut tags: Value,
    ) -> Result<i32, String> {
        let mut tx = self.begin().await?;
        let row = self.lock(&mut tx, true).await?;
        let question = row.approved_question(false)?;
        if tags.is_null() {
            tags = json!([]);
        }
        let items = tags.as_array_mut().ok_or("errors:catalog.invalid")?;
        // Older REST submissions allowed categories longer than a catalog tag.
        if let Some(category) = row
            .category
            .filter(|category| (1..=40).contains(&category.chars().count()))
        {
            let tag = json!(category);
            if !items.contains(&tag) {
                items.push(tag);
            }
        }
        crate::socket::manager::catalog::validate_tags(&tags)?;
        let catalog_id = super::catalog::insert_catalog_entry_on(
            &mut tx,
            &question,
            "submission",
            &tags,
            Utc::now(),
            Some(user_id),
        )
        .await?;
        let version = self
            .mark_approved(&mut tx, &question, None, Some(&catalog_id))
            .await?;
        tx.commit().await.map_err(save_failed)?;
        Ok(version)
    }

    pub(crate) async fn reopen(
        &self,
        keep_in_target: bool,
    ) -> Result<(i32, Option<String>), String> {
        let mut tx = self.begin().await?;
        // Destination deletion clears its foreign key here. Use the same
        // destination-before-submission lock order as deletion and quiz approval.
        let (quiz, catalog) = if keep_in_target {
            (None, None)
        } else {
            let quiz = super::quizz::lock_submission_quiz(&mut tx, self).await?;
            let catalog = sqlx::query_as::<_, (String, Value)>(
                "SELECT c.id, c.question FROM catalog_entries c
                 JOIN submissions s ON s.catalog_entry_id = c.id
                 WHERE s.id = $1 AND s.deleted_at IS NULL AND s.decided_at IS NOT NULL
                   AND s.status = 'approved' AND ($2::bigint IS NULL OR (s.owner_id = $2 AND c.owner_id = $2))
                 FOR UPDATE OF c",
            )
            .bind(self.id)
            .bind(self.owner)
            .fetch_optional(&mut *tx)
            .await
            .map_err(save_failed)?;
            (quiz, catalog)
        };
        let row = self.lock(&mut tx, false).await?;
        let mut refreshed_quiz = None;
        let mut catalog_to_delete = None;
        if !keep_in_target && row.status == "approved" && row.decided_at.is_some() {
            const TARGET_CHANGED: &str = "errors:submission.targetChanged";
            match (quiz, catalog) {
                (Some((id, questions)), _) if row.quiz_id.as_ref() == Some(&id) => {
                    super::quizz::remove_submission_question(
                        &mut tx,
                        &id,
                        questions,
                        &row.question,
                    )
                    .await?;
                    refreshed_quiz = Some(id);
                }
                (_, Some((id, question)))
                    if row.catalog_entry_id.as_ref() == Some(&id) && question == row.question =>
                {
                    catalog_to_delete = Some(id);
                }
                _ => return Err(TARGET_CHANGED.into()),
            }
        }
        let version = sqlx::query_scalar(
            "UPDATE submissions
             SET status = 'pending', rejection_reason = NULL, decided_at = NULL,
                 question = CASE WHEN status = 'approved' AND decided_at IS NOT NULL
                                 THEN question - 'submittedBy' ELSE question END,
                 quiz_id = NULL, catalog_entry_id = NULL, updated_at = now(),
                 version = COALESCE(version, 0) + 1
             WHERE id = $1 RETURNING version",
        )
        .bind(self.id)
        .fetch_one(&mut *tx)
        .await
        .map_err(save_failed)?;
        if let Some(id) = catalog_to_delete {
            // Unlink first so the FK does not bump the version of this same decision.
            sqlx::query("DELETE FROM catalog_entries WHERE id = $1")
                .bind(id)
                .execute(&mut *tx)
                .await
                .map_err(save_failed)?;
        }
        tx.commit().await.map_err(save_failed)?;
        Ok((version, refreshed_quiz))
    }

    pub(crate) async fn delete(&self) -> Result<i32, String> {
        let mut tx = self.begin().await?;
        self.lock(&mut tx, false).await?;
        let version = sqlx::query_scalar(
            "UPDATE submissions
             SET question = '{}'::jsonb, submitted_by = NULL, category = NULL,
                 rejection_reason = NULL, quiz_id = NULL, catalog_entry_id = NULL,
                 deleted_at = now(), updated_at = now(), version = COALESCE(version, 0) + 1
             WHERE id = $1 RETURNING version",
        )
        .bind(self.id)
        .fetch_one(&mut *tx)
        .await
        .map_err(save_failed)?;
        tx.commit().await.map_err(save_failed)?;
        Ok(version)
    }
}

/// Log the storage cause and return an i18n key to the moderation tab.
pub(super) fn save_failed(error: sqlx::Error) -> String {
    tracing::warn!("Failed to access submission: {}", error);
    "errors:submission.saveFailed".to_string()
}

#[cfg(test)]
pub(crate) async fn get_submission_by_id(
    pool: &Option<PgPool>,
    id: &str,
    me: Option<i64>,
) -> Option<Value> {
    read_submissions(pool.as_ref()?, me, true, Some(id))
        .await
        .ok()?
        .pop()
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
            resolve_submission_id(Some(&"a".repeat(75))),
            Err("errors:submission.invalid")
        );
    }

    #[test]
    fn submission_keys_fit_the_primary_key_and_keep_guest_and_rest_separate() {
        let shared = "same-client-id";
        let first = storage_submission_id(Some(11), shared);
        assert_eq!(first, "rest_11_same-client-id");
        assert_ne!(first, storage_submission_id(Some(22), shared));
        assert_eq!(storage_submission_id(None, shared), "guest_same-client-id");
        assert_ne!(first, storage_submission_id(None, &first));

        let longest = resolve_submission_id(Some(&"a".repeat(74))).unwrap();
        assert_eq!(storage_submission_id(Some(i64::MIN), &longest).len(), 100);
    }

    #[tokio::test]
    async fn update_without_pool_returns_err() {
        let moderation = Moderation {
            pool: &None,
            id: "id",
            owner: Some(1),
            version: None,
        };
        assert!(moderation.change_pending(&json!({}), true).await.is_err());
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
        sqlx::query("UPDATE submissions SET status = 'approved' WHERE id = $1")
            .bind(&id)
            .execute(&connection)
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
        let pool = crate::migrate::tests::disposable_test_pool().await;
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
        crate::migrate::tests::disposable_test_pool().await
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
        sqlx::query("UPDATE submissions SET status = 'approved' WHERE id = $1")
            .bind(&id)
            .execute(&pool)
            .await
            .unwrap();

        let moderation = Moderation {
            pool: &scoped,
            id: &id,
            owner: Some(owner),
            version: None,
        };
        let rejected = moderation
            .change_pending(&json!({ "reason": "too late", "category": "other" }), true)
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
        let pending = Moderation {
            id: &pending_id,
            ..moderation
        };
        let pending_reject = pending
            .change_pending(&json!({ "reason": "duplicate" }), true)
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

        assert_eq!(rejected, Err("errors:submission.notPending".into()));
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
