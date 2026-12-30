use super::super::super::HandlerCtx;
use super::apply::load_current_theme;
use super::{decode_base64, LogoDrafts, THEME_SAVE_LOCK};
use crate::db;
use crate::media_ai::MEDIA_UPLOAD_MAX_BYTES;
use chrono::Utc;
use image::{io::Reader as ImageReader, ImageFormat};
use lazy_static::lazy_static;
use razzoozle_protocol::constants;
use regex::Regex;
use socketioxide::extract::{Data, SocketRef};
use sqlx::PgPool;
use std::fs;
use std::io::Cursor;
use std::path::Path;
use std::sync::Arc;

lazy_static! {
    // Data URL pattern: data:<mime>;base64,<base64-data>
    static ref DATA_URL_REGEX: Regex = Regex::new(r"^data:([^;,]+);base64,(.+)$").unwrap();
}

const SOUND_SIZE_CAP: usize = 4 * 1024 * 1024; // 4 MB
const LOGO_SIZE_CAP: usize = 2_000_000;
const LOGO_MAX_EDGE: u32 = 4096;
const SOUND_MEDIA_DIR: &str = "config/media/sounds";
static SOUND_UPLOAD_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
/// Write failures on the audio path must not reuse the image upload key.
const AUDIO_UPLOAD_FAILED: &str = "errors:theme.audioUploadFailed";

/// Decode a data URL with required ;base64, marker and return MIME type + buffer
fn decode_data_url(
    data_url: &str,
    expected_mimes: &[&str],
    error_key: &str,
) -> Result<(String, Vec<u8>), String> {
    let caps = DATA_URL_REGEX
        .captures(data_url)
        .ok_or_else(|| error_key.to_string())?;

    let mime_type = caps
        .get(1)
        .map(|m| m.as_str())
        .ok_or_else(|| error_key.to_string())?;

    if !expected_mimes.contains(&mime_type) {
        return Err(error_key.to_string());
    }

    let data_part = caps
        .get(2)
        .map(|m| m.as_str())
        .ok_or_else(|| error_key.to_string())?;

    let buffer = decode_base64(data_part).map_err(|_| error_key.to_string())?;

    Ok((mime_type.to_string(), buffer))
}

/// Map MIME type to file extension for background images
fn extension_for_image_mime(mime: &str) -> &'static str {
    match mime {
        "image/png" => "png",
        "image/jpeg" => "jpg",
        "image/webp" => "webp",
        _ => "png",
    }
}

