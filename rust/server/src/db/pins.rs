use sha2::{Digest, Sha256};
use sqlx::PgPool;

// Aliases shared with the teacher's result query.
pub(crate) const SOLO_RESULT_SESSION_MATCH: &str = "r.assignment_id = s.assignment_id AND (
    r.id = r.quiz_id || '-s' || s.id OR r.id ~ ('^run-[0-9a-f]{32}-s' || s.id || '$')
)";

/// Results stored before session ids went into the result id (`{quiz}-{12 hex}`).
/// Nothing says which student they belong to. New results never use this format.
const LEGACY_RESULT_ID: &str = "r.id ~ '-[0-9a-f]{12}$'";

pub(crate) const STUDENT_IN_ASSIGNMENT_SCOPE: &str = "(st.owner_id = a.owner_id OR EXISTS (
    SELECT 1 FROM class_students cs JOIN classes c ON c.id = cs.class_id
    WHERE cs.student_id = st.id AND c.owner_id = a.owner_id
))";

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
/// - Ok(None): attempt limit exceeded or student outside the assignment roster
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

    if max_attempts.is_some_and(|max| max <= 0) {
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

    if let Some(max) = max_attempts {
        advisory_lock(&mut tx, &lock_key).await?;
        let current_count =
            count_student_attempts(&mut tx, assignment_id, student_id, true).await?;
        if current_count >= i64::from(max) {
            return Ok(None);
        }
    }

    // Recheck roster membership at INSERT, even if it changed after PIN validation.
    let id = sqlx::query_scalar(&format!(
        "INSERT INTO solo_sessions (token_hash, assignment_id, student_id, expires_at, used, created_at)
         SELECT $1, a.id, st.id, now() + INTERVAL '1 minute' * $4, false, now()
         FROM students st JOIN assignments a ON a.id = $2
         WHERE st.id = $3 AND st.active AND {STUDENT_IN_ASSIGNMENT_SCOPE}
         RETURNING id"
    ))
    .bind(&token_hash)
    .bind(assignment_id)
    .bind(student_id)
    .bind(ttl_minutes)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| format!("Failed to insert solo session: {}", e))?;

    tx.commit()
        .await
        .map_err(|e| format!("Failed to commit transaction: {}", e))?;

    Ok(id)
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

/// Counts the results that name a session of this student. An assignment with
/// legacy results keeps the rule they were stored under: every result of the
/// assignment counts, whoever handed it in.
/// Only minting reserves slots for unused, unexpired tokens.
async fn count_student_attempts(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    assignment_id: &str,
    student_id: i64,
    reserve_open_tokens: bool,
) -> Result<i64, String> {
    sqlx::query_scalar(&format!(
        "SELECT COUNT(*) FILTER (WHERE $3 AND open)
              + CASE WHEN EXISTS (SELECT 1 FROM solo_results r
                                  WHERE r.assignment_id = $1 AND {LEGACY_RESULT_ID})
                     THEN (SELECT COUNT(*) FROM solo_results r WHERE r.assignment_id = $1)
                     ELSE COUNT(*) FILTER (WHERE linked) END
         FROM (SELECT NOT s.used AND s.expires_at > now() AS open,
                      EXISTS (SELECT 1 FROM solo_results r
                              WHERE {SOLO_RESULT_SESSION_MATCH}) AS linked
               FROM solo_sessions s
               WHERE s.assignment_id = $1 AND s.student_id = $2) sessions"
    ))
    .bind(assignment_id)
    .bind(student_id)
    .bind(reserve_open_tokens)
    .fetch_one(&mut **tx)
    .await
    .map_err(|e| format!("Failed to count attempts: {}", e))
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
    pub submission_id: Option<uuid::Uuid>,
}

#[derive(Debug, PartialEq, Eq)]
pub enum SoloSubmitOutcome {
    Stored,
    /// Token unknown, expired, already used or minted for another assignment
    /// (deliberately not distinguished: no oracle).
    InvalidToken,
    LimitReached,
    DeadlinePassed,
    SubmissionConflict,
}

/// The session behind a token as (id, student, still usable). None if the token
/// is unknown or minted for another assignment.
async fn load_solo_session(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    token: &str,
    assignment_id: Option<&str>,
) -> Result<Option<(i64, i64, bool)>, String> {
    // A missing assignment_id binds NULL and never matches (fail-closed).
    sqlx::query_as(
        "SELECT id, student_id, NOT used AND expires_at > now()
         FROM solo_sessions WHERE token_hash = $1 AND assignment_id = $2 FOR UPDATE",
    )
    .bind(hash_student_token(token))
    .bind(assignment_id)
    .fetch_optional(&mut **tx)
    .await
    .map_err(|e| format!("Failed to load solo session: {}", e))
}

fn submission_result_id(submission_id: uuid::Uuid, session_id: Option<i64>) -> String {
    let run = submission_id.simple();
    session_id.map_or_else(|| format!("run-{run}"), |id| format!("run-{run}-s{id}"))
}

/// Looks up an earlier delivery of the same submission and waits for one still
/// in flight. Some(false): the id belongs to another quiz or assignment.
async fn prior_submission_in_scope(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    result_id: &str,
    quiz_id: &str,
    assignment_id: Option<&str>,
) -> Result<Option<bool>, String> {
    advisory_lock(tx, &format!("solo-result:{result_id}")).await?;
    sqlx::query_scalar(
        "SELECT quiz_id IS NOT DISTINCT FROM $2 AND assignment_id IS NOT DISTINCT FROM $3
         FROM solo_results WHERE id = $1",
    )
    .bind(result_id)
    .bind(quiz_id)
    .bind(assignment_id)
    .fetch_optional(&mut **tx)
    .await
    .map_err(|e| format!("Failed to find prior submission: {}", e))
}

