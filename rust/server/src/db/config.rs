use crate::config::{resolve_secret, SecretError};
use crate::socket::manager::plugins::is_generic_safe_id;
use crate::socket::manager::theme::decode_base64;
use sqlx::postgres::{PgConnectOptions, PgPoolOptions};
use sqlx::PgPool;
use std::fs;
use std::path::Path;
use std::sync::{Arc, Weak};
use std::time::{Duration, Instant};
use tokio::sync::Mutex;

/// How long a request waits for a connection. A login needs two reads and the
/// client gives up after 8 s.
const ACQUIRE_TIMEOUT: Duration = Duration::from_secs(3);
/// How long a start waits for a database that is still coming up.
const STARTUP_TIMEOUT: Duration = Duration::from_secs(30);

pub async fn create_pool() -> Option<PgPool> {
    let required = std::env::var("REQUIRE_DATABASE").as_deref() == Ok("1");
    let url = match resolve_secret("DATABASE_URL") {
        Err(SecretError::Conflict(v)) => {
            panic!("Configuration error: {} and {}_FILE both set", v, v);
        }
        Ok(url) if required && url.as_deref().unwrap_or("").trim().is_empty() => {
            panic!("Configuration error: REQUIRE_DATABASE=1 but DATABASE_URL is missing or empty");
        }
        Err(e) if required => {
            panic!(
                "Configuration error: REQUIRE_DATABASE=1 but DATABASE_URL cannot be resolved: {}",
                e
            );
        }
        Ok(url) => url?,
        Err(e) => {
            eprintln!("Warning resolving DATABASE_URL: {}", e);
            return None;
        }
    };
    Some(
        connect_pool(&url)
            .await
            .expect("Failed to connect to DATABASE_URL"),
    )
}

/// The pool gives up after `ACQUIRE_TIMEOUT` on its first connection too, so a
/// start repeats that until `STARTUP_TIMEOUT`. Other errors end it at once.
async fn connect_pool(url: &str) -> Result<PgPool, sqlx::Error> {
    let deadline = Instant::now() + STARTUP_TIMEOUT;
    loop {
        let pool = PgPoolOptions::new()
            .max_connections(25)
            .acquire_timeout(ACQUIRE_TIMEOUT)
            .connect(url)
            .await;
        match pool {
            Err(sqlx::Error::PoolTimedOut) if Instant::now() < deadline => {}
            result => return result,
        }
    }
}

pub async fn get_manager_password(pool: &Option<PgPool>) -> Option<String> {
    let pool = match pool {
        Some(p) => p,
        None => return None,
    };

    let row: Option<(Option<String>,)> =
        sqlx::query_as("SELECT manager_password FROM games_config WHERE id = 1")
            .fetch_optional(pool)
            .await
            .ok()?;

    row.and_then(|(pw,)| pw)
}

/// Load achievements configuration from the database.
/// Returns a vector of serde_json objects with achievement config shape.
/// Returns empty vec if pool is None or DB query fails.
/// tier is injected from the registry (not stored in DB).
pub async fn get_achievements(pool: &Option<PgPool>) -> Vec<serde_json::Value> {
    let pool = match pool {
        Some(p) => p,
        None => return Vec::new(),
    };

    let rows: Vec<(String, Option<bool>, Option<String>, Option<String>, Option<i32>, Option<i32>)> =
        match sqlx::query_as(
            "SELECT id, enabled, name, description, threshold, bonus FROM achievements_config ORDER BY id"
        )
        .fetch_all(pool)
        .await
        {
            Ok(rows) => rows,
            Err(e) => {
                eprintln!("Failed to fetch achievements_config from database: {}", e);
                return Vec::new();
            }
        };

    // Load the registry once to inject tier from the engine (static property, not in DB)
    let registry = razzoozle_engine::achievements::default_config();

    let result = rows
        .into_iter()
        .map(|(id, enabled, name, description, threshold, bonus)| {
            let mut obj = serde_json::json!({"id": id});
            if let Some(e) = enabled {
                obj["enabled"] = serde_json::json!(e);
            }
            if let Some(n) = name {
                obj["name"] = serde_json::json!(n);
            }
            if let Some(d) = description {
                obj["description"] = serde_json::json!(d);
            }
            if let Some(t) = threshold {
                obj["threshold"] = serde_json::json!(t);
            }
            if let Some(b) = bonus {
                obj["bonus"] = serde_json::json!(b);
            }
            // tier is not in DB — inject from registry
            if let Some(m) = registry.get(&id) {
                obj["tier"] = serde_json::json!(m.tier.clone());
            }
            obj
        })
        .collect();

    result
}

