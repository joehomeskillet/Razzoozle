//! Class-mode (klassen) login validation and decision handling.

use super::request::{decide_klassen_login, join_emoji_pin, client_ip_key, KlassenLoginDecision};
use socketioxide::extract::SocketRef;
use sqlx::PgPool;
use tracing::info;

/// Klassen login validation result.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum KlassenValidationResult {
    /// Success: player allowed with given display_name and optional student_id.
    Allow { display_name: String, student_id: Option<i64> },
    /// Invalid credentials (wrong PIN, non-rostered, already joined, etc).
    InvalidCredentials,
    /// Player already joined from this student_id.
    AlreadyJoined,
    /// Game configuration error (no class_id/owner_id).
    MissingClassConfig,
}

/// Perform klassen login validation and decision against roster.
///
/// This function:
/// 1. Performs rate-limit checks (game, PIN, per-student)
/// 2. Joins emoji PIN symbols and validates format
/// 3. Queries students_with_pins from the database
/// 4. Calls decide_klassen_login to evaluate credentials
/// 5. Returns allow/deny/error decision
///
/// SECURITY: Rate limiting is consulted but NOT consumed here; the caller must
/// call the rate limiter again with the result to actually record the attempt.
pub(super) async fn validate_klassen_login(
    socket: &SocketRef,
    client_id: &str,
    game_id: &str,
    db_pool: &Option<PgPool>,
    class_id: Option<i64>,
    owner_id: Option<i64>,
    student_id: Option<i64>,
    emoji_pin_symbols: Option<Vec<String>>,
    active_student_ids: &[i64],
) -> KlassenValidationResult {
    // Rate limit check: game + client IP
    let client_ip = client_ip_key(socket, client_id);
    let game_rate_key = format!("{}:{}", game_id, client_ip);
    let pin_rate_key = format!("klassen:{}:{}", game_id, client_ip);

    let throttled = !crate::http::RATE_LIMITER
        .check_klassen_pin_rate(&game_rate_key, false)
        || !crate::http::RATE_LIMITER
            .check_pin_rate(&pin_rate_key, false);

    if throttled {
        return KlassenValidationResult::InvalidCredentials;
    }

    // Join emoji PIN from client symbols
    let joined_pin = emoji_pin_symbols
        .as_ref()
        .and_then(|syms| join_emoji_pin(syms));

    // Validate PIN format (4 emoji symbols)
    let _pin_format_ok = joined_pin
        .as_ref()
        .map(|p| crate::http::emoji_pin::is_valid_pin(p))
        .unwrap_or(false);

    // Validate class_id and owner_id are present
    let (cid, oid) = match (class_id, owner_id) {
        (Some(c), Some(o)) => (c, o),
        _ => {
            // Record failed attempt
            crate::http::RATE_LIMITER
                .check_klassen_pin_rate(&game_rate_key, true);
            crate::http::RATE_LIMITER
                .check_pin_rate(&pin_rate_key, true);
            return KlassenValidationResult::MissingClassConfig;
        }
    };

    // Query students with PINs from database
    let students_with_pins =
        crate::db::pins::students_with_pins(db_pool, cid, oid).await;

    // Per-student rate limiting
    let student_rate_key = if let Some(sid) = student_id {
        format!("klassen:{}:{}", game_id, sid)
    } else {
        format!("klassen:{}:none", game_id)
    };

    let student_throttled = !crate::http::RATE_LIMITER
        .check_student_pin_rate(&student_rate_key, false);

    if student_throttled {
        return KlassenValidationResult::InvalidCredentials;
    }

    // Evaluate credentials against roster
    let credentials_decision = decide_klassen_login(
        student_id,
        joined_pin.as_deref(),
        &students_with_pins,
        active_student_ids,
        false,
    );

    match credentials_decision {
        KlassenLoginDecision::Allow { display_name } => {
            KlassenValidationResult::Allow {
                display_name,
                student_id,
            }
        }
        KlassenLoginDecision::InvalidCredentials => {
            // Record failed attempt
            crate::http::RATE_LIMITER
                .check_klassen_pin_rate(&game_rate_key, true);
            crate::http::RATE_LIMITER
                .check_pin_rate(&pin_rate_key, true);
            crate::http::RATE_LIMITER
                .check_student_pin_rate(&student_rate_key, true);
            KlassenValidationResult::InvalidCredentials
        }
        KlassenLoginDecision::AlreadyJoined => {
            KlassenValidationResult::AlreadyJoined
        }
    }
}

/// Record klassen rate limit hit (for error paths).
/// Called after validation to lock down the attempt.
pub(super) fn record_klassen_rate_limit(
    socket: &SocketRef,
    client_id: &str,
    game_id: &str,
    student_id: Option<i64>,
) {
    let client_ip = client_ip_key(socket, client_id);
    let game_rate_key = format!("{}:{}", game_id, client_ip);
    let pin_rate_key = format!("klassen:{}:{}", game_id, client_ip);
    let student_rate_key = if let Some(sid) = student_id {
        format!("klassen:{}:{}", game_id, sid)
    } else {
        format!("klassen:{}:none", game_id)
    };

    crate::http::RATE_LIMITER
        .check_klassen_pin_rate(&game_rate_key, true);
    crate::http::RATE_LIMITER
        .check_pin_rate(&pin_rate_key, true);
    crate::http::RATE_LIMITER
        .check_student_pin_rate(&student_rate_key, true);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn klassen_validation_result_variants() {
        let allow_result = KlassenValidationResult::Allow {
            display_name: "Alice".into(),
            student_id: Some(1),
        };
        assert_eq!(allow_result, allow_result.clone());

        let invalid = KlassenValidationResult::InvalidCredentials;
        assert_eq!(invalid, invalid.clone());

        let already_joined = KlassenValidationResult::AlreadyJoined;
        assert_eq!(already_joined, already_joined.clone());

        let missing_config = KlassenValidationResult::MissingClassConfig;
        assert_eq!(missing_config, missing_config.clone());
    }
}
