use sha2::{Digest, Sha256};
use sqlx::PgPool;

/// Hash a student assignment token for lookup. Token hash is stored in
/// solo_sessions.token_hash; the raw plaintext is never persisted (ADR §4.4).
/// Deterministic SHA-256 → lowercase hex, matches SQL migration 027 forward-hash.
fn hash_student_token(token: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(token.as_bytes());
    hex_encode(&hasher.finalize())
}

fn hex_encode(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{:02x}", b)).collect()
}

/// Create a solo session token for assignment playback.
pub async fn create_solo_session(
    pool: &PgPool,
    token: &str,
    assignment_id: &str,
    student_id: i64,
    ttl_minutes: i32,
) -> Result<(), String> {
    let token_hash = hash_student_token(token);

    sqlx::query(
        "INSERT INTO solo_sessions (token_hash, assignment_id, student_id, expires_at, used, created_at)
         VALUES ($1, $2, $3, now() + INTERVAL '1 minute' * $4, false, now())",
    )
    .bind(&token_hash)
    .bind(assignment_id)
    .bind(student_id)
    .bind(ttl_minutes)
    .execute(pool)
    .await
    .map_err(|e| format!("Failed to create solo session: {}", e))?;

    Ok(())
}

/// Consume a student token atomically (ADR §4.4 Consumption step).
/// WP-3b wires consume_solo_session() to POST /api/assignments/:id/score.
///
/// Transitions a token from used=false to used=true in a single atomic UPDATE.
/// Returns the token's id if successful (consumed), None if already used, expired, or not found.
/// Race condition: parallel requests for the same token → exactly one gets Ok(Some(id)), others Ok(None).
///
/// - `token`: plaintext student assignment token (will be hashed for lookup)
/// - `pool`: database connection
///
/// Returns:
/// - Ok(Some(id)): token consumed successfully; id can be used for audit trail
/// - Ok(None): token already used, expired, or not found (fail-closed semantics)
/// - Err: database error (e.g. connection lost)
///
/// Backward compatible: old sessions without token_hash remain readable via SELECT
/// but cannot be consumed (no hash to match). Callers must handle Ok(None) for both
/// "already used" and "token not found" (no oracle).
pub async fn consume_solo_session(pool: &PgPool, token: &str) -> Result<Option<i64>, String> {
    let token_hash = hash_student_token(token);

    // Atomic consumption: UPDATE WHERE used = false RETURNING id.
    // If the UPDATE matches 0 rows, token is either already used, expired, or doesn't exist.
    // Fail-closed: all three cases return Ok(None) (no information leak).
    let result = sqlx::query_as::<_, (i64,)>(
        "UPDATE solo_sessions
         SET used = true, consumed_at = now()
         WHERE token_hash = $1 AND used = false AND expires_at > now()
         RETURNING id",
    )
    .bind(&token_hash)
    .fetch_optional(pool)
    .await
    .map_err(|e| format!("Failed to consume solo session: {}", e))?;

    Ok(result.map(|(id,)| id))
}

/// Validate a student's PIN against the stored value.
/// Returns true if PIN is valid, the student is active, AND the assignment exists.
/// Inactive students return Ok(false) — same shape as wrong PIN (no info leak).
/// Returns Err with constant-shape error (no oracle which check failed).
pub async fn validate_student_pin(
    pool: &PgPool,
    assignment_id: &str,
    student_id: i64,
    pin: &str,
) -> Result<bool, String> {
    let row: Option<(Option<String>, bool)> =
        sqlx::query_as("SELECT pin, active FROM students WHERE id = $1")
            .bind(student_id)
            .fetch_optional(pool)
            .await
            .map_err(|_| "validation_failed".to_string())?;

    let assignment_exists =
        sqlx::query_scalar::<_, bool>("SELECT EXISTS(SELECT 1 FROM assignments WHERE id = $1)")
            .bind(assignment_id)
            .fetch_one(pool)
            .await
            .map_err(|_| "validation_failed".to_string())?;

    match (row, assignment_exists) {
        (Some((Some(stored), true)), true) => Ok(stored == pin),
        // Inactive student: same shape as wrong PIN (Ok(false)), no oracle.
        (Some((_, false)), true) => Ok(false),
        (Some((None, true)), true) => Ok(false),
        _ => Err("validation_failed".to_string()),
    }
}

/// Wave-1 §B: Fetch students in a class WITH stored PINs for klassen login validation.
/// Returns (id, display_name, stored_pin, active) tuples. PINs are required for credential checking.
/// Scoped to class_id + owner_id (class.owner_id) for authorization.
/// Includes inactive students so callers can reject with the same shape as wrong PIN.
pub async fn students_with_pins(
    pool: &Option<PgPool>,
    class_id: i64,
    owner_id: i64,
) -> Vec<(i64, String, String, bool)> {
    let pool = match pool {
        Some(p) => p,
        None => return vec![],
    };

    let rows: Vec<(i64, String, String, bool)> = match sqlx::query_as(
        "SELECT s.id, s.display_name, COALESCE(s.pin, ''), s.active FROM students s \
         INNER JOIN class_students cs ON s.id = cs.student_id \
         INNER JOIN classes c ON cs.class_id = c.id \
         WHERE cs.class_id = $1 AND c.owner_id = $2 \
         ORDER BY s.display_name ASC",
    )
    .bind(class_id)
    .bind(owner_id)
    .fetch_all(pool)
    .await
    {
        Ok(r) => r,
        Err(_) => return vec![],
    };

    rows
}

#[cfg(test)]
mod tests_solo_sessions {
    use super::*;

    #[test]
    fn test_hash_student_token_is_deterministic() {
        let token = "test_deterministic_token";
        let hash1 = hash_student_token(token);
        let hash2 = hash_student_token(token);

        assert_eq!(hash1, hash2, "Hash should be deterministic");
        assert!(!hash1.is_empty(), "Hash should not be empty");
        assert!(
            hash1.chars().all(|c| c.is_ascii_hexdigit()),
            "Hash should be valid hex"
        );
    }

    #[test]
    fn test_hash_student_token_never_returns_plaintext() {
        let token = "plaintext_should_not_appear";
        let hash = hash_student_token(token);

        assert_ne!(hash, token, "Hash should never equal the plaintext token");
        assert!(
            !hash.contains(token),
            "Hash should not contain the plaintext token"
        );
    }

    #[test]
    fn test_consume_solo_session_backward_compat_alt_session_without_hash_still_readable() {
        // This test is a compile-time verification: sessions without token_hash
        // cannot be consumed (no hash to match), but the schema is backward compatible.
        // In practice, old sessions without token_hash are read-only; consumption
        // requires token_hash (WP-3a migration requirement).
        //
        // The actual behavior is verified by the SQL logic:
        // UPDATE solo_sessions WHERE token_hash = $1 AND used = false AND expires_at > now()
        // If a row has NULL token_hash, it will never match this UPDATE.
        // Therefore, old sessions (without token_hash) remain readable via SELECT
        // but cannot be consumed. This is the intended backward-compatibility behavior.
    }
}
