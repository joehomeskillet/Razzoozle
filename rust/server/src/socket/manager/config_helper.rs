//! build_and_emit_config — loads all manager-visible data and emits manager:config

use super::super::HandlerCtx;
use super::plugins;
use crate::db;
use crate::db::users::AuthUser;
use crate::state::GameRegistry;
use razzoozle_protocol::constants;
use razzoozle_protocol::status::ScoringMode;
use socketioxide::extract::SocketRef;
use std::time::Duration;

/// Admin sees everything (`None`); non-admin is scoped to own rows (`Some(user_id)`).
fn scope_me(user: &AuthUser) -> Option<i64> {
    if user.role == "admin" {
        None
    } else {
        Some(user.user_id)
    }
}

/// Build ManagerConfig from database and registry, then emit to the given socket.
/// Called after successful auth AND after any quiz/config write operation.
pub async fn build_and_emit_config(socket: &SocketRef, ctx: &HandlerCtx) {
    let Some(user) = ctx.require_user().await else {
        return;
    };
    emit_config_for_user(socket, ctx, &user).await;
}

async fn emit_config_for_user(socket: &SocketRef, ctx: &HandlerCtx, user: &AuthUser) {
    let me = scope_me(user);
    // Cached clients require submissions to be an array on every config.
    let Some(submissions) = db::get_submissions(&ctx.db_pool, me).await else {
        socket
            .emit(
                constants::manager::SUBMISSION_ERROR,
                "errors:generic.description",
            )
            .ok();
        return;
    };
    let quizz = build_quizz_with_ids(ctx, me).await;
    let (media, media_error) = match db::get_media_list(&ctx.db_pool, me, user.user_id, None).await
    {
        Ok(rows) => (Some(serde_json::Value::Array(rows)), None),
        Err(error) => (None, Some(error)),
    };
    let theme_templates = db::get_themes(&ctx.db_pool, me).await;
    let achievements = db::get_achievements(&ctx.db_pool).await;
    // DISK read (spec_plugins.md ruling 2): config/plugins/index.json is the
    // source of truth; the installed_plugins DB table is never written by Node,
    // so db::get_plugins always returned [] — a live bug this fixes.
    let plugins = plugins::read_plugins_index();
    // Note: low_latency_config (6th element) is fetched but not currently used in ManagerConfig.
    // It will be consumed by deferred clock-sync sub-flag fix; callers ignore with _.
    let (
        team_mode,
        low_latency_enabled,
        join_locked,
        randomize_answers,
        scoring_mode,
        _low_latency_config,
        klassen_enabled,
        end_screen_modes,
        experience_modes_enabled,
        flower_battle_target_level,
        flower_battle_powerups_enabled,
        flower_battle_acid_rain_enabled,
        flower_battle_powerup_threshold,
    ) = db::get_game_config(&ctx.db_pool).await;

    let dev_mode_on = std::env::var("RAZZOOLE_DEV").as_deref() == Ok("1");

    // The personal link belongs to this account, independently of list scope.
    let submit_token = db::users::get_submit_token(&ctx.db_pool, user.user_id).await;

    // An immediate tab switch can beat the durable snapshot and result insert.
    // Give the existing writer time to finish so listed rows are also shareable.
    // Well below the 5 s after which the console reports a failed load.
    if ctx.db_pool.is_some() {
        let _ = tokio::time::timeout(
            Duration::from_secs(1),
            GameRegistry::wait_for_result_writes(&ctx.registry, me),
        )
        .await;
    }
    let results = db::get_results(&ctx.db_pool, me).await;

    let ai_settings = super::super::ai_config::get_ai_settings();
    let payload = razzoozle_protocol::manager::ManagerConfig {
        quizz: serde_json::Value::Array(quizz),
        results: serde_json::Value::Array(results),
        submissions: serde_json::Value::Array(submissions),
        media,
        theme_templates: Some(serde_json::Value::Array(theme_templates)),
        team_mode,
        low_latency_enabled,
        join_locked,
        randomize_answers,
        scoring_mode: scoring_mode.and_then(|s| match s.as_str() {
            "speed" => Some(ScoringMode::Speed),
            "accuracy" => Some(ScoringMode::Accuracy),
            _ => None,
        }),
        achievements: Some(serde_json::Value::Array(achievements)),
        dev_mode: Some(dev_mode_on),
        dev_api_key: if dev_mode_on && me.is_none() {
            match crate::config::resolve_secret("DEV_API_KEY") {
                Ok(val) => val,
                Err(crate::config::SecretError::Conflict(v)) => {
                    panic!("Configuration error: {} and {}_FILE both set", v, v);
                }
                Err(_) => None,
            }
        } else {
            None
        },
        plugins: Some(plugins),
        observability: None,
        submit_token,
        text_ai_configured: Some(super::super::ai_provider::text_provider_configured(
            &ai_settings,
        )),
        image_ai_configured: Some(super::super::ai_provider::image_provider_configured(
            &ai_settings,
        )),
        klassen_enabled,
        end_screen_modes,
        experience_modes_enabled,
        flower_battle_target_level,
        flower_battle_powerups_enabled,
        flower_battle_acid_rain_enabled,
        flower_battle_powerup_threshold,
    };

    socket.emit(constants::manager::CONFIG, &payload).ok();
    if let Some(error) = media_error {
        socket.emit(constants::manager::ERROR_MESSAGE, &error).ok();
    }
}

