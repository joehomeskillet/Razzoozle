//! User account and session management — W0-A1 auth foundation primitive.
//! Additive: coexists with existing manager-password auth without modification.

use argon2::password_hash::{PasswordHash, SaltString};
use argon2::{Argon2, PasswordHasher, PasswordVerifier};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use rand::Rng;
use sha2::{Digest, Sha256};
use sqlx::PgPool;
use std::collections::HashMap;
use std::sync::{Arc, LazyLock, Mutex, Weak};
use tokio::sync::{RwLock, Semaphore, SemaphorePermit};
use tokio::time::{timeout, Duration};
use tracing::info;

// Argon2 defaults to 19 MiB per operation. Bound hashes and checks together.
pub(crate) static PASSWORD_SLOTS: Semaphore = Semaphore::const_new(6);

#[derive(Debug)]
pub enum PasswordError {
    Unavailable,
    Failed(String),
}

pub const USERNAME_TAKEN: &str = "Username already taken";

impl From<String> for PasswordError {
    fn from(error: String) -> Self {
        Self::Failed(error)
    }
}

pub async fn password_permit() -> Result<SemaphorePermit<'static>, PasswordError> {
    timeout(Duration::from_millis(100), PASSWORD_SLOTS.acquire())
        .await
        .map_err(|_| PasswordError::Unavailable)?
        .map_err(|_| PasswordError::Unavailable)
}

async fn hash_password(plain: &str) -> Result<String, PasswordError> {
    let permit = password_permit().await?;
    let plain = plain.to_owned();
    tokio::task::spawn_blocking(move || {
        // Hold the slot until the work finishes even if the request is cancelled.
        let _permit = permit;
        let salt = SaltString::generate(rand::thread_rng());
        Argon2::default()
            .hash_password(plain.as_bytes(), &salt)
            .map(|hash| hash.to_string())
            .map_err(|e| PasswordError::Failed(format!("Failed to hash password: {}", e)))
    })
    .await
    .map_err(|_| PasswordError::Unavailable)?
}

/// Maximum concurrent sessions retained per user (X2a). Enforced at login by
/// deleting the least recently used rows beyond this count — no cron, no
/// background job. Sessions that lead a game count too and are never deleted.
const MAX_SESSIONS_PER_USER: i64 = 30;

/// Coordinate session eviction with game takeovers for this account. A host holds
/// `read` from session revalidation through takeover; a login holds `write` from
/// listing protected sessions through commit. Acquire it before the registry.
pub(crate) fn session_cap_for(user_id: i64) -> Arc<RwLock<()>> {
    static CAPS: LazyLock<Mutex<HashMap<i64, Weak<RwLock<()>>>>> = LazyLock::new(Mutex::default);
    let mut caps = CAPS.lock().unwrap();
    if let Some(cap) = caps.get(&user_id).and_then(Weak::upgrade) {
        return cap;
    }
    caps.retain(|_, cap| cap.strong_count() != 0);
    let cap = Arc::new(RwLock::new(()));
    caps.insert(user_id, Arc::downgrade(&cap));
    cap
}

/// Hash a bearer session token for storage/lookup. sessions.token_hash only
/// ever holds this digest — the raw token itself is never persisted (X2a).
pub(crate) fn hash_token(token: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(token.as_bytes());
    hex_encode(&hasher.finalize())
}

fn hex_encode(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{:02x}", b)).collect()
}

#[derive(Debug, Clone)]
pub struct AuthUser {
    pub user_id: i64,
    pub role: String,
}

/// Create a new user with username, plaintext password, and role.
/// Hashes the password using argon2, inserts into users table, returns user id.
/// Also mints an opaque URL-safe submit_token for the public /submit/:token path.
pub async fn create_user(
    pool: &PgPool,
    username: &str,
    password_plain: &str,
    role: &str,
) -> Result<i64, PasswordError> {
    // Hash password using argon2
    let password_hash = hash_password(password_plain).await?;

    // Opaque URL-safe submit token (~16 random bytes → base64url), same pattern as mint_session.
    let submit_token = {
        let mut rng = rand::thread_rng();
        let mut token_bytes = [0u8; 16];
        rng.fill(&mut token_bytes);
        URL_SAFE_NO_PAD.encode(token_bytes)
    };

    // Insert into users table
    let result = sqlx::query_as::<_, (i64,)>(
        "INSERT INTO users (username, password_hash, role, active, created_at, submit_token) \
         VALUES ($1, $2, $3, true, now(), $4) \
         ON CONFLICT (username) DO NOTHING \
         RETURNING id",
    )
    .bind(username)
    .bind(&password_hash)
    .bind(role)
    .bind(&submit_token)
    .fetch_optional(pool)
    .await
    .map_err(|e| e.to_string())?;

    result
        .map(|(id,)| id)
        .ok_or_else(|| PasswordError::Failed(USERNAME_TAKEN.to_string()))
}

/// Resolve the owner user id for a public submit token.
/// Returns None when the token is unknown or the user is inactive.
pub async fn owner_by_submit_token(
    pool: &Option<PgPool>,
    token: &str,
) -> Result<Option<i64>, String> {
    let pool = match pool {
        Some(p) => p,
        None => return Ok(None),
    };

    let result = sqlx::query_as::<_, (i64,)>(
        "SELECT id FROM users WHERE submit_token = $1 AND active = true",
    )
    .bind(token)
    .fetch_optional(pool)
    .await
    .map_err(|e| e.to_string())?;

    Ok(result.map(|(id,)| id))
}

