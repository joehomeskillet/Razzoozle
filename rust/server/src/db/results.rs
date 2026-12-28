use sqlx::PgPool;

/// Load game results metadata from the database.
/// Returns a vector of serde_json objects with GameResultMeta shape.
/// Returns empty vec if pool is None or DB query fails.
/// `me`: None = unfiltered (admin); Some(id) = only that owner's rows.
pub async fn get_results(pool: &Option<PgPool>, me: Option<i64>) -> Vec<serde_json::Value> {
    let pool = match pool {
        Some(p) => p,
        None => return Vec::new(),
    };

    let rows: Vec<(String, String, chrono::DateTime<chrono::Utc>, i32)> = match sqlx::query_as(
        "SELECT id, subject, date, \
             CASE WHEN jsonb_typeof(COALESCE(players, '[]'::jsonb)) = 'array' \
                  THEN jsonb_array_length(players) ELSE 0 END \
             FROM game_results \
             WHERE ($1::bigint IS NULL OR owner_id = $1) ORDER BY date DESC",
    )
    .bind(me)
    .fetch_all(pool)
    .await
    {
        Ok(rows) => rows,
        Err(e) => {
            eprintln!("Failed to fetch game_results from database: {}", e);
            return Vec::new();
        }
    };

    let mut result = Vec::new();
    for (id, subject, date, player_count) in rows {
        let result_obj = serde_json::json!({
            "id": id,
            "subject": subject,
            "date": date.to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
            "playerCount": player_count,
        });
        result.push(result_obj);
    }

    result
}

/// Load a single game result by id (for results:get / results:getShared).
/// Returns {id, subject, date, players, questions, recap?} matching the SharedResult / result-detail
/// shape, or None if the id is absent or pool is None.
/// `me`: None = unfiltered (admin / public share); Some(id) = only that owner's rows.
pub async fn get_result_by_id(
    pool: &Option<PgPool>,
    id: &str,
    me: Option<i64>,
) -> Option<serde_json::Value> {
    try_get_result_by_id(pool, id, me).await.ok().flatten()
}

pub async fn try_get_result_by_id(
    pool: &Option<PgPool>,
    id: &str,
    me: Option<i64>,
) -> Result<Option<serde_json::Value>, sqlx::Error> {
    let pool = match pool {
        Some(p) => p,
        None => return Ok(None),
    };

    let row: Option<(
        String,
        String,
        chrono::DateTime<chrono::Utc>,
        serde_json::Value,
        Option<serde_json::Value>,
        Option<serde_json::Value>,
    )> = sqlx::query_as(
        "SELECT id, subject, date, players, questions, recap FROM game_results \
             WHERE id = $1 AND ($2::bigint IS NULL OR owner_id = $2)",
    )
    .bind(id)
    .bind(me)
    .fetch_optional(pool)
    .await?;

    Ok(row.map(|(id, subject, date, players, questions, recap)| {
        let mut obj = serde_json::json!({
            "id": id,
            "subject": subject,
            "date": date.to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
            "players": players,
            "questions": questions.unwrap_or_else(|| serde_json::json!([])),
        });
        if let Some(recap_val) = recap {
            obj["recap"] = recap_val;
        }
        obj
    }))
}

/// Insert a new game result with full player data, questions history, and optional recap.
/// A quiz or owner deleted during the game leaves the link empty, like ON DELETE SET NULL.
/// Returns Ok(id) on success, or Err on database failure.
pub async fn insert_result(
    pool: &Option<PgPool>,
    id: &str,
    quiz_id: Option<&str>,
    subject: &str,
    date: chrono::DateTime<chrono::Utc>,
    players: &serde_json::Value,
    questions: Option<&serde_json::Value>,
    recap: Option<&serde_json::Value>,
    owner_id: Option<i64>,
) -> Result<String, String> {
    let pool = match pool {
        Some(p) => p,
        None => return Err("errors:result.failedToSave".to_string()),
    };

    sqlx::query(
        "INSERT INTO game_results (id, quiz_id, subject, date, players, questions, recap, owner_id) \
         VALUES ($1, (SELECT id FROM quizzes WHERE id = $2), $3, $4, $5, $6, $7, \
                 (SELECT id FROM users WHERE id = $8))",
    )
    .bind(id)
    .bind(quiz_id)
    .bind(subject)
    .bind(date)
    .bind(players)
    .bind(questions)
    .bind(recap)
    .bind(owner_id)
    .execute(pool)
    .await
    .map(|_| id.to_string())
    .map_err(|e| e.to_string())
}

