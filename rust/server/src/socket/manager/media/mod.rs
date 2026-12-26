//! MANAGER.MEDIA — media library handlers

use super::HandlerCtx;
use crate::db;
use crate::state::safe_asset_id;
use chrono::Utc;
use image::codecs::webp::WebPEncoder;
use image::io::Reader as ImageReader;
use image::{ColorType, DynamicImage};
use razzoozle_protocol::constants;
use socketioxide::adapter::LocalAdapter;
use socketioxide::extract::{AckSender, SocketRef, TryData};
use socketioxide::handler::{FromMessageParts, Value};
use socketioxide::socket::Socket;
use std::convert::Infallible;
use std::io::Cursor;
use std::sync::Arc;
use tokio::sync::Mutex;
use uuid::Uuid;

mod files;
mod validate;

// Keep the event replies for the editor, which sends no acknowledgement ID.
struct MediaAck(Option<AckSender>);

impl FromMessageParts<LocalAdapter> for MediaAck {
    type Error = Infallible;

    fn from_message_parts(
        socket: &Arc<Socket<LocalAdapter>>,
        value: &mut Value,
        ack_id: &Option<i64>,
    ) -> Result<Self, Self::Error> {
        Ok(Self(if ack_id.is_some() {
            Some(AckSender::from_message_parts(socket, value, ack_id)?)
        } else {
            None
        }))
    }
}

fn send_media_error(socket: &SocketRef, ack: Option<AckSender>, error: &str) {
    let unauthorized = error == "errors:class.unauthorized";
    if let Some(ack) = ack {
        ack.send(error).ok();
    } else if !unauthorized {
        socket.emit(constants::media::ERROR, error).ok();
    }
    if unauthorized {
        socket.emit(constants::manager::UNAUTHORIZED, &()).ok();
    }
}

/// Long edge of a stored upload. Generated images keep their own size.
const UPLOAD_MAX_EDGE: u32 = 1600;

/// Transcode raw image bytes (PNG/JPEG/WebP) to WebP. Returns (webp_bytes, width, height).
/// Never panics — all decode/encode failures become `Err(String)`.
pub fn to_webp(bytes: &[u8]) -> Result<(Vec<u8>, u32, u32), String> {
    encode_webp(decode_image(bytes)?)
}

/// Like [`to_webp`], for uploads: larger images shrink to `UPLOAD_MAX_EDGE`.
pub fn upload_to_webp(bytes: &[u8]) -> Result<(Vec<u8>, u32, u32), String> {
    let img = decode_image(bytes)?;
    encode_webp(if img.width().max(img.height()) > UPLOAD_MAX_EDGE {
        img.thumbnail(UPLOAD_MAX_EDGE, UPLOAD_MAX_EDGE)
    } else {
        img
    })
}

fn decode_image(bytes: &[u8]) -> Result<DynamicImage, String> {
    // Decode image (PNG/JPEG/WebP only, enforced by Cargo.toml feature allowlist).
    // This will fail on formats outside the allowlist due to missing decoders.
    let mut reader = ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .map_err(|_| "errors:media.invalidDataUrl".to_string())?;

    // Enforce decode limits BEFORE decoding: the decoder rejects an oversized/
    // decompression-bomb image DURING decode, before the full pixel buffer is
    // allocated. A post-decode dimension check is too late — the OOM already happened.
    let mut limits = image::io::Limits::default();
    limits.max_image_width = Some(4096);
    limits.max_image_height = Some(4096);
    limits.max_alloc = Some(64 * 1024 * 1024);
    reader.limits(limits);

    reader
        .decode()
        .map_err(|_| "errors:media.invalidDataUrl".to_string())
}

/// Lossless: lossy WebP needs the `webp` crate, a dependency we do not have.
fn encode_webp(img: DynamicImage) -> Result<(Vec<u8>, u32, u32), String> {
    let width = img.width();
    let height = img.height();

    let rgba = img.to_rgba8();
    let mut output = Vec::new();
    WebPEncoder::new_lossless(&mut output)
        .encode(rgba.as_raw(), width, height, ColorType::Rgba8)
        .map_err(|_| "errors:submission.imageGenFailed".to_string())?;

    Ok((output, width, height))
}

pub fn register(socket: &SocketRef, ctx: HandlerCtx) {
    // Serialize requests for this list through mutation and refresh.
    let scope = Arc::new(Mutex::new("all"));
    register_list(socket, ctx.clone(), scope.clone());
    register_upload(socket, ctx.clone(), scope.clone());
    register_delete(socket, ctx, scope);
}

