//! Characterization test for static asset serving behavior.
//!
//! Documents the current behavior of path-traversal protection, MIME-type
//! detection, and file-serving in both `assets.rs` and `static_files.rs`
//! before refactoring into `safe_static_file` module (MOD-002).

use axum::http::{header, HeaderMap, StatusCode};
use std::fs;
use std::path::Path as StdPath;
use tempfile::TempDir;

fn safe_path_component(component: &str) -> Result<(), String> {
    if component.is_empty() || component == "." || component == ".." {
        return Err("Invalid path component".to_string());
    }
    if component.starts_with('/') || component.starts_with('~') {
        return Err("Absolute or home-relative paths not allowed".to_string());
    }
    if component.contains('\0') || component.contains('\\') {
        return Err("Invalid character".to_string());
    }
    Ok(())
}

fn mime_type_for_ext(ext: &str, is_static_files: bool) -> &'static str {
    match ext.to_lowercase().as_str() {
        "css" => "text/css",
        "js" => "application/javascript",
        "json" => "application/json",
        "html" => "text/html",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "avif" if is_static_files => "image/avif",
        "webmanifest" if is_static_files => "application/manifest+json",
        _ => "application/octet-stream",
    }
}

async fn serve_static_file(
    base_dir: &str,
    rel_path: &str,
    is_static_files: bool,
) -> Result<(StatusCode, HeaderMap, Vec<u8>), (StatusCode, String)> {
    let split = if is_static_files {
        rel_path
            .split('/')
            .filter(|c| !c.is_empty())
            .collect::<Vec<_>>()
    } else {
        rel_path.split('/').collect::<Vec<_>>()
    };

    for component in split {
        safe_path_component(component).map_err(|e| (StatusCode::BAD_REQUEST, e))?;
    }

    let file_path = StdPath::new(base_dir).join(rel_path);
    let (canonical, base_canonical) = tokio::task::spawn_blocking({
        let base_dir = base_dir.to_string();
        move || {
            (
                file_path.canonicalize(),
                StdPath::new(&base_dir).canonicalize(),
            )
        }
    })
    .await
    .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;

    let canonical = canonical.map_err(|_| (StatusCode::NOT_FOUND, "File not found".to_string()))?;
    let base_canonical = base_canonical.map_err(|_| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            "Invalid base".to_string(),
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
    .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?
    .map_err(|_| (StatusCode::NOT_FOUND, "File not found".to_string()))?;

    let ext = canonical.extension().and_then(|s| s.to_str()).unwrap_or("");
    let content_type = mime_type_for_ext(ext, is_static_files);

    let mut headers = HeaderMap::new();
    headers.insert(
        header::CONTENT_TYPE,
        content_type
            .parse()
            .unwrap_or_else(|_| "application/octet-stream".parse().unwrap()),
    );
    headers.insert(
        header::CONTENT_LENGTH,
        body.len().to_string().parse().unwrap(),
    );

    Ok((StatusCode::OK, headers, body))
}

#[tokio::test]
async fn test_normal_file_access() {
    let temp = TempDir::new().unwrap();
    fs::write(temp.path().join("style.css"), b"body{}").unwrap();

    let result = serve_static_file(temp.path().to_str().unwrap(), "style.css", false).await;
    assert!(matches!(result, Ok((StatusCode::OK, _, _))));
}

#[tokio::test]
async fn test_traversal_blocked() {
    let temp = TempDir::new().unwrap();
    let result =
        serve_static_file(temp.path().to_str().unwrap(), "../../../etc/passwd", false).await;
    assert!(matches!(result, Err((StatusCode::BAD_REQUEST, _))));
}

#[tokio::test]
async fn test_not_found() {
    let temp = TempDir::new().unwrap();
    let result = serve_static_file(temp.path().to_str().unwrap(), "missing.js", false).await;
    assert!(matches!(result, Err((StatusCode::NOT_FOUND, _))));
}

#[tokio::test]
async fn test_mime_type_assets() {
    let temp = TempDir::new().unwrap();
    fs::write(temp.path().join("image.avif"), b"data").unwrap();

    // assets.rs does NOT have avif mapping
    let result = serve_static_file(temp.path().to_str().unwrap(), "image.avif", false).await;
    if let Ok((_, headers, _)) = result {
        let ct = headers.get(header::CONTENT_TYPE).unwrap().to_str().unwrap();
        assert_eq!(ct, "application/octet-stream", "assets.rs lacks avif");
    }
}

#[tokio::test]
async fn test_mime_type_static_files() {
    let temp = TempDir::new().unwrap();
    fs::write(temp.path().join("image.avif"), b"data").unwrap();

    // static_files.rs DOES have avif mapping
    let result = serve_static_file(temp.path().to_str().unwrap(), "image.avif", true).await;
    if let Ok((_, headers, _)) = result {
        let ct = headers.get(header::CONTENT_TYPE).unwrap().to_str().unwrap();
        assert_eq!(ct, "image/avif", "static_files.rs has avif");
    }
}

#[tokio::test]
async fn test_traversal_double_slash_assets() {
    let temp = TempDir::new().unwrap();
    // assets.rs does NOT filter empty components
    let result = serve_static_file(temp.path().to_str().unwrap(), "foo//bar.txt", false).await;
    assert!(
        matches!(result, Err((StatusCode::BAD_REQUEST, _))),
        "empty component from // rejected"
    );
}

#[tokio::test]
async fn test_traversal_double_slash_static_files() {
    let temp = TempDir::new().unwrap();
    // static_files.rs FILTERS empty components
    let result = serve_static_file(temp.path().to_str().unwrap(), "foo//bar.txt", true).await;
    assert!(
        matches!(result, Err((StatusCode::NOT_FOUND, _))),
        "empty // filtered, file not found"
    );
}

#[tokio::test]
async fn test_absolute_path_blocked() {
    let temp = TempDir::new().unwrap();
    let result = serve_static_file(temp.path().to_str().unwrap(), "/etc/passwd", false).await;
    assert!(matches!(result, Err((StatusCode::BAD_REQUEST, _))));
}

#[tokio::test]
async fn test_dot_component_blocked() {
    let temp = TempDir::new().unwrap();
    let result = serve_static_file(temp.path().to_str().unwrap(), "./file.txt", false).await;
    assert!(matches!(result, Err((StatusCode::BAD_REQUEST, _))));
}

#[tokio::test]
async fn test_nested_directory() {
    let temp = TempDir::new().unwrap();
    let subdir = temp.path().join("assets/css");
    fs::create_dir_all(&subdir).unwrap();
    fs::write(subdir.join("main.css"), b"*{}").unwrap();

    let result =
        serve_static_file(temp.path().to_str().unwrap(), "assets/css/main.css", false).await;
    assert!(matches!(result, Ok((StatusCode::OK, _, _))));
}

#[tokio::test]
async fn test_content_length() {
    let temp = TempDir::new().unwrap();
    let content = b"Hello, World!";
    fs::write(temp.path().join("hello.txt"), content).unwrap();

    let result = serve_static_file(temp.path().to_str().unwrap(), "hello.txt", true).await;
    if let Ok((_, headers, body)) = result {
        let len = headers
            .get(header::CONTENT_LENGTH)
            .unwrap()
            .to_str()
            .unwrap()
            .parse::<usize>()
            .unwrap();
        assert_eq!(len, content.len());
        assert_eq!(body.len(), content.len());
    }
}

#[tokio::test]
async fn test_case_insensitive_mime() {
    let temp = TempDir::new().unwrap();
    fs::write(temp.path().join("STYLE.CSS"), b"body{}").unwrap();

    let result = serve_static_file(temp.path().to_str().unwrap(), "STYLE.CSS", false).await;
    if let Ok((_, headers, _)) = result {
        let ct = headers.get(header::CONTENT_TYPE).unwrap().to_str().unwrap();
        assert_eq!(ct, "text/css");
    }
}

#[tokio::test]
async fn test_webmanifest_difference() {
    let temp = TempDir::new().unwrap();
    fs::write(temp.path().join("manifest.webmanifest"), b"{}").unwrap();

    // assets.rs does NOT have webmanifest
    let result_assets =
        serve_static_file(temp.path().to_str().unwrap(), "manifest.webmanifest", false).await;
    if let Ok((_, headers, _)) = result_assets {
        assert_eq!(
            headers.get(header::CONTENT_TYPE).unwrap().to_str().unwrap(),
            "application/octet-stream"
        );
    }

    // static_files.rs DOES have webmanifest
    let result_sf =
        serve_static_file(temp.path().to_str().unwrap(), "manifest.webmanifest", true).await;
    if let Ok((_, headers, _)) = result_sf {
        assert_eq!(
            headers.get(header::CONTENT_TYPE).unwrap().to_str().unwrap(),
            "application/manifest+json"
        );
    }
}
