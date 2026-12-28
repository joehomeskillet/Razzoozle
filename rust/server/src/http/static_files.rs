use axum::{
    extract::{Path, Request},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
};
use std::fs;
use std::os::fd::AsRawFd;
use std::os::unix::fs::MetadataExt;
use std::path::{Path as StdPath, PathBuf};
use tokio::fs::File;
use tower_http::services::ServeFile;

use super::get_config_path;

/// Validate a file path component to prevent traversal attacks.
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

/// Resolve an existing file below `base_dir`, rejecting traversal and symlink escapes.
pub(super) async fn canonical_static_path(
    base_dir: &str,
    rel_path: &str,
) -> Result<PathBuf, (StatusCode, String)> {
    if rel_path.starts_with('/') {
        return Err((
            StatusCode::BAD_REQUEST,
            "Absolute paths not allowed".to_string(),
        ));
    }
    // Validate the relative path components
    for component in rel_path.split('/').filter(|c| !c.is_empty()) {
        safe_path_component(component).map_err(|e| (StatusCode::BAD_REQUEST, e))?;
    }

    let file_path = StdPath::new(base_dir).join(rel_path);

    // Move blocking FS operations off-thread
    let (canonical, base_canonical, is_file) = tokio::task::spawn_blocking({
        let base_dir = base_dir.to_string();
        move || {
            let canonical = file_path.canonicalize();
            let base_canonical = StdPath::new(&base_dir).canonicalize();
            let is_file = canonical.as_ref().is_ok_and(|path| path.is_file());
            (canonical, base_canonical, is_file)
        }
    })
    .await
    .map_err(|e| super::internal_error("Task join error", e))?;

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
    if !is_file {
        return Err((StatusCode::NOT_FOUND, "File not found".to_string()));
    }

    Ok(canonical)
}

pub(super) fn hide_symlink_escape(error: (StatusCode, String)) -> (StatusCode, String) {
    if error.0 == StatusCode::FORBIDDEN {
        (StatusCode::NOT_FOUND, "File not found".to_string())
    } else {
        error
    }
}

/// Stream a file with byte ranges and an ETag.
/// `path` must come from `canonical_static_path`.
pub(super) async fn serve_file(
    path: &StdPath,
    request: Request,
    cache_control: &'static str,
) -> Result<Response, (StatusCode, String)> {
    let file = File::open(path)
        .await
        .map_err(|_| (StatusCode::NOT_FOUND, "File not found".to_string()))?;
    serve_open_file(path, file, request, cache_control).await
}

/// Stream a file already opened from a canonical path.
pub(super) async fn serve_open_file(
    path: &StdPath,
    file: File,
    mut request: Request,
    cache_control: &'static str,
) -> Result<Response, (StatusCode, String)> {
    let etag = file_etag(&file)
        .await
        .map_err(|_| (StatusCode::NOT_FOUND, "File not found".to_string()))?;

    // ServeFile only compares dates, so the ETag headers are handled here.
    let headers = request.headers_mut();
    let mut unchanged = false;
    if headers.contains_key(header::IF_NONE_MATCH) {
        unchanged = headers
            .get_all(header::IF_NONE_MATCH)
            .iter()
            .filter_map(|value| value.to_str().ok())
            .flat_map(|value| value.split(','))
            .map(|tag| tag.trim().trim_start_matches("W/"))
            .any(|tag| tag == "*" || etag == tag);
        headers.remove(header::IF_MODIFIED_SINCE);
    }
    if headers.get(header::IF_RANGE).is_some_and(|tag| tag != etag) {
        headers.remove(header::RANGE);
    }

    let mut response = if unchanged {
        StatusCode::NOT_MODIFIED.into_response()
    } else {
        // Serve the open file, not the path: a replacement in between must not be sent
        // under the ETag of its predecessor.
        let open_file = format!("/dev/fd/{}", file.as_raw_fd());
        call_serve_file(ServeFile::new(open_file), path, request).await?
    };
    if response.status().is_success() || response.status() == StatusCode::NOT_MODIFIED {
        let headers = response.headers_mut();
        headers.insert(header::ETAG, etag);
        headers.insert(
            header::CACHE_CONTROL,
            HeaderValue::from_static(cache_control),
        );
    }
    Ok(response)
}

