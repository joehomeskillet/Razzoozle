//! MANAGER.GET_THEME, SUBMIT_QUESTION — public/unauthenticated handlers

use super::super::validation;
use super::super::HandlerCtx;
use crate::db;
use crate::http::RATE_LIMITER;
use lazy_static::lazy_static;
use razzoozle_protocol::constants;
use razzoozle_protocol::manager::SubmissionCategory;
use serde_json::{json, Value};
use socketioxide::extract::{AckSender, Data, SocketRef, TryData};

// Default theme constant (mirrors Node's DEFAULT_THEME from packages/common/src/types/theme.ts)
lazy_static! {
    static ref DEFAULT_THEME: serde_json::Value = serde_json::json!({
        "style": "flat",
        "designVersion": 2,
        "colorPrimary": "#0C3149",
        "colorSecondary": "#00696C",
        "colorText": "#ffffff",
        "answerColors": ["#E69F00", "#56B4E9", "#22B189", "#CC79A7"],
        "answerTextColor": "#0B0B12",
        "accentColor": "#FFD264",
        "radius": 16,
        "scrim": 0,
        "appTitle": null,
        "logo": null,
        "showBranding": true,
        "backgrounds": {
            "auth": null,
            "managerGame": null,
            "playerGame": null,
            "animated": {
                "auth": {
                    "type": "creamBackdrop",
                    "speed": 1,
                    "intensity": 1,
                    "iconCount": 12,
                    "color": ""
                },
                "managerGame": {
                    "type": "creamBackdrop",
                    "speed": 1,
                    "intensity": 1,
                    "iconCount": 12,
                    "color": ""
                },
                "playerGame": {
                    "type": "creamBackdrop",
                    "speed": 1,
                    "intensity": 1,
                    "iconCount": 12,
                    "color": ""
                }
            },
            "animatedCss": ""
        },
        "teamColors": {
            "red": "#A32E2E",
            "blue": "#2858A7",
            "green": "#46545F",
            "yellow": "#855510"
        },
        "tierColors": {
            "bronze": "#b45309",
            "silver": "#9ca3af",
            "gold": "#eab308",
            "diamant": "#38bdf8"
        },
        "stateColors": {
            "correct": "#007353",
            "wrong": "#9C2632"
        },
        "rankColors": {
            "up": "#007353",
            "down": "#9C2632"
        },
        "timerUrgent": "#8F201A",
        "streakColor": "#b45309",
        "surfaceMuted": "#CEDCDE",
        "footerColors": {
            "bg": "#0C3149",
            "text": "#CBE0E9"
        },
        "animation": {
            "springStiffness": 300,
            "springDamping": 24,
            "durationScale": 1,
            "staggerScale": 1
        },
        "sounds": {
            "answersMusic": null,
            "answersSound": null,
            "podiumThree": null,
            "podiumSecond": null,
            "podiumFirst": null,
            "podiumSnearRoll": null,
            "results": null,
            "show": null,
            "boump": null,
            "tierBronze": null,
            "tierSilver": null,
            "tierGold": null,
            "tierDiamant": null,
            "flowerFertilizer": null,
            "flowerSunbeam": null,
            "flowerAcidRain": null
        },
        "customCssEnabled": false,
        "customJsEnabled": false,
        "skeletonVersion": 0
    });
}

pub fn get_default_theme() -> serde_json::Value {
    let mut theme = DEFAULT_THEME.clone();
    theme["soundMode"] = serde_json::json!("normal");
    theme["motionMode"] = serde_json::json!("normal");
    theme
}

/// Fill the top-level keys a stored theme leaves out. Without `designVersion` it
/// predates today's defaults: clients replace its old ones (theme-legacy.ts), so
/// the merge must not mark it as current.
fn with_default_keys(stored: &serde_json::Value) -> serde_json::Value {
    let mut merged = get_default_theme();
    if let (Some(merged), Some(stored)) = (merged.as_object_mut(), stored.as_object()) {
        merged.remove("designVersion");
        for (key, val) in stored {
            merged.insert(key.clone(), val.clone());
        }
    }
    merged
}

