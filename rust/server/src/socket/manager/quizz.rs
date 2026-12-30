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
use crate::db::users::AuthUser;
use crate::state::safe_asset_id;
use razzoozle_protocol::constants;
use serde_json::{json, Value};
use socketioxide::extract::{Data, SocketRef};
use std::collections::HashMap;
use std::future::Future;
use std::sync::{Arc, LazyLock};
use std::time::{Duration, Instant};
use tokio::sync::Mutex;
use uuid::Uuid;

const MAX_SUBJECT_LENGTH: usize = 255;
const STORAGE_FAILED: &str = "errors:quizz.storageFailed";
const WRITE_REQUEST_TTL: Duration = Duration::from_secs(600);
const WRITE_REQUEST_LIMIT: usize = 4096;
const WRITE_REQUEST_USER_LIMIT: usize = 128;

#[derive(Clone)]
struct WriteSuccess {
    event: &'static str,
    response: Value,
}

type WriteEntry = Arc<Mutex<Option<(Instant, WriteSuccess)>>>;
static WRITE_REQUESTS: LazyLock<Mutex<HashMap<(i64, String), WriteEntry>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

/// Normalize a title to a safe ID slug and append a random 8-character suffix.
pub(super) fn normalize_filename(s: &str) -> String {
    let slug = db::quiz_slug(&s.replace('_', "-"), 10);

    let short_id = Uuid::new_v4()
        .to_string()
        .chars()
        .take(8)
        .collect::<String>();

    format!("{}-{}", slug, short_id)
}

pub(super) fn validate_subject(subject: &str) -> Result<(), &'static str> {
    if validation::is_blank(subject) {
        return Err("errors:quizz.subjectEmpty");
    }
    if subject.chars().count() > MAX_SUBJECT_LENGTH {
        return Err("errors:quizz.subjectTooLong");
    }
    if subject.contains('\0') {
        return Err("errors:quizz.invalidPayload");
    }
    Ok(())
}

/// Validate each question before saving new content or copying a stored quiz.
/// Emits the specific i18n key from the first failing question.
fn validate_questions(
    questions_json: &mut serde_json::Value,
    writing: bool,
) -> Result<(), &'static str> {
    let arr = questions_json
        .as_array_mut()
        .ok_or("errors:quizz.invalidPayload")?;
    if arr.is_empty() {
        return Err("errors:quizz.noQuestions");
    }
    for q in arr {
        if writing {
            validation::validate_and_normalize_question(q)?;
        } else {
            validation::normalize_question_for_read(q)?;
        }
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
    register_write(socket, ctx, constants::quizz::SAVE);
}

fn register_update(socket: &SocketRef, ctx: HandlerCtx) {
    register_write(socket, ctx, constants::quizz::UPDATE);
}

fn emit_write_error(socket: &SocketRef, error: &str, request_id: Option<&Value>) {
    if let Some(request_id) = request_id {
        socket
            .emit(constants::quizz::ERROR, &(error, request_id))
            .ok();
    } else {
        socket.emit(constants::quizz::ERROR, error).ok();
    }
}

pub(super) fn valid_request_id(value: &Value) -> bool {
    value.as_str().is_some_and(|id| {
        (8..=64).contains(&id.len())
            && id
                .bytes()
                .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, b'-' | b'_'))
    })
}

fn register_write(socket: &SocketRef, ctx: HandlerCtx, event: &'static str) {
    socket.on(event, move |socket: SocketRef, Data::<Value>(payload)| {
        let ctx = ctx.clone();

        tokio::spawn(async move {
            let request_id = payload.get("requestId");
            if request_id.is_some_and(|value| !valid_request_id(value)) {
                emit_write_error(&socket, "errors:quizz.invalidPayload", request_id);
                return;
            }

            let Some(user) = ctx.require_user().await else {
                let response = match request_id {
                    Some(id) => json!({ "requestId": id }),
                    None => json!([]),
                };
                socket
                    .emit(constants::manager::UNAUTHORIZED, &response)
                    .ok();
                return;
            };

            let write = write_quiz(&ctx, &payload, &user, event == constants::quizz::UPDATE);
            match write_once(user.user_id, request_id.and_then(Value::as_str), write).await {
                Ok((mut success, replayed)) => {
                    if let Some(id) = request_id {
                        success.response["requestId"] = id.clone();
                    }
                    socket.emit(success.event, &success.response).ok();
                    if !replayed {
                        config_helper::build_and_emit_config(&socket, &ctx).await;
                    }
                }
                Err(error) => emit_write_error(&socket, error, request_id),
            }
        });
    });
}

