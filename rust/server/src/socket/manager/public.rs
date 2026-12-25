//! MANAGER.GET_THEME, SUBMIT_QUESTION — public/unauthenticated handlers

use super::super::validation;
use super::super::HandlerCtx;
use crate::db;
use crate::http::RATE_LIMITER;
use lazy_static::lazy_static;
use razzoozle_protocol::constants;
use razzoozle_protocol::manager::SubmissionCategory;
use socketioxide::extract::{Data, SocketRef};

// Default theme constant (mirrors Node's DEFAULT_THEME from packages/common/src/types/theme.ts)
lazy_static! {
    static ref DEFAULT_THEME: serde_json::Value = serde_json::json!({
        "style": "flat",
        "colorPrimary": "#7c3aed",
        "colorSecondary": "#2e1065",
        "colorText": "#ffffff",
        "answerColors": ["#E69F00", "#56B4E9", "#3DBFA0", "#CC79A7"],
        "answerTextColor": "#0B0B12",
        "accentColor": "#ff9900",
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
            "red": "#ef4444",
            "blue": "#3b82f6",
            "green": "#22c55e",
            "yellow": "#facc15"
        },
        "tierColors": {
            "bronze": "#b45309",
            "silver": "#9ca3af",
            "gold": "#eab308",
            "diamant": "#38bdf8"
        },
        "stateColors": {
            "correct": "#22c55e",
            "wrong": "#ef4444"
        },
        "rankColors": {
            "up": "#10b981",
            "down": "#f43f5e"
        },
        "timerUrgent": "#ff3b30",
        "streakColor": "#b45309",
        "surfaceMuted": "#374151",
        "footerColors": {
            "bg": "#ffffff",
            "text": "#1f2937"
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
            "tierDiamant": null
        },
        "customCssEnabled": false,
        "customJsEnabled": false,
        "skeletonVersion": 0
    });
}

pub fn get_default_theme() -> serde_json::Value {
    DEFAULT_THEME.clone()
}
pub fn register(socket: &SocketRef, ctx: HandlerCtx) {
    register_get_theme(socket, ctx.clone());
    register_submit_question(socket, ctx);
}

fn register_get_theme(socket: &SocketRef, _ctx: HandlerCtx) {
    socket.on(constants::manager::GET_THEME, {
        move |socket: SocketRef| {
            tokio::spawn(async move {
                let theme_path = "config/theme/theme.json";

                let theme = match tokio::fs::read_to_string(theme_path).await {
                    Ok(contents) => {
                        match serde_json::from_str::<serde_json::Value>(&contents) {
                            Ok(parsed) => {
                                // Merge with DEFAULT_THEME for any missing top-level keys
                                if let Some(obj) = parsed.as_object() {
                                    let mut merged = DEFAULT_THEME.clone();
                                    if let Some(merged_obj) = merged.as_object_mut() {
                                        for (key, val) in obj {
                                            merged_obj.insert(key.clone(), val.clone());
                                        }
                                    }
                                    merged
                                } else {
                                    DEFAULT_THEME.clone()
                                }
                            }
                            Err(_) => DEFAULT_THEME.clone(),
                        }
                    }
                    Err(_) => DEFAULT_THEME.clone(),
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
    use super::{register_submit_question, submit_question_input_rejected};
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
        let first = db::get_submissions_full(&db_pool, Some(teachers[0])).await;
        let second = db::get_submissions_full(&db_pool, Some(teachers[1])).await;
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
