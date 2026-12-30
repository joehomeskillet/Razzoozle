//! MANAGER SUBMISSION HANDLERS
//!
//! LIST_SUBMISSIONS — fetch full submissions for moderation panel
//! Moderation actions acknowledge their committed version and refresh manager config.

use super::super::validation;
use super::super::HandlerCtx;
use super::config_helper;
use crate::db;
use razzoozle_protocol::constants;
use razzoozle_protocol::manager::SubmissionCategory;
use serde::Deserialize;
use serde_json::{json, Value};
use socketioxide::extract::{AckSender, SocketRef, TryData};

pub fn register(socket: &SocketRef, ctx: HandlerCtx) {
    register_list_submissions(socket, ctx.clone());
    use constants::manager::*;
    for event in [
        EDIT_SUBMISSION,
        APPROVE_SUBMISSION,
        REJECT_SUBMISSION,
        REOPEN_SUBMISSION,
        DELETE_SUBMISSION,
    ] {
        register_decision(socket, ctx.clone(), event);
    }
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
    let Some(subs) = db::get_submissions_full(pool, me).await else {
        socket
            .emit(
                constants::manager::SUBMISSION_ERROR,
                "errors:generic.description",
            )
            .ok();
        return;
    };
    socket
        .emit(constants::manager::SUBMISSIONS_DATA, &subs)
        .ok();
}

fn register_decision(socket: &SocketRef, ctx: HandlerCtx, event: &'static str) {
    socket.on(
        event,
        move |socket: SocketRef, ack: AckSender, TryData(payload): TryData<Value>| {
            let ctx = ctx.clone();
            tokio::spawn(async move {
                let Some(user) = ctx.require_user().await else {
                    ack.send(&json!({ "error": "errors:class.unauthorized" }))
                        .ok();
                    socket
                        .emit(constants::manager::UNAUTHORIZED, &json!([]))
                        .ok();
                    return;
                };

                let payload = payload.unwrap_or(Value::Null);
                match decide(&ctx.db_pool, &user, event, &payload).await {
                    Ok((version, quiz)) => {
                        if let Some(quiz) = &quiz {
                            db::refresh_quiz(&ctx.db_pool, &ctx.registry, quiz).await;
                        }
                        ack.send(&decision_ack(event, &payload, version, quiz.as_deref()))
                            .ok();
                        config_helper::build_and_emit_config(&socket, &ctx).await;
                    }
                    Err(error) => {
                        ack.send(&json!({ "error": error })).ok();
                        socket
                            .emit(constants::manager::SUBMISSION_ERROR, &error)
                            .ok();
                    }
                }
            });
        },
    );
}

fn decision_ack(event: &str, payload: &Value, version: i32, quiz: Option<&str>) -> Value {
    let mut ack = json!({ "ok": true, "version": version });
    // Unversioned callers keep their original acknowledgement.
    if let Some(quiz_id) = quiz.filter(|_| {
        event == constants::manager::APPROVE_SUBMISSION
            && payload.get("version").is_some()
            && payload.get("newQuizTitle").is_some()
    }) {
        ack["quizId"] = json!(quiz_id);
    }
    ack
}

