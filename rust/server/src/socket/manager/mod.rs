//! MANAGER.* — manager/quiz-host control handlers

use super::HandlerCtx;
use socketioxide::extract::{AckSender, SocketRef};
use std::future::Future;

pub mod auth;
pub mod balance_teams;
pub mod catalog;
pub mod classes;
pub mod config;
pub mod config_helper;
pub mod game_flow;
pub mod game_state;
pub mod games_list;
pub mod labels;
pub mod media;
pub mod players;
pub mod plugins;
pub(crate) mod plugins_zip;
pub mod public;
pub mod quizz;
pub mod students;
pub mod submissions;
pub mod theme;
pub mod theme_templates;
pub mod user_ai;

pub fn register(socket: &SocketRef, ctx: HandlerCtx) {
    auth::register(socket, ctx.clone());
    catalog::register(socket, ctx.clone());
    labels::register(socket, ctx.clone());
    classes::register(socket, ctx.clone());
    students::register(socket, ctx.clone());
    config::register(socket, ctx.clone());
    game_flow::register(socket, ctx.clone());
    game_state::register(socket, ctx.clone());
    games_list::register(socket, ctx.clone());
    players::register(socket, ctx.clone());
    balance_teams::register(socket, ctx.clone());
    public::register(socket, ctx.clone());
    media::register(socket, ctx.clone());
    quizz::register(socket, ctx.clone());
    submissions::register(socket, ctx.clone());
    theme::register(socket, ctx.clone());
    theme_templates::register(socket, ctx.clone());
    plugins::register(socket, ctx.clone());
    user_ai::register(socket, ctx.clone());
}

/// Why a host command had no effect.
pub(crate) enum Refusal {
    Denied,
    GameNotFound,
    /// The game is no longer where the command belongs.
    Outdated,
    /// The host has been told by an event of its own.
    Reported,
}

/// Runs a host command and acknowledges it afterwards: `true` once it took
/// effect, otherwise `false` (denied), an error key or `null` (already told).
pub(crate) fn answer_host_command(
    ack: AckSender,
    command: impl Future<Output = Result<(), Refusal>> + Send + 'static,
) {
    tokio::spawn(async move {
        let answer = match command.await {
            Ok(()) => serde_json::json!(true),
            Err(Refusal::Denied) => serde_json::json!(false),
            Err(Refusal::GameNotFound) => serde_json::json!("errors:game.notFound"),
            Err(Refusal::Outdated) => serde_json::json!("errors:game.commandOutdated"),
            Err(Refusal::Reported) => serde_json::Value::Null,
        };
        ack.send(&answer).ok();
    });
}

fn list_scope(payload: &serde_json::Value) -> Option<&'static str> {
    payload.get("scope")?.as_str().map(|scope| match scope {
        "own" => "own",
        "global" => "global",
        _ => "all",
    })
}

#[cfg(test)]
mod r5a_socket {
    use super::{auth, catalog, classes, config, media};
    use crate::db;
    use crate::socket::status_emit::tests::PollingSocketClient;
    use crate::socket::{display, HandlerCtx};
    use crate::state::GameRegistry;
    use chrono::{NaiveDate, Utc};
    use razzoozle_protocol::constants::{
        catalog as catalog_events, class, manager, media as media_events,
    };
    use serde_json::{json, Value};
    use socketioxide::extract::SocketRef;
    use sqlx::PgPool;
    use std::sync::Arc;
    use tokio::sync::RwLock;
    use uuid::Uuid;

    async fn pool() -> PgPool {
        let url = crate::migrate::tests::test_database_url();
        PgPool::connect(&url)
            .await
            .expect("connect to test database")
    }

    async fn create_teacher(pool: &PgPool) -> i64 {
        db::users::create_user(
            pool,
            &format!("r5a_{}", Uuid::new_v4()),
            "test-only",
            "user",
        )
        .await
        .unwrap()
    }

    async fn delete_teacher(pool: &PgPool, id: i64) {
        sqlx::query("DELETE FROM users WHERE id = $1")
            .bind(id)
            .execute(pool)
            .await
            .unwrap();
    }

    async fn connect(
        pool: Option<PgPool>,
        token: Option<String>,
    ) -> (
        PollingSocketClient,
        SocketRef,
        HandlerCtx,
        tokio::task::JoinHandle<()>,
    ) {
        let (client, io, socket, server) = PollingSocketClient::connect().await;
        let quiz = razzoozle_protocol::quizz::Quizz {
            subject: "R5A".into(),
            questions: vec![],
            archived: None,
            theme_id: None,
            cover: None,
        };
        let ctx = HandlerCtx {
            registry: Arc::new(RwLock::new(GameRegistry::new(&None, quiz).await)),
            io,
            client_id: "r5a".into(),
            db_pool: pool,
            session_token: token,
            satellite_token: None,
            user_cache: Arc::new(RwLock::new(None)),
        };
        (client, socket, ctx, server)
    }

    async fn receive(client: &PollingSocketClient, expected: &str) -> Value {
        loop {
            let events = client.poll_events().await;
            if let Some((_, payload)) = events.into_iter().find(|(event, _)| event == expected) {
                return payload;
            }
        }
    }

    fn contains_id(rows: &Value, id: &str) -> bool {
        rows.as_array()
            .expect("list payload")
            .iter()
            .any(|row| row["id"] == id)
    }

    #[tokio::test]
    async fn r5a_display_register_accepts_both_wire_shapes() {
        use razzoozle_protocol::constants::display::{REGISTER, REGISTERED};
        let (client, socket, ctx, server) = connect(None, None).await;
        display::register(&socket, ctx);
        client.emit_without_payload(REGISTER).await;
        assert!(receive(&client, REGISTERED).await["code"].is_string());
        client.emit(REGISTER, json!({"name": "Display R5A"})).await;
        assert!(receive(&client, REGISTERED).await["code"].is_string());
        server.abort();
    }

    #[tokio::test]
    async fn logout_refuses_revocation_without_a_session() {
        let (client, socket, ctx, server) = connect(None, None).await;
        auth::register(&socket, ctx);
        client.emit_with_ack(manager::LOGOUT, None).await;
        assert_eq!(client.poll_packets().await, "431[false]");
        server.abort();
    }

