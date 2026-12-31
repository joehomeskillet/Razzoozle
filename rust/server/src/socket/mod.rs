//! socket/ — one file per socket.io event handler (state-of-the-art modular layout
//! for agent-friendly parallel development: a worker editing one handler cannot touch
//! another). Each handler file exposes `pub fn register(socket: &SocketRef, ctx: HandlerCtx)`
//! and registers its own `socket.on(...)`. main.rs stays thin and calls `register_all`.

use crate::db::users::AuthUser;
use crate::state::GameRegistry;
use socketioxide::{extract::SocketRef, SocketIo};
use std::future::Future;
use std::sync::{Arc, Mutex};
use std::time::Instant;
use tokio::sync::RwLock;
use tokio::task::JoinHandle;

/// Cache time-to-live: how long a cached user session remains valid before re-validation.
/// In production: 30 seconds balances security against DB load (sessions are revoked infrequently).
/// In tests: 0 seconds forces immediate re-validation, allowing tests to detect session revocation.
#[cfg(test)]
const USER_CACHE_TTL_SECS: u64 = 0;

#[cfg(not(test))]
const USER_CACHE_TTL_SECS: u64 = 30;

/// Cached user with timestamp for TTL-based validation.
#[derive(Clone)]
pub struct CachedUserWithTimestamp {
    pub user: AuthUser,
    pub cached_at: Instant,
}

/// Everything a handler closure needs, captured once at connect and cloned per handler.
#[derive(Clone)]
pub struct HandlerCtx {
    pub registry: Arc<RwLock<GameRegistry>>,
    pub io: SocketIo,
    pub client_id: String,
    pub db_pool: Option<sqlx::PgPool>,
    /// Session token from handshake auth payload (None if not provided).
    pub session_token: Option<String>,
    /// Satellite token from handshake auth payload (None if not provided).
    pub satellite_token: Option<String>,
    /// Cached user with timestamp. TTL-based: re-validates after USER_CACHE_TTL_SECS seconds.
    /// This ensures that a session revoked in the database (e.g. admin logout, user deactivation)
    /// is detected within the TTL window, even on an open socket connection.
    pub user_cache: Arc<RwLock<Option<CachedUserWithTimestamp>>>,
}

impl HandlerCtx {
    /// Resolve and cache the user if not already cached. Returns Some(&user) if valid session, None otherwise.
    /// The cache is time-limited (USER_CACHE_TTL_SECS): after that time expires, the session is re-validated
    /// against the database. This catches session revocations without adding per-event DB overhead.
    /// Call this before operations that require authentication.
    pub async fn require_user(&self) -> Option<AuthUser> {
        // Check cache first (read lock, non-blocking)
        {
            let cache = self.user_cache.read().await;
            if let Some(cached) = cache.as_ref() {
                let age = cached.cached_at.elapsed();
                let ttl = std::time::Duration::from_secs(USER_CACHE_TTL_SECS);
                if age < ttl {
                    return Some(cached.user.clone());
                }
                // Cache expired; continue to re-validate from DB
            }
        }

        // Not cached or cache expired; try to resolve from token.
        let user = self.lookup_user().await.ok().flatten()?;
        *self.user_cache.write().await = Some(CachedUserWithTimestamp {
            user: user.clone(),
            cached_at: Instant::now(),
        });
        Some(user)
    }

    /// Resolve the user from the session token, past the cache.
    async fn lookup_user(&self) -> Result<Option<AuthUser>, String> {
        // Test builds can name a user without a database. The token is ignored
        // whenever a pool is configured, so a real session still has to match.
        #[cfg(test)]
        if self.db_pool.is_none() {
            if let Some(token) = &self.session_token {
                if let Some(user) = user_from_p1_test_token(token) {
                    return Ok(Some(user));
                }
            }
        }

        let (Some(pool), Some(token)) = (self.db_pool.as_ref(), self.session_token.as_deref())
        else {
            return Ok(None);
        };
        crate::db::users::session_user(pool, token).await
    }