/// Writes without an ID (generated quizzes) are never repeated. They
/// take no place in the replay cache and are not subject to its limits.
async fn write_once(
    user_id: i64,
    request_id: Option<&str>,
    write: impl Future<Output = Result<WriteSuccess, &'static str>>,
) -> Result<(WriteSuccess, bool), &'static str> {
    let Some(request_id) = request_id else {
        return write.await.map(|success| (success, false));
    };
    let entry = {
        let mut requests = WRITE_REQUESTS.lock().await;
        let key = (user_id, request_id.to_owned());
        if let Some(entry) = requests.get(&key) {
            Arc::clone(entry)
        } else {
            let now = Instant::now();
            let mut user_requests = 0;
            requests.retain(|(owner, _), entry| {
                // Keep entries held by either a writer or a waiting retry.
                let active = Arc::strong_count(entry) > 1
                    || entry
                        .try_lock()
                        .is_ok_and(|cached| cached.as_ref().is_some_and(|(until, _)| *until > now));
                if active && *owner == user_id {
                    user_requests += 1;
                }
                active
            });
            if requests.len() >= WRITE_REQUEST_LIMIT {
                tracing::warn!(limit = WRITE_REQUEST_LIMIT, "Quiz write request cache full");
                return Err(STORAGE_FAILED);
            }
            if user_requests >= WRITE_REQUEST_USER_LIMIT {
                return Err(STORAGE_FAILED);
            }
            let entry = Arc::new(Mutex::new(None));
            requests.insert(key, Arc::clone(&entry));
            entry
        }
    };

    let mut cached = entry.lock().await;
    if let Some((until, success)) = &*cached {
        if *until > Instant::now() {
            return Ok((success.clone(), true));
        }
    }
    *cached = None;
    let success = write.await?;
    *cached = Some((Instant::now() + WRITE_REQUEST_TTL, success.clone()));
    Ok((success, false))
}

fn quiz_write_error(quiz_id: &str, error: &str) -> &'static str {
    match error {
        "errors:quizz.notFound" => "errors:quizz.notFound",
        "errors:quizz.conflict" => "errors:quizz.conflict",
        _ => {
            tracing::warn!(quiz_id, %error, "Quiz storage operation failed");
            STORAGE_FAILED
        }
    }
}

