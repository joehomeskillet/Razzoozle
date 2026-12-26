//! CLASSES handlers — manage class rosters for Klassen-Modus
//!
//! class:list — list all classes for the user
//! class:create — create a new class
//! class:update — update class name
//! class:delete — delete a class (cascades to class_students / labels; students retained)
//! class:setActive — set active status on one class
//! class:bulkSetActive — bulk activate/deactivate
//! class:bulkDelete — bulk delete classes (students retained)
//! class:addStudent — add a student to a class
//! class:removeStudent — remove a student from a class
//! class:updateStudent — update a student's display name
//! class:getStudents — fetch students for a class

use super::super::HandlerCtx;
use crate::db;
use razzoozle_protocol::constants;
use serde::Deserialize;
use socketioxide::extract::{Data, SocketRef};
use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// Max ids accepted per class bulk op (matches users/results bulk cap).
const BULK_MAX_IDS: usize = db::classes::BULK_MAX_IDS;

#[derive(Debug, Deserialize)]
struct SetActivePayload {
    id: i64,
    active: bool,
}

#[derive(Debug, Deserialize)]
struct BulkSetActivePayload {
    ids: Vec<i64>,
    active: bool,
}

#[derive(Debug, Deserialize)]
struct BulkDeletePayload {
    ids: Vec<i64>,
}

/// Map a known db-layer ownership/permission error string to a distinct i18n
/// error key so the client toast can tell "not your class/student" apart from
/// a generic operation failure. Falls back to `fallback` for anything else.
fn ownership_error_key(err: &str, fallback: &'static str) -> &'static str {
    match err {
        "permission denied for one or more classes" | "class not found or not owned" => {
            "errors:class.classNotOwned"
        }
        "cannot manage student" => "errors:class.cannotManageStudent",
        _ => fallback,
    }
}

pub fn register(socket: &SocketRef, ctx: HandlerCtx) {
    register_list(socket, ctx.clone());
    register_create(socket, ctx.clone());
    register_update(socket, ctx.clone());
    register_delete(socket, ctx.clone());
    register_set_active(socket, ctx.clone());
    register_bulk_set_active(socket, ctx.clone());
    register_bulk_delete(socket, ctx.clone());
    register_add_student(socket, ctx.clone());
    register_remove_student(socket, ctx.clone());
    register_update_student(socket, ctx.clone());
    register_get_students(socket, ctx.clone());
    register_move_student(socket, ctx.clone());
    register_remove_from_class(socket, ctx.clone());
    register_student_classes(socket, ctx.clone());
    register_list_all_students(socket, ctx.clone());
    register_create_student(socket, ctx.clone());
    register_student_pin(socket, ctx.clone());
    register_regen_pin(socket, ctx.clone());
}

/// Re-emit `class:data` so the manager list reflects the mutation (WP-E1 list refresh).
async fn emit_class_list_refresh(socket: &SocketRef, ctx: &HandlerCtx, me: Option<i64>) {
    let classes = db::get_classes(&ctx.db_pool, me).await;
    socket.emit(constants::class::DATA, &classes).ok();
}

fn register_list(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::class::LIST, {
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
                let classes = db::get_classes(&ctx.db_pool, me).await;

                socket.emit(constants::class::DATA, &classes).ok();
            });
        }
    });
}

fn register_create(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::class::CREATE, {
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

                let name = match payload.get("name").and_then(|v| v.as_str()) {
                    Some(n) if !n.is_empty() => n,
                    _ => {
                        socket
                            .emit(constants::class::ERROR, "errors:class.invalidName")
                            .ok();
                        return;
                    }
                };

                match db::create_class(&ctx.db_pool, name, user.user_id).await {
                    Ok(id) => {
                        let class_obj = serde_json::json!({
                            "id": id,
                            "name": name,
                        });
                        socket
                            .emit(constants::class::CREATE_SUCCESS, &class_obj)
                            .ok();
                    }
                    Err(e) => {
                        eprintln!("Failed to create class: {}", e);
                        socket
                            .emit(constants::class::ERROR, "errors:class.createFailed")
                            .ok();
                    }
                }
            });
        }
    });
}

fn register_update(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::class::UPDATE, {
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

                let class_id = match payload.get("id").and_then(|v| v.as_i64()) {
                    Some(id) => id,
                    _ => {
                        socket
                            .emit(constants::class::ERROR, "errors:class.invalidId")
                            .ok();
                        return;
                    }
                };

                let name = match payload.get("name").and_then(|v| v.as_str()) {
                    Some(n) if !n.is_empty() => n,
                    _ => {
                        socket
                            .emit(constants::class::ERROR, "errors:class.invalidName")
                            .ok();
                        return;
                    }
                };

                let me = if user.role == "admin" {
                    None
                } else {
                    Some(user.user_id)
                };

                match db::update_class(&ctx.db_pool, class_id, name, me).await {
                    Ok(0) => {
                        socket
                            .emit(constants::class::ERROR, "errors:class.classNotOwned")
                            .ok();
                        emit_class_list_refresh(&socket, &ctx, me).await;
                    }
                    Ok(_) => {
                        socket
                            .emit(constants::class::UPDATE_SUCCESS, &serde_json::json!({}))
                            .ok();
                        emit_class_list_refresh(&socket, &ctx, me).await;
                    }
                    Err(e) => {
                        eprintln!("Failed to update class: {}", e);
                        socket
                            .emit(constants::class::ERROR, "errors:class.updateFailed")
                            .ok();
                    }
                }
            });
        }
    });
}