/// Get plugins for hydration (id, files map) from Postgres.
/// Returns empty vec if pool is None or DB query fails.
async fn get_plugins_for_hydrate(
    pool: &Option<PgPool>,
) -> Vec<(String, Option<serde_json::Value>)> {
    let pool = match pool {
        Some(p) => p,
        None => return Vec::new(),
    };

    let rows: Vec<(String, Option<serde_json::Value>)> = match sqlx::query_as(
        "SELECT id, files FROM installed_plugins WHERE files IS NOT NULL ORDER BY id",
    )
    .fetch_all(pool)
    .await
    {
        Ok(rows) => rows,
        Err(e) => {
            eprintln!(
                "Failed to fetch installed_plugins for hydration from database: {}",
                e
            );
            return Vec::new();
        }
    };

    rows
}

/// Boot-hydrate plugins from Postgres to disk.
/// Mirrors Node's hydratePluginsFromPg semantics:
/// - Reads installed_plugins from PG (id, files jsonb)
/// - Writes plugin files to config/plugins/<id>/ (only if missing, idempotent)
/// - Empty-guard: if PG has 0 plugins, do nothing
/// - Path traversal safety: validates relative paths before writing
/// Non-fatal: logs errors but doesn't panic.
pub async fn hydrate_plugins_from_pg(pool: &Option<sqlx::PgPool>, config_base: &str) {
    let all_plugins = get_plugins_for_hydrate(pool).await;

    // Empty-guard: if PG has 0 plugins, do nothing (never nuke existing plugin dirs)
    if all_plugins.is_empty() {
        return;
    }

    let plugins_root = format!("{}/plugins", config_base);

    // Ensure plugins root directory exists
    if let Err(e) = fs::create_dir_all(&plugins_root) {
        eprintln!(
            "Failed to create plugins directory '{}': {}",
            plugins_root, e
        );
        return;
    }

    let mut total_plugins = 0;
    let mut total_files = 0;

    // For each plugin, restore files to disk
    for (plugin_id, files_opt) in all_plugins {
        total_plugins += 1;

        let files_map = match files_opt {
            Some(files_val) => {
                if !files_val.is_object() {
                    eprintln!(
                        "plugins-pg hydrate: skipping plugin {} — files is not a JSON object",
                        plugin_id
                    );
                    continue;
                }
                files_val
            }
            None => {
                // Plugin has no files (shouldn't happen due to WHERE files IS NOT NULL, but be safe)
                continue;
            }
        };

        // Sanitize plugin_id to prevent directory traversal
        if !is_generic_safe_id(&plugin_id) {
            eprintln!(
                "plugins-pg hydrate: skipping plugin with unsafe id: {}",
                plugin_id
            );
            continue;
        }

        let plugin_dir = format!("{}/{}", plugins_root, plugin_id);

        // Ensure plugin directory exists
        if let Err(e) = fs::create_dir_all(&plugin_dir) {
            eprintln!("Failed to create plugin directory '{}': {}", plugin_dir, e);
            continue;
        }

        // Restore each file from base64
        if let Some(obj) = files_map.as_object() {
            for (relpath, base64_val) in obj {
                // Guard against traversal attacks (match Node's exact checks)
                if relpath.starts_with("/")
                    || relpath.starts_with("\\")
                    || relpath.contains("..")
                    || relpath.contains("\0")
                {
                    eprintln!(
                        "plugins-pg hydrate: skipping unsafe relpath in plugin {}: {}",
                        plugin_id, relpath
                    );
                    continue;
                }

                let file_path = format!("{}/{}", plugin_dir, relpath);

                // Only write if missing (idempotent, preserves any on-disk changes)
                if Path::new(&file_path).exists() {
                    continue;
                }

                let base64_str = match base64_val.as_str() {
                    Some(s) => s,
                    None => {
                        eprintln!(
                            "plugins-pg hydrate: skipping file {} in plugin {} — value is not a string",
                            relpath, plugin_id
                        );
                        continue;
                    }
                };

                // Ensure parent directory exists
                if let Some(parent) = Path::new(&file_path).parent() {
                    if let Err(e) = fs::create_dir_all(parent) {
                        eprintln!(
                            "Failed to create parent directory for '{}': {}",
                            file_path, e
                        );
                        continue;
                    }
                }

                // Decode base64 and write
                match decode_base64(base64_str) {
                    Ok(bytes) => match fs::write(&file_path, &bytes) {
                        Ok(_) => total_files += 1,
                        Err(e) => {
                            eprintln!(
                                "plugins-pg hydrate: failed to write file {} in plugin {}: {}",
                                relpath, plugin_id, e
                            );
                        }
                    },
                    Err(e) => {
                        eprintln!(
                            "plugins-pg hydrate: failed to decode base64 for file {} in plugin {}: {}",
                            relpath, plugin_id, e
                        );
                    }
                }
            }
        }
    }

    eprintln!(
        "plugins-pg hydrate: {} plugins, {} files written",
        total_plugins, total_files
    );
}