async fn decide(
    pool: &Option<sqlx::PgPool>,
    user: &db::users::AuthUser,
    event: &str,
    payload: &Value,
) -> Result<(i32, Option<String>), String> {
    use constants::manager::*;
    let id = payload["id"]
        .as_str()
        .ok_or("errors:submission.invalidId")?;
    crate::state::safe_asset_id(id).map_err(|_| "errors:submission.invalidId")?;
    let version = payload
        .get("version")
        .map(|value| {
            value
                .as_i64()
                .and_then(|version| i32::try_from(version).ok())
                .filter(|version| *version >= 0)
                .ok_or("errors:submission.invalid")
        })
        .transpose()?;
    let owner = (user.role != "admin").then_some(user.user_id);
    let moderation = db::Moderation {
        pool,
        id,
        owner,
        version,
    };

    let version = match event {
        EDIT_SUBMISSION => {
            let patch = edit_patch(payload)?;
            moderation.change_pending(&patch, false).await?
        }
        APPROVE_SUBMISSION => return approve(&moderation, user.user_id, payload).await,
        REJECT_SUBMISSION => {
            let mut patch = json!({});
            copy_category(payload, &mut patch)?;
            if let Some(reason) = payload.get("reason").filter(|reason| !reason.is_null()) {
                let reason = reason.as_str().ok_or("errors:submission.invalid")?;
                if reason.chars().count() > 500 {
                    return Err("errors:submission.reasonTooLong".into());
                }
                if reason.contains('\0') {
                    return Err("errors:submission.invalid".into());
                }
                patch["reason"] = json!(reason);
            }
            moderation.change_pending(&patch, true).await?
        }
        REOPEN_SUBMISSION => {
            let keep = payload
                .get("keepInTarget")
                .map(|keep| keep.as_bool().ok_or("errors:submission.invalid"))
                .transpose()?
                .unwrap_or_default();
            return moderation.reopen(keep).await;
        }
        DELETE_SUBMISSION => moderation.delete().await?,
        _ => unreachable!(),
    };
    Ok((version, None))
}

fn copy_category(payload: &Value, patch: &mut Value) -> Result<(), &'static str> {
    if let Some(category) = payload.get("category") {
        if !category.is_null() && SubmissionCategory::deserialize(category).is_err() {
            return Err("errors:submission.invalidCategory");
        }
        patch["category"] = category.clone();
    }
    Ok(())
}

fn edit_patch(payload: &Value) -> Result<Value, &'static str> {
    let mut patch = json!({});
    copy_category(payload, &mut patch)?;
    if let Some(mut question) = payload.get("question").cloned() {
        if !question.is_object() {
            return Err("errors:submission.invalidQuestion");
        }
        validation::validate_and_normalize_question(&mut question)?;
        patch["question"] = question;
    }
    if let Some(name) = payload.get("submittedBy") {
        let name = if name.is_null() {
            ""
        } else {
            name.as_str().ok_or("errors:submission.invalid")?.trim()
        };
        if !name.is_empty() && crate::http::submitted_by_rejected(name) {
            return Err("errors:submission.invalid");
        }
        patch["submittedBy"] = json!((!name.is_empty()).then_some(name));
    }
    Ok(patch)
}

async fn approve(
    moderation: &db::Moderation<'_>,
    user_id: i64,
    payload: &Value,
) -> Result<(i32, Option<String>), String> {
    use db::SubmissionQuiz;
    let to_catalog = payload
        .get("toCatalog")
        .map(|value| value.as_bool().ok_or("errors:submission.invalid"))
        .transpose()?
        .unwrap_or_default();
    match (
        to_catalog,
        payload.get("quizzId"),
        payload.get("newQuizTitle"),
    ) {
        (true, None, None) => {
            let tags = payload.get("tags").cloned().unwrap_or_else(|| json!([]));
            let version = moderation.approve_to_catalog(user_id, tags).await?;
            Ok((version, None))
        }
        (false, Some(id), None) => {
            let id = id.as_str().ok_or("errors:submission.quizzNotFound")?;
            crate::state::safe_asset_id(id).map_err(|_| "errors:submission.quizzNotFound")?;
            let version =
                db::approve_submission_to_quiz(moderation, SubmissionQuiz::Existing(id)).await?;
            Ok((version, Some(id.into())))
        }
        (false, None, Some(subject)) => {
            let subject = subject
                .as_str()
                .ok_or("errors:quizz.invalidPayload")?
                .trim();
            super::quizz::validate_subject(subject)?;
            let id = super::quizz::normalize_filename(subject);
            let target = SubmissionQuiz::New {
                id: &id,
                subject,
                owner: user_id,
            };
            let version = db::approve_submission_to_quiz(moderation, target).await?;
            Ok((version, Some(id)))
        }
        (false, None, None) => Err("errors:submission.quizzNotFound".into()),
        _ => Err("errors:submission.invalid".into()),
    }
}