    #[tokio::test]
    #[ignore]
    async fn r5a_logout_revokes_only_this_session_and_closes_its_socket() {
        let pool = pool().await;
        let owner = create_teacher(&pool).await;
        let other_token = db::users::mint_session(&pool, owner, 1).await.unwrap();
        for payload in [None, Some(json!({}))] {
            let token = db::users::mint_session(&pool, owner, 1).await.unwrap();
            let (client, socket, ctx, server) =
                connect(Some(pool.clone()), Some(token.clone())).await;
            auth::register(&socket, ctx.clone());
            catalog::register(&socket, ctx.clone());
            media::register(&socket, ctx.clone());

            client.emit_without_payload(catalog_events::LIST).await;
            assert!(receive(&client, catalog_events::DATA).await.is_array());
            client.emit_without_payload(media_events::LIST).await;
            assert!(receive(&client, media_events::DATA).await.is_array());

            client.emit_with_ack(manager::LOGOUT, payload).await;
            let packets = client.poll_packets().await;
            assert_eq!(packets.split('\u{1e}').next(), Some("431[true]"));
            if !packets.split('\u{1e}').any(|packet| packet == "41") {
                assert_eq!(client.poll_packets().await, "41");
            }
            assert!(ctx.user_cache.read().await.is_none());
            assert!(db::users::session_user(&pool, &token)
                .await
                .unwrap()
                .is_none());
            server.abort();

            let (client, socket, ctx, server) = connect(Some(pool.clone()), Some(token)).await;
            catalog::register(&socket, ctx);
            client.emit_without_payload(catalog_events::LIST).await;
            receive(&client, manager::UNAUTHORIZED).await;
            server.abort();
        }
        assert!(db::users::session_user(&pool, &other_token)
            .await
            .unwrap()
            .is_some());
        delete_teacher(&pool, owner).await;
    }

    #[tokio::test]
    #[ignore]
    async fn r5a_catalog_and_media_mutations_keep_scope_and_report_missing_rows() {
        let pool = pool().await;
        let teacher = create_teacher(&pool).await;
        let other = create_teacher(&pool).await;
        let token = db::users::mint_session(&pool, teacher, 1).await.unwrap();
        let opt = Some(pool.clone());
        let (client, socket, ctx, server) = connect(opt.clone(), Some(token)).await;
        catalog::register(&socket, ctx.clone());
        media::register(&socket, ctx);

        let mut catalog_ids = Vec::new();
        let mut media_ids = Vec::new();
        for owner in [teacher, other] {
            catalog_ids.push(
                db::insert_catalog_entry(
                    &opt,
                    &json!({"question": "R5A"}),
                    "manual",
                    Utc::now(),
                    Some(owner),
                )
                .await
                .unwrap(),
            );
            let id = format!("r5a-{}", Uuid::new_v4());
            let filename = format!("{id}.mp3");
            media_ids.push(
                db::insert_media_asset(
                    &opt,
                    &id,
                    &filename,
                    &format!("/media/audio/{filename}"),
                    0,
                    "audio",
                    "audio",
                    "upload",
                    None,
                    None,
                    Utc::now(),
                    &[],
                    Some(owner),
                )
                .await
                .unwrap(),
            );
        }
        for (table, id) in [
            ("catalog_entries", &catalog_ids[1]),
            ("media_assets", &media_ids[1]),
        ] {
            sqlx::query(&format!(
                "UPDATE {table} SET is_global = true WHERE id = $1"
            ))
            .bind(id)
            .execute(&pool)
            .await
            .unwrap();
        }

        for (list, data, delete, error, ids, message) in [
            (
                catalog_events::LIST,
                catalog_events::DATA,
                catalog_events::DELETE,
                catalog_events::ERROR,
                &catalog_ids,
                "errors:catalog.notFound",
            ),
            (
                media_events::LIST,
                media_events::DATA,
                media_events::DELETE,
                media_events::ERROR,
                &media_ids,
                "errors:media.notFound",
            ),
        ] {
            client.emit(list, json!({"scope": "own"})).await;
            let own = receive(&client, data).await;
            assert!(contains_id(&own, &ids[0]));
            assert!(!contains_id(&own, &ids[1]));

            client.emit_without_payload(list).await;
            assert!(contains_id(&receive(&client, data).await, &ids[1]));

            client.emit(delete, json!({"id": ids[0]})).await;
            let refreshed = receive(&client, data).await;
            assert!(!contains_id(&refreshed, &ids[0]));
            assert!(!contains_id(&refreshed, &ids[1]));

            client.emit(delete, json!({"id": ids[1]})).await;
            assert_eq!(receive(&client, error).await, message);
        }

        server.abort();
        db::delete_catalog_entry(&opt, &catalog_ids[1], Some(other))
            .await
            .unwrap();
        assert!(db::delete_media_asset(&opt, &media_ids[1], Some(other)).await);
        delete_teacher(&pool, teacher).await;
        delete_teacher(&pool, other).await;
    }

    #[tokio::test]
    #[ignore]
    async fn r5a_teacher_cannot_write_global_game_config() {
        let pool = pool().await;
        let teacher = create_teacher(&pool).await;
        let token = db::users::mint_session(&pool, teacher, 1).await.unwrap();
        let before: bool = sqlx::query_scalar("SELECT join_locked FROM games_config WHERE id = 1")
            .fetch_one(&pool)
            .await
            .unwrap();

        let (client, socket, ctx, server) = connect(Some(pool.clone()), Some(token)).await;
        config::register(&socket, ctx);
        client
            .emit(manager::SET_GAME_CONFIG, json!({"joinLocked": !before}))
            .await;
        let replies = client.poll_events().await;
        let after: bool = sqlx::query_scalar("SELECT join_locked FROM games_config WHERE id = 1")
            .fetch_one(&pool)
            .await
            .unwrap();
        if after != before {
            sqlx::query("UPDATE games_config SET join_locked = $1 WHERE id = 1")
                .bind(before)
                .execute(&pool)
                .await
                .unwrap();
        }
        assert!(replies
            .iter()
            .any(|(event, payload)| event == manager::ERROR_MESSAGE
                && payload == "errors:manager.gameConfigAdminRequired"));
        assert!(!replies
            .iter()
            .any(|(event, _)| event == manager::UNAUTHORIZED));
        assert_eq!(after, before);
        server.abort();
        delete_teacher(&pool, teacher).await;
    }

    #[tokio::test]
    #[ignore]
    async fn r5a_stale_result_lookup_and_delete_report_not_found() {
        use razzoozle_protocol::constants::results;

        let pool = pool().await;
        let teacher = create_teacher(&pool).await;
        let token = db::users::mint_session(&pool, teacher, 1).await.unwrap();
        let (client, socket, ctx, server) = connect(Some(pool.clone()), Some(token)).await;
        crate::socket::results::register(&socket, ctx);
        let missing_id = format!("r5a-{}", Uuid::new_v4());

        for event in [results::GET, results::DELETE] {
            client.emit(event, json!(missing_id)).await;
            let replies = client.poll_events().await;
            assert!(replies.iter().any(|(event, payload)| {
                event == manager::ERROR_MESSAGE && payload == "errors:results.notFound"
            }));
            assert!(!replies
                .iter()
                .any(|(event, _)| event == manager::UNAUTHORIZED));
        }

        server.abort();
        delete_teacher(&pool, teacher).await;
    }

