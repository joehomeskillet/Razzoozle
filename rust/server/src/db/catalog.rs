use sqlx::{PgConnection, PgPool};

/// Build the readable part of an id: ASCII only (`safe_id` domain), umlauts
/// spelled out, accents dropped, at most `max_len` characters. Text without any
/// Latin letter or digit yields `fallback`.
pub fn ascii_slug(text: &str, max_len: usize, fallback: &str) -> String {
    let spelled_out = text
        .to_lowercase()
        .replace('ä', "ae")
        .replace('ö', "oe")
        .replace('ü', "ue")
        .replace("a\u{308}", "ae")
        .replace("o\u{308}", "oe")
        .replace("u\u{308}", "ue")
        .replace('ß', "ss");
    let slug = razzoozle_engine::eval::normalize_text(&spelled_out)
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join("-");
    let slug = slug[..slug.len().min(max_len)].trim_end_matches('-');
    if slug.is_empty() {
        fallback.to_string()
    } else {
        slug.to_string()
    }
}

/// Log the database error and return the error key the client can translate.
fn catalog_error(key: &str, error: sqlx::Error) -> String {
    tracing::error!("catalog write failed: {}", error);
    key.to_string()
}

/// Update a submission with a partial patch.
/// Only updates fields that are present in the patch (status, rejectionReason, category, question).
#[cfg(test)]
pub async fn insert_catalog_entry(
    pool: &Option<PgPool>,
    question: &serde_json::Value,
    source: &str,
    added_at: chrono::DateTime<chrono::Utc>,
    owner_id: Option<i64>,
) -> Result<String, String> {
    insert_catalog_entry_with_tags(
        pool,
        question,
        source,
        &serde_json::json!([]),
        added_at,
        owner_id,
    )
    .await
}

/// Same as `insert_catalog_entry` but also persists `tags` (defaults to `[]`
/// when the caller has none, e.g. the submission-approve path).
pub async fn insert_catalog_entry_with_tags(
    pool: &Option<PgPool>,
    question: &serde_json::Value,
    source: &str,
    tags: &serde_json::Value,
    added_at: chrono::DateTime<chrono::Utc>,
    owner_id: Option<i64>,
) -> Result<String, String> {
    let pool = match pool {
        Some(p) => p,
        None => return Err("errors:catalog.saveFailed".to_string()),
    };
    let mut connection = pool
        .acquire()
        .await
        .map_err(|e| catalog_error("errors:catalog.saveFailed", e))?;
    insert_catalog_entry_on(&mut connection, question, source, tags, added_at, owner_id).await
}

/// Adds the entry for a `catalog:add` request, or returns the id it already got
/// under the same `client_ref`. The reference is stored with the entry in one
/// transaction and outlives it: a repetition after the deletion is an error.
pub async fn insert_catalog_entry_once(
    pool: &Option<PgPool>,
    user_id: i64,
    client_ref: &str,
    question: &serde_json::Value,
    source: &str,
    tags: &serde_json::Value,
    added_at: chrono::DateTime<chrono::Utc>,
) -> Result<String, String> {
    let failed = |e| catalog_error("errors:catalog.saveFailed", e);
    let pool = pool.as_ref().ok_or("errors:catalog.saveFailed")?;
    let mut tx = pool.begin().await.map_err(failed)?;

    // Waits for a running transaction with the same reference.
    let claimed = sqlx::query(
        "INSERT INTO catalog_add_requests (user_id, client_ref) VALUES ($1, $2) \
         ON CONFLICT DO NOTHING",
    )
    .bind(user_id)
    .bind(client_ref)
    .execute(&mut *tx)
    .await
    .map_err(failed)?;

    if claimed.rows_affected() == 0 {
        let entry_id: Option<String> = sqlx::query_scalar(
            "SELECT entry_id FROM catalog_add_requests WHERE user_id = $1 AND client_ref = $2",
        )
        .bind(user_id)
        .bind(client_ref)
        .fetch_one(&mut *tx)
        .await
        .map_err(failed)?;
        return entry_id.ok_or_else(|| "errors:catalog.notFound".to_string());
    }

    let id =
        insert_catalog_entry_on(&mut tx, question, source, tags, added_at, Some(user_id)).await?;
    sqlx::query(
        "UPDATE catalog_add_requests SET entry_id = $1 WHERE user_id = $2 AND client_ref = $3",
    )
    .bind(&id)
    .bind(user_id)
    .bind(client_ref)
    .execute(&mut *tx)
    .await
    .map_err(failed)?;
    tx.commit().await.map_err(failed)?;
    Ok(id)
}

