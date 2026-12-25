use razzoozle_protocol::media_usage::MediaUsageEntry;
use sqlx::PgPool;
use std::collections::HashMap;

/// Get media usage mapping from all quizzes.
/// Returns HashMap<media_url, Vec<MediaUsageEntry>> for all questions with media.
/// Includes archived quizzes. A failed query leaves the usage unknown.
async fn get_media_usage_batch(
    pool: &PgPool,
) -> Result<HashMap<String, Vec<MediaUsageEntry>>, String> {
    let usage_with_urls: Vec<(String, String, String, i32, String)> = match sqlx::query_as(
        "SELECT q.id, COALESCE(q.subject,''), COALESCE(obj->>'question',''), \
                (ord - 1)::int4 AS question_index, \
                obj->'media'->>'url' AS media_url \
         FROM quizzes q, \
              jsonb_array_elements(CASE WHEN jsonb_typeof(q.questions) = 'array' \
                                        THEN q.questions ELSE '[]'::jsonb END) \
              WITH ORDINALITY AS elem(obj, ord) \
         WHERE obj->'media'->>'url' IS NOT NULL \
         ORDER BY q.id, ord",
    )
    .fetch_all(pool)
    .await
    {
        Ok(rows) => rows,
        Err(e) => {
            tracing::warn!("Failed to fetch media usage from quizzes: {}", e);
            return Err("errors:media.loadFailed".to_string());
        }
    };

    let mut usage_map: HashMap<String, Vec<MediaUsageEntry>> = HashMap::new();

    for (quiz_id, quiz_title, question_label, question_index, media_url) in usage_with_urls {
        // Truncate question_label to 80 chars using safe UTF-8 iteration
        let truncated_label: String = question_label.chars().take(80).collect();

        let entry = MediaUsageEntry {
            quiz_id,
            quiz_title,
            question_index: question_index as u32,
            question_label: truncated_label,
        };

        usage_map.entry(media_url).or_default().push(entry);
    }

    Ok(usage_map)
}

/// Load media assets from the database.
/// Returns a vector of serde_json objects with the shape matching Node's MediaMeta.
/// A failed query is an error: an empty list would look like an empty library.
/// Returns empty vec if pool is None.
/// `me`: None = unfiltered (admin); Some(id) = own rows + is_global.
/// `scope`: "all" (default) = ($me IS NULL OR owner_id = $me OR is_global = true)
///          "own" = owner_id = $owner_id
///          "global" = is_global = true
pub async fn get_media_list(
    pool: &Option<PgPool>,
    me: Option<i64>,
    owner_id: i64,
    scope: Option<&str>,
) -> Result<Vec<serde_json::Value>, String> {
    let pool_ref = match pool {
        Some(p) => p,
        None => return Ok(Vec::new()),
    };

    let scope_filter = scope.unwrap_or("all");

    let rows: Vec<(
        String,
        String,
        String,
        i32,
        String,
        String,
        String,
        Option<i32>,
        Option<i32>,
        chrono::DateTime<chrono::Utc>,
    )> = match scope_filter {
        "own" => {
            match sqlx::query_as(
                    "SELECT id, filename, url, size, type, category, source, width, height, uploaded_at \
                     FROM media_assets \
                     WHERE owner_id = $1 \
                     ORDER BY uploaded_at DESC"
                )
                .bind(owner_id)
                .fetch_all(pool_ref)
                .await
                {
                    Ok(rows) => rows,
                    Err(e) => {
                        tracing::warn!("Failed to fetch media_assets from database: {}", e);
                        return Err("errors:media.loadFailed".to_string());
                    }
                }
        }
        "global" => {
            match sqlx::query_as(
                    "SELECT id, filename, url, size, type, category, source, width, height, uploaded_at \
                     FROM media_assets \
                     WHERE is_global = true \
                     ORDER BY uploaded_at DESC"
                )
                .fetch_all(pool_ref)
                .await
                {
                    Ok(rows) => rows,
                    Err(e) => {
                        tracing::warn!("Failed to fetch media_assets from database: {}", e);
                        return Err("errors:media.loadFailed".to_string());
                    }
                }
        }
        _ => {
            // "all" or unknown → default to all
            match sqlx::query_as(
                    "SELECT id, filename, url, size, type, category, source, width, height, uploaded_at \
                     FROM media_assets \
                     WHERE ($1::bigint IS NULL OR owner_id = $1 OR is_global = true) \
                     ORDER BY uploaded_at DESC"
                )
                .bind(me)
                .fetch_all(pool_ref)
                .await
                {
                    Ok(rows) => rows,
                    Err(e) => {
                        tracing::warn!("Failed to fetch media_assets from database: {}", e);
                        return Err("errors:media.loadFailed".to_string());
                    }
                }
        }
    };

    // Batch-fetch label IDs for all media assets in one query
    let media_ids: Vec<&str> = rows
        .iter()
        .map(|(id, _, _, _, _, _, _, _, _, _)| id.as_str())
        .collect();
    let label_map = super::labels::get_media_label_ids_batch(pool, &media_ids).await;

    // Batch-fetch media usage for all media items in one query
    let usage_map = get_media_usage_batch(pool_ref).await?;

    let mut result = Vec::new();

    for (id, filename, url, size, media_type, category, source, width, height, uploaded_at) in rows
    {
        // uploaded_at is a TIMESTAMPTZ decoded into DateTime<Utc>; emit as RFC3339.
        let uploaded_at_rfc3339 = uploaded_at.to_rfc3339_opts(chrono::SecondsFormat::Millis, true);

        let mut media_obj = serde_json::json!({
            "id": id,
            "filename": filename,
            "url": url,
            "size": size,
            "type": media_type,
            "category": category,
            "source": source,
            "uploadedAt": uploaded_at_rfc3339,
        });

        // Add width only if non-null
        if let Some(w) = width {
            media_obj["width"] = serde_json::json!(w);
        }

        // Add height only if non-null
        if let Some(h) = height {
            media_obj["height"] = serde_json::json!(h);
        }

        // Add labelIds only if non-empty
        if let Some(labels) = label_map.get(&id) {
            if !labels.is_empty() {
                media_obj["labelIds"] = serde_json::json!(labels);
            }
        }

        // Add usage only if media URL is found in usage map
        if let Some(usage_entries) = usage_map.get(&url) {
            if !usage_entries.is_empty() {
                media_obj["usage"] =
                    serde_json::to_value(usage_entries).unwrap_or(serde_json::Value::Null);
            }
        }

        result.push(media_obj);
    }

    Ok(result)
}