async fn send_media_list(
    socket: &SocketRef,
    pool: &Option<sqlx::PgPool>,
    me: Option<i64>,
    owner_id: i64,
    scope: Option<&str>,
) {
    match db::get_media_list(pool, me, owner_id, scope).await {
        Ok(media_list) => socket.emit(constants::media::DATA, &media_list).ok(),
        Err(error) => socket.emit(constants::media::ERROR, &error).ok(),
    };
}

/// Confirms a stored upload before its list. A `loadFailed` after the confirmation is
/// about the list only. The URL lets the client use the file without that list.
async fn confirm_upload(
    socket: &SocketRef,
    pool: &Option<sqlx::PgPool>,
    me: Option<i64>,
    owner_id: i64,
    scope: &str,
    url: &str,
) {
    socket
        .emit(
            constants::media::UPLOAD_SUCCESS,
            &serde_json::json!({ "url": url }),
        )
        .ok();
    send_media_list(socket, pool, me, owner_id, Some(scope)).await;
}

fn register_list(socket: &SocketRef, ctx: HandlerCtx, scope: Arc<Mutex<&'static str>>) {
    socket.on(constants::media::LIST, {
        let ctx = ctx.clone();

        // TryData runs when the client emits no payload. Data<Option<Value>> does not.
        move |socket: SocketRef,
              MediaAck(ack): MediaAck,
              TryData(payload): TryData<serde_json::Value>| {
            let ctx = ctx.clone();
            let scope = scope.clone();

            tokio::spawn(async move {
                let mut scope = scope.lock().await;
                // Check auth: verify manager is logged in
                let user = match ctx.require_user().await {
                    Some(user) => user,
                    None => {
                        send_media_error(&socket, ack, "errors:class.unauthorized");
                        return;
                    }
                };
                let me = if user.role == "admin" {
                    None
                } else {
                    Some(user.user_id)
                };

                // Picker requests without a scope leave the manager filter intact.
                let requested_scope = payload.as_ref().ok().and_then(super::list_scope);
                if let Some(ack) = ack {
                    match db::get_media_list(&ctx.db_pool, me, user.user_id, requested_scope).await
                    {
                        Ok(list) => ack.send(&(list,)).ok(),
                        Err(error) => ack.send(&error).ok(),
                    };
                    return;
                }
                if let Some(requested) = requested_scope {
                    *scope = requested;
                }

                send_media_list(&socket, &ctx.db_pool, me, user.user_id, requested_scope).await;
            });
        }
    });
}

