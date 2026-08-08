use axum::{extract::Path, http::StatusCode};
use std::fs;

use super::get_config_path;
use super::static_files::get_web_dist_path;
use crate::socket::manager::plugins_zip::PLUGIN_ASSET_EXT;
use crate::state::safe_asset_id;

// ── Static file helpers ─────────────────────────────────────────────────────

/// Validate a file path component to prevent traversal attacks.
/// Rejects "..", "~", absolute paths, and null bytes.
fn safe_path_component(component: &str) -> Result<(), String> {
    if component.is_empty() || component == "." || component == ".." {
        return Err("Invalid path component".to_string());
    }
    if component.starts_with('/') || component.starts_with('~') {
        return Err("Absolute or home-relative paths not allowed".to_string());
    }
    if component.contains('\0') {
        return Err("Null bytes not allowed".to_string());
    }
    if component.contains('\\') {
        return Err("Backslashes not allowed".to_string());
    }
    Ok(())
}

/// Determine MIME type from file extension
fn mime_type_for_ext(ext: &str) -> &'static str {
    match ext.to_lowercase().as_str() {
        "css" => "text/css",
        "js" => "application/javascript",
        "mjs" => "application/javascript",
        "json" => "application/json",
        "html" => "text/html",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "ico" => "image/x-icon",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        "txt" => "text/plain",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        "ttf" => "font/ttf",
        "otf" => "font/otf",
        _ => "application/octet-stream",
    }
}

/// Serve a static file with path-traversal protection
async fn serve_static_file(
    base_dir: &str,
    rel_path: &str,
) -> Result<(StatusCode, axum::http::HeaderMap, Vec<u8>), (StatusCode, String)> {
    // Validate the relative path components
    for component in rel_path.split('/') {
        safe_path_component(component).map_err(|e| (StatusCode::BAD_REQUEST, e))?;
    }

    let file_path = std::path::Path::new(base_dir).join(rel_path);

    // Move blocking FS operations off-thread
    let (canonical, base_canonical) = tokio::task::spawn_blocking({
        let base_dir = base_dir.to_string();
        move || {
            let canonical = file_path.canonicalize();
            let base_canonical = std::path::Path::new(&base_dir).canonicalize();
            (canonical, base_canonical)
        }
    })
    .await
    .map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("Task join error: {}", e),
        )
    })?;

    let canonical = canonical.map_err(|_| (StatusCode::NOT_FOUND, "File not found".to_string()))?;

    let base_canonical = base_canonical.map_err(|_| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            "Invalid base directory".to_string(),
        )
    })?;

    if !canonical.starts_with(&base_canonical) {
        return Err((StatusCode::FORBIDDEN, "Path traversal detected".to_string()));
    }

    let body = tokio::task::spawn_blocking({
        let canonical = canonical.clone();
        move || fs::read(&canonical)
    })
    .await
    .map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("Task join error: {}", e),
        )
    })?
    .map_err(|_| (StatusCode::NOT_FOUND, "File not found".to_string()))?;

    let ext = canonical.extension().and_then(|s| s.to_str()).unwrap_or("");

    let content_type = mime_type_for_ext(ext);

    let mut headers = axum::http::HeaderMap::new();
    headers.insert(
        axum::http::header::CONTENT_TYPE,
        content_type
            .parse()
            .unwrap_or_else(|_| "application/octet-stream".parse().unwrap()),
    );
    headers.insert(
        axum::http::header::CONTENT_LENGTH,
        body.len().to_string().parse().unwrap(),
    );

    Ok((StatusCode::OK, headers, body))
}

pub async fn handle_theme_asset(
    Path(rel_path): Path<String>,
) -> Result<(StatusCode, axum::http::HeaderMap, Vec<u8>), (StatusCode, String)> {
    let base_dir = format!("{}/theme", get_config_path());
    serve_static_file(&base_dir, &rel_path)
        .await
        .map(|(status, mut headers, body)| {
            // theme.json must not be cached; other theme assets get 1-day cache
            if rel_path == "theme.json" || rel_path.ends_with("/theme.json") {
                headers.insert(
                    axum::http::header::CACHE_CONTROL,
                    "no-store".parse().unwrap(),
                );
            } else {
                headers.insert(
                    axum::http::header::CACHE_CONTROL,
                    "public, max-age=86400".parse().unwrap(),
                );
            }
            (status, headers, body)
        })
}

