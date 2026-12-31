//! MANAGER.SET_THEME — theme management handler
//! manager:setTheme — persist the theme to disk (the same file
//! MANAGER.GET_THEME reads, so the round-trip stays consistent), also mirror
//! it to the DB, then broadcast to all clients.

mod apply;
mod skeleton;
mod uploads;
mod validate;

pub use apply::apply_theme;
pub use validate::validate_theme;

use apply::register_set_theme;
use skeleton::{register_reset_skeleton, register_set_skeleton_asset};
use uploads::{register_upload_background, register_upload_sound};

use super::super::HandlerCtx;
use super::public;
use serde_json::Value;
use socketioxide::extract::{AckSender, Data, SocketRef};
use std::collections::HashMap;
use std::path::Path;
use std::sync::{Arc, LazyLock, Mutex, Weak};
use tokio::sync::OnceCell;

type LogoDrafts = HashMap<String, Weak<str>>;
pub(super) static THEME_SAVE_LOCK: LazyLock<tokio::sync::Mutex<LogoDrafts>> =
    LazyLock::new(|| tokio::sync::Mutex::new(LogoDrafts::new()));

#[derive(Debug)]
pub(crate) enum ThemeError {
    Missing,
    Unavailable,
}

pub(crate) async fn quiz_theme(
    pool: &Option<sqlx::PgPool>,
    quiz_id: &str,
    theme_id: &str,
) -> Result<Value, ThemeError> {
    // The quiz editor accepts a string ID. Enforce template visibility on the server.
    let mut theme = sqlx::query_scalar::<_, Value>(
        "SELECT t.theme FROM themes t JOIN quizzes q ON q.id = $1
         WHERE t.id = $2 AND t.id <> 'active' AND t.name IS NOT NULL
           AND (t.owner_id = q.owner_id OR EXISTS
                (SELECT FROM users WHERE id = q.owner_id AND role = 'admin'))",
    )
    .bind(quiz_id)
    .bind(theme_id)
    .fetch_optional(pool.as_ref().ok_or(ThemeError::Unavailable)?)
    .await
    .map_err(|_| ThemeError::Unavailable)?
    .ok_or(ThemeError::Missing)?;
    // Saved templates predate required write fields. Fill only missing fields
    // here so explicit invalid values still fail the normal validation.
    let fields = theme.as_object_mut().ok_or(ThemeError::Missing)?;
    let required = ["colorPrimary", "colorSecondary", "answerColors"];
    if required.iter().any(|field| !fields.contains_key(*field)) {
        let defaults = public::get_default_theme();
        for field in required {
            fields
                .entry(field)
                .or_insert_with(|| defaults[field].clone());
        }
    }
    validate_theme(&theme).map_err(|_| ThemeError::Missing)?;
    Ok(theme)
}

// Pin the template at the first stage load. Later joins must see the same design
// even if the editor has since changed the quiz or replaced the template.
type GameThemes = HashMap<String, Arc<OnceCell<Value>>>;
static GAME_THEMES: LazyLock<Mutex<GameThemes>> = LazyLock::new(Mutex::default);

pub(crate) fn forget_game_theme(id: &str) {
    if let Ok(mut themes) = GAME_THEMES.lock() {
        themes.remove(id);
    }
}

fn game_may_use_background(url: &str) -> bool {
    GAME_THEMES.lock().map_or(true, |themes| {
        themes.values().any(|cell| {
            cell.get().map_or_else(
                || Arc::strong_count(cell) > 1,
                |theme| theme_uses_background(theme, url),
            )
        })
    })
}

fn theme_uses_background(theme: &Value, url: &str) -> bool {
    match theme {
        Value::String(asset) => asset == url,
        Value::Object(fields) => fields
            .values()
            .any(|value| theme_uses_background(value, url)),
        Value::Array(values) => values.iter().any(|value| theme_uses_background(value, url)),
        _ => false,
    }
}