/// Save a background or logo draft with its own size cap and DB tracking.
/// An upload is only a draft. Its slot can still point to an older, published file.
async fn save_background_image(
    slot: &str,
    data_url: &str,
    db_pool: &Option<PgPool>,
    owner_id: Option<i64>,
    backgrounds_dir: &Path,
) -> Result<String, String> {
    let valid_slots = ["auth", "managerGame", "playerGame", "logo"];
    if !valid_slots.contains(&slot) {
        return Err("errors:theme.invalidSlot".to_string());
    }

    let (mime, buffer) = decode_data_url(
        data_url,
        &["image/png", "image/jpeg", "image/webp"],
        "errors:theme.invalidImage",
    )?;

    if slot == "logo" {
        if buffer.len() > LOGO_SIZE_CAP {
            return Err("errors:theme.logoTooLarge".to_string());
        }
        let invalid_image = || "errors:theme.invalidImage".to_string();
        let reader = ImageReader::new(Cursor::new(&buffer))
            .with_guessed_format()
            .map_err(|_| invalid_image())?;
        if !matches!(
            (mime.as_str(), reader.format()),
            ("image/png", Some(ImageFormat::Png))
                | ("image/jpeg", Some(ImageFormat::Jpeg))
                | ("image/webp", Some(ImageFormat::WebP))
        ) {
            return Err(invalid_image());
        }
        let (width, height) = reader.into_dimensions().map_err(|_| invalid_image())?;
        if width.max(height) > LOGO_MAX_EDGE {
            return Err("errors:theme.imageTooManyPixels".to_string());
        }
    } else if buffer.len() > MEDIA_UPLOAD_MAX_BYTES {
        return Err("errors:theme.imageTooLarge".to_string());
    }

    let slot_owned = slot.to_string();
    let buffer_clone = buffer.clone();
    let mime_clone = mime.clone();
    let output_dir = backgrounds_dir.to_path_buf();
    let (filename, size) = tokio::task::spawn_blocking(move || {
        let backgrounds_dir = output_dir.as_path();
        if !backgrounds_dir.exists() {
            fs::create_dir_all(backgrounds_dir)
                .map_err(|_| "errors:theme.uploadFailed".to_string())?;
        }

        let ext = extension_for_image_mime(&mime_clone);
        let filename = format!("{}-{}.{}", slot_owned, uuid::Uuid::new_v4(), ext);
        let filepath = backgrounds_dir.join(&filename);

        fs::write(&filepath, &buffer_clone).map_err(|_| "errors:theme.uploadFailed".to_string())?;

        Ok::<(String, i32), String>((filename, buffer_clone.len() as i32))
    })
    .await
    .map_err(|_| "errors:theme.uploadFailed".to_string())??;

    // Insert into DB with source="theme" and category="backgrounds"
    let url = format!("/media/backgrounds/{}", filename);
    if db_pool.is_none() {
        return Ok(url);
    }
    let asset_id = format!("backgrounds-{}", filename.replace(".", "-"));
    let uploaded_at = Utc::now();
    // Do not publish a draft that could not be restored from the database.
    if let Err(e) = db::insert_media_asset(
        db_pool,
        &asset_id,
        &filename,
        &url,
        size,
        "image",
        "backgrounds",
        "theme",
        None,
        None,
        uploaded_at,
        &buffer,
        owner_id,
    )
    .await
    {
        eprintln!(
            "Failed to persist background media asset {} to DB: {}",
            asset_id, e
        );
        let _ = fs::remove_file(backgrounds_dir.join(filename));
        return Err("errors:theme.uploadFailed".to_string());
    }

    Ok(url)
}

async fn replace_logo_draft(
    url: String,
    db_pool: &Option<PgPool>,
    backgrounds_dir: &Path,
    published_path: &Path,
    draft: &mut Option<Arc<str>>,
    drafts: &mut LogoDrafts,
) {
    let current: Arc<str> = Arc::from(url);
    let previous = draft.replace(current.clone());
    drafts.retain(|_, draft| draft.strong_count() > 0);
    drafts.insert(current.to_string(), Arc::downgrade(&current));
    if let (Some(previous), Some(pool)) = (previous, db_pool) {
        let in_published_theme = match fs::read_to_string(published_path) {
            Ok(theme) => serde_json::from_str::<serde_json::Value>(&theme).map_or(true, |theme| {
                !theme.is_object() || super::theme_uses_background(&theme, &previous)
            }),
            Err(e) => e.kind() != std::io::ErrorKind::NotFound,
        };
        if !in_published_theme && !super::game_may_use_background(&previous) {
            match db::delete_unreferenced_backgrounds(
                pool,
                &serde_json::json!({ "logo": previous.as_ref() }),
            )
            .await
            {
                Ok(files) => {
                    for name in files {
                        let _ = fs::remove_file(backgrounds_dir.join(name));
                    }
                }
                Err(e) => tracing::warn!("Could not clean up superseded logo: {e}"),
            }
        }
    }
}