fn register_upload(socket: &SocketRef, ctx: HandlerCtx, scope: Arc<Mutex<&'static str>>) {
    socket.on(constants::media::UPLOAD, {
        let ctx = ctx.clone();

        move |socket: SocketRef,
              MediaAck(ack): MediaAck,
              TryData(payload): TryData<serde_json::Value>| {
            let ctx = ctx.clone();
            let scope = scope.clone();

            tokio::spawn(async move {
                let mut scope = scope.lock().await;
                // Check auth
                let user = match ctx.require_user().await {
                    Some(user) => user,
                    None => {
                        send_media_error(&socket, ack, "errors:class.unauthorized");
                        return;
                    }
                };
                let payload = payload.unwrap_or_default();
                let me = if user.role == "admin" {
                    None
                } else {
                    Some(user.user_id)
                };
                if let Some(requested) = super::list_scope(&payload) {
                    *scope = requested;
                }

                // Validate payload (Zod-like validator). Returns first error message.
                let (filename, data_url, category) =
                    match validate::validate_upload_payload(&payload) {
                        Ok(data) => data,
                        Err(error_msg) => {
                            send_media_error(&socket, ack, &error_msg);
                            return;
                        }
                    };

                // Decode base64 data URL
                let (mime, buffer) = match validate::decode_data_url(data_url) {
                    Ok(result) => result,
                    Err(e) => {
                        send_media_error(&socket, ack, &e);
                        return;
                    }
                };

                // Infer type and validate MIME
                let (inferred_type, resolved_category) =
                    match validate::infer_type_and_validate_mime(&mime, category) {
                        Ok(result) => result,
                        Err(e) => {
                            send_media_error(&socket, ack, &e);
                            return;
                        }
                    };

                // Images are transcoded to WebP (parity with Node toWebp). Audio stays raw.
                // Wrap in spawn_blocking to avoid starving the tokio worker pool on large uploads.
                let (write_buffer, size, width, height) = if inferred_type == "image" {
                    let buffer_clone = buffer.clone();
                    let transcode_result =
                        tokio::task::spawn_blocking(move || upload_to_webp(&buffer_clone)).await;

                    let (webp_bytes, w, h) = match transcode_result {
                        Ok(Ok(v)) => v,
                        Ok(Err(e)) => {
                            send_media_error(&socket, ack, &e);
                            return;
                        }
                        Err(_) => {
                            send_media_error(&socket, ack, "errors:media.saveFailed");
                            return;
                        }
                    };
                    let webp_size = webp_bytes.len() as i32;
                    (webp_bytes, webp_size, Some(w as i32), Some(h as i32))
                } else {
                    (buffer.clone(), buffer.len() as i32, None, None)
                };

                // Normalize filename and generate stored filename
                let normalized_stem = files::normalize_media_stem(filename);
                let random_suffix = Uuid::new_v4().to_string().replace("-", "")[0..8].to_string();
                let ext = validate::extension_for_mime(&mime);
                let stored_filename = format!("{}-{}{}", normalized_stem, random_suffix, ext);
                let url = format!("/media/{}/{}", resolved_category, stored_filename);

                // Generate media asset ID: <category>-<filename-without-extension>
                let filename_stem = stored_filename
                    .rsplit('.')
                    .nth(1)
                    .unwrap_or(&stored_filename)
                    .to_string();
                let asset_id = format!("{}-{}", resolved_category, filename_stem);

                // Validate asset ID
                if let Err(e) = safe_asset_id(&asset_id) {
                    send_media_error(&socket, ack, &e);
                    return;
                }

                // Write file to disk (spawn_blocking)
                let buffer_clone = write_buffer.clone();
                let stored_filename_clone = stored_filename.clone();
                let category_clone = resolved_category.clone();
                let write_result = tokio::task::spawn_blocking(move || {
                    files::write_media_file(&buffer_clone, &category_clone, &stored_filename_clone)
                })
                .await;

                if let Ok(Err(e)) = write_result {
                    send_media_error(&socket, ack, &e);
                    return;
                }

                if write_result.is_err() {
                    send_media_error(&socket, ack, "errors:media.saveFailed");
                    return;
                }

                // Insert into database
                let uploaded_at = Utc::now();
                match db::insert_media_asset(
                    &ctx.db_pool,
                    &asset_id,
                    &stored_filename,
                    &url,
                    size,
                    &inferred_type,
                    &resolved_category,
                    "upload",
                    width,
                    height,
                    uploaded_at,
                    &write_buffer,
                    Some(user.user_id),
                )
                .await
                {
                    Ok(_) => {
                        if let Some(ack) = ack {
                            ack.send(&true).ok();
                        } else {
                            confirm_upload(&socket, &ctx.db_pool, me, user.user_id, *scope, &url)
                                .await;
                        }
                    }
                    Err(e) => {
                        send_media_error(&socket, ack, &e);
                    }
                }
            });
        }
    });
}

