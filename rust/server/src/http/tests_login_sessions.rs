//! Session cap at login: many logins of one account must not end the session
//! that hosts a game or one that is in use. Needs a disposable TEST_DATABASE_URL.

use super::login::{handle_login, LoginRequest};
use super::AppState;
use crate::db::users;
use crate::socket::status_emit::tests::PollingSocketClient;
use crate::socket::test_support::{empty_registry, AbortOnDrop};
use crate::socket::HandlerCtx;
use axum::{extract::State, http::StatusCode, Json};
use razzoozle_protocol::{constants, quizz::Quizz};
use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::RwLock;

const PASSWORD: &str = "correct_password_123";

async fn setup() -> (sqlx::PgPool, AppState, i64, String) {
    let pool = crate::migrate::tests::disposable_test_pool().await;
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

async fn try_login(state: &AppState, username: &str) -> Result<String, StatusCode> {
    let request = LoginRequest {
        username: username.to_string(),
        password: PASSWORD.to_string(),
    };
    match handle_login(State(state.clone()), Json(request)).await {
        Ok(response) => Ok(response.0.token),
        Err((status, _)) => Err(status),
    }
}

async fn login(state: &AppState, username: &str) -> String {
    try_login(state, username).await.expect("login")
}

async fn add_quiz(state: &AppState) {
    let quiz = Quizz {
        subject: "Sessions".into(),
        questions: vec![],
        archived: None,
        theme_id: None,
        cover: None,
    };
    let quizzes = HashMap::from([("q".into(), quiz)]);
    state.registry.write().await.reload_quizzes(quizzes);
}

async fn count_sessions(pool: &sqlx::PgPool, user_id: i64) -> i64 {
    sqlx::query_scalar("SELECT count(*) FROM sessions WHERE user_id = $1")
        .bind(user_id)
        .fetch_one(pool)
        .await
        .unwrap()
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
#[ignore] // Runs only when TEST_DATABASE_URL is set.
async fn concurrent_logins_keep_the_account_session_cap() {
    let (pool, state, user_id, username) = setup().await;
    for _ in 0..30 {
        users::mint_session(&pool, user_id, 7).await.unwrap();
    }
    age_all_sessions(&pool, user_id).await;

    let (first, second, third) = tokio::join!(
        login(&state, &username),
        login(&state, &username),
        login(&state, &username),
    );
    let kept = count_sessions(&pool, user_id).await;
    let all_accepted = is_signed_in(&pool, &first).await
        && is_signed_in(&pool, &second).await
        && is_signed_in(&pool, &third).await;
    delete_user(&pool, user_id).await;
    assert_eq!(kept, 30);
    assert!(all_accepted);
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn concurrent_database_sessions_keep_the_account_session_cap() {
    use std::time::Duration;

    let (pool, _, user_id, username) = setup().await;
    let (_, hash, _, _) = users::find_user_for_login(&pool, &username)
        .await
        .unwrap()
        .unwrap();
    for _ in 0..30 {
        users::mint_session(&pool, user_id, 7).await.unwrap();
    }
    age_all_sessions(&pool, user_id).await;

    let mut hold = pool.begin().await.unwrap();
    sqlx::query("SELECT id FROM users WHERE id = $1 FOR NO KEY UPDATE")
        .bind(user_id)
        .execute(&mut *hold)
        .await
        .unwrap();
    // This lock is compatible with the INSERT's foreign key check. Only
    // open_session's account lock should keep these calls waiting.
    let openings = async {
        tokio::join!(
            users::open_session(&pool, user_id, &hash, 7, &[], &[]),
            users::open_session(&pool, user_id, &hash, 7, &[], &[]),
            users::open_session(&pool, user_id, &hash, 7, &[], &[]),
        )
    };
    tokio::pin!(openings);
    let early = tokio::time::timeout(Duration::from_secs(1), &mut openings).await;
    hold.rollback().await.unwrap();
    let waited = early.is_err();
    let (first, second, third) = match early {
        Ok(results) => results,
        Err(_) => openings.await,
    };
    let kept = count_sessions(&pool, user_id).await;
    delete_user(&pool, user_id).await;
    assert!(
        waited,
        "session openings bypassed the database account lock"
    );
    assert_eq!(kept, 30);
    assert!([first, second, third]
        .into_iter()
        .all(|result| matches!(result.unwrap(), users::OpenSession::Created { .. })));
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn rf8_session_open_rechecks_the_verified_account() {
    let (pool, _, user_id, username) = setup().await;
    let (_, old_hash, _, _) = users::find_user_for_login(&pool, &username)
        .await
        .unwrap()
        .unwrap();
    let permit = users::password_permit().await.unwrap();
    assert!(users::verify_password(permit, old_hash.clone(), PASSWORD)
        .await
        .unwrap());
    users::mint_session(&pool, user_id, 7).await.unwrap();
    assert!(
        users::set_password_and_revoke(&pool, user_id, "new-test-password", None, None)
            .await
            .unwrap()
    );
    let reset_result = users::open_session(&pool, user_id, &old_hash, 7, &[], &[])
        .await
        .unwrap();

    let (_, current_hash, _, _) = users::find_user_for_login(&pool, &username)
        .await
        .unwrap()
        .unwrap();
    users::set_user_active(&pool, user_id, false).await.unwrap();
    let disabled_result = users::open_session(&pool, user_id, &current_hash, 7, &[], &[])
        .await
        .unwrap();
    let kept = count_sessions(&pool, user_id).await;
    delete_user(&pool, user_id).await;
    assert!(matches!(
        reset_result,
        users::OpenSession::CredentialsChanged
    ));
    assert!(matches!(
        disabled_result,
        users::OpenSession::CredentialsChanged
    ));
    assert_eq!(kept, 0);
}

#[tokio::test]
#[ignore] // Runs only when TEST_DATABASE_URL is set
async fn logins_elsewhere_keep_the_session_that_hosts_a_game() {
    let (pool, mut state, user_id, username) = setup().await;
    let idle = login(&state, &username).await;
    let host = login(&state, &username).await;

    add_quiz(&state).await;
    let quiz_id = format!("session-{user_id}");
    sqlx::query(
        "INSERT INTO quizzes (id, subject, questions, owner_id) VALUES ($1, 'Sessions', '[]', $2)",
    )
    .bind(&quiz_id)
    .bind(user_id)
    .execute(&pool)
    .await
    .unwrap();
    {
        let mut registry = state.registry.write().await;
        let quiz = registry.quizzes.remove("q").unwrap();
        registry.quizzes.insert(quiz_id.clone(), quiz);
    }
    let (client, io, socket, server) = PollingSocketClient::connect().await;
    let _server = AbortOnDrop(server);
    state.io = io.clone();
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
        .emit(constants::game::CREATE, serde_json::json!(quiz_id))
        .await;
    assert!(client
        .poll_events()
        .await
        .iter()
        .any(|(event, _)| event == constants::manager::GAME_CREATED));

    age_all_sessions(&pool, user_id).await;
    for _ in 0..30 {
        login(&state, &username).await;
    }

    let host_signed_in = is_signed_in(&pool, &host).await;
    let idle_signed_in = is_signed_in(&pool, &idle).await;
    let kept = count_sessions(&pool, user_id).await;
    sqlx::query("DELETE FROM quizzes WHERE id = $1")
        .bind(&quiz_id)
        .execute(&pool)
        .await
        .unwrap();
    delete_user(&pool, user_id).await;
    assert!(host_signed_in, "the hosting session was signed out");
    assert!(!idle_signed_in, "the cap no longer drops idle sessions");
    assert_eq!(kept, 30, "the hosting session counts towards the cap");
}

/// Sessions that lead a game are never signed out, so a login beyond them is
/// refused instead of answered with a token that is already gone. A host who is
/// away gives way.
#[tokio::test]
#[ignore] // Runs only when TEST_DATABASE_URL is set
async fn a_login_is_refused_only_while_every_session_leads_a_game() {
    let (pool, mut state, user_id, username) = setup().await;
    add_quiz(&state).await;
    let (_client, io, socket, server) = PollingSocketClient::connect().await;
    let _server = AbortOnDrop(server);
    state.io = io;

    let mut hosts = Vec::new();
    let mut last_game = None;
    for _ in 0..30 {
        let token = login(&state, &username).await;
        let mut registry = state.registry.write().await;
        let (game_id, ..) = registry
            .create_game(
                socket.id.to_string(),
                Some("q".into()),
                "host-browser".into(),
                Some(user_id),
                false,
                serde_json::json!({ "enabled": false }),
                None,
            )
            .unwrap();
        let game = registry.get_game_by_id(&game_id).unwrap();
        game.lock().unwrap().manager_session = Some(users::hash_token(&token));
        hosts.push(token);
        last_game = Some(game);
    }
    age_all_sessions(&pool, user_id).await;

    let refused = try_login(&state, &username).await;
    let kept_when_refused = count_sessions(&pool, user_id).await;

    last_game.unwrap().lock().unwrap().manager_socket_id = "closed".into();
    let accepted = login(&state, &username).await;
    let accepted_signed_in = is_signed_in(&pool, &accepted).await;
    let mut signed_in = Vec::new();
    for host in &hosts {
        signed_in.push(is_signed_in(&pool, host).await);
    }
    delete_user(&pool, user_id).await;

    assert_eq!(refused, Err(StatusCode::CONFLICT));
    assert_eq!(kept_when_refused, 30);
    assert!(accepted_signed_in, "the login got a token that is gone");
    let (away, leading) = signed_in.split_last().unwrap();
    assert!(leading.iter().all(|kept| *kept), "{signed_in:?}");
    assert!(!away, "a host who is away blocked the login");
}

#[tokio::test]
#[ignore] // Runs only when TEST_DATABASE_URL is set
async fn a_disconnected_host_does_not_displace_a_recently_used_session() {
    let (pool, state, user_id, username) = setup().await;
    add_quiz(&state).await;
    let used = login(&state, &username).await;
    let away = login(&state, &username).await;
    let game_id = {
        let mut registry = state.registry.write().await;
        let created = registry.create_game(
            "closed".into(),
            Some("q".into()),
            "host-browser".into(),
            Some(user_id),
            false,
            serde_json::json!({ "enabled": false }),
            None,
        );
        created.unwrap().0
    };
    let game = state.registry.read().await.get_game_by_id(&game_id);
    game.unwrap().lock().unwrap().manager_session = Some(users::hash_token(&away));
    age_all_sessions(&pool, user_id).await;
    assert!(is_signed_in(&pool, &used).await);
    for _ in 0..29 {
        login(&state, &username).await;
    }

    let used_signed_in = is_signed_in(&pool, &used).await;
    let away_signed_in = is_signed_in(&pool, &away).await;
    delete_user(&pool, user_id).await;
    assert!(
        used_signed_in,
        "a disconnected host displaced a session in use"
    );
    assert!(!away_signed_in, "the oldest session outlived the cap");
}

#[tokio::test]
#[ignore] // Runs only when TEST_DATABASE_URL is set
async fn a_deactivated_account_does_not_use_its_session() {
    let (pool, state, user_id, username) = setup().await;
    let token = login(&state, &username).await;
    age_all_sessions(&pool, user_id).await;
    users::set_user_active(&pool, user_id, false).await.unwrap();

    let signed_in = is_signed_in(&pool, &token).await;
    let untouched: bool = sqlx::query_scalar(
        "SELECT last_seen < now() - interval '30 minutes' FROM sessions WHERE user_id = $1",
    )
    .bind(user_id)
    .fetch_one(&pool)
    .await
    .unwrap();
    delete_user(&pool, user_id).await;
    assert!(!signed_in);
    assert!(untouched, "a refused request wrote last_seen");
}

#[tokio::test]
#[ignore] // Runs only when TEST_DATABASE_URL is set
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
#[ignore] // Runs only when TEST_DATABASE_URL is set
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
