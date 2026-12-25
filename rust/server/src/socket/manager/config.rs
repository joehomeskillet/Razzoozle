//! MANAGER CONFIG WRITES — game config and achievements config handlers
//!
//! manager:setGameConfig — admin-only PATCH of the single global games_config row
//! (teamMode, lowLatencyEnabled, lowLatencyMode, joinLocked, randomizeAnswers, scoringMode, managerPassword, klassenEnabled, endScreenModes, experienceModesEnabled, flowerBattleTargetLevel, flowerBattlePowerupsEnabled, flowerBattleAcidRainEnabled, flowerBattlePowerupThreshold).
//! Every accepted field is global. The manager UI exposes them only on the admin gamemode tab.
//! manager:setAchievementsConfig — PATCH achievements config (per-achievement deep-merge by id)

use super::super::HandlerCtx;
use super::config_helper;
use crate::db;
use razzoozle_protocol::constants;
use socketioxide::extract::{AckSender, Data, SocketRef};
use tracing::warn;

pub fn register(socket: &SocketRef, ctx: HandlerCtx) {
    register_get_config(socket, ctx.clone());
    register_set_game_config(socket, ctx.clone());
    register_set_achievements_config(socket, ctx.clone());
}

// manager:getConfig — the client emits this (no payload) on the manager pages
// to (re)load the full manager config. Rust silently dropped it before, so the
// editor/manager tabs saw stale/empty config on navigation. No-payload handler
// signature must have no Data::<Value> (it silently blocks the callback).
// Keep the signed-in flag first. The second argument identifies the account
// for tab-local drafts, even if a username has since been reassigned.
fn register_get_config(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::manager::GET_CONFIG, {
        let ctx = ctx.clone();

        move |socket: SocketRef, ack: AckSender| {
            let ctx = ctx.clone();

            tokio::spawn(async move {
                let Ok(user) = ctx.recheck_user().await else {
                    // Let the client retry instead of treating a database failure as a logout.
                    warn!("manager:getConfig could not verify the session");
                    return;
                };
                let Some(user) = user else {
                    socket
                        .emit(constants::manager::UNAUTHORIZED, &serde_json::json!([]))
                        .ok();
                    ack.send(&false).ok();
                    return;
                };
                ack.send(&(true, user.user_id.to_string())).ok();

                config_helper::build_and_emit_config(&socket, &ctx).await;
            });
        }
    });
}

