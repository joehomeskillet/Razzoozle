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
        let url = std::env::var("DATABASE_URL").expect("test DATABASE_URL is required");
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