#[cfg(test)]
pub(crate) async fn apply_pending_question_edit(
    pool: &Option<sqlx::PgPool>,
    id: &str,
    question: Value,
    owner: Option<i64>,
) -> Result<(), String> {
    let patch = edit_patch(&json!({ "question": question }))?;
    db::Moderation {
        pool,
        id,
        owner,
        version: None,
    }
    .change_pending(&patch, false)
    .await?;
    Ok(())
}

#[cfg(test)]
pub(crate) async fn approve_submission_to_catalog(
    pool: &Option<sqlx::PgPool>,
    id: &str,
    user_id: i64,
    owner: Option<i64>,
) -> Result<(), String> {
    let moderation = db::Moderation {
        pool,
        id,
        owner,
        version: None,
    };
    moderation.approve_to_catalog(user_id, json!([])).await?;
    Ok(())
}

#[cfg(test)]
mod decision_tests;

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_new_quiz_approval_acknowledges_its_generated_id() {
        use constants::manager::*;
        let new_quiz = json!({ "version": 0, "newQuizTitle": "From proposals" });
        assert_eq!(
            decision_ack(APPROVE_SUBMISSION, &new_quiz, 1, Some("generated-id")),
            json!({ "ok": true, "version": 1, "quizId": "generated-id" })
        );
        for (event, payload, quiz) in [
            (
                APPROVE_SUBMISSION,
                json!({ "version": 1, "quizzId": "existing" }),
                Some("existing"),
            ),
            (
                APPROVE_SUBMISSION,
                json!({ "version": 1, "toCatalog": true }),
                None,
            ),
            (
                APPROVE_SUBMISSION,
                json!({ "newQuizTitle": "Legacy" }),
                Some("created"),
            ),
            (
                REOPEN_SUBMISSION,
                json!({ "version": 1, "newQuizTitle": "ignored" }),
                Some("existing"),
            ),
        ] {
            assert_eq!(
                decision_ack(event, &payload, 2, quiz),
                json!({ "ok": true, "version": 2 })
            );
        }
    }

    #[tokio::test]
    async fn every_decision_is_acknowledged_without_a_session() {
        use crate::socket::test_support::{connect_with_role, empty_registry, AbortOnDrop};
        let (client, socket, mut ctx, server) =
            connect_with_role(1, "user", "submission-auth", empty_registry().await).await;
        let _server = AbortOnDrop(server);
        ctx.session_token = None;
        super::register(&socket, ctx);
        for event in [
            "manager:editSubmission",
            "manager:approveSubmission",
            "manager:rejectSubmission",
            "manager:reopenSubmission",
            "manager:deleteSubmission",
        ] {
            client
                .emit_with_ack(event, Some(json!({ "id": "private" })))
                .await;
            let first = client.poll_packets().await;
            let packets = if first.contains("431") && first.contains("manager:unauthorized") {
                first
            } else {
                format!("{}\u{1e}{}", first, client.poll_packets().await)
            };
            assert!(
                packets
                    .split('\u{1e}')
                    .any(|packet| packet == r#"431[{"error":"errors:class.unauthorized"}]"#),
                "{event}: {packets}"
            );
            assert!(
                packets.contains("manager:unauthorized"),
                "{event}: {packets}"
            );
        }
    }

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
        let user = db::users::AuthUser {
            user_id: 1,
            role: "user".into(),
        };
        use constants::manager::*;
        for (event, payload) in [
            (
                EDIT_SUBMISSION,
                json!({ "id": "igel", "question": question }),
            ),
            (
                EDIT_SUBMISSION,
                json!({ "id": "igel", "category": "history" }),
            ),
            (
                REJECT_SUBMISSION,
                json!({ "id": "igel", "reason": "doppelt" }),
            ),
            (
                APPROVE_SUBMISSION,
                json!({ "id": "igel", "quizzId": "quiz" }),
            ),
            (REOPEN_SUBMISSION, json!({ "id": "igel" })),
            (DELETE_SUBMISSION, json!({ "id": "igel" })),
        ] {
            assert_eq!(
                decide(&pool, &user, event, &payload).await.unwrap_err(),
                "errors:submission.saveFailed",
                "{event}"
            );
        }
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
                assert_eq!(error, "errors:submission.notPending");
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