pub fn register(socket: &SocketRef, ctx: HandlerCtx) {
    register_get_theme(socket, ctx.clone());
    socket.on(constants::manager::CHECK_SUBMIT_LINK, {
        let pool = ctx.db_pool.clone();
        move |ack: AckSender, TryData(payload): TryData<Value>| {
            let pool = pool.clone();
            tokio::spawn(async move {
                let payload = payload.unwrap_or(Value::Null);
                let result = match payload["token"]
                    .as_str()
                    .filter(|token| !token.is_empty() && !token.contains('\0'))
                {
                    Some(token) => match db::users::owner_by_submit_token(&pool, token).await {
                        Ok(owner) => json!({ "ok": owner.is_some() }),
                        Err(_) => json!({ "error": "errors:generic.description" }),
                    },
                    None => json!({ "ok": false }),
                };
                ack.send(&result).ok();
            });
        }
    });
    register_submit_question(socket, ctx);
}

fn register_get_theme(socket: &SocketRef, _ctx: HandlerCtx) {
    socket.on(constants::manager::GET_THEME, {
        move |socket: SocketRef| {
            tokio::spawn(async move {
                let theme_path = "config/theme/theme.json";

                let theme = match tokio::fs::read_to_string(theme_path).await {
                    Ok(contents) => serde_json::from_str(&contents)
                        .map_or_else(|_| get_default_theme(), |stored| with_default_keys(&stored)),
                    Err(_) => get_default_theme(),
                };

                socket.emit(constants::manager::THEME, &theme).ok();
            });
        }
    });
}

/// Same name rule as `http::submit`: minimum of two scalars after trim, cap 100.
fn submit_question_input_rejected(
    submitted_by: &str,
    q_text: &str,
    question: &serde_json::Value,
    question_bytes: usize,
) -> bool {
    crate::http::submitted_by_rejected(submitted_by)
        || q_text.is_empty()
        || q_text.chars().count() > 1000
        || !question.is_object()
        || question_bytes > 16_384
}

fn register_submit_question(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::manager::SUBMIT_QUESTION, {
        let ctx = ctx.clone();

        move |socket: SocketRef, Data::<serde_json::Value>(payload)| {
            let ctx = ctx.clone();

            tokio::spawn(async move {
                let provided_id = payload.get("id").and_then(|id| id.as_str());
                let send_error = |message: &str| {
                    if let Some(id) = provided_id {
                        socket.emit(constants::manager::SUBMISSION_ERROR, &(message, id))
                    } else {
                        socket.emit(constants::manager::SUBMISSION_ERROR, message)
                    }
                    .ok();
                };
                // Keyed by the DURABLE clientId so a reconnect does NOT reset the quota
                // (socket.id changed on every reconnect → trivial bypass). REST uses the
                // same budget, see http::submit.
                // The prefix keeps a self-chosen clientId out of the "ip:" budgets of REST.
                let client = format!("client:{}", ctx.client_id);
                if !RATE_LIMITER.check_public_submission_rate(&client) {
                    send_error("errors:submission.rateLimited");
                    return;
                }

                if payload
                    .get("id")
                    .is_some_and(|id| !id.is_null() && !id.is_string())
                {
                    send_error("errors:submission.invalid");
                    return;
                }
                let id = match db::resolve_submission_id(provided_id) {
                    Ok(id) => id,
                    Err(key) => {
                        send_error(key);
                        return;
                    }
                };

                // The link of a teacher names the owner. An unknown link must not fall
                // back to a submission without an owner, which only admins see. Only a
                // missing field is a guest: the form leaves it out without a link.
                let owner_id = match payload.get("token") {
                    None => None,
                    Some(token) => {
                        let token = token.as_str().unwrap_or_default();
                        match db::users::owner_by_submit_token(&ctx.db_pool, token).await {
                            Ok(Some(owner_id)) => Some(owner_id),
                            Ok(None) => {
                                send_error("errors:submission.unknownLink");
                                return;
                            }
                            Err(_) => {
                                send_error("errors:submission.saveFailed");
                                return;
                            }
                        }
                    }
                };

                match db::accept_public_submission(&ctx.db_pool, &id, owner_id, || {
                    validate_submission(&payload)
                })
                .await
                {
                    Ok(()) => {
                        socket
                            .emit(
                                constants::manager::SUBMIT_SUCCESS,
                                &serde_json::json!({"id": provided_id}),
                            )
                            .ok();
                    }
                    Err(db::AcceptSubmissionError::QueueFull) => {
                        send_error("errors:submission.queueFull");
                    }
                    Err(db::AcceptSubmissionError::Invalid(key)) => {
                        send_error(key);
                    }
                    Err(db::AcceptSubmissionError::Store(_)) => {
                        send_error("errors:submission.saveFailed");
                    }
                }
            });
        }
    });
}

