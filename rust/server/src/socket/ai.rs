//! AI provider configuration + text generation handlers (6 socket events).
//!
//! All handlers are auth-gated (manager-only) and text-gen handlers use a shared
//! rate limiter (per-client cooldown + lifetime cap, keyed by durable client ID).
//!
//! Integrates with ai_secrets, ai_provider, and ai_ratelimit modules.

use super::HandlerCtx;
use crate::db::users::AuthUser;
use razzoozle_protocol::constants;
use socketioxide::extract::{Data, SocketRef};

/// Global settings and the provider test can retarget or exfiltrate the stored
/// global key. Same rule as SET_KEY: only an admin session.
pub(crate) fn is_global_ai_admin(user: &AuthUser) -> bool {
    user.role == "admin"
}

pub fn register(socket: &SocketRef, ctx: HandlerCtx) {
    // ---- GET_SETTINGS ----
    socket.on(constants::ai::GET_SETTINGS, {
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

                socket
                    .emit(
                        constants::ai::SETTINGS,
                        &super::ai_config::get_public_ai_settings(),
                    )
                    .ok();
            });
        }
    });

    // ---- SET_SETTINGS ----
    socket.on(constants::ai::SET_SETTINGS, {
        let ctx = ctx.clone();
        move |socket: SocketRef, Data::<serde_json::Value>(payload)| {
            let ctx = ctx.clone();
            tokio::spawn(async move {
                let _user = match ctx.require_user().await {
                    Some(user) if is_global_ai_admin(&user) => user,
                    _ => {
                        socket.emit(constants::manager::UNAUTHORIZED, &"").ok();
                        return;
                    }
                };

                // Validate payload
                if let Err(err) = super::ai_validate::validate_set_settings(&payload) {
                    socket.emit(constants::ai::ERROR, &err).ok();
                    return;
                }

                match super::ai_config::persist_ai_settings(&payload).await {
                    Ok(_) => {
                        socket.emit(constants::ai::SET_SETTINGS_SUCCESS, &"").ok();
                        socket
                            .emit(
                                constants::ai::SETTINGS,
                                &super::ai_config::get_public_ai_settings(),
                            )
                            .ok();
                    }
                    Err(e) => {
                        socket.emit(constants::ai::ERROR, &e).ok();
                    }
                }
            });
        }
    });

    // ---- SET_KEY ----
    socket.on(constants::ai::SET_KEY, {
        let ctx = ctx.clone();
        move |socket: SocketRef, Data::<serde_json::Value>(payload)| {
            let ctx = ctx.clone();
            tokio::spawn(async move {
                let _user = match ctx.require_admin().await {
                    Some(user) => user,
                    None => {
                        socket.emit(constants::manager::UNAUTHORIZED, &"").ok();
                        return;
                    }
                };

                // Validate and extract payload
                let (provider_id, key) = match super::ai_validate::validate_set_key(&payload) {
                    Ok(result) => result,
                    Err(err) => {
                        socket.emit(constants::ai::ERROR, &err).ok();
                        return;
                    }
                };

                match super::ai_secrets::set_key(&provider_id, key) {
                    Ok(()) => {
                        socket
                            .emit(
                                constants::ai::SETTINGS,
                                &super::ai_config::get_public_ai_settings(),
                            )
                            .ok();
                    }
                    Err(e) => {
                        socket.emit(constants::ai::ERROR, &e).ok();
                    }
                }
            });
        }
    });

    // ---- TEST_PROVIDER ----
    socket.on(constants::ai::TEST_PROVIDER, {
        let ctx = ctx.clone();
        move |socket: SocketRef, Data::<serde_json::Value>(payload)| {
            let ctx = ctx.clone();
            tokio::spawn(async move {
                let _user = match ctx.require_user().await {
                    Some(user) if is_global_ai_admin(&user) => user,
                    _ => {
                        socket.emit(constants::manager::UNAUTHORIZED, &"").ok();
                        return;
                    }
                };

                if !super::ai_ratelimit::allow_text_gen(
                    &ctx.client_id,
                    constants::AI::TEXT_GEN_COOLDOWN_MS,
                    constants::AI::TEXT_GEN_MAX_PER_SOCKET,
                ) {
                    socket
                        .emit(
                            constants::ai::TEST_RESULT,
                            &serde_json::json!({
                                "ok": false,
                                "message": "errors:ai.rateLimited"
                            }),
                        )
                        .ok();
                    return;
                }

                // Validate payload (emit TEST_RESULT on failure, not ERROR)
                if let Err(err) = super::ai_validate::validate_test_provider(&payload) {
                    socket
                        .emit(
                            constants::ai::TEST_RESULT,
                            &serde_json::json!({
                                "ok": false,
                                "message": err
                            }),
                        )
                        .ok();
                    return;
                }

                match super::ai_provider::generate_text(super::ai_provider::GenerateTextOptions {
                    system: None,
                    prompt: "ping".to_string(),
                    json: false,
                    max_tokens: Some(5),
                    user_id: None,
                    db_pool: None,
                })
                .await
                {
                    Ok(_) => {
                        socket
                            .emit(
                                constants::ai::TEST_RESULT,
                                &serde_json::json!({
                                    "ok": true,
                                    "message": "manager:ai.testOk"
                                }),
                            )
                            .ok();
                    }
                    Err(e) => {
                        socket
                            .emit(
                                constants::ai::TEST_RESULT,
                                &serde_json::json!({
                                    "ok": false,
                                    "message": e
                                }),
                            )
                            .ok();
                    }
                }
            });
        }
    });

    // ---- GENERATE_QUESTION ----
    socket.on(constants::ai::GENERATE_QUESTION, {
        let ctx = ctx.clone();
        move |socket: SocketRef, Data::<serde_json::Value>(payload)| {
            let ctx = ctx.clone();
            tokio::spawn(async move {
                let user = match ctx.require_user().await {
                    Some(user) => user,
                    None => {
                        socket.emit(constants::manager::UNAUTHORIZED, &"").ok();
                        return;
                    }
                };

                if !super::ai_ratelimit::allow_text_gen(
                    &ctx.client_id,
                    constants::AI::TEXT_GEN_COOLDOWN_MS,
                    constants::AI::TEXT_GEN_MAX_PER_SOCKET,
                ) {
                    socket
                        .emit(constants::ai::ERROR, &"errors:ai.rateLimited")
                        .ok();
                    return;
                }

                // Validate and extract payload
                let (topic, q_type, language) =
                    match super::ai_validate::validate_generate_question(&payload) {
                        Ok(result) => result,
                        Err(err) => {
                            socket.emit(constants::ai::ERROR, &err).ok();
                            return;
                        }
                    };

                match super::ai_provider::generate_question(
                    &topic,
                    &q_type,
                    &language,
                    Some(user.user_id),
                    ctx.db_pool.clone(),
                )
                .await
                {
                    Ok(question) => {
                        socket
                            .emit(
                                constants::ai::QUESTION_GENERATED,
                                &serde_json::json!({ "question": question }),
                            )
                            .ok();
                    }
                    Err(e) => {
                        socket.emit(constants::ai::ERROR, &e).ok();
                    }
                }
            });
        }
    });

    // ---- GENERATE_DISTRACTORS ----
    socket.on(constants::ai::GENERATE_DISTRACTORS, {
        let ctx = ctx.clone();
        move |socket: SocketRef, Data::<serde_json::Value>(payload)| {
            let ctx = ctx.clone();
            tokio::spawn(async move {
                let user = match ctx.require_user().await {
                    Some(user) => user,
                    None => {
                        socket.emit(constants::manager::UNAUTHORIZED, &"").ok();
                        return;
                    }
                };

                if !super::ai_ratelimit::allow_text_gen(
                    &ctx.client_id,
                    constants::AI::TEXT_GEN_COOLDOWN_MS,
                    constants::AI::TEXT_GEN_MAX_PER_SOCKET,
                ) {
                    socket
                        .emit(constants::ai::ERROR, &"errors:ai.rateLimited")
                        .ok();
                    return;
                }

                // Validate and extract payload
                let (question, correct, count, language) =
                    match super::ai_validate::validate_generate_distractors(&payload) {
                        Ok(result) => result,
                        Err(err) => {
                            socket.emit(constants::ai::ERROR, &err).ok();
                            return;
                        }
                    };

                match super::ai_provider::generate_distractors(
                    &question,
                    &correct,
                    count,
                    &language,
                    Some(user.user_id),
                    ctx.db_pool.clone(),
                )
                .await
                {
                    Ok(distractors) => {
                        socket
                            .emit(
                                constants::ai::DISTRACTORS_GENERATED,
                                &serde_json::json!({ "distractors": distractors }),
                            )
                            .ok();
                    }
                    Err(e) => {
                        socket.emit(constants::ai::ERROR, &e).ok();
                    }
                }
            });
        }
    });

    // ---- GENERATE_QUIZ ----
    socket.on(constants::ai::GENERATE_QUIZ, {
        let ctx = ctx.clone();
        move |socket: SocketRef, Data::<serde_json::Value>(payload)| {
            let ctx = ctx.clone();
            tokio::spawn(async move {
                let user = match ctx.require_user().await {
                    Some(user) => user,
                    None => {
                        socket.emit(constants::manager::UNAUTHORIZED, &"").ok();
                        return;
                    }
                };

                if !super::ai_ratelimit::allow_text_gen(
                    &ctx.client_id,
                    constants::AI::TEXT_GEN_COOLDOWN_MS,
                    constants::AI::TEXT_GEN_MAX_PER_SOCKET,
                ) {
                    socket
                        .emit(constants::ai::ERROR, &"errors:ai.rateLimited")
                        .ok();
                    return;
                }

                // Validate and extract payload
                let (topic, count, language) =
                    match super::ai_validate::validate_generate_quiz(&payload) {
                        Ok(result) => result,
                        Err(err) => {
                            socket.emit(constants::ai::ERROR, &err).ok();
                            return;
                        }
                    };

                match super::ai_provider::generate_quiz(
                    &topic,
                    count,
                    &language,
                    Some(user.user_id),
                    ctx.db_pool.clone(),
                )
                .await
                {
                    Ok(quizz) => {
                        socket
                            .emit(
                                constants::ai::QUIZ_GENERATED,
                                &serde_json::json!({ "quizz": quizz }),
                            )
                            .ok();
                    }
                    Err(e) => {
                        socket.emit(constants::ai::ERROR, &e).ok();
                    }
                }
            });
        }
    });
}