    #[tokio::test]
    #[ignore]
    async fn r5a_class_rename_and_student_patch_return_saved_fields() {
        let pool = pool().await;
        let teacher = create_teacher(&pool).await;
        let token = db::users::mint_session(&pool, teacher, 1).await.unwrap();
        let opt = Some(pool.clone());
        let class_id = db::create_class(&opt, "5a", teacher).await.unwrap();
        let student = db::create_student(
            &opt,
            "Ada",
            "Example",
            &[class_id],
            teacher,
            Some(teacher),
            NaiveDate::from_ymd_opt(2014, 3, 2),
            "1234",
        )
        .await
        .unwrap();

        let (client, socket, ctx, server) = connect(opt, Some(token)).await;
        classes::register(&socket, ctx);
        client
            .emit(class::UPDATE, json!({"id": class_id, "name": "6a"}))
            .await;
        let rows = receive(&client, class::DATA).await;
        assert!(rows
            .as_array()
            .unwrap()
            .iter()
            .any(|row| row["id"] == class_id && row["name"] == "6a"));

        client.emit(class::GET_STUDENTS, json!(class_id)).await;
        let listed = receive(&client, class::STUDENTS_DATA).await;
        assert_eq!(listed["students"][0]["birthdate"], "2014-03-02");

        client
            .emit(
                class::UPDATE_STUDENT,
                json!({"id": student, "firstName": "Ada"}),
            )
            .await;
        let updated = receive(&client, class::STUDENT_UPDATED).await;
        assert_eq!(updated["lastName"], "Example");
        assert_eq!(updated["birthdate"], "2014-03-02");

        client
            .emit(
                class::UPDATE_STUDENT,
                json!({"id": student, "lastName": "", "birthdate": null}),
            )
            .await;
        let updated = receive(&client, class::STUDENT_UPDATED).await;
        assert_eq!(updated["displayName"], "Ada");
        assert_eq!(updated.get("birthdate"), Some(&Value::Null));
        assert_eq!(updated.get("lastName"), Some(&Value::Null));

        client.emit(class::GET_STUDENTS, json!(class_id)).await;
        let listed = receive(&client, class::STUDENTS_DATA).await;
        assert_eq!(listed["students"][0].get("birthdate"), Some(&Value::Null));

        server.abort();
        sqlx::query("DELETE FROM students_audit WHERE student_id = $1")
            .bind(student)
            .execute(&pool)
            .await
            .unwrap();
        delete_teacher(&pool, teacher).await;
    }
}

#[cfg(test)]
mod aw2_list_scope_tests {
    use super::{catalog, classes, config, media, theme_templates};
    use crate::db;
    use crate::socket::results as socket_results;
    use crate::socket::status_emit::tests::PollingSocketClient;
    use crate::socket::HandlerCtx;
    use crate::state::GameRegistry;
    use chrono::Utc;
    use razzoozle_protocol::constants::{
        catalog as catalog_events, class as class_events, manager, media as media_events,
        results as result_events, theme_template,
    };
    use serde_json::{json, Value};
    use socketioxide::extract::SocketRef;
    use sqlx::PgPool;
    use std::sync::Arc;
    use tokio::sync::RwLock;
    use uuid::Uuid;

    async fn pool() -> PgPool {
        crate::migrate::tests::disposable_test_pool().await
    }

    async fn create_user_with_role(pool: &PgPool, prefix: &str, role: &str) -> i64 {
        db::users::create_user(
            pool,
            &format!("{prefix}_{role}_{}", Uuid::new_v4().simple()),
            "test-only",
            role,
        )
        .await
        .unwrap()
    }

    async fn delete_users(pool: &PgPool, ids: &[i64]) {
        sqlx::query("DELETE FROM users WHERE id = ANY($1)")
            .bind(ids)
            .execute(pool)
            .await
            .unwrap();
    }

    async fn connect(
        pool: PgPool,
        token: String,
        client_id: &str,
    ) -> (
        PollingSocketClient,
        SocketRef,
        HandlerCtx,
        tokio::task::JoinHandle<()>,
    ) {
        let (client, io, socket, server) = PollingSocketClient::connect().await;
        let quiz = razzoozle_protocol::quizz::Quizz {
            subject: "AW2".into(),
            questions: vec![],
            archived: None,
            theme_id: None,
            cover: None,
        };
        let ctx = HandlerCtx {
            registry: Arc::new(RwLock::new(GameRegistry::new(&None, quiz).await)),
            io,
            client_id: client_id.into(),
            db_pool: Some(pool),
            session_token: Some(token),
            satellite_token: None,
            user_cache: Arc::new(RwLock::new(None)),
        };
        (client, socket, ctx, server)
    }

    async fn collect_until(client: &PollingSocketClient, expected: &str) -> Vec<(String, Value)> {
        let mut seen = Vec::new();
        loop {
            let batch = client.poll_events().await;
            let done = batch.iter().any(|(event, _)| event == expected);
            seen.extend(batch);
            if done {
                return seen;
            }
        }
    }