/// Get the submit_token for a given user id.
/// Returns None if the user is not found, inactive, or has no token.
pub async fn get_submit_token(pool: &Option<PgPool>, user_id: i64) -> Option<String> {
    let pool = match pool {
        Some(p) => p,
        None => return None,
    };

    let result = sqlx::query_as::<_, (String,)>(
        "SELECT submit_token FROM users WHERE id = $1 AND active = true",
    )
    .bind(user_id)
    .fetch_optional(pool)
    .await
    .ok()
    .flatten();

    result.map(|(token,)| token)
}

/// Find a user by username for login. Returns (user_id, password_hash, role, active).
pub async fn find_user_for_login(
    pool: &PgPool,
    username: &str,
) -> Result<Option<(i64, String, String, bool)>, String> {
    let result = sqlx::query_as::<_, (i64, String, String, bool)>(
        "SELECT id, password_hash, role, active FROM users WHERE username = $1",
    )
    .bind(username)
    .fetch_optional(pool)
    .await
    .map_err(|e| e.to_string())?;

    Ok(result)
}

/// Verify a plaintext password against an argon2 hash.
/// Returns false if verification fails or any error occurs (never panics).
/// A worker failure is reported separately from a failed credential check.
pub async fn verify_password(
    permit: SemaphorePermit<'static>,
    hash: String,
    plain: &str,
) -> Result<bool, PasswordError> {
    let plain = plain.to_owned();
    tokio::task::spawn_blocking(move || {
        let _permit = permit;
        PasswordHash::new(&hash).is_ok_and(|parsed| {
            Argon2::default()
                .verify_password(plain.as_bytes(), &parsed)
                .is_ok()
        })
    })
    .await
    .map_err(|_| PasswordError::Unavailable)
}

/// Mint a session token for a user. Returns a URL-safe base64-encoded 256-bit random token.
/// Token expires after ttl_days. Inserts a NEW row into sessions (X2a: multiple
/// concurrent sessions per user are intentional — a prior login is never revoked),
/// storing only the SHA-256 hash of the token.
pub async fn mint_session(
    db: impl sqlx::PgExecutor<'_>,
    user_id: i64,
    ttl_days: i64,
) -> Result<String, String> {
    // Generate 256-bit (32 bytes) random token — scoped so the ThreadRng (!Send)
    // is dropped BEFORE the await below, keeping the handler future Send.
    let token = {
        let mut rng = rand::thread_rng();
        let mut token_bytes = [0u8; 32];
        rng.fill(&mut token_bytes);
        URL_SAFE_NO_PAD.encode(token_bytes)
    };
    let token_hash = hash_token(&token);

    // Calculate expiration
    let expires_at = sqlx::types::chrono::Utc::now() + chrono::Duration::days(ttl_days);

    // Insert into sessions table (never the raw token — only its hash).
    sqlx::query(
        "INSERT INTO sessions (token_hash, user_id, created_at, last_seen, expires_at) \
         VALUES ($1, $2, now(), now(), $3)",
    )
    .bind(&token_hash)
    .bind(user_id)
    .bind(expires_at)
    .execute(db)
    .await
    .map_err(|e| e.to_string())?;

    Ok(token)
}

pub(crate) enum OpenSession {
    Created { token: String, role: String },
    CredentialsChanged,
    AtCapacity,
}

/// Login: mint a session and apply the session cap, both or neither. Of the valid
/// sessions, those in `leading` stay first, then the new one, then by last use.
/// A disconnected host (`away`) wins only a tie in last use.
/// `AtCapacity`: sessions that lead a game hold every place, so nothing was changed.
/// Call it with the account's write guard to protect the hosting sessions.
pub(crate) async fn open_session(
    pool: &PgPool,
    user_id: i64,
    verified_hash: &str,
    ttl_days: i64,
    leading: &[String],
    away: &[String],
) -> Result<OpenSession, String> {
    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;
    // Serialize mint and eviction at the database too, including across processes.
    let role = sqlx::query_scalar::<_, String>(
        "SELECT role FROM users WHERE id = $1 AND active AND password_hash = $2 FOR NO KEY UPDATE",
    )
    .bind(user_id)
    .bind(verified_hash)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| e.to_string())?;
    let Some(role) = role else {
        return Ok(OpenSession::CredentialsChanged);
    };
    let token = mint_session(&mut *tx, user_id, ttl_days).await?;
    let token_hash = hash_token(&token);
    let dropped: Vec<String> = sqlx::query_scalar(
        "DELETE FROM sessions WHERE user_id = $1 AND id NOT IN ( \
           SELECT id FROM sessions WHERE user_id = $1 \
           ORDER BY expires_at > now() DESC, token_hash = ANY($3) DESC, token_hash = $4 DESC, \
                    last_seen DESC, token_hash = ANY($5) DESC, id DESC \
           LIMIT $2 \
         ) RETURNING token_hash",
    )
    .bind(user_id)
    .bind(MAX_SESSIONS_PER_USER)
    .bind(leading)
    .bind(&token_hash)
    .bind(away)
    .fetch_all(&mut *tx)
    .await
    .map_err(|e| e.to_string())?;

    if dropped.contains(&token_hash) {
        // Dropping the transaction would roll back too, but only later.
        tx.rollback().await.map_err(|e| e.to_string())?;
        return Ok(OpenSession::AtCapacity);
    }
    tx.commit().await.map_err(|e| e.to_string())?;
    Ok(OpenSession::Created { token, role })
}