/// Save sound file with 4 MB cap (blocking I/O wrapped in spawn_blocking) and DB tracking.
async fn save_sound_file(
    slot: &str,
    data_url: &str,
    db_pool: &Option<PgPool>,
    owner_id: Option<i64>,
    sounds_dir: &Path,
) -> Result<String, String> {
    let valid_slots = [
        "answersMusic",
        "answersSound",
        "podiumThree",
        "podiumSecond",
        "podiumFirst",
        "podiumSnearRoll",
        "results",
        "show",
        "boump",
        "tierBronze",
        "tierSilver",
        "tierGold",
        "tierDiamant",
    ];
    if !valid_slots.contains(&slot) {
        return Err("errors:theme.invalidSlot".to_string());
    }

    let (mime, buffer) = decode_data_url(
        data_url,
        &["audio/mpeg", "audio/wav", "audio/ogg", "audio/mp3"],
        "errors:theme.invalidAudio",
    )?;

    if buffer.len() > SOUND_SIZE_CAP {
        return Err("errors:theme.audioTooLarge".to_string());
    }

    let slot_owned = slot.to_string();
    let buffer_clone = buffer.clone();
    let output_dir = sounds_dir.to_path_buf();
    let filename = tokio::task::spawn_blocking(move || {
        fs::create_dir_all(&output_dir).map_err(|_| AUDIO_UPLOAD_FAILED.to_string())?;
        let ext = match mime.as_str() {
            "audio/mpeg" | "audio/mp3" => ".mp3",
            "audio/wav" => ".wav",
            "audio/ogg" => ".ogg",
            _ => ".mp3",
        };

        let filename = format!("{}-{}{}", slot_owned, uuid::Uuid::new_v4(), ext);
        let filepath = output_dir.join(&filename);
        if fs::write(&filepath, &buffer_clone).is_err() {
            let _ = fs::remove_file(filepath);
            return Err(AUDIO_UPLOAD_FAILED.to_string());
        }
        Ok(filename)
    })
    .await
    .map_err(|_| AUDIO_UPLOAD_FAILED.to_string())??;

    let url = format!("/media/sounds/{}", filename);
    if db_pool.is_none() {
        return Ok(url);
    }

    // Insert into DB with source="theme" and category="audio"
    let asset_id = format!("audio-{}", filename.replace(".", "-"));
    let uploaded_at = Utc::now();
    if let Err(e) = db::insert_media_asset(
        db_pool,
        &asset_id,
        &filename,
        &url,
        buffer.len() as i32,
        "audio",
        "audio",
        "theme",
        None,
        None,
        uploaded_at,
        &buffer,
        owner_id,
    )
    .await
    {
        eprintln!(
            "Failed to persist sound media asset {} to DB: {}",
            asset_id, e
        );
        let _ = fs::remove_file(sounds_dir.join(&filename));
        return Err(AUDIO_UPLOAD_FAILED.to_string());
    }

    Ok(url)
}

async fn remove_replaced_sounds(
    db_pool: &Option<PgPool>,
    sounds_dir: &Path,
    slot: &str,
    asset_ref: &str,
    me: Option<i64>,
) {
    let prefix = format!("{slot}-");
    let filename = asset_ref.rsplit('/').next().unwrap_or(asset_ref);
    let removed = if let Some(pool) = db_pool {
        match sqlx::query_scalar::<_, String>(
            "DELETE FROM media_assets WHERE filename LIKE $1 AND source = 'theme' \
             AND ($2::bigint IS NULL OR owner_id = $2) AND filename <> $3 RETURNING filename",
        )
        .bind(format!("{prefix}%"))
        .bind(me)
        .bind(filename)
        .fetch_all(pool)
        .await
        {
            Ok(removed) => Some(removed),
            Err(error) => {
                eprintln!("Failed to remove replaced sound assets: {error}");
                return;
            }
        }
    } else {
        None
    };

    if let Ok(entries) = fs::read_dir(sounds_dir) {
        for entry in entries.flatten() {
            let Ok(name) = entry.file_name().into_string() else {
                continue;
            };
            if name != filename
                && name.starts_with(&prefix)
                && removed.as_ref().is_none_or(|files| files.contains(&name))
            {
                let _ = fs::remove_file(entry.path());
            }
        }
    }
}

