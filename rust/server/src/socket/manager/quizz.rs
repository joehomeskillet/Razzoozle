//! QUIZZ handlers — load, save, delete, duplicate, and archive quiz operations
//!
//! quizz:get — read one quiz for the manager editor (owner or admin)
//! quizz:save — create a quiz and refresh its registry entry
//! quizz:delete — remove a quiz from DB (auth-gated)
//! quizz:duplicate — copy quiz with new id + "(Kopie)" suffix
//! quizz:setArchived — toggle archived flag

use super::super::validation;
use super::super::HandlerCtx;
use super::config_helper;
use crate::db;
use crate::state::safe_asset_id;
use razzoozle_protocol::constants;
use socketioxide::extract::{Data, SocketRef};
use uuid::Uuid;

/// Normalize a title to a safe ID slug and append a random 8-character suffix.
fn normalize_filename(s: &str) -> String {
    let slug = db::quiz_slug(&s.replace('_', "-"), 10);

    let short_id = Uuid::new_v4()
        .to_string()
        .chars()
        .take(8)
        .collect::<String>();

    format!("{}-{}", slug, short_id)
}

/// Validate each question in a questions array with full `validate_question` parity.
/// Emits the specific i18n key from the first failing question.
fn validate_questions(questions_json: &mut serde_json::Value) -> Result<(), &'static str> {
    let arr = questions_json
        .as_array_mut()
        .ok_or("errors:quizz.invalidPayload")?;
    if arr.is_empty() {
        return Err("errors:quizz.noQuestions");
    }
    for q in arr {
        db::normalize_question(q);
        validation::validate_question(q)?;
    }
    Ok(())
}

pub fn register(socket: &SocketRef, ctx: HandlerCtx) {
    register_get(socket, ctx.clone());
    register_save(socket, ctx.clone());
    register_update(socket, ctx.clone());
    register_delete(socket, ctx.clone());
    register_duplicate(socket, ctx.clone());
    register_set_archived(socket, ctx.clone());
}

fn register_get(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::quizz::GET, {
        let ctx = ctx.clone();

        move |socket: SocketRef, Data::<String>(id)| {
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

                let me = (user.role != "admin").then_some(user.user_id);
                match db::get_quiz(&ctx.db_pool, &id, me).await {
                    Ok(Some((quiz, updated_at))) => {
                        // themeId/archived only present when Some (not null) — Node parity
                        let mut payload = serde_json::json!({
                            "id": id,
                            "subject": quiz.subject,
                            "questions": quiz.questions,
                            "updatedAt": updated_at,
                        });
                        if let Some(obj) = payload.as_object_mut() {
                            if let Some(archived) = quiz.archived {
                                obj.insert("archived".to_string(), serde_json::json!(archived));
                            }
                            if let Some(theme_id) = quiz.theme_id {
                                obj.insert("themeId".to_string(), serde_json::json!(theme_id));
                            }
                        }
                        socket.emit(constants::quizz::DATA, &payload).ok();
                    }
                    Ok(None) => {
                        socket
                            .emit(constants::quizz::ERROR, "errors:quizz.notFound")
                            .ok();
                    }
                    Err(error) => {
                        tracing::warn!(quiz_id = id, %error, "Failed to load quiz for editor");
                        socket
                            .emit(constants::quizz::ERROR, "errors:quizz.notFound")
                            .ok();
                    }
                }
            });
        }
    });
}

fn register_save(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::quizz::SAVE, {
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
                let me = if user.role == "admin" { None } else { Some(user.user_id) };

                // Validate the quizz payload: {subject: string, questions: Question[], oldId?: string}
                let subject = payload.get("subject").and_then(|v| v.as_str());
                let questions = payload.get("questions").and_then(|v| v.as_array());
                let old_id = payload.get("oldId").and_then(|v| v.as_str());

                match (subject, questions) {
                    (Some(subj), Some(qs)) if !subj.is_empty() => {
                        let mut questions_json = serde_json::Value::Array(qs.clone());

                        // Validate each question with full questionValidator
                        let theme_id = match validate_questions(&mut questions_json)
                            .and_then(|()| validation::validate_theme_id(&payload))
                        {
                            Ok(theme_id) => theme_id,
                            Err(e) => {
                                socket.emit(constants::quizz::ERROR, e).ok();
                                return;
                            }
                        };

                        // Generate id from subject via normalize_filename
                        let id = normalize_filename(subj);

                        // Validate the id is safe
                        if let Err(e) = safe_asset_id(&id) {
                            socket.emit(constants::quizz::ERROR, &e).ok();
                            return;
                        }

                        match db::create_quiz(
                            &ctx.db_pool,
                            &id,
                            subj,
                            questions_json,
                            theme_id,
                            Some(user.user_id),
                        )
                        .await
                        {
                            Ok(updated_at) => {
                                // Carry quiz_labels to new ID on rename (AFTER confirmed save):
                                // Check caller owns the old quiz before carrying over (IDOR protection)
                                if let Some(old) = old_id {
                                    if old != id {
                                        if db::quiz_is_visible(&ctx.db_pool, old, me).await {
                                            if let Err(e) = db::carry_over_quiz_labels(&ctx.db_pool, old, &id, me).await {
                                                tracing::warn!("Failed to carry over labels on rename: {}", e);
                                            }
                                        } else {
                                            tracing::warn!("Attempted label carry-over from unowned quiz: oldId={}", old);
                                        }
                                    }
                                }

                                db::refresh_quiz(&ctx.db_pool, &ctx.registry, &id).await;

                                let response = serde_json::json!({ "id": id, "updatedAt": updated_at });
                                socket.emit(constants::quizz::SAVE_SUCCESS, &response).ok();
                                config_helper::build_and_emit_config(&socket, &ctx).await;
                            }
                            Err(e) => {
                                tracing::warn!(quiz_id = id, %e, "Failed to save quiz");
                                socket.emit(constants::quizz::ERROR, "errors:quizz.failedToSave").ok();
                            }
                        }
                    }
                    _ => {
                        socket.emit(constants::quizz::ERROR, "errors:quizz.invalidPayload").ok();
                    }
                }
            });
        }
    });
}