async fn file_etag(file: &File) -> std::io::Result<HeaderValue> {
    let metadata = file.metadata().await?;
    HeaderValue::from_str(&format!(
        "\"{:x}-{:x}-{:x}-{:x}\"",
        metadata.ino(),
        metadata.mtime(),
        metadata.mtime_nsec(),
        metadata.len(),
    ))
    .map_err(std::io::Error::other)
}

async fn call_serve_file(
    mut file: ServeFile,
    path: &StdPath,
    request: Request,
) -> Result<Response, (StatusCode, String)> {
    let mut response = file
        .try_call(request)
        .await
        .map_err(|_| (StatusCode::NOT_FOUND, "File not found".to_string()))?
        .into_response();
    if response.headers().contains_key(header::CONTENT_TYPE) {
        let extension = path.extension().and_then(|ext| ext.to_str()).unwrap_or("");
        response.headers_mut().insert(
            header::CONTENT_TYPE,
            HeaderValue::from_static(mime_type_for_ext(extension)),
        );
    }
    Ok(response)
}

/// Read the HTML shell with path-traversal protection
async fn serve_static_file(
    base_dir: &str,
    rel_path: &str,
) -> Result<(StatusCode, HeaderMap, Vec<u8>), (StatusCode, String)> {
    let canonical = canonical_static_path(base_dir, rel_path).await?;
    let body = tokio::task::spawn_blocking({
        let canonical = canonical.clone();
        move || fs::read(&canonical)
    })
    .await
    .map_err(|e| super::internal_error("Task join error", e))?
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

/// Get WEB_DIST path, with fallback for development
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
    for parent in cwd.ancestors().take(3) {
        let dist_path = parent.join("packages/web/dist");
        if dist_path.exists() {
            return dist_path.to_string_lossy().to_string();
        }
    }

    "/app/web".to_string()
}

/// Handle root `/` with SPA fallback
pub async fn handle_root() -> Result<impl IntoResponse, (StatusCode, String)> {
    serve_static_file(&get_web_dist_path(), "index.html")
        .await
        .map(|(status, mut headers, body)| {
            headers.insert(
                axum::http::header::CACHE_CONTROL,
                "no-cache".parse().unwrap(),
            );
            (status, headers, body)
        })
}

/// Handle SPA fallback for unknown routes
pub async fn handle_spa_fallback(request: Request) -> Result<Response, (StatusCode, String)> {
    // Extract path from URI and strip leading slash
    let path = request.uri().path().trim_start_matches('/');

    // Guard: never fallback paths starting with protected prefixes
    if path.starts_with("api/")
        || path.starts_with("socket.io/")
        || path.starts_with("r/")
        || path.starts_with("plugins/")
        || path.starts_with("metrics")
        || path.starts_with("health")
    {
        return Err((StatusCode::NOT_FOUND, "Not found".to_string()));
    }

    // Prefer real files under WEB_DIST (pwa-*.png, favicon, robots.txt, …).
    // Without this, SPA index.html is returned as text/html for every unknown
    // path — browsers then reject PWA icons as "not a valid image".
    if !path.is_empty() && !path.ends_with('/') && path.contains('.') && !path.contains("..") {
        if let Ok(file) = canonical_static_path(&get_web_dist_path(), path).await {
            // Root statics (icons, manifest siblings) should revalidate.
            return serve_file(&file, request, "public, max-age=86400").await;
        }
    }

    // SPA fallback: return index.html with no-cache
    serve_static_file(&get_web_dist_path(), "index.html")
        .await
        .map(|(status, mut headers, body)| {
            headers.insert(
                axum::http::header::CACHE_CONTROL,
                "no-cache".parse().unwrap(),
            );
            (status, headers, body).into_response()
        })
}

/// Handle /assets/* with immutable cache for hashed files
pub async fn handle_assets(Path(rel_path): Path<String>, request: Request) -> Response {
    serve_asset(&get_web_dist_path(), &rel_path, request).await
}