#[cfg(test)]
mod tests {
    use super::is_global_ai_admin;
    use crate::db::users::AuthUser;

    #[test]
    fn p1_teacher_cannot_mutate_global_ai() {
        for role in ["user", "lehrkraft", "teacher"] {
            let teacher = AuthUser {
                user_id: 7,
                role: role.into(),
            };
            assert!(
                !is_global_ai_admin(&teacher),
                "role {role} must not change or test the global provider"
            );
        }
        let admin = AuthUser {
            user_id: 1,
            role: "admin".into(),
        };
        assert!(is_global_ai_admin(&admin));
    }

    fn settings_payload() -> serde_json::Value {
        serde_json::json!({
            "text": {
                "activeProvider": "local",
                "providers": [{
                    "id": "local",
                    "label": "Lokal",
                    "kind": "openai-compatible",
                    "baseUrl": "http://127.0.0.1:9/p1-must-not-persist",
                    "model": "x"
                }]
            },
            "image": {
                "activeProvider": "comfyui",
                "providers": [{ "id": "comfyui", "label": "Comfy" }]
            }
        })
    }

    struct SettingsFile {
        path: &'static str,
        before: Option<Vec<u8>>,
    }

    impl SettingsFile {
        fn snapshot() -> Self {
            let path = "config/ai-settings.json";
            Self {
                path,
                before: std::fs::read(path).ok(),
            }
        }
    }