/// Insert a media asset into the database.
/// Returns Ok(id) on success, or Err(i18n key) on failure: callers send it to the client.
pub async fn insert_media_asset(
    pool: &Option<PgPool>,
    id: &str,
    filename: &str,
    url: &str,
    size: i32,
    media_type: &str,
    category: &str,
    source: &str,
    width: Option<i32>,
    height: Option<i32>,
    uploaded_at: chrono::DateTime<chrono::Utc>,
    data: &[u8],
    owner_id: Option<i64>,
) -> Result<String, String> {
    let pool = match pool {
        Some(p) => p,
        None => return Err("errors:media.saveFailed".to_string()),
    };

    sqlx::query(
        "INSERT INTO media_assets (id, filename, url, size, type, category, source, width, height, uploaded_at, data, owner_id) \
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)"
    )
    .bind(id)
    .bind(filename)
    .bind(url)
    .bind(size)
    .bind(media_type)
    .bind(category)
    .bind(source)
    .bind(width)
    .bind(height)
    .bind(uploaded_at)
    .bind(data)
    .bind(owner_id)
    .execute(pool)
    .await
    .map(|_| id.to_string())
    .map_err(|e| {
        tracing::warn!("Failed to insert media asset: {}", e);
        "errors:media.saveFailed".to_string()
    })
}