async fn write_quiz(
    ctx: &HandlerCtx,
    payload: &Value,
    user: &AuthUser,
    update: bool,
) -> Result<WriteSuccess, &'static str> {
    let me = (user.role != "admin").then_some(user.user_id);
    let expected_updated_at = match (update, payload.get("expectedUpdatedAt")) {
        (true, Some(Value::String(expected))) => Some(expected.as_str()),
        (true, Some(_)) => return Err("errors:quizz.invalidPayload"),
        _ => None,
    };
    let subject = payload
        .get("subject")
        .and_then(Value::as_str)
        .ok_or("errors:quizz.invalidPayload")?;
    validate_subject(subject)?;
    let mut questions = payload
        .get("questions")
        .filter(|questions| questions.is_array())
        .cloned()
        .ok_or("errors:quizz.invalidPayload")?;
    let id = if update {
        payload
            .get("id")
            .and_then(Value::as_str)
            .filter(|id| !id.is_empty())
            .ok_or("errors:quizz.invalidPayload")?
            .to_owned()
    } else {
        normalize_filename(subject)
    };
    validate_questions(&mut questions, true)?;
    let theme_id = validation::validate_theme_id(payload)?;
    safe_asset_id(&id).map_err(|_| "errors:quizz.notFound")?;

    let (event, updated_at) = if update {
        // Update in place and retain the same id.
        let updated_at = db::update_quiz(
            &ctx.db_pool,
            &id,
            subject,
            questions,
            theme_id,
            me,
            expected_updated_at,
        )
        .await
        .map_err(|error| quiz_write_error(&id, &error))?;
        (constants::quizz::UPDATE_SUCCESS, updated_at)
    } else {
        let updated_at = db::create_quiz(
            &ctx.db_pool,
            &id,
            subject,
            questions,
            theme_id,
            Some(user.user_id),
        )
        .await
        .map_err(|error| quiz_write_error(&id, &error))?;

        // Carry labels over only after a successful save and an ownership check.
        if let Some(old) = payload
            .get("oldId")
            .and_then(Value::as_str)
            .filter(|old| *old != id)
        {
            if db::quiz_is_visible(&ctx.db_pool, old, me).await {
                if let Err(error) = db::carry_over_quiz_labels(&ctx.db_pool, old, &id, me).await {
                    tracing::warn!(%error, "Failed to carry over labels on rename");
                }
            } else {
                tracing::warn!(old_id = old, "Attempted label carry-over from unowned quiz");
            }
        }
        (constants::quizz::SAVE_SUCCESS, updated_at)
    };

    db::refresh_quiz(&ctx.db_pool, &ctx.registry, &id).await;
    Ok(WriteSuccess {
        event,
        response: json!({ "id": id, "updatedAt": updated_at }),
    })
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
                        // A refresh error leaves the old entry in place.
                        ctx.registry.write().await.quizzes.remove(&id);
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
                    Err(error) => {
                        let key = match error.as_str() {
                            key @ "errors:assignments.hasAssignments" => key,
                            // Node always emits errors:quizz.failedToDelete on delete failure
                            _ => "errors:quizz.failedToDelete",
                        };
                        socket.emit(constants::quizz::ERROR, key).ok();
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

                match db::get_quiz_for_duplication(&ctx.db_pool, &source_id, me).await {
                    Ok(Some((quiz, label_ids))) => {
                        const COPY_SUFFIX: &str = " (Kopie)";
                        let mut new_subject: String = quiz
                            .subject
                            .chars()
                            .take(MAX_SUBJECT_LENGTH - COPY_SUFFIX.len())
                            .collect();
                        new_subject.push_str(COPY_SUFFIX);
                        let new_id = normalize_filename(&quiz.subject);

                        // Validate the new id is safe
                        if safe_asset_id(&new_id).is_err() {
                            socket.emit(constants::quizz::ERROR, "errors:quizz.invalidPayload").ok();
                            return;
                        }

                        // Validate the same snapshot whose labels will be copied.
                        let mut copy = serde_json::json!(quiz);
                        let theme_id = match validate_questions(&mut copy["questions"], false)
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
                            &source_id,
                            me,
                            &new_id,
                            &new_subject,
                            copy["questions"].take(),
                            theme_id,
                            quiz.archived.unwrap_or(false),
                            Some(user.user_id),
                            &label_ids,
                        )
                        .await
                        {
                            Ok(id) => {
                                db::refresh_quiz(&ctx.db_pool, &ctx.registry, &id).await;
                                let response = serde_json::json!({ "id": id, "sourceId": source_id });
                                socket.emit(constants::quizz::DUPLICATE_SUCCESS, &response).ok();
                                config_helper::build_and_emit_config(&socket, &ctx).await;
                            }
                            Err(error) => {
                                let key = quiz_write_error(&new_id, &error);
                                socket.emit(constants::quizz::ERROR, key).ok();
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
                        socket.emit(constants::quizz::ERROR, STORAGE_FAILED).ok();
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
                            Err(error) => {
                                let key = quiz_write_error(id_str, &error);
                                socket.emit(constants::quizz::ERROR, key).ok();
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
mod request_id_tests;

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
        validate_questions(&mut questions, true).unwrap();
        assert_eq!(questions[0]["solutions"], json!([1]));
    }
}