/// Retrieve a user by session token. Returns AuthUser if token is valid and not expired.
/// Looks up by the SHA-256 hash of the supplied token — the raw token is never
/// compared or stored. Called on every authenticated HTTP request and every 30 s
/// per active socket, so last_seen (the order of the session cap) is written at
/// most once a minute, within the same round trip.
pub async fn session_user(pool: &PgPool, token: &str) -> Result<Option<AuthUser>, String> {
    let token_hash = hash_token(token);
    let result = sqlx::query_as::<_, (i64, String)>(
        "WITH used AS ( \
           UPDATE sessions s SET last_seen = now() FROM users u \
           WHERE s.token_hash = $1 AND s.expires_at > now() \
             AND s.last_seen < now() - interval '1 minute' \
             AND u.id = s.user_id AND u.active = true \
         ) \
         SELECT u.id, u.role FROM sessions s \
         JOIN users u ON s.user_id = u.id \
         WHERE s.token_hash = $1 AND s.expires_at > now() AND u.active = true",
    )
    .bind(&token_hash)
    .fetch_optional(pool)
    .await
    .map_err(|e| e.to_string())?;

    Ok(result.map(|(user_id, role)| AuthUser { user_id, role }))
}

/// Get the role of an active session without refreshing its activity timestamp.
pub(crate) async fn session_role_read_only(
    pool: &PgPool,
    token: &str,
) -> Result<Option<String>, sqlx::Error> {
    sqlx::query_scalar(
        "SELECT u.role FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = $1 AND s.expires_at > now() AND u.active = true",
    )
    .bind(hash_token(token))
    .fetch_optional(pool)
    .await
}

/// Delete a single session by its token (logout). Removes ONLY the session row
/// matching this exact token — other concurrent sessions for the same user are
/// left untouched (X2a).
pub async fn delete_session(pool: &PgPool, token: &str) -> Result<(), String> {
    let token_hash = hash_token(token);
    sqlx::query("DELETE FROM sessions WHERE token_hash = $1")
        .bind(&token_hash)
        .execute(pool)
        .await
        .map_err(|e| e.to_string())?;

    Ok(())
}

/// Revoke sessions for a user (SEC-M1). Call this after any change that
/// invalidates previously-issued credentials — password reset/change, or a
/// role downgrade — so old bearer tokens stop working immediately instead of
/// remaining valid until they naturally expire.
///
/// **For password changes, prefer set_password_and_revoke() which atomically
/// updates the password and revokes sessions in a single transaction, closing
/// a race condition where an attacker could use an old token between the two
/// operations.**
///
/// `keep_token`, when Some, is the raw token of the session making the change
/// (e.g. a self-service password change) — that one session is preserved so
/// the caller isn't logged out by their own request. When None, ALL sessions
/// for the user are deleted (admin-initiated reset — every existing login
/// should be forced out).
// The current delete/deactivate paths inline this exact DELETE pattern
// directly (see SEC-M1 comment below) instead of calling this wrapper.
// Kept public+documented as the reusable primitive for future session-
// revocation call sites — not dead code, only currently unreferenced.
#[allow(dead_code)]
pub async fn revoke_user_sessions(
    pool: &PgPool,
    user_id: i64,
    keep_token: Option<&str>,
) -> Result<(), String> {
    match keep_token {
        Some(token) => {
            let keep_hash = hash_token(token);
            sqlx::query("DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2")
                .bind(user_id)
                .bind(&keep_hash)
                .execute(pool)
                .await
                .map_err(|e| e.to_string())?;
        }
        None => {
            sqlx::query("DELETE FROM sessions WHERE user_id = $1")
                .bind(user_id)
                .execute(pool)
                .await
                .map_err(|e| e.to_string())?;
        }
    }

    Ok(())
}

/// Count the total number of users in the database.
pub async fn count_users(pool: &PgPool) -> Result<i64, String> {
    let result = sqlx::query_as::<_, (i64,)>("SELECT COUNT(*) FROM users")
        .fetch_one(pool)
        .await
        .map_err(|e| e.to_string())?;

    Ok(result.0)
}

#[derive(Debug, serde::Serialize)]
pub struct UserDetail {
    pub id: i64,
    pub username: String,
    pub role: String,
    pub active: bool,
    pub created_at: String,
}