/// Load game configuration from the database.
/// Returns (team_mode, low_latency_enabled, join_locked, randomize_answers, scoring_mode,
/// low_latency_config, klassen_enabled, end_screen_modes, experience_modes_enabled,
/// flower_battle_target_level, flower_battle_powerups_enabled, flower_battle_acid_rain_enabled,
/// flower_battle_powerup_threshold).
/// low_latency_config is the full jsonb object that should be merged with low_latency_enabled into lowLatencyMode.
/// Returns Nones if pool is None or DB query fails.
pub async fn get_game_config(
    pool: &Option<PgPool>,
) -> (
    Option<bool>,
    Option<bool>,
    Option<bool>,
    Option<bool>,
    Option<String>,
    Option<serde_json::Value>,
    Option<bool>,
    Option<String>,
    Option<String>,
    Option<i32>,
    Option<bool>,
    Option<bool>,
    Option<i32>,
) {
    let pool = match pool {
        Some(p) => p,
        None => {
            return (
                None, None, None, None, None, None, None, None, None, None, None, None, None,
            )
        }
    };

    let row: Option<(
        Option<bool>,
        Option<bool>,
        Option<bool>,
        Option<bool>,
        Option<String>,
        Option<serde_json::Value>,
        Option<bool>,
        Option<String>,
        Option<String>,
        Option<i32>,
        Option<bool>,
        Option<bool>,
        Option<i32>,
    )> = sqlx::query_as(
        "SELECT team_mode, low_latency_enabled, join_locked, randomize_answers, scoring_mode, \
         low_latency_config, klassen_enabled, end_screen_modes, experience_modes_enabled, \
         flower_battle_target_level, flower_battle_powerups_enabled, \
         flower_battle_acid_rain_enabled, flower_battle_powerup_threshold \
         FROM games_config WHERE id = 1",
    )
    .fetch_optional(pool)
    .await
    .ok()
    .flatten();

    row.unwrap_or((
        None, None, None, None, None, None, None, None, None, None, None, None, None,
    ))
}

struct CachedJoinLock {
    // Pool clones share these options. A replacement pool must read its own lock.
    pool: Weak<PgConnectOptions>,
    expires: tokio::time::Instant,
    locked: bool,
}

static JOIN_LOCK: Mutex<Option<CachedJoinLock>> = Mutex::const_new(None);
const JOIN_LOCK_TTL: Duration = Duration::from_secs(2);
const JOIN_LOCK_READ_TIMEOUT: Duration = Duration::from_secs(1);

/// Whether the lobby is closed for new players. Unlike `get_game_config` this
/// reports a failed read, so a database error cannot pass as an open lobby.
pub async fn get_join_locked(pool: &Option<PgPool>) -> Result<bool, sqlx::Error> {
    get_join_locked_by(pool, None).await
}