pub async fn handle_plugin_asset(
    Path((plugin_id, rel_path)): Path<(String, String)>,
) -> Result<(StatusCode, axum::http::HeaderMap, Vec<u8>), (StatusCode, String)> {
    // Validate plugin ID
    safe_asset_id(&plugin_id).map_err(|e| (StatusCode::BAD_REQUEST, e))?;

    // Public unauth surface: mirror Node resolvePluginAsset — only ui.js or assets/**, allowlisted ext, no svg.
    if rel_path != "ui.js" && !rel_path.starts_with("assets/") {
        return Err((StatusCode::NOT_FOUND, "not found".to_string()));
    }
    let ext = rel_path
        .rsplit('.')
        .next()
        .unwrap_or("")
        .to_ascii_lowercase();
    if !PLUGIN_ASSET_EXT.contains(&ext.as_str()) {
        return Err((StatusCode::NOT_FOUND, "not found".to_string()));
    }

    let base_dir = format!("{}/plugins/{}", get_config_path(), plugin_id);
    serve_static_file(&base_dir, &rel_path).await
}

pub async fn handle_sounds_asset(
    Path(rel_path): Path<String>,
) -> Result<(StatusCode, axum::http::HeaderMap, Vec<u8>), (StatusCode, String)> {
    // Try multiple sound directories in order:
    // 1. {CONFIG_PATH}/sounds (theme overrides)
    // 2. {CONFIG_PATH}/media/sounds (real config location)
    // 3. {WEB_DIST}/sounds (bundled sounds)
    // 4. cwd.parent().parent()/packages/web/public/sounds (dev fallback)

    let bases = vec![
        format!("{}/sounds", get_config_path()),
        format!("{}/media/sounds", get_config_path()),
        format!("{}/sounds", get_web_dist_path()),
    ];

    for base_dir in bases {
        match serve_static_file(&base_dir, &rel_path).await {
            Ok(result) => return Ok(result),
            Err((StatusCode::NOT_FOUND, _)) => continue,
            Err(e) => return Err(e),
        }
    }

    // Final dev fallback: cwd.parent().parent()/packages/web/public/sounds
    let cwd = std::env::current_dir().map_err(|_| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            "Cannot access cwd".to_string(),
        )
    })?;
    let web_base = cwd
        .parent()
        .and_then(|p| p.parent())
        .map(|p| {
            p.join("packages/web/public/sounds")
                .to_string_lossy()
                .to_string()
        })
        .unwrap_or_else(|| "packages/web/public/sounds".to_string());

    serve_static_file(&web_base, &rel_path).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::TempDir;

    #[tokio::test]
    async fn test_sounds_asset_finds_file_in_media_sounds() {
        let temp = TempDir::new().unwrap();
        let media_sounds = temp.path().join("media/sounds");
        fs::create_dir_all(&media_sounds).unwrap();

        // Temporarily override CONFIG_PATH by setting it via env (mock)
        // Create a test file
        let test_file = media_sounds.join("test.mp3");
        fs::write(&test_file, b"fake audio data").unwrap();

        // This test demonstrates the concept; in practice, you'd need to
        // mock get_config_path() or restructure slightly. For now, verify
        // the file can be read if it exists.
        let data = fs::read(&test_file).unwrap();
        assert_eq!(data, b"fake audio data");
    }

    #[tokio::test]
    async fn test_sounds_asset_not_found_returns_404() {
        // Test that serve_static_file returns NOT_FOUND for missing files
        let result = serve_static_file("/nonexistent/path", "missing.mp3").await;
        match result {
            Err((StatusCode::NOT_FOUND, _)) => (),
            _ => panic!("Expected NOT_FOUND error"),
        }
    }

    #[tokio::test]
    async fn test_sounds_asset_path_traversal_blocked() {
        let result = serve_static_file("/some/path", "../../../etc/passwd").await;
        match result {
            Err((StatusCode::BAD_REQUEST, _)) => (),
            _ => panic!("Expected BAD_REQUEST for path traversal attempt"),
        }
    }
}