// A save can arrive after its draft was superseded. Reject only missing files
// with the server's upload name, keeping legacy and built-in logo URLs valid.
pub(super) fn validate_saved_logo(theme: &Value) -> Result<(), String> {
    let config = crate::http::get_config_path();
    validate_logo_file(theme, &[Path::new(&config), Path::new("config")])
}

fn validate_logo_file(theme: &Value, config_dirs: &[&Path]) -> Result<(), String> {
    let Some(filename) = theme["logo"]
        .as_str()
        .and_then(|url| url.strip_prefix("/media/backgrounds/"))
        .filter(|name| {
            name.strip_prefix("logo-")
                .and_then(|name| name.rsplit_once('.'))
                .is_some_and(|(id, ext)| {
                    matches!(ext, "png" | "jpg" | "webp") && uuid::Uuid::parse_str(id).is_ok()
                })
        })
    else {
        return Ok(());
    };
    if config_dirs
        .iter()
        .any(|dir| dir.join("media/backgrounds").join(filename).is_file())
    {
        return Ok(());
    }
    Err("errors:theme.invalidLogo".to_string())
}

async fn game_theme(ctx: &HandlerCtx, id: String) -> Result<Value, ThemeError> {
    let (cell, quiz_id, theme_id) = {
        let registry = ctx.registry.read().await;
        let game = registry.get_game_by_id(&id).ok_or(ThemeError::Missing)?;
        let game = game.lock().map_err(|_| ThemeError::Unavailable)?;
        let theme_id = game
            .engine
            .quiz
            .theme_id
            .as_ref()
            .filter(|s| !s.is_empty())
            .ok_or(ThemeError::Missing)?;
        let mut themes = GAME_THEMES.lock().map_err(|_| ThemeError::Unavailable)?;
        (
            themes.entry(id).or_default().clone(),
            game.quiz_id.clone(),
            theme_id.clone(),
        )
    };
    cell.get_or_try_init(|| quiz_theme(&ctx.db_pool, &quiz_id, &theme_id))
        .await
        .cloned()
}

/// Simple base64 decoder (no external dependency)
pub(crate) fn decode_base64(s: &str) -> Result<Vec<u8>, String> {
    const BASE64_CHARS: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut result = Vec::new();
    let mut buf = 0u32;
    let mut bits = 0;

    for &byte in s.as_bytes() {
        let val = if byte == b'=' {
            break;
        } else if let Some(pos) = BASE64_CHARS.iter().position(|&b| b == byte) {
            pos as u32
        } else if byte.is_ascii_whitespace() {
            continue;
        } else {
            return Err("Invalid base64 character".to_string());
        };

        buf = (buf << 6) | val;
        bits += 6;

        if bits >= 8 {
            bits -= 8;
            result.push(((buf >> bits) & 0xff) as u8);
        }
    }

    Ok(result)
}