/// Delete a game result by id.
/// Returns true if a row was deleted, false if not found / not owned / error.
/// `me`: None = admin/unguarded; Some(id) = only that owner's rows.
pub async fn delete_result(pool: &Option<PgPool>, id: &str, me: Option<i64>) -> bool {
    let pool = match pool {
        Some(p) => p,
        None => return false,
    };

    match sqlx::query(
        "DELETE FROM game_results WHERE id = $1 AND ($2::bigint IS NULL OR owner_id = $2)",
    )
    .bind(id)
    .bind(me)
    .execute(pool)
    .await
    {
        Ok(result) => result.rows_affected() > 0,
        Err(_) => false,
    }
}

/// One id that could not be deleted (missing / not owned). Wire shape is an
/// object `{id, reason}` so the client does not receive a bare pair array.
#[derive(Debug, serde::Serialize)]
pub struct FailedResultEntry {
    pub id: String,
    pub reason: &'static str,
}

/// Outcome of a bulk result delete. Missing / not-owned ids are always
/// `not_found` so ownership status is never leaked.
#[derive(Debug, serde::Serialize)]
pub struct BulkDeleteOutcome {
    pub succeeded: Vec<String>,
    pub failed: Vec<FailedResultEntry>,
}

/// Bulk-delete game results in one transaction.
/// Dedupes `ids` (first-seen order). Owner scope matches `delete_result`.
/// `me`: None = admin/unguarded; Some(id) = only that owner's rows.
/// TX / SQL failures bubble as `Err`; only post-commit missing ids become
/// `failed` with reason `not_found`.
pub async fn delete_results(
    pool: &PgPool,
    ids: &[String],
    me: Option<i64>,
) -> Result<BulkDeleteOutcome, sqlx::Error> {
    let mut seen = std::collections::HashSet::with_capacity(ids.len());
    let unique: Vec<String> = ids
        .iter()
        .filter(|id| seen.insert((*id).as_str()))
        .cloned()
        .collect();

    if unique.is_empty() {
        return Ok(BulkDeleteOutcome {
            succeeded: Vec::new(),
            failed: Vec::new(),
        });
    }

    let mut tx = pool.begin().await?;

    // Same owner-scope predicate as delete_result; ANY for batch.
    let deleted: Vec<(String,)> = sqlx::query_as(
        "DELETE FROM game_results \
         WHERE id = ANY($1) AND ($2::bigint IS NULL OR owner_id = $2) \
         RETURNING id",
    )
    .bind(&unique)
    .bind(me)
    .fetch_all(&mut *tx)
    .await?;

    let succeeded: Vec<String> = deleted.into_iter().map(|(id,)| id).collect();

    tx.commit().await?;

    let succeeded_set: std::collections::HashSet<&str> =
        succeeded.iter().map(|s| s.as_str()).collect();
    let failed = unique
        .into_iter()
        .filter(|id| !succeeded_set.contains(id.as_str()))
        .map(|id| FailedResultEntry {
            id,
            reason: "not_found",
        })
        .collect();

    Ok(BulkDeleteOutcome { succeeded, failed })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_timestamp_wire_format() {
        // Verify that timestamps are formatted correctly:
        // - Exactly 24 characters (ISO 8601 with millis + Z)
        // - Ends with Z
        // - Contains 3 digits for milliseconds before Z
        let now = chrono::Utc::now();
        let formatted = now.to_rfc3339_opts(chrono::SecondsFormat::Millis, true);

        assert_eq!(
            formatted.len(),
            24,
            "Timestamp should be exactly 24 chars: {}",
            formatted
        );
        assert!(
            formatted.ends_with('Z'),
            "Timestamp should end with Z: {}",
            formatted
        );

        // Verify format: YYYY-MM-DDTHH:MM:SS.sssZ
        // Position 19 should be '.', position 23 should be 'Z'
        let chars: Vec<char> = formatted.chars().collect();
        assert_eq!(
            chars[19], '.',
            "Char at position 19 should be '.': {}",
            formatted
        );
        assert_eq!(
            chars[23], 'Z',
            "Char at position 23 should be 'Z': {}",
            formatted
        );
    }

    #[tokio::test]
    async fn delete_without_pool_returns_false() {
        // Non-owner path is SQL-guarded; without a pool the call is a no-op fail-closed.
        assert!(!delete_result(&None, "any-id", Some(99)).await);
        assert!(!delete_result(&None, "any-id", None).await);
    }

    /// Deleting a quiz or an account keeps its results without the link. A game that
    /// ends after the deletion must be saved in the same way.
    #[tokio::test]
    #[ignore = "requires disposable PostgreSQL"]
    async fn saves_a_result_whose_quiz_and_owner_are_gone() {
        let pool = crate::migrate::tests::disposable_test_pool().await;
        let id = format!("test-result-gone-{}", uuid::Uuid::new_v4().simple());
        let saved = insert_result(
            &Some(pool.clone()),
            &id,
            Some("deleted-quiz"),
            "Deleted quiz",
            chrono::Utc::now(),
            &serde_json::json!([]),
            None,
            None,
            Some(i64::MAX),
        )
        .await;
        let links: Option<(Option<String>, Option<i64>)> =
            sqlx::query_as("SELECT quiz_id, owner_id FROM game_results WHERE id = $1")
                .bind(&id)
                .fetch_optional(&pool)
                .await
                .unwrap();
        sqlx::query("DELETE FROM game_results WHERE id = $1")
            .bind(&id)
            .execute(&pool)
            .await
            .unwrap();
        assert_eq!(saved, Ok(id));
        assert_eq!(links, Some((None, None)));
    }

    /// Player count comes from SQL. A non-array `players` value still returns the
    /// row with count 0 (the old Rust `as_array().unwrap_or(0)` did the same).
    /// An unguarded `jsonb_array_length` aborts the whole query on that row.
    /// The array count itself matches the previous in-process count.
    #[tokio::test]
    #[ignore]
    async fn r5a_player_count_from_sql_keeps_non_array_rows() {
        let url = crate::migrate::tests::test_database_url();
        let pool = sqlx::postgres::PgPoolOptions::new()
            .max_connections(1)
            .connect(&url)
            .await
            .expect("TEST_DATABASE_URL must point to a reachable test database");
        let opt = Some(pool.clone());
        let suffix = uuid::Uuid::new_v4().simple();
        let username = format!("test_r5a_results_{suffix}");
        let array_id = format!("test-r5a-results-arr-{suffix}");
        let object_id = format!("test-r5a-results-obj-{suffix}");
        let owner = crate::db::users::create_user(&pool, &username, "pass123", "user")
            .await
            .unwrap();
        let when = chrono::Utc::now();
        insert_result(
            &opt,
            &array_id,
            None,
            "r5a",
            when,
            &serde_json::json!([{"n": "a"}, {"n": "b"}]),
            None,
            None,
            Some(owner),
        )
        .await
        .unwrap();
        insert_result(
            &opt,
            &object_id,
            None,
            "r5a",
            when,
            &serde_json::json!({"not": "array"}),
            None,
            None,
            Some(owner),
        )
        .await
        .unwrap();

        let rows = get_results(&opt, Some(owner)).await;
        sqlx::query("DELETE FROM game_results WHERE id IN ($1, $2)")
            .bind(&array_id)
            .bind(&object_id)
            .execute(&pool)
            .await
            .expect("clean up own results");
        sqlx::query("DELETE FROM users WHERE id = $1")
            .bind(owner)
            .execute(&pool)
            .await
            .expect("clean up own user");

        let arr = rows
            .iter()
            .find(|row| row["id"] == array_id.as_str())
            .expect("array row");
        let obj = rows
            .iter()
            .find(|row| row["id"] == object_id.as_str())
            .expect("non-array players still returns the row");
        assert_eq!(arr["playerCount"], 2);
        assert_eq!(obj["playerCount"], 0);
    }
}