/// List all users with their details.
pub async fn list_users(pool: &PgPool) -> Result<Vec<UserDetail>, String> {
    let result = sqlx::query_as::<
        _,
        (
            i64,
            String,
            String,
            bool,
            sqlx::types::chrono::DateTime<sqlx::types::chrono::Utc>,
        ),
    >(
        "SELECT id, username, role, active, created_at FROM users ORDER BY created_at DESC",
    )
    .fetch_all(pool)
    .await
    .map_err(|e| e.to_string())?;

    Ok(result
        .into_iter()
        .map(|(id, username, role, active, created_at)| UserDetail {
            id,
            username,
            role,
            active,
            created_at: created_at.to_rfc3339_opts(chrono::SecondsFormat::Secs, true),
        })
        .collect())
}

/// Set the active flag for a user (enable or disable).
pub async fn set_user_active(pool: &PgPool, user_id: i64, active: bool) -> Result<(), String> {
    sqlx::query("UPDATE users SET active = $1 WHERE id = $2")
        .bind(active)
        .bind(user_id)
        .execute(pool)
        .await
        .map_err(|e| e.to_string())?;

    Ok(())
}

/// Count active admins (role='admin' AND active=true). Used by the
/// last-admin delete guard so the final active admin can never be removed.
// Only referenced from tests_users_delete.rs today (behind #[cfg(test)], so
// invisible to the lib-target dead_code check) — the production guard logic
// re-derives the count inline. Kept public as the canonical helper.
#[allow(dead_code)]
pub async fn count_active_admins(pool: &PgPool) -> Result<i64, sqlx::Error> {
    let result = sqlx::query_as::<_, (i64,)>(
        "SELECT COUNT(*) FROM users WHERE role = 'admin' AND active = true",
    )
    .fetch_one(pool)
    .await?;

    Ok(result.0)
}

// ── Bulk user ops (WP-C1) ──────────────────────────────────────────────────

/// Max IDs accepted per bulk request (HTTP layer also enforces).
pub const BULK_MAX_IDS: usize = 200;

#[derive(Debug, serde::Serialize)]
pub struct BulkOpResult {
    pub succeeded: Vec<i64>,
    pub skipped: Vec<SkippedEntry>,
    pub failed: Vec<FailedEntry>,
}

#[derive(Debug, serde::Serialize)]
pub struct SkippedEntry {
    pub id: i64,
    pub reason: String, // "self" | "last_admin"
}

#[derive(Debug, serde::Serialize)]
pub struct FailedEntry {
    pub id: i64,
    pub reason: String, // "not_found"
}

/// Deduplicate IDs while preserving first-seen order.
fn normalize_bulk_ids(ids: Vec<i64>) -> Vec<i64> {
    let mut seen = std::collections::HashSet::with_capacity(ids.len());
    let mut out = Vec::with_capacity(ids.len());
    for id in ids {
        if seen.insert(id) {
            out.push(id);
        }
    }
    out
}

/// Outcome of a single-user deactivate with last-admin guard (parity with
/// `delete_user_guarded`). HTTP maps each variant to status codes.
#[derive(Debug, PartialEq, Eq)]
pub enum DeactivateUserOutcome {
    Deactivated,
    NotFound,
    LastActiveAdmin,
}

/// Deactivate a user (`active=false`) with the last-admin guard inside one
/// transaction — same `SELECT ... FOR UPDATE ORDER BY id` pattern as
/// `delete_user_guarded`, so concurrent deactivates cannot zero out admins.
pub async fn deactivate_user_guarded(
    pool: &PgPool,
    user_id: i64,
) -> Result<DeactivateUserOutcome, sqlx::Error> {
    let mut tx = pool.begin().await?;

    let target =
        sqlx::query_as::<_, (String, bool)>("SELECT role, active FROM users WHERE id = $1")
            .bind(user_id)
            .fetch_optional(&mut *tx)
            .await?;

    let (role, active) = match target {
        Some(v) => v,
        None => {
            tx.rollback().await?;
            return Ok(DeactivateUserOutcome::NotFound);
        }
    };

    // Already inactive → idempotent success (no last-admin risk).
    if !active {
        tx.commit().await?;
        return Ok(DeactivateUserOutcome::Deactivated);
    }

    if role == "admin" {
        let locked_admin_ids: Vec<(i64,)> = sqlx::query_as(
            "SELECT id FROM users WHERE role = 'admin' AND active = true ORDER BY id FOR UPDATE",
        )
        .fetch_all(&mut *tx)
        .await?;

        let target_is_locked_active_admin = locked_admin_ids.iter().any(|(id,)| *id == user_id);
        if target_is_locked_active_admin && locked_admin_ids.len() <= 1 {
            tx.rollback().await?;
            return Ok(DeactivateUserOutcome::LastActiveAdmin);
        }
    }

    let result = sqlx::query("UPDATE users SET active = false WHERE id = $1")
        .bind(user_id)
        .execute(&mut *tx)
        .await?;

    if result.rows_affected() == 0 {
        tx.rollback().await?;
        return Ok(DeactivateUserOutcome::NotFound);
    }

    tx.commit().await?;
    Ok(DeactivateUserOutcome::Deactivated)
}

