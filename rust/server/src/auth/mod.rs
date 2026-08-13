//! Centralized manager/admin session-token authorization (w2-6/w2-7, WP-0).
//!
//! Consolidates the `X-Manager-Token` → DB session-user resolution that used
//! to be duplicated across `http/mod.rs`, `http/assignments.rs`, and
//! `http/skeleton/mod.rs`. Role-specific policies (assignments: admin or
//! lehrkraft only; skeleton/admin routes: admin-only) still get decided at
//! their call sites, but now share this one lookup instead of each
//! re-implementing header parsing + `session_user` calls.
//!
//! WP-0 extends `resolve_session_user` to accept `Authorization: Bearer <token>`
//! **or** `X-Manager-Token` — both resolve via the same `session_user` lookup.
//! Bearer is checked first; `X-Manager-Token` is the fallback.
//!
//! WP-1 adds the centralized `authorize()` function implementing the Principal × Action ×
//! Resource matrix from ADR #862.

// WP-1: Foundation authorize() module; wired into Quiz/Assignment endpunkte in WP-2a/2b.
#[cfg_attr(not(test), allow(dead_code))]
pub mod authorize;
#[cfg(test)]
mod tests_authorize;

// WP-1: Public API for HTTP/Socket handlers in WP-2a/2b; tested in tests_authorize.
#[cfg_attr(not(test), allow(unused_imports))]
pub use authorize::{
    authorize, Action, AssignmentAction, AuditAction, AuthContext, Decision, Principal, QuizAction,
    Resource, ResourceType, ResultsAction,
};

use axum::http::HeaderMap;

use crate::db::users::AuthUser;

fn manager_token(headers: &HeaderMap) -> &str {
    // WP-0: Bearer token first, then X-Manager-Token fallback.
    if let Some(auth_header) = headers.get("authorization") {
        if let Ok(auth_str) = auth_header.to_str() {
            if let Some(token) = auth_str.strip_prefix("Bearer ") {
                return token;
            }
        }
    }

    // Fallback to X-Manager-Token.
    headers
        .get("x-manager-token")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
}

/// Resolve session token (from `Authorization: Bearer` or `X-Manager-Token`) to its DB session user, if any.
/// Bearer token is checked first; `X-Manager-Token` is the fallback.
async fn resolve_session_user(
    headers: &HeaderMap,
    db_pool: &Option<sqlx::PgPool>,
) -> Option<AuthUser> {
    let token = manager_token(headers);
    if token.is_empty() {
        return None;
    }
    let pool = db_pool.as_ref()?;
    crate::db::users::session_user(pool, token)
        .await
        .ok()
        .flatten()
}

/// Admin-only check. Ported verbatim from the former
/// `http::authorize_admin_request` (http/mod.rs:124), which was already
/// functionally identical to the former `http::skeleton::authorize_manager`
/// (same DB lookup, same `role == "admin"` gate, just a different
/// handler-return convention).
pub async fn ensure_admin(headers: &HeaderMap, db_pool: &Option<sqlx::PgPool>) -> bool {
    resolve_session_user(headers, db_pool)
        .await
        .map(|u| u.role == "admin")
        .unwrap_or(false)
}

/// Resolves the session user itself for role checks that need more than a
/// bool — e.g. assignments' SEC-X2a admin-or-lehrkraft gate, which also logs
/// the denied role.
pub async fn ensure_manager_user(
    headers: &HeaderMap,
    db_pool: &Option<sqlx::PgPool>,
) -> Option<AuthUser> {
    resolve_session_user(headers, db_pool).await
}

/// Admin-only session user: resolves the authenticated session and verifies
/// `role == "admin"`. Fail-closed: returns `None` if token is invalid, missing,
/// or user role is not admin (WP-0).
pub async fn ensure_admin_user(
    headers: &HeaderMap,
    db_pool: &Option<sqlx::PgPool>,
) -> Option<AuthUser> {
    resolve_session_user(headers, db_pool)
        .await
        .filter(|u| u.role == "admin")
}