fn register_set_game_config(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::manager::SET_GAME_CONFIG, {
        let ctx = ctx.clone();

        move |socket: SocketRef, Data::<serde_json::Value>(payload)| {
            let ctx = ctx.clone();

            tokio::spawn(async move {
                // Global row (games_config id = 1), including managerPassword.
                match ctx.require_user().await {
                    Some(user) if user.role == "admin" => {}
                    Some(_) => {
                        socket
                            .emit(
                                constants::manager::ERROR_MESSAGE,
                                "errors:manager.gameConfigAdminRequired",
                            )
                            .ok();
                        return;
                    }
                    None => {
                        socket
                            .emit(constants::manager::UNAUTHORIZED, &serde_json::json!([]))
                            .ok();
                        return;
                    }
                }

                // Validate and filter the payload: accept specific fields
                let mut patch = serde_json::json!({});

                if let Some(team_mode) = payload.get("teamMode").and_then(|v| v.as_bool()) {
                    patch["teamMode"] = serde_json::json!(team_mode);
                }

                if let Some(low_latency_enabled) =
                    payload.get("lowLatencyEnabled").and_then(|v| v.as_bool())
                {
                    patch["lowLatencyEnabled"] = serde_json::json!(low_latency_enabled);
                }

                // Pass through lowLatencyMode object as-is (deep merge happens in DB)
                if let Some(low_latency_mode) = payload.get("lowLatencyMode") {
                    if low_latency_mode.is_object() {
                        patch["lowLatencyMode"] = low_latency_mode.clone();
                    }
                }

                if let Some(join_locked) = payload.get("joinLocked").and_then(|v| v.as_bool()) {
                    patch["joinLocked"] = serde_json::json!(join_locked);
                }

                if let Some(randomize_answers) =
                    payload.get("randomizeAnswers").and_then(|v| v.as_bool())
                {
                    patch["randomizeAnswers"] = serde_json::json!(randomize_answers);
                }

                if let Some(scoring_mode) = payload.get("scoringMode").and_then(|v| v.as_str()) {
                    if scoring_mode == "speed" || scoring_mode == "accuracy" {
                        patch["scoringMode"] = serde_json::json!(scoring_mode);
                    }
                }

                // Pass through managerPassword if provided (COALESCE prevents null-out)
                if let Some(manager_password) =
                    payload.get("managerPassword").and_then(|v| v.as_str())
                {
                    patch["managerPassword"] = serde_json::json!(manager_password);
                }

                // Pass through klassenEnabled if provided
                if let Some(klassen_enabled) =
                    payload.get("klassenEnabled").and_then(|v| v.as_bool())
                {
                    patch["klassenEnabled"] = serde_json::json!(klassen_enabled);
                }

                // Whitelist endScreenModes: split, trim, validate against {"full","top3","private"},
                // deduplicate, restore canonical order (full→top3→private), rejoin.
                // Trust boundary: Socket client input may contain arbitrary strings.
                // Downstream: ConfigSelectQuizz splits on "," to construct UI mode selector.
                if let Some(end_screen_modes) =
                    payload.get("endScreenModes").and_then(|v| v.as_str())
                {
                    let raw_value = end_screen_modes.to_string();
                    let modes: std::collections::HashSet<&str> = end_screen_modes
                        .split(',')
                        .map(|s| s.trim())
                        .filter(|s| !s.is_empty())
                        .filter(|s| matches!(*s, "full" | "top3" | "private"))
                        .collect();

                    if !modes.is_empty() {
                        // Canonical order: full, top3, private
                        let mut ordered_modes = Vec::new();
                        for canonical in &["full", "top3", "private"] {
                            if modes.contains(canonical) {
                                ordered_modes.push(*canonical);
                            }
                        }
                        let validated = ordered_modes.join(",");
                        patch["endScreenModes"] = serde_json::json!(validated);
                    } else {
                        // Invalid input: skip patching (preserve existing config value)
                        // Truncate at char boundary (not byte) to prevent UTF-8 panic on multi-byte chars
                        let truncated = if raw_value.len() > 64 {
                            format!("{}…", raw_value.chars().take(64).collect::<String>())
                        } else {
                            raw_value
                        };
                        warn!("endScreenModes: rejected invalid input: {}", truncated);
                    }
                }

                // Whitelist experienceModesEnabled: split, trim, validate against
                // {"classic","pyramidclimb","deepseaescape","flowerbattle"},
                // deduplicate, restore canonical order, rejoin.
                // Empty string is valid (= toggle OFF) and must land as "" in the patch.
                // Trust boundary: Socket client input may contain arbitrary strings.
                if let Some(experience_modes) = payload
                    .get("experienceModesEnabled")
                    .and_then(|v| v.as_str())
                {
                    let raw_value = experience_modes.to_string();
                    let tokens: Vec<&str> = experience_modes
                        .split(',')
                        .map(|s| s.trim())
                        .filter(|s| !s.is_empty())
                        .collect();
                    let modes: std::collections::HashSet<&str> = tokens
                        .iter()
                        .copied()
                        .filter(|s| {
                            matches!(
                                *s,
                                "classic" | "pyramidclimb" | "deepseaescape" | "flowerbattle"
                            )
                        })
                        .collect();

                    if tokens.is_empty() {
                        // Empty / whitespace-only: valid toggle OFF
                        patch["experienceModesEnabled"] = serde_json::json!("");
                    } else if !modes.is_empty() {
                        // Canonical order: classic, pyramidclimb, deepseaescape, flowerbattle
                        let mut ordered_modes = Vec::new();
                        for canonical in
                            &["classic", "pyramidclimb", "deepseaescape", "flowerbattle"]
                        {
                            if modes.contains(canonical) {
                                ordered_modes.push(*canonical);
                            }
                        }
                        let validated = ordered_modes.join(",");
                        patch["experienceModesEnabled"] = serde_json::json!(validated);
                    } else {
                        // Completely invalid input: warn, do not patch
                        let truncated = if raw_value.len() > 64 {
                            format!("{}…", raw_value.chars().take(64).collect::<String>())
                        } else {
                            raw_value
                        };
                        warn!(
                            "experienceModesEnabled: rejected invalid input: {}",
                            truncated
                        );
                    }
                }

                // Whitelist flowerBattleTargetLevel: value-bounded against the UI's
                // <Select> options (WP-FLB-18) — no free-text numeric input reaches
                // here, but validate anyway since the socket payload is client input.
                if let Some(target_level) = payload
                    .get("flowerBattleTargetLevel")
                    .and_then(|v| v.as_i64())
                {
                    if matches!(target_level, 5 | 10 | 15 | 20) {
                        patch["flowerBattleTargetLevel"] = serde_json::json!(target_level);
                    } else {
                        warn!(
                            "flowerBattleTargetLevel: rejected out-of-range value: {}",
                            target_level
                        );
                    }
                }

                // Pass through flowerBattlePowerupsEnabled if provided
                if let Some(powerups_enabled) = payload
                    .get("flowerBattlePowerupsEnabled")
                    .and_then(|v| v.as_bool())
                {
                    patch["flowerBattlePowerupsEnabled"] = serde_json::json!(powerups_enabled);
                }

                // Pass through flowerBattleAcidRainEnabled if provided
                if let Some(acid_rain_enabled) = payload
                    .get("flowerBattleAcidRainEnabled")
                    .and_then(|v| v.as_bool())
                {
                    patch["flowerBattleAcidRainEnabled"] = serde_json::json!(acid_rain_enabled);
                }

                // Whitelist flowerBattlePowerupThreshold: value-bounded against the
                // UI's <Select> options (WP-FLB-18).
                if let Some(powerup_threshold) = payload
                    .get("flowerBattlePowerupThreshold")
                    .and_then(|v| v.as_i64())
                {
                    if matches!(powerup_threshold, 1 | 2 | 3 | 4 | 5) {
                        patch["flowerBattlePowerupThreshold"] =
                            serde_json::json!(powerup_threshold);
                    } else {
                        warn!(
                            "flowerBattlePowerupThreshold: rejected out-of-range value: {}",
                            powerup_threshold
                        );
                    }
                }

                // If no recognized fields, silent no-op (consistent with Node)
                if !patch.as_object().map(|o| !o.is_empty()).unwrap_or(false) {
                    return;
                }

                // Persist to DB
                match db::update_game_config(&ctx.db_pool, &patch).await {
                    Ok(_) => {
                        // Config is server-global (games_config id=1), so a
                        // lowLatencyEnabled change must refresh the in-memory
                        // cache (state.rs Game.low_latency) on every currently
                        // active game, not just future ones.
                        if let Some(new_value) =
                            patch.get("lowLatencyEnabled").and_then(|v| v.as_bool())
                        {
                            let registry = ctx.registry.read().await;
                            for game_ref in registry.get_all_games() {
                                if let Ok(mut game) = game_ref.lock() {
                                    game.low_latency = new_value;
                                }
                            }
                        }

                        // Round-trip config back to client
                        config_helper::build_and_emit_config(&socket, &ctx).await;
                    }
                    Err(_e) => {
                        // Emit error to match Node's game.ts catch block
                        socket
                            .emit(
                                constants::manager::ERROR_MESSAGE,
                                "errors:manager.saveFailed",
                            )
                            .ok();
                    }
                }
            });
        }
    });
}