/// True if this submission is already stored for the same quiz, assignment and
/// token. Lets a retry succeed although the quiz was edited in the meantime.
pub async fn solo_submission_is_stored(
    pool: &PgPool,
    quiz_id: &str,
    assignment_id: Option<&str>,
    submission_id: uuid::Uuid,
    student_token: Option<&str>,
) -> Result<bool, String> {
    let mut tx = pool
        .begin()
        .await
        .map_err(|e| format!("Failed to begin transaction: {}", e))?;
    let session_id = match student_token {
        Some(token) => match load_solo_session(&mut tx, token, assignment_id).await? {
            Some((id, _, _)) => Some(id),
            None => return Ok(false),
        },
        None => None,
    };
    let result_id = submission_result_id(submission_id, session_id);
    let prior = prior_submission_in_scope(&mut tx, &result_id, quiz_id, assignment_id).await?;
    Ok(prior == Some(true))
}

/// Store a solo result. Token consumption, attempt limit and INSERT share one
/// transaction: a failed or rejected submission leaves the token usable.
///
/// - With a token: it must belong to `result.assignment_id`; `max_attempts`
///   counts the attempts of that student only, except for assignments with
///   legacy results (see `count_student_attempts`). The result id
///   suffix `-s{solo_sessions.id}` ties the row to the verified student for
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
    past_deadline: bool,
) -> Result<SoloSubmitOutcome, String> {
    let mut tx = pool
        .begin()
        .await
        .map_err(|e| format!("Failed to begin transaction: {}", e))?;

    if let (Some(assignment_id), Some(_)) = (result.assignment_id, max_attempts) {
        advisory_lock(&mut tx, assignment_id).await?;
    }

    let session = if let Some(token) = student_token {
        let Some(session) = load_solo_session(&mut tx, token, result.assignment_id).await? else {
            return Ok(SoloSubmitOutcome::InvalidToken);
        };
        Some(session)
    } else {
        None
    };

    let result_id = match (result.submission_id, session) {
        (Some(id), session) => submission_result_id(id, session.map(|(id, _, _)| id)),
        (None, Some((id, _, _))) => format!("{}-s{id}", result.quiz_id),
        (None, None) => submission_result_id(uuid::Uuid::new_v4(), None),
    };

    if result.submission_id.is_some() {
        // A retry must see the committed result before checking deadline or limits.
        let prior =
            prior_submission_in_scope(&mut tx, &result_id, result.quiz_id, result.assignment_id)
                .await?;
        if let Some(same_scope) = prior {
            return Ok(if same_scope {
                SoloSubmitOutcome::Stored
            } else {
                SoloSubmitOutcome::SubmissionConflict
            });
        }
    }

    if past_deadline {
        return Ok(SoloSubmitOutcome::DeadlinePassed);
    }
    if session.is_some_and(|(_, _, usable)| !usable) {
        return Ok(SoloSubmitOutcome::InvalidToken);
    }

    let prior_attempts = match (result.assignment_id, max_attempts, session) {
        (Some(assignment_id), Some(_), Some((_, student_id, _))) => {
            // Same lock key as create_solo_session: serializes with token minting.
            advisory_lock(&mut tx, &format!("{}:{}", assignment_id, student_id)).await?;
            count_student_attempts(&mut tx, assignment_id, student_id, false).await?
        }
        (Some(assignment_id), Some(_), None) => {
            sqlx::query_scalar("SELECT COUNT(*) FROM solo_results WHERE assignment_id = $1")
                .bind(assignment_id)
                .fetch_one(&mut *tx)
                .await
                .map_err(|e| format!("Failed to count attempts: {}", e))?
        }
        _ => 0,
    };

    if max_attempts.is_some_and(|max| attempt_limit_reached(prior_attempts, max)) {
        return Ok(SoloSubmitOutcome::LimitReached);
    }

    if let Some((id, _, _)) = session {
        sqlx::query("UPDATE solo_sessions SET used = true, consumed_at = now() WHERE id = $1")
            .bind(id)
            .execute(&mut *tx)
            .await
            .map_err(|e| format!("Failed to consume solo session: {}", e))?;
    }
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
/// Requires an active student in the assignment owner's roster.
/// Inactive students return Ok(false) — same shape as wrong PIN (no info leak).
/// Returns Err with constant-shape error (no oracle which check failed).
pub async fn validate_student_pin(
    pool: &PgPool,
    assignment_id: &str,
    student_id: i64,
    pin: &str,
) -> Result<bool, String> {
    let stored: Option<Option<String>> = sqlx::query_scalar(&format!(
        "SELECT st.pin FROM students st JOIN assignments a ON a.id = $1
         WHERE st.id = $2 AND st.active AND {STUDENT_IN_ASSIGNMENT_SCOPE}"
    ))
    .bind(assignment_id)
    .bind(student_id)
    .fetch_optional(pool)
    .await
    .map_err(|_| "validation_failed".to_string())?;

    Ok(stored.flatten().as_deref() == Some(pin))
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