    /// Like `require_user`, but answers from the database alone: a parallel request
    /// can put an older answer into the cache at any time.
    pub async fn recheck_user(&self) -> Result<Option<AuthUser>, String> {
        let user = self.lookup_user().await?;
        if user.is_none() {
            *self.user_cache.write().await = None;
        }
        Ok(user)
    }

    /// Keep this account's login from evicting the session before it becomes the host.
    pub async fn claim_host_session(
        &self,
    ) -> Result<Option<(AuthUser, tokio::sync::OwnedRwLockReadGuard<()>)>, String> {
        let cached_id = self
            .user_cache
            .read()
            .await
            .as_ref()
            .map(|cached| cached.user.user_id);
        let user_id = match cached_id {
            Some(id) => id,
            None => match self.recheck_user().await? {
                Some(user) => user.user_id,
                None => return Ok(None),
            },
        };
        let claim = crate::db::users::session_cap_for(user_id)
            .read_owned()
            .await;
        let user = self
            .recheck_user()
            .await?
            .filter(|user| user.user_id == user_id);
        Ok(user.map(|user| (user, claim)))
    }

    /// Hash of this connection's session token, as stored in `sessions`.
    pub fn session_hash(&self) -> Option<String> {
        self.session_token
            .as_deref()
            .map(crate::db::users::hash_token)
    }

    /// Require admin role: return Some(user) if logged in AND role=="admin", None otherwise.
    pub async fn require_admin(&self) -> Option<AuthUser> {
        self.require_user()
            .await
            .and_then(|u| if u.role == "admin" { Some(u) } else { None })
    }
}

/// Runs the roster operations of one socket (login, leave, reconnect, disconnect)
/// one after another in arrival order. As independent tasks they could overtake
/// each other, e.g. a reconnect could find a player that a leave is about to remove.
#[derive(Clone, Default)]
pub struct SocketOps(Arc<Mutex<Option<JoinHandle<()>>>>);

impl SocketOps {
    /// The queue shared by all handlers of `socket`. Call it while registering
    /// handlers: registration is sequential, so exactly one queue is created.
    pub fn of(socket: &SocketRef) -> Self {
        if let Some(ops) = socket.extensions.get::<Self>() {
            return ops;
        }
        let ops = Self::default();
        socket.extensions.insert(ops.clone());
        ops
    }

    pub fn spawn(&self, op: impl Future<Output = ()> + Send + 'static) {
        let mut last = self.0.lock().unwrap_or_else(|e| e.into_inner());
        let previous = last.take();
        *last = Some(tokio::spawn(async move {
            if let Some(previous) = previous {
                // A panicked predecessor must not block the ones after it.
                previous.await.ok();
            }
            op.await;
        }));
    }
}

// AI submodules (used by ai handler)
pub mod ai_config;
pub mod ai_http;
pub mod ai_provider;
pub mod ai_ratelimit;
pub mod ai_secrets;
pub mod ai_utils;
pub mod ai_validate;

pub mod auth;

pub mod ai;
pub mod clock_ping;
pub mod cooldown;
pub mod display;
pub mod game;
pub mod items;
pub mod lifecycle;
pub mod manager;
pub mod metrics;
pub mod player;
pub mod results;
pub mod reveal_helpers;
pub mod status_emit;
pub mod validation;

/// Session token understood only by test builds with no database pool.
/// Shape: `p1-test:<user id>:<role>`.
#[cfg(test)]
pub(crate) fn p1_test_session(user_id: i64, role: &str) -> String {
    format!("p1-test:{user_id}:{role}")
}

#[cfg(test)]
fn user_from_p1_test_token(token: &str) -> Option<crate::db::users::AuthUser> {
    let rest = token.strip_prefix("p1-test:")?;
    let (id, role) = rest.split_once(':')?;
    if role.is_empty() || !role.chars().all(|c| c.is_ascii_alphanumeric()) {
        return None;
    }
    Some(crate::db::users::AuthUser {
        user_id: id.parse().ok()?,
        role: role.to_string(),
    })
}