fn register_set_achievements_config(socket: &SocketRef, ctx: HandlerCtx) {
    socket.on(constants::manager::SET_ACHIEVEMENTS_CONFIG, {
        let ctx = ctx.clone();

        move |socket: SocketRef, ack: AckSender, Data::<serde_json::Value>(payload)| {
            let ctx = ctx.clone();

            tokio::spawn(async move {
                // Auth-gate
                let _user = match ctx.require_admin().await {
                    Some(user) => user,
                    None => {
                        socket
                            .emit(constants::manager::UNAUTHORIZED, &serde_json::json!([]))
                            .ok();
                        ack.send(&false).ok();
                        return;
                    }
                };

                // Extract config from payload: { config: {...} }
                let config = match payload.get("config") {
                    Some(c) if c.is_object() => c.clone(),
                    _ => {
                        ack.send(&false).ok();
                        return;
                    }
                };

                // Persist to DB
                match db::update_achievements_config(&ctx.db_pool, &config).await {
                    Ok(_) => {
                        // Round-trip config back to client
                        config_helper::build_and_emit_config(&socket, &ctx).await;
                        ack.send(&true).ok();
                    }
                    Err(_e) => {
                        // Emit error to match Node's game.ts catch block
                        socket
                            .emit(
                                constants::manager::ERROR_MESSAGE,
                                "errors:manager.saveFailed",
                            )
                            .ok();
                        ack.send(&false).ok();
                    }
                }
            });
        }
    });
}
