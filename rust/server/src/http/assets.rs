use axum::{
    extract::{Path, Request},
    http::StatusCode,
    response::Response,
};
use tokio::fs::File;

use super::get_config_path;
use super::static_files::{
    canonical_static_path, get_web_dist_path, hide_symlink_escape, serve_file, serve_open_file,
};
use crate::socket::manager::plugins_zip::PLUGIN_ASSET_EXT;
use crate::state::safe_asset_id;

pub async fn handle_theme_asset(
    Path(rel_path): Path<String>,
    request: Request,
) -> Result<Response, (StatusCode, String)> {
    let base_dir = format!("{}/theme", get_config_path());
    let path = canonical_static_path(&base_dir, &rel_path).await?;
    // theme.json must not be cached; other theme assets get 1-day cache
    let cache_control = if rel_path == "theme.json" || rel_path.ends_with("/theme.json") {
        "no-store"
    } else {
        "public, max-age=86400"
    };
    serve_file(&path, request, cache_control).await
}

pub async fn handle_plugin_asset(
    Path((plugin_id, rel_path)): Path<(String, String)>,
    request: Request,
) -> Result<Response, (StatusCode, String)> {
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
    let path = canonical_static_path(&base_dir, &rel_path).await?;
    // Plugin updates overwrite files under the same URL, so never cache without asking.
    serve_file(&path, request, "no-cache").await
}