/// Bulk-activate users. Already-active users count as succeeded (idempotent).
/// Missing IDs go to `failed` with reason `not_found`.
pub async fn bulk_activate(pool: &PgPool, ids: Vec<i64>) -> Result<BulkOpResult, sqlx::Error> {
    let ids = normalize_bulk_ids(ids);
    let mut result = BulkOpResult {
        succeeded: Vec::new(),
        skipped: Vec::new(),
        failed: Vec::new(),
    };

    if ids.is_empty() {
        return Ok(result);
    }

    let mut tx = pool.begin().await?;

    // Lock matching rows deterministically, then mark active.
    let existing: Vec<(i64,)> =
        sqlx::query_as("SELECT id FROM users WHERE id = ANY($1) ORDER BY id FOR UPDATE")
            .bind(&ids)
            .fetch_all(&mut *tx)
            .await?;

    let existing_set: std::collections::HashSet<i64> =
        existing.into_iter().map(|(id,)| id).collect();

    for id in &ids {
        if !existing_set.contains(id) {
            result.failed.push(FailedEntry {
                id: *id,
                reason: "not_found".to_string(),
            });
        }
    }

    if !existing_set.is_empty() {
        let to_activate: Vec<i64> = existing_set.iter().copied().collect();
        sqlx::query("UPDATE users SET active = true WHERE id = ANY($1)")
            .bind(&to_activate)
            .execute(&mut *tx)
            .await?;
        // Preserve request order for succeeded.
        for id in &ids {
            if existing_set.contains(id) {
                result.succeeded.push(*id);
            }
        }
    }

    tx.commit().await?;
    Ok(result)
}

/// Bulk-deactivate users. Requester is skipped (`self`); missing IDs fail with
/// `not_found`. Already-inactive users count as succeeded (idempotent).
/// Last-active-admin targets are skipped (`last_admin`) so bulk cannot zero
/// out admins (SDD §6.4).
pub async fn bulk_deactivate(
    pool: &PgPool,
    requester_id: i64,
    ids: Vec<i64>,
) -> Result<BulkOpResult, sqlx::Error> {
    let ids = normalize_bulk_ids(ids);
    let mut result = BulkOpResult {
        succeeded: Vec::new(),
        skipped: Vec::new(),
        failed: Vec::new(),
    };

    let mut work: Vec<i64> = Vec::with_capacity(ids.len());
    for id in ids {
        if id == requester_id {
            result.skipped.push(SkippedEntry {
                id,
                reason: "self".to_string(),
            });
        } else {
            work.push(id);
        }
    }

    if work.is_empty() {
        return Ok(result);
    }

    let mut tx = pool.begin().await?;

    // Lock the active-admin set first (same order as the single-user guarded fns), then the target rows — consistent lock order prevents deadlocks.
    let locked_admin_ids: Vec<(i64,)> = sqlx::query_as(
        "SELECT id FROM users WHERE role = 'admin' AND active = true ORDER BY id FOR UPDATE",
    )
    .fetch_all(&mut *tx)
    .await?;

    let mut remaining_admins = locked_admin_ids.len();
    let admin_set: std::collections::HashSet<i64> =
        locked_admin_ids.into_iter().map(|(id,)| id).collect();

    let existing: Vec<(i64, String, bool)> = sqlx::query_as(
        "SELECT id, role, active FROM users WHERE id = ANY($1) ORDER BY id FOR UPDATE",
    )
    .bind(&work)
    .fetch_all(&mut *tx)
    .await?;

    let existing_map: std::collections::HashMap<i64, (String, bool)> = existing
        .into_iter()
        .map(|(id, role, active)| (id, (role, active)))
        .collect();

    let mut to_deactivate: Vec<i64> = Vec::new();

    for id in &work {
        match existing_map.get(id) {
            None => {
                result.failed.push(FailedEntry {
                    id: *id,
                    reason: "not_found".to_string(),
                });
            }
            Some((role, active)) => {
                if *active && role == "admin" && admin_set.contains(id) {
                    if remaining_admins <= 1 {
                        result.skipped.push(SkippedEntry {
                            id: *id,
                            reason: "last_admin".to_string(),
                        });
                        continue;
                    }
                    remaining_admins -= 1;
                }
                to_deactivate.push(*id);
            }
        }
    }

    if !to_deactivate.is_empty() {
        sqlx::query("UPDATE users SET active = false WHERE id = ANY($1)")
            .bind(&to_deactivate)
            .execute(&mut *tx)
            .await?;
        result.succeeded.extend(to_deactivate);
    }

    tx.commit().await?;
    Ok(result)
}