/// [`get_join_locked`] for a caller that stops waiting at `until`. The query has
/// to know, or a stalled connection goes back into the pool unfinished.
pub async fn get_join_locked_by(
    pool: &Option<PgPool>,
    until: Option<tokio::time::Instant>,
) -> Result<bool, sqlx::Error> {
    let Some(pool) = pool else {
        return Ok(false);
    };
    // Keep the mutex across the read so simultaneous logins share one query,
    // but cap the read so one stalled connection cannot exhaust others' login budget.
    let mut cache = JOIN_LOCK.lock().await;
    let key = Arc::downgrade(&pool.connect_options());
    if let Some(entry) = cache.as_ref() {
        if entry.pool.ptr_eq(&key) && tokio::time::Instant::now() < entry.expires {
            return Ok(entry.locked);
        }
    }
    let mut deadline = tokio::time::Instant::now() + JOIN_LOCK_READ_TIMEOUT;
    if let Some(until) = until {
        deadline = deadline.min(until);
    }
    let mut conn = tokio::time::timeout_at(deadline, pool.acquire())
        .await
        .map_err(|_| sqlx::Error::PoolTimedOut)??;
    let query = sqlx::query_scalar("SELECT join_locked FROM games_config WHERE id = 1")
        .fetch_optional(&mut *conn);
    let row: Option<Option<bool>> = match tokio::time::timeout_at(deadline, query).await {
        Ok(result) => result?,
        Err(_) => {
            // Release the pool slot and drop the socket without waiting for a ping.
            drop(conn.detach());
            return Err(sqlx::Error::PoolTimedOut);
        }
    };
    let locked = row.flatten().unwrap_or(false);
    *cache = Some(CachedJoinLock {
        pool: key,
        expires: tokio::time::Instant::now() + JOIN_LOCK_TTL,
        locked,
    });
    Ok(locked)
}