fn register_delete(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::class::DELETE, {
        let ctx = ctx.clone();

        move |socket: SocketRef, Data::<i64>(class_id)| {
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

                match db::delete_class(&ctx.db_pool, class_id, me).await {
                    Ok(0) => {
                        tracing::warn!(
                            "class:delete denied: class_id={} actor_user_id={} actor_role={}",
                            class_id, user.user_id, user.role
                        );
                        socket
                            .emit(constants::class::ERROR, "errors:class.classNotOwned")
                            .ok();
                        emit_class_list_refresh(&socket, &ctx, me).await;
                    }
                    Ok(rows_affected) => {
                        tracing::info!(
                            "class:delete: class_id={} actor_user_id={} actor_role={} rows_affected={}",
                            class_id, user.user_id, user.role, rows_affected
                        );
                        socket.emit(constants::class::DELETE_SUCCESS, &serde_json::json!({"id": class_id})).ok();
                    }
                    Err(e) => {
                        tracing::warn!(
                            "class:delete failed: class_id={} actor_user_id={} actor_role={} error={}",
                            class_id, user.user_id, user.role, e
                        );
                        socket.emit(constants::class::ERROR, "errors:class.deleteFailed").ok();
                    }
                }
            });
        }
    });
}

fn register_set_active(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::class::SET_ACTIVE, {
        let ctx = ctx.clone();

        move |socket: SocketRef, Data::<SetActivePayload>(payload)| {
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

                if payload.id <= 0 {
                    socket
                        .emit(constants::class::ERROR, "errors:class.invalidId")
                        .ok();
                    return;
                }

                let me = if user.role == "admin" {
                    None
                } else {
                    Some(user.user_id)
                };

                match db::set_class_active(&ctx.db_pool, payload.id, payload.active, me).await {
                    Ok(0) => {
                        socket
                            .emit(constants::class::ERROR, "errors:class.classNotOwned")
                            .ok();
                        emit_class_list_refresh(&socket, &ctx, me).await;
                    }
                    Ok(_) => {
                        socket
                            .emit(
                                constants::class::ACTIVE_SET,
                                &serde_json::json!({
                                    "id": payload.id,
                                    "active": payload.active,
                                }),
                            )
                            .ok();
                        emit_class_list_refresh(&socket, &ctx, me).await;
                    }
                    Err(e) => {
                        tracing::warn!(
                            "class:setActive failed: class_id={} actor_user_id={} error={}",
                            payload.id,
                            user.user_id,
                            e
                        );
                        socket
                            .emit(constants::class::ERROR, "errors:class.updateFailed")
                            .ok();
                    }
                }
            });
        }
    });
}

fn register_bulk_set_active(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::class::BULK_SET_ACTIVE, {
        let ctx = ctx.clone();

        move |socket: SocketRef, Data::<BulkSetActivePayload>(payload)| {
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

                if payload.ids.is_empty() {
                    socket
                        .emit(constants::class::ERROR, "errors:class.bulkEmpty")
                        .ok();
                    return;
                }
                if payload.ids.len() > BULK_MAX_IDS {
                    socket
                        .emit(constants::class::ERROR, "errors:class.bulkTooMany")
                        .ok();
                    return;
                }

                let me = if user.role == "admin" {
                    None
                } else {
                    Some(user.user_id)
                };

                match db::bulk_set_class_active(
                    &ctx.db_pool,
                    payload.ids,
                    payload.active,
                    me,
                    BULK_MAX_IDS,
                )
                .await
                {
                    Ok(outcome) => {
                        socket
                            .emit(constants::class::BULK_ACTIVE_SET, &outcome)
                            .ok();
                        emit_class_list_refresh(&socket, &ctx, me).await;
                    }
                    Err(e) => {
                        tracing::warn!(
                            "class:bulkSetActive failed: actor_user_id={} error={}",
                            user.user_id,
                            e
                        );
                        socket
                            .emit(constants::class::ERROR, "errors:class.updateFailed")
                            .ok();
                    }
                }
            });
        }
    });
}

fn register_bulk_delete(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::class::BULK_DELETE, {
        let ctx = ctx.clone();

        move |socket: SocketRef, Data::<BulkDeletePayload>(payload)| {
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

                if payload.ids.is_empty() {
                    socket
                        .emit(constants::class::ERROR, "errors:class.bulkEmpty")
                        .ok();
                    return;
                }
                if payload.ids.len() > BULK_MAX_IDS {
                    socket
                        .emit(constants::class::ERROR, "errors:class.bulkTooMany")
                        .ok();
                    return;
                }

                let me = if user.role == "admin" {
                    None
                } else {
                    Some(user.user_id)
                };

                match db::bulk_delete_classes(&ctx.db_pool, payload.ids, me, BULK_MAX_IDS).await
                {
                    Ok(outcome) => {
                        tracing::info!(
                            "class:bulkDelete: actor_user_id={} actor_role={} succeeded={} failed={}",
                            user.user_id,
                            user.role,
                            outcome.succeeded.len(),
                            outcome.failed.len()
                        );
                        socket
                            .emit(constants::class::BULK_DELETED, &outcome)
                            .ok();
                        emit_class_list_refresh(&socket, &ctx, me).await;
                    }
                    Err(e) => {
                        tracing::warn!(
                            "class:bulkDelete failed: actor_user_id={} error={}",
                            user.user_id,
                            e
                        );
                        socket
                            .emit(constants::class::ERROR, "errors:class.deleteFailed")
                            .ok();
                    }
                }
            });
        }
    });
}

