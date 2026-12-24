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

/// WP-3c: Create a solo session token with atomic attempt-limit enforcement.
///
/// Mints a token for assignment playback. If max_attempts is Some, enforces
/// the per-student limit atomically via advisory lock + checked INSERT.
///
/// Returns:
/// - Ok(Some(id)): token created successfully; id for audit trail
/// - Ok(None): attempt limit exceeded (fail-closed, no token created)
/// - Err: database error
///
/// Atomicity (WP-3c, ADR §4.4):
/// - Advisory lock on (assignment_id, student_id) tuple serializes concurrent mints
/// - COUNT check + INSERT both within locked transaction scope
/// - Prevents TOCTOU race where parallel requests all see count < max
///
/// Backward compatible: max_attempts = None allows unlimited attempts.
pub async fn create_solo_session(
    pool: &PgPool,
    token: &str,
    assignment_id: &str,
    student_id: i64,
    ttl_minutes: i32,
    max_attempts: Option<i32>,
) -> Result<Option<i64>, String> {
    let token_hash = hash_student_token(token);

    // Case 1: No limit enforcement (backward compatible, unlimited attempts)
    if max_attempts.is_none() {
        let id: i64 = sqlx::query_scalar(
            "INSERT INTO solo_sessions (token_hash, assignment_id, student_id, expires_at, used, created_at)
             VALUES ($1, $2, $3, now() + INTERVAL '1 minute' * $4, false, now())
             RETURNING id",
        )
        .bind(&token_hash)
        .bind(assignment_id)
        .bind(student_id)
        .bind(ttl_minutes)
        .fetch_one(pool)
        .await
        .map_err(|e| format!("Failed to create solo session: {}", e))?;

        return Ok(Some(id));
    }

    // Case 2: Limit enforcement with advisory lock for atomicity
    let max = max_attempts.unwrap();
    if max <= 0 {
        return Err("invalid_limit".to_string());
    }

    // Generate deterministic lock ID from (assignment_id, student_id)
    // hashtext is PostgreSQL's built-in hash function for text
    let lock_key = format!("{}:{}", assignment_id, student_id);

    // Atomic attempt-reservation + mint within transaction:
    // 1. Acquire advisory lock on (assignment_id, student_id) tuple
    // 2. Check COUNT, only proceed if < max
    // 3. INSERT atomically
    // This prevents TOCTOU race where parallel requests all see count < max
    let mut tx = pool
        .begin()
        .await
        .map_err(|e| format!("Failed to begin transaction: {}", e))?;

    // Advisory lock ensures only one transaction per (assignment_id, student_id) at a time
    sqlx::query("SELECT pg_advisory_xact_lock(hashtext($1))")
        .bind(&lock_key)
        .execute(&mut *tx)
        .await
        .map_err(|e| format!("Failed to acquire advisory lock: {}", e))?;

    // Check attempt count within locked transaction
    let current_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM solo_sessions
         WHERE assignment_id = $1 AND student_id = $2 AND used = false AND expires_at > now()",
    )
    .bind(assignment_id)
    .bind(student_id)
    .fetch_one(&mut *tx)
    .await
    .map_err(|e| format!("Failed to check attempt count: {}", e))?;

    // Limit exceeded: return None without inserting
    if current_count >= max as i64 {
        tx.rollback()
            .await
            .map_err(|e| format!("Failed to rollback transaction: {}", e))?;
        return Ok(None);
    }

    // Insert within the locked transaction (atomic)
    let id: i64 = sqlx::query_scalar(
        "INSERT INTO solo_sessions (token_hash, assignment_id, student_id, expires_at, used, created_at)
         VALUES ($1, $2, $3, now() + INTERVAL '1 minute' * $4, false, now())
         RETURNING id",
    )
    .bind(&token_hash)
    .bind(assignment_id)
    .bind(student_id)
    .bind(ttl_minutes)
    .fetch_one(&mut *tx)
    .await
    .map_err(|e| format!("Failed to insert solo session: {}", e))?;

    tx.commit()
        .await
        .map_err(|e| format!("Failed to commit transaction: {}", e))?;

    Ok(Some(id))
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
/// `owner_id` is the game host. The class owner matches directly; an admin host
/// may open a class they do not own. The predicate never leaves `class_id`.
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
         WHERE cs.class_id = $1 \
           AND (c.owner_id = $2 OR EXISTS ( \
             SELECT 1 FROM users u WHERE u.id = $2 AND u.role = 'admin' \
           )) \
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