const IMMUTABLE: &str = "public, max-age=31536000, immutable";

async fn serve_asset(web_dist: &str, rel_path: &str, request: Request) -> Response {
    let full_path = format!("assets/{rel_path}");
    let extension = StdPath::new(rel_path)
        .extension()
        .and_then(|ext| ext.to_str());
    if !matches!(extension, Some("js" | "css" | "svg")) {
        return match canonical_static_path(web_dist, &full_path).await {
            Ok(path) => serve_file(&path, request, IMMUTABLE).await.into_response(),
            Err(error) => error.into_response(),
        };
    }

    let mut response = serve_precompressed_asset(web_dist, &full_path, request)
        .await
        .into_response();
    response
        .headers_mut()
        .append(header::VARY, HeaderValue::from_static("Accept-Encoding"));
    if response.status().is_success() {
        response
            .headers_mut()
            .insert(header::CACHE_CONTROL, HeaderValue::from_static(IMMUTABLE));
    }
    response
}

async fn serve_precompressed_asset(
    web_dist: &str,
    full_path: &str,
    request: Request,
) -> Result<Response, (StatusCode, String)> {
    let path = canonical_static_path(web_dist, full_path).await?;

    let mut file = ServeFile::new(&path);
    if request.headers().contains_key(header::ACCEPT_ENCODING) {
        // ServeFile follows sidecar symlinks independently of the original file.
        if is_regular_sidecar(&path, ".br").await {
            file = file.precompressed_br();
        }
        if is_regular_sidecar(&path, ".gz").await {
            file = file.precompressed_gzip();
        }
    }

    call_serve_file(file, &path, request).await
}

async fn is_regular_sidecar(path: &StdPath, suffix: &str) -> bool {
    let mut sidecar = path.as_os_str().to_os_string();
    sidecar.push(suffix);
    tokio::fs::symlink_metadata(sidecar)
        .await
        .is_ok_and(|metadata| metadata.is_file())
}

/// Handle specific SPA files: /sw.js, /registerSW.js, /manifest.webmanifest
pub async fn handle_spa_static(
    filename: &str,
    request: Request,
) -> Result<Response, (StatusCode, String)> {
    let path = canonical_static_path(&get_web_dist_path(), filename).await?;
    serve_file(&path, request, "no-cache").await
}