/// Build QuizzMeta array from Postgres: {id, subject, archived, questionCount}
/// (NOT the full questions array — matches Node's getQuizzMeta behavior)
/// Reads LIVE from database on every call (post-auth and post-write).
async fn build_quizz_with_ids(ctx: &HandlerCtx, me: Option<i64>) -> Vec<serde_json::Value> {
    db::get_quizzes_meta(&ctx.db_pool, me).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::socket::test_support::{
        closed_pool, connect_with_role, empty_registry, AbortOnDrop,
    };

    #[tokio::test]
    #[ignore = "requires disposable PostgreSQL"]
    async fn pk6_admin_config_exposes_own_submission_link() {
        let pool = crate::migrate::tests::disposable_test_pool().await;
        let username = format!("pk6-{}", uuid::Uuid::new_v4());
        let user_id = db::users::create_user(&pool, &username, "test-only", "admin")
            .await
            .unwrap();
        let (client, socket, mut ctx, server) =
            connect_with_role(user_id, "admin", "console", empty_registry().await).await;
        let _server = AbortOnDrop(server);
        let user = ctx.require_user().await.unwrap();
        ctx.db_pool = Some(pool.clone());

        emit_config_for_user(&socket, &ctx, &user).await;
        let events = client.poll_events().await;
        let (_, config) = events
            .iter()
            .find(|(event, _)| event == constants::manager::CONFIG)
            .unwrap();
        let owner = match config["submitToken"].as_str() {
            Some(token) => db::users::owner_by_submit_token(&ctx.db_pool, token)
                .await
                .unwrap(),
            None => None,
        };
        sqlx::query("DELETE FROM users WHERE id = $1")
            .bind(user_id)
            .execute(&pool)
            .await
            .unwrap();
        assert_eq!(owner, Some(user_id));
    }

    #[tokio::test]
    async fn r93y_config_without_database_has_empty_submissions() {
        let (client, socket, ctx, server) =
            connect_with_role(7, "user", "console", empty_registry().await).await;
        let _server = AbortOnDrop(server);
        build_and_emit_config(&socket, &ctx).await;
        let events = client.poll_events().await;
        assert!(!events
            .iter()
            .any(|(event, _)| event == constants::manager::SUBMISSION_ERROR));
        let (_, config) = events
            .iter()
            .find(|(event, _)| event == constants::manager::CONFIG)
            .unwrap();
        assert_eq!(config["submissions"], serde_json::json!([]));
    }

    #[tokio::test]
    async fn r93h_failed_submission_query_keeps_the_previous_config() {
        let (client, socket, mut ctx, server) =
            connect_with_role(7, "user", "console", empty_registry().await).await;
        let _server = AbortOnDrop(server);
        let user = ctx.require_user().await.unwrap();
        ctx.db_pool = closed_pool().await;

        emit_config_for_user(&socket, &ctx, &user).await;
        let events = client.poll_events().await;
        assert!(events
            .iter()
            .any(|(event, _)| event == constants::manager::SUBMISSION_ERROR));
        assert!(!events
            .iter()
            .any(|(event, _)| event == constants::manager::CONFIG));
    }

    #[tokio::test]
    #[ignore = "requires disposable PostgreSQL"]
    async fn failed_media_query_emits_error_and_omits_media_from_config() {
        let (client, socket, mut ctx, server) =
            connect_with_role(7, "user", "console", empty_registry().await).await;
        let _server = AbortOnDrop(server);
        let user = ctx.require_user().await.unwrap();
        // Fail only the media query. Required config fields must remain readable.
        let pool = db::test_config_pg_pool().await;
        sqlx::raw_sql(
            "CREATE TEMP TABLE media_assets (id text);
             CREATE TEMP TABLE submissions (LIKE public.submissions);",
        )
        .execute(&pool)
        .await
        .unwrap();
        ctx.db_pool = Some(pool);

        emit_config_for_user(&socket, &ctx, &user).await;
        let events = client.poll_events().await;
        let (_, config) = events
            .iter()
            .find(|(event, _)| event == constants::manager::CONFIG)
            .unwrap();
        assert!(config.get("media").is_none(), "{config}");
        assert_eq!(config["submissions"], serde_json::json!([]));
        assert!(events.iter().any(|(event, payload)| {
            event == constants::manager::ERROR_MESSAGE && payload == "errors:media.loadFailed"
        }));
    }
}