fn register_add_student(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::class::ADD_STUDENT, {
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

                let class_id = match payload.get("classId").and_then(|v| v.as_i64()) {
                    Some(id) => id,
                    _ => {
                        socket
                            .emit(constants::class::ERROR, "errors:class.invalidClassId")
                            .ok();
                        return;
                    }
                };

                let display_name = match payload.get("displayName").and_then(|v| v.as_str()) {
                    Some(n) if !n.is_empty() => n,
                    _ => {
                        socket
                            .emit(constants::class::ERROR, "errors:class.invalidName")
                            .ok();
                        return;
                    }
                };

                // Verify class ownership before adding student
                let me = if user.role == "admin" {
                    None
                } else {
                    Some(user.user_id)
                };
                match db::get_class(&ctx.db_pool, class_id, me).await {
                    Ok(_) => {
                        // Class exists and is owned
                        match db::add_student(&ctx.db_pool, class_id, display_name, user.user_id)
                            .await
                        {
                            Ok(student_id) => {
                                let student_obj = serde_json::json!({
                                    "id": student_id,
                                    "displayName": display_name,
                                    "classId": class_id,
                                });
                                socket
                                    .emit(constants::class::STUDENT_ADDED, &student_obj)
                                    .ok();
                            }
                            Err(e) => {
                                eprintln!("Failed to add student: {}", e);
                                socket
                                    .emit(constants::class::ERROR, "errors:class.addStudentFailed")
                                    .ok();
                            }
                        }
                    }
                    Err(e) if e == "class not found" => {
                        socket
                            .emit(constants::class::ERROR, "errors:class.classNotOwned")
                            .ok();
                        emit_class_list_refresh(&socket, &ctx, me).await;
                    }
                    Err(e) => {
                        tracing::error!("Failed to look up class before adding student: {e}");
                        socket
                            .emit(constants::class::ERROR, "errors:class.addStudentFailed")
                            .ok();
                    }
                }
            });
        }
    });
}

fn register_remove_student(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::class::REMOVE_STUDENT, {
        let ctx = ctx.clone();

        move |socket: SocketRef, Data::<i64>(student_id)| {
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

                match db::remove_student(&ctx.db_pool, student_id, me).await {
                    Ok(0) => {
                        socket
                            .emit(constants::class::ERROR, "errors:class.cannotManageStudent")
                            .ok();
                        super::students::emit_student_list_refresh(&socket, &ctx, me).await;
                    }
                    Ok(_) => {
                        socket
                            .emit(
                                constants::class::STUDENT_REMOVED,
                                &serde_json::json!({"studentId": student_id}),
                            )
                            .ok();
                    }
                    Err(e) => {
                        eprintln!("Failed to remove student: {}", e);
                        socket
                            .emit(constants::class::ERROR, "errors:class.removeStudentFailed")
                            .ok();
                    }
                }
            });
        }
    });
}

// An omitted patch field preserves the saved value. Null explicitly clears it.
fn birthdate_from_update(payload: &serde_json::Value) -> Result<db::BirthdatePatch, &'static str> {
    match payload.get("birthdate") {
        None => Ok(db::BirthdatePatch::Keep),
        Some(serde_json::Value::Null) => Ok(db::BirthdatePatch::Clear),
        Some(serde_json::Value::String(date)) if date.is_empty() => Ok(db::BirthdatePatch::Keep),
        Some(serde_json::Value::String(date)) => {
            let parsed = chrono::NaiveDate::parse_from_str(date, "%Y-%m-%d")
                .map_err(|_| "errors:class.invalidBirthdate")?;
            if parsed > chrono::Utc::now().date_naive() {
                return Err("errors:class.birthdateInFuture");
            }
            Ok(db::BirthdatePatch::Set(parsed))
        }
        Some(_) => Err("errors:class.invalidBirthdate"),
    }
}