/// Handle /media/* (NEW in Rust — nginx served it before)
pub async fn handle_media_asset(
    Path(rel_path): Path<String>,
    request: Request,
) -> Result<Response, (StatusCode, String)> {
    let base_dir = format!("{}/media", get_config_path());

    let mut path = canonical_static_path(&base_dir, &rel_path).await;
    // Images of bundled templates come with the web build, like the bundled sounds:
    // the config directory is a volume that no update fills.
    for fallback in [
        "config/media".to_string(),
        format!("{}/media", get_web_dist_path()),
    ] {
        if matches!(path, Err((StatusCode::NOT_FOUND, _))) {
            path = canonical_static_path(&fallback, &rel_path).await;
        }
    }
    let path = path.map_err(hide_symlink_escape)?;
    serve_file(&path, request, "public, max-age=86400").await
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{body, routing::get, Router};
    use tower::ServiceExt;

    fn assets_router(web_dist: &StdPath) -> Router {
        let web_dist = web_dist.to_str().unwrap().to_owned();
        Router::new().route(
            "/assets/*path",
            get(
                move |Path(path): Path<String>, request: Request| async move {
                    serve_asset(&web_dist, &path, request).await
                },
            ),
        )
    }

    async fn asset_request(app: &Router, path: &str, encoding: Option<&str>) -> Response {
        let mut request = Request::builder().uri(path);
        if let Some(encoding) = encoding {
            request = request.header(header::ACCEPT_ENCODING, encoding);
        }
        app.clone()
            .oneshot(request.body(body::Body::empty()).unwrap())
            .await
            .unwrap()
    }

    #[tokio::test]
    async fn asset_encodings_and_identity_fallback() {
        let root = tempfile::tempdir_in(env!("CARGO_MANIFEST_DIR")).unwrap();
        let assets = root.path().join("assets");
        fs::create_dir(&assets).unwrap();
        fs::write(assets.join("game.css"), "identity").unwrap();
        fs::write(assets.join("game.css.br"), "brotli").unwrap();
        fs::write(assets.join("game.css.gz"), "gzip").unwrap();
        fs::write(assets.join("fallback.css"), "plain").unwrap();
        fs::write(assets.join("fallback.css.gz"), "fallback gzip").unwrap();
        let app = assets_router(root.path());

        for (file, accept, encoding, expected) in [
            ("game.css", Some("gzip, br"), Some("br"), "brotli"),
            ("game.css", Some("gzip"), Some("gzip"), "gzip"),
            ("game.css", None, None, "identity"),
            ("game.css", Some("br;q=0, gzip;q=0"), None, "identity"),
            ("fallback.css", Some("br"), None, "plain"),
            (
                "fallback.css",
                Some("br, gzip"),
                Some("gzip"),
                "fallback gzip",
            ),
        ] {
            let response = asset_request(&app, &format!("/assets/{file}"), accept).await;
            assert_eq!(response.status(), StatusCode::OK);
            assert_eq!(response.headers()[header::CONTENT_TYPE], "text/css");
            let actual_encoding = response
                .headers()
                .get(header::CONTENT_ENCODING)
                .map(|value| value.to_str().unwrap());
            assert_eq!(actual_encoding, encoding, "{file} {accept:?}");
            assert_eq!(response.headers()[header::VARY], "Accept-Encoding");
            assert_eq!(
                response.headers()[header::CACHE_CONTROL],
                "public, max-age=31536000, immutable"
            );
            assert_eq!(
                body::to_bytes(response.into_body(), 32).await.unwrap(),
                expected
            );
        }
    }

    #[tokio::test]
    async fn fonts_are_streamed_with_ranges_and_an_etag() {
        let root = tempfile::tempdir_in(env!("CARGO_MANIFEST_DIR")).unwrap();
        let assets = root.path().join("assets");
        fs::create_dir(&assets).unwrap();
        fs::write(assets.join("font.woff2"), "font data").unwrap();

        let response = assets_router(root.path())
            .oneshot(
                Request::builder()
                    .uri("/assets/font.woff2")
                    .header(header::RANGE, "bytes=0-3")
                    .body(body::Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::PARTIAL_CONTENT);
        assert_eq!(response.headers()[header::CONTENT_TYPE], "font/woff2");
        assert!(response.headers().contains_key(header::ETAG));
        assert_eq!(
            response.headers()[header::CACHE_CONTROL],
            "public, max-age=31536000, immutable"
        );
        assert_eq!(
            body::to_bytes(response.into_body(), 32).await.unwrap(),
            "font"
        );
    }

    #[tokio::test]
    async fn root_files_are_streamed_and_other_routes_get_the_shell() {
        let _guard = crate::state::tests::ConfigPathGuard::acquire().unwrap();
        let root = tempfile::tempdir_in(env!("CARGO_MANIFEST_DIR")).unwrap();
        fs::write(root.path().join("index.html"), "shell").unwrap();
        fs::write(root.path().join("icon.png"), "icon data").unwrap();
        fs::write(root.path().join("sw.js"), "worker").unwrap();
        let previous = std::env::var_os("WEB_DIST");
        std::env::set_var("WEB_DIST", root.path());

        let state = crate::http::tests_security_headers::make_test_app_state().await;
        let app = crate::http::router(state);
        let send = |uri: &'static str, name, value: HeaderValue| {
            let request = Request::builder()
                .uri(uri)
                .header(name, value)
                .body(body::Body::empty())
                .unwrap();
            app.clone().oneshot(request)
        };
        let range = HeaderValue::from_static("bytes=0-3");
        let mut responses = Vec::new();
        let mut revalidated = Vec::new();
        for uri in ["/icon.png", "/sw.js", "/join/1234", "/missing.png"] {
            let response = send(uri, header::RANGE, range.clone()).await.unwrap();
            let status = response.status();
            let cache = response.headers()[header::CACHE_CONTROL].clone();
            if let Some(etag) = response.headers().get(header::ETAG) {
                let unchanged = send(uri, header::IF_NONE_MATCH, etag.clone());
                revalidated.push((uri, unchanged.await.unwrap().status()));
            }
            let content = body::to_bytes(response.into_body(), 32).await.unwrap();
            responses.push((status, cache, content));
        }
        let shared = send("/r/shared-fixture", header::RANGE, range)
            .await
            .unwrap();
        match previous {
            Some(path) => std::env::set_var("WEB_DIST", path),
            None => std::env::remove_var("WEB_DIST"),
        }

        let files = [("public, max-age=86400", "icon"), ("no-cache", "work")];
        for ((status, cache, content), expected) in responses.iter().zip(files) {
            assert_eq!(*status, StatusCode::PARTIAL_CONTENT);
            assert_eq!(
                (cache.to_str().unwrap(), content.as_ref()),
                (expected.0, expected.1.as_bytes())
            );
        }
        assert_eq!(
            revalidated,
            [
                ("/icon.png", StatusCode::NOT_MODIFIED),
                ("/sw.js", StatusCode::NOT_MODIFIED)
            ]
        );
        for (status, cache, content) in &responses[2..] {
            assert_eq!(*status, StatusCode::OK);
            assert_eq!(cache, "no-cache");
            assert_eq!(content, "shell");
        }
        assert_eq!(shared.status(), StatusCode::OK);
        assert_eq!(shared.headers()[header::CACHE_CONTROL], "no-cache");
        assert_eq!(
            body::to_bytes(shared.into_body(), 32).await.unwrap(),
            "shell"
        );
    }

    #[tokio::test]
    async fn missing_assets_and_path_traversal_have_no_immutable_cache() {
        let root = tempfile::tempdir_in(env!("CARGO_MANIFEST_DIR")).unwrap();
        let assets = root.path().join("assets");
        fs::create_dir(&assets).unwrap();
        fs::create_dir(assets.join("directory.js")).unwrap();
        fs::write(assets.join("orphan.js.br"), "orphan").unwrap();
        let app = assets_router(root.path());

        for (path, expected_status) in [
            ("/assets/gone.js", StatusCode::NOT_FOUND),
            ("/assets/directory.js", StatusCode::NOT_FOUND),
            ("/assets/orphan.js", StatusCode::NOT_FOUND),
            ("/assets/%2e%2e/outside.js", StatusCode::BAD_REQUEST),
        ] {
            let response = asset_request(&app, path, Some("br")).await;
            assert_eq!(response.status(), expected_status, "{path}");
            assert!(!response.headers().contains_key(header::CACHE_CONTROL));
            assert!(!response.headers().contains_key(header::CONTENT_ENCODING));
        }
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn assets_never_follow_sidecar_symlinks_out_of_web_dist() {
        use std::os::unix::fs::symlink;

        let root = tempfile::tempdir_in(env!("CARGO_MANIFEST_DIR")).unwrap();
        let web_dist = root.path().join("dist");
        let assets = web_dist.join("assets");
        fs::create_dir_all(&assets).unwrap();
        let outside = root.path().join("outside.js");
        fs::write(&outside, "outside").unwrap();
        symlink(&outside, assets.join("link.js")).unwrap();
        symlink(&outside, assets.join("game.js.br")).unwrap();
        symlink(&outside, assets.join("game.js.gz")).unwrap();
        fs::write(assets.join("game.js"), "identity").unwrap();
        let app = assets_router(&web_dist);

        let response = asset_request(&app, "/assets/link.js", Some("br")).await;
        assert_eq!(response.status(), StatusCode::FORBIDDEN);
        assert!(!response.headers().contains_key(header::CACHE_CONTROL));

        let response = asset_request(&app, "/assets/game.js", Some("br, gzip")).await;
        assert_eq!(response.status(), StatusCode::OK);
        assert_eq!(
            response.headers()[header::CONTENT_TYPE],
            "application/javascript"
        );
        assert!(!response.headers().contains_key(header::CONTENT_ENCODING));
        assert_eq!(
            body::to_bytes(response.into_body(), 32).await.unwrap(),
            "identity"
        );
    }
}