/// Register every extracted handler on a freshly-connected socket.
/// Handlers still inline in main.rs are registered there until they migrate here.
pub fn register_all(socket: &SocketRef, ctx: &HandlerCtx) {
    ai::register(socket, ctx.clone());
    clock_ping::register(socket);
    display::register(socket, ctx.clone());
    game::register(socket, ctx.clone());
    items::register(socket, ctx.clone());
    manager::register(socket, ctx.clone());
    metrics::register(socket, ctx.clone());
    results::register(socket, ctx.clone());
    player::register(socket, ctx.clone());
}

#[cfg(test)]
pub(crate) mod test_support {
    use super::HandlerCtx;
    use crate::socket::status_emit::tests::PollingSocketClient;
    use crate::state::GameRegistry;
    use razzoozle_protocol::quizz::Quizz;
    use socketioxide::extract::SocketRef;
    use std::sync::Arc;
    use tokio::sync::RwLock;
    use tokio::task::JoinHandle;

    /// A database that refuses every query.
    pub(crate) async fn closed_pool() -> Option<sqlx::PgPool> {
        let pool = sqlx::postgres::PgPoolOptions::new()
            .connect_lazy("postgres://localhost/unavailable")
            .unwrap();
        pool.close().await;
        Some(pool)
    }

    pub(crate) async fn empty_registry() -> Arc<RwLock<GameRegistry>> {
        let quiz = Quizz {
            subject: "p1".into(),
            questions: vec![],
            archived: None,
            theme_id: None,
            cover: None,
        };
        Arc::new(RwLock::new(GameRegistry::new(&None, quiz).await))
    }

    pub(crate) async fn connect_with_role(
        user_id: i64,
        role: &str,
        client_id: &str,
        registry: Arc<RwLock<GameRegistry>>,
    ) -> (PollingSocketClient, SocketRef, HandlerCtx, JoinHandle<()>) {
        let (client, io, socket, server) = PollingSocketClient::connect().await;
        let ctx = HandlerCtx {
            registry,
            io,
            client_id: client_id.into(),
            db_pool: None,
            session_token: Some(super::p1_test_session(user_id, role)),
            satellite_token: None,
            user_cache: Arc::new(RwLock::new(None)),
        };
        (client, socket, ctx, server)
    }

    thread_local! {
        static LOGS: std::cell::RefCell<Vec<u8>> = const { std::cell::RefCell::new(Vec::new()) };
    }