fn register_update_student(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::class::UPDATE_STUDENT, {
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

                let student_id = match payload.get("id").and_then(|v| v.as_i64()) {
                    Some(id) => id,
                    _ => {
                        socket
                            .emit(constants::class::ERROR, "errors:class.invalidId")
                            .ok();
                        return;
                    }
                };

                let display_name = payload
                    .get("displayName")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.is_empty());
                let first_name = payload
                    .get("firstName")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.is_empty());
                let last_name = payload.get("lastName").and_then(|value| {
                    if value.is_null() {
                        Some("")
                    } else {
                        value.as_str()
                    }
                });
                let birthdate = match birthdate_from_update(&payload) {
                    Ok(patch) => patch,
                    Err(key) => {
                        if key == "errors:class.birthdateInFuture" {
                            tracing::warn!(
                                "class:updateStudent rejected: birthdate is in the future"
                            );
                        }
                        socket.emit(constants::class::ERROR, key).ok();
                        return;
                    }
                };

                let me = if user.role == "admin" {
                    None
                } else {
                    Some(user.user_id)
                };

                match db::update_student(
                    &ctx.db_pool,
                    student_id,
                    display_name,
                    first_name,
                    last_name,
                    birthdate,
                    me,
                )
                .await
                {
                    Ok(None) => {
                        socket
                            .emit(constants::class::ERROR, "errors:class.cannotManageStudent")
                            .ok();
                        super::students::emit_student_list_refresh(&socket, &ctx, me).await;
                    }
                    Ok(Some(event)) => {
                        socket.emit(constants::class::STUDENT_UPDATED, &event).ok();
                    }
                    Err(e) => {
                        eprintln!("Failed to update student: {}", e);
                        socket
                            .emit(constants::class::ERROR, "errors:class.updateStudentFailed")
                            .ok();
                    }
                }
            });
        }
    });
}

fn emit_students(socket: &SocketRef, class_id: i64, loaded: Result<Vec<serde_json::Value>, ()>) {
    match loaded {
        Ok(students) => socket.emit(
            constants::class::STUDENTS_DATA,
            &serde_json::json!({
                "classId": class_id,
                "students": students,
            }),
        ),
        Err(()) => socket.emit(
            constants::class::ERROR,
            &("errors:class.studentsFailed", class_id),
        ),
    }
    .ok();
}

fn register_get_students(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::class::GET_STUDENTS, {
        let ctx = ctx.clone();

        move |socket: SocketRef, Data::<i64>(class_id)| {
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
                emit_students(
                    &socket,
                    class_id,
                    db::get_students(&ctx.db_pool, class_id, me).await,
                );
            });
        }
    });
}

fn register_move_student(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::class::MOVE_STUDENT, {
        let ctx = ctx.clone();

        move |socket: SocketRef, Data::<serde_json::Value>(payload)| {
            let ctx = ctx.clone();

            tokio::spawn(async move {
                let user = match ctx.require_user().await {
                    Some(user) => user,
                    None => {
                        socket
                            .emit(constants::class::ERROR, "errors:class.unauthorized")
                            .ok();
                        tracing::warn!("class:moveStudent denied: no user session");
                        return;
                    }
                };

                let student_id = match payload.get("studentId").and_then(|v| v.as_i64()) {
                    Some(id) => id,
                    _ => {
                        socket
                            .emit(constants::class::ERROR, "errors:class.invalidStudentId")
                            .ok();
                        return;
                    }
                };

                let class_id = match payload.get("classId").and_then(|v| v.as_i64()) {
                    Some(id) => id,
                    _ => {
                        socket
                            .emit(constants::class::ERROR, "errors:class.invalidClassId")
                            .ok();
                        return;
                    }
                };

                let me = if user.role == "admin" {
                    None
                } else {
                    Some(user.user_id)
                };

                match db::move_student_to_class(&ctx.db_pool, student_id, class_id, me).await {
                    Ok(()) => {
                        // Fetch the student's classes to get the joinedAt timestamp
                        match db::get_student_classes(&ctx.db_pool, student_id, me).await {
                            Ok(classes) => {
                                // Find the joined_at for the target class
                                if let Some(class) = classes.iter().find(|c| {
                                    c.get("id").and_then(|v| v.as_i64()) == Some(class_id)
                                }) {
                                    if let Some(joined_at) =
                                        class.get("joinedAt").and_then(|v| v.as_str())
                                    {
                                        socket
                                            .emit(
                                                constants::class::STUDENT_MOVED,
                                                &serde_json::json!({
                                                    "studentId": student_id,
                                                    "classId": class_id,
                                                    "joinedAt": joined_at,
                                                }),
                                            )
                                            .ok();
                                    }
                                }
                            }
                            Err(e) => {
                                tracing::warn!("class:moveStudent failed to fetch classes: {}", e);
                                socket
                                    .emit(constants::class::ERROR, "errors:class.moveStudentFailed")
                                    .ok();
                            }
                        }
                    }
                    Err(e) => {
                        tracing::warn!("class:moveStudent failed: {}", e);
                        let key = ownership_error_key(&e, "errors:class.moveStudentFailed");
                        socket.emit(constants::class::ERROR, key).ok();
                    }
                }
            });
        }
    });
}