/// Bulk-delete users with self + last-admin guards inside one transaction.
/// Sessions cascade via FK (`sessions.user_id ON DELETE CASCADE`).
pub async fn bulk_delete(
    pool: &PgPool,
    requester_id: i64,
    ids: Vec<i64>,
) -> Result<BulkOpResult, sqlx::Error> {
    let ids = normalize_bulk_ids(ids);
    let mut result = BulkOpResult {
        succeeded: Vec::new(),
        skipped: Vec::new(),
        failed: Vec::new(),
    };

    let mut work: Vec<i64> = Vec::with_capacity(ids.len());
    for id in ids {
        if id == requester_id {
            result.skipped.push(SkippedEntry {
                id,
                reason: "self".to_string(),
            });
        } else {
            work.push(id);
        }
    }

    if work.is_empty() {
        return Ok(result);
    }

    let mut tx = pool.begin().await?;

    // Lock ALL active admins deterministically (same pattern as delete_user_guarded).
    let locked_admin_ids: Vec<(i64,)> = sqlx::query_as(
        "SELECT id FROM users WHERE role = 'admin' AND active = true ORDER BY id FOR UPDATE",
    )
    .fetch_all(&mut *tx)
    .await?;

    let mut remaining_admins = locked_admin_ids.len();
    let admin_set: std::collections::HashSet<i64> =
        locked_admin_ids.into_iter().map(|(id,)| id).collect();

    let existing: Vec<(i64, String, bool)> = sqlx::query_as(
        "SELECT id, role, active FROM users WHERE id = ANY($1) ORDER BY id FOR UPDATE",
    )
    .bind(&work)
    .fetch_all(&mut *tx)
    .await?;

    let existing_map: std::collections::HashMap<i64, (String, bool)> = existing
        .into_iter()
        .map(|(id, role, active)| (id, (role, active)))
        .collect();

    let mut to_delete: Vec<i64> = Vec::new();

    for id in &work {
        match existing_map.get(id) {
            None => {
                result.failed.push(FailedEntry {
                    id: *id,
                    reason: "not_found".to_string(),
                });
            }
            Some((role, active)) => {
                if *active && role == "admin" && admin_set.contains(id) {
                    if remaining_admins <= 1 {
                        result.skipped.push(SkippedEntry {
                            id: *id,
                            reason: "last_admin".to_string(),
                        });
                        continue;
                    }
                    remaining_admins -= 1;
                }
                to_delete.push(*id);
            }
        }
    }

    if !to_delete.is_empty() {
        lock_account_dependents(&mut tx, &to_delete).await?;
        sqlx::query("DELETE FROM users WHERE id = ANY($1)")
            .bind(&to_delete)
            .execute(&mut *tx)
            .await?;
        result.succeeded.extend(to_delete);
    }

    tx.commit().await?;
    Ok(result)
}

/// Outcome of `delete_user_guarded` — the HTTP handler maps each variant to
/// its own status code (Deleted -> 200, NotFound -> 404, LastActiveAdmin -> 400).
#[derive(Debug, PartialEq, Eq)]
pub enum DeleteUserOutcome {
    Deleted,
    NotFound,
    LastActiveAdmin,
}

/// Foreign key actions can reach an assignment before its class. Lock the
/// affected rows in the same order as the explicit class and assignment paths.
async fn lock_account_dependents(
    conn: &mut sqlx::PgConnection,
    users: &[i64],
) -> Result<(), sqlx::Error> {
    let classes: Vec<i64> = sqlx::query_scalar(
        "SELECT id FROM classes WHERE owner_id = ANY($1) ORDER BY id FOR UPDATE",
    )
    .bind(users)
    .fetch_all(&mut *conn)
    .await?;
    // Creation takes the quiz after the class and before the student.
    sqlx::query("SELECT id FROM quizzes WHERE owner_id = ANY($1) ORDER BY id FOR NO KEY UPDATE")
        .bind(users)
        .execute(&mut *conn)
        .await?;
    sqlx::query(
        "SELECT id FROM assignments WHERE owner_id = ANY($1) OR class_id = ANY($2) \
         ORDER BY id FOR UPDATE",
    )
    .bind(users)
    .bind(&classes)
    .execute(&mut *conn)
    .await?;
    let students: Vec<i64> = sqlx::query_scalar(
        "SELECT id FROM students WHERE owner_id = ANY($1) OR class_id = ANY($2) \
         OR id IN (SELECT student_id FROM class_students WHERE class_id = ANY($2)) \
         ORDER BY id FOR UPDATE",
    )
    .bind(users)
    .bind(&classes)
    .fetch_all(&mut *conn)
    .await?;
    sqlx::query(
        "SELECT id FROM class_students WHERE class_id = ANY($1) OR student_id = ANY($2) \
         ORDER BY id FOR UPDATE",
    )
    .bind(&classes)
    .bind(&students)
    .execute(&mut *conn)
    .await?;
    for sql in [
        "SELECT 1 FROM assignment_access WHERE student_id = ANY($1) \
         ORDER BY assignment_id, student_id FOR UPDATE",
        "SELECT id FROM assignment_attempts WHERE student_id = ANY($1) ORDER BY id FOR UPDATE",
    ] {
        sqlx::query(sql).bind(&students).execute(&mut *conn).await?;
    }
    Ok(())
}

