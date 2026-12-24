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
    advisory_lock(&mut tx, &lock_key).await?;

    // Check attempt count within locked transaction. Submitted attempts (used)
    // count as well as open tokens, otherwise every submission would free a slot.
    let current_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM solo_sessions
         WHERE assignment_id = $1 AND student_id = $2 AND (used = true OR expires_at > now())",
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

/// Serializes transactions that share `key` until commit/rollback.
async fn advisory_lock(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    key: &str,
) -> Result<(), String> {
    sqlx::query("SELECT pg_advisory_xact_lock(hashtext($1))")
        .bind(key)
        .execute(&mut **tx)
        .await
        .map(|_| ())
        .map_err(|e| format!("Failed to acquire advisory lock: {}", e))
}

/// #471: true if `attempt_count` prior submissions already exhaust
/// `max_attempts` for this assignment. The submission under review would be
/// attempt number `attempt_count + 1`, so equality already means no
/// attempts are left (e.g. max_attempts=3, attempt_count=2 is the 3rd/last
/// allowed attempt and must still pass; attempt_count=3 is the 4th and must
/// be rejected).
fn attempt_limit_reached(attempt_count: i64, max_attempts: i64) -> bool {
    attempt_count >= max_attempts
}

/// One row for `solo_results`.
pub struct SoloResult<'a> {
    pub quiz_id: &'a str,
    /// Chosen by the player and shown in the public leaderboard, so it never
    /// carries the roster name behind a token.
    pub player_name: &'a str,
    pub score: i32,
    pub answered_at: chrono::DateTime<chrono::Utc>,
    pub assignment_id: Option<&'a str>,
}

#[derive(Debug, PartialEq, Eq)]
pub enum SoloSubmitOutcome {
    Stored,
    /// Token unknown, expired, already used or minted for another assignment
    /// (deliberately not distinguished: no oracle).
    InvalidToken,
    LimitReached,
}

/// Store a solo result. Token consumption, attempt limit and INSERT share one
/// transaction: a failed or rejected submission leaves the token usable.
///
/// - With a token: it must belong to `result.assignment_id`; `max_attempts`
///   counts the attempts of that student only. The result id
///   `{quiz_id}-s{solo_sessions.id}` ties the row to the verified student for
///   the teacher's view (see `handle_get_assignment_results`).
/// - Without a token (still allowed, #858): `max_attempts` counts every result
///   of the assignment.
///
/// Every submission to a limited assignment holds the assignment lock from
/// before the count until commit, so submissions with and without a token
/// cannot miss each other's result.
pub async fn store_solo_result(
    pool: &PgPool,
    result: &SoloResult<'_>,
    student_token: Option<&str>,
    max_attempts: Option<i64>,
) -> Result<SoloSubmitOutcome, String> {
    let mut tx = pool
        .begin()
        .await
        .map_err(|e| format!("Failed to begin transaction: {}", e))?;

    if let (Some(assignment_id), Some(_)) = (result.assignment_id, max_attempts) {
        advisory_lock(&mut tx, assignment_id).await?;
    }

    let mut session_id = None;
    let prior_attempts: i64 = if let Some(token) = student_token {
        let token_hash = hash_student_token(token);
        // A missing assignment_id binds NULL and never matches (fail-closed).
        let session: Option<(i64, i64)> = sqlx::query_as(
            "UPDATE solo_sessions
             SET used = true, consumed_at = now()
             WHERE token_hash = $1 AND assignment_id = $2 AND used = false AND expires_at > now()
             RETURNING id, student_id",
        )
        .bind(&token_hash)
        .bind(result.assignment_id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|e| format!("Failed to consume solo session: {}", e))?;

        let (Some((id, student_id)), Some(assignment_id)) = (session, result.assignment_id) else {
            return Ok(SoloSubmitOutcome::InvalidToken);
        };
        session_id = Some(id);

        if max_attempts.is_some() {
            // Same lock key as create_solo_session: serializes with token minting.
            advisory_lock(&mut tx, &format!("{}:{}", assignment_id, student_id)).await?;
            sqlx::query_scalar(
                "SELECT COUNT(*) FROM solo_sessions
                 WHERE assignment_id = $1 AND student_id = $2 AND used = true AND token_hash <> $3",
            )
            .bind(assignment_id)
            .bind(student_id)
            .bind(&token_hash)
            .fetch_one(&mut *tx)
            .await
            .map_err(|e| format!("Failed to count attempts: {}", e))?
        } else {
            0
        }
    } else if let (Some(assignment_id), Some(_)) = (result.assignment_id, max_attempts) {
        sqlx::query_scalar("SELECT COUNT(*) FROM solo_results WHERE assignment_id = $1")
            .bind(assignment_id)
            .fetch_one(&mut *tx)
            .await
            .map_err(|e| format!("Failed to count attempts: {}", e))?
    } else {
        0
    };

    if max_attempts.is_some_and(|max| attempt_limit_reached(prior_attempts, max)) {
        // Undoes the token consumption above.
        tx.rollback()
            .await
            .map_err(|e| format!("Failed to rollback transaction: {}", e))?;
        return Ok(SoloSubmitOutcome::LimitReached);
    }

    // "s" is no hex digit: a random id can never look like a session id.
    let result_id = match session_id {
        Some(id) => format!("{}-s{}", result.quiz_id, id),
        None => {
            let uuid = uuid::Uuid::new_v4().simple().to_string();
            format!("{}-{}", result.quiz_id, &uuid[..12])
        }
    };
    sqlx::query(
        "INSERT INTO solo_results (id, quiz_id, player_name, score, answered_at, assignment_id) \
         VALUES ($1, $2, $3, $4, $5, $6)",
    )
    .bind(result_id)
    .bind(result.quiz_id)
    .bind(result.player_name)
    .bind(result.score)
    .bind(result.answered_at)
    .bind(result.assignment_id)
    .execute(&mut *tx)
    .await
    .map_err(|e| format!("Failed to insert result: {}", e))?;

    tx.commit()
        .await
        .map_err(|e| format!("Failed to commit transaction: {}", e))?;

    Ok(SoloSubmitOutcome::Stored)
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
    fn attempt_limit_allows_submission_under_limit() {
        // max_attempts=3, 1 prior attempt -> this would be the 2nd, allowed.
        assert!(!attempt_limit_reached(1, 3));
    }

    #[test]
    fn attempt_limit_rejects_submission_over_limit() {
        // max_attempts=3, 3 prior attempts already used -> this would be the
        // 4th, rejected.
        assert!(attempt_limit_reached(3, 3));
    }

    #[test]
    fn attempt_limit_boundary_last_allowed_attempt_still_allowed() {
        // max_attempts=3, 2 prior attempts -> this would be the 3rd/last
        // allowed attempt, must still pass.
        assert!(!attempt_limit_reached(2, 3));
    }
}
