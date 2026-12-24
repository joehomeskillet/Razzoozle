//! MANAGER SUBMISSION HANDLERS
//!
//! LIST_SUBMISSIONS — fetch full submissions for moderation panel
//! EDIT_SUBMISSION — validate and update submission question
//! APPROVE_SUBMISSION — approve to quiz or catalog
//! REJECT_SUBMISSION — reject with optional reason/category

use super::super::validation;
use super::super::HandlerCtx;
use super::config_helper;
use crate::db;
use razzoozle_protocol::constants;
use razzoozle_protocol::manager::SubmissionCategory;
use socketioxide::extract::{Data, SocketRef};

pub fn register(socket: &SocketRef, ctx: HandlerCtx) {
    register_list_submissions(socket, ctx.clone());
    register_edit_submission(socket, ctx.clone());
    register_approve_submission(socket, ctx.clone());
    register_reject_submission(socket, ctx.clone());
}

fn register_list_submissions(socket: &SocketRef, ctx: HandlerCtx) {
    // No-payload event: signature is `move |socket: SocketRef|` (a `Data` extractor
    // on a no-arg emit silently blocks invocation in socketioxide).
    socket.on(constants::manager::LIST_SUBMISSIONS, {
        let ctx = ctx.clone();

        move |socket: SocketRef| {
            let ctx = ctx.clone();

            tokio::spawn(async move {
                let user = match ctx.require_user().await {
                    Some(user) => user,
                    None => {
                        socket
                            .emit(constants::manager::UNAUTHORIZED, &serde_json::json!([]))
                            .ok();
                        return;
                    }
                };
                let me = if user.role == "admin" {
                    None
                } else {
                    Some(user.user_id)
                };

                let subs = db::get_submissions_full(&ctx.db_pool, me).await;
                socket
                    .emit(constants::manager::SUBMISSIONS_DATA, &subs)
                    .ok();
            });
        }
    });
}

fn register_edit_submission(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::manager::EDIT_SUBMISSION, {
        let ctx = ctx.clone();

        move |socket: SocketRef, Data::<serde_json::Value>(payload)| {
            let ctx = ctx.clone();

            tokio::spawn(async move {
                let user = match ctx.require_user().await {
                    Some(user) => user,
                    None => {
                        socket
                            .emit(constants::manager::UNAUTHORIZED, &serde_json::json!([]))
                            .ok();
                        return;
                    }
                };
                let me = if user.role == "admin" {
                    None
                } else {
                    Some(user.user_id)
                };

                // Extract id and question from payload
                let id = match payload.get("id").and_then(|v| v.as_str()) {
                    Some(i) => i.to_string(),
                    None => {
                        socket
                            .emit(
                                constants::manager::SUBMISSION_ERROR,
                                "errors:submission.invalidId",
                            )
                            .ok();
                        return;
                    }
                };

                let mut question = match payload.get("question") {
                    Some(q) if q.is_object() => q.clone(),
                    _ => {
                        socket
                            .emit(
                                constants::manager::SUBMISSION_ERROR,
                                "errors:submission.invalidQuestion",
                            )
                            .ok();
                        return;
                    }
                };

                // Check submission exists
                if db::get_submission_by_id(&ctx.db_pool, &id, me)
                    .await
                    .is_none()
                {
                    socket
                        .emit(
                            constants::manager::SUBMISSION_ERROR,
                            "errors:submission.notFound",
                        )
                        .ok();
                    return;
                }

                // Full questionValidator parity (Node emits issue.message = i18n key)
                if let Err(key) = validation::validate_and_normalize_question(&mut question) {
                    socket.emit(constants::manager::SUBMISSION_ERROR, key).ok();
                    return;
                }

                // Update submission with the new question (owner-scoped)
                let patch = serde_json::json!({ "question": question });

                match db::update_submission(&ctx.db_pool, &id, &patch, me).await {
                    Ok(n) if n > 0 => {
                        // Round-trip config back to client
                        config_helper::build_and_emit_config(&socket, &ctx).await;
                    }
                    Ok(_) => {
                        socket
                            .emit(constants::manager::UNAUTHORIZED, &serde_json::json!([]))
                            .ok();
                    }
                    Err(e) => {
                        socket.emit(constants::manager::SUBMISSION_ERROR, &e).ok();
                    }
                }
            });
        }
    });
}

