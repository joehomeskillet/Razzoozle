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
                // Coarse server-wide ceiling FIRST: it has no per-user side effect, whereas
                // the per-client check below increments the user's counter. Checking the
                // global ceiling first means tripping it never burns a legit user's personal
                // 3/60s budget (defense-in-depth against many distinct clients flooding).
                if !RATE_LIMITER.check_global_submission_rate() {
                    send_error("errors:submission.rateLimited");
                    return;
                }

                // Per-client throttle keyed by the DURABLE clientId so a reconnect does NOT
                // reset the quota (socket.id changed on every reconnect → trivial bypass).
                // Uses dedicated submission rate limit (3/60s per client), NOT the shared
                // solo-quiz limiter (120/min).
                if !RATE_LIMITER.check_submission_rate(&ctx.client_id) {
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

                match db::accept_public_submission(&ctx.db_pool, &id, None, || {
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
    use super::submit_question_input_rejected;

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
