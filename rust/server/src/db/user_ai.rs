//! User external AI credentials: encrypted at rest via pgcrypto, user-scoped.
//!
//! Each user (role=user/admin) can set their own external AI provider key, which is
//! encrypted at rest with pgp_sym_encrypt and stored in user_ai_keys. The encryption
//! passphrase comes from AI_KEY_ENCRYPTION_KEY or AI_KEY_ENCRYPTION_KEY_FILE — if unset,
//! all operations fail loudly.

use crate::config::{resolve_secret, SecretError};
use sqlx::{PgExecutor, PgPool};
use std::collections::BTreeMap;

pub type UserKeyStatus = BTreeMap<String, bool>;
pub const USER_KEY_OPERATION_FAILED: &str = "errors:ai.userKeyOperationFailed";

/// Get the encryption passphrase from AI_KEY_ENCRYPTION_KEY or its *_FILE variant.
/// Returns Err if unset, empty or unreadable — fail loud, never store unencrypted.
pub(crate) fn get_encryption_key() -> Result<String, &'static str> {
    validate_encryption_key(resolve_secret("AI_KEY_ENCRYPTION_KEY"))
}

fn validate_encryption_key(
    value: Result<Option<String>, SecretError>,
) -> Result<String, &'static str> {
    match value {
        Ok(Some(key)) if !key.trim().is_empty() => return Ok(key),
        Ok(_) => {}
        Err(error) => tracing::error!(%error, "AI_KEY_ENCRYPTION_KEY cannot be resolved"),
    }
    Err("errors:ai.userKeysUnavailable")
}

fn database_error(error: sqlx::Error) -> &'static str {
    tracing::error!(%error, "User AI key database operation failed");
    USER_KEY_OPERATION_FAILED
}

/// Set or update a user's API key for a provider.
/// Encrypts the plaintext key using pgp_sym_encrypt with the instance passphrase.
/// Returns the key status from the same transaction.
pub async fn set_user_ai_key(
    pool: &PgPool,
    user_id: i64,
    provider_id: &str,
    key_plain: &str,
    passphrase: &str,
) -> Result<UserKeyStatus, &'static str> {
    let mut transaction = pool.begin().await.map_err(database_error)?;

    sqlx::query(
        "INSERT INTO user_ai_keys (user_id, provider_id, key_encrypted, updated_at) \
         VALUES ($1, $2, pgp_sym_encrypt($3, $4), now()) \
         ON CONFLICT (user_id, provider_id) \
         DO UPDATE SET key_encrypted = pgp_sym_encrypt($3, $4), updated_at = now()",
    )
    .bind(user_id)
    .bind(provider_id)
    .bind(key_plain)
    .bind(passphrase)
    .execute(&mut *transaction)
    .await
    .map_err(database_error)?;

    let status = list_user_ai_key_status(&mut *transaction, user_id).await?;
    transaction.commit().await.map_err(database_error)?;
    Ok(status)
}

/// Get a user's decrypted API key for a provider.
/// Returns None if the user has no key set for that provider.
/// Returns Err if the passphrase is unset.
pub async fn get_user_ai_key(
    pool: &PgPool,
    user_id: i64,
    provider_id: &str,
) -> Result<Option<String>, String> {
    let passphrase = get_encryption_key()?;

    let result = sqlx::query_as::<_, (String,)>(
        "SELECT pgp_sym_decrypt(key_encrypted, $3) \
         FROM user_ai_keys \
         WHERE user_id = $1 AND provider_id = $2",
    )
    .bind(user_id)
    .bind(provider_id)
    .bind(&passphrase)
    .fetch_optional(pool)
    .await
    .map_err(|e| e.to_string())?;

    Ok(result.map(|(key,)| key))
}

/// List all providers for which a user has configured a key.
pub async fn list_user_ai_key_status<'e>(
    executor: impl PgExecutor<'e>,
    user_id: i64,
) -> Result<UserKeyStatus, &'static str> {
    let result =
        sqlx::query_as::<_, (String,)>("SELECT provider_id FROM user_ai_keys WHERE user_id = $1")
            .bind(user_id)
            .fetch_all(executor)
            .await
            .map_err(database_error)?;

    Ok(result
        .into_iter()
        .map(|(provider_id,)| (provider_id, true))
        .collect())
}

/// Delete a user's API key for a provider and return the status from that transaction.
pub async fn delete_user_ai_key(
    pool: &PgPool,
    user_id: i64,
    provider_id: &str,
) -> Result<UserKeyStatus, &'static str> {
    let mut transaction = pool.begin().await.map_err(database_error)?;

    sqlx::query("DELETE FROM user_ai_keys WHERE user_id = $1 AND provider_id = $2")
        .bind(user_id)
        .bind(provider_id)
        .execute(&mut *transaction)
        .await
        .map_err(database_error)?;

    let status = list_user_ai_key_status(&mut *transaction, user_id).await?;
    transaction.commit().await.map_err(database_error)?;
    Ok(status)
}

#[cfg(test)]
mod tests {
    use super::*;

    // The only test that touches these variables.
    #[test]
    fn encryption_key_is_read_from_the_secret_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("ai_key_encryption_key");
        std::fs::write(&path, "key-from-the-secret-file\n").unwrap();

        std::env::remove_var("AI_KEY_ENCRYPTION_KEY");
        std::env::set_var("AI_KEY_ENCRYPTION_KEY_FILE", &path);
        let from_file = get_encryption_key();
        std::env::set_var("AI_KEY_ENCRYPTION_KEY", "key-from-the-environment");
        let from_both = get_encryption_key();
        std::env::remove_var("AI_KEY_ENCRYPTION_KEY_FILE");
        let from_env = get_encryption_key();
        std::env::remove_var("AI_KEY_ENCRYPTION_KEY");

        assert_eq!(from_file.as_deref(), Ok("key-from-the-secret-file"));
        assert_eq!(from_both, Err("errors:ai.userKeysUnavailable"));
        assert_eq!(from_env.as_deref(), Ok("key-from-the-environment"));
    }

    #[test]
    fn missing_or_empty_encryption_key_returns_localization_key() {
        for value in [Ok(None), Ok(Some(String::new())), Ok(Some("  ".into()))] {
            assert_eq!(
                validate_encryption_key(value),
                Err("errors:ai.userKeysUnavailable")
            );
        }
    }
}