pub fn register(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on("game:theme", {
        let ctx = ctx.clone();
        move |Data(id): Data<String>, ack: AckSender| {
            let ctx = ctx.clone();
            async move {
                // Null confirms the global design. Let a transient failure time out for retry.
                let result = game_theme(&ctx, id).await;
                if !matches!(result, Err(ThemeError::Unavailable)) {
                    ack.send(&(result.ok(),)).ok();
                }
            }
        }
    });
    register_set_theme(socket, ctx.clone());
    register_set_skeleton_asset(socket, ctx.clone());
    register_reset_skeleton(socket, ctx.clone());
    register_upload_background(socket, ctx.clone());
    register_upload_sound(socket, ctx.clone());
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::socket::test_support::{connect_with_role, empty_registry, AbortOnDrop};
    use razzoozle_protocol::quizz::Quizz;
    use serde_json::json;

    #[tokio::test]
    #[ignore = "requires disposable PostgreSQL"]
    async fn r94f_game_theme_pins_the_template_until_the_podium_closes() {
        let pool = crate::db::test_config_pg_pool().await;
        sqlx::raw_sql(
            "CREATE TEMP TABLE quizzes (LIKE public.quizzes INCLUDING DEFAULTS);
            INSERT INTO quizzes (id,owner_id) VALUES ('map',7),('foreign',-99);
            CREATE TEMP TABLE themes (LIKE public.themes INCLUDING ALL);",
        )
        .execute(&pool)
        .await
        .unwrap();
        let mut theme = public::get_default_theme();
        theme["appTitle"] = json!("Map");
        theme.as_object_mut().unwrap().remove("answerColors");
        theme["backgrounds"] = json!({"auth": "/media/backgrounds/legacy.png"});
        let db = Some(pool.clone());
        let (client, socket, mut ctx, server) =
            connect_with_role(7, "user", "play", empty_registry().await).await;
        let _server = AbortOnDrop(server);
        ctx.db_pool = db;
        let id = {
            let mut registry = ctx.registry.write().await;
            registry.quizzes.insert(
                "map".into(),
                Quizz {
                    subject: "Map".into(),
                    questions: vec![],
                    archived: None,
                    theme_id: Some("world".into()),
                    cover: None,
                },
            );
            let game = registry
                .create_game(
                    socket.id.to_string(),
                    Some("map".into()),
                    "play".into(),
                    Some(7),
                    false,
                    json!({}),
                    None,
                )
                .unwrap();
            game.0
        };
        let mut unavailable = ctx.clone();
        unavailable.db_pool = crate::socket::test_support::closed_pool().await;
        assert!(matches!(
            game_theme(&unavailable, id.clone()).await,
            Err(ThemeError::Unavailable)
        ));
        register(&socket, ctx.clone());
        client.emit_with_ack("game:theme", Some(json!(id))).await;
        assert_eq!(client.poll_packets().await, "431[null]");
        crate::db::upsert_theme_template(&ctx.db_pool, "world", "World", &theme, Some(7), None)
            .await
            .unwrap();
        assert!(matches!(
            quiz_theme(&ctx.db_pool, "foreign", "world").await,
            Err(ThemeError::Missing)
        ));
        let state = crate::http::AppState {
            registry: ctx.registry.clone(),
            db_pool: ctx.db_pool.clone(),
            io: ctx.io.clone(),
        };
        let solo = || {
            crate::http::solo::handle_solo_theme(
                Default::default(),
                axum::extract::ConnectInfo("127.0.0.1:12345".parse().unwrap()),
                axum::extract::Path("map".into()),
                axum::extract::State(state.clone()),
            )
        };
        let solo_theme = solo().await.unwrap().0.unwrap();
        assert_eq!(solo_theme["appTitle"], "Map");
        assert_eq!(
            solo_theme["answerColors"],
            public::get_default_theme()["answerColors"]
        );
        assert_eq!(
            solo_theme["backgrounds"]["auth"],
            "/media/backgrounds/legacy.png"
        );
        ctx.registry
            .write()
            .await
            .quizzes
            .get_mut("map")
            .unwrap()
            .theme_id = None;
        assert!(solo().await.unwrap().0.is_none());
        for _ in 0..2 {
            client.emit_with_ack("game:theme", Some(json!(id))).await;
            let packet = client.poll_packets().await;
            let reply: serde_json::Value =
                serde_json::from_str(packet.strip_prefix("431").unwrap()).unwrap();
            assert_eq!(reply[0]["appTitle"], "Map");
            sqlx::query("DELETE FROM themes")
                .execute(&pool)
                .await
                .unwrap();
        }

        let cached = Arc::downgrade(GAME_THEMES.lock().unwrap().get(&id).unwrap());
        let game = ctx.registry.read().await.get_game_by_id(&id).unwrap();
        game.lock().unwrap().engine.phase = razzoozle_engine::state::GamePhase::Finished;
        assert_eq!(
            game_theme(&ctx, id.clone()).await.unwrap()["appTitle"],
            "Map"
        );
        assert!(ctx.registry.write().await.remove_game(&id));
        drop(game);
        assert!(
            cached.upgrade().is_none(),
            "ending a game must release its cache"
        );
    }
}