pub(super) async fn insert_catalog_entry_on(
    connection: &mut PgConnection,
    question: &serde_json::Value,
    source: &str,
    tags: &serde_json::Value,
    added_at: chrono::DateTime<chrono::Utc>,
    owner_id: Option<i64>,
) -> Result<String, String> {
    // Extract the question text to derive the id
    let question_text = question
        .get("question")
        .and_then(|v| v.as_str())
        .unwrap_or("untitled");

    // Keep the full UUID so stale label assignments cannot hit a reused id.
    // The slug, separator and 32 UUID digits fit safe_id (VARCHAR(100)).
    let id = format!(
        "{}-{}",
        ascii_slug(question_text, 67, "question"),
        uuid::Uuid::new_v4().simple(),
    );

    // Insert the catalog entry
    sqlx::query(
        "INSERT INTO catalog_entries (id, question, tags, source, added_at, owner_id) \
         VALUES ($1, $2, $3, $4, $5, $6)",
    )
    .bind(&id)
    .bind(question)
    .bind(tags)
    .bind(source)
    .bind(added_at)
    .bind(owner_id)
    .execute(connection)
    .await
    .map(|_| id)
    .map_err(|e| catalog_error("errors:catalog.saveFailed", e))
}

/// One list row. `canEdit` is the only ownership fact the client receives.
fn catalog_entry_json(
    me: Option<i64>,
    id: &str,
    question: &serde_json::Value,
    tags: &serde_json::Value,
    source: &Option<String>,
    added_at: Option<chrono::DateTime<chrono::Utc>>,
    label_ids: &[i64],
    owner_id: Option<i64>,
) -> serde_json::Value {
    serde_json::json!({
        "id": id,
        "question": question,
        "tags": tags,
        "source": source,
        "addedAt": added_at.map(|t| t.to_rfc3339_opts(chrono::SecondsFormat::Millis, true)),
        "labelIds": label_ids,
        "canEdit": me.is_none() || owner_id == me,
    })
}

/// Fetch all catalog entries as an array of JSON objects (matches the
/// Node `CatalogEntry` shape: id, question, tags, source, addedAt, labelIds, canEdit).
/// `me`: None = unfiltered (admin); Some(id) = own rows + is_global.
/// `scope`: "all" (default) = ($me IS NULL OR owner_id = $me OR is_global = true)
///          "own" = ($me IS NULL OR owner_id = $me)
///          "global" = is_global = true
pub async fn get_catalog(
    pool: &Option<PgPool>,
    me: Option<i64>,
    scope: Option<&str>,
) -> Vec<serde_json::Value> {
    let pool = match pool {
        Some(p) => p,
        None => return vec![],
    };

    let scope_filter = scope.unwrap_or("all");

    let rows: Vec<(String, serde_json::Value, serde_json::Value, Option<String>, Option<chrono::DateTime<chrono::Utc>>, Vec<i64>, Option<i64>)> =
        match scope_filter {
            "own" => {
                sqlx::query_as(
                    "SELECT ce.id, ce.question, ce.tags, ce.source, ce.added_at, \
                     COALESCE(array_agg(cl.label_id) FILTER (WHERE cl.label_id IS NOT NULL), '{}') as label_ids, \
                     ce.owner_id \
                     FROM catalog_entries ce \
                     LEFT JOIN catalog_labels cl ON ce.id = cl.catalog_id \
                     WHERE ($1::bigint IS NULL OR ce.owner_id = $1) \
                     GROUP BY ce.id, ce.question, ce.tags, ce.source, ce.added_at, ce.owner_id \
                     ORDER BY ce.added_at DESC"
                )
                .bind(me)
                .fetch_all(pool)
                .await
                .unwrap_or_default()
            }
            "global" => {
                sqlx::query_as(
                    "SELECT ce.id, ce.question, ce.tags, ce.source, ce.added_at, \
                     COALESCE(array_agg(cl.label_id) FILTER (WHERE cl.label_id IS NOT NULL), '{}') as label_ids, \
                     ce.owner_id \
                     FROM catalog_entries ce \
                     LEFT JOIN catalog_labels cl ON ce.id = cl.catalog_id \
                     WHERE ce.is_global = true \
                     GROUP BY ce.id, ce.question, ce.tags, ce.source, ce.added_at, ce.owner_id \
                     ORDER BY ce.added_at DESC"
                )
                .fetch_all(pool)
                .await
                .unwrap_or_default()
            }
            _ => {
                // "all" or unknown → default to all
                sqlx::query_as(
                    "SELECT ce.id, ce.question, ce.tags, ce.source, ce.added_at, \
                     COALESCE(array_agg(cl.label_id) FILTER (WHERE cl.label_id IS NOT NULL), '{}') as label_ids, \
                     ce.owner_id \
                     FROM catalog_entries ce \
                     LEFT JOIN catalog_labels cl ON ce.id = cl.catalog_id \
                     WHERE ($1::bigint IS NULL OR ce.owner_id = $1 OR ce.is_global = true) \
                     GROUP BY ce.id, ce.question, ce.tags, ce.source, ce.added_at, ce.owner_id \
                     ORDER BY ce.added_at DESC"
                )
                .bind(me)
                .fetch_all(pool)
                .await
                .unwrap_or_default()
            }
        };

    rows.iter()
        .map(
            |(id, question, tags, source, added_at, label_ids, owner_id)| {
                catalog_entry_json(
                    me, id, question, tags, source, *added_at, label_ids, *owner_id,
                )
            },
        )
        .collect()
}

