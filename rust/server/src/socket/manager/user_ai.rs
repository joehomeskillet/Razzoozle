//! USER.* — User external AI credentials (per-user keys for AI generation).
//!
//! Events: user:setAiKey, user:getAiKeyStatus, user:deleteAiKey, user:listExternalProviders.
//! All are require_user (not admin-only). User can only manage their own keys.

use super::super::HandlerCtx;
use crate::db::user_ai::{self, UserKeyStatus, USER_KEY_OPERATION_FAILED};
use razzoozle_protocol::constants;
use serde_json::{json, Value};
use socketioxide::extract::{AckSender, Data, SocketRef};
use sqlx::PgPool;

fn user_key_storage(ctx: &HandlerCtx) -> Result<(&PgPool, String), &'static str> {
    let passphrase = user_ai::get_encryption_key().inspect_err(|_| {
        tracing::warn!("AI_KEY_ENCRYPTION_KEY is missing, invalid or empty");
    })?;
    let pool = ctx.db_pool.as_ref().ok_or(USER_KEY_OPERATION_FAILED)?;
    Ok((pool, passphrase))
}

fn emit_key_status(
    socket: &SocketRef,
    ack: AckSender,
    result: Result<UserKeyStatus, &'static str>,
    changed: bool,
) {
    match result {
        Ok(status) => {
            // Preserve the status event and send its request-specific acknowledgement afterwards.
            if socket.emit(constants::user::AI_KEY_STATUS, &status).is_ok() {
                ack.send(&json!({ "status": status })).ok();
            }
            if changed {
                socket
                    .emit(
                        constants::ai::SETTINGS,
                        &super::super::ai_config::get_public_ai_settings(),
                    )
                    .ok();
            }
        }
        Err(error) => {
            socket.emit(constants::ai::ERROR, &error).ok();
            ack.send(&json!({ "error": error })).ok();
        }
    }
}

/// Check if a provider is external (not local/Ollama/localhost).
fn is_external_provider(provider: &Value) -> bool {
    // A provider is external if its baseUrl is NOT a local host.
    // Returns true only for remote providers.
    let base_url = provider.get("baseUrl").and_then(|v| v.as_str());
    !super::super::ai_utils::is_local_base_url(base_url)
}

pub fn register(socket: &SocketRef, ctx: HandlerCtx) {
    // ---- SET_AI_KEY ----
    socket.on(constants::user::SET_AI_KEY, {
        let ctx = ctx.clone();
        move |socket: SocketRef, ack: AckSender, Data::<Value>(payload)| {
            let ctx = ctx.clone();
            tokio::spawn(async move {
                let user = match ctx.require_user().await {
                    Some(user) => user,
                    None => {
                        socket.emit(constants::manager::UNAUTHORIZED, &"").ok();
                        return;
                    }
                };

                let result = async {
                    let (pool, passphrase) = user_key_storage(&ctx)?;
                    let (provider_id, key_plain) = validate_set_ai_key(&payload)?;
                    user_ai::set_user_ai_key(
                        pool,
                        user.user_id,
                        provider_id,
                        key_plain,
                        &passphrase,
                    )
                    .await
                }
                .await;
                emit_key_status(&socket, ack, result, true);
            });
        }
    });

    // ---- GET_AI_KEY_STATUS ----
    socket.on(constants::user::GET_AI_KEY_STATUS, {
        let ctx = ctx.clone();
        move |socket: SocketRef, ack: AckSender| {
            let ctx = ctx.clone();
            tokio::spawn(async move {
                let user = match ctx.require_user().await {
                    Some(user) => user,
                    None => {
                        socket.emit(constants::manager::UNAUTHORIZED, &"").ok();
                        return;
                    }
                };

                let result = async {
                    let (pool, _) = user_key_storage(&ctx)?;
                    user_ai::list_user_ai_key_status(pool, user.user_id).await
                }
                .await;
                emit_key_status(&socket, ack, result, false);
            });
        }
    });

    // ---- DELETE_AI_KEY ----
    socket.on(constants::user::DELETE_AI_KEY, {
        let ctx = ctx.clone();
        move |socket: SocketRef, ack: AckSender, Data::<Value>(payload)| {
            let ctx = ctx.clone();
            tokio::spawn(async move {
                let user = match ctx.require_user().await {
                    Some(user) => user,
                    None => {
                        socket.emit(constants::manager::UNAUTHORIZED, &"").ok();
                        return;
                    }
                };

                let result = async {
                    let (pool, _) = user_key_storage(&ctx)?;
                    let provider_id = validate_delete_ai_key(&payload)?;
                    user_ai::delete_user_ai_key(pool, user.user_id, provider_id).await
                }
                .await;
                emit_key_status(&socket, ack, result, true);
            });
        }
    });

    // ---- LIST_EXTERNAL_PROVIDERS ----
    socket.on(constants::user::LIST_EXTERNAL_PROVIDERS, {
        let ctx = ctx.clone();
        move |socket: SocketRef| {
            let ctx = ctx.clone();
            tokio::spawn(async move {
                let _user = match ctx.require_user().await {
                    Some(user) => user,
                    None => {
                        socket.emit(constants::manager::UNAUTHORIZED, &"").ok();
                        return;
                    }
                };

                let settings = super::super::ai_config::get_ai_settings();

                // Filter text providers to external-only
                let mut external_providers = Vec::new();
                if let Some(text) = settings.get("text") {
                    if let Some(providers) = text.get("providers").and_then(|p| p.as_array()) {
                        for provider in providers {
                            if is_external_provider(provider) {
                                external_providers.push(provider.clone());
                            }
                        }
                    }
                }

                socket
                    .emit(
                        constants::user::EXTERNAL_PROVIDERS,
                        &json!({ "providers": external_providers }),
                    )
                    .ok();
            });
        }
    });
}

/// Validate SET_AI_KEY payload: { providerId, key }
fn validate_set_ai_key(payload: &Value) -> Result<(&str, &str), &'static str> {
    let provider_id = validate_delete_ai_key(payload)?;
    let key = payload
        .get("key")
        .and_then(|v| v.as_str())
        .filter(|key| !key.is_empty() && key.len() <= 400)
        .ok_or("errors:ai.invalidUserKey")?;

    Ok((provider_id, key))
}

/// Validate providerId, the field shared by the set and delete payloads.
fn validate_delete_ai_key(payload: &Value) -> Result<&str, &'static str> {
    let provider_id = payload
        .get("providerId")
        .and_then(|v| v.as_str())
        .filter(|id| id.len() <= 40)
        .ok_or("errors:ai.invalidUserKeyProvider")?;
    super::super::ai_secrets::assert_safe_id(provider_id)
        .map_err(|_| "errors:ai.invalidUserKeyProvider")?;

    Ok(provider_id)
}
