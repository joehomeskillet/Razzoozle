use std::fs;
use std::path::{Path, PathBuf};

/// Normalize filename: lowercase, strip non-alphanumeric (keep hyphens/underscores), max 64 chars.
/// parity: minimal accent fold — full Unicode NFD = Wave 4b
pub(super) fn normalize_media_stem(filename: &str) -> String {
    // Extract stem (filename without extension)
    let stem = Path::new(filename)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("media");

    // Lowercase first, then fold accents: ä→a, ö→o, ü→u, ß→ss, é/è/ê/ë→e, etc.
    let folded = stem
        .to_lowercase()
        .chars()
        .flat_map(|c| match c {
            // Umlauts & German
            'ä' => vec!['a'],
            'ö' => vec!['o'],
            'ü' => vec!['u'],
            'ß' => vec!['s', 's'],
            // French/Spanish accents: e-family
            'é' | 'è' | 'ê' | 'ë' => vec!['e'],
            // e-family continued
            'á' | 'à' | 'â' | 'ã' | 'å' => vec!['a'],
            'í' | 'ì' | 'î' | 'ï' => vec!['i'],
            'ó' | 'ò' | 'ô' | 'õ' => vec!['o'],
            'ú' | 'ù' | 'û' | 'ũ' => vec!['u'],
            'ç' => vec!['c'],
            'ñ' => vec!['n'],
            other => vec![other],
        })
        .collect::<String>();

    // Replace spaces/non-alnum with hyphens, trim leading/trailing hyphens, cap at 64
    let normalized = folded
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '_' || c == '-' {
                c
            } else {
                '-'
            }
        })
        .collect::<String>()
        .split('-')
        .filter(|seg| !seg.is_empty())
        .collect::<Vec<&str>>()
        .join("-")
        .chars()
        .take(64)
        .collect::<String>();

    if normalized.is_empty() {
        "media".to_string()
    } else {
        normalized
    }
}

fn media_dir_for(category: &str) -> PathBuf {
    Path::new(&crate::http::get_config_path())
        .join("media")
        .join(category)
}

/// Write media file to disk at <CONFIG_PATH>/media/<category>/<filename>.
pub(super) fn write_media_file(
    buffer: &[u8],
    category: &str,
    filename: &str,
) -> Result<(), String> {
    let media_dir = media_dir_for(category);

    // Ensure directory exists
    if !media_dir.exists() {
        fs::create_dir_all(&media_dir).map_err(|_| "errors:media.saveFailed".to_string())?;
    }

    let filepath = media_dir.join(filename);

    // Write file
    fs::write(&filepath, buffer).map_err(|_| "errors:media.saveFailed".to_string())?;

    Ok(())
}

/// Delete media from both the configured and legacy locations.
pub(super) fn delete_media_file(category: &str, filename: &str) -> Result<(), String> {
    let legacy = Path::new("config/media").join(category).join(filename);
    let configured = media_dir_for(category).join(filename);
    for filepath in [legacy, configured] {
        match fs::remove_file(filepath) {
            Ok(()) => {}
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => {}
            Err(_) => return Err("errors:media.saveFailed".to_string()),
        }
    }

    Ok(())
}

/// Query database for a media asset by ID (owner-scoped).
/// Returns the full media asset object or None if not found / not owned.
/// `me`: None = admin/unguarded; Some(id) = only that owner's rows.
pub(super) async fn get_media_asset_by_id(
    pool: &Option<sqlx::PgPool>,
    id: &str,
    me: Option<i64>,
) -> Option<serde_json::Value> {
    let pool = pool.as_ref()?;

    match sqlx::query_as::<
        _,
        (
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
        ),
    >(
        "SELECT id, filename, url, size, type, category, source, width, height, uploaded_at \
         FROM media_assets WHERE id = $1 AND ($2::bigint IS NULL OR owner_id = $2)",
    )
    .bind(id)
    .bind(me)
    .fetch_optional(pool)
    .await
    {
        Ok(Some((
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
        ))) => {
            let uploaded_at_rfc3339 =
                uploaded_at.to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
            let mut obj = serde_json::json!({
                "id": id,
                "filename": filename,
                "url": url,
                "size": size,
                "type": media_type,
                "category": category,
                "source": source,
                "uploadedAt": uploaded_at_rfc3339,
            });
            if let Some(w) = width {
                obj["width"] = serde_json::json!(w);
            }
            if let Some(h) = height {
                obj["height"] = serde_json::json!(h);
            }
            Some(obj)
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{body::Body, http::Request, http::StatusCode};
    use std::path::PathBuf;
    use std::sync::Arc;
    use tokio::sync::RwLock;
    use tower::ServiceExt;

    struct Cleanup(Option<PathBuf>, PathBuf);
    impl Drop for Cleanup {
        fn drop(&mut self) {
            if let Some(ref stray) = self.0 {
                let _ = fs::remove_file(stray);
            }
            let _ = fs::remove_dir_all(&self.1);
        }
    }

    #[tokio::test]
    async fn uploaded_media_writes_and_deletes_under_config_path_served_by_http() {
        let _guard = crate::state::tests::ConfigPathGuard::acquire().unwrap();
        let config_dir = PathBuf::from(std::env::var("CONFIG_PATH").unwrap());
        let filename = format!("media-path-test-{}.webp", uuid::Uuid::new_v4().simple());
        let stray = Path::new("config/media/questions").join(&filename);
        let _cleanup = Cleanup(Some(stray.clone()), config_dir);

        let quiz = razzoozle_protocol::quizz::Quizz {
            subject: "Test".into(),
            questions: vec![],
            archived: None,
            theme_id: None,
            cover: None,
        };
        let state = crate::http::AppState {
            registry: Arc::new(RwLock::new(
                crate::state::GameRegistry::new(&None, quiz).await,
            )),
            db_pool: None,
            io: socketioxide::SocketIo::builder().build_layer().1,
        };
        let app = crate::http::router(state);
        let get_media = || {
            app.clone().oneshot(
                Request::builder()
                    .uri(format!("/media/questions/{filename}"))
                    .body(Body::empty())
                    .unwrap(),
            )
        };

        fs::create_dir_all(stray.parent().unwrap()).unwrap();
        fs::write(&stray, b"legacy-webp-bytes").unwrap();
        let legacy = get_media().await.unwrap();

        write_media_file(b"webp-fixture-bytes", "questions", &filename).unwrap();
        let response = get_media().await.unwrap();
        assert_eq!(
            response.status(),
            StatusCode::OK,
            "uploaded media must be served from CONFIG_PATH/media"
        );
        let body = axum::body::to_bytes(response.into_body(), 1024)
            .await
            .unwrap();
        assert_eq!(&body[..], b"webp-fixture-bytes");

        delete_media_file("questions", &filename).unwrap();

        assert_eq!(
            (legacy.status(), stray.exists()),
            (StatusCode::OK, false),
            "legacy media must be served and deleted"
        );
        let legacy_body = axum::body::to_bytes(legacy.into_body(), 1024)
            .await
            .unwrap();
        assert_eq!(&legacy_body[..], b"legacy-webp-bytes");
        let after_delete = get_media().await.unwrap();
        assert_eq!(after_delete.status(), StatusCode::NOT_FOUND);
    }
}