pub(super) fn register_upload_background(socket: &SocketRef, ctx: HandlerCtx) {
    // Only a replacement on the same editor connection proves a draft is superseded.
    let logo_draft = Arc::new(tokio::sync::Mutex::new(None));
    socket.on(constants::manager::UPLOAD_BACKGROUND, {
        let ctx = ctx.clone();

        move |socket: SocketRef, Data::<serde_json::Value>(payload)| {
            let ctx = ctx.clone();
            let logo_draft = logo_draft.clone();

            tokio::spawn(async move {
                let mut drafts = if payload["slot"] == "logo" {
                    Some(THEME_SAVE_LOCK.lock().await)
                } else {
                    None
                };
                let user = match ctx.require_admin().await {
                    Some(user) => user,
                    None => {
                        socket.emit(constants::manager::UNAUTHORIZED, "").ok();
                        return;
                    }
                };
                let slot = match payload.get("slot").and_then(|v| v.as_str()) {
                    Some(s) => s.to_string(),
                    None => {
                        socket
                            .emit(constants::manager::THEME_ERROR, "errors:theme.invalidSlot")
                            .ok();
                        return;
                    }
                };

                let data_url = match payload.get("dataUrl").and_then(|v| v.as_str()) {
                    Some(d) => d.to_string(),
                    None => {
                        socket
                            .emit(constants::manager::THEME_ERROR, "errors:theme.invalidImage")
                            .ok();
                        return;
                    }
                };

                let backgrounds_dir = Path::new("config/media/backgrounds");
                match save_background_image(
                    &slot,
                    &data_url,
                    &ctx.db_pool,
                    Some(user.user_id),
                    backgrounds_dir,
                )
                .await
                {
                    Ok(path) => {
                        let reply = socket.emit(
                            constants::manager::BACKGROUND_UPLOADED,
                            &serde_json::json!({ "slot": slot, "path": path }),
                        );
                        if let Some(drafts) = drafts.as_mut().filter(|_| reply.is_ok()) {
                            let mut draft = logo_draft.lock().await;
                            replace_logo_draft(
                                path,
                                &ctx.db_pool,
                                backgrounds_dir,
                                Path::new("config/theme/theme.json"),
                                &mut draft,
                                drafts,
                            )
                            .await;
                        }
                    }
                    Err(error) => {
                        socket.emit(constants::manager::THEME_ERROR, &error).ok();
                    }
                }
            });
        }
    });
}