pub async fn handle_sounds_asset(
    Path(rel_path): Path<String>,
    request: Request,
) -> Result<Response, (StatusCode, String)> {
    // Try multiple sound directories in order:
    // 1. {CONFIG_PATH}/sounds (theme overrides)
    // 2. {CONFIG_PATH}/media/sounds (real config location)
    // 3. {WEB_DIST}/sounds (bundled sounds)
    // 4. cwd.parent().parent()/packages/web/public/sounds (dev fallback)

    let cache_control = "public, max-age=86400";
    let bases = [
        format!("{}/sounds", get_config_path()),
        format!("{}/media/sounds", get_config_path()),
        format!("{}/sounds", get_web_dist_path()),
    ];

    for base_dir in bases {
        let path = match canonical_static_path(&base_dir, &rel_path).await {
            Err((StatusCode::NOT_FOUND, _)) => continue,
            result => result.map_err(hide_symlink_escape)?,
        };
        if let Ok(file) = File::open(&path).await {
            return serve_open_file(&path, file, request, cache_control).await;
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

    let path = canonical_static_path(&web_base, &rel_path)
        .await
        .map_err(hide_symlink_escape)?;
    serve_file(&path, request, cache_control).await
}

#[cfg(test)]
mod tests {
    use super::super::static_files::handle_media_asset;
    use super::*;
    use crate::state::tests::ConfigPathGuard;
    use axum::{
        body::{to_bytes, Body},
        http::{header, HeaderName},
        response::Response,
        routing::get,
        Router,
    };
    use std::fs;
    use tower::ServiceExt;

    fn asset_router() -> Router {
        Router::new()
            .route("/theme/*path", get(handle_theme_asset))
            .route("/plugins/:id/*path", get(handle_plugin_asset))
            .route("/sounds/*path", get(handle_sounds_asset))
            .route("/media/*path", get(handle_media_asset))
    }

    async fn send(method: &str, uri: &str, headers: &[(HeaderName, &str)]) -> Response {
        let mut request = axum::http::Request::builder().method(method).uri(uri);
        for (name, value) in headers {
            request = request.header(name, *value);
        }
        asset_router()
            .oneshot(request.body(Body::empty()).unwrap())
            .await
            .unwrap()
    }

    async fn body_of(response: Response) -> Vec<u8> {
        to_bytes(response.into_body(), 4096).await.unwrap().to_vec()
    }

    fn write_config_file(rel_path: &str, content: &[u8]) {
        let path = std::path::Path::new(&get_config_path()).join(rel_path);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, content).unwrap();
    }

    #[tokio::test]
    async fn theme_rejects_absolute_paths_before_file_lookup() {
        let _guard = ConfigPathGuard::acquire().unwrap();
        write_config_file("theme/logo.webp", b"logo");
        write_config_file("outside.webp", b"outside the theme directory");
        let config = get_config_path();
        assert_eq!(
            send("GET", "/theme/%2Fetc%2Fpasswd", &[]).await.status(),
            StatusCode::BAD_REQUEST
        );
        for file in ["outside.webp", "missing.webp"] {
            let path = format!("{config}/{file}");
            for uri in [
                format!("/theme/{path}"),
                format!("/theme/{}", path.replace('/', "%2F")),
            ] {
                assert_eq!(
                    send("GET", &uri, &[]).await.status(),
                    StatusCode::BAD_REQUEST
                );
            }
        }
    }

    /// iOS Safari only plays audio and video from servers that answer byte ranges.
    #[tokio::test]
    async fn media_and_sounds_answer_ranges_and_revalidation() {
        let _guard = ConfigPathGuard::acquire().unwrap();
        let content: Vec<u8> = (0..200).collect();
        write_config_file("media/clip.mp4", &content);
        write_config_file("media/sounds/theme.mp3", &content);

        for (uri, mime) in [
            ("/media/clip.mp4", "video/mp4"),
            ("/sounds/theme.mp3", "audio/mpeg"),
        ] {
            let full = send("GET", uri, &[]).await;
            assert_eq!(full.status(), StatusCode::OK, "{uri}");
            assert_eq!(full.headers()[header::CONTENT_TYPE], mime);
            assert_eq!(full.headers()[header::CONTENT_LENGTH], "200");
            assert_eq!(
                full.headers()[header::CACHE_CONTROL],
                "public, max-age=86400"
            );
            let etag = full.headers()[header::ETAG].to_str().unwrap().to_owned();
            assert_eq!(body_of(full).await, content);

            let part = send("GET", uri, &[(header::RANGE, "bytes=0-63")]).await;
            assert_eq!(part.status(), StatusCode::PARTIAL_CONTENT, "{uri}");
            assert_eq!(part.headers()[header::CONTENT_RANGE], "bytes 0-63/200");
            assert_eq!(part.headers()[header::CONTENT_TYPE], mime);
            assert_eq!(part.headers()[header::ETAG], etag.as_str());
            assert_eq!(body_of(part).await, content[..64]);

            let head = send("HEAD", uri, &[]).await;
            assert_eq!(head.status(), StatusCode::OK);
            assert_eq!(head.headers()[header::CONTENT_LENGTH], "200");
            assert!(body_of(head).await.is_empty());

            for known in [etag.clone(), format!("\"other\", W/{etag}")] {
                let unchanged = send("GET", uri, &[(header::IF_NONE_MATCH, &known)]).await;
                assert_eq!(unchanged.status(), StatusCode::NOT_MODIFIED, "{uri}");
                assert_eq!(unchanged.headers()[header::ETAG], etag.as_str());
                assert!(body_of(unchanged).await.is_empty());
            }
        }
    }

    /// A replaced file may carry an older date than the cached one. The ETag decides, and a
    /// resumed download must not mix old and new bytes.
    #[tokio::test]
    async fn changed_file_is_sent_in_full_despite_an_older_date() {
        let _guard = ConfigPathGuard::acquire().unwrap();
        write_config_file("media/clip.mp3", b"new content");

        let changed = send(
            "GET",
            "/media/clip.mp3",
            &[
                (header::IF_NONE_MATCH, "\"old\""),
                (header::IF_MODIFIED_SINCE, "Fri, 01 Jan 2100 00:00:00 GMT"),
            ],
        )
        .await;
        assert_eq!(changed.status(), StatusCode::OK);
        let etag = changed.headers()[header::ETAG].to_str().unwrap().to_owned();

        for (if_range, status, expected) in [
            ("\"old\"", StatusCode::OK, "new content"),
            (etag.as_str(), StatusCode::PARTIAL_CONTENT, "content"),
        ] {
            let resumed = send(
                "GET",
                "/media/clip.mp3",
                &[(header::RANGE, "bytes=4-"), (header::IF_RANGE, if_range)],
            )
            .await;
            assert_eq!(resumed.status(), status);
            assert_eq!(body_of(resumed).await, expected.as_bytes());
        }
    }

    #[tokio::test]
    async fn equal_size_plugin_replacement_with_same_mtime_gets_a_new_etag() {
        let guard = ConfigPathGuard::acquire().unwrap();
        let uri = "/plugins/demo/ui.js";
        write_config_file("plugins/demo/ui.js", b"old");
        write_config_file("plugins/demo/next.js", b"new");
        let plugin = std::path::Path::new(&get_config_path()).join("plugins/demo");
        let current = plugin.join("ui.js");
        let replacement = plugin.join("next.js");
        let modified = fs::metadata(&current).unwrap().modified().unwrap();
        fs::File::open(&replacement)
            .unwrap()
            .set_times(fs::FileTimes::new().set_modified(modified))
            .unwrap();
        assert_eq!(
            fs::metadata(&replacement).unwrap().modified().unwrap(),
            modified
        );

        let original = send("GET", uri, &[]).await;
        let etag = original.headers()[header::ETAG].to_str().unwrap();
        fs::rename(replacement, current).unwrap();
        let updated = send("GET", uri, &[(header::IF_NONE_MATCH, etag)]).await;
        drop(guard);

        assert_eq!(updated.status(), StatusCode::OK);
        assert_ne!(updated.headers()[header::ETAG], etag);
        assert_eq!(body_of(updated).await, b"new");
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn fallback_sound_is_served_when_override_cannot_be_opened() {
        use std::os::unix::fs::PermissionsExt;

        let guard = ConfigPathGuard::acquire().unwrap();
        write_config_file("sounds/theme.mp3", b"override");
        write_config_file("media/sounds/theme.mp3", b"fallback");
        let override_path = std::path::Path::new(&get_config_path()).join("sounds/theme.mp3");
        fs::set_permissions(&override_path, fs::Permissions::from_mode(0o000)).unwrap();
        // Privileged runners can bypass mode bits and still serve the override.
        let expected = if fs::File::open(override_path).is_ok() {
            b"override"
        } else {
            b"fallback"
        };
        let response = send("GET", "/sounds/theme.mp3", &[]).await;
        drop(guard);

        assert_eq!(response.status(), StatusCode::OK);
        assert_eq!(body_of(response).await, expected);
    }

    /// The ETag ends with the file length, so it must match the body even while the file is
    /// being replaced.
    #[tokio::test(flavor = "multi_thread")]
    async fn etag_and_content_belong_to_the_same_file_version() {
        let _guard = ConfigPathGuard::acquire().unwrap();
        write_config_file("media/clip.mp3", b"first");
        let media = std::path::Path::new(&get_config_path()).join("media");
        let done = std::sync::atomic::AtomicBool::new(false);
        let mut mismatches = Vec::new();

        std::thread::scope(|scope| {
            scope.spawn(|| {
                for length in (1..=200).cycle().take(2000) {
                    if done.load(std::sync::atomic::Ordering::Relaxed) {
                        break;
                    }
                    fs::write(media.join("next.tmp"), vec![b'x'; length]).unwrap();
                    fs::rename(media.join("next.tmp"), media.join("clip.mp3")).unwrap();
                }
            });
            tokio::task::block_in_place(|| {
                tokio::runtime::Handle::current().block_on(async {
                    for _ in 0..500 {
                        let response = send("GET", "/media/clip.mp3", &[]).await;
                        let status = response.status();
                        let etag = response.headers().get(header::ETAG).cloned();
                        let length = body_of(response).await.len();
                        let matches = etag.as_ref().is_some_and(|etag| {
                            etag.to_str().unwrap().ends_with(&format!("-{length:x}\""))
                        });
                        if status != StatusCode::OK || !matches {
                            mismatches.push((status, etag, length));
                        }
                    }
                });
            });
            done.store(true, std::sync::atomic::Ordering::Relaxed);
        });
        assert!(
            mismatches.is_empty(),
            "{} mismatches, first: {:?}",
            mismatches.len(),
            mismatches[0]
        );
    }

    #[tokio::test]
    async fn theme_and_plugin_files_keep_their_cache_rules() {
        let _guard = ConfigPathGuard::acquire().unwrap();
        write_config_file("theme/theme.json", b"{}");
        write_config_file("theme/logo.webp", b"logo");
        write_config_file("plugins/demo/ui.js", b"ui");
        write_config_file("plugins/demo/plugin.json", b"{}");

        for (uri, cache_control) in [
            ("/theme/theme.json", "no-store"),
            ("/theme/logo.webp", "public, max-age=86400"),
            // Plugin updates overwrite ui.js under the same URL.
            ("/plugins/demo/ui.js", "no-cache"),
        ] {
            let response = send("GET", uri, &[]).await;
            assert_eq!(response.status(), StatusCode::OK, "{uri}");
            assert_eq!(response.headers()[header::CACHE_CONTROL], cache_control);
        }
        let hidden = send("GET", "/plugins/demo/plugin.json", &[]).await;
        assert_eq!(hidden.status(), StatusCode::NOT_FOUND);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn missing_files_and_path_escapes_stay_uncached_errors() {
        let _guard = ConfigPathGuard::acquire().unwrap();
        write_config_file("secret.mp3", b"secret");
        write_config_file("media/directory.mp3/file.txt", b"file");
        write_config_file("sounds/file.txt", b"file");
        write_config_file("media/sounds/link.mp3", b"fallback");
        let config = get_config_path();
        for dir in ["media", "sounds"] {
            std::os::unix::fs::symlink(
                format!("{config}/secret.mp3"),
                format!("{config}/{dir}/link.mp3"),
            )
            .unwrap();
        }

        for (uri, status) in [
            ("/media/missing.mp3", StatusCode::NOT_FOUND),
            ("/media/directory.mp3", StatusCode::NOT_FOUND),
            ("/media/%2e%2e/secret.mp3", StatusCode::BAD_REQUEST),
            ("/media/link.mp3", StatusCode::NOT_FOUND),
            ("/sounds/missing.mp3", StatusCode::NOT_FOUND),
            ("/sounds/%2e%2e/secret.mp3", StatusCode::BAD_REQUEST),
            ("/sounds/link.mp3", StatusCode::NOT_FOUND),
        ] {
            let response = send("GET", uri, &[(header::RANGE, "bytes=0-1")]).await;
            assert_eq!(response.status(), status, "{uri}");
            assert!(!response.headers().contains_key(header::CACHE_CONTROL));
        }
    }
}