fn register_update(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::quizz::UPDATE, {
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

                // Update an existing quiz in place: {id, subject, questions[]}.
                // Keeps the SAME id (matches Node updateQuizz, which returns the input id).
                let id = payload.get("id").and_then(|v| v.as_str());
                let subject = payload.get("subject").and_then(|v| v.as_str());
                let questions = payload.get("questions").and_then(|v| v.as_array());
                let expected_updated_at = match payload.get("expectedUpdatedAt") {
                    Some(serde_json::Value::String(expected)) => Some(expected.as_str()),
                    None => None,
                    Some(_) => {
                        socket
                            .emit(constants::quizz::ERROR, "errors:quizz.invalidPayload")
                            .ok();
                        return;
                    }
                };

                match (id, subject, questions) {
                    (Some(quiz_id), Some(subj), Some(qs))
                        if !quiz_id.is_empty() && !subj.is_empty() =>
                    {
                        let mut questions_json = serde_json::Value::Array(qs.clone());

                        // Validate questions against full questionValidator
                        let theme_id = match validate_questions(&mut questions_json)
                            .and_then(|()| validation::validate_theme_id(&payload))
                        {
                            Ok(theme_id) => theme_id,
                            Err(e) => {
                                socket.emit(constants::quizz::ERROR, e).ok();
                                return;
                            }
                        };

                        if safe_asset_id(quiz_id).is_err() {
                            socket
                                .emit(constants::quizz::ERROR, "errors:quizz.notFound")
                                .ok();
                            return;
                        }

                        match db::update_quiz(
                            &ctx.db_pool,
                            quiz_id,
                            subj,
                            questions_json,
                            theme_id,
                            me,
                            expected_updated_at,
                        )
                        .await
                        {
                            Ok(updated_at) => {
                                db::refresh_quiz(&ctx.db_pool, &ctx.registry, quiz_id).await;

                                let response =
                                    serde_json::json!({ "id": quiz_id, "updatedAt": updated_at });
                                socket
                                    .emit(constants::quizz::UPDATE_SUCCESS, &response)
                                    .ok();
                                config_helper::build_and_emit_config(&socket, &ctx).await;
                            }
                            Err(e)
                                if matches!(
                                    e.as_str(),
                                    "errors:quizz.notFound" | "errors:quizz.conflict"
                                ) =>
                            {
                                socket.emit(constants::quizz::ERROR, &e).ok();
                            }
                            Err(e) => {
                                tracing::warn!(quiz_id, %e, "Failed to update quiz");
                                socket
                                    .emit(constants::quizz::ERROR, "errors:quizz.failedToUpdate")
                                    .ok();
                            }
                        }
                    }
                    _ => {
                        socket
                            .emit(constants::quizz::ERROR, "errors:quizz.invalidPayload")
                            .ok();
                    }
                }
            });
        }
    });
}

fn register_delete(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::quizz::DELETE, {
        let ctx = ctx.clone();

        move |socket: SocketRef, Data::<String>(id)| {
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

                if safe_asset_id(&id).is_err() {
                    socket
                        .emit(constants::quizz::ERROR, "errors:quizz.notFound")
                        .ok();
                    return;
                }

                match db::delete_quiz(&ctx.db_pool, &id, me).await {
                    Ok(n) if n > 0 => {
                        db::refresh_quiz(&ctx.db_pool, &ctx.registry, &id).await;
                        socket
                            .emit(
                                constants::quizz::DELETE_SUCCESS,
                                &serde_json::json!({ "id": id }),
                            )
                            .ok();
                        config_helper::build_and_emit_config(&socket, &ctx).await;
                    }
                    Ok(_) => {
                        socket
                            .emit(constants::quizz::ERROR, "errors:quizz.notFound")
                            .ok();
                    }
                    Err(_) => {
                        // Node always emits errors:quizz.failedToDelete on delete failure
                        socket
                            .emit(constants::quizz::ERROR, "errors:quizz.failedToDelete")
                            .ok();
                    }
                }
            });
        }
    });
}