/// Update game config with a partial patch. Deep-merges into existing row.
/// Fields: team_mode, low_latency_enabled, join_locked, randomize_answers, scoring_mode,
/// managerPassword, lowLatencyMode, klassenEnabled, endScreenModes, experienceModesEnabled.
/// Only updates fields that are present in the patch; omitted fields are left unchanged.
/// Always bumps version = version + 1 and updated_at = now().
pub async fn update_game_config(
    pool: &Option<PgPool>,
    patch: &serde_json::Value,
) -> Result<(), String> {
    let pool = match pool {
        Some(p) => p,
        None => return Err("no database configured".to_string()),
    };

    // Extract optional fields from the patch
    let team_mode = patch.get("teamMode").and_then(|v| v.as_bool());
    let low_latency_enabled = patch.get("lowLatencyEnabled").and_then(|v| v.as_bool());
    let join_locked = patch.get("joinLocked").and_then(|v| v.as_bool());
    let randomize_answers = patch.get("randomizeAnswers").and_then(|v| v.as_bool());
    let scoring_mode = patch.get("scoringMode").and_then(|v| v.as_str());
    let manager_password = patch.get("managerPassword").and_then(|v| v.as_str());
    let klassen_enabled = patch.get("klassenEnabled").and_then(|v| v.as_bool());
    let end_screen_modes = patch.get("endScreenModes").and_then(|v| v.as_str());
    let experience_modes_enabled = patch.get("experienceModesEnabled").and_then(|v| v.as_str());
    let low_latency_mode =
        patch.get("lowLatencyMode").and_then(
            |v| {
                if v.is_object() {
                    Some(v.clone())
                } else {
                    None
                }
            },
        );
    let flower_battle_target_level = patch
        .get("flowerBattleTargetLevel")
        .and_then(|v| v.as_i64())
        .map(|v| v as i32);
    let flower_battle_powerups_enabled = patch
        .get("flowerBattlePowerupsEnabled")
        .and_then(|v| v.as_bool());
    let flower_battle_acid_rain_enabled = patch
        .get("flowerBattleAcidRainEnabled")
        .and_then(|v| v.as_bool());
    let flower_battle_powerup_threshold = patch
        .get("flowerBattlePowerupThreshold")
        .and_then(|v| v.as_i64())
        .map(|v| v as i32);

    // Build the UPDATE statement dynamically — only touch fields that are present
    let mut query_str = "UPDATE games_config SET ".to_string();
    let mut updates = Vec::new();
    let mut idx = 1;

    if team_mode.is_some() {
        updates.push(format!("team_mode = ${}", idx));
        idx += 1;
    }
    if low_latency_enabled.is_some() {
        updates.push(format!("low_latency_enabled = ${}", idx));
        idx += 1;
    }
    if join_locked.is_some() {
        updates.push(format!("join_locked = ${}", idx));
        idx += 1;
    }
    if randomize_answers.is_some() {
        updates.push(format!("randomize_answers = ${}", idx));
        idx += 1;
    }
    if scoring_mode.is_some() {
        updates.push(format!("scoring_mode = ${}", idx));
        idx += 1;
    }
    if low_latency_mode.is_some() {
        updates.push(format!("low_latency_config = ${}", idx));
        idx += 1;
    }
    if manager_password.is_some() {
        updates.push(format!(
            "manager_password = COALESCE(${}, manager_password)",
            idx
        ));
        idx += 1;
    }
    if klassen_enabled.is_some() {
        updates.push(format!("klassen_enabled = ${}", idx));
        idx += 1;
    }
    if end_screen_modes.is_some() {
        updates.push(format!("end_screen_modes = ${}", idx));
        idx += 1;
    }
    if experience_modes_enabled.is_some() {
        updates.push(format!("experience_modes_enabled = ${}", idx));
        idx += 1;
    }
    if flower_battle_target_level.is_some() {
        updates.push(format!("flower_battle_target_level = ${}", idx));
        idx += 1;
    }
    if flower_battle_powerups_enabled.is_some() {
        updates.push(format!("flower_battle_powerups_enabled = ${}", idx));
        idx += 1;
    }
    if flower_battle_acid_rain_enabled.is_some() {
        updates.push(format!("flower_battle_acid_rain_enabled = ${}", idx));
        idx += 1;
    }
    if flower_battle_powerup_threshold.is_some() {
        updates.push(format!("flower_battle_powerup_threshold = ${}", idx));
        idx += 1;
    }

    // Always bump version and update timestamp
    updates.push("version = version + 1".to_string());
    updates.push("updated_at = now()".to_string());

    // If no mutable fields, still bump version and timestamp
    if updates.len() == 2 {
        // Only version and updated_at, no user-facing changes — silent no-op (consistent with Node)
        return Ok(());
    }

    // Silence unused-assignment when the last optional field set `idx`.
    let _ = idx;

    query_str.push_str(&updates.join(", "));
    query_str.push_str(" WHERE id = 1");

    let mut query = sqlx::query(&query_str);

    if let Some(tm) = team_mode {
        query = query.bind(tm);
    }
    if let Some(lle) = low_latency_enabled {
        query = query.bind(lle);
    }
    if let Some(jl) = join_locked {
        query = query.bind(jl);
    }
    if let Some(ra) = randomize_answers {
        query = query.bind(ra);
    }
    if let Some(sm) = scoring_mode {
        query = query.bind(sm);
    }
    if let Some(llm) = low_latency_mode {
        query = query.bind(llm);
    }
    if let Some(mp) = manager_password {
        query = query.bind(mp);
    }
    if let Some(ke) = klassen_enabled {
        query = query.bind(ke);
    }
    if let Some(esm) = end_screen_modes {
        query = query.bind(esm);
    }
    if let Some(eme) = experience_modes_enabled {
        query = query.bind(eme);
    }
    if let Some(fbtl) = flower_battle_target_level {
        query = query.bind(fbtl);
    }
    if let Some(fbpe) = flower_battle_powerups_enabled {
        query = query.bind(fbpe);
    }
    if let Some(fbare) = flower_battle_acid_rain_enabled {
        query = query.bind(fbare);
    }
    if let Some(fbpt) = flower_battle_powerup_threshold {
        query = query.bind(fbpt);
    }

    query.execute(pool).await.map_err(|e| e.to_string())?;
    if join_locked.is_some() {
        *JOIN_LOCK.lock().await = None;
    }
    Ok(())
}

#[cfg(test)]
pub(crate) async fn test_config_pg_pool() -> PgPool {
    use sqlx::postgres::PgPoolOptions;

    let url = crate::migrate::tests::test_database_url();
    PgPoolOptions::new()
        .max_connections(1)
        .connect(&url)
        .await
        .expect("connect to test PostgreSQL")
}