/// Delete a user with the last-admin guard enforced INSIDE a single
/// transaction — this closes a TOCTOU race that a separate
/// count_active_admins()-then-delete_user() call pair has: two admins
/// deleting each other concurrently could each read count=2 before either
/// commits, and both proceed, leaving zero admins. A "DELETE ... WHERE id NOT
/// IN (subquery)" one-liner does NOT fix this under READ COMMITTED either —
/// each statement's snapshot doesn't see the other transaction's uncommitted
/// delete.
///
/// Instead: `SELECT ... FOR UPDATE` locks the *entire* active-admin set (in a
/// deterministic `ORDER BY id`, so two concurrent callers block on each other
/// in the same row order instead of deadlocking) before deciding. The second
/// transaction to acquire the lock re-reads a set that already reflects the
/// first transaction's outcome (post-commit) or waits (pre-commit) — either
/// way the count it sees is correct at decision time.
pub async fn delete_user_guarded(
    pool: &PgPool,
    user_id: i64,
) -> Result<DeleteUserOutcome, sqlx::Error> {
    let mut tx = pool.begin().await?;

    // Read target WITHOUT a row lock — only used to decide whether the
    // last-admin check below even applies to this user.
    let target =
        sqlx::query_as::<_, (String, bool)>("SELECT role, active FROM users WHERE id = $1")
            .bind(user_id)
            .fetch_optional(&mut *tx)
            .await?;

    let (role, active) = match target {
        Some(v) => v,
        None => {
            tx.rollback().await?;
            return Ok(DeleteUserOutcome::NotFound);
        }
    };

    if role == "admin" && active {
        let locked_admin_ids: Vec<(i64,)> = sqlx::query_as(
            "SELECT id FROM users WHERE role = 'admin' AND active = true ORDER BY id FOR UPDATE",
        )
        .fetch_all(&mut *tx)
        .await?;

        let target_is_locked_active_admin = locked_admin_ids.iter().any(|(id,)| *id == user_id);
        if target_is_locked_active_admin && locked_admin_ids.len() <= 1 {
            tx.rollback().await?;
            return Ok(DeleteUserOutcome::LastActiveAdmin);
        }
        // Either the target dropped out of the locked active-admin set
        // (changed concurrently — guard is moot) or more than one active
        // admin remains — safe to proceed.
    }

    let locked = sqlx::query_scalar::<_, i64>("SELECT id FROM users WHERE id = $1 FOR UPDATE")
        .bind(user_id)
        .fetch_optional(&mut *tx)
        .await?;
    if locked.is_none() {
        tx.rollback().await?;
        return Ok(DeleteUserOutcome::NotFound);
    }
    lock_account_dependents(&mut tx, &[user_id]).await?;

    // sessions.user_id -> users.id ON DELETE CASCADE (migration 007): deleting
    // the user row atomically removes their sessions in this same
    // transaction. No separate revoke_user_sessions() call here — that would
    // run on its own connection/transaction and would NOT be atomic with the
    // delete (the exact gap this guard closes for the admin-count race).
    let result = sqlx::query("DELETE FROM users WHERE id = $1")
        .bind(user_id)
        .execute(&mut *tx)
        .await?;

    if result.rows_affected() == 0 {
        tx.rollback().await?;
        return Ok(DeleteUserOutcome::NotFound);
    }

    tx.commit().await?;
    Ok(DeleteUserOutcome::Deleted)
}