fn register_remove_from_class(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::class::REMOVE_FROM_CLASS, {
        let ctx = ctx.clone();

        move |socket: SocketRef, Data::<serde_json::Value>(payload)| {
            let ctx = ctx.clone();

            tokio::spawn(async move {
                let user = match ctx.require_user().await {
                    Some(user) => user,
                    None => {
                        socket
                            .emit(constants::class::ERROR, "errors:class.unauthorized")
                            .ok();
                        tracing::warn!("class:removeFromClass denied: no user session");
                        return;
                    }
                };

                let student_id = match payload.get("studentId").and_then(|v| v.as_i64()) {
                    Some(id) => id,
                    _ => {
                        socket
                            .emit(constants::class::ERROR, "errors:class.invalidStudentId")
                            .ok();
                        return;
                    }
                };

                let class_id = match payload.get("classId").and_then(|v| v.as_i64()) {
                    Some(id) => id,
                    _ => {
                        socket
                            .emit(constants::class::ERROR, "errors:class.invalidClassId")
                            .ok();
                        return;
                    }
                };

                let me = if user.role == "admin" {
                    None
                } else {
                    Some(user.user_id)
                };

                match db::remove_student_from_class(&ctx.db_pool, student_id, class_id, me).await {
                    Ok(()) => {
                        socket
                            .emit(
                                constants::class::REMOVED_FROM_CLASS,
                                &serde_json::json!({
                                    "studentId": student_id,
                                    "classId": class_id,
                                    // Migration 022 removed the orphan-delete trigger: a
                                    // student is never deleted here, only unlinked from
                                    // this class. Kept as `false` (not deleted, ever) for
                                    // backward-compat with the client's existing payload
                                    // shape/branch — the student always survives.
                                    "studentDeleted": false,
                                }),
                            )
                            .ok();
                    }
                    Err(e) => {
                        tracing::warn!("class:removeFromClass failed: {}", e);
                        let key = ownership_error_key(&e, "errors:class.removeFromClassFailed");
                        socket.emit(constants::class::ERROR, key).ok();
                    }
                }
            });
        }
    });
}

fn register_student_classes(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::class::STUDENT_CLASSES, {
        let ctx = ctx.clone();

        move |socket: SocketRef, Data::<serde_json::Value>(payload)| {
            let ctx = ctx.clone();

            tokio::spawn(async move {
                let user = match ctx.require_user().await {
                    Some(user) => user,
                    None => {
                        socket
                            .emit(constants::class::ERROR, "errors:class.unauthorized")
                            .ok();
                        tracing::warn!("class:studentClasses denied: no user session");
                        return;
                    }
                };

                let student_id = match payload.get("studentId").and_then(|v| v.as_i64()) {
                    Some(id) => id,
                    _ => {
                        socket
                            .emit(constants::class::ERROR, "errors:class.invalidStudentId")
                            .ok();
                        return;
                    }
                };

                let me = if user.role == "admin" {
                    None
                } else {
                    Some(user.user_id)
                };

                match db::get_student_classes(&ctx.db_pool, student_id, me).await {
                    Ok(classes) => {
                        socket
                            .emit(
                                constants::class::STUDENT_CLASSES_DATA,
                                &serde_json::json!({
                                    "studentId": student_id,
                                    "classes": classes,
                                }),
                            )
                            .ok();
                    }
                    Err(e) => {
                        tracing::warn!("class:studentClasses failed: {}", e);
                        socket
                            .emit(
                                constants::class::ERROR,
                                "errors:class.getStudentClassesFailed",
                            )
                            .ok();
                    }
                }
            });
        }
    });
}

fn register_list_all_students(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::class::LIST_ALL_STUDENTS, {
        let ctx = ctx.clone();

        move |socket: SocketRef| {
            let ctx = ctx.clone();

            tokio::spawn(async move {
                let user = match ctx.require_user().await {
                    Some(user) => user,
                    None => {
                        socket
                            .emit(constants::class::ERROR, "errors:class.unauthorized")
                            .ok();
                        tracing::warn!("class:listAllStudents denied: no user session");
                        return;
                    }
                };

                let me = if user.role == "admin" {
                    None
                } else {
                    Some(user.user_id)
                };

                match db::list_all_students(&ctx.db_pool, me).await {
                    Ok(students) => {
                        socket
                            .emit(
                                constants::class::ALL_STUDENTS_DATA,
                                &serde_json::json!({
                                    "students": students,
                                }),
                            )
                            .ok();
                    }
                    Err(e) => {
                        tracing::warn!("class:listAllStudents failed: {}", e);
                        socket
                            .emit(
                                constants::class::ERROR,
                                "errors:class.listAllStudentsFailed",
                            )
                            .ok();
                    }
                }
            });
        }
    });
}

/// The student that one create request stored. The lock is held until then, so that
/// a repeat waits for the first request.
type CreatedStudent = Arc<tokio::sync::Mutex<Option<i64>>>;

const CREATE_REQUEST_TTL: Duration = Duration::from_secs(60 * 60);
/// More than the 40 names of one list.
const CREATE_REQUESTS_PER_USER: usize = 100;

/// Recent create requests by user and request id. A client that lost the reply
/// repeats its request and gets the same student instead of a second one.
static CREATE_REQUESTS: Mutex<BTreeMap<(i64, String), (Instant, CreatedStudent)>> =
    Mutex::new(BTreeMap::new());

