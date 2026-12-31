//! AI provider configuration + text generation handlers (6 socket events).
//!
//! All handlers are auth-gated (manager-only). Text generation is limited per
//! durable client ID and global provider tests per admin account.
//!
//! Integrates with ai_secrets, ai_provider, and ai_ratelimit modules.

use super::HandlerCtx;
use crate::db::users::AuthUser;
use razzoozle_protocol::constants;
use serde_json::Value;
use sha2::{Digest, Sha256};
use socketioxide::extract::{AckSender, Data, SocketRef, TryData};

/// Global settings and the provider test can retarget or exfiltrate the stored
/// global key. Same rule as SET_KEY: only an admin session.
pub(crate) fn is_global_ai_admin(user: &AuthUser) -> bool {
    user.role == "admin"
}

fn audit_provider(id: Option<&str>) -> String {
    match id {
        Some(id @ ("off" | "local" | "claude" | "openai" | "openrouter" | "comfyui")) => id.into(),
        // Custom IDs can contain client-supplied text. Keep a stable reference without logging it verbatim.
        Some(id) if id.len() <= 40 && super::ai_secrets::assert_safe_id(id).is_ok() => {
            format!("custom-sha256:{:x}", Sha256::digest(id.as_bytes()))
        }
        Some(_) => "invalid".into(),
        None => "unspecified".into(),
    }
}

struct GlobalAiAction<'a> {
    action: &'static str,
    provider: Option<&'a str>,
    image_provider: Option<&'a str>,
}

