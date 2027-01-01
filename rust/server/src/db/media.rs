use razzoozle_protocol::media_usage::MediaUsageEntry;
use sqlx::PgPool;
use std::collections::HashMap;

#[derive(Debug, serde::Serialize)]
struct Usage {
    #[serde(flatten)]
    entry: MediaUsageEntry,
    #[serde(skip_serializing_if = "Option::is_none")]
    kind: Option<String>,
}

// A reference survives edits to the original quiz. Count each question or design slot,
// including archived quizzes and the revisions that can still be restored.
const MEDIA_REFERENCES: &str = r#"
    WITH sources(kind, id, title, questions, visible) AS (
        SELECT 'quiz', id, subject, questions, owner_id = $1 FROM quizzes
        UNION ALL SELECT 'assignment', id, quiz_subject, questions, owner_id = $1 FROM assignments
        UNION ALL SELECT 'result', id, subject, questions, owner_id = $1 FROM game_results
        UNION ALL SELECT 'catalog', id, '', jsonb_build_array(question), owner_id = $1 OR is_global FROM catalog_entries
        UNION ALL SELECT 'submission', id, '', jsonb_build_array(question), owner_id = $1 FROM submissions
    ), designs(kind, id, title, data, visible) AS (
        SELECT 'design', id, name, theme, owner_id = $1 OR id = 'active' FROM themes
        UNION ALL SELECT 'revision', id::text, '', theme_snapshot->'theme', false FROM theme_revisions
    ), refs AS (
        SELECT kind, id, title, obj->>'question' AS label, (ord - 1)::int AS idx,
               obj->'media'->>'url' AS url, visible
        FROM sources, jsonb_array_elements(CASE WHEN jsonb_typeof(questions) = 'array'
            THEN questions ELSE '[]'::jsonb END) WITH ORDINALITY AS elem(obj, ord)
        WHERE obj->'media'->>'url' IS NOT NULL
        UNION ALL
        SELECT 'cover', id, subject, '', 0, cover, owner_id = $1
        FROM quizzes WHERE cover LIKE '/media/%'
        UNION ALL
        SELECT kind, id, title, '', 0, asset #>> '{}', visible
        FROM designs, jsonb_path_query(data, 'strict $.** ? (@.type() == "string")') asset
        WHERE asset #>> '{}' LIKE '/media/%'
    )"#;

async fn get_media_usage_batch(
    pool: &PgPool,
    me: Option<i64>,
) -> Result<HashMap<String, Vec<Usage>>, String> {
    let query = format!(
        "{MEDIA_REFERENCES}
         SELECT url, CASE WHEN $1::bigint IS NULL OR visible THEN kind ELSE 'restricted' END,
                id, COALESCE(title,''), COALESCE(label,''), idx FROM refs ORDER BY kind, id, idx"
    );
    let rows = sqlx::query_as::<_, (String, String, String, String, String, i32)>(&query)
        .bind(me)
        .fetch_all(pool)
        .await
        .map_err(|e| {
            tracing::warn!("Failed to fetch media usage: {}", e);
            "errors:media.loadFailed".to_string()
        })?;
    let mut usage_map: HashMap<String, Vec<Usage>> = HashMap::new();
    for (url, kind, id, title, label, index) in rows {
        // Keep the four required fields for cached clients, even for count-only entries.
        let visible = kind != "restricted";
        let entry = MediaUsageEntry {
            quiz_id: if visible { id } else { String::new() },
            quiz_title: if visible { title } else { String::new() },
            question_index: if visible { index as u32 } else { 0 },
            question_label: if visible {
                label.chars().take(80).collect()
            } else {
                String::new()
            },
        };
        usage_map.entry(url).or_default().push(Usage {
            entry,
            kind: (kind != "quiz").then_some(kind),
        });
    }
    // Templates are files, read once per list. Every manager may see them, so none is
    // "restricted".
    for (url, entry) in crate::http::template_media_usage() {
        usage_map.entry(url).or_default().push(Usage {
            entry,
            kind: Some("template".to_string()),
        });
    }
    Ok(usage_map)
}