fn create_request(user_id: i64, request_id: &str) -> CreatedStudent {
    let mut requests = CREATE_REQUESTS.lock().unwrap_or_else(|e| e.into_inner());
    requests.retain(|_, (since, _)| since.elapsed() < CREATE_REQUEST_TTL);
    let key = (user_id, request_id.to_string());
    if let Some((_, created)) = requests.get(&key) {
        return created.clone();
    }
    let own = || requests.iter().filter(|((user, _), _)| *user == user_id);
    if own().count() >= CREATE_REQUESTS_PER_USER {
        let oldest = own().min_by_key(|(_, (since, _))| *since);
        if let Some(oldest) = oldest.map(|(key, _)| key.clone()) {
            requests.remove(&oldest);
        }
    }
    let created = CreatedStudent::default();
    requests.insert(key, (Instant::now(), created.clone()));
    created
}

fn register_create_student(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::class::CREATE_STUDENT, {
        let ctx = ctx.clone();

        move |socket: SocketRef, Data::<serde_json::Value>(payload)| {
            let ctx = ctx.clone();

            tokio::spawn(async move {
                let user = match ctx.require_user().await {
                    Some(user) => user,
                    None => {
                        socket
                            .emit(constants::class::ERROR, "errors:class.unauthorized")
                            .ok();
                        tracing::warn!("class:createStudent denied: no user session");
                        return;
                    }
                };

                let first_name = match payload.get("firstName").and_then(|v| v.as_str()) {
                    Some(n) => {
                        let trimmed = n.trim();
                        if trimmed.is_empty() || trimmed.len() > 255 {
                            socket.emit(constants::class::ERROR, "errors:class.invalidName").ok();
                            return;
                        }
                        trimmed
                    }
                    _ => {
                        socket.emit(constants::class::ERROR, "errors:class.invalidName").ok();
                        return;
                    }
                };

                let last_name = payload.get("lastName").and_then(|v| v.as_str()).unwrap_or("").trim();

                let class_ids: Vec<i64> = payload
                    .get("classIds")
                    .and_then(|v| v.as_array())
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|v| v.as_i64())
                            .collect()
                    })
                    .unwrap_or_default();

                let birthdate = if let Some(date_str) = payload.get("birthdate").and_then(|v| v.as_str()) {
                    match chrono::NaiveDate::parse_from_str(date_str, "%Y-%m-%d") {
                        Ok(d) => {
                            if d > chrono::Utc::now().date_naive() {
                                tracing::warn!("class:createStudent rejected: birthdate is in the future");
                                socket.emit(constants::class::ERROR, "errors:class.birthdateInFuture").ok();
                                return;
                            }
                            Some(d)
                        }
                        Err(_) => {
                            socket.emit(constants::class::ERROR, "errors:class.invalidBirthdate").ok();
                            return;
                        }
                    }
                } else {
                    None
                };

                // Old clients send no request id.
                let request = match payload.get("requestId") {
                    None => CreatedStudent::default(),
                    Some(id) => match id.as_str().filter(|id| (1..=64).contains(&id.len())) {
                        Some(id) => create_request(user.user_id, id),
                        None => {
                            tracing::warn!("class:createStudent rejected: invalid request id");
                            socket.emit(constants::class::ERROR, "errors:class.createStudentFailed").ok();
                            return;
                        }
                    },
                };

                // CRITICAL: Generate PIN SYNC before any .await
                let new_pin = crate::http::emoji_pin::generate_pin();

                let me = if user.role == "admin" { None } else { Some(user.user_id) };

                let mut created = request.lock().await;
                let repeated = match *created {
                    None => None,
                    // A student deleted since then is created again.
                    Some(student_id) => {
                        match db::class_created_student_pin(&ctx.db_pool, student_id, user.user_id).await {
                            Ok(pin) => pin.map(|pin| (student_id, pin)),
                            Err(e) => {
                                tracing::warn!("class:createStudent repeat failed: {}", e);
                                socket.emit(constants::class::ERROR, "errors:class.createStudentFailed").ok();
                                return;
                            }
                        }
                    }
                };

                // Bug A fix: the classIds ownership check must use the admin-aware
                // `me` (None = admin, bypasses ownership), while the student row's
                // owner_id is always the REAL creator (user.user_id) — previously
                // both were collapsed into one `me.unwrap_or(1)` value, so an admin
                // (me=None) got hardcoded to a fake owner_id=1 for the check, which
                // then denied any class not owned by user id 1.
                let stored = match repeated {
                    Some(student) => Ok(student),
                    None => db::create_student(&ctx.db_pool, first_name, last_name, &class_ids, user.user_id, me, birthdate, &new_pin)
                        .await
                        .map(|student_id| (student_id, new_pin)),
                };
                match stored {
                    Ok((student_id, pin)) => {
                        *created = Some(student_id);
                        drop(created);
                        let labels = crate::http::emoji_pin::labels_for(&pin).unwrap_or_default();

                        // Fetch class names for the response
                        let class_names = db::get_student_classes(&ctx.db_pool, student_id, me).await
                            .unwrap_or_default();

                        let display_name = if last_name.is_empty() {
                            first_name.to_string()
                        } else {
                            format!("{} {}", first_name, last_name)
                        };

                        let final_last = if last_name.is_empty() { None } else { Some(last_name) };

                        socket.emit(constants::class::STUDENT_CREATED, &serde_json::json!({
                            "id": student_id,
                            "displayName": display_name,
                            "firstName": first_name,
                            "lastName": final_last,
                            "pin": pin,
                            "labels": labels, "symbols": crate::http::emoji_pin::symbols_of(&pin).unwrap_or_default(),
                            "classes": class_names,
                            "birthdate": birthdate.map(|d| d.format("%Y-%m-%d").to_string()),
                        })).ok();
                    }
                    Err(e) => {
                        tracing::warn!("class:createStudent failed: {}", e);
                        let key = ownership_error_key(&e, "errors:class.createStudentFailed");
                        socket.emit(constants::class::ERROR, key).ok();
                    }
                }
            });
        }
    });
}