/// Delete a media asset from the database.
/// Returns true if a row was deleted, false if not found / not owned / error.
/// `me`: None = admin/unguarded; Some(id) = only that owner's rows.
pub async fn delete_media_asset(pool: &Option<PgPool>, id: &str, me: Option<i64>) -> bool {
    let pool = match pool {
        Some(p) => p,
        None => return false,
    };

    match sqlx::query(
        "DELETE FROM media_assets WHERE id = $1 AND ($2::bigint IS NULL OR owner_id = $2)",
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

/// Delete media assets by slot prefix (theme uploads cleanup).
/// Deletes media_assets rows where filename LIKE '<slot>-%' AND source = $source.
/// Returns Ok(rows_affected).
/// `me`: None = admin/unguarded; Some(id) = only that owner's rows.
pub async fn delete_media_assets_by_slot(
    pool: &Option<PgPool>,
    slot: &str,
    source: &str,
    me: Option<i64>,
) -> Result<u64, String> {
    let pool = match pool {
        Some(p) => p,
        None => return Ok(0),
    };

    let pattern = format!("{}-%", slot);
    let result = sqlx::query(
        "DELETE FROM media_assets \
         WHERE filename LIKE $1 AND source = $2 \
           AND ($3::bigint IS NULL OR owner_id = $3)",
    )
    .bind(&pattern)
    .bind(source)
    .bind(me)
    .execute(pool)
    .await
    .map_err(|e| e.to_string())?;

    Ok(result.rows_affected())
}

/// Get media assets with url and data for hydration.
/// Returns Vec<(url, data)> for all media_assets where data IS NOT NULL.
/// Returns empty vec if pool is None or query fails.
pub async fn get_media_for_hydrate(pool: &Option<sqlx::PgPool>) -> Vec<(String, Vec<u8>)> {
    let pool = match pool {
        Some(p) => p,
        None => return Vec::new(),
    };

    let rows: Vec<(String, Vec<u8>)> = match sqlx::query_as(
        "SELECT url, data FROM media_assets WHERE data IS NOT NULL ORDER BY uploaded_at DESC",
    )
    .fetch_all(pool)
    .await
    {
        Ok(rows) => rows,
        Err(e) => {
            tracing::warn!(
                "Failed to fetch media_assets for hydration from database: {}",
                e
            );
            return Vec::new();
        }
    };

    rows
}

/// Boot-hydrate media assets from Postgres to disk.
/// Idempotent: only writes if file is missing or size differs.
/// Empty-guard: if no media rows, returns immediately without touching disk.
/// Non-fatal: logs errors but doesn't panic.
pub async fn hydrate_media_from_pg(pool: &Option<sqlx::PgPool>, config_base: &str) {
    let media_assets = get_media_for_hydrate(pool).await;

    // Empty-guard: if PG has 0 media rows, do nothing (never nuke existing disk files)
    if media_assets.is_empty() {
        return;
    }

    let total_count = media_assets.len();

    // Ensure media directories exist
    let media_base = format!("{}/media", config_base);
    if let Err(e) = std::fs::create_dir_all(&media_base) {
        tracing::warn!("Failed to create media directory '{}': {}", media_base, e);
        return;
    }

    // Create standard category subdirectories
    for category in &["questions", "backgrounds", "audio", "avatars", "generated"] {
        let cat_dir = format!("{}/{}", media_base, category);
        if let Err(e) = std::fs::create_dir_all(&cat_dir) {
            tracing::warn!(
                "Failed to create media category directory '{}': {}",
                cat_dir,
                e
            );
        }
    }

    // Write each media file to disk (only if missing or size mismatch)
    let mut written = 0;
    for (url, data) in media_assets {
        // Extract path from url: "/media/<category>/<filename>" -> "<category>/<filename>"
        let rel_path = if let Some(stripped) = url.strip_prefix("/media/") {
            stripped
        } else {
            tracing::warn!(
                "media hydrate: Invalid url format '{}' (expected '/media/<category>/<filename>')",
                url
            );
            continue;
        };

        // Path traversal guard: reject unsafe paths
        if rel_path.is_empty()
            || rel_path.starts_with('/')
            || rel_path.split('/').any(|c| c == ".." || c.is_empty())
        {
            tracing::warn!(
                "media hydrate: rejecting unsafe path from url '{}' (traversal/absolute)",
                url
            );
            continue;
        }

        let file_path = format!("{}/{}", media_base, rel_path);

        // Check if file exists and has matching size
        if std::path::Path::new(&file_path).exists() {
            if let Ok(stat) = std::fs::metadata(&file_path) {
                if stat.len() == data.len() as u64 {
                    // File exists and size matches — skip
                    continue;
                }
            }
        }

        // Ensure parent directory exists
        if let Some(parent) = std::path::Path::new(&file_path).parent() {
            if let Err(e) = std::fs::create_dir_all(parent) {
                tracing::warn!(
                    "Failed to create parent directory for '{}': {}",
                    file_path,
                    e
                );
                continue;
            }
        }

        // Write the file
        match std::fs::write(&file_path, &data) {
            Ok(_) => written += 1,
            Err(e) => {
                tracing::warn!("Failed to write media file '{}': {}", file_path, e);
            }
        }
    }

    tracing::debug!("media hydrate: {} assets, {} written", total_count, written);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    #[ignore] // Runs only against a disposable TEST_DATABASE_URL.
    async fn media_usage_reads_arrays_alongside_legacy_non_arrays() {
        let pool = sqlx::postgres::PgPoolOptions::new()
            .max_connections(1)
            .connect(&crate::migrate::tests::test_database_url())
            .await
            .unwrap();
        sqlx::query("CREATE TEMP TABLE quizzes (id text, subject text, questions jsonb)")
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query(
            r#"INSERT INTO quizzes (id, questions) VALUES
                ('object', '{"media":{"url":"/media/ignored.png"}}'),
                ('scalar', '42'), ('json-null', 'null'), ('sql-null', NULL),
                ('valid', '[{}, {"question":"Picture?", "media":{"url":"/media/used.png"}}]')"#,
        )
        .execute(&pool)
        .await
        .unwrap();

        let usage = get_media_usage_batch(&pool).await.unwrap();
        assert_eq!(usage.len(), 1);
        let entries = &usage["/media/used.png"];
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].quiz_id, "valid");
        assert_eq!(entries[0].question_index, 1);
        assert_eq!(entries[0].question_label, "Picture?");
    }

    #[tokio::test]
    async fn unreadable_quiz_usage_does_not_look_like_no_references() {
        let pool = crate::socket::test_support::closed_pool().await.unwrap();
        assert_eq!(
            get_media_usage_batch(&pool).await.unwrap_err(),
            "errors:media.loadFailed"
        );
    }

    #[tokio::test]
    async fn delete_without_pool_returns_false_or_zero() {
        assert!(!super::delete_media_asset(&None, "id", Some(1)).await);
        assert_eq!(
            super::delete_media_assets_by_slot(&None, "auth", "theme", Some(1))
                .await
                .unwrap(),
            0
        );
    }

    #[test]
    fn test_media_usage_label_truncation_utf8() {
        // Test UTF-8 safe truncation at 80 chars with emoji and multibyte chars
        let label_with_emoji = "Was ist das Funktionsprinzip von Photosynthese 🌱🌿? Ein sehr langer Fragetext mit Umlauten äöü";
        let truncated: String = label_with_emoji.chars().take(80).collect();

        // Should not panic on UTF-8 boundaries and should be valid Rust string
        assert!(truncated.len() <= 320); // 80 chars can be up to 4 bytes each in UTF-8
        assert!(truncated.chars().count() <= 80);
        assert!(!truncated.is_empty());
    }

    #[test]
    fn test_media_usage_label_truncation_exact_boundary() {
        // Test with emoji exactly at boundary
        let label =
            "12345678901234567890123456789012345678901234567890123456789012345678901234567890🎉";
        let truncated: String = label.chars().take(80).collect();
        assert_eq!(truncated.chars().count(), 80);
    }

    #[test]
    fn test_media_usage_hashmap_grouping() {
        // Test HashMap grouping logic: same media_url should accumulate entries
        let mut usage_map: HashMap<String, Vec<MediaUsageEntry>> = HashMap::new();

        let entry1 = MediaUsageEntry {
            quiz_id: "q1".to_string(),
            quiz_title: "Quiz 1".to_string(),
            question_index: 0,
            question_label: "Q1".to_string(),
        };
        let entry2 = MediaUsageEntry {
            quiz_id: "q1".to_string(),
            quiz_title: "Quiz 1".to_string(),
            question_index: 1,
            question_label: "Q2".to_string(),
        };
        let entry3 = MediaUsageEntry {
            quiz_id: "q2".to_string(),
            quiz_title: "Quiz 2".to_string(),
            question_index: 0,
            question_label: "Q3".to_string(),
        };

        let media_url = "/media/images/pic.jpg".to_string();
        usage_map.entry(media_url.clone()).or_default().push(entry1);
        usage_map.entry(media_url.clone()).or_default().push(entry2);
        usage_map.entry(media_url.clone()).or_default().push(entry3);

        assert_eq!(usage_map.len(), 1);
        assert_eq!(usage_map[&media_url].len(), 3);
    }

    #[test]
    fn test_media_usage_empty_label_coalesce() {
        // Verify that empty/NULL question labels don't break the structure
        // (COALESCE in SQL ensures we get '' instead of NULL)
        let empty_label = "";
        let truncated: String = empty_label.chars().take(80).collect();
        assert_eq!(truncated, "");
    }

    #[test]
    fn test_media_usage_empty_quiz_title() {
        // Verify that empty quiz titles (from NULL subject via COALESCE) don't break HashMap fold
        let empty_title = "";
        let entry = MediaUsageEntry {
            quiz_id: "q_null".to_string(),
            quiz_title: empty_title.to_string(),
            question_index: 0,
            question_label: "Q1".to_string(),
        };

        let mut usage_map: HashMap<String, Vec<MediaUsageEntry>> = HashMap::new();
        let media_url = "/media/test.jpg".to_string();
        usage_map.entry(media_url.clone()).or_default().push(entry);

        assert_eq!(usage_map.len(), 1);
        assert_eq!(usage_map[&media_url].len(), 1);
        assert_eq!(usage_map[&media_url][0].quiz_title, "");
    }
}