// The manager needs the sharing state and delete permission, never the owner's ID.
fn media_access(
    me: Option<i64>,
    user_id: i64,
    owner: Option<i64>,
    global: bool,
) -> (&'static str, bool) {
    let visibility = if global {
        "global"
    } else if owner == Some(user_id) {
        "own"
    } else {
        "private"
    };
    (visibility, me.is_none() || me == owner)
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
        Option<i64>,
        bool,
    )> = match scope_filter {
        "own" => {
            match sqlx::query_as(
                    "SELECT id, filename, url, size, type, category, source, width, height, uploaded_at, owner_id, is_global \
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
                    "SELECT id, filename, url, size, type, category, source, width, height, uploaded_at, owner_id, is_global \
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
                    "SELECT id, filename, url, size, type, category, source, width, height, uploaded_at, owner_id, is_global \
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
    let media_ids: Vec<&str> = rows.iter().map(|row| row.0.as_str()).collect();
    let label_map = super::labels::get_media_label_ids_batch(pool, &media_ids).await;

    // Batch-fetch media usage for all media items in one query
    let usage_map = get_media_usage_batch(pool_ref, me).await?;

    let mut result = Vec::new();

    for (
        id,
        filename,
        url,
        size,
        media_type,
        category,
        source,
        width,
        height,
        uploaded_at,
        owner,
        global,
    ) in rows
    {
        let (visibility, can_delete) = media_access(me, owner_id, owner, global);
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
            "visibility": visibility,
            "canDelete": can_delete,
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

/// Reclaim only the supplied design's background uploads that have no saved reference.
pub async fn delete_unreferenced_backgrounds(
    pool: &PgPool,
    theme: &serde_json::Value,
) -> Result<Vec<String>, sqlx::Error> {
    let template_urls: Vec<_> = crate::http::template_media_usage()
        .into_iter()
        .map(|(url, _)| url)
        .collect();
    sqlx::query_scalar(&format!(
        "{MEDIA_REFERENCES}
         DELETE FROM media_assets m WHERE source = 'theme' AND category = 'backgrounds'
           AND url = '/media/backgrounds/' || filename
           AND filename ~ '^(logo|auth|managerGame|playerGame)-[a-z0-9-]+[.](png|jpg|webp)$'
           AND url IN ($2::jsonb->>'logo', $2->'backgrounds'->>'auth',
                       $2->'backgrounds'->>'managerGame', $2->'backgrounds'->>'playerGame')
           AND NOT EXISTS (SELECT FROM refs WHERE refs.url = m.url)
           AND NOT (m.url = ANY($3::text[]))
         RETURNING filename"
    ))
    .bind(None::<i64>)
    .bind(theme)
    .bind(template_urls)
    .fetch_all(pool)
    .await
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

    #[test]
    fn media_access_distinguishes_sharing_from_delete_permission() {
        assert_eq!(media_access(Some(1), 1, Some(1), false), ("own", true));
        assert_eq!(media_access(Some(1), 1, Some(1), true), ("global", true));
        assert_eq!(media_access(Some(1), 1, Some(2), true), ("global", false));
        assert_eq!(media_access(Some(1), 1, None, true), ("global", false));
        assert_eq!(media_access(None, 1, Some(2), false), ("private", true));
    }

    #[tokio::test]
    #[ignore = "requires disposable PostgreSQL"]
    async fn r93h_media_usage_counts_snapshots_and_hides_foreign_details() {
        let pool = crate::db::test_config_pg_pool().await;
        sqlx::raw_sql(
            r#"CREATE TEMP TABLE media_assets (LIKE public.media_assets INCLUDING DEFAULTS);
            INSERT INTO media_assets (id,filename,url,size,type,category,source,uploaded_at,owner_id)
                VALUES ('img','map.png','/media/questions/map.png',1,'image','questions','upload',now(),11);
            CREATE TEMP TABLE quizzes (id text, subject text, questions jsonb, owner_id bigint, cover text);
            INSERT INTO quizzes VALUES ('private','Private title','[{},{"question":"Secret?", "media":{"url":"/media/questions/map.png"}}]',22,'/media/questions/map.png');
            CREATE TEMP TABLE assignments (id text, quiz_subject text, questions jsonb, owner_id bigint);
            INSERT INTO assignments SELECT 'a','Map',questions,11 FROM quizzes;
            CREATE TEMP TABLE game_results (id text, subject text, questions jsonb, owner_id bigint);
            INSERT INTO game_results SELECT 'g','Result',questions,11 FROM quizzes;
            CREATE TEMP TABLE catalog_entries (id text, question jsonb, owner_id bigint, is_global boolean);
            INSERT INTO catalog_entries SELECT 'c',questions->1,22,true FROM quizzes;
            CREATE TEMP TABLE submissions (id text, question jsonb, owner_id bigint);
            INSERT INTO submissions SELECT 's',questions->1,11 FROM quizzes;
            CREATE TEMP TABLE themes (id text, name text, theme jsonb, owner_id bigint);
            INSERT INTO themes VALUES ('active',NULL,'{"logo":"/media/questions/map.png"}',NULL),
                ('tpl','Private design','{"backgrounds":{"auth":"/media/questions/map.png"}}',22);
            CREATE TEMP TABLE theme_revisions (id int, theme_snapshot jsonb);
            INSERT INTO theme_revisions VALUES (1,'{"theme":{"sounds":{"show":"/media/questions/map.png"}}}');"#,
        )
        .execute(&pool)
        .await
        .unwrap();
        let pool = Some(pool);
        let list = get_media_list(&pool, Some(11), 11, None).await.unwrap();
        let usage = list[0]["usage"].as_array().unwrap();
        assert_eq!(usage.len(), 9);
        assert!(!list[0].to_string().to_lowercase().contains("private"));
        let restricted = usage
            .iter()
            .filter(|entry| entry["kind"] == "restricted")
            .collect::<Vec<_>>();
        assert_eq!(restricted.len(), 4);
        assert!(restricted.iter().all(|entry| entry["quizId"] == ""
            && entry["questionLabel"] == ""
            && entry["questionIndex"] == 0));
        let admin = get_media_list(&pool, None, 11, None).await.unwrap();
        let usage = admin[0]["usage"].as_array().unwrap();
        assert_eq!(usage.len(), 9);
        assert!(usage
            .iter()
            .any(|entry| entry["kind"] == "cover" && entry["quizId"] == "private"));
        assert!(usage
            .iter()
            .any(|entry| entry["quizTitle"] == "Private title"));
    }

    #[tokio::test]
    #[ignore = "requires disposable PostgreSQL"]
    async fn template_media_is_listed_and_survives_background_cleanup() {
        let _config = crate::state::tests::ConfigPathGuard::acquire().unwrap();
        let templates = std::path::PathBuf::from(crate::http::get_config_path()).join("templates");
        std::fs::create_dir_all(&templates).unwrap();
        std::fs::write(
            templates.join("map.json"),
            r#"{"id":"map","name":"Cities","cover":"/media/backgrounds/auth-map.png",
                "questions":[{"question":"Where?","media":{"url":"/media/backgrounds/auth-map.png"}}]}"#,
        )
        .unwrap();
        std::fs::write(templates.join("broken.json"), "{").unwrap();
        let pool = crate::db::test_config_pg_pool().await;
        sqlx::raw_sql(
            r#"CREATE TEMP TABLE media_assets (LIKE public.media_assets INCLUDING DEFAULTS);
            INSERT INTO media_assets (id,filename,url,size,type,category,source,uploaded_at,owner_id)
                VALUES ('img','auth-map.png','/media/backgrounds/auth-map.png',1,'image','backgrounds','theme',now(),11),
                       ('saved','logo-saved.png','/media/backgrounds/logo-saved.png',1,'image','backgrounds','theme',now(),11),
                       ('unused','playerGame-unused.png','/media/backgrounds/playerGame-unused.png',1,'image','backgrounds','theme',now(),11);
            CREATE TEMP TABLE quizzes (id text, subject text, questions jsonb, owner_id bigint, cover text);
            CREATE TEMP TABLE assignments (id text, quiz_subject text, questions jsonb, owner_id bigint);
            CREATE TEMP TABLE game_results (id text, subject text, questions jsonb, owner_id bigint);
            CREATE TEMP TABLE catalog_entries (id text, question jsonb, owner_id bigint, is_global boolean);
            CREATE TEMP TABLE submissions (id text, question jsonb, owner_id bigint);
            CREATE TEMP TABLE themes (id text, name text, theme jsonb, owner_id bigint);
            INSERT INTO themes VALUES ('saved','Saved design','{"logo":"/media/backgrounds/logo-saved.png"}',22);
            CREATE TEMP TABLE theme_revisions (id int, theme_snapshot jsonb);"#,
        )
        .execute(&pool)
        .await
        .unwrap();

        // A teacher sees the template's name: templates are readable by every manager.
        let list = get_media_list(&Some(pool.clone()), Some(11), 11, None)
            .await
            .unwrap();
        let image = list.iter().find(|asset| asset["id"] == "img").unwrap();
        assert_eq!(
            image["usage"],
            serde_json::json!([
                {"kind":"template","quizId":"map","quizTitle":"Cities","questionIndex":0,"questionLabel":""},
                {"kind":"template","quizId":"map","quizTitle":"Cities","questionIndex":0,"questionLabel":"Where?"},
            ])
        );

        let retired = serde_json::json!({
            "logo": "/media/backgrounds/logo-saved.png",
            "backgrounds": {
                "auth": "/media/backgrounds/auth-map.png",
                "playerGame": "/media/backgrounds/playerGame-unused.png",
            }
        });
        let deleted = delete_unreferenced_backgrounds(&pool, &retired)
            .await
            .unwrap();
        assert_eq!(deleted, ["playerGame-unused.png"]);
        let remaining: Vec<String> = sqlx::query_scalar("SELECT id FROM media_assets ORDER BY id")
            .fetch_all(&pool)
            .await
            .unwrap();
        assert_eq!(remaining, ["img", "saved"]);
    }

    #[tokio::test]
    #[ignore] // Runs only against a disposable TEST_DATABASE_URL.
    async fn media_usage_reads_arrays_alongside_legacy_non_arrays() {
        let pool = sqlx::postgres::PgPoolOptions::new()
            .max_connections(1)
            .connect(&crate::migrate::tests::test_database_url())
            .await
            .unwrap();
        sqlx::query(
            "CREATE TEMP TABLE quizzes (id text, subject text, questions jsonb, owner_id bigint, cover text)",
        )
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

        let usage = get_media_usage_batch(&pool, None).await.unwrap();
        assert!(!usage.contains_key("/media/ignored.png"));
        let entries = &usage["/media/used.png"];
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].entry.quiz_id, "valid");
        assert_eq!(entries[0].entry.question_index, 1);
        assert_eq!(entries[0].entry.question_label, "Picture?");
    }

    #[tokio::test]
    async fn unreadable_quiz_usage_does_not_look_like_no_references() {
        let pool = crate::socket::test_support::closed_pool().await.unwrap();
        assert_eq!(
            get_media_usage_batch(&pool, None).await.unwrap_err(),
            "errors:media.loadFailed"
        );
    }

    #[tokio::test]
    async fn delete_without_pool_returns_false() {
        assert!(!super::delete_media_asset(&None, "id", Some(1)).await);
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