    fn last_event<'a>(events: &'a [(String, Value)], name: &str) -> &'a Value {
        events
            .iter()
            .rev()
            .find(|(event, _)| event == name)
            .map(|(_, payload)| payload)
            .unwrap_or_else(|| panic!("missing event {name} in {events:?}"))
    }

    fn find_row<'a>(rows: &'a Value, id: &str) -> Option<&'a Value> {
        rows.as_array()
            .expect("list array")
            .iter()
            .find(|row| row["id"] == id)
    }

    fn row_ids(rows: &Value) -> Vec<String> {
        rows.as_array()
            .expect("list array")
            .iter()
            .filter_map(|row| row["id"].as_str().map(str::to_owned))
            .collect()
    }

    #[tokio::test]
    #[ignore = "requires disposable PostgreSQL"]
    async fn aw2_catalog_scope_filters_own_for_admin_and_teacher_with_two_owners() {
        let pool = pool().await;
        let opt = Some(pool.clone());
        let admin = create_user_with_role(&pool, "aw2_cat", "admin").await;
        let teacher = create_user_with_role(&pool, "aw2_cat", "lehrkraft").await;
        let admin_token = db::users::mint_session(&pool, admin, 1).await.unwrap();
        let teacher_token = db::users::mint_session(&pool, teacher, 1).await.unwrap();

        let question = |label: &str| {
            json!({
                "question": label,
                "answers": ["A", "B"],
                "solutions": [0],
                "cooldown": 5,
                "time": 20
            })
        };
        let suffix = Uuid::new_v4().simple().to_string();
        let admin_own = db::insert_catalog_entry(
            &opt,
            &question(&format!("AW2 Admin Own {suffix}")),
            "manual",
            Utc::now(),
            Some(admin),
        )
        .await
        .unwrap();
        let admin_global = db::insert_catalog_entry(
            &opt,
            &question(&format!("AW2 Admin Global {suffix}")),
            "manual",
            Utc::now(),
            Some(admin),
        )
        .await
        .unwrap();
        let teacher_own = db::insert_catalog_entry(
            &opt,
            &question(&format!("AW2 Teacher Own {suffix}")),
            "manual",
            Utc::now(),
            Some(teacher),
        )
        .await
        .unwrap();
        let teacher_global = db::insert_catalog_entry(
            &opt,
            &question(&format!("AW2 Teacher Global {suffix}")),
            "manual",
            Utc::now(),
            Some(teacher),
        )
        .await
        .unwrap();
        sqlx::query("UPDATE catalog_entries SET is_global = true WHERE id = ANY($1)")
            .bind(&[admin_global.clone(), teacher_global.clone()])
            .execute(&pool)
            .await
            .unwrap();

        let (admin_client, admin_socket, admin_ctx, admin_server) =
            connect(pool.clone(), admin_token, "aw2-cat-admin").await;
        catalog::register(&admin_socket, admin_ctx);
        let (teacher_client, teacher_socket, teacher_ctx, teacher_server) =
            connect(pool.clone(), teacher_token, "aw2-cat-teacher").await;
        catalog::register(&teacher_socket, teacher_ctx);

        admin_client
            .emit(catalog_events::LIST, json!({ "scope": "own" }))
            .await;
        let admin_own_events = collect_until(&admin_client, catalog_events::DATA).await;
        let admin_own_rows = last_event(&admin_own_events, catalog_events::DATA).clone();

        // Admin stays on "own" while updating a foreign entry (rights unchanged) and adding/deleting own.
        admin_client
            .emit(
                catalog_events::UPDATE,
                json!({
                    "id": teacher_own,
                    "question": question(&format!("AW2 Teacher Own Edited {suffix}")),
                    "tags": []
                }),
            )
            .await;
        let admin_update_events = collect_until(&admin_client, catalog_events::DATA).await;
        let admin_update_rows = last_event(&admin_update_events, catalog_events::DATA).clone();

        admin_client
            .emit(
                catalog_events::ADD,
                json!({
                    "question": question(&format!("AW2 Admin Added {suffix}")),
                    "tags": []
                }),
            )
            .await;
        let admin_add_events = collect_until(&admin_client, catalog_events::DATA).await;
        let admin_added_id = last_event(&admin_add_events, catalog_events::ADD_SUCCESS)["id"]
            .as_str()
            .unwrap()
            .to_string();
        let admin_add_rows = last_event(&admin_add_events, catalog_events::DATA).clone();

        admin_client
            .emit(catalog_events::DELETE, json!({ "id": admin_added_id }))
            .await;
        let admin_del_events = collect_until(&admin_client, catalog_events::DATA).await;
        let admin_del_rows = last_event(&admin_del_events, catalog_events::DATA).clone();

        admin_client
            .emit(catalog_events::LIST, json!({ "scope": "global" }))
            .await;
        let admin_global_events = collect_until(&admin_client, catalog_events::DATA).await;
        let admin_global_rows = last_event(&admin_global_events, catalog_events::DATA).clone();

        admin_client
            .emit(catalog_events::LIST, json!({ "scope": "all" }))
            .await;
        let admin_all_events = collect_until(&admin_client, catalog_events::DATA).await;
        let admin_all_rows = last_event(&admin_all_events, catalog_events::DATA).clone();

        teacher_client
            .emit(catalog_events::LIST, json!({ "scope": "own" }))
            .await;
        let teacher_own_events = collect_until(&teacher_client, catalog_events::DATA).await;
        let teacher_own_rows = last_event(&teacher_own_events, catalog_events::DATA).clone();

        teacher_client
            .emit(catalog_events::LIST, json!({ "scope": "global" }))
            .await;
        let teacher_global_events = collect_until(&teacher_client, catalog_events::DATA).await;
        let teacher_global_rows = last_event(&teacher_global_events, catalog_events::DATA).clone();

        teacher_client
            .emit(catalog_events::LIST, json!({ "scope": "all" }))
            .await;
        let teacher_all_events = collect_until(&teacher_client, catalog_events::DATA).await;
        let teacher_all_rows = last_event(&teacher_all_events, catalog_events::DATA).clone();

        // Rights check: teacher cannot delete or update admin's global entry.
        teacher_client
            .emit(catalog_events::DELETE, json!({ "id": admin_global }))
            .await;
        let teacher_del_events = collect_until(&teacher_client, catalog_events::DATA).await;

        admin_server.abort();
        teacher_server.abort();
        sqlx::query("DELETE FROM catalog_entries WHERE id = ANY($1)")
            .bind(&[
                admin_own.clone(),
                admin_global.clone(),
                teacher_own.clone(),
                teacher_global.clone(),
                admin_added_id.clone(),
            ])
            .execute(&pool)
            .await
            .unwrap();
        delete_users(&pool, &[admin, teacher]).await;

        // Admin "own": only admin's own entries, never teacher's entries (even global).
        assert!(find_row(&admin_own_rows, &admin_own).is_some());
        assert!(find_row(&admin_own_rows, &admin_global).is_some());
        assert!(
            find_row(&admin_own_rows, &teacher_own).is_none(),
            "admin 'own' leaked teacher's private entry: {:?}",
            row_ids(&admin_own_rows)
        );
        assert!(
            find_row(&admin_own_rows, &teacher_global).is_none(),
            "admin 'own' leaked teacher's global entry: {:?}",
            row_ids(&admin_own_rows)
        );

        // Admin rights unchanged: update on teacher_own succeeded, yet refresh keeps "own" filter
        // and retains existing own entries.
        assert!(admin_update_events
            .iter()
            .any(|(event, _)| event == catalog_events::ADD_SUCCESS));
        assert!(find_row(&admin_update_rows, &admin_own).is_some());
        assert!(find_row(&admin_update_rows, &admin_global).is_some());
        assert!(find_row(&admin_update_rows, &teacher_own).is_none());
        assert!(find_row(&admin_update_rows, &teacher_global).is_none());

        assert!(find_row(&admin_add_rows, &admin_added_id).is_some());
        assert!(find_row(&admin_add_rows, &admin_own).is_some());
        assert!(find_row(&admin_add_rows, &admin_global).is_some());
        assert!(find_row(&admin_add_rows, &teacher_own).is_none());
        assert!(find_row(&admin_add_rows, &teacher_global).is_none());

        assert!(find_row(&admin_del_rows, &admin_own).is_some());
        assert!(find_row(&admin_del_rows, &admin_global).is_some());
        assert!(find_row(&admin_del_rows, &admin_added_id).is_none());
        assert!(find_row(&admin_del_rows, &teacher_own).is_none());
        assert!(find_row(&admin_del_rows, &teacher_global).is_none());

        // Admin "global": global entries of both owners, all editable by admin.
        assert!(find_row(&admin_global_rows, &admin_global).is_some());
        assert!(find_row(&admin_global_rows, &teacher_global).is_some());
        assert!(find_row(&admin_global_rows, &admin_own).is_none());
        assert!(find_row(&admin_global_rows, &teacher_own).is_none());
        assert_eq!(
            find_row(&admin_global_rows, &teacher_global).unwrap()["canEdit"],
            true
        );

        // Admin "all": everything from both owners, all editable.
        for id in [&admin_own, &admin_global, &teacher_own, &teacher_global] {
            let row = find_row(&admin_all_rows, id).expect("entry in admin 'all'");
            assert_eq!(row["canEdit"], true);
        }

        // Teacher "own": only teacher's entries.
        assert!(find_row(&teacher_own_rows, &teacher_own).is_some());
        assert!(find_row(&teacher_own_rows, &teacher_global).is_some());
        assert!(find_row(&teacher_own_rows, &admin_own).is_none());
        assert!(find_row(&teacher_own_rows, &admin_global).is_none());

        // Teacher "global": global entries only, canEdit strictly own.
        assert_eq!(
            find_row(&teacher_global_rows, &teacher_global).unwrap()["canEdit"],
            true
        );
        assert_eq!(
            find_row(&teacher_global_rows, &admin_global).unwrap()["canEdit"],
            false
        );
        assert!(find_row(&teacher_global_rows, &admin_own).is_none());
        assert!(find_row(&teacher_global_rows, &teacher_own).is_none());

        // Teacher "all": teacher's entries + global entries, never admin's private entry.
        assert_eq!(
            find_row(&teacher_all_rows, &teacher_own).unwrap()["canEdit"],
            true
        );
        assert_eq!(
            find_row(&teacher_all_rows, &teacher_global).unwrap()["canEdit"],
            true
        );
        assert_eq!(
            find_row(&teacher_all_rows, &admin_global).unwrap()["canEdit"],
            false
        );
        assert!(find_row(&teacher_all_rows, &admin_own).is_none());

        assert_eq!(
            last_event(&teacher_del_events, catalog_events::ERROR),
            "errors:catalog.notFound"
        );
        let teacher_del_rows = last_event(&teacher_del_events, catalog_events::DATA);
        assert!(find_row(teacher_del_rows, &teacher_own).is_some());
        assert!(find_row(teacher_del_rows, &teacher_global).is_some());
        assert!(find_row(teacher_del_rows, &admin_global).is_some());
        assert!(find_row(teacher_del_rows, &admin_own).is_none());
    }

    #[tokio::test]
    #[ignore = "requires disposable PostgreSQL"]
    async fn aw2_media_scope_filters_own_for_admin_and_teacher_with_two_owners() {
        let pool = pool().await;
        let opt = Some(pool.clone());
        let admin = create_user_with_role(&pool, "aw2_med", "admin").await;
        let teacher = create_user_with_role(&pool, "aw2_med", "lehrkraft").await;
        let admin_token = db::users::mint_session(&pool, admin, 1).await.unwrap();
        let teacher_token = db::users::mint_session(&pool, teacher, 1).await.unwrap();

        let suffix = Uuid::new_v4().simple().to_string();
        let mut ids = Vec::new();
        for (name, owner, is_global) in [
            ("admin-own", admin, false),
            ("admin-own-ephemeral", admin, false),
            ("admin-global", admin, true),
            ("teacher-own", teacher, false),
            ("teacher-global", teacher, true),
        ] {
            let id = format!("aw2-{name}-{suffix}");
            let filename = format!("{id}.webp");
            db::insert_media_asset(
                &opt,
                &id,
                &filename,
                &format!("/media/generated/{filename}"),
                10,
                "image",
                "generated",
                "upload",
                Some(1),
                Some(1),
                Utc::now(),
                &[],
                Some(owner),
            )
            .await
            .unwrap();
            if is_global {
                sqlx::query("UPDATE media_assets SET is_global = true WHERE id = $1")
                    .bind(&id)
                    .execute(&pool)
                    .await
                    .unwrap();
            }
            ids.push(id);
        }
        let [admin_own, admin_own_ephemeral, admin_global, teacher_own, teacher_global] =
            ids.as_slice()
        else {
            unreachable!()
        };

        let (admin_client, admin_socket, admin_ctx, admin_server) =
            connect(pool.clone(), admin_token, "aw2-med-admin").await;
        media::register(&admin_socket, admin_ctx.clone());
        config::register(&admin_socket, admin_ctx);

        let (teacher_client, teacher_socket, teacher_ctx, teacher_server) =
            connect(pool.clone(), teacher_token, "aw2-med-teacher").await;
        media::register(&teacher_socket, teacher_ctx.clone());
        config::register(&teacher_socket, teacher_ctx);

        admin_client
            .emit(media_events::LIST, json!({ "scope": "own" }))
            .await;
        let admin_own_events = collect_until(&admin_client, media_events::DATA).await;
        let admin_own_rows = last_event(&admin_own_events, media_events::DATA).clone();

        // Staying in "own", a refused delete and an own delete keep remaining own items visible.
        admin_client
            .emit(
                media_events::DELETE,
                json!({ "id": format!("aw2-missing-{suffix}") }),
            )
            .await;
        let admin_refresh_events = collect_until(&admin_client, media_events::DATA).await;
        let admin_refresh_rows = last_event(&admin_refresh_events, media_events::DATA).clone();

        admin_client
            .emit(media_events::DELETE, json!({ "id": admin_own_ephemeral }))
            .await;
        let admin_own_del_events = collect_until(&admin_client, media_events::DATA).await;
        let admin_own_del_rows = last_event(&admin_own_del_events, media_events::DATA).clone();

        admin_client
            .emit(media_events::LIST, json!({ "scope": "global" }))
            .await;
        let admin_global_events = collect_until(&admin_client, media_events::DATA).await;
        let admin_global_rows = last_event(&admin_global_events, media_events::DATA).clone();

        admin_client
            .emit(media_events::LIST, json!({ "scope": "all" }))
            .await;
        let admin_all_events = collect_until(&admin_client, media_events::DATA).await;
        let admin_all_rows = last_event(&admin_all_events, media_events::DATA).clone();

        admin_client.emit_without_payload(manager::GET_CONFIG).await;
        let admin_config_events = collect_until(&admin_client, manager::CONFIG).await;
        let admin_config_media = last_event(&admin_config_events, manager::CONFIG)["media"].clone();

        teacher_client
            .emit(media_events::LIST, json!({ "scope": "own" }))
            .await;
        let teacher_own_events = collect_until(&teacher_client, media_events::DATA).await;
        let teacher_own_rows = last_event(&teacher_own_events, media_events::DATA).clone();

        teacher_client
            .emit(media_events::LIST, json!({ "scope": "global" }))
            .await;
        let teacher_global_events = collect_until(&teacher_client, media_events::DATA).await;
        let teacher_global_rows = last_event(&teacher_global_events, media_events::DATA).clone();

        teacher_client
            .emit(media_events::LIST, json!({ "scope": "all" }))
            .await;
        let teacher_all_events = collect_until(&teacher_client, media_events::DATA).await;
        let teacher_all_rows = last_event(&teacher_all_events, media_events::DATA).clone();

        teacher_client
            .emit_without_payload(manager::GET_CONFIG)
            .await;
        let teacher_config_events = collect_until(&teacher_client, manager::CONFIG).await;
        let teacher_config_media =
            last_event(&teacher_config_events, manager::CONFIG)["media"].clone();

        // Rights check: teacher cannot delete admin_global; admin can delete teacher_own.
        teacher_client
            .emit(media_events::DELETE, json!({ "id": admin_global }))
            .await;
        let teacher_del_events = collect_until(&teacher_client, media_events::DATA).await;

        admin_client
            .emit(media_events::DELETE, json!({ "id": teacher_own }))
            .await;
        let admin_del_events = collect_until(&admin_client, media_events::DATA).await;
        let admin_del_rows = last_event(&admin_del_events, media_events::DATA).clone();

        admin_server.abort();
        teacher_server.abort();
        sqlx::query("DELETE FROM media_assets WHERE id = ANY($1)")
            .bind(&ids)
            .execute(&pool)
            .await
            .unwrap();
        delete_users(&pool, &[admin, teacher]).await;

        // Admin "own": only admin's own media.
        assert!(find_row(&admin_own_rows, admin_own).is_some());
        assert!(find_row(&admin_own_rows, admin_own_ephemeral).is_some());
        assert!(find_row(&admin_own_rows, admin_global).is_some());
        assert!(
            find_row(&admin_own_rows, teacher_own).is_none(),
            "admin 'own' leaked teacher's private media: {:?}",
            row_ids(&admin_own_rows)
        );
        assert!(
            find_row(&admin_own_rows, teacher_global).is_none(),
            "admin 'own' leaked teacher's global media: {:?}",
            row_ids(&admin_own_rows)
        );
        assert!(find_row(&admin_refresh_rows, admin_own).is_some());
        assert!(find_row(&admin_refresh_rows, admin_own_ephemeral).is_some());
        assert!(find_row(&admin_refresh_rows, admin_global).is_some());
        assert!(find_row(&admin_refresh_rows, teacher_own).is_none());
        assert!(find_row(&admin_refresh_rows, teacher_global).is_none());

        assert!(find_row(&admin_own_del_rows, admin_own).is_some());
        assert!(find_row(&admin_own_del_rows, admin_global).is_some());
        assert!(find_row(&admin_own_del_rows, admin_own_ephemeral).is_none());
        assert!(find_row(&admin_own_del_rows, teacher_own).is_none());
        assert!(find_row(&admin_own_del_rows, teacher_global).is_none());

        // Admin "global": global media of both owners.
        assert!(find_row(&admin_global_rows, admin_global).is_some());
        assert!(find_row(&admin_global_rows, teacher_global).is_some());
        assert!(find_row(&admin_global_rows, admin_own).is_none());
        assert!(find_row(&admin_global_rows, teacher_own).is_none());

        // Admin "all" + manager:config.media: all 4 items.
        for id in [admin_own, admin_global, teacher_own, teacher_global] {
            assert!(find_row(&admin_all_rows, id).is_some());
            assert!(find_row(&admin_config_media, id).is_some());
        }

        // Teacher "own": only teacher's items.
        assert!(find_row(&teacher_own_rows, teacher_own).is_some());
        assert!(find_row(&teacher_own_rows, teacher_global).is_some());
        assert!(find_row(&teacher_own_rows, admin_own).is_none());
        assert!(find_row(&teacher_own_rows, admin_global).is_none());

        // Teacher "global": global items only.
        assert!(find_row(&teacher_global_rows, admin_global).is_some());
        assert!(find_row(&teacher_global_rows, teacher_global).is_some());
        assert!(find_row(&teacher_global_rows, admin_own).is_none());
        assert!(find_row(&teacher_global_rows, teacher_own).is_none());

        // Teacher "all" + manager:config.media: own + global, never admin's private media.
        for rows in [&teacher_all_rows, &teacher_config_media] {
            assert!(find_row(rows, teacher_own).is_some());
            assert!(find_row(rows, teacher_global).is_some());
            assert!(find_row(rows, admin_global).is_some());
            assert!(find_row(rows, admin_own).is_none());
        }

        // Rights unchanged.
        assert_eq!(
            last_event(&teacher_del_events, media_events::ERROR),
            "errors:media.notFound"
        );
        let teacher_del_rows = last_event(&teacher_del_events, media_events::DATA);
        assert!(find_row(teacher_del_rows, teacher_own).is_some());
        assert!(find_row(teacher_del_rows, teacher_global).is_some());
        assert!(find_row(teacher_del_rows, admin_global).is_some());
        assert!(find_row(teacher_del_rows, admin_own).is_none());

        assert!(find_row(&admin_del_rows, admin_own).is_some());
        assert!(find_row(&admin_del_rows, admin_global).is_some());
        assert!(find_row(&admin_del_rows, teacher_global).is_some());
        assert!(find_row(&admin_del_rows, teacher_own).is_none());
    }

    #[tokio::test]
    #[ignore = "requires disposable PostgreSQL"]
    async fn aw2_quizz_list_matches_admin_and_teacher_with_two_owners() {
        let pool = pool().await;
        let opt = Some(pool.clone());
        let admin = create_user_with_role(&pool, "aw2_quiz", "admin").await;
        let teacher = create_user_with_role(&pool, "aw2_quiz", "lehrkraft").await;
        let admin_token = db::users::mint_session(&pool, admin, 1).await.unwrap();
        let teacher_token = db::users::mint_session(&pool, teacher, 1).await.unwrap();

        let suffix = Uuid::new_v4().simple().to_string();
        let admin_active = format!("aw2-adm-act-{suffix}");
        let admin_archived = format!("aw2-adm-arc-{suffix}");
        let teacher_active = format!("aw2-tch-act-{suffix}");
        let teacher_archived = format!("aw2-tch-arc-{suffix}");
        let ids = [
            admin_active.clone(),
            admin_archived.clone(),
            teacher_active.clone(),
            teacher_archived.clone(),
        ];

        for (id, owner, archived) in [
            (&admin_active, admin, false),
            (&admin_archived, admin, true),
            (&teacher_active, teacher, false),
            (&teacher_archived, teacher, true),
        ] {
            db::create_quiz(&opt, id, id, json!([]), None, None, Some(owner))
                .await
                .unwrap();
            if archived {
                db::update_quiz_archived(&opt, id, true, Some(owner))
                    .await
                    .unwrap();
            }
        }

        let (admin_client, admin_socket, admin_ctx, admin_server) =
            connect(pool.clone(), admin_token, "aw2-quiz-admin").await;
        config::register(&admin_socket, admin_ctx);
        let (teacher_client, teacher_socket, teacher_ctx, teacher_server) =
            connect(pool.clone(), teacher_token, "aw2-quiz-teacher").await;
        config::register(&teacher_socket, teacher_ctx);

        admin_client.emit_without_payload(manager::GET_CONFIG).await;
        let admin_cfg = last_event(
            &collect_until(&admin_client, manager::CONFIG).await,
            manager::CONFIG,
        )["quizz"]
            .clone();

        teacher_client
            .emit_without_payload(manager::GET_CONFIG)
            .await;
        let teacher_cfg = last_event(
            &collect_until(&teacher_client, manager::CONFIG).await,
            manager::CONFIG,
        )["quizz"]
            .clone();

        admin_server.abort();
        teacher_server.abort();
        sqlx::query("DELETE FROM quizzes WHERE id = ANY($1)")
            .bind(&ids)
            .execute(&pool)
            .await
            .unwrap();
        delete_users(&pool, &[admin, teacher]).await;

        assert_eq!(
            find_row(&admin_cfg, &admin_active).unwrap()["archived"],
            false
        );
        assert_eq!(
            find_row(&admin_cfg, &admin_archived).unwrap()["archived"],
            true
        );
        assert_eq!(
            find_row(&admin_cfg, &teacher_active).unwrap()["archived"],
            false
        );
        assert_eq!(
            find_row(&admin_cfg, &teacher_archived).unwrap()["archived"],
            true
        );

        assert_eq!(
            find_row(&teacher_cfg, &teacher_active).unwrap()["archived"],
            false
        );
        assert_eq!(
            find_row(&teacher_cfg, &teacher_archived).unwrap()["archived"],
            true
        );
        assert!(find_row(&teacher_cfg, &admin_active).is_none());
        assert!(find_row(&teacher_cfg, &admin_archived).is_none());
    }

    #[tokio::test]
    #[ignore = "requires disposable PostgreSQL"]
    async fn aw2_classes_list_matches_admin_and_teacher_with_two_owners() {
        let pool = pool().await;
        let opt = Some(pool.clone());
        let admin = create_user_with_role(&pool, "aw2_cls", "admin").await;
        let teacher = create_user_with_role(&pool, "aw2_cls", "lehrkraft").await;
        let admin_token = db::users::mint_session(&pool, admin, 1).await.unwrap();
        let teacher_token = db::users::mint_session(&pool, teacher, 1).await.unwrap();

        let suffix = Uuid::new_v4().simple().to_string();
        let admin_active = db::create_class(&opt, &format!("AW2 Adm Act {suffix}"), admin)
            .await
            .unwrap();
        let admin_inactive = db::create_class(&opt, &format!("AW2 Adm Inact {suffix}"), admin)
            .await
            .unwrap();
        db::set_class_active(&opt, admin_inactive, false, Some(admin))
            .await
            .unwrap();
        let teacher_active = db::create_class(&opt, &format!("AW2 Tch Act {suffix}"), teacher)
            .await
            .unwrap();
        let teacher_inactive = db::create_class(&opt, &format!("AW2 Tch Inact {suffix}"), teacher)
            .await
            .unwrap();
        db::set_class_active(&opt, teacher_inactive, false, Some(teacher))
            .await
            .unwrap();

        let (admin_client, admin_socket, admin_ctx, admin_server) =
            connect(pool.clone(), admin_token, "aw2-cls-admin").await;
        classes::register(&admin_socket, admin_ctx);
        let (teacher_client, teacher_socket, teacher_ctx, teacher_server) =
            connect(pool.clone(), teacher_token, "aw2-cls-teacher").await;
        classes::register(&teacher_socket, teacher_ctx);

        admin_client.emit_without_payload(class_events::LIST).await;
        let admin_rows = last_event(
            &collect_until(&admin_client, class_events::DATA).await,
            class_events::DATA,
        )
        .clone();

        teacher_client
            .emit_without_payload(class_events::LIST)
            .await;
        let teacher_rows = last_event(
            &collect_until(&teacher_client, class_events::DATA).await,
            class_events::DATA,
        )
        .clone();

        admin_server.abort();
        teacher_server.abort();
        sqlx::query("DELETE FROM classes WHERE id = ANY($1)")
            .bind([
                admin_active,
                admin_inactive,
                teacher_active,
                teacher_inactive,
            ])
            .execute(&pool)
            .await
            .unwrap();
        delete_users(&pool, &[admin, teacher]).await;

        let find_class = |rows: &Value, id: i64| -> Option<Value> {
            rows.as_array()
                .unwrap()
                .iter()
                .find(|row| row["id"] == id)
                .cloned()
        };

        assert_eq!(
            find_class(&admin_rows, admin_active).unwrap()["active"],
            true
        );
        assert_eq!(
            find_class(&admin_rows, admin_inactive).unwrap()["active"],
            false
        );
        assert_eq!(
            find_class(&admin_rows, teacher_active).unwrap()["active"],
            true
        );
        assert_eq!(
            find_class(&admin_rows, teacher_inactive).unwrap()["active"],
            false
        );

        assert_eq!(
            find_class(&teacher_rows, teacher_active).unwrap()["active"],
            true
        );
        assert_eq!(
            find_class(&teacher_rows, teacher_inactive).unwrap()["active"],
            false
        );
        assert!(find_class(&teacher_rows, admin_active).is_none());
        assert!(find_class(&teacher_rows, admin_inactive).is_none());
    }

    #[tokio::test]
    #[ignore = "requires disposable PostgreSQL"]
    async fn aw2_results_list_matches_admin_and_teacher_with_two_owners() {
        let pool = pool().await;
        let opt = Some(pool.clone());
        let admin = create_user_with_role(&pool, "aw2_res", "admin").await;
        let teacher = create_user_with_role(&pool, "aw2_res", "lehrkraft").await;
        let admin_token = db::users::mint_session(&pool, admin, 1).await.unwrap();
        let teacher_token = db::users::mint_session(&pool, teacher, 1).await.unwrap();

        let suffix = Uuid::new_v4().simple().to_string();
        let admin_result = format!("aw2-res-adm-{suffix}");
        let teacher_result = format!("aw2-res-tch-{suffix}");
        db::insert_result(
            &opt,
            &admin_result,
            None,
            "Admin Result",
            Utc::now(),
            &json!([]),
            Some(&json!([])),
            None,
            Some(admin),
        )
        .await
        .unwrap();
        db::insert_result(
            &opt,
            &teacher_result,
            None,
            "Teacher Result",
            Utc::now(),
            &json!([]),
            Some(&json!([])),
            None,
            Some(teacher),
        )
        .await
        .unwrap();

        let (admin_client, admin_socket, admin_ctx, admin_server) =
            connect(pool.clone(), admin_token, "aw2-res-admin").await;
        config::register(&admin_socket, admin_ctx.clone());
        socket_results::register(&admin_socket, admin_ctx);

        let (teacher_client, teacher_socket, teacher_ctx, teacher_server) =
            connect(pool.clone(), teacher_token, "aw2-res-teacher").await;
        config::register(&teacher_socket, teacher_ctx.clone());
        socket_results::register(&teacher_socket, teacher_ctx);

        admin_client.emit_without_payload(manager::GET_CONFIG).await;
        let admin_cfg = last_event(
            &collect_until(&admin_client, manager::CONFIG).await,
            manager::CONFIG,
        )["results"]
            .clone();

        admin_client
            .emit(result_events::GET, json!(teacher_result))
            .await;
        let admin_get_teacher = last_event(
            &collect_until(&admin_client, result_events::DATA).await,
            result_events::DATA,
        )
        .clone();

        teacher_client
            .emit_without_payload(manager::GET_CONFIG)
            .await;
        let teacher_cfg = last_event(
            &collect_until(&teacher_client, manager::CONFIG).await,
            manager::CONFIG,
        )["results"]
            .clone();

        teacher_client
            .emit(result_events::GET, json!(admin_result))
            .await;
        let teacher_get_admin = last_event(
            &collect_until(&teacher_client, manager::ERROR_MESSAGE).await,
            manager::ERROR_MESSAGE,
        )
        .clone();

        admin_server.abort();
        teacher_server.abort();
        sqlx::query("DELETE FROM game_results WHERE id = ANY($1)")
            .bind(&[admin_result.clone(), teacher_result.clone()])
            .execute(&pool)
            .await
            .unwrap();
        delete_users(&pool, &[admin, teacher]).await;

        assert!(find_row(&admin_cfg, &admin_result).is_some());
        assert!(find_row(&admin_cfg, &teacher_result).is_some());
        assert_eq!(admin_get_teacher["id"], teacher_result);

        assert!(find_row(&teacher_cfg, &teacher_result).is_some());
        assert!(find_row(&teacher_cfg, &admin_result).is_none());
        assert_eq!(teacher_get_admin, "errors:results.notFound");
    }

    #[tokio::test]
    #[ignore = "requires disposable PostgreSQL"]
    async fn aw2_theme_templates_list_matches_admin_and_teacher_with_two_owners() {
        let pool = pool().await;
        let opt = Some(pool.clone());
        let admin = create_user_with_role(&pool, "aw2_tpl", "admin").await;
        let teacher = create_user_with_role(&pool, "aw2_tpl", "lehrkraft").await;
        let admin_token = db::users::mint_session(&pool, admin, 1).await.unwrap();
        let teacher_token = db::users::mint_session(&pool, teacher, 1).await.unwrap();

        let suffix = Uuid::new_v4().simple().to_string();
        let admin_tpl = format!("aw2-tpl-adm-{suffix}");
        let teacher_tpl = format!("aw2-tpl-tch-{suffix}");
        let theme = json!({ "colorPrimary": "#112233" });

        db::upsert_theme_template(&opt, &admin_tpl, "Admin Tpl", &theme, Some(admin), None)
            .await
            .unwrap();
        db::upsert_theme_template(
            &opt,
            &teacher_tpl,
            "Teacher Tpl",
            &theme,
            Some(teacher),
            None,
        )
        .await
        .unwrap();

        let (admin_client, admin_socket, admin_ctx, admin_server) =
            connect(pool.clone(), admin_token, "aw2-tpl-admin").await;
        theme_templates::register(&admin_socket, admin_ctx.clone());
        config::register(&admin_socket, admin_ctx);

        let (teacher_client, teacher_socket, teacher_ctx, teacher_server) =
            connect(pool.clone(), teacher_token, "aw2-tpl-teacher").await;
        theme_templates::register(&teacher_socket, teacher_ctx.clone());
        config::register(&teacher_socket, teacher_ctx);

        admin_client
            .emit_without_payload(theme_template::LIST)
            .await;
        let admin_list = last_event(
            &collect_until(&admin_client, theme_template::DATA).await,
            theme_template::DATA,
        )
        .clone();

        admin_client.emit_without_payload(manager::GET_CONFIG).await;
        let admin_cfg = last_event(
            &collect_until(&admin_client, manager::CONFIG).await,
            manager::CONFIG,
        )["themeTemplates"]
            .clone();

        teacher_client
            .emit_without_payload(theme_template::LIST)
            .await;
        let teacher_list = last_event(
            &collect_until(&teacher_client, theme_template::DATA).await,
            theme_template::DATA,
        )
        .clone();

        teacher_client
            .emit_without_payload(manager::GET_CONFIG)
            .await;
        let teacher_cfg = last_event(
            &collect_until(&teacher_client, manager::CONFIG).await,
            manager::CONFIG,
        )["themeTemplates"]
            .clone();

        admin_server.abort();
        teacher_server.abort();
        sqlx::query("DELETE FROM themes WHERE id = ANY($1)")
            .bind(&[admin_tpl.clone(), teacher_tpl.clone()])
            .execute(&pool)
            .await
            .unwrap();
        delete_users(&pool, &[admin, teacher]).await;

        assert!(find_row(&admin_list, &admin_tpl).is_some());
        assert!(find_row(&admin_list, &teacher_tpl).is_some());
        assert!(find_row(&admin_cfg, &admin_tpl).is_some());
        assert!(find_row(&admin_cfg, &teacher_tpl).is_some());

        assert!(find_row(&teacher_list, &teacher_tpl).is_some());
        assert!(find_row(&teacher_list, &admin_tpl).is_none());
        assert!(find_row(&teacher_cfg, &teacher_tpl).is_some());
        assert!(find_row(&teacher_cfg, &admin_tpl).is_none());
    }
}