fn register_delete(socket: &SocketRef, ctx: HandlerCtx, scope: Arc<Mutex<&'static str>>) {
    socket.on(constants::media::DELETE, {
        let ctx = ctx.clone();

        move |socket: SocketRef,
              MediaAck(ack): MediaAck,
              TryData(payload): TryData<serde_json::Value>| {
            let ctx = ctx.clone();
            let scope = scope.clone();

            tokio::spawn(async move {
                let mut scope = scope.lock().await;
                // Check auth
                let user = match ctx.require_user().await {
                    Some(user) => user,
                    None => {
                        send_media_error(&socket, ack, "errors:class.unauthorized");
                        return;
                    }
                };
                let payload = payload.unwrap_or_default();
                let me = if user.role == "admin" {
                    None
                } else {
                    Some(user.user_id)
                };
                if let Some(requested) = super::list_scope(&payload) {
                    *scope = requested;
                }

                // Validate payload (Zod-like validator). Returns first error message or the ID.
                let id = match validate::validate_delete_payload(&payload) {
                    Ok(id) => id,
                    Err(error_msg) => {
                        send_media_error(&socket, ack, &error_msg);
                        return;
                    }
                };

                // Validate ID safety
                if let Err(e) = safe_asset_id(id) {
                    send_media_error(&socket, ack, &e);
                    return;
                }

                // Get media asset by ID from database (owner-scoped — refuse disk delete if not owned)
                let media_entry = match files::get_media_asset_by_id(&ctx.db_pool, id, me).await {
                    Some(entry) => entry,
                    None => {
                        let refresh = ack.is_none();
                        send_media_error(&socket, ack, "errors:media.notFound");
                        if refresh {
                            send_media_list(&socket, &ctx.db_pool, me, user.user_id, Some(*scope))
                                .await;
                        }
                        return;
                    }
                };

                // Extract category and filename for disk deletion — treat missing fields as error
                let category = match media_entry.get("category").and_then(|v| v.as_str()) {
                    Some(cat) => cat,
                    None => {
                        send_media_error(&socket, ack, "errors:media.notFound");
                        return;
                    }
                };
                let filename = match media_entry.get("filename").and_then(|v| v.as_str()) {
                    Some(f) => f,
                    None => {
                        send_media_error(&socket, ack, "errors:media.notFound");
                        return;
                    }
                };

                // Delete from disk (spawn_blocking)
                let category_owned = category.to_string();
                let filename_owned = filename.to_string();
                let disk_result = tokio::task::spawn_blocking(move || {
                    files::delete_media_file(&category_owned, &filename_owned)
                })
                .await;

                if let Ok(Err(e)) = disk_result {
                    send_media_error(&socket, ack, &e);
                    return;
                }

                if disk_result.is_err() {
                    send_media_error(&socket, ack, "errors:media.saveFailed");
                    return;
                }

                // Delete from database (owner-scoped)
                let deleted = db::delete_media_asset(&ctx.db_pool, id, me).await;
                match ack {
                    Some(ack) if deleted => {
                        ack.send(&true).ok();
                    }
                    Some(ack) => send_media_error(&socket, Some(ack), "errors:media.notFound"),
                    None => {
                        if !deleted {
                            send_media_error(&socket, None, "errors:media.notFound");
                        }
                        send_media_list(&socket, &ctx.db_pool, me, user.user_id, Some(*scope))
                            .await;
                    }
                }
            });
        }
    });
}

#[cfg(test)]
mod tests {
    use super::{to_webp, upload_to_webp};
    use crate::socket::test_support::closed_pool;
    use image::ImageEncoder;