/// Update a catalog entry's question + tags fields.
/// Returns Ok(rows_affected): 0 = not found / not owned.
/// `me`: None = admin/unguarded; Some(id) = only that owner's rows.
pub async fn update_catalog_entry(
    pool: &Option<PgPool>,
    id: &str,
    question: &serde_json::Value,
    tags: &serde_json::Value,
    me: Option<i64>,
) -> Result<u64, String> {
    let pool = match pool {
        Some(p) => p,
        None => return Err("errors:catalog.saveFailed".to_string()),
    };

    let result = sqlx::query(
        "UPDATE catalog_entries SET question = $1, tags = $2 \
         WHERE id = $3 AND ($4::bigint IS NULL OR owner_id = $4)",
    )
    .bind(question)
    .bind(tags)
    .bind(id)
    .bind(me)
    .execute(pool)
    .await
    .map_err(|e| catalog_error("errors:catalog.saveFailed", e))?;

    Ok(result.rows_affected())
}

/// Delete a catalog entry by id. Returns Ok(rows_affected): 0 = not found / not owned.
/// `me`: None = admin/unguarded; Some(id) = only that owner's rows.
pub async fn delete_catalog_entry(
    pool: &Option<PgPool>,
    id: &str,
    me: Option<i64>,
) -> Result<u64, String> {
    let pool = match pool {
        Some(p) => p,
        None => return Err("errors:catalog.deleteFailed".to_string()),
    };

    let result = sqlx::query(
        "DELETE FROM catalog_entries WHERE id = $1 AND ($2::bigint IS NULL OR owner_id = $2)",
    )
    .bind(id)
    .bind(me)
    .execute(pool)
    .await
    .map_err(|e| catalog_error("errors:catalog.deleteFailed", e))?;

    Ok(result.rows_affected())
}

#[cfg(test)]
mod tests {
    use super::ascii_slug;

    #[test]
    fn slug_is_ascii_for_every_script() {
        assert_eq!(
            ascii_slug("Welches Tier hält Winterschlaf?", 80, "question"),
            "welches-tier-haelt-winterschlaf"
        );
        assert_eq!(ascii_slug("Übung Brüche", 80, "question"), "uebung-brueche");
        // Decomposed umlaut (u + U+0308), as macOS sends it
        assert_eq!(ascii_slug("Bru\u{308}che", 80, "question"), "brueche");
        assert_eq!(
            ascii_slug("Élève à Genève", 80, "question"),
            "eleve-a-geneve"
        );
        assert_eq!(ascii_slug("Straße_2", 80, "question"), "strasse-2");
        assert_eq!(ascii_slug("地理", 80, "question"), "question");
        assert_eq!(ascii_slug(" ?! ", 80, "question"), "question");
    }

    #[test]
    fn slug_is_capped_without_trailing_dash() {
        assert_eq!(ascii_slug("abcd efgh", 5, "question"), "abcd");
        assert_eq!(ascii_slug(&"ü".repeat(200), 80, "question").len(), 80);
    }

    #[test]
    fn list_rows_say_who_may_edit_without_a_foreign_id() {
        let foreign = super::catalog_entry_json(
            Some(4),
            "q",
            &serde_json::json!({}),
            &serde_json::json!([]),
            &None,
            None,
            &[],
            Some(9),
        );
        assert_eq!(foreign["canEdit"], false);
        assert!(foreign.get("ownerId").is_none());
        assert!(foreign.get("owner_id").is_none());

        let own = super::catalog_entry_json(
            Some(4),
            "q",
            &serde_json::json!({}),
            &serde_json::json!([]),
            &None,
            None,
            &[],
            Some(4),
        );
        assert_eq!(own["canEdit"], true);

        let admin = super::catalog_entry_json(
            None,
            "q",
            &serde_json::json!({}),
            &serde_json::json!([]),
            &None,
            None,
            &[],
            Some(9),
        );
        assert_eq!(admin["canEdit"], true);
        assert!(!super::catalog_entry_json(
            Some(4),
            "q",
            &serde_json::json!({}),
            &serde_json::json!([]),
            &None,
            None,
            &[],
            None,
        )["canEdit"]
            .as_bool()
            .unwrap());
    }

    #[test]
    fn database_errors_reach_the_client_as_key_only() {
        assert_eq!(
            super::catalog_error("errors:catalog.saveFailed", sqlx::Error::PoolTimedOut),
            "errors:catalog.saveFailed"
        );
    }

    #[tokio::test]
    async fn mutation_without_pool_returns_err() {
        let q = serde_json::json!({"question": "x"});
        let tags = serde_json::json!([]);
        assert!(super::update_catalog_entry(&None, "id", &q, &tags, Some(1))
            .await
            .is_err());
        assert!(super::delete_catalog_entry(&None, "id", Some(1))
            .await
            .is_err());
    }
}