fn register_approve_submission(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::manager::APPROVE_SUBMISSION, {
        let ctx = ctx.clone();

        move |socket: SocketRef, Data::<serde_json::Value>(payload)| {
            let ctx = ctx.clone();

            tokio::spawn(async move {
                let user = match ctx.require_user().await {
                    Some(user) => user,
                    None => {
                        socket
                            .emit(constants::manager::UNAUTHORIZED, &serde_json::json!([]))
                            .ok();
                        return;
                    }
                };
                let me = if user.role == "admin" {
                    None
                } else {
                    Some(user.user_id)
                };

                // Extract id, quizzId (optional), toCatalog (optional)
                let id = match payload.get("id").and_then(|v| v.as_str()) {
                    Some(i) => i.to_string(),
                    None => {
                        socket
                            .emit(
                                constants::manager::SUBMISSION_ERROR,
                                "errors:submission.invalidId",
                            )
                            .ok();
                        return;
                    }
                };

                let to_catalog = payload
                    .get("toCatalog")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                let quiz_id = payload
                    .get("quizzId")
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string());

                // Fetch the submission to get the question + submittedBy
                let submission = match db::get_submission_by_id(&ctx.db_pool, &id, me).await {
                    Some(sub) => sub,
                    None => {
                        socket
                            .emit(
                                constants::manager::SUBMISSION_ERROR,
                                "errors:submission.notFound",
                            )
                            .ok();
                        return;
                    }
                };

                // Approve-to-catalog path
                if to_catalog {
                    match approve_submission_to_catalog(
                        &ctx.db_pool,
                        &id,
                        &submission,
                        user.user_id,
                        me,
                    )
                    .await
                    {
                        Ok(true) => {
                            config_helper::build_and_emit_config(&socket, &ctx).await;
                        }
                        Ok(false) => {
                            socket
                                .emit(constants::manager::UNAUTHORIZED, &serde_json::json!([]))
                                .ok();
                        }
                        Err(e) => {
                            socket.emit(constants::manager::SUBMISSION_ERROR, &e).ok();
                        }
                    }
                    return;
                }

                // Append-to-quizz path
                let quiz_id = match quiz_id {
                    Some(qid) => qid,
                    None => {
                        socket
                            .emit(
                                constants::manager::SUBMISSION_ERROR,
                                "errors:submission.quizzNotFound",
                            )
                            .ok();
                        return;
                    }
                };

                // Build the question to append (with submittedBy preserved)
                let mut question_to_append = submission
                    .get("question")
                    .cloned()
                    .unwrap_or(serde_json::json!({}));
                if let Some(submitted_by) = submission.get("submittedBy").and_then(|v| v.as_str()) {
                    question_to_append["submittedBy"] = serde_json::json!(submitted_by);
                }

                // Validate before append (Node updateQuizz runs quizzValidator)
                if let Err(key) =
                    validation::validate_and_normalize_question(&mut question_to_append)
                {
                    socket.emit(constants::manager::SUBMISSION_ERROR, key).ok();
                    return;
                }

                // Append question to quiz (owner-scoped)
                match db::append_question_to_quiz(&ctx.db_pool, &quiz_id, &question_to_append, me)
                    .await
                {
                    Ok(n) if n > 0 => {
                        // Update submission status to "approved" (owner-scoped)
                        let patch = serde_json::json!({ "status": "approved" });
                        match db::update_submission(&ctx.db_pool, &id, &patch, me).await {
                            Ok(n) if n > 0 => {
                                // Reload quiz registry and emit config
                                {
                                    let quizzes = db::get_quizzes(&ctx.db_pool, None).await;
                                    let mut registry = ctx.registry.write().await;
                                    registry.reload_quizzes(quizzes);
                                }

                                config_helper::build_and_emit_config(&socket, &ctx).await;
                            }
                            Ok(_) => {
                                socket
                                    .emit(constants::manager::UNAUTHORIZED, &serde_json::json!([]))
                                    .ok();
                            }
                            Err(e) => {
                                socket.emit(constants::manager::SUBMISSION_ERROR, &e).ok();
                            }
                        }
                    }
                    Ok(_) => {
                        // Not found or not owned quiz
                        socket
                            .emit(constants::manager::UNAUTHORIZED, &serde_json::json!([]))
                            .ok();
                    }
                    Err(e) => {
                        // Node maps missing quiz to errors:submission.quizzNotFound
                        let msg = if e.contains("not found") || e.contains("notFound") {
                            "errors:submission.quizzNotFound".to_string()
                        } else {
                            e
                        };
                        socket.emit(constants::manager::SUBMISSION_ERROR, &msg).ok();
                    }
                }
            });
        }
    });
}