impl GlobalAiAction<'_> {
    fn log(&self, user: Option<&AuthUser>, result: &'static str) {
        tracing::info!(
            account_id = user.map(|user| user.user_id),
            action = self.action,
            provider = audit_provider(self.provider),
            image_provider = self.image_provider.map(|id| audit_provider(Some(id))),
            result,
            "global AI action"
        );
    }

    async fn require_admin(&self, ctx: &HandlerCtx, socket: &SocketRef) -> Option<AuthUser> {
        let user = ctx.require_user().await;
        if user.as_ref().is_some_and(is_global_ai_admin) {
            return user;
        }
        self.log(user.as_ref(), "denied");
        socket.emit(constants::manager::UNAUTHORIZED, &"").ok();
        None
    }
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
        move |socket: SocketRef, ack: AckSender, TryData(payload): TryData<Value>| {
            let ctx = ctx.clone();
            tokio::spawn(async move {
                let action = GlobalAiAction {
                    action: constants::ai::SET_SETTINGS,
                    provider: payload
                        .as_ref()
                        .ok()
                        .and_then(|p| p["text"]["activeProvider"].as_str()),
                    image_provider: payload
                        .as_ref()
                        .ok()
                        .and_then(|p| p["image"]["activeProvider"].as_str()),
                };
                let Some(user) = action.require_admin(&ctx, &socket).await else {
                    ack.send(&Value::Null).ok();
                    return;
                };
                let Ok(payload) = payload.as_ref() else {
                    action.log(Some(&user), "invalid_payload");
                    ack.send(&Value::Null).ok();
                    return;
                };

                // Validate payload
                if let Err(err) = super::ai_validate::validate_set_settings(payload) {
                    action.log(Some(&user), "invalid_payload");
                    socket.emit(constants::ai::ERROR, &err).ok();
                    ack.send(&Value::Null).ok();
                    return;
                }

                match super::ai_config::persist_ai_settings(payload).await {
                    Ok(_) => {
                        action.log(Some(&user), "success");
                        let settings = super::ai_config::get_public_ai_settings();
                        // Keep the event replies for clients without an acknowledgement callback.
                        socket.emit(constants::ai::SET_SETTINGS_SUCCESS, &"").ok();
                        socket.emit(constants::ai::SETTINGS, &settings).ok();
                        ack.send(&settings).ok();
                    }
                    Err(e) => {
                        action.log(Some(&user), "error");
                        socket.emit(constants::ai::ERROR, &e).ok();
                        ack.send(&Value::Null).ok();
                    }
                }
            });
        }
    });

    // ---- SET_KEY ----
    // The answer says whether the key is stored. ai:error names the reason.
    socket.on(constants::ai::SET_KEY, {
        let ctx = ctx.clone();
        move |socket: SocketRef, ack: AckSender, TryData(payload): TryData<Value>| {
            let ctx = ctx.clone();
            tokio::spawn(async move {
                let action = GlobalAiAction {
                    action: constants::ai::SET_KEY,
                    provider: payload.as_ref().ok().and_then(|p| p["providerId"].as_str()),
                    image_provider: None,
                };
                let Some(user) = action.require_admin(&ctx, &socket).await else {
                    ack.send(&false).ok();
                    return;
                };
                let Ok(payload) = payload.as_ref() else {
                    action.log(Some(&user), "invalid_payload");
                    ack.send(&false).ok();
                    return;
                };

                // Validate and extract payload
                let (provider_id, key) = match super::ai_validate::validate_set_key(payload) {
                    Ok(result) => result,
                    Err(err) => {
                        action.log(Some(&user), "invalid_payload");
                        socket.emit(constants::ai::ERROR, &err).ok();
                        ack.send(&false).ok();
                        return;
                    }
                };

                match super::ai_secrets::set_key(&provider_id, key) {
                    Ok(()) => {
                        action.log(Some(&user), "success");
                        socket
                            .emit(
                                constants::ai::SETTINGS,
                                &super::ai_config::get_public_ai_settings(),
                            )
                            .ok();
                        ack.send(&true).ok();
                    }
                    Err(e) => {
                        action.log(Some(&user), "error");
                        socket.emit(constants::ai::ERROR, &e).ok();
                        ack.send(&false).ok();
                    }
                }
            });
        }
    });

    // ---- TEST_PROVIDER ----
    socket.on(constants::ai::TEST_PROVIDER, {
        let ctx = ctx.clone();
        move |socket: SocketRef, TryData(payload): TryData<Value>| {
            let ctx = ctx.clone();
            tokio::spawn(async move {
                let action = GlobalAiAction {
                    action: constants::ai::TEST_PROVIDER,
                    provider: payload.as_ref().ok().and_then(|p| p["providerId"].as_str()),
                    image_provider: None,
                };
                let Some(user) = action.require_admin(&ctx, &socket).await else {
                    return;
                };
                let Ok(payload) = payload.as_ref() else {
                    action.log(Some(&user), "invalid_payload");
                    return;
                };

                if !super::ai_ratelimit::allow_provider_test(user.user_id) {
                    action.log(Some(&user), "rate_limited");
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
                if let Err(err) = super::ai_validate::validate_test_provider(payload) {
                    action.log(Some(&user), "invalid_payload");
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

                // The test uses the active provider; audit the same settings snapshot used for the call.
                let settings = super::ai_config::get_ai_settings();
                let action = GlobalAiAction {
                    provider: settings["text"]["activeProvider"].as_str(),
                    ..action
                };
                match super::ai_provider::generate_text_with_settings(
                    &settings,
                    super::ai_provider::GenerateTextOptions {
                        system: None,
                        prompt: "ping".to_string(),
                        json: false,
                        max_tokens: Some(5),
                        user_id: None,
                        db_pool: None,
                    },
                )
                .await
                {
                    Ok(_) => {
                        action.log(Some(&user), "success");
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
                        action.log(Some(&user), "error");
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
                let request_id = payload
                    .get("requestId")
                    .and_then(Value::as_str)
                    .filter(|id| {
                        (8..=64).contains(&id.len())
                            && id
                                .bytes()
                                .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, b'-' | b'_'))
                    });
                let emit_error = |error: &str| {
                    if let Some(id) = request_id {
                        socket.emit(constants::ai::ERROR, &(error, id)).ok();
                    } else {
                        socket.emit(constants::ai::ERROR, error).ok();
                    }
                };
                let user = match ctx.require_user().await {
                    Some(user) => user,
                    None => {
                        if request_id.is_some() {
                            emit_error("errors:class.unauthorized");
                        }
                        socket.emit(constants::manager::UNAUTHORIZED, &"").ok();
                        return;
                    }
                };

                if payload.get("requestId").is_some() && request_id.is_none() {
                    emit_error("errors:quizz.invalidPayload");
                    return;
                }
                if !super::ai_ratelimit::allow_text_gen(
                    &ctx.client_id,
                    constants::AI::TEXT_GEN_COOLDOWN_MS,
                    constants::AI::TEXT_GEN_MAX_PER_SOCKET,
                ) {
                    emit_error("errors:ai.rateLimited");
                    return;
                }

                // Validate and extract payload
                let (topic, count, language) =
                    match super::ai_validate::validate_generate_quiz(&payload) {
                        Ok(result) => result,
                        Err(err) => {
                            emit_error(&err);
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
                        let mut response = serde_json::json!({ "quizz": quizz });
                        if let Some(id) = request_id {
                            response["requestId"] = Value::String(id.into());
                        }
                        socket.emit(constants::ai::QUIZ_GENERATED, &response).ok();
                    }
                    Err(e) => {
                        emit_error(&e);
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

    #[tokio::test]
    async fn quiz_generation_errors_name_only_correlated_requests() {
        use crate::socket::test_support::{connect_with_role, empty_registry, AbortOnDrop};
        use razzoozle_protocol::constants::ai;
        use serde_json::{json, Value};

        for (client_id, payload, expected) in [
            (
                "r93g-legacy-ai",
                json!({}),
                json!([ai::ERROR, "errors:ai.invalidRequest"]),
            ),
            (
                "r93g-named-ai",
                json!({"requestId": "r93g-generation"}),
                json!([ai::ERROR, "errors:ai.invalidRequest", "r93g-generation"]),
            ),
        ] {
            let (client, socket, ctx, server) =
                connect_with_role(1, "admin", client_id, empty_registry().await).await;
            let _server = AbortOnDrop(server);
            super::register(&socket, ctx);
            client.emit(ai::GENERATE_QUIZ, payload).await;
            let packets = client.poll_packets().await;
            let replies: Vec<Value> = packets
                .split('\u{1e}')
                .filter_map(|packet| packet.strip_prefix("42"))
                .map(|packet| serde_json::from_str(packet).unwrap())
                .collect();
            assert!(replies.contains(&expected), "{replies:?}");
        }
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

    #[tokio::test]
    async fn set_settings_acknowledges_each_write_and_keeps_legacy_events() {
        use crate::socket::test_support::{connect_with_role, empty_registry, AbortOnDrop};
        use razzoozle_protocol::constants::ai;
        use serde_json::{json, Value};

        const PROBE: &str = "RAZZOOZLE_SET_SETTINGS_PROBE";
        if std::env::var_os(PROBE).is_none() {
            let temp = tempfile::tempdir().unwrap();
            std::fs::create_dir(temp.path().join("config")).unwrap();
            let output = std::process::Command::new(std::env::current_exe().unwrap())
                .args([
                    "--exact",
                    "socket::ai::tests::set_settings_acknowledges_each_write_and_keeps_legacy_events",
                ])
                .env(PROBE, "1")
                .current_dir(temp.path())
                .output()
                .unwrap();
            let report = String::from_utf8_lossy(&output.stdout);
            assert!(
                output.status.success() && report.contains("1 passed"),
                "{report}"
            );
            return;
        }

        let (client, socket, ctx, server) =
            connect_with_role(1, "admin", "settings-ack", empty_registry().await).await;
        let _server = AbortOnDrop(server);
        super::register(&socket, ctx);

        // Empty provider lists allow saving without looking up any key.
        let settings = json!({
            "text": { "activeProvider": "off", "providers": [] },
            "image": { "activeProvider": "off", "providers": [] },
        });
        client.emit(ai::SET_SETTINGS, settings.clone()).await;
        let mut events = client.poll_events().await;
        if !events.iter().any(|(event, _)| event == ai::SETTINGS) {
            events.extend(client.poll_events().await);
        }
        assert!(events.contains(&(ai::SET_SETTINGS_SUCCESS.into(), json!(""))));
        assert!(events.contains(&(ai::SETTINGS.into(), settings.clone())));

        for (payload, expected) in [(settings.clone(), settings), (json!({}), Value::Null)] {
            client.emit_with_ack(ai::SET_SETTINGS, Some(payload)).await;
            let replies = tokio::time::timeout(std::time::Duration::from_secs(2), async {
                loop {
                    let packets = client.poll_packets().await;
                    if let Some(ack) = packets.split('\u{1e}').find_map(|p| p.strip_prefix("431")) {
                        break serde_json::from_str::<Value>(ack).unwrap();
                    }
                }
            })
            .await
            .expect("missing settings acknowledgement");
            assert_eq!(replies, json!([expected]));
        }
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

    /// The console keeps the typed key until this answer. Runs in a child process
    /// with its own CONFIG_PATH, so no real key file is touched.
    #[tokio::test]
    async fn set_key_acknowledges_whether_the_key_is_stored() {
        use crate::socket::test_support::{connect_with_role, empty_registry, AbortOnDrop};
        use razzoozle_protocol::constants::ai;

        const PROBE: &str = "RAZZOOZLE_SET_KEY_PROBE";
        if std::env::var_os(PROBE).is_none() {
            let config = std::env::temp_dir().join(format!("rzz-key-{}", uuid::Uuid::new_v4()));
            let output = std::process::Command::new(std::env::current_exe().unwrap())
                .args([
                    "--exact",
                    "socket::ai::tests::set_key_acknowledges_whether_the_key_is_stored",
                ])
                .env(PROBE, "1")
                .env("CONFIG_PATH", &config)
                .output()
                .unwrap();
            std::fs::remove_dir_all(&config).ok();
            let report = String::from_utf8_lossy(&output.stdout);
            assert!(output.status.success(), "{report}");
            assert!(report.contains("1 passed"), "{report}");
            return;
        }

        let registry = empty_registry().await;
        for (user_id, role, provider, stored) in [
            (1, "admin", "openai", true),
            (1, "admin", "invalid/provider", false),
            (7, "lehrkraft", "openai", false),
        ] {
            let (client, socket, ctx, server) =
                connect_with_role(user_id, role, "key-ack", registry.clone()).await;
            let _server = AbortOnDrop(server);
            super::register(&socket, ctx);
            let payload = serde_json::json!({"providerId": provider, "key": "test-only"});
            client.emit_with_ack(ai::SET_KEY, Some(payload)).await;
            let mut packets = String::new();
            while !packets.contains("431[") {
                packets += &client.poll_packets().await;
            }
            assert!(
                packets.contains(&format!("431[{stored}]")),
                "{role} {provider}: {packets}"
            );
        }
        assert!(crate::socket::ai_secrets::has_key("openai").unwrap());
    }

    #[tokio::test]
    async fn p1_ai_events_reject_teacher_and_keep_settings() {
        use crate::socket::test_support::{
            capture_logs, captured_logs, connect_with_role, empty_registry, AbortOnDrop,
        };
        use razzoozle_protocol::constants::{ai, manager};
        use tokio::sync::Mutex;

        static LOCK: Mutex<()> = Mutex::const_new(());
        let _lock = LOCK.lock().await;
        capture_logs();
        let file = SettingsFile::snapshot();
        let registry = empty_registry().await;

        let (teacher, teacher_socket, teacher_ctx, teacher_server) =
            connect_with_role(7, "lehrkraft", "p1-ai-teacher", registry.clone()).await;
        let _teacher_server = AbortOnDrop(teacher_server);
        super::register(&teacher_socket, teacher_ctx);
        teacher.emit(ai::SET_SETTINGS, settings_payload()).await;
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
        assert!(teacher_test
            .iter()
            .any(|(event, _)| event == manager::UNAUTHORIZED));
        assert!(
            teacher_test
                .iter()
                .all(|(event, _)| event != ai::TEST_RESULT),
            "teacher reached the provider test: {teacher_test:?}"
        );

        // A denied request must not log the supplied key or arbitrary provider text.
        teacher
            .emit(
                ai::SET_KEY,
                serde_json::json!({
                    "providerId": "untrusted-provider-text", "key": "test-only-key-material"
                }),
            )
            .await;
        assert!(teacher
            .poll_events()
            .await
            .iter()
            .any(|(event, _)| event == manager::UNAUTHORIZED));

        let (admin, admin_socket, admin_ctx, admin_server) =
            connect_with_role(1, "admin", "p1-ai-admin", registry).await;
        let _admin_server = AbortOnDrop(admin_server);
        super::register(&admin_socket, admin_ctx);
        admin.emit(ai::SET_SETTINGS, serde_json::json!({})).await;
        let admin_settings = admin.poll_events().await;
        assert!(
            admin_settings.iter().any(|(event, _)| event == ai::ERROR),
            "admin did not pass the gate: {admin_settings:?}"
        );
        assert!(admin_settings
            .iter()
            .all(|(event, _)| event != manager::UNAUTHORIZED));
        assert_eq!(std::fs::read(file.path).ok(), file.before);

        // The unsafe provider ID makes set_key fail before it reads any key file.
        admin
            .emit(
                ai::SET_KEY,
                serde_json::json!({"providerId": "invalid/provider", "key": "test-only-key-material"}),
            )
            .await;
        assert!(admin
            .poll_events()
            .await
            .iter()
            .any(|(event, _)| event == ai::ERROR));

        admin
            .emit(ai::TEST_PROVIDER, serde_json::json!({ "providerId": "" }))
            .await;
        let admin_test = admin.poll_events().await;
        assert!(
            admin_test
                .iter()
                .any(|(event, payload)| { event == ai::TEST_RESULT && payload["ok"] == false }),
            "admin provider test did not stay on this server: {admin_test:?}"
        );
        assert!(admin_test
            .iter()
            .all(|(event, _)| event != manager::UNAUTHORIZED));

        let logs = captured_logs();
        let logged = |account_id, action, result| {
            logs.lines()
                .filter(|line| {
                    line.contains("global AI action")
                        && line.contains(&format!("account_id={account_id}"))
                        && line.contains(&format!("action=\"{action}\""))
                        && line.contains(&format!("result=\"{result}\""))
                })
                .count()
        };
        assert_eq!(logged(7, ai::SET_SETTINGS, "denied"), 1);
        assert_eq!(logged(7, ai::SET_KEY, "denied"), 1);
        assert_eq!(logged(7, ai::TEST_PROVIDER, "denied"), 1);
        assert_eq!(logged(1, ai::SET_SETTINGS, "invalid_payload"), 1);
        assert_eq!(logged(1, ai::SET_KEY, "error"), 1);
        assert_eq!(logged(1, ai::TEST_PROVIDER, "invalid_payload"), 1);
        assert!(logs.contains("provider=\"local\""));
        assert!(logs.contains("provider=\"custom-sha256:"));
        assert!(!logs.contains("untrusted-provider-text"));
        assert!(!logs.contains("invalid/provider"));
        assert!(!logs.contains("test-only-key-material"));
    }

    #[tokio::test]
    async fn provider_test_limits_the_account_across_browsers() {
        use crate::socket::test_support::{connect_with_role, empty_registry, AbortOnDrop};
        use razzoozle_protocol::constants::ai;

        let registry = empty_registry().await;
        for (account_id, client_id, limited) in [
            (83101, "na4-ai-first", false),
            (83101, "na4-ai-second", true),
            (83102, "na4-ai-first", false),
        ] {
            let (client, socket, ctx, server) =
                connect_with_role(account_id, "admin", client_id, registry.clone()).await;
            let _server = AbortOnDrop(server);
            super::register(&socket, ctx);
            // Exercise auth and the limiter without making a provider request.
            client
                .emit(ai::TEST_PROVIDER, serde_json::json!({ "providerId": "" }))
                .await;
            let events = client.poll_events().await;
            let result = events
                .iter()
                .find(|(event, _)| event == ai::TEST_RESULT)
                .unwrap();
            assert_eq!(result.1["ok"], false);
            let expected = if limited {
                "errors:ai.rateLimited"
            } else {
                "errors:ai.invalidRequest"
            };
            assert_eq!(result.1["message"], expected);
        }
    }
}