    struct ThreadLogs;
    impl std::io::Write for ThreadLogs {
        fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
            LOGS.with_borrow_mut(|logs| logs.extend_from_slice(bytes));
            Ok(bytes.len())
        }
        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }

    /// Starts recording what this thread logs. `#[tokio::test]` runs spawned
    /// handlers on the test thread, so their messages are included. The global
    /// subscriber keeps parallel tests from caching a log call as disabled.
    pub(crate) fn capture_logs() {
        static SUBSCRIBER: std::sync::Once = std::sync::Once::new();
        SUBSCRIBER.call_once(|| {
            let subscriber = tracing_subscriber::fmt()
                .with_ansi(false)
                .without_time()
                .with_writer(|| ThreadLogs)
                .finish();
            tracing::subscriber::set_global_default(subscriber).unwrap();
        });
        LOGS.take();
    }

    pub(crate) fn captured_logs() -> String {
        String::from_utf8(LOGS.take()).unwrap()
    }

    pub(crate) struct AbortOnDrop(pub JoinHandle<()>);
    impl Drop for AbortOnDrop {
        fn drop(&mut self) {
            self.0.abort();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use sqlx::postgres::PgPoolOptions;

    /// These tests are `#[ignore]`d, so reaching this point is an explicit DB run.
    /// A missing or unreachable database must fail instead of passing unasserted.
    async fn get_test_pool() -> sqlx::PgPool {
        let db_url = crate::migrate::tests::test_database_url();
        PgPoolOptions::new()
            .max_connections(1)
            .connect(&db_url)
            .await
            .expect("TEST_DATABASE_URL must point to a reachable test database")
    }

    /// A takeover must not depend on the cache that parallel requests fill.
    #[tokio::test]
    async fn recheck_user_does_not_use_the_cache() {
        let registry = test_support::empty_registry().await;
        let (_client, _socket, ctx, server) =
            test_support::connect_with_role(7, "lehrkraft", "browser", registry).await;
        let _server = test_support::AbortOnDrop(server);

        let _parallel_request = ctx.user_cache.write().await;
        let user =
            tokio::time::timeout(std::time::Duration::from_millis(500), ctx.recheck_user()).await;
        let user = user.expect("waited for the cache").unwrap().unwrap();
        assert_eq!(user.user_id, 7);
    }

    /// Regression test for #712–#714: a session revoked in the database must be
    /// rejected on an already open socket connection. require_user() caches the
    /// user, but only for USER_CACHE_TTL_SECS (0 in tests), then checks the DB again.
    #[tokio::test]
    #[ignore] // Runs only when TEST_DATABASE_URL is set
    async fn session_revoked_on_open_socket_connection_is_rejected() {
        let pool = get_test_pool().await;

        // Step 1: Create a user
        let username = format!("test_socket_revoked_{}", uuid::Uuid::new_v4());
        let user_id = crate::db::users::create_user(&pool, &username, "pass123", "user")
            .await
            .expect("Failed to create test user");

        // Step 2: Mint a session token
        let session_token = crate::db::users::mint_session(&pool, user_id, 7)
            .await
            .expect("Failed to mint session");

        // Step 3: Verify the session is valid before creating HandlerCtx
        let before_revoke = crate::db::users::session_user(&pool, &session_token)
            .await
            .expect("Failed to query session before revoke");
        assert!(
            before_revoke.is_some(),
            "Session should be valid in DB before revocation"
        );

        // Step 4: Create a HandlerCtx with this session token (simulates socket handshake)
        let quiz = crate::state::QuizFixture::load().expect("Failed to load quiz fixture");
        let (_layer, io) = SocketIo::builder().build_layer();
        let ctx = HandlerCtx {
            registry: Arc::new(RwLock::new(
                crate::state::GameRegistry::new(&None, quiz).await,
            )),
            io,
            client_id: "test_client_id".to_string(),
            db_pool: Some(pool.clone()),
            session_token: Some(session_token.clone()),
            satellite_token: None,
            user_cache: Arc::new(RwLock::new(None)),
        };

        // Step 5: Call require_user() once — this populates the cache
        let first_require = ctx.require_user().await;
        assert!(
            first_require.is_some(),
            "First require_user() should return Some (valid session)"
        );
        assert_eq!(
            first_require.clone().unwrap().user_id,
            user_id,
            "Returned user_id should match"
        );

        // Step 6: Revoke the session in the database (simulates logout/admin revocation)
        crate::db::users::delete_session(&pool, &session_token)
            .await
            .expect("Failed to delete session");

        // Step 7: Verify the session is now invalid in the database
        let after_revoke_db = crate::db::users::session_user(&pool, &session_token)
            .await
            .expect("Failed to query session after revoke");
        assert!(
            after_revoke_db.is_none(),
            "Session should be None after deletion in database"
        );

        // Step 8: Call require_user() again on the same HandlerCtx
        // With TTL-based cache (0 seconds in tests), this should now detect the revocation
        let second_require = ctx.require_user().await;

        assert!(
            second_require.is_none(),
            "require_user() must reject the revoked session once the cache TTL has expired",
        );

        sqlx::query("DELETE FROM users WHERE id = $1")
            .bind(user_id)
            .execute(&pool)
            .await
            .expect("clean up own user");
    }
}
