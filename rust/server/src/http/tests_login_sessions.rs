//! Session cap at login: many logins of one account must not end the session
//! that hosts a game or one that is in use. Needs a throwaway DATABASE_URL.

use super::login::{handle_login, LoginRequest};
use super::AppState;
use crate::db::users;
use crate::socket::status_emit::tests::PollingSocketClient;
use crate::socket::test_support::{empty_registry, AbortOnDrop};
use crate::socket::HandlerCtx;
use axum::{extract::State, Json};
use razzoozle_protocol::{constants, quizz::Quizz};
use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::RwLock;

const PASSWORD: &str = "correct_password_123";

async fn setup() -> (sqlx::PgPool, AppState, i64, String) {
    let url = std::env::var("DATABASE_URL").expect("DATABASE_URL must be set for DB tests");
    let pool = sqlx::PgPool::connect(&url)
        .await
        .expect("DATABASE_URL must point to a reachable test database");
    let username = format!("test_sessions_{}", uuid::Uuid::new_v4());
    let user_id = users::create_user(&pool, &username, PASSWORD, "lehrkraft")
        .await
        .unwrap();
    let state = AppState {
        registry: empty_registry().await,
        db_pool: Some(pool.clone()),
        io: socketioxide::SocketIo::builder().build_layer().1,
    };
    (pool, state, user_id, username)
}

async fn login(state: &AppState, username: &str) -> String {
    let request = LoginRequest {
        username: username.to_string(),
        password: PASSWORD.to_string(),
    };
    let response = handle_login(State(state.clone()), Json(request)).await;
    response.expect("login").0.token
}

async fn age_all_sessions(pool: &sqlx::PgPool, user_id: i64) {
    sqlx::query(
        "UPDATE sessions SET created_at = now() - interval '1 hour', \
         last_seen = now() - interval '1 hour' WHERE user_id = $1",
    )
    .bind(user_id)
    .execute(pool)
    .await
    .unwrap();
}

async fn is_signed_in(pool: &sqlx::PgPool, token: &str) -> bool {
    users::session_user(pool, token).await.unwrap().is_some()
}

async fn delete_user(pool: &sqlx::PgPool, user_id: i64) {
    sqlx::query("DELETE FROM users WHERE id = $1")
        .bind(user_id)
        .execute(pool)
        .await
        .unwrap();
}

#[tokio::test]
#[ignore] // Runs only when DATABASE_URL is set
async fn logins_elsewhere_keep_the_session_that_hosts_a_game() {
    let (pool, state, user_id, username) = setup().await;
    let idle = login(&state, &username).await;
    let host = login(&state, &username).await;

    let quiz = Quizz {
        subject: "Sessions".into(),
        questions: vec![],
        archived: None,
        theme_id: None,
    };
    state
        .registry
        .write()
        .await
        .reload_quizzes(HashMap::from([("q".into(), quiz)]));
    let (client, io, socket, server) = PollingSocketClient::connect().await;
    let _server = AbortOnDrop(server);
    crate::socket::game::register(
        &socket,
        HandlerCtx {
            registry: Arc::clone(&state.registry),
            io,
            client_id: "host-browser".into(),
            db_pool: Some(pool.clone()),
            session_token: Some(host.clone()),
            satellite_token: None,
            user_cache: Arc::new(RwLock::new(None)),
        },
    );
    client
        .emit(constants::game::CREATE, serde_json::json!("q"))
        .await;
    while !client
        .poll_events()
        .await
        .iter()
        .any(|(event, _)| event == constants::manager::GAME_CREATED)
    {}

    age_all_sessions(&pool, user_id).await;
    for _ in 0..30 {
        login(&state, &username).await;
    }

    let host_signed_in = is_signed_in(&pool, &host).await;
    let idle_signed_in = is_signed_in(&pool, &idle).await;
    let kept: i64 = sqlx::query_scalar("SELECT count(*) FROM sessions WHERE user_id = $1")
        .bind(user_id)
        .fetch_one(&pool)
        .await
        .unwrap();
    delete_user(&pool, user_id).await;
    assert!(host_signed_in, "the hosting session was signed out");
    assert!(!idle_signed_in, "the cap no longer drops idle sessions");
    assert_eq!(kept, 30, "the hosting session counts towards the cap");
}

#[tokio::test]
#[ignore] // Runs only when DATABASE_URL is set
async fn an_expired_session_does_not_displace_a_valid_one() {
    let (pool, state, user_id, username) = setup().await;
    let valid = login(&state, &username).await;
    age_all_sessions(&pool, user_id).await;
    let expired = login(&state, &username).await;
    sqlx::query(
        "UPDATE sessions SET expires_at = now() - interval '1 minute', \
         last_seen = now() - interval '2 minutes' WHERE user_id = $1 AND token_hash = $2",
    )
    .bind(user_id)
    .bind(users::hash_token(&expired))
    .execute(&pool)
    .await
    .unwrap();
    assert!(!is_signed_in(&pool, &expired).await);

    for _ in 0..29 {
        login(&state, &username).await;
    }

    let valid_signed_in = is_signed_in(&pool, &valid).await;
    delete_user(&pool, user_id).await;
    assert!(valid_signed_in, "an expired session took the place");
}

#[tokio::test]
#[ignore] // Runs only when DATABASE_URL is set
async fn the_least_recently_used_session_goes_first() {
    let (pool, state, user_id, username) = setup().await;
    let used = login(&state, &username).await;
    let idle = login(&state, &username).await;
    age_all_sessions(&pool, user_id).await;

    let last_seen = || async {
        sqlx::query_scalar::<_, sqlx::types::chrono::DateTime<sqlx::types::chrono::Utc>>(
            "SELECT max(last_seen) FROM sessions WHERE user_id = $1",
        )
        .bind(user_id)
        .fetch_one(&pool)
        .await
        .unwrap()
    };
    assert!(is_signed_in(&pool, &used).await);
    let first_use = last_seen().await;
    assert!(is_signed_in(&pool, &used).await);
    let second_use = last_seen().await;

    for _ in 0..29 {
        login(&state, &username).await;
    }

    let used_signed_in = is_signed_in(&pool, &used).await;
    let idle_signed_in = is_signed_in(&pool, &idle).await;
    delete_user(&pool, user_id).await;
    assert!(used_signed_in, "a session in use was signed out");
    assert!(!idle_signed_in, "the idle session outlived the cap");
    assert_eq!(first_use, second_use, "every request writes last_seen");
}