/// Update achievements config with a partial patch. Deep-merges by id.
/// Each key in the patch is an achievement id; the value is a partial override
/// that is merged with the existing record (if any). An empty name returns to
/// the translated standard name, a missing one leaves the name as it is.
pub async fn update_achievements_config(
    pool: &Option<PgPool>,
    patch: &serde_json::Value,
) -> Result<(), String> {
    let pool = match pool {
        Some(p) => p,
        None => return Err("no database configured".to_string()),
    };

    let patch_obj = match patch.as_object() {
        Some(obj) => obj,
        None => return Ok(()), // Non-object patch is a silent no-op
    };

    // One transaction: a later row must not leave the earlier upserts applied
    // when the manager already shows the save as failed.
    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;

    for (id, override_val) in patch_obj {
        let enabled = override_val.get("enabled").and_then(|v| v.as_bool());
        let name = override_val.get("name").and_then(|v| v.as_str());
        let description = override_val.get("description").and_then(|v| v.as_str());
        let threshold = override_val
            .get("threshold")
            .and_then(|v| v.as_i64())
            .map(|v| v as i32);
        let bonus = override_val
            .get("bonus")
            .and_then(|v| v.as_i64())
            .map(|v| v as i32);

        // UPSERT: if the row exists, update only the non-None fields; if it doesn't, insert
        if let Err(e) = sqlx::query(
            "INSERT INTO achievements_config (id, enabled, name, description, threshold, bonus) \
             VALUES ($1, $2, NULLIF($3, ''), NULLIF($4, ''), $5, $6) \
             ON CONFLICT (id) DO UPDATE SET \
                enabled = COALESCE(EXCLUDED.enabled, achievements_config.enabled), \
                name = CASE WHEN $3 = '' THEN NULL \
                       ELSE COALESCE(EXCLUDED.name, achievements_config.name) END, \
                description = CASE WHEN $4 = '' THEN NULL \
                              ELSE COALESCE(EXCLUDED.description, achievements_config.description) END, \
                threshold = COALESCE(EXCLUDED.threshold, achievements_config.threshold), \
                bonus = COALESCE(EXCLUDED.bonus, achievements_config.bonus)",
        )
        .bind(id)
        .bind(enabled)
        .bind(name)
        .bind(description)
        .bind(threshold)
        .bind(bonus)
        .execute(&mut *tx)
        .await
        {
            let _ = tx.rollback().await;
            return Err(e.to_string());
        }
    }

    tx.commit().await.map_err(|e| e.to_string())
}

/// Upsert an installed plugin into the database with metadata and files jsonb.
/// Performs INSERT ... ON CONFLICT (id) DO UPDATE to keep metadata and files in sync.
/// The `files` parameter should be a JSON object mapping relative paths to base64-encoded content.
pub async fn upsert_installed_plugin(
    pool: &Option<PgPool>,
    plugin: &razzoozle_protocol::manager::InstalledPlugin,
    files: &serde_json::Value,
) -> Result<(), String> {
    let pool = match pool {
        Some(p) => p,
        None => return Err("no database configured".to_string()),
    };

    let capabilities_json = serde_json::to_value(&plugin.capabilities)
        .map_err(|e| format!("Failed to serialize capabilities: {}", e))?;

    let config_json = serde_json::to_value(&plugin.config)
        .map_err(|e| format!("Failed to serialize config: {}", e))?;

    sqlx::query(
        "INSERT INTO installed_plugins (id, name, version, enabled, capabilities, config, files) \
         VALUES ($1, $2, $3, $4, $5, $6, $7) \
         ON CONFLICT (id) DO UPDATE SET \
            name = EXCLUDED.name, \
            version = EXCLUDED.version, \
            enabled = EXCLUDED.enabled, \
            capabilities = EXCLUDED.capabilities, \
            config = EXCLUDED.config, \
            files = EXCLUDED.files",
    )
    .bind(&plugin.id)
    .bind(&plugin.name)
    .bind(&plugin.version)
    .bind(plugin.enabled)
    .bind(capabilities_json)
    .bind(config_json)
    .bind(files)
    .execute(pool)
    .await
    .map(|_| ())
    .map_err(|e| e.to_string())
}