fn register_student_pin(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::class::STUDENT_PIN, {
        let ctx = ctx.clone();

        move |socket: SocketRef, Data::<serde_json::Value>(payload)| {
            let ctx = ctx.clone();

            tokio::spawn(async move {
                let user = match ctx.require_user().await {
                    Some(user) => user,
                    None => {
                        socket
                            .emit(constants::class::ERROR, "errors:class.unauthorized")
                            .ok();
                        tracing::warn!("class:studentPin denied: no user session");
                        return;
                    }
                };

                let student_id = match payload.get("studentId").and_then(|v| v.as_i64()) {
                    Some(id) => id,
                    _ => {
                        socket.emit(constants::class::ERROR, "errors:class.invalidStudentId").ok();
                        return;
                    }
                };

                let me = if user.role == "admin" { None } else { Some(user.user_id) };

                match db::class_get_student_pin(&ctx.db_pool, student_id, me).await {
                    Ok(Some(pin)) => {
                        let labels = crate::http::emoji_pin::labels_for(&pin).unwrap_or_default();
                        socket.emit(constants::class::STUDENT_PIN_DATA, &serde_json::json!({
                            "studentId": student_id,
                            "pin": pin,
                            "labels": labels, "symbols": crate::http::emoji_pin::symbols_of(&pin).unwrap_or_default(),
                        })).ok();
                    }
                    Ok(None) => {
                        // Backfill: generate PIN SYNC before any .await
                        let pin = crate::http::emoji_pin::generate_pin();
                        let labels = crate::http::emoji_pin::labels_for(&pin).unwrap_or_default();

                        match db::class_set_student_pin(&ctx.db_pool, student_id, &pin, me).await {
                            Ok(_) => {
                                socket.emit(constants::class::STUDENT_PIN_DATA, &serde_json::json!({
                                    "studentId": student_id,
                                    "pin": pin,
                                    "labels": labels, "symbols": crate::http::emoji_pin::symbols_of(&pin).unwrap_or_default(),
                        })).ok();
                            }
                            Err(e) => {
                                tracing::warn!("class:studentPin failed to set pin: {}", e);
                                socket.emit(constants::class::ERROR, "errors:class.studentPinFailed").ok();
                            }
                        }
                    }
                    Err(e) => {
                        tracing::warn!("class:studentPin failed: {}", e);
                        socket.emit(constants::class::ERROR, "errors:class.studentPinFailed").ok();
                    }
                }
            });
        }
    });
}