fn validate_submission(payload: &serde_json::Value) -> Result<db::PublicSubmission, &'static str> {
    // The sender fits VARCHAR(100), and the question text and full object are bounded.
    let submitted_by = payload["submittedBy"].as_str().unwrap_or("").trim();
    let mut question = payload["question"].clone();
    let q_text = question["question"].as_str().unwrap_or("").trim();
    let question_bytes = serde_json::to_string(&question)
        .map(|s| s.len())
        .unwrap_or(usize::MAX);
    if submit_question_input_rejected(submitted_by, q_text, &question, question_bytes) {
        return Err("errors:submission.invalid");
    }
    validation::validate_and_normalize_question(&mut question)?;

    // Guest submissions accept only the known public categories.
    let category = &payload["category"];
    if !category.is_null()
        && serde_json::from_value::<SubmissionCategory>(category.clone()).is_err()
    {
        return Err("errors:submission.invalid");
    }
    Ok(db::PublicSubmission {
        submitted_by: submitted_by.to_owned(),
        question,
        category: category.as_str().map(str::to_owned),
    })
}

#[cfg(test)]
mod tests {
    use super::{
        get_default_theme, register_submit_question, submit_question_input_rejected,
        with_default_keys,
    };
    use crate::db;
    use crate::socket::test_support::{connect_with_role, empty_registry, AbortOnDrop};
    use razzoozle_protocol::constants::manager as events;
    use serde_json::json;

    fn submission(id: &str, token: Option<serde_json::Value>) -> serde_json::Value {
        let mut payload = json!({
            "id": id,
            "submittedBy": "Anna",
            "question": {
                "question": "Was ist zwei plus zwei?",
                "type": "choice",
                "answers": ["3", "4"],
                "solutions": [1],
                "cooldown": 5,
                "time": 20
            }
        });
        if let Some(token) = token {
            payload["token"] = token;
        }
        payload
    }