pub(super) fn register_upload_sound(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::manager::UPLOAD_SOUND, {
        let ctx = ctx.clone();

        move |socket: SocketRef, Data::<serde_json::Value>(payload)| {
            let ctx = ctx.clone();

            tokio::spawn(async move {
                let user = match ctx.require_admin().await {
                    Some(user) => user,
                    None => {
                        socket.emit(constants::manager::UNAUTHORIZED, "").ok();
                        return;
                    }
                };
                let me = if user.role == "admin" {
                    None
                } else {
                    Some(user.user_id)
                };

                let slot = match payload.get("slot").and_then(|v| v.as_str()) {
                    Some(s) => s.to_string(),
                    None => {
                        socket
                            .emit(constants::manager::THEME_ERROR, "errors:theme.invalidSlot")
                            .ok();
                        return;
                    }
                };

                let data_url = match payload.get("dataUrl").and_then(|v| v.as_str()) {
                    Some(d) => d.to_string(),
                    None => {
                        socket
                            .emit(constants::manager::THEME_ERROR, "errors:theme.invalidAudio")
                            .ok();
                        return;
                    }
                };

                // Serialize sound replacement through publishing the updated theme.
                let _upload = SOUND_UPLOAD_LOCK.lock().await;
                let sounds_dir = Path::new(SOUND_MEDIA_DIR);
                let asset_ref = match save_sound_file(
                    &slot,
                    &data_url,
                    &ctx.db_pool,
                    Some(user.user_id),
                    sounds_dir,
                )
                .await
                {
                    Ok(ref_path) => ref_path,
                    Err(error) => {
                        socket.emit(constants::manager::THEME_ERROR, &error).ok();
                        return;
                    }
                };

                let _save = THEME_SAVE_LOCK.lock().await;
                let current_theme = match load_current_theme() {
                    Some(theme) => theme,
                    None => super::public::get_default_theme(),
                };

                // Snapshot theme revision BEFORE persisting new theme
                let revision_snapshot = tokio::task::spawn_blocking({
                    move || {
                        if let Some(cur) = load_current_theme() {
                            let ts = Utc::now().timestamp_millis();
                            let id = format!("rev-{}", ts);
                            let created_at =
                                Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
                            Some(serde_json::json!({
                                "id": id,
                                "createdAt": created_at,
                                "theme": cur
                            }))
                        } else {
                            None
                        }
                    }
                })
                .await
                .ok()
                .flatten();

                // Save revision to DB (if snapshot exists)
                if let Some(revision) = revision_snapshot {
                    let created_at = revision
                        .get("createdAt")
                        .and_then(|v| v.as_str())
                        .unwrap_or("1970-01-01T00:00:00Z");
                    if let Err(e) =
                        db::insert_theme_revision(&ctx.db_pool, &revision, created_at).await
                    {
                        eprintln!("upload_sound — revision save failed (non-fatal): {}", e);
                    }
                }

                let mut new_theme = current_theme.clone();
                if let Some(obj) = new_theme.as_object_mut() {
                    if !obj.contains_key("sounds") {
                        obj.insert("sounds".to_string(), serde_json::json!({}));
                    }
                    if let Some(sounds) = obj.get_mut("sounds").and_then(|s| s.as_object_mut()) {
                        sounds.insert(slot.clone(), serde_json::json!(asset_ref.clone()));
                    }
                }

                let theme_dir = Path::new("config/theme");
                if fs::create_dir_all(theme_dir).is_err() {
                    socket
                        .emit(constants::manager::THEME_ERROR, "errors:theme.saveFailed")
                        .ok();
                    return;
                }

                let theme_json = match serde_json::to_string_pretty(&new_theme) {
                    Ok(s) => s,
                    Err(_) => {
                        socket
                            .emit(constants::manager::THEME_ERROR, "errors:theme.saveFailed")
                            .ok();
                        return;
                    }
                };

                if fs::write(theme_dir.join("theme.json"), theme_json).is_err() {
                    socket
                        .emit(constants::manager::THEME_ERROR, "errors:theme.saveFailed")
                        .ok();
                    return;
                }

                let mirrored = if ctx.db_pool.is_some() {
                    db::upsert_theme(&ctx.db_pool, &new_theme).await
                } else {
                    Ok(())
                };
                if let Err(e) = mirrored {
                    eprintln!("upload_sound — DB mirror failed: {}", e);
                } else {
                    remove_replaced_sounds(&ctx.db_pool, sounds_dir, &slot, &asset_ref, me).await;
                }

                socket
                    .emit(
                        constants::manager::SOUND_UPLOADED,
                        &serde_json::json!({ "slot": slot, "assetRef": asset_ref }),
                    )
                    .ok();

                socket
                    .broadcast()
                    .emit(constants::manager::THEME, &new_theme)
                    .ok();
            });
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use base64::{engine::general_purpose::STANDARD, Engine as _};

    fn png(width: u32, height: u32) -> Vec<u8> {
        let mut bytes = std::io::Cursor::new(Vec::new());
        image::DynamicImage::new_rgb8(width, height)
            .write_to(&mut bytes, image::ImageFormat::Png)
            .unwrap();
        bytes.into_inner()
    }

    #[tokio::test]
    async fn logo_upload_rejects_wrong_format_oversize_and_5000_px() {
        let dir = tempfile::tempdir().unwrap();
        let wide = png(5000, 10);
        assert!(wide.len() < 2_000_000);
        for (mime, bytes, error) in [
            ("image/png", b"<svg/>".to_vec(), "errors:theme.invalidImage"),
            (
                "image/png",
                b"GIF89a\x01\0\x01\0".to_vec(),
                "errors:theme.invalidImage",
            ),
            ("image/png", vec![0; 2_000_001], "errors:theme.logoTooLarge"),
            ("image/png", wide, "errors:theme.imageTooManyPixels"),
            (
                "image/png",
                png(10, 5000),
                "errors:theme.imageTooManyPixels",
            ),
        ] {
            let data = format!("data:{mime};base64,{}", STANDARD.encode(bytes));
            assert_eq!(
                save_background_image("logo", &data, &None, None, dir.path())
                    .await
                    .unwrap_err(),
                error
            );
            assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 0);
        }

        let mut bytes = png(4096, 10);
        bytes.resize(2_000_000, 0);
        let data = format!("data:image/png;base64,{}", STANDARD.encode(&bytes));
        assert!(
            save_background_image("logo", &data, &None, None, dir.path())
                .await
                .is_ok()
        );
        bytes.push(0);
        let data = format!("data:image/png;base64,{}", STANDARD.encode(bytes));
        assert!(
            save_background_image("auth", &data, &None, None, dir.path())
                .await
                .is_ok()
        );
    }

    #[tokio::test]
    #[ignore = "requires disposable PostgreSQL"]
    async fn r94f_replacing_a_logo_reclaims_only_the_superseded_unreferenced_draft() {
        let pool = db::test_config_pg_pool().await;
        sqlx::raw_sql(
            "CREATE TEMP TABLE media_assets (LIKE public.media_assets INCLUDING DEFAULTS);
             CREATE TEMP TABLE themes (LIKE public.themes INCLUDING DEFAULTS);
             CREATE TEMP TABLE theme_revisions (LIKE public.theme_revisions INCLUDING DEFAULTS);",
        )
        .execute(&pool)
        .await
        .unwrap();
        let pool = Some(pool);
        let config = tempfile::tempdir().unwrap();
        let dir = config.path().join("media/backgrounds");
        let published = config.path().join("theme.json");
        let mut draft = None;
        let mut drafts = THEME_SAVE_LOCK.lock().await;
        let data = format!("data:image/png;base64,{}", STANDARD.encode(png(1, 1)));
        let upload = async |draft: &mut Option<Arc<str>>, drafts: &mut LogoDrafts| {
            let url = save_background_image("logo", &data, &pool, None, &dir)
                .await
                .unwrap();
            replace_logo_draft(url.clone(), &pool, &dir, &published, draft, drafts).await;
            url
        };
        let file = |url: &str| dir.join(url.trim_start_matches("/media/backgrounds/"));
        let saved = upload(&mut draft, &mut drafts).await;
        let saved_theme = serde_json::json!({ "logo": saved });
        sqlx::query("INSERT INTO themes (id, name, theme) VALUES ('quiz-design', 'Design', $1)")
            .bind(&saved_theme)
            .execute(pool.as_ref().unwrap())
            .await
            .unwrap();

        let disk_only = upload(&mut draft, &mut drafts).await;
        fs::write(
            &published,
            serde_json::json!({ "logo": disk_only }).to_string(),
        )
        .unwrap();
        let revision_logo = upload(&mut draft, &mut drafts).await;
        db::insert_theme_revision(
            &pool,
            &serde_json::json!({"id": "saved-revision", "theme": {"logo": revision_logo}}),
            "2026-01-01T00:00:00Z",
        )
        .await
        .unwrap();
        let old = upload(&mut draft, &mut drafts).await;
        let current = upload(&mut draft, &mut drafts).await;

        for kept in [&current, &saved, &disk_only, &revision_logo] {
            assert!(file(kept).exists(), "{kept}");
            assert!(super::super::validate_logo_file(
                &serde_json::json!({ "logo": kept }),
                &[config.path()]
            )
            .is_ok());
        }
        assert!(!file(&old).exists());
        assert_eq!(
            super::super::validate_logo_file(&serde_json::json!({ "logo": old }), &[config.path()]),
            Err("errors:theme.invalidLogo".to_string())
        );
        let urls: std::collections::HashSet<_> = db::get_media_for_hydrate(&pool)
            .await
            .into_iter()
            .map(|(url, _)| url)
            .collect();
        assert_eq!(urls, [current, saved, disk_only, revision_logo].into());
    }

    #[tokio::test]
    #[ignore = "requires disposable PostgreSQL"]
    async fn r93h_logo_draft_preserves_published_file_and_row() {
        let pool = db::test_config_pg_pool().await;
        sqlx::query("CREATE TEMP TABLE media_assets (LIKE public.media_assets INCLUDING DEFAULTS)")
            .execute(&pool)
            .await
            .unwrap();
        let pool = Some(pool);
        let dir = tempfile::tempdir().unwrap();
        let upload = |data| save_background_image("logo", data, &pool, Some(1), dir.path());
        let old_png = png(1, 1);
        let new_png = png(2, 1);
        let old_data = format!("data:image/png;base64,{}", STANDARD.encode(&old_png));
        let new_data = format!("data:image/png;base64,{}", STANDARD.encode(&new_png));
        let old = upload(&old_data).await.unwrap();
        let new = upload(&new_data).await.unwrap();
        let file = |url: &str| {
            dir.path()
                .join(url.trim_start_matches("/media/backgrounds/"))
        };
        assert_eq!(fs::read(file(&new)).unwrap(), new_png);
        assert_eq!(fs::read(file(&old)).unwrap(), old_png);
        assert_eq!(db::get_media_for_hydrate(&pool).await.len(), 2);

        let pool = pool.as_ref().unwrap();
        sqlx::query("CREATE TEMP TABLE themes (LIKE public.themes INCLUDING DEFAULTS)")
            .execute(pool)
            .await
            .unwrap();
        // A string in the title is not an image slot and must never nominate a draft for deletion.
        let revision = serde_json::json!({"theme": {"logo": old, "appTitle": new}});
        sqlx::query("INSERT INTO themes (id,theme) VALUES ('saved',$1)")
            .bind(&revision["theme"])
            .execute(pool)
            .await
            .unwrap();
        assert!(
            db::delete_unreferenced_backgrounds(pool, &revision["theme"])
                .await
                .unwrap()
                .is_empty()
        );
        sqlx::query("DELETE FROM themes WHERE id='saved'")
            .execute(pool)
            .await
            .unwrap();
        assert_eq!(
            db::delete_unreferenced_backgrounds(pool, &revision["theme"])
                .await
                .unwrap(),
            [old.trim_start_matches("/media/backgrounds/")]
        );
    }

    #[tokio::test]
    async fn unwritable_audio_file_reports_audio_upload_failure() {
        let dir = tempfile::tempdir().unwrap();
        let blocker = dir.path().join("not-a-directory");
        fs::write(&blocker, b"file").unwrap();

        let error = save_sound_file(
            "answersMusic",
            "data:audio/mpeg;base64,QQ==",
            &None,
            None,
            &blocker,
        )
        .await
        .expect_err("writing under a file path must fail");

        assert_eq!(error, "errors:theme.audioUploadFailed");
    }

    #[tokio::test]
    async fn replacing_sound_keeps_old_file_until_cleanup() {
        let dir = tempfile::tempdir().unwrap();
        let old = dir.path().join("answersMusic-old.mp3");
        fs::write(&old, b"old").unwrap();
        let asset = save_sound_file(
            "answersMusic",
            "data:audio/mpeg;base64,QQ==",
            &None,
            None,
            dir.path(),
        )
        .await
        .unwrap();
        let new = dir.path().join(asset.trim_start_matches("/media/sounds/"));
        assert_eq!(fs::read(&old).unwrap(), b"old");
        assert_eq!(fs::read(&new).unwrap(), b"A");

        remove_replaced_sounds(&None, dir.path(), "answersMusic", &asset, None).await;
        assert!(!old.exists());
        assert_eq!(fs::read(new).unwrap(), b"A");
    }

    #[tokio::test]
    #[ignore = "requires a PostgreSQL test database in TEST_DATABASE_URL"]
    async fn sound_replacement_preserves_old_asset_on_postgres_insert_failure() {
        let pool = db::test_config_pg_pool().await;
        sqlx::query(
            "CREATE TEMP TABLE media_assets (
                id text PRIMARY KEY, filename text, url text, size integer CHECK (size > 1),
                type text, category text, source text, width integer, height integer,
                uploaded_at timestamptz, data bytea, owner_id bigint
            )",
        )
        .execute(&pool)
        .await
        .unwrap();
        let dir = tempfile::tempdir().unwrap();
        let pool = Some(pool);
        let slot = "answersMusic";
        let keep = "data:audio/mpeg;base64,b2xk";
        let old = save_sound_file(slot, keep, &pool, Some(1), dir.path())
            .await
            .unwrap();
        let old_path = dir.path().join(old.trim_start_matches("/media/sounds/"));

        let result = save_sound_file(
            slot,
            "data:audio/mpeg;base64,QQ==",
            &pool,
            Some(1),
            dir.path(),
        )
        .await;
        assert_eq!(result.unwrap_err(), AUDIO_UPLOAD_FAILED);
        assert_eq!(fs::read(&old_path).unwrap(), b"old");
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
        let saved_urls = || {
            sqlx::query_scalar::<_, String>("SELECT url FROM media_assets ORDER BY url")
                .fetch_all(pool.as_ref().unwrap())
        };
        assert_eq!(saved_urls().await.unwrap(), vec![old]);

        let foreign = save_sound_file(slot, keep, &pool, Some(2), dir.path())
            .await
            .unwrap();
        let new = save_sound_file(slot, keep, &pool, Some(1), dir.path())
            .await
            .unwrap();
        remove_replaced_sounds(&pool, dir.path(), slot, &new, Some(1)).await;
        assert!(!old_path.exists());
        let mut expected = vec![foreign, new];
        expected.sort();
        assert_eq!(saved_urls().await.unwrap(), expected);
        for url in expected {
            assert!(dir
                .path()
                .join(url.trim_start_matches("/media/sounds/"))
                .exists());
        }
    }
}