fn register_duplicate(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::quizz::DUPLICATE, {
        let ctx = ctx.clone();

        move |socket: SocketRef, Data::<String>(source_id)| {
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

                match db::get_quiz(&ctx.db_pool, &source_id, me).await {
                    Ok(Some((quiz, _))) => {
                        let new_subject = format!("{} (Kopie)", quiz.subject);
                        let new_id = normalize_filename(&quiz.subject);

                        // Validate the new id is safe
                        if let Err(e) = safe_asset_id(&new_id) {
                            socket.emit(constants::quizz::ERROR, &e).ok();
                            return;
                        }

                        // The copy is written from this checked version, not from a second read
                        let mut copy = serde_json::json!(quiz);
                        let theme_id = match validate_questions(&mut copy["questions"])
                            .and_then(|()| validation::validate_theme_id(&copy))
                        {
                            Ok(theme_id) => theme_id,
                            Err(e) => {
                                socket.emit(constants::quizz::ERROR, e).ok();
                                return;
                            }
                        };

                        match db::duplicate_quiz(
                            &ctx.db_pool,
                            &new_id,
                            &new_subject,
                            copy["questions"].take(),
                            theme_id,
                            quiz.archived.unwrap_or(false),
                            Some(user.user_id),
                        )
                        .await
                        {
                            Ok(id) => {
                                db::refresh_quiz(&ctx.db_pool, &ctx.registry, &id).await;
                                let response = serde_json::json!({ "id": id, "sourceId": source_id });
                                socket.emit(constants::quizz::DUPLICATE_SUCCESS, &response).ok();
                                config_helper::build_and_emit_config(&socket, &ctx).await;
                            }
                            Err(e) => {
                                socket.emit(constants::quizz::ERROR, &e).ok();
                            }
                        }
                    }
                    Ok(None) => {
                        socket
                            .emit(constants::quizz::ERROR, "errors:quizz.notFound")
                            .ok();
                    }
                    Err(error) => {
                        tracing::warn!(quiz_id = source_id, %error, "Failed to read quiz to duplicate");
                        socket.emit(constants::quizz::ERROR, "errors:quizz.failedToSave").ok();
                    }
                }
            });
        }
    });
}

fn register_set_archived(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::quizz::SET_ARCHIVED, {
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

                // Parse payload {id, archived}
                let id = payload.get("id").and_then(|v| v.as_str());
                let archived = payload.get("archived").and_then(|v| v.as_bool());

                match (id, archived) {
                    (Some(id_str), Some(arch)) => {
                        if safe_asset_id(id_str).is_err() {
                            socket
                                .emit(constants::quizz::ERROR, "errors:quizz.notFound")
                                .ok();
                            return;
                        }

                        match db::update_quiz_archived(&ctx.db_pool, id_str, arch, me).await {
                            Ok(n) if n > 0 => {
                                db::refresh_quiz(&ctx.db_pool, &ctx.registry, id_str).await;
                                config_helper::build_and_emit_config(&socket, &ctx).await;
                            }
                            Ok(_) => {
                                socket
                                    .emit(constants::quizz::ERROR, "errors:quizz.notFound")
                                    .ok();
                            }
                            Err(e) => {
                                socket.emit(constants::quizz::ERROR, &e).ok();
                            }
                        }
                    }
                    _ => {
                        socket
                            .emit(constants::quizz::ERROR, "errors:quizz.invalidPayload")
                            .ok();
                    }
                }
            });
        }
    });
}

#[cfg(test)]
mod socket_contract_tests;

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn r1_quiz_ids_are_ascii_and_have_a_slug() {
        for (subject, prefix) in [
            ("Übung Brüche", "uebung-bru-"),
            ("Élève", "eleve-"),
            ("地理", "quiz-"),
        ] {
            let id = normalize_filename(subject);
            safe_asset_id(&id).unwrap();
            assert_eq!(id.strip_prefix(prefix).unwrap().len(), 8);
        }
    }

    #[test]
    fn r1_quiz_write_validation_normalizes_scalar_solutions() {
        let mut questions = json!([{
            "question": "2+2?", "answers": ["3", "4"], "solutions": 1,
            "cooldown": 5, "time": 20
        }]);
        validate_questions(&mut questions).unwrap();
        assert_eq!(questions[0]["solutions"], json!([1]));
    }
}