    #[tokio::test]
    async fn unauthorized_media_requests_ack_and_signal_login() {
        use crate::socket::test_support::{connect_with_role, empty_registry};
        use razzoozle_protocol::constants::{
            manager::UNAUTHORIZED,
            media::{DELETE, LIST, UPLOAD},
        };

        let (client, socket, mut ctx, server) =
            connect_with_role(1, "admin", "media-unauthorized", empty_registry().await).await;
        ctx.session_token = None;
        super::register(&socket, ctx);

        for event in [LIST, UPLOAD, DELETE] {
            client.emit_with_ack(event, None).await;
            let mut packets = Vec::new();
            while packets.len() < 2 {
                packets.extend(
                    client
                        .poll_packets()
                        .await
                        .split('\u{1e}')
                        .map(str::to_owned),
                );
            }
            assert_eq!(packets[0], r#"431["errors:class.unauthorized"]"#, "{event}");
            let notice: Vec<serde_json::Value> =
                serde_json::from_str(packets[1].strip_prefix("42").unwrap()).unwrap();
            assert_eq!(notice[0], UNAUTHORIZED, "{event}");
        }
        server.abort();
    }

    #[tokio::test]
    async fn media_requests_with_an_ack_id_reply_to_that_request() {
        use crate::socket::test_support::{connect_with_role, empty_registry};
        use razzoozle_protocol::constants::media::{DELETE, LIST, UPLOAD};
        use serde_json::json;

        let (client, socket, ctx, server) =
            connect_with_role(1, "admin", "media-ack", empty_registry().await).await;
        super::register(&socket, ctx);
        for (event, payload, expected) in [
            (LIST, json!({ "scope": "own" }), json!([[]])),
            (UPLOAD, json!({}), json!(["errors:media.invalidDataUrl"])),
            (
                DELETE,
                json!({ "id": "missing" }),
                json!(["errors:media.notFound"]),
            ),
        ] {
            client.emit_with_ack(event, Some(payload)).await;
            assert_eq!(
                client.poll_packets().await,
                format!("431{expected}"),
                "{event}"
            );
        }
        server.abort();
    }

    #[tokio::test]
    async fn an_unreadable_library_is_an_error_and_not_an_empty_list() {
        use crate::socket::status_emit::tests::PollingSocketClient;
        use razzoozle_protocol::constants::media::ERROR;

        let (client, _io, socket, server) = PollingSocketClient::connect().await;
        let pool = closed_pool().await;
        for scope in ["all", "own", "global"] {
            super::send_media_list(&socket, &pool, Some(1), 1, Some(scope)).await;
            assert_eq!(
                client.poll_events().await,
                [(
                    ERROR.to_string(),
                    serde_json::json!("errors:media.loadFailed")
                )],
                "{scope}"
            );
        }
        server.abort();
    }

    #[tokio::test]
    async fn a_stored_upload_is_confirmed_although_its_list_is_unreadable() {
        use crate::socket::status_emit::tests::PollingSocketClient;
        use razzoozle_protocol::constants::media::{ERROR, UPLOAD_SUCCESS};

        let (client, _io, socket, server) = PollingSocketClient::connect().await;
        let url = "/media/questions/igel.webp";
        super::confirm_upload(&socket, &closed_pool().await, Some(1), 1, "all", url).await;
        let mut events = Vec::new();
        while events.len() < 2 {
            events.extend(client.poll_events().await);
        }
        assert_eq!(
            events,
            [
                (
                    UPLOAD_SUCCESS.to_string(),
                    serde_json::json!({ "url": url })
                ),
                (
                    ERROR.to_string(),
                    serde_json::json!("errors:media.loadFailed")
                ),
            ]
        );
        server.abort();
    }

    #[tokio::test]
    async fn a_failed_upload_insert_answers_with_an_error_key() {
        let inserted = crate::db::insert_media_asset(
            &closed_pool().await,
            "questions-igel",
            "igel.webp",
            "/media/questions/igel.webp",
            1,
            "image",
            "questions",
            "upload",
            Some(1),
            Some(1),
            chrono::Utc::now(),
            &[0],
            Some(1),
        )
        .await;
        assert_eq!(inserted, Err("errors:media.saveFailed".to_string()));
    }

    fn rgba_png(width: u32, height: u32, alpha: u8) -> Vec<u8> {
        let mut raw = vec![0u8; (width * height * 4) as usize];
        for px in raw.chunks_exact_mut(4) {
            px[0] = 12;
            px[1] = 34;
            px[2] = 56;
            px[3] = alpha;
        }
        let mut png = Vec::new();
        image::codecs::png::PngEncoder::new(&mut png)
            .write_image(&raw, width, height, image::ColorType::Rgba8)
            .expect("png");
        png
    }

    #[test]
    fn to_webp_rejects_malformed_input_without_panic() {
        let result = to_webp(b"not-valid-image-data");
        assert!(
            result.is_err(),
            "Malformed input should return Err, not panic"
        );
        if let Err(e) = result {
            assert!(e.contains("errors:"), "Error should be an i18n key");
        }
    }

    #[test]
    fn to_webp_rejects_empty_input() {
        let result = to_webp(b"");
        assert!(result.is_err(), "Empty input should return Err");
    }

    #[test]
    fn to_webp_rejects_invalid_png_header() {
        // Fake PNG signature but invalid data
        let fake_png = vec![
            0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
        ];
        let result = to_webp(&fake_png);
        assert!(result.is_err(), "Invalid PNG should error");
    }

    #[test]
    fn upload_limits_long_edge_and_keeps_alpha() {
        let (webp, width, height) = upload_to_webp(&rgba_png(1700, 8, 0)).expect("webp");
        assert!(width <= 1600 && height <= 1600, "{width}x{height}");
        assert_eq!(width.max(height), 1600, "the long edge should hit the cap");
        let decoded = image::load_from_memory(&webp)
            .expect("decode webp")
            .to_rgba8();
        assert_eq!(decoded.get_pixel(0, 0)[3], 0, "transparency must survive");
    }

    #[test]
    fn upload_does_not_upscale_small_images() {
        let (_webp, width, height) = upload_to_webp(&rgba_png(32, 16, 255)).expect("webp");
        assert_eq!((width, height), (32, 16));
    }

    #[test]
    fn generated_images_keep_their_size() {
        let (_webp, width, height) = to_webp(&rgba_png(1700, 8, 255)).expect("webp");
        assert_eq!((width, height), (1700, 8));
    }
}