/// Delete an installed plugin from the database.
pub async fn delete_installed_plugin(pool: &Option<PgPool>, id: &str) -> Result<(), String> {
    let pool = match pool {
        Some(p) => p,
        None => return Err("no database configured".to_string()),
    };

    sqlx::query("DELETE FROM installed_plugins WHERE id = $1")
        .bind(id)
        .execute(pool)
        .await
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A host restart may bring PostgreSQL up after the app. The short acquire
    /// timeout must not shorten that wait.
    #[tokio::test]
    async fn connect_pool_keeps_waiting_for_a_database_that_starts_late() {
        let free = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = free.local_addr().unwrap();
        drop(free);
        let url = format!("postgres://u:p@{address}/db");
        let database = async {
            tokio::time::sleep(ACQUIRE_TIMEOUT + Duration::from_secs(1)).await;
            let listener = tokio::net::TcpListener::bind(address).await.unwrap();
            listener.accept().await.unwrap();
        };
        tokio::select! {
            result = connect_pool(&url) => panic!("gave up early: {:?}", result.err()),
            reached = tokio::time::timeout(Duration::from_secs(12), database) => {
                reached.expect("the start must reach the late database");
            }
        }
    }

    // Pattern mirrors rust/server/src/db/classes.rs (`mutations_without_pool_return_err`
    // / `get_queries_without_pool_return_empty`): exercise the REAL functions'
    // no-pool early-return branch. A live Postgres round-trip (the dynamic UPDATE
    // actually persisting flower_battle_* and get_game_config's SELECT reading
    // them back) needs a real database and is not covered by this in-process
    // suite (no Ephemeral-PG in this gate) — verified post-deploy instead.

    #[tokio::test]
    async fn get_game_config_without_pool_returns_all_none() {
        // 13-tuple exceeds the arity std implements Debug/PartialEq for
        // (max 12), so destructure and assert each field individually.
        let (
            team_mode,
            low_latency_enabled,
            join_locked,
            randomize_answers,
            scoring_mode,
            low_latency_config,
            klassen_enabled,
            end_screen_modes,
            experience_modes_enabled,
            flower_battle_target_level,
            flower_battle_powerups_enabled,
            flower_battle_acid_rain_enabled,
            flower_battle_powerup_threshold,
        ) = get_game_config(&None).await;
        assert!(team_mode.is_none());
        assert!(low_latency_enabled.is_none());
        assert!(join_locked.is_none());
        assert!(randomize_answers.is_none());
        assert!(scoring_mode.is_none());
        assert!(low_latency_config.is_none());
        assert!(klassen_enabled.is_none());
        assert!(end_screen_modes.is_none());
        assert!(experience_modes_enabled.is_none());
        assert!(flower_battle_target_level.is_none());
        assert!(flower_battle_powerups_enabled.is_none());
        assert!(flower_battle_acid_rain_enabled.is_none());
        assert!(flower_battle_powerup_threshold.is_none());
    }

    #[tokio::test]
    async fn update_game_config_without_pool_errs_even_with_flower_battle_patch() {
        let patch = serde_json::json!({
            "flowerBattleTargetLevel": 15,
            "flowerBattlePowerupsEnabled": true,
            "flowerBattleAcidRainEnabled": false,
            "flowerBattlePowerupThreshold": 5,
        });
        assert!(update_game_config(&None, &patch).await.is_err());
    }

    #[tokio::test]
    #[ignore = "requires a PostgreSQL test database in TEST_DATABASE_URL"]
    async fn achievement_reset_preserves_copy_and_bonus_in_postgres() {
        let pool = test_config_pg_pool().await;
        sqlx::query(
            "CREATE TEMP TABLE achievements_config (
                id text PRIMARY KEY, enabled boolean, name varchar(100),
                description text, threshold integer, bonus integer
            )",
        )
        .execute(&pool)
        .await
        .unwrap();
        let pool = Some(pool);
        update_achievements_config(
            &pool,
            &serde_json::json!({
                "streak_3": {
                    "enabled": false, "name": "Pokal", "description": "Drei Siege in Folge",
                    "threshold": 12, "bonus": 999
                }
            }),
        )
        .await
        .unwrap();
        update_achievements_config(
            &pool,
            &serde_json::json!({
                "streak_3": {"enabled": true, "threshold": 3}
            }),
        )
        .await
        .unwrap();

        let rows = get_achievements(&pool).await;
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0]["enabled"], true);
        assert_eq!(rows[0]["threshold"], 3);
        assert_eq!(rows[0]["name"], "Pokal");
        assert_eq!(rows[0]["description"], "Drei Siege in Folge");
        assert_eq!(rows[0]["bonus"], 999);
    }

    /// Only explicitly empty text returns to the translated standard text.
    #[tokio::test]
    #[ignore = "requires a PostgreSQL test database in TEST_DATABASE_URL"]
    async fn an_empty_achievement_name_returns_to_the_standard_name() {
        let pool = test_config_pg_pool().await;
        sqlx::query(
            "CREATE TEMP TABLE achievements_config (
                id text PRIMARY KEY, enabled boolean, name varchar(100),
                description text, threshold integer, bonus integer
            )",
        )
        .execute(&pool)
        .await
        .unwrap();
        let pool = Some(pool);
        for (patch, name, description) in [
            (
                serde_json::json!({"name": "", "description": "", "bonus": 5}),
                None,
                None,
            ),
            (
                serde_json::json!({"name": "Pokal", "description": "Drei Siege"}),
                Some("Pokal"),
                Some("Drei Siege"),
            ),
            (
                serde_json::json!({"enabled": false}),
                Some("Pokal"),
                Some("Drei Siege"),
            ),
            (
                serde_json::json!({"name": null, "description": null}),
                Some("Pokal"),
                Some("Drei Siege"),
            ),
            (serde_json::json!({"description": ""}), Some("Pokal"), None),
            (serde_json::json!({"name": ""}), None, None),
        ] {
            update_achievements_config(&pool, &serde_json::json!({ "streak_3": patch }))
                .await
                .unwrap();
            let rows = get_achievements(&pool).await;
            assert_eq!(
                rows[0].get("name").and_then(|v| v.as_str()),
                name,
                "{patch}"
            );
            assert_eq!(
                rows[0].get("description").and_then(|v| v.as_str()),
                description,
                "{patch}"
            );
            assert_eq!(rows[0]["bonus"], 5, "{patch}");
        }
    }

    /// A patch that fails on a later achievement must not keep the earlier
    /// upserts. The check constraint rejects only the second row.
    #[tokio::test]
    #[ignore = "requires a PostgreSQL test database in TEST_DATABASE_URL"]
    async fn update_achievements_config_is_all_or_nothing() {
        let pool = test_config_pg_pool().await;
        sqlx::query(
            "CREATE TEMP TABLE achievements_config (
                id text PRIMARY KEY, enabled boolean, name varchar(100),
                description text, threshold integer, bonus integer,
                CONSTRAINT achievements_threshold_nonneg CHECK (threshold IS NULL OR threshold >= 0)
            )",
        )
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query(
            "INSERT INTO achievements_config (id, enabled, name, threshold) \
             VALUES ('keep', true, 'alt', 1)",
        )
        .execute(&pool)
        .await
        .unwrap();

        let pool = Some(pool);
        let err = update_achievements_config(
            &pool,
            &serde_json::json!({
                "keep": {"name": "neu", "threshold": 4},
                "reject": {"name": "kaputt", "threshold": -1}
            }),
        )
        .await
        .expect_err("the second achievement must fail the threshold check");
        assert!(
            err.to_lowercase().contains("check"),
            "expected a check-constraint error, got: {err}"
        );

        let rows = get_achievements(&pool).await;
        assert_eq!(rows.len(), 1, "the rejected row must not be inserted");
        assert_eq!(rows[0]["id"], "keep");
        assert_eq!(rows[0]["name"], "alt", "the earlier upsert must roll back");
        assert_eq!(rows[0]["threshold"], 1);
    }

    #[tokio::test]
    async fn update_game_config_without_pool_errs_on_partial_flower_battle_patch() {
        let patch = serde_json::json!({
            "flowerBattleTargetLevel": 20,
            "flowerBattlePowerupsEnabled": false,
        });
        assert!(update_game_config(&None, &patch).await.is_err());
    }
}
