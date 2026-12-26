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

                emit_submissions(&socket, &ctx.db_pool, me).await;
            });
        }
    });
}

async fn emit_submissions(socket: &SocketRef, pool: &Option<sqlx::PgPool>, me: Option<i64>) {
    let subs = db::get_submissions_full(pool, me).await;
    // The shared reader also returns [] on a query or row decoding error.
    // Only publish an empty list if the same owner scope is verifiably empty.
    if subs.is_empty() {
        let empty = match pool {
            Some(pool) => sqlx::query_scalar::<_, bool>(
                "SELECT NOT EXISTS (SELECT FROM submissions WHERE $1::bigint IS NULL OR owner_id = $1)",
            )
            .bind(me)
            .fetch_one(pool)
            .await
            .unwrap_or(false),
            None => false,
        };
        if !empty {
            socket
                .emit(
                    constants::manager::SUBMISSION_ERROR,
                    "errors:generic.description",
                )
                .ok();
            return;
        }
    }
    socket
        .emit(constants::manager::SUBMISSIONS_DATA, &subs)
        .ok();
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

                let question = match payload.get("question") {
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

                // The error string is what the second moderation tab shows.
                match apply_pending_question_edit(&ctx.db_pool, &id, question, me).await {
                    Ok(()) => {
                        config_helper::build_and_emit_config(&socket, &ctx).await;
                    }
                    Err(error) => {
                        socket
                            .emit(constants::manager::SUBMISSION_ERROR, &error)
                            .ok();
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

                // Approve-to-catalog path
                if to_catalog {
                    match approve_submission_to_catalog(&ctx.db_pool, &id, user.user_id, me).await {
                        Ok(()) => {
                            config_helper::build_and_emit_config(&socket, &ctx).await;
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

                // The question is read under a row lock inside the transaction.
                match db::append_question_to_quiz(&ctx.db_pool, &quiz_id, &id, me).await {
                    Ok(()) => {
                        db::refresh_quiz(&ctx.db_pool, &ctx.registry, &quiz_id).await;
                        config_helper::build_and_emit_config(&socket, &ctx).await;
                    }
                    Err(e) => {
                        socket.emit(constants::manager::SUBMISSION_ERROR, &e).ok();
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

                // Update submission (owner-scoped). A finished row is not pending, so
                // the update matches nothing and the client gets a clear error.
                match db::update_submission(&ctx.db_pool, &id, &patch, me).await {
                    Ok(n) if n > 0 => {
                        config_helper::build_and_emit_config(&socket, &ctx).await;
                    }
                    Ok(_) => {
                        socket
                            .emit(
                                constants::manager::SUBMISSION_ERROR,
                                "errors:submission.notFound",
                            )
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

/// Edit the question of a still-pending submission.
///
/// Returns the same `errors:submission.*` key the socket emits to the tab
/// that lost the race with approval.
pub(crate) async fn apply_pending_question_edit(
    pool: &Option<sqlx::PgPool>,
    id: &str,
    mut question: serde_json::Value,
    me: Option<i64>,
) -> Result<(), String> {
    validation::validate_and_normalize_question(&mut question).map_err(str::to_string)?;
    let patch = serde_json::json!({ "question": question });
    match db::update_submission(pool, id, &patch, me).await {
        Ok(changed) if changed > 0 => Ok(()),
        Ok(_) => Err("errors:submission.notPending".into()),
        Err(error) => Err(error),
    }
}

pub(crate) async fn approve_submission_to_catalog(
    pool: &Option<sqlx::PgPool>,
    id: &str,
    user_id: i64,
    me: Option<i64>,
) -> Result<(), String> {
    db::approve_submission_to_catalog(pool, id, user_id, me).await
}

#[cfg(test)]
mod tests {
    use super::{apply_pending_question_edit, approve_submission_to_catalog};
    use serde_json::json;

    #[tokio::test]
    async fn r93h_failed_read_emits_an_error_instead_of_an_empty_list() {
        use crate::socket::test_support::{
            closed_pool, connect_with_role, empty_registry, AbortOnDrop,
        };
        use razzoozle_protocol::constants::manager;
        let (client, socket, _, server) =
            connect_with_role(5, "user", "panel", empty_registry().await).await;
        let _server = AbortOnDrop(server);
        super::emit_submissions(&socket, &closed_pool().await, Some(5)).await;
        let replies = client.poll_events().await;
        assert_eq!(replies[0].0, manager::SUBMISSION_ERROR);
    }

    #[tokio::test]
    async fn a_failed_database_is_not_reported_as_a_missing_submission() {
        let pool = crate::socket::test_support::closed_pool().await;
        let question = json!({
            "question": "2+2?", "answers": ["3", "4"], "solutions": [1],
            "cooldown": 5, "time": 20
        });
        let save_failed = "errors:submission.saveFailed";
        assert_eq!(
            apply_pending_question_edit(&pool, "igel", question, Some(1))
                .await
                .unwrap_err(),
            save_failed
        );
        for patch in [
            json!({ "status": "rejected" }),
            json!({ "category": "history" }),
            json!({ "rejectionReason": "doppelt" }),
        ] {
            assert_eq!(
                crate::db::update_submission(&pool, "igel", &patch, Some(1))
                    .await
                    .unwrap_err(),
                save_failed,
                "{patch}"
            );
        }
        assert_eq!(
            crate::db::append_question_to_quiz(&pool, "quiz", "igel", Some(1))
                .await
                .unwrap_err(),
            save_failed
        );
    }

    #[tokio::test]
    #[ignore = "requires disposable PostgreSQL"]
    async fn catalog_approval_is_atomic_and_accepts_only_pending_submissions() {
        let connection = crate::migrate::tests::disposable_test_pool().await;
        let pool = Some(connection.clone());
        let id = format!("t7-approval-{}", uuid::Uuid::new_v4());
        let owner = crate::db::users::create_user(&connection, &id, "test-only", "user")
            .await
            .unwrap();
        let question = json!({
            "question": id, "type": "slider", "min": 0, "max": 10,
            "correct": 5, "step": 1, "cooldown": 5, "time": 20
        });
        let owner_scope = Some(owner);
        crate::db::insert_submission(&pool, &id, "Author", &question, None, owner_scope)
            .await
            .unwrap();

        assert_eq!(
            approve_submission_to_catalog(&pool, &id, -owner, owner_scope)
                .await
                .unwrap_err(),
            "errors:catalog.saveFailed"
        );
        assert_eq!(
            crate::db::get_submission_by_id(&pool, &id, owner_scope)
                .await
                .unwrap()["status"],
            "pending"
        );

        let approve = || approve_submission_to_catalog(&pool, &id, owner, owner_scope);
        match tokio::join!(approve(), approve()) {
            (Ok(()), Err(error)) | (Err(error), Ok(())) => {
                assert_eq!(error, "errors:submission.notFound");
            }
            results => panic!("expected exactly one successful approval, got {results:?}"),
        }

        let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM catalog_entries WHERE question->>'question' = $1 AND source = 'submission' AND owner_id = $2")
            .bind(&id)
            .bind(owner)
            .fetch_one(&connection)
            .await
            .unwrap();
        assert_eq!(count, 1);
        assert_eq!(
            crate::db::get_submission_by_id(&pool, &id, owner_scope)
                .await
                .unwrap()["status"],
            "approved"
        );

        sqlx::query("DELETE FROM catalog_entries WHERE question->>'question' = $1")
            .bind(&id)
            .execute(&connection)
            .await
            .unwrap();
        sqlx::query("DELETE FROM submissions WHERE id = $1")
            .bind(&id)
            .execute(&connection)
            .await
            .unwrap();
        sqlx::query("DELETE FROM users WHERE id = $1")
            .bind(owner)
            .execute(&connection)
            .await
            .unwrap();
    }

    #[tokio::test]
    #[ignore] // Requires TEST_DATABASE_URL
    async fn both_catalog_write_paths_reject_slider_step_zero_in_db() {
        let db_url = crate::migrate::tests::test_database_url();
        let pool = sqlx::postgres::PgPoolOptions::new()
            .max_connections(2)
            .connect(&db_url)
            .await
            .expect("connect to TEST_DATABASE_URL");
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

        let sub_id = format!("r2-step-{}", uuid::Uuid::new_v4().simple());
        crate::db::insert_submission(&opt_pool, &sub_id, "Author", &bad_question, None, None)
            .await
            .unwrap();
        let sub_err = approve_submission_to_catalog(&opt_pool, &sub_id, 1, None)
            .await
            .unwrap_err();
        assert_eq!(sub_err, "errors:quizz.sliderStepPositive");
        assert_eq!(
            crate::db::get_submission_by_id(&opt_pool, &sub_id, None)
                .await
                .unwrap()["status"],
            "pending"
        );

        let count: (i64,) =
            sqlx::query_as("SELECT COUNT(*) FROM catalog_entries WHERE question->>'question' = $1")
                .bind(&unique_q)
                .fetch_one(&pool)
                .await
                .expect("count catalog entries");
        assert_eq!(count.0, 0);
        sqlx::query("DELETE FROM submissions WHERE id = $1")
            .bind(&sub_id)
            .execute(&pool)
            .await
            .expect("delete submission");
    }
}