fn register_regen_pin(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::class::REGEN_PIN, {
        let ctx = ctx.clone();

        move |socket: SocketRef, Data::<serde_json::Value>(payload)| {
            let ctx = ctx.clone();

            tokio::spawn(async move {
                let user = match ctx.require_user().await {
                    Some(user) => user,
                    None => {
                        socket
                            .emit(constants::class::ERROR, "errors:class.unauthorized")
                            .ok();
                        tracing::warn!("class:regenPin denied: no user session");
                        return;
                    }
                };

                let student_id = match payload.get("studentId").and_then(|v| v.as_i64()) {
                    Some(id) => id,
                    _ => {
                        socket.emit(constants::class::ERROR, "errors:class.invalidStudentId").ok();
                        return;
                    }
                };

                // CRITICAL: Generate PIN SYNC before any .await
                let pin = crate::http::emoji_pin::generate_pin();
                let labels = crate::http::emoji_pin::labels_for(&pin).unwrap_or_default();

                let me = if user.role == "admin" { None } else { Some(user.user_id) };

                match db::class_set_student_pin(&ctx.db_pool, student_id, &pin, me).await {
                    Ok(_) => {
                        socket.emit(constants::class::PIN_REGENERATED, &serde_json::json!({
                            "studentId": student_id,
                            "pin": pin,
                            "labels": labels, "symbols": crate::http::emoji_pin::symbols_of(&pin).unwrap_or_default(),
                        })).ok();
                    }
                    Err(e) => {
                        tracing::warn!("class:regenPin failed: {}", e);
                        socket.emit(constants::class::ERROR, "errors:class.regenPinFailed").ok();
                    }
                }
            });
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    use crate::socket::test_support::{
        capture_logs, captured_logs, connect_with_role, empty_registry,
    };

    #[tokio::test]
    async fn roster_query_failure_is_class_error_not_an_empty_list() {
        let (client, socket, _, server) =
            connect_with_role(91_002, "user", "roster", empty_registry().await).await;
        for (loaded, expected) in [
            (
                Err(()),
                serde_json::json!(["class:error", "errors:class.studentsFailed", 5]),
            ),
            (
                Ok(vec![]),
                serde_json::json!(["class:studentsData", {"classId": 5, "students": []}]),
            ),
        ] {
            emit_students(&socket, 5, loaded);
            let packet = client.poll_packets().await;
            let args: serde_json::Value =
                serde_json::from_str(packet.strip_prefix("42").unwrap()).unwrap();
            assert_eq!(args, expected);
        }
        server.abort();
    }

    #[tokio::test]
    async fn rejected_birthdate_stays_out_of_the_log() {
        let (client, socket, ctx, server) =
            connect_with_role(91_002, "user", "log-teacher", empty_registry().await).await;
        register_create_student(&socket, ctx);

        capture_logs();
        client
            .emit(
                constants::class::CREATE_STUDENT,
                serde_json::json!({ "firstName": "Zebrafink", "birthdate": "2999-12-31" }),
            )
            .await;
        assert_eq!(
            client.poll_events().await,
            vec![(
                constants::class::ERROR.to_string(),
                serde_json::json!("errors:class.birthdateInFuture")
            )]
        );
        let logs = captured_logs();
        assert!(logs.contains("class:createStudent rejected"), "{logs}");
        assert!(
            !logs.contains("2999-12-31") && !logs.contains("Zebrafink"),
            "{logs}"
        );
        server.abort();
    }

    #[test]
    fn a_repeated_create_request_finds_the_first_one_of_the_same_user() {
        let first = create_request(91_020, "row-1");
        assert!(Arc::ptr_eq(&first, &create_request(91_020, "row-1")));
        assert!(!Arc::ptr_eq(&first, &create_request(91_020, "row-2")));
        assert!(!Arc::ptr_eq(&first, &create_request(91_021, "row-1")));

        // The memory of one account stays bounded. The oldest request goes first.
        for n in 0..CREATE_REQUESTS_PER_USER {
            create_request(91_020, &format!("more-{n}"));
        }
        let requests = CREATE_REQUESTS.lock().unwrap();
        let own = requests.keys().filter(|(user, _)| *user == 91_020);
        assert_eq!(own.count(), CREATE_REQUESTS_PER_USER);
        assert!(!requests.contains_key(&(91_020, "row-1".to_string())));
        assert!(requests.contains_key(&(91_021, "row-1".to_string())));
    }

    /// The server stored the student, but its reply was lost: the client repeats.
    #[tokio::test]
    #[ignore = "requires disposable PostgreSQL"]
    async fn a_repeated_create_returns_the_same_student_with_its_pin() {
        let pool = crate::migrate::tests::disposable_test_pool().await;
        let run = uuid::Uuid::new_v4().simple().to_string();
        let teacher = db::users::create_user(&pool, &run, "test-only", "lehrkraft")
            .await
            .unwrap();
        let session = db::users::mint_session(&pool, teacher, 7).await.unwrap();
        let class_id: i64 =
            sqlx::query_scalar("INSERT INTO classes (name, owner_id) VALUES ($1, $2) RETURNING id")
                .bind(&run)
                .bind(teacher)
                .fetch_one(&pool)
                .await
                .unwrap();
        let (client, socket, mut ctx, server) =
            connect_with_role(teacher, "lehrkraft", &run, empty_registry().await).await;
        ctx.db_pool = Some(pool.clone());
        ctx.session_token = Some(session);
        register_create_student(&socket, ctx);

        let send = |request_id: &str| {
            client.emit(
                constants::class::CREATE_STUDENT,
                serde_json::json!({
                    "firstName": "Ada", "classIds": [class_id], "requestId": request_id
                }),
            )
        };
        let replies = |count: usize| {
            let client = &client;
            async move {
                let mut replies = Vec::new();
                while replies.len() < count {
                    for (event, data) in client.poll_events().await {
                        assert_eq!(event, constants::class::STUDENT_CREATED, "{data}");
                        replies.push(data);
                    }
                }
                replies
            }
        };

        // The repeat may arrive while the first request is still being stored.
        send("row-1").await;
        send("row-1").await;
        let same = replies(2).await;
        send("row-2").await;
        let other = replies(1).await;
        let first_id = same[0]["id"].as_i64().unwrap();
        sqlx::query("DELETE FROM students WHERE id = $1")
            .bind(first_id)
            .execute(&pool)
            .await
            .unwrap();
        send("row-1").await;
        let again = replies(1).await;
        let stored: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM students WHERE owner_id = $1")
            .bind(teacher)
            .fetch_one(&pool)
            .await
            .unwrap();

        for cleanup in [
            "DELETE FROM students WHERE owner_id = $1",
            "DELETE FROM classes WHERE owner_id = $1",
            "DELETE FROM users WHERE id = $1",
        ] {
            sqlx::query(cleanup)
                .bind(teacher)
                .execute(&pool)
                .await
                .unwrap();
        }
        server.abort();

        assert_eq!(same[0], same[1]);
        assert_eq!(same[0]["symbols"].as_array().unwrap().len(), 4);
        assert_eq!(same[0]["classes"][0]["id"], class_id);
        assert_ne!(other[0]["id"], same[0]["id"]);
        assert_ne!(
            again[0]["id"], same[0]["id"],
            "a deleted student is created again"
        );
        assert_eq!(stored, 2);
    }
}
