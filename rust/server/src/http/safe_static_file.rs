//! Safe static file serving with path-traversal protection.
//!
//! Provides core functions for serving static files with security checks:
//! - Path component validation (no traversal, null bytes, etc.)
//! - MIME type detection from file extensions
//! - Canonicalized path verification
//! - Async file reading on dedicated task pool

use axum::http::{HeaderMap, StatusCode};
use std::fs;
use std::path::Path as StdPath;

/// Validate a file path component to prevent traversal attacks.
///
/// Rejects:
/// - Empty strings, "." or ".."
/// - Absolute paths (starting with "/")
/// - Home-relative paths (starting with "~")
/// - Null bytes
/// - Backslashes
pub(crate) fn safe_path_component(component: &str) -> Result<(), String> {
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

/// Determine MIME type from file extension.
///
/// Returns a static MIME type string based on the file extension.
/// Unknown extensions default to "application/octet-stream".
pub(crate) fn mime_type_for_ext(ext: &str) -> &'static str {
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
        "avif" => "image/avif",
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
        "webmanifest" => "application/manifest+json",
        _ => "application/octet-stream",
    }
}

/// Serve a static file with path-traversal protection.
///
/// Returns (StatusCode, HeaderMap, body) on success, or error with (StatusCode, error_msg).
///
/// Security checks:
/// 1. Validates each path component to prevent traversal
/// 2. Canonicalizes the resolved path
/// 3. Ensures the canonical path is within the base directory
/// 4. Reads file content on a dedicated task pool
pub(crate) async fn serve_static_file(
    base_dir: &str,
    rel_path: &str,
) -> Result<(StatusCode, HeaderMap, Vec<u8>), (StatusCode, String)> {
    // Validate the relative path components
    for component in rel_path.split('/').filter(|c| !c.is_empty()) {
        safe_path_component(component).map_err(|e| (StatusCode::BAD_REQUEST, e))?;
    }

    let file_path = StdPath::new(base_dir).join(rel_path);

    // Move blocking FS operations off-thread
    let (canonical, base_canonical) = tokio::task::spawn_blocking({
        let base_dir = base_dir.to_string();
        move || {
            let canonical = file_path.canonicalize();
            let base_canonical = StdPath::new(&base_dir).canonicalize();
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

    let mut headers = HeaderMap::new();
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

/// Get WEB_DIST path, with fallback for development.
///
/// Tries in order:
/// 1. WEB_DIST environment variable (if set)
/// 2. /app/web (production path)
/// 3. packages/web/dist relative to project root (dev fallback)
/// 4. Defaults to /app/web
pub(crate) fn get_web_dist_path() -> String {
    if let Ok(web_dist) = std::env::var("WEB_DIST") {
        return web_dist;
    }

    // Prod fallback
    if StdPath::new("/app/web").exists() {
        return "/app/web".to_string();
    }

    // Dev fallback paths
    let cwd = std::env::current_dir().unwrap();
    if let Some(parent) = cwd.parent().and_then(|p| p.parent()) {
        let dist_path = parent.join("packages/web/dist");
        if dist_path.exists() {
            return dist_path.to_string_lossy().to_string();
        }
    }

    "/app/web".to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_safe_path_component_rejects_traversal() {
        assert!(safe_path_component("..").is_err());
        assert!(safe_path_component(".").is_err());
        assert!(safe_path_component("").is_err());
    }

    #[test]
    fn test_safe_path_component_rejects_absolute_paths() {
        assert!(safe_path_component("/etc").is_err());
        assert!(safe_path_component("~/etc").is_err());
    }

    #[test]
    fn test_safe_path_component_rejects_null_bytes() {
        assert!(safe_path_component("file\0name").is_err());
    }

    #[test]
    fn test_safe_path_component_accepts_valid_names() {
        assert!(safe_path_component("index.html").is_ok());
        assert!(safe_path_component("assets").is_ok());
        assert!(safe_path_component("file-name_123").is_ok());
    }

    #[test]
    fn test_mime_type_detection() {
        assert_eq!(mime_type_for_ext("html"), "text/html");
        assert_eq!(mime_type_for_ext("css"), "text/css");
        assert_eq!(mime_type_for_ext("js"), "application/javascript");
        assert_eq!(mime_type_for_ext("png"), "image/png");
        assert_eq!(mime_type_for_ext("unknown"), "application/octet-stream");
    }

    #[tokio::test]
    async fn test_serve_static_file_not_found() {
        let result = serve_static_file("/nonexistent/path", "missing.mp3").await;
        match result {
            Err((StatusCode::NOT_FOUND, _)) => (),
            _ => panic!("Expected NOT_FOUND error"),
        }
    }

    #[tokio::test]
    async fn test_serve_static_file_path_traversal_blocked() {
        let result = serve_static_file("/some/path", "../../../etc/passwd").await;
        match result {
            Err((StatusCode::BAD_REQUEST, _)) => (),
            _ => panic!("Expected BAD_REQUEST for path traversal attempt"),
        }
    }
}