/// Atomically update a user's password and revoke their sessions in a single transaction.
/// This closes the race condition where an attacker could use an old session token
/// between the password update and the session revocation.
///
/// SEC-M1: Both admin password resets and self-service password changes must
/// update the password and revoke conflicting sessions atomically.
///
/// When `keep_token` is Some (self-service change), the raw token of the session
/// making the request is preserved so the caller isn't logged out by their own
/// password change. When None (admin reset), all existing sessions are revoked.
///
/// `verified_hash` is the hash the caller checked the current password against.
/// The password only changes while that hash is still stored, so a self-service
/// change cannot overwrite an admin reset that was committed in between.
///
/// Returns Ok(true) on success (transaction committed), Ok(false) when
/// `verified_hash` is outdated (nothing changed), Err on failure (rolled back).
pub async fn set_password_and_revoke(
    pool: &PgPool,
    user_id: i64,
    new_password: &str,
    keep_token: Option<&str>,
    verified_hash: Option<&str>,
) -> Result<bool, PasswordError> {
    // Hash password using argon2 (same pattern as set_password and create_user).
    let password_hash = hash_password(new_password).await?;

    // Begin transaction
    let mut tx = pool
        .begin()
        .await
        .map_err(|e| format!("Failed to begin transaction: {}", e))?;

    // Update password_hash for the user
    let updated = sqlx::query(
        "UPDATE users SET password_hash = $1 \
         WHERE id = $2 AND ($3::text IS NULL OR password_hash = $3)",
    )
    .bind(&password_hash)
    .bind(user_id)
    .bind(verified_hash)
    .execute(&mut *tx)
    .await
    .map_err(|e| format!("Failed to update password: {}", e))?;
    if verified_hash.is_some() && updated.rows_affected() == 0 {
        // Dropping the transaction rolls it back.
        return Ok(false);
    }

    // Revoke sessions (keeping one if specified)
    match keep_token {
        Some(token) => {
            let keep_hash = hash_token(token);
            sqlx::query("DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2")
                .bind(user_id)
                .bind(&keep_hash)
                .execute(&mut *tx)
                .await
                .map_err(|e| format!("Failed to revoke sessions: {}", e))?;
        }
        None => {
            sqlx::query("DELETE FROM sessions WHERE user_id = $1")
                .bind(user_id)
                .execute(&mut *tx)
                .await
                .map_err(|e| format!("Failed to revoke sessions: {}", e))?;
        }
    }

    // Commit transaction
    tx.commit()
        .await
        .map_err(|e| format!("Failed to commit transaction: {}", e))?;

    Ok(true)
}
/// Bootstrap the admin user if the database is empty and env vars are set.
/// Checks count_users() == 0; if true and BOOTSTRAP_ADMIN_USER and BOOTSTRAP_ADMIN_PASSWORD
/// are both set, creates admin user. Otherwise no-op. Idempotent by the count==0 guard.
pub async fn bootstrap_admin(pool: &PgPool) {
    match count_users(pool).await {
        Ok(count) => {
            if count == 0 {
                match (
                    std::env::var("BOOTSTRAP_ADMIN_USER"),
                    crate::config::resolve_secret("BOOTSTRAP_ADMIN_PASSWORD"),
                ) {
                    (Ok(username), Ok(Some(password))) => {
                        match create_user(pool, &username, &password, "admin").await {
                            Ok(user_id) => {
                                info!(
                                    "Bootstrap admin user created: id={}, username={}",
                                    user_id, username
                                );
                            }
                            Err(e) => {
                                eprintln!("Failed to create bootstrap admin user: {:?}", e);
                            }
                        }
                    }
                    (Ok(_), Ok(None)) => {
                        // BOOTSTRAP_ADMIN_PASSWORD not set, skip bootstrap
                    }
                    (Ok(_), Err(crate::config::SecretError::Conflict(v))) => {
                        panic!("Configuration error: {} and {}_FILE both set", v, v);
                    }
                    (Ok(_), Err(e)) => {
                        eprintln!("Warning resolving BOOTSTRAP_ADMIN_PASSWORD: {}", e);
                    }
                    (Err(_), _) => {
                        // BOOTSTRAP_ADMIN_USER not set, skip bootstrap
                    }
                }
            }
        }
        Err(e) => {
            eprintln!("Failed to check user count during bootstrap: {}", e);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn password_workers_hash_and_verify_without_a_database() {
        let hash = hash_password("test-only").await.unwrap();
        for (encoded, plain, expected) in [
            (hash.clone(), "test-only", true),
            (hash, "wrong", false),
            (String::new(), "test-only", false),
        ] {
            let permit = password_permit().await.unwrap();
            assert_eq!(
                verify_password(permit, encoded, plain).await.unwrap(),
                expected
            );
        }
    }

    #[tokio::test(start_paused = true)]
    async fn saturated_password_workers_also_reject_hashing() {
        let _held = PASSWORD_SLOTS.acquire_many(6).await.unwrap();
        assert!(matches!(
            hash_password("test-only").await,
            Err(PasswordError::Unavailable)
        ));
    }

    #[test]
    fn hash_token_is_deterministic_and_never_the_raw_token() {
        let a = hash_token("device-a-token");
        let b = hash_token("device-a-token");
        assert_eq!(a, b, "same input must hash to the same digest");
        assert_ne!(
            a, "device-a-token",
            "the digest must never equal the raw token"
        );
        assert_eq!(a.len(), 64, "SHA-256 hex digest is 64 chars");
    }

    #[test]
    fn hash_token_differs_per_input() {
        let a = hash_token("device-a-token");
        let b = hash_token("device-b-token");
        assert_ne!(
            a, b,
            "different tokens (e.g. two devices) must hash differently"
        );
    }

    /// Cross-check against migration 020's backfill: `encode(digest(token,
    /// 'sha256'), 'hex')` must produce the exact same lowercase hex string as
    /// this function, otherwise a forward-hashed legacy row would silently
    /// stop matching require_user() lookups after the migration. Expected
    /// value computed via `psql -c "SELECT encode(digest('live-active-plaintext-token-abc123'::bytea,'sha256'),'hex')"`
    /// against a throwaway Postgres 16 (pgcrypto) — see WP-X2a report.
    #[test]
    fn hash_token_matches_pgcrypto_digest_sha256_hex() {
        let rust_hash = hash_token("live-active-plaintext-token-abc123");
        let sql_computed_hash = "50d217cface91deae25f6d34f09f563b76db3a2a69be1efdeb0048ffd598413c";
        assert_eq!(rust_hash, sql_computed_hash, "Rust hash_token() must be byte-identical to Postgres pgcrypto's encode(digest(token,'sha256'),'hex')");
    }

    // Multi-session behavior (two concurrent tokens valid, logout revokes only
    // one, and 401-on-invalid-token) all require a live
    // Postgres — this repo has no CI Postgres service (grep: no `postgres` in
    // .gitea/workflows/ci.yml), and every other DB-touching module here follows
    // the same convention of not spinning one up in `cargo test`. These were
    // verified manually end-to-end against a throwaway (non-live) Postgres 16
    // instance; see the WP-X2a report for the exact SQL/assertions run.

    // revoke_user_sessions (SEC-M1) is the same DELETE pattern as the two
    // cases above, so it follows the same manual-verification convention.
    // Verified against a throwaway Postgres 16: 2 users, user A with two
    // sessions (hash-a1, hash-a2) and user B with one (hash-b1). Running the
    // exact `keep_token = Some` query (DELETE ... token_hash <> $2) for user A
    // left only hash-a1 and did not touch user B's hash-b1. Running the exact
    // `keep_token = None` query (DELETE ... WHERE user_id = $1, no hash
    // filter) for user B removed hash-b1 and left user A's hash-a1 untouched.
}

mod tests_users_bulk;
mod tests_users_delete;
