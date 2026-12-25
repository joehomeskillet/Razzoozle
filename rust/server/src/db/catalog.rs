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
    tracing::error!("catalog query failed: {}", error);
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

#[derive(sqlx::FromRow)]
struct CatalogListRow {
    id: String,
    question: serde_json::Value,
    tags: serde_json::Value,
    source: Option<String>,
    added_at: Option<chrono::DateTime<chrono::Utc>>,
    label_ids: Vec<i64>,
    owner_id: Option<i64>,
}

/// One list row. `canEdit` is the only ownership fact the client receives.
fn catalog_entry_json(me: Option<i64>, row: &CatalogListRow) -> serde_json::Value {
    serde_json::json!({
        "id": row.id,
        "question": row.question,
        "tags": row.tags,
        "source": row.source,
        "addedAt": row.added_at.map(|t| t.to_rfc3339_opts(chrono::SecondsFormat::Millis, true)),
        "labelIds": row.label_ids,
        "canEdit": me.is_none() || row.owner_id == me,
    })
}

/// Fetch all catalog entries as an array of JSON objects (matches the
/// Node `CatalogEntry` shape: id, question, tags, source, addedAt, labelIds, canEdit).
/// `me`: None = unfiltered (admin); Some(id) = own rows + is_global.
/// `scope`: "all" (default) = ($me IS NULL OR owner_id = $me OR is_global = true)
///          "own" = ($me IS NULL OR owner_id = $me)
///          "global" = is_global = true
/// A failed query is an error: an empty list would look like an empty catalog.
pub async fn get_catalog(
    pool: &Option<PgPool>,
    me: Option<i64>,
    scope: Option<&str>,
) -> Result<Vec<serde_json::Value>, String> {
    let pool = match pool {
        Some(p) => p,
        None => return Ok(vec![]),
    };

    let scope_filter = scope.unwrap_or("all");

    let rows: Result<Vec<CatalogListRow>, sqlx::Error> =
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
            }
        };

    let rows = rows.map_err(|e| catalog_error("errors:catalog.loadFailed", e))?;
    Ok(rows.iter().map(|row| catalog_entry_json(me, row)).collect())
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
        let mut row = super::CatalogListRow {
            id: "q".into(),
            question: serde_json::json!({}),
            tags: serde_json::json!([]),
            source: None,
            added_at: None,
            label_ids: vec![],
            owner_id: Some(9),
        };
        let foreign = super::catalog_entry_json(Some(4), &row);
        assert_eq!(foreign["canEdit"], false);
        assert!(foreign.get("ownerId").is_none());
        assert!(foreign.get("owner_id").is_none());

        let admin = super::catalog_entry_json(None, &row);
        assert_eq!(admin["canEdit"], true);

        row.owner_id = Some(4);
        let own = super::catalog_entry_json(Some(4), &row);
        assert_eq!(own["canEdit"], true);

        row.owner_id = None;
        assert_eq!(super::catalog_entry_json(Some(4), &row)["canEdit"], false);
    }

    #[test]
    fn database_errors_reach_the_client_as_key_only() {
        assert_eq!(
            super::catalog_error("errors:catalog.saveFailed", sqlx::Error::PoolTimedOut),
            "errors:catalog.saveFailed"
        );
    }

    #[tokio::test]
    #[ignore = "requires disposable PostgreSQL"]
    async fn each_scope_reads_its_own_rows() {
        let connection = sqlx::PgPool::connect(&std::env::var("DATABASE_URL").unwrap())
            .await
            .unwrap();
        let pool = Some(connection.clone());
        let run = uuid::Uuid::new_v4().simple().to_string();
        let mut users = Vec::new();
        for name in ["me", "other"] {
            users.push(
                crate::db::users::create_user(&connection, &format!("{name}-{run}"), "x", "user")
                    .await
                    .unwrap(),
            );
        }
        // Mine, somebody else's, and somebody else's shared with everyone.
        let mut ids = Vec::new();
        for (owner, is_global) in [(users[0], false), (users[1], false), (users[1], true)] {
            let question = serde_json::json!({ "question": run });
            let id = super::insert_catalog_entry(
                &pool,
                &question,
                "manual",
                chrono::Utc::now(),
                Some(owner),
            )
            .await
            .unwrap();
            sqlx::query("UPDATE catalog_entries SET is_global = $1 WHERE id = $2")
                .bind(is_global)
                .bind(&id)
                .execute(&connection)
                .await
                .unwrap();
            ids.push(id);
        }
        let label = crate::db::create_label(&pool, &run, "#2563eb")
            .await
            .unwrap();
        sqlx::query("INSERT INTO catalog_labels (catalog_id, label_id) VALUES ($1, $2)")
            .bind(&ids[0])
            .bind(label)
            .execute(&connection)
            .await
            .unwrap();

        let mut seen = Vec::new();
        for (me, scope) in [
            (Some(users[0]), None),
            (Some(users[0]), Some("all")),
            (Some(users[0]), Some("own")),
            (Some(users[0]), Some("global")),
            (None, Some("all")),
        ] {
            let rows = super::get_catalog(&pool, me, scope).await.unwrap();
            // Other tests may leave rows in the same database.
            let found: Vec<bool> = ids
                .iter()
                .map(|id| rows.iter().any(|row| row["id"] == **id))
                .collect();
            if let Some(mine) = rows.iter().find(|row| row["id"] == *ids[0]) {
                assert_eq!(mine["question"]["question"], run);
                assert_eq!(mine["labelIds"], serde_json::json!([label]));
                assert_eq!(mine["canEdit"], true);
            }
            seen.push(found);
        }

        for (table, column, values) in [
            ("catalog_entries", "owner_id", &users),
            ("labels", "id", &vec![label]),
            ("users", "id", &users),
        ] {
            sqlx::query(&format!("DELETE FROM {table} WHERE {column} = ANY($1)"))
                .bind(values)
                .execute(&connection)
                .await
                .unwrap();
        }
        assert_eq!(
            seen,
            [
                [true, false, true],
                [true, false, true],
                [true, false, false],
                [false, false, true],
                [true, true, true],
            ]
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