    #[tokio::test]
    async fn unknown_link_is_refused_early() {
        let (client, socket, mut ctx, server) =
            connect_with_role(1, "user", "link-check", empty_registry().await).await;
        let _server = AbortOnDrop(server);
        ctx.session_token = None;
        super::register(&socket, ctx);
        for token in [json!("missing"), json!(""), json!(null), json!(42)] {
            client
                .emit_with_ack("manager:checkSubmitLink", Some(json!({ "token": token })))
                .await;
            assert_eq!(client.poll_packets().await, r#"431[{"ok":false}]"#);
        }
    }

    #[tokio::test]
    async fn e026_link_check_distinguishes_database_failure() {
        let (client, socket, mut ctx, server) =
            connect_with_role(1, "user", "unavailable-link-check", empty_registry().await).await;
        let _server = AbortOnDrop(server);
        ctx.session_token = None;
        ctx.db_pool = crate::socket::test_support::closed_pool().await;
        super::register(&socket, ctx);
        client
            .emit_with_ack(
                events::CHECK_SUBMIT_LINK,
                Some(json!({ "token": "example" })),
            )
            .await;
        assert_eq!(
            client.poll_packets().await,
            r#"431[{"error":"errors:generic.description"}]"#
        );
    }

    #[tokio::test]
    async fn third_image_does_not_block_sending() {
        let key = "submission-image-budget";
        let (client, socket, mut ctx, server) =
            connect_with_role(1, "user", key, empty_registry().await).await;
        let _server = AbortOnDrop(server);
        ctx.session_token = None;
        crate::media_ai::register(&socket, ctx.registry.clone(), key.into(), None);
        super::register(&socket, ctx);
        for attempt in 0..4 {
            // Stop after rate limiting, before writing any image.
            client.emit(events::SUBMIT_UPLOAD_IMAGE, json!({})).await;
            let error = if attempt == 3 {
                "errors:submission.rateLimited"
            } else {
                "errors:media.invalidDataUrl"
            };
            assert_eq!(
                client.poll_events().await,
                vec![(events::IMAGE_ERROR.into(), json!(error))]
            );
        }
        client
            .emit(events::SUBMIT_QUESTION, submission("after-images", None))
            .await;
        assert_eq!(
            client.poll_events().await,
            vec![(
                events::SUBMISSION_ERROR.into(),
                json!("errors:submission.saveFailed")
            )]
        );
    }

    // theme.test.ts in packages/common compares DEFAULT_THEME with the same file.
    #[test]
    fn default_theme_matches_common_fixture() {
        let shared: serde_json::Value = serde_json::from_str(include_str!(
            "../../../../../packages/common/src/validators/__fixtures__/theme-default.json"
        ))
        .unwrap();
        let mut theme = get_default_theme();
        // Only old clients read the style.
        theme.as_object_mut().unwrap().remove("style");
        assert_eq!(theme, shared);
        assert_eq!(theme.get("characterMode"), None);
    }

    #[test]
    fn theme_with_defaults_keeps_only_an_explicit_character_mode() {
        for mode in ["off", "reduced", "full"] {
            let theme = with_default_keys(&json!({ "characterMode": mode }));
            let typed: razzoozle_protocol::theme::Theme = serde_json::from_value(theme).unwrap();
            assert_eq!(serde_json::to_value(typed).unwrap()["characterMode"], mode);
        }
        let old = with_default_keys(&json!({ "logo": "/theme/school.svg" }));
        assert_eq!(old.get("characterMode"), None);
        let typed: razzoozle_protocol::theme::Theme = serde_json::from_value(old).unwrap();
        assert_eq!(
            serde_json::to_value(typed).unwrap().get("characterMode"),
            None
        );
    }

    #[test]
    fn only_a_current_design_keeps_the_version_of_the_default() {
        let old = with_default_keys(&json!({ "colorPrimary": "#7c3aed" }));
        assert_eq!(old["colorPrimary"], "#7c3aed");
        assert_eq!(old["accentColor"], get_default_theme()["accentColor"]);
        assert_eq!(old.get("designVersion"), None);

        let current = json!({ "colorPrimary": "#7c3aed", "designVersion": 2 });
        assert_eq!(with_default_keys(&current)["designVersion"], 2);
        assert_eq!(with_default_keys(&json!([]))["designVersion"], 2);
    }

    /// A link that names no teacher must never fall back to a submission without an owner.
    #[tokio::test]
    async fn a_submission_with_an_unknown_link_is_refused() {
        // No token reaches the store, which has no database here.
        for (case, token, expected) in [
            (
                "unknown",
                Some(json!("nobody")),
                "errors:submission.unknownLink",
            ),
            ("empty", Some(json!("")), "errors:submission.unknownLink"),
            ("number", Some(json!(42)), "errors:submission.unknownLink"),
            ("null", Some(json!(null)), "errors:submission.unknownLink"),
            ("none", None, "errors:submission.saveFailed"),
        ] {
            let (client, socket, ctx, server) = connect_with_role(
                91_010,
                "user",
                &format!("submit-link-{case}"),
                empty_registry().await,
            )
            .await;
            let _server = AbortOnDrop(server);
            register_submit_question(&socket, ctx);
            client
                .emit(events::SUBMIT_QUESTION, submission("link", token))
                .await;
            assert_eq!(
                client.poll_events().await,
                vec![(events::SUBMISSION_ERROR.to_string(), json!(expected))],
                "{case}"
            );
        }
    }

    #[tokio::test]
    #[ignore = "requires disposable PostgreSQL"]
    async fn a_submission_over_the_link_reaches_only_that_teacher() {
        let pool = crate::migrate::tests::disposable_test_pool().await;
        let db_pool = Some(pool.clone());
        let run = uuid::Uuid::new_v4().simple().to_string();
        let mut teachers = Vec::new();
        for name in ["a", "b"] {
            let username = format!("link-{name}-{run}");
            teachers.push(
                db::users::create_user(&pool, &username, "test-only", "lehrkraft")
                    .await
                    .unwrap(),
            );
        }
        let token = db::users::get_submit_token(&db_pool, teachers[0])
            .await
            .unwrap();

        let (client, socket, mut ctx, server) =
            connect_with_role(91_011, "user", &run, empty_registry().await).await;
        let _server = AbortOnDrop(server);
        ctx.db_pool = db_pool.clone();
        register_submit_question(&socket, ctx);
        let mut replies = Vec::new();
        for (id, token) in [
            ("known", json!(token)),
            ("unknown", json!("nobody")),
            ("null", json!(null)),
        ] {
            client
                .emit(
                    events::SUBMIT_QUESTION,
                    submission(&format!("{id}-{run}"), Some(token)),
                )
                .await;
            replies.extend(
                client
                    .poll_events()
                    .await
                    .into_iter()
                    .map(|(event, _)| event),
            );
        }
        let first = db::get_submissions_full(&db_pool, Some(teachers[0]))
            .await
            .unwrap();
        let second = db::get_submissions_full(&db_pool, Some(teachers[1]))
            .await
            .unwrap();
        let stored: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM submissions WHERE id LIKE $1")
            .bind(format!("%{run}"))
            .fetch_one(&pool)
            .await
            .unwrap();

        sqlx::query("DELETE FROM submissions WHERE owner_id = ANY($1)")
            .bind(&teachers)
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("DELETE FROM users WHERE id = ANY($1)")
            .bind(&teachers)
            .execute(&pool)
            .await
            .unwrap();

        assert_eq!(
            replies,
            [
                events::SUBMIT_SUCCESS,
                events::SUBMISSION_ERROR,
                events::SUBMISSION_ERROR
            ]
        );
        assert_eq!((first.len(), second.len(), stored), (1, 0, 1));
    }

    fn question() -> (serde_json::Value, usize) {
        let question = serde_json::json!({ "question": "Was ist zwei plus zwei?" });
        let bytes = serde_json::to_string(&question).unwrap().len();
        (question, bytes)
    }

    #[test]
    fn submit_question_rejects_a_name_shorter_than_two_after_trim() {
        let (question, bytes) = question();
        let text = "Was ist zwei plus zwei?";
        assert!(submit_question_input_rejected(
            " A ", text, &question, bytes
        ));
        assert!(submit_question_input_rejected("😀", text, &question, bytes));
        assert!(!submit_question_input_rejected(
            "Li", text, &question, bytes
        ));
        assert!(!submit_question_input_rejected(
            &"a".repeat(100),
            text,
            &question,
            bytes
        ));
        assert!(submit_question_input_rejected(
            &"a".repeat(101),
            text,
            &question,
            bytes
        ));
    }
}