fn register_reject_submission(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::manager::REJECT_SUBMISSION, {
        let ctx = ctx.clone();

        move |socket: SocketRef, Data::<serde_json::Value>(payload)| {
            let ctx = ctx.clone();

            tokio::spawn(async move {
                let user = match ctx.require_user().await {
                    Some(user) => user,
                    None => {
                        socket
                            .emit(constants::manager::UNAUTHORIZED, &serde_json::json!([]))
                            .ok();
                        return;
                    }
                };
                let me = if user.role == "admin" {
                    None
                } else {
                    Some(user.user_id)
                };

                // Extract id (required)
                let id = match payload.get("id").and_then(|v| v.as_str()) {
                    Some(i) => i.to_string(),
                    None => {
                        socket
                            .emit(
                                constants::manager::SUBMISSION_ERROR,
                                "errors:submission.invalidId",
                            )
                            .ok();
                        return;
                    }
                };

                // Extract optional reason and category
                let reason = payload.get("reason").and_then(|v| v.as_str());
                let category = payload.get("category").and_then(|v| v.as_str());

                // Validate reason length (max 500 chars — UTF-16 parity via chars())
                if let Some(r) = reason {
                    if r.chars().count() > 500 {
                        socket
                            .emit(
                                constants::manager::SUBMISSION_ERROR,
                                "errors:submission.reasonTooLong",
                            )
                            .ok();
                        return;
                    }
                }

                // Validate category enum if provided
                if let Some(c) = category {
                    match serde_json::from_value::<SubmissionCategory>(serde_json::json!(c)) {
                        Ok(_) => {
                            // Category is valid, continue
                        }
                        Err(_) => {
                            socket
                                .emit(
                                    constants::manager::SUBMISSION_ERROR,
                                    "errors:submission.invalidCategory",
                                )
                                .ok();
                            return;
                        }
                    }
                }

                // Build the patch: always set status to "rejected"
                let mut patch = serde_json::json!({ "status": "rejected" });

                if let Some(r) = reason {
                    patch["rejectionReason"] = serde_json::json!(r);
                }

                if let Some(c) = category {
                    patch["category"] = serde_json::json!(c);
                }

                // Update submission (owner-scoped)
                match db::update_submission(&ctx.db_pool, &id, &patch, me).await {
                    Ok(n) if n > 0 => {
                        config_helper::build_and_emit_config(&socket, &ctx).await;
                    }
                    Ok(_) => {
                        socket
                            .emit(constants::manager::UNAUTHORIZED, &serde_json::json!([]))
                            .ok();
                    }
                    Err(e) => {
                        socket.emit(constants::manager::SUBMISSION_ERROR, &e).ok();
                    }
                }
            });
        }
    });
}

async fn approve_submission_to_catalog(
    pool: &Option<sqlx::PgPool>,
    id: &str,
    submission: &serde_json::Value,
    user_id: i64,
    me: Option<i64>,
) -> Result<bool, String> {
    let mut question = submission
        .get("question")
        .cloned()
        .unwrap_or(serde_json::json!({}));
    validation::validate_and_normalize_question(&mut question).map_err(str::to_string)?;

    // Timestamp at handler level (Node parity: Date.now() in the handler)
    let added_at = chrono::Utc::now();
    db::insert_catalog_entry(pool, &question, "submission", added_at, Some(user_id)).await?;

    // Update submission status to "approved" (owner-scoped)
    let patch = serde_json::json!({ "status": "approved" });
    let updated = db::update_submission(pool, id, &patch, me).await?;
    Ok(updated > 0)
}

#[cfg(test)]
mod tests {
    use super::approve_submission_to_catalog;
    use serde_json::json;

    #[tokio::test]
    async fn approve_submission_to_catalog_rejects_slider_step_zero() {
        let submission = json!({
            "id": "sub-1",
            "question": {
                "question": "Guess?",
                "type": "slider",
                "min": 0,
                "max": 10,
                "correct": 5,
                "step": 0,
                "cooldown": 5,
                "time": 20
            }
        });

        let err = approve_submission_to_catalog(&None, "sub-1", &submission, 1, None)
            .await
            .unwrap_err();
        assert_eq!(err, "errors:quizz.sliderStepPositive");
    }

    #[tokio::test]
    #[ignore] // Requires DATABASE_URL
    async fn both_catalog_write_paths_reject_slider_step_zero_in_db() {
        let Ok(db_url) = std::env::var("DATABASE_URL") else {
            eprintln!("Skipping: DATABASE_URL not set");
            return;
        };
        let pool = sqlx::postgres::PgPoolOptions::new()
            .max_connections(2)
            .connect(&db_url)
            .await
            .expect("connect to DATABASE_URL");
        let opt_pool = Some(pool.clone());

        let unique_q = format!(
            "R2 slider step 0 parity {}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        );
        let bad_question = json!({
            "question": unique_q,
            "type": "slider",
            "min": 0,
            "max": 10,
            "correct": 5,
            "step": 0,
            "cooldown": 5,
            "time": 20
        });

        let direct_err = super::super::catalog::add_catalog_entry_from_payload(
            &opt_pool,
            &json!({ "question": bad_question.clone() }),
            1,
        )
        .await
        .unwrap_err();
        assert_eq!(direct_err, "errors:quizz.sliderStepPositive");

        let sub_err = approve_submission_to_catalog(
            &opt_pool,
            "r2-nonexistent-sub",
            &json!({ "question": bad_question }),
            1,
            None,
        )
        .await
        .unwrap_err();
        assert_eq!(sub_err, "errors:quizz.sliderStepPositive");

        let count: (i64,) =
            sqlx::query_as("SELECT COUNT(*) FROM catalog_entries WHERE question->>'question' = $1")
                .bind(&unique_q)
                .fetch_one(&pool)
                .await
                .expect("count catalog entries");
        assert_eq!(count.0, 0);
    }
}