    impl Drop for SettingsFile {
        fn drop(&mut self) {
            match &self.before {
                Some(bytes) => {
                    let _ = std::fs::write(self.path, bytes);
                }
                None => {
                    let _ = std::fs::remove_file(self.path);
                }
            }
        }
    }

    #[tokio::test]
    async fn p1_ai_events_reject_teacher_and_keep_settings() {
        use crate::socket::test_support::{connect_with_role, empty_registry, AbortOnDrop};
        use razzoozle_protocol::constants::{ai, manager};
        use std::sync::Mutex;

        static LOCK: Mutex<()> = Mutex::new(());
        let _lock = LOCK.lock().unwrap_or_else(|err| err.into_inner());
        let file = SettingsFile::snapshot();
        let registry = empty_registry().await;

        let (teacher, teacher_socket, teacher_ctx, teacher_server) =
            connect_with_role(7, "lehrkraft", "p1-ai-teacher", registry.clone()).await;
        let _teacher_server = AbortOnDrop(teacher_server);
        super::register(&teacher_socket, teacher_ctx);
        teacher
            .emit(ai::SET_SETTINGS, settings_payload())
            .await;
        let teacher_settings = teacher.poll_events().await;
        assert!(
            teacher_settings
                .iter()
                .any(|(event, _)| event == manager::UNAUTHORIZED),
            "teacher setSettings was not rejected: {teacher_settings:?}"
        );
        assert!(
            teacher_settings
                .iter()
                .all(|(event, _)| event != ai::SET_SETTINGS_SUCCESS),
            "teacher persisted global settings"
        );
        assert_eq!(
            std::fs::read(file.path).ok(),
            file.before,
            "teacher changed config/ai-settings.json"
        );

        teacher
            .emit(ai::TEST_PROVIDER, serde_json::json!({ "providerId": "" }))
            .await;
        let teacher_test = teacher.poll_events().await;
        assert!(
            teacher_test
                .iter()
                .any(|(event, _)| event == manager::UNAUTHORIZED)
        );
        assert!(
            teacher_test.iter().all(|(event, _)| event != ai::TEST_RESULT),
            "teacher reached the provider test: {teacher_test:?}"
        );

        let (admin, admin_socket, admin_ctx, admin_server) =
            connect_with_role(1, "admin", "p1-ai-admin", registry).await;
        let _admin_server = AbortOnDrop(admin_server);
        super::register(&admin_socket, admin_ctx);
        admin.emit(ai::SET_SETTINGS, serde_json::json!({})).await;
        let admin_settings = admin.poll_events().await;
        assert!(
            admin_settings
                .iter()
                .any(|(event, _)| event == ai::ERROR),
            "admin did not pass the gate: {admin_settings:?}"
        );
        assert!(
            admin_settings
                .iter()
                .all(|(event, _)| event != manager::UNAUTHORIZED)
        );
        assert_eq!(std::fs::read(file.path).ok(), file.before);

        admin
            .emit(ai::TEST_PROVIDER, serde_json::json!({ "providerId": "" }))
            .await;
        let admin_test = admin.poll_events().await;
        assert!(
            admin_test.iter().any(|(event, payload)| {
                event == ai::TEST_RESULT && payload["ok"] == false
            }),
            "admin provider test did not stay on this server: {admin_test:?}"
        );
        assert!(
            admin_test
                .iter()
                .all(|(event, _)| event != manager::UNAUTHORIZED)
        );
    }
}
