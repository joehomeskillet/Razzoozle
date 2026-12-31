use crate::socket::lifecycle::PendingGameResult;
use crate::state::{
    AnswerWindow, Game, GameRegistry, PlayerItemInventory, PyramidSpawnState, TEAMS,
};
use razzoozle_engine::state::GamePhase;
use razzoozle_protocol::experience::FinalResultsProjection;
use razzoozle_protocol::status::{GameStatus, ScoringMode, Status};
use serde::Deserialize;
use std::fs;
use std::io::Write;
use std::path::PathBuf;
use std::sync::atomic::{AtomicI32, Ordering};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::RwLock;
use tracing::{info, warn};

/// Snapshot format version — bump when changing the structure.
/// v2: Added currentAnswers, answerOrder, recapStats, questionStats, questionsHistory
/// v3: Added selectedModes.experienceMode (WP #878)
/// (backward-compatible via serde defaults / defensive restore for old snapshots)
// v4: selectedModes.teamAssignment (WP #952). v3 snaps omit it → SelfAssign default.
// v5: activeEffects FlowerBattle power-up status (WP #932). v1–v4 omit → empty.
// v6: flowerBattleOffers + sunPoints + winnerTeamIds (WP #933). v1–v5 omit → empty.
// v7: flowerBattleSeed persisted CSPRNG garden-background seed (WP #939A).
//     v1–v6 omit → default 0 (safe fallback, does not crash restore).
// v8: personalized FlowerBattle status revision (WP #978).
//     v1–v7 omit → default 0; the next status reserves revision 1.
// v9: seasonState (Season-Zyklus V1, WP-SEASON-0..4). v1–v8 omit →
//     SeasonMode::Off default (kein Season-System aktiv, safe fallback, kein
//     Crash beim Restore). See docs/sdd/flower-battle-v3-seasons.md §9.
// v10: terminalView + finalResultsProjection + experienceRevision. v1–v9
//      omit them → no terminal cache and revision 0.
// v11: authoritative Pyramid item inventory, per-question skip markers and
//      rendered-step push-down offsets. v1–v10 default real players to 1/1.
// v12: pyramidItemSpawns (PyramidClimb Collect-Grant Phase 2, W1-A). v1–v11 omit → initialize with default slot positions on restore.
// v13: questionOrderSeed + shuffledQuestionIndices (WP #476 seeded question shuffle).
//     v1–v12 omit → None (no shuffle, natural question order).
// v14: Durable pending results, including results for games removed from the registry.
// v15: Independent result IDs. v14 pending writes receive a fresh ID on restore.
// v16: Persist answer randomization (older snapshots default to false), and
// playerIdentifierHashes keeps student IDs separate from the wire roster.
// v17: Persist missed scored questions. Older snapshots have no missed counter.
// v18: Persist pauses, starting teams, display pairings and the host's display mute setting.
// Earlier servers would automatically advance a paused round.
// Optional vote data and leaderboardLeft are additive. Older v18 readers ignore them.
const SNAPSHOT_VERSION: u32 = 18;

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct SavedFlowerVotes {
    flower_battle_votes:
        std::collections::HashMap<String, razzoozle_engine::flower_battle::VoteState>,
    flower_battle_previous_attacker: std::collections::HashMap<String, Option<String>>,
    flower_battle_votes_at_ms: Option<i64>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SavedPause {
    status: GameStatus,
    #[serde(default, rename = "readingLeft", alias = "leaderboardLeft")]
    remaining: Option<Duration>,
}

impl SavedPause {
    fn from_snapshot(snap: &serde_json::Value) -> Option<(GamePhase, Self)> {
        let pause = Self::deserialize(snap.get("pausedState")?).ok()?;
        let phase = match (snap.get("phase")?.as_str()?, &pause.status) {
            ("SHOW_QUESTION", GameStatus::ShowQuestion(_)) => GamePhase::ShowQuestion,
            ("SHOW_RESULT", GameStatus::ShowResponses(_)) => GamePhase::ShowResult,
            ("SHOW_LEADERBOARD", GameStatus::ShowLeaderboard(_)) => GamePhase::ShowLeaderboard,
            _ => return None,
        };
        Some((phase, pause))
    }
}

/// Get the snapshot directory path. Uses CONFIG_PATH env var or falls back to relative path.
pub fn snapshot_dir() -> PathBuf {
    if let Ok(config_path) = std::env::var("CONFIG_PATH") {
        PathBuf::from(&config_path).join("state")
    } else {
        // Fallback: assume running from rust/server, config is at ../../config
        let cwd = std::env::current_dir().unwrap_or_default();
        cwd.parent()
            .and_then(|p| p.parent())
            .map(|p| p.join("config/state"))
            .unwrap_or_else(|| PathBuf::from("config/state"))
    }
}

/// Get the snapshot file path.
/// Separate file from Node's registry.json: both twins share the config mount;
/// a shared file would let each backend's 5s task clobber the other's crash-recovery state.
pub fn snapshot_file() -> PathBuf {
    snapshot_dir().join("registry-rust.json")
}

/// Serialize a single game to a JSON-compatible snapshot value.
/// Saves the stable state needed for crash recovery: gameId, inviteCode, manager_client_id, players, quiz, phase, etc.
///
/// WP-M Fix: Tokens are saved in a separate "playerTokens" map since player_token has serde(skip)
/// for wire safety. This ensures tokens survive round-trip for reconnect token-based lookups.
///
/// W1-1 Fix: Persist in-flight answers and per-question stats so a mid-question crash
/// does not lose the current question's answer submissions.
pub fn game_to_snapshot(game: &Game) -> serde_json::Value {
    // Extract player tokens into a separate map (only Some values).
    // This preserves tokens for crash recovery while keeping the Player wire-serialization clean.
    let player_tokens: std::collections::HashMap<String, String> = game
        .players
        .iter()
        .filter_map(|p| p.player_token.clone().map(|token| (p.id.clone(), token)))
        .collect();

    // Serialize current_answers (HashMap<String, Answer> → JSON-friendly structure)
    let current_answers = game
        .engine
        .current_answers
        .iter()
        .map(|(client_id, answer)| {
            serde_json::json!({
                "clientId": client_id,
                "answerInput": {
                    "answerKey": answer
                        .answer_input
                        .answer_key
                        .map(razzoozle_protocol::results_display::answer_number),
                    "answerKeys": &answer.answer_input.answer_keys,
                    "answerText": &answer.answer_input.answer_text,
                },
                "responseTimeMs": answer.response_time_ms,
                "timeAdjustmentSecs": answer.time_adjustment_secs,
                "opaqueItemIds": answer.opaque_item_ids,
            })
        })
        .collect::<Vec<_>>();

    // Serialize recap_stats (HashMap<String, RecapStat>)
    let recap_stats = game
        .engine
        .recap_stats
        .iter()
        .map(|(player_id, stat)| {
            serde_json::json!({
                "playerId": player_id,
                "username": &stat.username,
                "fastestMs": stat.fastest_ms,
                "peakStreak": stat.peak_streak,
                "correct": stat.correct,
                "wrong": stat.wrong,
                "partial": stat.partial,
                "answered": stat.answered,
                "missed": stat.missed,
                "bestClimb": stat.best_climb,
                "worstRankEver": stat.worst_rank_ever,
                "achievementIds": &stat.achievement_ids,
                "luckyGuess": stat.lucky_guess,
            })
        })
        .collect::<Vec<_>>();

    // Serialize question_stats (HashMap<i32, QuestionStat>)
    let question_stats = game
        .engine
        .question_stats
        .iter()
        .map(|(question_index, stat)| {
            serde_json::json!({
                "questionIndex": question_index,
                "correct": stat.correct,
                "total": stat.total,
            })
        })
        .collect::<Vec<_>>();

    // Scoring happens in the engine. The registry copy keeps the roster order
    // and connection state, but never receives points.
    let mut players = game.players.clone();
    for player in &mut players {
        if let Some(scored) = game
            .engine
            .players
            .iter()
            .find(|scored| scored.client_id == player.client_id)
        {
            player.points = scored.points;
            player.streak = scored.streak;
        }
    }

    let mut snapshot = serde_json::json!({
        "gameId": game.game_id,
        "inviteCode": game.invite_code,
        "managerClientId": game.manager_client_id,
        "ownerUserId": game.owner_user_id,
        "classId": game.class_id,
        "hostToken": game.host_token,
        "started": game.engine.phase != GamePhase::ShowRoom,
        "phase": match game.engine.phase {
            // Restored but not open again yet: a second restart must find the
            // question still open, not as already scored.
            GamePhase::ShowLeaderboard | GamePhase::ShowQuestion
                if game.interrupted_question.is_some() => "SELECT_ANSWER",
            GamePhase::ShowRoom => "WAIT",
            GamePhase::ShowStart => "SHOW_START",
            GamePhase::ShowQuestion => "SHOW_QUESTION",
            GamePhase::SelectAnswer => "SELECT_ANSWER",
            GamePhase::ShowResult => "SHOW_RESULT",
            GamePhase::ShowRoundRecap => "SHOW_ROUND_RECAP",
            GamePhase::ShowLeaderboard => "SHOW_LEADERBOARD",
            GamePhase::Finished => "FINISHED",
        },
        "quizz": &game.engine.quiz,
        "quizId": game.quiz_id,
        "lowLatencyConfig": game.low_latency_config,
        "players": players,
        "playerTokens": player_tokens,
        "autoMode": game.auto_mode,
        "currentQuestionIndex": game.engine.current_question_index,
        // Absolute wall-clock answer deadline (ms since epoch) of the in-flight
        // question, persisted so a mid-SELECT_ANSWER restore can reason about
        // remaining time. See resume_plan_from_snapshot / resume_game_lifecycle (#12).
        "answerDeadlineAtServerMs": game.deadline_ms,
        // Last recorded manager status for reconnect replay
        "lastManagerStatus": game.last_manager_status.as_ref().map(|(status, data)| {
            serde_json::json!({
                "name": status,
                "data": data,
            })
        }),
        "terminalView": game.terminal_view,
        "finalResultsProjection": game.final_results_projection,
        "experienceRevision": game.experience_revision.load(Ordering::Relaxed),
        "selectedModes": {
            "scoringMode": game.selected_modes.scoring_mode.clone(),
            "teamMode": game.selected_modes.team_mode,
            "klassen": game.selected_modes.klassen,
            "endScreen": game.selected_modes.end_screen,
            "roundRecap": game.selected_modes.round_recap.unwrap_or(false),
            "participantCap": game.selected_modes.participant_cap,
            "experienceMode": game.selected_modes.experience_mode,
            "teamAssignment": game.selected_modes.team_assignment,
        },
        // W1-1: Persist in-flight answer data and per-question stats
        "currentAnswers": current_answers,
        "answerOrder": &game.engine.answer_order,
        "recapStats": recap_stats,
        "questionStats": question_stats,
        "questionsHistory": &game.engine.questions_history,
        // WP #932: active FlowerBattle effects + growth (v5)
        "activeEffects": active_effects_to_json(&game.flower_battle_effects),
        // WP #933: offer cache + sun meter + early-finish winners (v6)
        "flowerBattleOffers": flower_battle_offers_to_json(&game.flower_battle_offers),
        "flowerBattleSunPoints": flower_battle_sun_points_to_json(&game.flower_battle_sun_points),
        "flowerBattlePlayerStatusRevision": game.flower_battle_player_status_revision,
        "flowerBattleWinnerTeamIds": game.flower_battle_winner_team_ids.clone(),
        "finishBroadcastDone": game.finish_broadcast_done,
        // WP #939A: garden-background CSPRNG seed (v7)
        "flowerBattleSeed": game.flower_battle_seed,
        // WP-SEASON-0/4: Season-Zyklus state (v9) — SeasonState is directly
        // Serialize/Deserialize, same additive pattern as flowerBattleSeed.
        "seasonState": game.season_state,
        "playerItemInventories": game.players.iter()
            .filter(|player| player.is_bot != Some(true))
            .filter_map(|player| game.player_item_inventories
                .get(&player.client_id)
                .copied()
                .map(|inventory| (player.client_id.clone(), inventory)))
            .collect::<std::collections::BTreeMap<_, _>>(),
        "pyramidSkippedQuestionByPlayer": game.players.iter()
            .filter(|player| player.is_bot != Some(true))
            .filter_map(|player| game.pyramid_skipped_question_by_player
                .get(&player.client_id)
                .copied()
                .map(|question_index| (player.client_id.clone(), question_index)))
            .collect::<std::collections::BTreeMap<_, _>>(),
        "pyramidPushDownSteps": game.pyramid_push_down_steps
            .iter()
            .map(|(team_id, steps)| (team_id.clone(), *steps))
            .collect::<std::collections::BTreeMap<_, _>>(),
        // v12: Pyramid item spawn state (PyramidClimb Collect-Grant Phase 2, W1-A).
        // v1–v11 omit → initialize with default slot positions on restore.
        "pyramidItemSpawns": pyramid_item_spawns_to_json(&game.pyramid_item_spawns),
        // WP #821: instance ID to detect cross-server restores
        // v13: Question order seed + shuffled indices (WP #476 seeded shuffle).
        "questionOrderSeed": game.question_order_seed,
        "shuffledQuestionIndices": &game.shuffled_question_indices,
        "snapshotInstanceId": &game.snapshot_instance_id,
    });
    if let Some(detached_at_ms) = game.console_detached_at_ms {
        snapshot["consoleDetachedAtMs"] = detached_at_ms.into();
    }
    // Set these separately: the json! literal above is at the macro recursion limit.
    snapshot["createdAtMs"] = game.created_at_ms.into();
    snapshot["lowLatency"] = game.low_latency.into();
    let modes = &mut snapshot["selectedModes"];
    if let Some(leaderboard) = game.selected_modes.leaderboard {
        modes["leaderboard"] = serde_json::json!(leaderboard);
    }
    if let Some(time_limit) = game.selected_modes.time_limit {
        modes["timeLimit"] = time_limit.into();
    }
    if let Some(team_count) = game.selected_modes.team_count {
        modes["teamCount"] = team_count.into();
    }
    if let Some(Some(study)) = game.finale_study.get() {
        snapshot["studyAllowed"] = study.allowed.into();
        snapshot["studyQuizVisible"] = study.quiz_visible.into();
    }
    if game.deep_sea_failed {
        snapshot["deepSeaFailed"] = true.into();
    }
    if game.selected_modes.experience_mode
        == Some(razzoozle_protocol::game::ExperienceMode::FlowerBattle)
    {
        snapshot["flowerBattleSettings"] = serde_json::json!(game.flower_battle_settings);
    }
    if !game.engine.result_player_ids.is_empty() {
        snapshot["resultPlayerIds"] = serde_json::json!(game.engine.result_player_ids);
    }
    if !game.flower_battle_votes.is_empty() {
        // Keep expired ballots too: the next reveal still has to count them.
        snapshot["flowerBattleVotes"] = serde_json::json!(game.flower_battle_votes);
        snapshot["flowerBattleVotesAtMs"] = game
            .paused_at_ms
            .unwrap_or_else(|| crate::state::get_now_ms() as i64)
            .into();
    }
    if !game.flower_battle_previous_attacker.is_empty() {
        snapshot["flowerBattlePreviousAttacker"] =
            serde_json::json!(game.flower_battle_previous_attacker);
    }
    if let Some((status, remaining)) = &game.paused_state {
        let timer = if matches!(status, GameStatus::ShowLeaderboard(_)) {
            "leaderboardLeft"
        } else {
            "readingLeft"
        };
        snapshot["pausedState"] = serde_json::json!({
            "status": status,
            (timer): remaining,
        });
        if game.engine.phase == GamePhase::ShowResult {
            snapshot["pausedPlayerResults"] = serde_json::json!(game.last_show_result_data);
        }
    }
    snapshot["randomizeAnswers"] = serde_json::Value::Bool(game.engine.randomize_answers);
    snapshot["gameCounters"] = serde_json::json!(game.engine.game_counters);
    snapshot["achievementsConfig"] = game
        .engine
        .achievements_config
        .iter()
        .map(|(id, config)| {
            (
                id.clone(),
                serde_json::json!({
                    "enabled": config.enabled,
                    "threshold": config.threshold,
                    "bonus": config.bonus,
                }),
            )
        })
        .collect::<serde_json::Map<_, _>>()
        .into();
    // Additive without a version bump: older servers ignore the key, and
    // snapshots without it restore a zero balance.
    snapshot["pyramidConfidencePoints"] = serde_json::json!(game.pyramid_confidence_points);
    if snapshot["phase"] == "SELECT_ANSWER" && !game.pyramid_confidence_votes.is_empty() {
        snapshot["pyramidConfidenceVotes"] = serde_json::json!(game.pyramid_confidence_votes);
    }
    snapshot["startingTeams"] = serde_json::json!(game.starting_teams);
    snapshot["displayPairings"] = serde_json::json!(game.display_pairings);
    snapshot["displayMuted"] = serde_json::json!(game.display_muted);
    let identifier_hashes: std::collections::HashMap<_, _> = players
        .iter()
        .filter_map(|player| {
            player
                .identifier_hash
                .as_ref()
                .map(|hash| (&player.id, hash))
        })
        .collect();
    snapshot["playerIdentifierHashes"] = serde_json::json!(identifier_hashes);
    if let Some(window) = game.answer_window() {
        snapshot["answerWindow"] = serde_json::json!(window);
        snapshot["answerTimeAdjustmentSecs"] =
            serde_json::json!(game.engine.answer_time_adjustment_secs);
        snapshot["windowParticipants"] = serde_json::json!(game.window_participants());
    }
    // Last status the displays received, for late display joins.
    if let Some((status, data)) = &game.last_display_status {
        snapshot["lastDisplayStatus"] = serde_json::json!({ "name": status, "data": data });
    }
    snapshot
}

fn flower_battle_offers_to_json(
    cache: &std::collections::HashMap<
        razzoozle_engine::flower_battle::OfferCacheKey,
        razzoozle_protocol::experience::PowerupOffer,
    >,
) -> serde_json::Value {
    let mut entries: Vec<serde_json::Value> = cache
        .iter()
        .map(|((game_id, team_id, q_idx), offer)| {
            serde_json::json!({
                "gameId": game_id,
                "teamId": team_id,
                "questionIndex": q_idx,
                "offer": offer,
            })
        })
        .collect();
    // Deterministic order for snapshot bytes.
    entries.sort_by(|a, b| {
        let ka = (
            a.get("gameId").and_then(|v| v.as_str()).unwrap_or(""),
            a.get("teamId").and_then(|v| v.as_str()).unwrap_or(""),
            a.get("questionIndex").and_then(|v| v.as_i64()).unwrap_or(0),
        );
        let kb = (
            b.get("gameId").and_then(|v| v.as_str()).unwrap_or(""),
            b.get("teamId").and_then(|v| v.as_str()).unwrap_or(""),
            b.get("questionIndex").and_then(|v| v.as_i64()).unwrap_or(0),
        );
        ka.cmp(&kb)
    });
    serde_json::Value::Array(entries)
}

fn flower_battle_offers_from_json(
    value: Option<&serde_json::Value>,
) -> std::collections::HashMap<
    razzoozle_engine::flower_battle::OfferCacheKey,
    razzoozle_protocol::experience::PowerupOffer,
> {
    use razzoozle_protocol::experience::PowerupOffer;
    let mut out = std::collections::HashMap::new();
    let Some(arr) = value.and_then(|v| v.as_array()) else {
        return out;
    };
    for item in arr {
        let game_id = item
            .get("gameId")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let team_id = item
            .get("teamId")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let q_idx = item
            .get("questionIndex")
            .and_then(|v| v.as_i64())
            .unwrap_or(0) as i32;
        if game_id.is_empty() || team_id.is_empty() {
            continue;
        }
        if let Some(offer_val) = item.get("offer") {
            if let Ok(offer) = serde_json::from_value::<PowerupOffer>(offer_val.clone()) {
                out.insert((game_id, team_id, q_idx), offer);
            }
        }
    }
    out
}

fn flower_battle_sun_points_to_json(
    map: &std::collections::HashMap<String, u8>,
) -> serde_json::Value {
    let obj: serde_json::Map<String, serde_json::Value> = map
        .iter()
        .map(|(k, v)| (k.clone(), serde_json::json!(v)))
        .collect();
    serde_json::Value::Object(obj)
}

fn flower_battle_sun_points_from_json(
    value: Option<&serde_json::Value>,
) -> std::collections::HashMap<String, u8> {
    let mut out = std::collections::HashMap::new();
    let Some(obj) = value.and_then(|v| v.as_object()) else {
        return out;
    };
    for (k, v) in obj {
        if let Some(n) = v.as_u64() {
            out.insert(k.clone(), n.min(u64::from(u8::MAX)) as u8);
        }
    }
    out
}

/// Serialize [`EffectsState`] for crash recovery (team → effects + growth + applied ids).
fn active_effects_to_json(
    effects: &razzoozle_engine::flower_battle::EffectsState,
) -> serde_json::Value {
    let teams: serde_json::Map<String, serde_json::Value> = effects
        .active
        .iter()
        .map(|(team_id, list)| {
            let arr: Vec<serde_json::Value> = list
                .iter()
                .filter_map(|e| serde_json::to_value(e).ok())
                .collect();
            (team_id.clone(), serde_json::Value::Array(arr))
        })
        .collect();
    let growth: serde_json::Map<String, serde_json::Value> = effects
        .growth_stage
        .iter()
        .map(|(team_id, stage)| (team_id.clone(), serde_json::json!(stage)))
        .collect();
    // Sorted for deterministic snapshot bytes.
    let mut applied: Vec<String> = effects.applied_offers.keys().cloned().collect();
    applied.sort();
    serde_json::json!({
        "teams": teams,
        "growthStage": growth,
        "appliedIds": applied,
        "victoryResolved": effects.victory_resolved,
    })
}

/// Restore effects from snapshot; missing/malformed → empty (defensive for v1–v4).
fn active_effects_from_json(
    value: Option<&serde_json::Value>,
) -> razzoozle_engine::flower_battle::EffectsState {
    use razzoozle_engine::flower_battle::{AppliedEffect, EffectsState};
    use razzoozle_protocol::experience::FlowerBattleEffect;
    use std::collections::HashMap;

    let mut state = EffectsState::new();
    let Some(v) = value else {
        return state;
    };
    if let Some(teams) = v.get("teams").and_then(|t| t.as_object()) {
        for (team_id, arr) in teams {
            let Some(list) = arr.as_array() else {
                continue;
            };
            let parsed: Vec<FlowerBattleEffect> = list
                .iter()
                .filter_map(|item| serde_json::from_value(item.clone()).ok())
                .collect();
            if !parsed.is_empty() {
                state.active.insert(team_id.clone(), parsed);
            }
        }
    }
    if let Some(growth) = v.get("growthStage").and_then(|g| g.as_object()) {
        let mut map = HashMap::new();
        for (team_id, stage_val) in growth {
            if let Some(stage) = stage_val.as_u64() {
                map.insert(team_id.clone(), stage.min(u64::from(u8::MAX)) as u8);
            }
        }
        state.growth_stage = map;
    }
    // Idempotency keys only — full AppliedEffect payload is process-local.
    // Replays after restore short-circuit without re-mutating growth/status.
    if let Some(ids) = v.get("appliedIds").and_then(|a| a.as_array()) {
        for id in ids {
            if let Some(s) = id.as_str() {
                state
                    .applied_offers
                    .entry(s.to_string())
                    .or_insert(AppliedEffect::RestoredIdempotent);
            }
        }
    }
    state.victory_resolved = v
        .get("victoryResolved")
        .or_else(|| v.get("victoryResolutionStarted")) // legacy key tolerance
        .and_then(|b| b.as_bool())
        .unwrap_or(false);
    state
}

/// Serialize pyramid_item_spawns array to JSON (3 spawn state entries per slot).
/// v12 addition: persists slot positions, item IDs, spawn sequences, and granted teams.
fn pyramid_item_spawns_to_json(spawns: &[PyramidSpawnState; 3]) -> serde_json::Value {
    let entries: Vec<serde_json::Value> = spawns
        .iter()
        .map(|spawn| {
            serde_json::json!({
                "slotIndex": spawn.slot_index,
                "step": spawn.step,
                "itemId": spawn.item_id,
                "spawnSeq": spawn.spawn_seq,
                "grantedTeamIds": spawn.granted_team_ids.iter().cloned().collect::<Vec<_>>(),
            })
        })
        .collect();
    serde_json::Value::Array(entries)
}

/// Restore pyramid_item_spawns from JSON; missing/malformed → default slots (defensive for v1–v11).
fn pyramid_item_spawns_from_json(value: Option<&serde_json::Value>) -> [PyramidSpawnState; 3] {
    use razzoozle_protocol::player::ItemTypeId;
    use std::collections::HashSet;

    // Default: initialize all three slots to their fresh defaults
    let mut spawns = [
        PyramidSpawnState::new(0),
        PyramidSpawnState::new(1),
        PyramidSpawnState::new(2),
    ];

    let Some(arr) = value.and_then(|v| v.as_array()) else {
        return spawns;
    };

    // Restore up to 3 slots from the array
    for (idx, item) in arr.iter().take(3).enumerate() {
        if let Some(slot_index) = item.get("slotIndex").and_then(|v| v.as_i64()) {
            if slot_index as usize != idx {
                // Slot indices mismatch; skip this entry (defensive)
                continue;
            }

            let step = item
                .get("step")
                .and_then(|v| v.as_i64())
                .unwrap_or_default() as i32;
            // Saved in the wire spelling. The variant names are an older one.
            let item_id = item
                .get("itemId")
                .and_then(|id| match id.as_str() {
                    Some("Skip") => Some(ItemTypeId::Skip),
                    Some("PushDown") => Some(ItemTypeId::PushDown),
                    _ => ItemTypeId::deserialize(id).ok(),
                })
                .unwrap_or(spawns[idx].item_id);

            let spawn_seq = item.get("spawnSeq").and_then(|v| v.as_u64()).unwrap_or(0) as u32;

            let granted_team_ids: HashSet<String> = item
                .get("grantedTeamIds")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|v| v.as_str().map(|s| s.to_string()))
                        .collect()
                })
                .unwrap_or_default();

            spawns[idx] = PyramidSpawnState {
                slot_index: slot_index as i32,
                step,
                item_id,
                spawn_seq,
                granted_team_ids,
            };
        }
    }

    spawns
}

/// Phase restoration: map saved phase strings back to GamePhase.
/// Resume semantics (mirroring Node's fromSnapshot behavior):
/// - WAIT/ShowRoom → ShowRoom (lobby, no-op on reconnect)
/// - FINISHED → Finished (game over, ready to show results)
/// - Any running state → ShowLeaderboard (safe fallback, preserves currentQuestionIndex for context)
fn restore_phase(phase_str: &str, started: bool) -> GamePhase {
    match phase_str {
        "WAIT" => GamePhase::ShowRoom,
        "SHOW_START" if started => GamePhase::ShowLeaderboard, // Resume at leaderboard
        "SHOW_QUESTION" if started => GamePhase::ShowLeaderboard,
        "SELECT_ANSWER" if started => GamePhase::ShowLeaderboard,
        "SHOW_RESULT" if started => GamePhase::ShowLeaderboard,
        "SHOW_ROUND_RECAP" if started => GamePhase::ShowLeaderboard,
        "SHOW_LEADERBOARD" => GamePhase::ShowLeaderboard,
        "FINISHED" => GamePhase::Finished,
        _ => {
            warn!(
                "Unknown phase string '{}', defaulting to ShowRoom",
                phase_str
            );
            GamePhase::ShowRoom
        }
    }
}

/// Remove avatars above today's size limit, at any depth. Snapshots from before
/// photos were limited hold larger ones, and every device would receive them.
fn drop_oversized_avatars(value: &mut serde_json::Value) {
    match value {
        serde_json::Value::Object(fields) => {
            fields.retain(|key, value| {
                !matches!(key.as_str(), "avatar" | "winnerAvatar")
                    || value
                        .as_str()
                        .is_none_or(|avatar| GameRegistry::validate_avatar(avatar).is_ok())
            });
            fields.values_mut().for_each(drop_oversized_avatars);
        }
        serde_json::Value::Array(items) => items.iter_mut().for_each(drop_oversized_avatars),
        _ => {}
    }
}

/// Snapshots from before `answerWindow` hold the deadline of an open question, its
/// start in the last status, and the file says when it was written. The host can
/// move the deadline, so it only tells the time left. Without them, the time after
/// the last confirmed answer is left.
fn answer_window_of_older_snapshot(
    snap: &serde_json::Value,
    engine: &razzoozle_engine::state::GameState,
    saved_at_ms: Option<i64>,
) -> Option<AnswerWindow> {
    if snap.get("phase")?.as_str()? != "SELECT_ANSWER" || !snap.get("started")?.as_bool()? {
        return None;
    }
    let question = engine.quiz.questions.get(engine.current_question_index)?;
    let question_ms = i64::from(question.time.max(0)) * 1000;
    let answers = engine.current_answers.values();
    let last_answer_ms = answers.map(|answer| answer.response_time_ms).max();
    let last_answer_ms = last_answer_ms.unwrap_or(0);
    let deadline_ms = snap
        .get("answerDeadlineAtServerMs")
        .and_then(|deadline| deadline.as_i64())
        .filter(|deadline| *deadline > 0);
    let remaining_ms = match (deadline_ms, saved_at_ms) {
        (Some(deadline_ms), Some(saved_at_ms)) => deadline_ms - saved_at_ms,
        _ => (question_ms - last_answer_ms).max(1),
    };
    let started_at_ms = snap
        .pointer("/lastManagerStatus/data/questionStartAtServerMs")
        .and_then(|start| start.as_i64());
    let elapsed_ms = match (started_at_ms, saved_at_ms) {
        (Some(started_at_ms), Some(saved_at_ms)) => saved_at_ms - started_at_ms,
        _ => question_ms - remaining_ms,
    };
    Some(AnswerWindow {
        elapsed_ms: elapsed_ms.max(last_answer_ms),
        remaining_ms,
        extra_ms: 0,
    })
}

/// Deserialize a game snapshot back into a Game instance.
/// Returns None if the snapshot is malformed; logs the error but never panics.
///
/// WP-M Fixes:
/// 1. Restores player_token from the separate "playerTokens" map (Cause 1)
/// 2. Restores engine.phase using safe resume semantics (Cause 2)
///
/// W1-1 Fix:
/// 3. Restores in-flight current_answers, answer_order, recap_stats, question_stats, questions_history
///    with backward compatibility (old snapshots without these fields use defaults)
#[cfg(test)]
pub fn game_from_snapshot(snap: &serde_json::Value) -> Option<Game> {
    game_from_snapshot_with_version(snap, SNAPSHOT_VERSION, None)
}

fn game_from_snapshot_with_version(
    snap: &serde_json::Value,
    snapshot_version: u32,
    saved_at_ms: Option<i64>,
) -> Option<Game> {
    // Players, stored statuses and results all carry avatars.
    let mut snap = snap.clone();
    drop_oversized_avatars(&mut snap);
    let snap = &snap;
    let game_id = snap.get("gameId")?.as_str()?.to_string();
    let invite_code = snap.get("inviteCode")?.as_str()?.to_string();
    let manager_client_id = snap
        .get("managerClientId")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let owner_user_id = snap.get("ownerUserId").and_then(|v| v.as_i64());
    // OLD snapshots (pre-Wave-1) omit classId → restore as free-join (None).
    let class_id = snap.get("classId").and_then(|v| v.as_i64());
    let host_token = snap.get("hostToken")?.as_str()?.to_string();
    let auto_mode = snap.get("autoMode")?.as_bool()?;
    let mut players: Vec<razzoozle_protocol::player::Player> =
        serde_json::from_value(snap.get("players")?.clone()).ok()?;
    let mut starting_teams = snap
        .get("startingTeams")
        .and_then(|value| serde_json::from_value(value.clone()).ok())
        // Older snapshots have only the saved roster to identify their teams.
        .unwrap_or_else(|| {
            TEAMS.map(|team| players.iter().any(|p| p.team_id.as_deref() == Some(team)))
        });
    let quiz: razzoozle_protocol::quizz::Quizz =
        serde_json::from_value(snap.get("quizz")?.clone()).ok()?;

    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64;

    // WP-M Fix 1: Restore player tokens from the separate "playerTokens" map
    let player_tokens: std::collections::HashMap<String, String> = snap
        .get("playerTokens")
        .and_then(|v| serde_json::from_value(v.clone()).ok())
        .unwrap_or_default();

    let window_participants = snap
        .get("windowParticipants")
        .and_then(|ids| serde_json::from_value(ids.clone()).ok())
        // Not in it: whoever was connected when it was written.
        .or_else(|| {
            let connected = players.iter().filter(|player| player.connected);
            Some(connected.map(|player| player.client_id.clone()).collect())
        });

    for player in &mut players {
        if let Some(token) = player_tokens.get(&player.id) {
            player.player_token = Some(token.clone());
        }
        if let Some(identifier) = snap
            .get("playerIdentifierHashes")
            .and_then(|hashes| hashes.get(&player.id))
            .and_then(serde_json::Value::as_str)
        {
            player.identifier_hash = Some(identifier.to_owned());
        }
        // No socket survives a restart. A slot restored as connected would keep
        // the game from ever being reaped; player:reconnect sets it again.
        if player.is_bot != Some(true) {
            player.connected = false;
        }
    }

    // Create the engine with the restored quiz and players
    let mut engine = razzoozle_engine::state::GameState::new(quiz, players.clone());
    engine.game_counters = snap
        .get("gameCounters")
        .and_then(|value| serde_json::from_value(value.clone()).ok())
        .unwrap_or_default();
    if let Some(config) = snap
        .get("achievementsConfig")
        .and_then(serde_json::Value::as_object)
    {
        engine.set_achievements_config(razzoozle_engine::achievements::merge_config(config));
    }

    // Restore the current question index if available
    if let Some(idx) = snap.get("currentQuestionIndex").and_then(|v| v.as_u64()) {
        engine.current_question_index = idx as usize;
    }

    // WP-M Fix 2: Restore engine.phase using safe resume semantics
    let started = snap
        .get("started")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    if let Some(phase_str) = snap.get("phase").and_then(|v| v.as_str()) {
        engine.phase = restore_phase(phase_str, started);
    }

    // W1-M2: Restore selected_modes from snapshot
    // v3: experienceMode; v1/v2 snapshots omit it → None (classic default).
    let selected_modes = snap
        .get("selectedModes")
        .map(|v| {
            let scoring_mode = v
                .get("scoringMode")
                .and_then(|s| s.as_str())
                .map(|s| s.to_string());
            let team_mode = v.get("teamMode").and_then(|b| b.as_bool());
            let klassen = v.get("klassen").and_then(|b| b.as_bool());
            let end_screen = v
                .get("endScreen")
                .and_then(|e| e.as_str())
                .and_then(|es| match es {
                    "top3" => Some(razzoozle_protocol::game::EndScreen::Top3),
                    "private" => Some(razzoozle_protocol::game::EndScreen::Private),
                    "full" => Some(razzoozle_protocol::game::EndScreen::Full),
                    _ => None,
                });
            let experience_mode = v
                .get("experienceMode")
                .and_then(|e| e.as_str())
                .and_then(|em| match em {
                    "classic" => Some(razzoozle_protocol::game::ExperienceMode::Classic),
                    "pyramidClimb" => Some(razzoozle_protocol::game::ExperienceMode::PyramidClimb),
                    "deepSeaEscape" => {
                        Some(razzoozle_protocol::game::ExperienceMode::DeepSeaEscape)
                    }
                    "flowerBattle" => Some(razzoozle_protocol::game::ExperienceMode::FlowerBattle),
                    _ => None,
                });
            // v4 field; absent on v1–v3 → SelfAssign (serde default)
            let team_assignment = match v.get("teamAssignment").and_then(|t| t.as_str()) {
                Some("auto") => razzoozle_protocol::game::TeamAssignment::Auto,
                _ => razzoozle_protocol::game::TeamAssignment::SelfAssign,
            };
            razzoozle_protocol::game::SelectedModes {
                scoring_mode,
                team_mode,
                klassen,
                end_screen,
                round_recap: v.get("roundRecap").and_then(|value| value.as_bool()),
                participant_cap: v.get("participantCap").and_then(|p| p.as_i64()),
                experience_mode,
                team_assignment,
                leaderboard: v
                    .get("leaderboard")
                    .and_then(|value| Deserialize::deserialize(value).ok()),
                time_limit: v.get("timeLimit").and_then(|value| value.as_bool()),
                team_count: v
                    .get("teamCount")
                    .and_then(|value| value.as_u64())
                    .filter(|count| (2..=4).contains(count))
                    .map(|count| count as u8),
            }
        })
        .unwrap_or(razzoozle_protocol::game::SelectedModes {
            scoring_mode: None,
            team_mode: None,
            klassen: None,
            end_screen: None,
            round_recap: None,
            participant_cap: None,
            experience_mode: None,
            team_assignment: Default::default(),
            leaderboard: None,
            time_limit: None,
            team_count: None,
        });
    engine.set_time_limit(selected_modes.time_limit_enabled());
    if selected_modes.scoring_mode.as_deref() == Some("accuracy") {
        engine.set_scoring_mode(ScoringMode::Accuracy);
    }
    engine.set_randomize_answers(
        snap.get("randomizeAnswers")
            .and_then(|value| value.as_bool())
            .unwrap_or_default(),
    );

    // W1-1 Fix: Restore in-flight answers with backward compatibility
    if let Some(answers_array) = snap.get("currentAnswers").and_then(|v| v.as_array()) {
        for answer_obj in answers_array {
            if let (Some(client_id), Some(answer_input_obj), Some(response_time_ms)) = (
                answer_obj.get("clientId").and_then(|v| v.as_str()),
                answer_obj.get("answerInput").and_then(|v| v.as_object()),
                answer_obj.get("responseTimeMs").and_then(|v| v.as_i64()),
            ) {
                // Manually deserialize AnswerInput from JSON object
                let answer_key = answer_input_obj.get("answerKey").and_then(|v| v.as_f64());
                let answer_keys = answer_input_obj
                    .get("answerKeys")
                    .and_then(|v| v.as_array())
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|v| v.as_i64().map(|k| k as i32))
                            .collect()
                    });
                let answer_text = answer_input_obj
                    .get("answerText")
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string());

                engine.current_answers.insert(
                    client_id.to_string(),
                    razzoozle_engine::state::Answer {
                        answer_input: razzoozle_engine::eval::AnswerInput {
                            answer_key,
                            answer_keys,
                            answer_text,
                        },
                        response_time_ms,
                        time_adjustment_secs: answer_obj
                            .get("timeAdjustmentSecs")
                            .and_then(|v| v.as_i64())
                            .unwrap_or(0),
                        opaque_item_ids: answer_obj
                            .get("opaqueItemIds")
                            .and_then(|v| v.as_bool())
                            .unwrap_or(false),
                    },
                );
            }
        }
    }

    // W1-1 Fix: Restore answer_order (pre-reveal order of submissions)
    if let Some(order_array) = snap.get("answerOrder").and_then(|v| v.as_array()) {
        engine.answer_order = order_array
            .iter()
            .filter_map(|v| v.as_str().map(|s| s.to_string()))
            .collect();
    }

    let answer_window = snap
        .get("answerWindow")
        .and_then(|window| AnswerWindow::deserialize(window).ok())
        .or_else(|| answer_window_of_older_snapshot(snap, &engine, saved_at_ms));
    if let Some(window) = answer_window {
        engine.answer_time_adjustment_secs = snap
            .get("answerTimeAdjustmentSecs")
            .and_then(serde_json::Value::as_i64)
            .unwrap_or(0);
        if window.remaining_ms <= 0 {
            // Time was up, only the reveal was missing (FlowerBattle target vote).
            engine.phase = GamePhase::SelectAnswer;
        }
    }

    // W1-1 Fix: Restore recap_stats (per-player statistics collected across all questions)
    if let Some(stats_array) = snap.get("recapStats").and_then(|v| v.as_array()) {
        for stat_obj in stats_array {
            if let Some(player_id) = stat_obj.get("playerId").and_then(|v| v.as_str()) {
                let stat = razzoozle_engine::state::RecapStat {
                    username: stat_obj
                        .get("username")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string(),
                    fastest_ms: stat_obj.get("fastestMs").and_then(|v| v.as_i64()),
                    peak_streak: stat_obj
                        .get("peakStreak")
                        .and_then(|v| v.as_i64())
                        .unwrap_or(0) as i32,
                    correct: stat_obj
                        .get("correct")
                        .and_then(|v| v.as_i64())
                        .unwrap_or(0) as i32,
                    wrong: stat_obj.get("wrong").and_then(|v| v.as_i64()).unwrap_or(0) as i32,
                    partial: stat_obj
                        .get("partial")
                        .and_then(|v| v.as_i64())
                        .unwrap_or(0) as i32,
                    answered: stat_obj
                        .get("answered")
                        .and_then(|v| v.as_i64())
                        .unwrap_or(0) as i32,
                    missed: stat_obj.get("missed").and_then(|v| v.as_i64()).unwrap_or(0) as i32,
                    best_climb: stat_obj
                        .get("bestClimb")
                        .and_then(|v| v.as_i64())
                        .unwrap_or(0) as i32,
                    worst_rank_ever: stat_obj
                        .get("worstRankEver")
                        .and_then(|v| v.as_i64())
                        .unwrap_or(0) as i32,
                    achievement_ids: stat_obj
                        .get("achievementIds")
                        .and_then(|v| v.as_array())
                        .map(|arr| {
                            arr.iter()
                                .filter_map(|v| v.as_str().map(|s| s.to_string()))
                                .collect()
                        })
                        .unwrap_or_default(),
                    lucky_guess: stat_obj
                        .get("luckyGuess")
                        .and_then(|v| v.as_bool())
                        .unwrap_or(false),
                };
                engine.recap_stats.insert(player_id.to_string(), stat);
            }
        }
    }

    // W1-1 Fix: Restore question_stats (per-question statistics)
    if let Some(stats_array) = snap.get("questionStats").and_then(|v| v.as_array()) {
        for stat_obj in stats_array {
            if let Some(question_index) = stat_obj.get("questionIndex").and_then(|v| v.as_i64()) {
                let stat = razzoozle_engine::state::QuestionStat {
                    correct: stat_obj
                        .get("correct")
                        .and_then(|v| v.as_i64())
                        .unwrap_or(0) as i32,
                    total: stat_obj.get("total").and_then(|v| v.as_i64()).unwrap_or(0) as i32,
                };
                engine.question_stats.insert(question_index as i32, stat);
            }
        }
    }

    // W1-1 Fix: Restore questions_history (full history of question results)
    if let Ok(history) = serde_json::from_value(
        snap.get("questionsHistory")
            .cloned()
            .unwrap_or_else(|| serde_json::json!([])),
    ) {
        engine.questions_history = history;
    }
    engine.result_player_ids = snap
        .get("resultPlayerIds")
        .and_then(|ids| serde_json::from_value(ids.clone()).ok())
        .unwrap_or_default();

    let real_player_ids: std::collections::HashSet<String> = players
        .iter()
        .filter(|player| player.is_bot != Some(true))
        .map(|player| player.client_id.clone())
        .collect();
    // Collecting came with v12. Before that, nobody had more than the first one.
    let most_items = if snapshot_version < 12 {
        1
    } else {
        PlayerItemInventory::MAX_COUNT
    };
    let mut player_item_inventories: std::collections::HashMap<String, PlayerItemInventory> = snap
        .get("playerItemInventories")
        .and_then(|value| serde_json::from_value(value.clone()).ok())
        .filter(
            |inventories: &std::collections::HashMap<String, PlayerItemInventory>| {
                inventories
                    .values()
                    .all(|items| items.skip <= most_items && items.push_down <= most_items)
            },
        )
        .unwrap_or_default();
    player_item_inventories.retain(|client_id, _| real_player_ids.contains(client_id));
    let missing_inventory = if snapshot_version < 11 {
        PlayerItemInventory::default()
    } else {
        PlayerItemInventory {
            skip: 0,
            push_down: 0,
        }
    };
    for client_id in &real_player_ids {
        player_item_inventories
            .entry(client_id.clone())
            .or_insert(missing_inventory);
    }
    let mut pyramid_skipped_question_by_player: std::collections::HashMap<String, usize> = snap
        .get("pyramidSkippedQuestionByPlayer")
        .and_then(|value| serde_json::from_value(value.clone()).ok())
        .unwrap_or_default();
    pyramid_skipped_question_by_player.retain(|client_id, _| real_player_ids.contains(client_id));
    let pyramid_push_down_steps = snap
        .get("pyramidPushDownSteps")
        .and_then(|value| serde_json::from_value(value.clone()).ok())
        .unwrap_or_default();

    let snapshot_instance_id = super::game::SNAPSHOT_INSTANCE_ID.clone();
    if let Some(saved_id) = snap.get("snapshotInstanceId").and_then(|v| v.as_str()) {
        if saved_id != snapshot_instance_id {
            warn!(
                snapshot_instance_id = saved_id,
                server_instance_id = %snapshot_instance_id,
                "Restoring snapshot from a different server instance"
            );
        }
    }

    let votes = SavedFlowerVotes::deserialize(snap).unwrap_or_default();
    let leaderboard_view = selected_modes.leaderboard_mode();
    let paused_state = SavedPause::from_snapshot(snap).map(|(phase, mut pause)| {
        engine.phase = phase;
        match &mut pause.status {
            GameStatus::ShowQuestion(data) => {
                engine.current_display_order = data.display_order.clone();
            }
            GameStatus::ShowLeaderboard(data) => {
                data.view.get_or_insert(leaderboard_view);
            }
            _ => {}
        }
        (pause.status, pause.remaining)
    });
    let team_count = selected_modes.team_count();
    if engine.phase == GamePhase::ShowRoom && team_count < TEAMS.len() {
        let changes =
            crate::socket::manager::balance_teams::plan_closed_lobby_teams(&players, team_count);
        if !changes.is_empty() {
            crate::socket::manager::balance_teams::apply_team_changes(
                &mut players,
                &mut engine.players,
                &changes,
            );
            starting_teams = TEAMS.map(|team| {
                players
                    .iter()
                    .any(|player| player.team_id.as_deref() == Some(team))
            });
        }
    }
    let player_cap_value = selected_modes.participant_cap.map(|u| u as usize);
    let mut game = Game {
        game_id,
        invite_code,
        manager_socket_id: String::new(), // Will be re-bound on reconnect
        owner_user_id,
        create_request: None,
        class_id,
        manager_client_id,
        manager_session: None,
        console_detached_at_ms: snap.get("consoleDetachedAtMs").and_then(|v| v.as_u64()),
        host_token,
        snapshot_instance_id,
        players,
        engine,
        created_at_ms: snap
            .get("createdAtMs")
            .and_then(|v| v.as_u64())
            .unwrap_or(now),
        last_activity_ms: now,
        low_latency: snap
            .get("lowLatency")
            .and_then(|v| v.as_bool())
            .unwrap_or(false),
        quiz_id: snap
            .get("quizId")
            .and_then(|v| v.as_str())
            .unwrap_or_default()
            .to_string(),
        low_latency_config: snap
            .get("lowLatencyConfig")
            .cloned()
            .unwrap_or_else(|| serde_json::json!({"enabled": false})),
        server_seq: 0,
        auto_mode,
        cooldown_abort: None,
        paused: paused_state.is_some(),
        paused_at_ms: paused_state.as_ref().map(|_| now as i64),
        paused_state,
        auto_wait: None,
        auto_deadline: None,
        last_manager_status: None,
        last_display_status: None,
        terminal_view: snap
            .get("terminalView")
            .and_then(|value| serde_json::from_value(value.clone()).ok()),
        final_results_projection: snap
            .get("finalResultsProjection")
            .and_then(|value| serde_json::from_value(value.clone()).ok()),
        experience_revision: AtomicI32::new(
            snap.get("experienceRevision")
                .and_then(|value| value.as_i64())
                .and_then(|value| i32::try_from(value).ok())
                .unwrap_or(0),
        ),
        deadline_ms: 0,
        deadline_instant: None,
        removal_signal: Some(tokio::sync::watch::Sender::new(())),
        question_start_at_server_ms: 0,
        interrupted_question: answer_window.filter(|window| window.remaining_ms > 0),
        window_participants,
        pause_resume: std::sync::Arc::new(tokio::sync::Notify::new()),
        last_show_result_data: snap
            .get("pausedPlayerResults")
            .and_then(|results| serde_json::from_value(results.clone()).ok())
            .unwrap_or_default(),
        answer_count_push_pending: false,
        team_roster_push_pending: false,
        bot_manager: Some(Arc::new(crate::bot::BotManager::new())),
        temp_round_recap: None,
        shuffled_chunks: None,
        shuffled_items: None,
        selected_modes,
        player_cap: player_cap_value,
        flower_battle_votes: votes.flower_battle_votes,
        flower_battle_previous_attacker: votes.flower_battle_previous_attacker,
        // WP #932: activeEffects roundtrip (v5); missing key → empty (v1–v4).
        flower_battle_effects: active_effects_from_json(snap.get("activeEffects")),
        // WP #933: offers/sun/winners (v6); missing → empty (v1–v5).
        flower_battle_offers: flower_battle_offers_from_json(snap.get("flowerBattleOffers")),
        flower_battle_sun_points: flower_battle_sun_points_from_json(
            snap.get("flowerBattleSunPoints"),
        ),
        // WP #978: v8 persisted LWW counter; v1–v7 snapshots start at zero.
        flower_battle_player_status_revision: snap
            .get("flowerBattlePlayerStatusRevision")
            .and_then(|value| value.as_u64())
            .unwrap_or(0),
        flower_battle_winner_team_ids: snap
            .get("flowerBattleWinnerTeamIds")
            .and_then(|v| serde_json::from_value(v.clone()).ok()),
        deep_sea_failed: snap["deepSeaFailed"].as_bool().unwrap_or(false),
        finale_study: Arc::new(tokio::sync::OnceCell::new_with(
            snap["studyAllowed"].as_bool().map(|allowed| {
                Some(crate::http::solo::FinaleStudy {
                    allowed,
                    quiz_visible: snap["studyQuizVisible"].as_bool().unwrap_or(false),
                })
            }),
        )),
        finish_broadcast_done: finale_broadcast_done(snap)
            .unwrap_or_else(|| snap.get("phase").and_then(|v| v.as_str()) == Some("FINISHED")),
        // WP #939A: garden-background seed (v7); v1–v6 snapshots omit it →
        // safe static default (0), never re-rolled at restore time so a
        // restore stays idempotent/deterministic given the same raw snapshot.
        flower_battle_seed: snap
            .get("flowerBattleSeed")
            .and_then(|v| v.as_u64())
            .unwrap_or(0),
        flower_battle_settings: snap
            .get("flowerBattleSettings")
            .and_then(|value| serde_json::from_value(value.clone()).ok())
            .unwrap_or_default(),
        // WP-SEASON-0/4: seasonState (v9); v1–v8 snapshots omit it → safe
        // default (SeasonMode::Off, all counters/sets empty), never a crash.
        season_state: snap
            .get("seasonState")
            .and_then(|v| serde_json::from_value(v.clone()).ok())
            .unwrap_or_default(),
        // WP conf-1: open wagers return with the question, so the reveal after a
        // restart scores the whole round. A resolved round keeps only its balance.
        pyramid_confidence_votes: snap
            .get("pyramidConfidenceVotes")
            .and_then(|v| serde_json::from_value(v.clone()).ok())
            .unwrap_or_default(),
        pyramid_confidence_points: snap
            .get("pyramidConfidencePoints")
            .and_then(|value| serde_json::from_value(value.clone()).ok())
            .unwrap_or_default(),
        pyramid_confidence_results: std::collections::HashMap::new(),
        pyramid_confidence_resolved: false,
        player_item_inventories,
        pyramid_skipped_question_by_player,
        pyramid_push_down_steps,
        // v13: Question order seed + shuffled indices (WP #476); v1–v12 omit → None.
        question_order_seed: snap.get("questionOrderSeed").and_then(|v| v.as_u64()),
        shuffled_question_indices: snap
            .get("shuffledQuestionIndices")
            .and_then(|v| serde_json::from_value(v.clone()).ok()),
        pyramid_item_spawns: pyramid_item_spawns_from_json(snap.get("pyramidItemSpawns")),
        starting_teams,
        display_pairings: snap
            .get("displayPairings")
            .and_then(|value| serde_json::from_value(value.clone()).ok())
            .unwrap_or_default(),
        display_muted: snap.get("displayMuted").and_then(|value| value.as_bool()),
        display_recap: None,
    };

    // Finished snapshots from before growth ranking can still be replayed.
    let flower_standings = (game.engine.phase == GamePhase::Finished
        && game.finish_broadcast_done
        && snap["activeEffects"]["growthStage"].is_object()
        && game
            .final_results_projection
            .as_ref()
            .is_none_or(|results| {
                results
                    .team_standings
                    .as_ref()
                    .is_none_or(|teams| teams.iter().any(|team| team.rank.is_none()))
            })
        && game.selected_modes.experience_mode
            == Some(razzoozle_protocol::game::ExperienceMode::FlowerBattle))
    .then(|| crate::socket::lifecycle::flower_battle_tick::final_team_standings(&game))
    .filter(|standings| !standings.is_empty());
    if let Some(standings) = &flower_standings {
        crate::socket::lifecycle::flower_battle_tick::resolve_winners(&mut game, standings);
    }

    // Older terminal caches can still contain bots marked in the roster.
    let bot_names: std::collections::HashSet<_> = game
        .players
        .iter()
        .filter(|player| player.is_bot == Some(true))
        .map(|player| player.username.as_str())
        .collect();
    if let Some(results) = game.final_results_projection.as_mut() {
        if game.selected_modes.end_screen == Some(razzoozle_protocol::game::EndScreen::Private) {
            results.player_rank = None;
        }
        results
            .display_results
            .retain(|player| !bot_names.contains(player.username.as_str()));
        let ranks: Vec<_> = razzoozle_engine::scoring::competition_ranks(
            results.display_results.iter().map(|player| player.points),
        )
        .collect();
        for (player, rank) in results.display_results.iter_mut().zip(ranks) {
            player.rank = rank;
        }
        if let Some(standings) = &flower_standings {
            results.team_standings = Some(standings.clone());
            results.winner_team_ids = game.flower_battle_winner_team_ids.clone();
        }
        // Results saved before they named the winners: the game still knows them.
        if results.winner_team_ids.is_none() {
            results.winner_team_ids = game.flower_battle_winner_team_ids.clone();
        }
    }

    // Older snapshots only saved the PAUSED screen, without a resumable pause.
    if let Some(status_obj) = snap.get("lastManagerStatus") {
        if let (Some(name_val), Some(data)) = (status_obj.get("name"), status_obj.get("data")) {
            if let Some(status) = Status::deserialize(name_val)
                .ok()
                .filter(|status| *status != Status::Paused || game.paused)
            {
                game.last_manager_status = Some((status, data.clone()));
            }
        }
    }
    if let Some(status_obj) = snap.get("lastDisplayStatus") {
        if let (Some(name_val), Some(data)) = (status_obj.get("name"), status_obj.get("data")) {
            if let Some(status) = Status::deserialize(name_val)
                .ok()
                .filter(|status| *status != Status::Paused || game.paused)
            {
                game.last_display_status = Some((status, data.clone()));
            }
        }
    }
    for status in [&mut game.last_manager_status, &mut game.last_display_status] {
        if let Some((Status::ShowLeaderboard, serde_json::Value::Object(data))) = status {
            data.entry("view")
                .or_insert_with(|| serde_json::json!(leaderboard_view));
        }
        if let Some((Status::Finished, data)) = status {
            if data.get("endScreen").and_then(|v| v.as_str()) == Some("private") {
                if let Some(results) = game.final_results_projection.as_mut() {
                    results.player_rank = None;
                }
            }
            if let Some(standings) = &flower_standings {
                if data.is_object() {
                    data["teamStandings"] = serde_json::json!(standings);
                }
            }
            if let Some(top) = data
                .get_mut("top")
                .and_then(serde_json::Value::as_array_mut)
            {
                top.retain(|row| {
                    row["username"]
                        .as_str()
                        .is_none_or(|name| !bot_names.contains(name))
                });
            }
        }
    }

    // Before RF8 the recorded answering status contained the authored IDs.
    // Restore the playable version before any socket can replay that status.
    if let Some((Status::SelectAnswer, data)) = &mut game.last_manager_status {
        let index = game.engine.current_question_index;
        let items = game
            .engine
            .quiz
            .questions
            .get(index)
            .filter(|question| {
                question.r#type == Some(razzoozle_protocol::quizz::QuestionType::Sequencing)
            })
            .and_then(|question| question.items.as_deref());
        if let Some(items) = items {
            let wire = crate::http::solo::shuffled_sequencing_items(&game.game_id, index, items);
            if data.is_object() {
                data["shuffledItems"] = serde_json::json!(wire);
            }
            if let Some((Status::SelectAnswer, data)) = &mut game.last_display_status {
                if data["shuffledItems"].is_array() {
                    data["shuffledItems"] = serde_json::json!(wire);
                }
            }
            game.shuffled_items = Some(wire);
        }
    }

    if let Some(frozen_at) = votes.flower_battle_votes_at_ms {
        game.resume_flower_votes(frozen_at, now as i64);
    }
    if game.paused
        && matches!(
            game.engine.phase,
            GamePhase::ShowResult | GamePhase::ShowLeaderboard
        )
    {
        // Accept a confirmed click even if it arrives before the restored task polls.
        game.arm_abort();
    }

    Some(game)
}

/// Whether the finale went out, or `None` for older snapshots without the flag.
/// A marker without its results projection is an unfinished finale: a late
/// display would find no result to show.
fn finale_broadcast_done(snap: &serde_json::Value) -> Option<bool> {
    let done = snap.get("finishBroadcastDone")?.as_bool()?;
    Some(
        done && snap
            .get("finalResultsProjection")
            .is_some_and(|projection| FinalResultsProjection::deserialize(projection).is_ok()),
    )
}

/// How a snapshot-restored game should resume its per-game lifecycle task
/// (BLOCKER #12). Derived from the RAW snapshot — which still carries the true
/// running phase — even though `game_from_snapshot` collapses `engine.phase` to
/// a safe ShowLeaderboard baseline for reconnect. `None` for lobby/finished
/// snapshots (nothing to drive forward).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ResumePlan {
    pub game_id: String,
    /// Question index the resumed lifecycle loop opens first.
    pub start_index: usize,
    /// Resume directly at the finale after the last question or a pending finish.
    pub finish_now: bool,
}

/// Classify how a restored game must resume, from the raw snapshot's TRUE phase.
///
/// Pre-reveal phases (SHOW_START/SHOW_QUESTION/SELECT_ANSWER) replay the
/// in-flight question: its points were not applied yet (reveal applies them), so
/// re-opening it is correct and cannot double-count. Confirmed answers stay, and
/// the answer window continues with the time it had left. If it was already
/// closed, the question goes straight to its reveal.
///
/// Post-reveal phases (SHOW_RESULT/SHOW_ROUND_RECAP/SHOW_LEADERBOARD) already
/// scored question `index` (points are persisted in the players), so we advance
/// PAST it to the next question — or finish when it was the last one — to avoid
/// re-revealing and double-counting it.
///
/// FINISHED with the broadcast pending or incomplete → repeat the finale. The
/// result was saved first, and the crash came before the broadcast was on record.
///
/// Lobby (WAIT) / other FINISHED / unknown → `None` (no lifecycle to resume).
pub fn resume_plan_from_snapshot(snap: &serde_json::Value) -> Option<ResumePlan> {
    let game_id = snap.get("gameId")?.as_str()?.to_string();
    let started = snap
        .get("started")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    if !started {
        return None;
    }
    let phase = snap.get("phase")?.as_str()?;
    let index = snap
        .get("currentQuestionIndex")
        .and_then(|v| v.as_u64())
        .unwrap_or(0) as usize;
    let total = snap
        .get("quizz")
        .and_then(|q| q.get("questions"))
        .and_then(|q| q.as_array())
        .map(|a| a.len())
        .unwrap_or(0);

    if SavedPause::from_snapshot(snap).is_some() {
        return Some(ResumePlan {
            game_id,
            start_index: index,
            finish_now: false,
        });
    }
    match phase {
        "SHOW_START" | "SHOW_QUESTION" | "SELECT_ANSWER" => Some(ResumePlan {
            game_id,
            start_index: index,
            finish_now: false,
        }),
        "SHOW_RESULT" | "SHOW_ROUND_RECAP" | "SHOW_LEADERBOARD" => {
            if index + 1 >= total {
                Some(ResumePlan {
                    game_id,
                    start_index: index,
                    finish_now: true,
                })
            } else {
                Some(ResumePlan {
                    game_id,
                    start_index: index + 1,
                    finish_now: false,
                })
            }
        }
        // Older snapshots without the flag stay as they are.
        "FINISHED" if finale_broadcast_done(snap) == Some(false) => Some(ResumePlan {
            game_id,
            start_index: index,
            finish_now: true,
        }),
        _ => None,
    }
}

/// Held from reading the games until the rename. An older state must not replace
/// a newer file, and all writers share one temp file.
static SNAPSHOT_WRITE_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

#[cfg(test)]
type FinaleRenameBarrier = (
    tokio::sync::oneshot::Sender<()>,
    std::sync::mpsc::Receiver<()>,
);
#[cfg(test)]
pub(super) static BEFORE_FINALE_RENAME: std::sync::Mutex<Option<FinaleRenameBarrier>> =
    std::sync::Mutex::new(None);

/// Save all in-flight games to disk. Filters out trivially-empty games (no players, not started).
/// Atomic write via temp file + rename to prevent corruption on crash mid-write.
/// Crash-guarded: a write failure logs a warning but never throws.
pub(crate) async fn save_snapshot(
    registry: &RwLock<GameRegistry>,
) -> Result<Vec<Arc<PendingGameResult>>, String> {
    save_snapshot_impl(registry, false).await
}

pub(crate) async fn save_finale_snapshot(registry: &RwLock<GameRegistry>) -> Result<(), String> {
    let pending = save_snapshot_impl(registry, true).await?;
    if !pending.is_empty() {
        registry.read().await.finale_snapshot_saved.notify_one();
    }
    Ok(())
}

/// Checkpoint the registry and return the durably saved results still awaiting persistence.
pub(crate) async fn save_shutdown_snapshot(
    registry: &RwLock<GameRegistry>,
    result_task: Option<tokio::task::JoinHandle<()>>,
) -> Vec<Arc<PendingGameResult>> {
    if let Some(task) = result_task {
        // Protect current games and the outbox before a slow database can delay shutdown.
        if let Err(error) = save_finale_snapshot(registry).await {
            warn!("Failed to save snapshot before draining results: {}", error);
        }
        if let Err(error) = task.await {
            warn!("Result task stopped unexpectedly: {}", error);
        }
    }
    // Record any acknowledgements received while the result task drained.
    match save_snapshot_impl(registry, true).await {
        Ok(pending) => {
            info!("Final snapshot saved");
            pending
        }
        Err(error) => {
            warn!("Failed to save final snapshot: {}", error);
            Vec::new()
        }
    }
}

async fn save_snapshot_impl(
    registry: &RwLock<GameRegistry>,
    durable: bool,
) -> Result<Vec<Arc<PendingGameResult>>, String> {
    let (mut registry, write_guard) = loop {
        let write_guard = SNAPSHOT_WRITE_LOCK.lock().await;
        if let Ok(registry) = registry.try_write() {
            break (registry, write_guard);
        }
        drop(write_guard);
        // Back off while the registry is busy without holding either guard.
        tokio::time::sleep(Duration::from_millis(1)).await;
    };
    let (payload, pending_results) = {
        let GameRegistry {
            games_by_id,
            result_outbox,
            ..
        } = &mut *registry;
        let mut games = Vec::new();
        for game_ref in games_by_id.values() {
            let game = GameRegistry::lock_game_recover(game_ref);
            GameRegistry::queue_result(result_outbox, &game, None);
            if game.engine.phase != GamePhase::ShowRoom
                || !game.players.is_empty()
                || game.console_detached_at_ms.is_some()
            {
                games.push(game_to_snapshot(&game));
            }
        }
        let pending_results: Vec<_> = result_outbox.values().filter_map(Clone::clone).collect();
        let payload = serde_json::json!({
            "version": SNAPSHOT_VERSION,
            "savedAt": std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_millis())
                .unwrap_or(0),
            "games": games,
            "pendingResults": pending_results.iter().map(Arc::as_ref).collect::<Vec<_>>(),
        });
        (payload, pending_results)
    };
    drop(registry);

    // Periodic checkpoints must preserve the durability of an unconfirmed result.
    let durable = durable || !pending_results.is_empty();
    let file = snapshot_file();
    // A finale may time out while the disk is busy. The writer keeps its guard
    // until the blocking operation ends, even when the caller has stopped waiting.
    tokio::task::spawn_blocking(move || {
        let _write_guard = write_guard;
        let dir = file.parent().expect("snapshot file has a directory");
        fs::create_dir_all(dir).map_err(|e| format!("Failed to create snapshot directory: {e}"))?;
        let tmp = file.with_extension("json.tmp");
        let payload = serde_json::to_vec(&payload).map_err(|e| e.to_string())?;
        let mut temp_file = fs::File::create(&tmp)
            .map_err(|e| format!("Failed to create snapshot temp file: {e}"))?;
        temp_file
            .write_all(&payload)
            .map_err(|e| format!("Failed to write snapshot temp file: {e}"))?;
        if durable {
            temp_file
                .sync_all()
                .map_err(|e| format!("Failed to sync finale snapshot file: {e}"))?;
            #[cfg(test)]
            {
                let barrier = BEFORE_FINALE_RENAME.lock().unwrap().take();
                if let Some((ready, release)) = barrier {
                    ready.send(()).ok();
                    release.recv().ok();
                }
            }
        }
        drop(temp_file);
        fs::rename(&tmp, &file).map_err(|e| format!("Failed to rename snapshot temp file: {e}"))?;
        if durable {
            fs::File::open(dir)
                .and_then(|directory| directory.sync_all())
                .map_err(|e| format!("Failed to sync finale snapshot directory: {e}"))?;
            // The snapshot directory can be new on the first write.
            if let Some(parent) = dir.parent().filter(|path| !path.as_os_str().is_empty()) {
                fs::File::open(parent)
                    .and_then(|directory| directory.sync_all())
                    .map_err(|e| format!("Failed to sync finale snapshot parent directory: {e}"))?;
            }
        }
        Ok(pending_results)
    })
    .await
    .map_err(|e| format!("Snapshot writer failed: {e}"))?
}

/// Retry each write from the saved snapshot once per pass. This keeps the
/// result ID durable before any insert, including IDs assigned on v14 restore.
pub(crate) async fn persist_pending_results(
    registry: &RwLock<GameRegistry>,
    pool: &Option<sqlx::PgPool>,
    pending: Vec<Arc<PendingGameResult>>,
) {
    for result in pending {
        match tokio::time::timeout(Duration::from_secs(5), result.persist(pool)).await {
            Ok(Ok(())) => registry.write().await.acknowledge_result(&result.game_id),
            Ok(Err(error)) => warn!(
                "Result persistence failed for gameId={}: {}",
                result.game_id, error
            ),
            Err(_) => warn!("Result persistence timed out for gameId={}", result.game_id),
        }
    }
}

#[derive(Default)]
pub(super) struct RestoredSnapshot {
    pub(super) games: Vec<(Game, Option<ResumePlan>)>,
    pub(super) pending_results: Vec<PendingGameResult>,
}

/// Load games from the snapshot file on boot. Returns each loaded game (detached,
/// no socket bindings) paired with its lifecycle `ResumePlan` (`None` unless the
/// game was restored mid-flight and needs its lifecycle task re-spawned).
/// Pending writes restore separately, even when their games have been removed.
/// Missing, corrupt or unsupported snapshots restore no games or pending writes.
pub(super) async fn load_snapshot() -> RestoredSnapshot {
    let file = snapshot_file();

    if !file.exists() {
        return RestoredSnapshot::default();
    }

    let raw = match tokio::fs::read_to_string(&file).await {
        Ok(content) => content,
        Err(e) => {
            warn!("Failed to read snapshot file: {}", e);
            return RestoredSnapshot::default();
        }
    };

    let parsed: serde_json::Value = match serde_json::from_str(&raw) {
        Ok(v) => v,
        Err(e) => {
            warn!("Corrupt snapshot file (JSON parse failed), ignoring: {}", e);
            return RestoredSnapshot::default();
        }
    };

    // Accept every published schema through the current version. Older
    // snapshots restore with defensive defaults for fields added later.
    let version = parsed.get("version").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
    if !(1..=SNAPSHOT_VERSION).contains(&version) {
        warn!(
            "Unrecognized snapshot version {} (expected 1..={}), ignoring",
            version, SNAPSHOT_VERSION
        );
        return RestoredSnapshot::default();
    }

    let games_array = match parsed.get("games") {
        Some(serde_json::Value::Array(arr)) => arr,
        _ => {
            warn!("Snapshot has no 'games' array, ignoring");
            return RestoredSnapshot::default();
        }
    };

    let saved_at_ms = parsed.get("savedAt").and_then(|value| value.as_i64());
    let mut restored = Vec::new();

    for snap in games_array {
        match game_from_snapshot_with_version(snap, version, saved_at_ms) {
            Some(game) => {
                let plan = resume_plan_from_snapshot(snap);
                restored.push((game, plan));
            }
            None => {
                warn!("Failed to restore a game from snapshot, continuing");
            }
        }
    }

    if !restored.is_empty() {
        info!("Restored {} game(s) from snapshot", restored.len());
    }

    let pending_results = parsed
        .get("pendingResults")
        .and_then(serde_json::Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|result| match PendingGameResult::deserialize(result) {
            Ok(result) => Some(result),
            Err(error) => {
                warn!("Invalid pending game result in snapshot: {}", error);
                None
            }
        })
        .collect();
    RestoredSnapshot {
        games: restored,
        pending_results,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quiz_cover_roundtrips_and_older_snapshots_stay_automatic() {
        let mut quiz = crate::state::QuizFixture::load().unwrap();
        quiz.cover = Some("rz:music".into());
        let game = Game::new(
            "game-1".into(),
            "123456".into(),
            "mgr".into(),
            "quiz".into(),
            quiz,
        );
        let mut snapshot = game_to_snapshot(&game);
        let restored = game_from_snapshot(&snapshot).unwrap();
        assert_eq!(restored.engine.quiz.cover.as_deref(), Some("rz:music"));
        snapshot["quizz"].as_object_mut().unwrap().remove("cover");
        let legacy = game_from_snapshot(&snapshot).unwrap();
        assert!(game_to_snapshot(&legacy)["quizz"].get("cover").is_none());
    }

    #[test]
    fn partial_recap_roundtrips_and_accepts_the_older_snapshot_shape() {
        let mut game = Game::new(
            "game-1".into(),
            "123456".into(),
            "mgr".into(),
            "quiz".into(),
            crate::state::QuizFixture::load().unwrap(),
        );
        game.engine.recap_stats.insert(
            "ada".into(),
            razzoozle_engine::state::RecapStat {
                username: "Ada".into(),
                partial: 1,
                wrong: 1,
                answered: 2,
                ..Default::default()
            },
        );
        let mut snapshot = game_to_snapshot(&game);
        let restored = game_from_snapshot(&snapshot).unwrap();
        let recap = restored.engine.build_player_recap("ada").unwrap().my_recap;
        assert_eq!(recap.partial, Some(1));
        assert_eq!(recap.wrong, 1);

        let older_stat = snapshot["recapStats"][0].as_object_mut().unwrap();
        older_stat.remove("partial");
        older_stat.insert("wrong".into(), 2.into());
        let restored = game_from_snapshot(&snapshot).unwrap();
        let recap = restored.engine.build_player_recap("ada").unwrap().my_recap;
        assert_eq!(recap.partial, None);
        assert_eq!(recap.wrong, 2);
        assert!(serde_json::to_value(recap)
            .unwrap()
            .get("partial")
            .is_none());
    }

    #[test]
    fn display_pairing_survives_a_snapshot_without_its_plaintext_token() {
        let mut game = Game::new(
            "game-1".into(),
            "123456".into(),
            "mgr".into(),
            "quiz".into(),
            crate::state::QuizFixture::load().unwrap(),
        );
        let token = game.add_display_pairing("browser".into(), "old-socket".into(), "Hall".into());
        game.display_muted = Some(true);
        game.starting_teams = [true, false, true, false];
        let snapshot = game_to_snapshot(&game);
        assert!(!snapshot.to_string().contains(&token));
        assert_eq!(
            snapshot["displayPairings"][0]["tokenHash"],
            crate::db::users::hash_token(&token)
        );
        assert!(snapshot["displayPairings"][0].get("socketId").is_none());
        let mut restored = game_from_snapshot(&snapshot).unwrap();
        assert_eq!(restored.display_muted, Some(true));
        assert_eq!(restored.starting_teams, game.starting_teams);
        assert!(restored
            .display_pairing_mut(&token, "other-browser")
            .is_none());
        let pairing = restored.display_pairing_mut(&token, "browser").unwrap();
        assert_eq!(pairing.name, "Hall");
        assert!(pairing.socket_id.is_empty());
    }

    #[test]
    fn w0_modes_roundtrip_old_and_explicit_false() {
        use serde_json::json;

        let mut old = json!({
            "gameId": "game-1",
            "inviteCode": "123456",
            "managerClientId": "mgr-client",
            "hostToken": "test-token",
            "autoMode": false,
            "players": [],
            "started": false,
            "phase": "WAIT",
            "quizz": {"subject": "Test", "questions": []},
            "quizId": "test-quiz",
            "selectedModes": {"scoringMode": "accuracy", "teamMode": true},
        });
        for (options, expected) in [
            (json!({}), [None, None, None]),
            (
                json!({"leaderboard": "all", "timeLimit": false, "teamCount": 2}),
                [Some(json!("all")), Some(json!(false)), Some(json!(2))],
            ),
            (
                json!({"leaderboard": "top3", "timeLimit": false, "teamCount": 3}),
                [None, Some(json!(false)), Some(json!(3))],
            ),
            (
                json!({"leaderboard": "all", "timeLimit": "false", "teamCount": 4}),
                [Some(json!("all")), None, Some(json!(4))],
            ),
            (
                json!({"leaderboard": "top5", "timeLimit": true, "teamCount": 1}),
                [Some(json!("top5")), Some(json!(true)), None],
            ),
            (json!({"teamCount": 5}), [None, None, None]),
            (json!({"teamCount": "3"}), [None, None, None]),
        ] {
            let mut snapshot = old.clone();
            snapshot["selectedModes"]
                .as_object_mut()
                .unwrap()
                .extend(options.as_object().unwrap().clone());
            let game = game_from_snapshot(&snapshot).expect("game restore");
            assert_eq!(game.engine.phase, GamePhase::ShowRoom);
            assert_eq!(
                json!(game.selected_modes.leaderboard_mode()),
                expected[0].clone().unwrap_or(json!("top5"))
            );
            assert_eq!(
                json!(game.selected_modes.time_limit_enabled()),
                expected[1].clone().unwrap_or(json!(true))
            );
            assert_eq!(
                json!(game.selected_modes.team_count()),
                expected[2].clone().unwrap_or(json!(4))
            );
            let saved = game_to_snapshot(&game);
            let modes = &saved["selectedModes"];
            assert_eq!(modes["scoringMode"], "accuracy");
            assert_eq!(modes["teamMode"], true);
            for (field, value) in ["leaderboard", "timeLimit", "teamCount"]
                .into_iter()
                .zip(expected)
            {
                assert_eq!(modes.get(field), value.as_ref(), "restoring {options}");
            }
        }

        old.as_object_mut().unwrap().remove("selectedModes");
        let game = game_from_snapshot(&old).expect("older game without selectedModes");
        let saved = game_to_snapshot(&game);
        for field in ["leaderboard", "timeLimit", "teamCount"] {
            assert_eq!(saved["selectedModes"].get(field), None);
        }
    }

    #[test]
    fn restored_leaderboard_gets_its_view() {
        use crate::socket::status_emit::classic_display_snapshot;
        use serde_json::json;

        let snapshot = json!({
            "gameId": "game-standings",
            "inviteCode": "123456",
            "hostToken": "test-token",
            "autoMode": false,
            "players": [],
            "started": true,
            "phase": "SHOW_LEADERBOARD",
            "quizz": {"subject": "Quiz", "questions": []},
        });
        let status = json!({
            "name": "SHOW_LEADERBOARD",
            "data": {"leaderboard": [], "oldLeaderboard": []},
        });
        for (modes, stored_view, expected) in [
            (None, None, "top5"),
            (Some(json!({"leaderboard": "all"})), None, "all"),
            (Some(json!({"leaderboard": "all"})), Some("all"), "all"),
            (Some(json!({"leaderboard": "top5"})), Some("all"), "all"),
        ] {
            let mut snapshot = snapshot.clone();
            let mut status = status.clone();
            if let Some(modes) = modes {
                snapshot["selectedModes"] = modes;
            }
            if let Some(stored_view) = stored_view {
                status["data"]["view"] = json!(stored_view);
            }
            snapshot["lastManagerStatus"] = status.clone();
            snapshot["lastDisplayStatus"] = status.clone();
            let restored = game_from_snapshot(&snapshot).unwrap();
            let (name, manager) = restored.manager_reconnect_status();
            let display = classic_display_snapshot(&restored);
            assert_eq!(name, "SHOW_LEADERBOARD");
            assert_eq!(display["name"], "SHOW_LEADERBOARD");
            assert_eq!(manager["view"], expected);
            assert_eq!(display["data"]["view"], expected);

            let mut paused_snapshot = snapshot.clone();
            paused_snapshot["pausedState"] = json!({"status": status});
            let paused = game_from_snapshot(&paused_snapshot).unwrap();
            assert!(paused.paused);
            let saved = game_to_snapshot(&paused);
            assert_eq!(saved["pausedState"]["status"]["data"]["view"], expected);
        }
    }

    /// Test that player tokens are preserved through snapshot round-trip.
    /// WP-M Fix 1 validation: Tokens must survive serialization/deserialization.
    #[test]
    fn test_snapshot_roundtrip_player_tokens() {
        let snap = serde_json::json!({
            "gameId": "game-1",
            "inviteCode": "invite-1",
            "managerClientId": "mgr-client",
            "hostToken": "host-token",
            "started": false,
            "phase": "WAIT",
            "quizz": {
                "subject": "Test",
                "questions": []
            },
            "quizId": "quiz-1",
            "lowLatencyConfig": {"enabled": false},
            "players": [
                {
                    "id": "p1",
                    "clientId": "c1",
                    "identifierHash": "1001",
                    "connected": true,
                    "username": "Alice",
                    "points": 100,
                    "streak": 3,
                },
                {
                    "id": "p2",
                    "clientId": "c2",
                    "connected": true,
                    "username": "Bob",
                    "points": 50,
                    "streak": 1,
                },
            ],
            "playerTokens": {
                "p1": "token-alice-secret",
                "p2": "token-bob-secret",
            },
            "autoMode": false,
            "currentQuestionIndex": 0,
        });

        let restored = game_from_snapshot(&snap).expect("Failed to restore game");

        let p1 = restored
            .players
            .iter()
            .find(|p| p.id == "p1")
            .expect("Player p1 not found");
        assert_eq!(
            p1.player_token,
            Some("token-alice-secret".to_string()),
            "p1 token mismatch"
        );

        let p2 = restored
            .players
            .iter()
            .find(|p| p.id == "p2")
            .expect("Player p2 not found");
        assert_eq!(
            p2.player_token,
            Some("token-bob-secret".to_string()),
            "p2 token mismatch"
        );
        assert_eq!(p1.identifier_hash.as_deref(), Some("1001"));

        let saved = game_to_snapshot(&restored);
        assert!(saved["players"][0].get("identifierHash").is_none());
        assert_eq!(saved["playerIdentifierHashes"]["p1"], "1001");
        let roundtrip = game_from_snapshot(&saved).unwrap();
        assert_eq!(
            roundtrip.players[0].identifier_hash.as_deref(),
            Some("1001")
        );
        assert_eq!(
            roundtrip.engine.players[0].identifier_hash.as_deref(),
            Some("1001")
        );
        assert!(roundtrip.players[1].identifier_hash.is_none());
    }

    /// Test that Player wire serialization does NOT include playerToken (security regression guard).
    #[test]
    fn test_player_wire_no_token_leak() {
        let snap = serde_json::json!({
            "gameId": "game-1",
            "inviteCode": "invite-1",
            "managerClientId": "mgr-client",
            "hostToken": "host-token",
            "started": false,
            "phase": "WAIT",
            "quizz": {
                "subject": "Test",
                "questions": []
            },
            "quizId": "quiz-1",
            "lowLatencyConfig": {"enabled": false},
            "players": [
                {
                    "id": "p1",
                    "clientId": "c1",
                    "connected": true,
                    "username": "Alice",
                    "points": 100,
                    "streak": 3,
                }
            ],
            "playerTokens": {
                "p1": "token-alice"
            },
            "autoMode": false,
            "currentQuestionIndex": 0,
        });

        let restored = game_from_snapshot(&snap).expect("Failed to restore");
        let p1 = restored
            .players
            .iter()
            .find(|p| p.id == "p1")
            .expect("Player p1 not found");

        assert_eq!(p1.player_token, Some("token-alice".to_string()));

        let player_json = serde_json::to_value(p1).unwrap();
        assert!(
            player_json.get("playerToken").is_none(),
            "Token leaked in wire serialization"
        );
    }

    /// Test that engine.phase is restored correctly.
    /// WP-M Fix 2 validation: Phase must survive round-trip and follow resume semantics.
    #[test]
    fn test_snapshot_phase_restoration() {
        let test_cases = vec![
            ("WAIT", GamePhase::ShowRoom, false),
            ("FINISHED", GamePhase::Finished, true),
            ("SHOW_QUESTION", GamePhase::ShowLeaderboard, true),
            ("SELECT_ANSWER", GamePhase::ShowLeaderboard, true),
            ("SHOW_RESULT", GamePhase::ShowLeaderboard, true),
            ("SHOW_ROUND_RECAP", GamePhase::ShowLeaderboard, true),
            ("SHOW_LEADERBOARD", GamePhase::ShowLeaderboard, true),
        ];

        for (phase_str, expected_phase, started) in test_cases {
            let snap = serde_json::json!({
                "gameId": "game-1",
                "inviteCode": "invite-1",
                "managerClientId": null,
                "hostToken": "host-token",
                "started": started,
                "phase": phase_str,
                "quizz": {
                    "subject": "Test",
                    "questions": []
                },
                "quizId": "quiz-1",
                "lowLatencyConfig": {"enabled": false},
                "players": [],
                "playerTokens": {},
                "autoMode": false,
                "currentQuestionIndex": 0,
            });

            let restored = game_from_snapshot(&snap)
                .unwrap_or_else(|| panic!("Failed to restore phase {}", phase_str));
            assert_eq!(
                restored.engine.phase, expected_phase,
                "Phase mismatch for '{}'",
                phase_str
            );
        }
    }

    /// Test that currentQuestionIndex is preserved through round-trip.
    #[test]
    fn r93a_achievement_rules_and_counters_survive_a_restart() {
        use razzoozle_protocol::status::ScoringMode;

        let mut quiz = crate::state::QuizFixture::load().unwrap();
        quiz.questions = vec![quiz.questions[0].clone(); 2];
        let mut game = Game::new(
            "game".into(),
            "123456".into(),
            "host".into(),
            "quiz".into(),
            quiz,
        );
        game.add_player("socket".into(), "ada".into(), "Ada".into(), None)
            .unwrap();
        game.engine
            .achievements_config
            .get_mut("participation")
            .unwrap()
            .bonus = 100;
        game.engine
            .achievements_config
            .get_mut("first_responder")
            .unwrap()
            .enabled = false;
        game.engine.start().unwrap();
        game.engine.show_question(0).unwrap();
        game.engine.open_answers().unwrap();
        game.engine
            .record_answer("ada", Some(1), None, None)
            .unwrap();
        game.engine.reveal(ScoringMode::Speed).unwrap();
        game.engine.leaderboard_view().unwrap();

        let mut restored = game_from_snapshot(&game_to_snapshot(&game)).unwrap();
        restored.engine.next_or_finish().unwrap();
        restored.engine.open_answers().unwrap();
        restored
            .engine
            .record_answer("ada", Some(1), None, None)
            .unwrap();
        restored.engine.reveal(ScoringMode::Speed).unwrap();

        let result = restored.engine.result_for("ada").unwrap();
        assert!(result.correct);
        assert!(!result
            .achievements
            .iter()
            .any(|id| id == "first_correct" || id == "first_responder"));
        assert!(result.achievements.iter().any(|id| id == "participation"));
        assert!(result.achievements.iter().any(|id| id == "perfect_game"));
        assert_eq!(result.bonus_points, 100);
    }

    #[test]
    fn test_snapshot_current_question_index() {
        let snap = serde_json::json!({
            "gameId": "game-1",
            "inviteCode": "invite-1",
            "managerClientId": null,
            "hostToken": "host-token",
            "started": true,
            "phase": "SELECT_ANSWER",
            "quizz": {
                "subject": "Test",
                "questions": []
            },
            "quizId": "quiz-1",
            "lowLatencyConfig": {"enabled": false},
            "players": [],
            "playerTokens": {},
            "autoMode": false,
            "currentQuestionIndex": 3,
        });

        let restored = game_from_snapshot(&snap).expect("Failed to restore");
        assert_eq!(
            restored.engine.current_question_index, 3,
            "currentQuestionIndex not preserved"
        );
    }

    /// Integration test: Snapshot round-trip with multi-player state.
    #[test]
    fn test_snapshot_integration_multiplay() {
        let snap = serde_json::json!({
            "gameId": "game-1",
            "inviteCode": "invite-xyz",
            "managerClientId": "mgr-client",
            "hostToken": "host-secret",
            "started": true,
            "phase": "SELECT_ANSWER",
            "quizz": {
                "subject": "Test",
                "questions": []
            },
            "quizId": "quiz-1",
            "lowLatencyConfig": {"enabled": false},
            "players": [
                {
                    "id": "p1",
                    "clientId": "c1",
                    "connected": true,
                    "username": "Alice",
                    "points": 100,
                    "streak": 3,
                },
                {
                    "id": "p2",
                    "clientId": "c2",
                    "connected": true,
                    "username": "Bob",
                    "points": 50,
                    "streak": 1,
                },
            ],
            "playerTokens": {
                "p1": "token-alice-secret",
                "p2": "token-bob-secret",
            },
            "autoMode": false,
            "currentQuestionIndex": 3,
        });

        let restored = game_from_snapshot(&snap).expect("Failed to restore");

        assert_eq!(restored.players.len(), 2);
        let p1 = restored.players.iter().find(|p| p.id == "p1").unwrap();
        let p2 = restored.players.iter().find(|p| p.id == "p2").unwrap();

        assert_eq!(p1.player_token, Some("token-alice-secret".to_string()));
        assert_eq!(p2.player_token, Some("token-bob-secret".to_string()));
        assert_eq!(restored.engine.phase, GamePhase::ShowLeaderboard);
        assert_eq!(restored.engine.current_question_index, 3);
    }

    /// BLOCKER #12: the resume plan derived from the raw snapshot must classify
    /// pre-reveal phases as "replay the in-flight question" and post-reveal
    /// phases as "advance past it" (or finish, when it was the last).
    #[test]
    fn test_resume_plan_classification() {
        let snap = |phase: &str, idx: u64, num_q: usize, started: bool| {
            let questions: Vec<serde_json::Value> = (0..num_q)
                .map(|_| serde_json::json!({"question": "q", "answers": [], "time": 10}))
                .collect();
            serde_json::json!({
                "gameId": "game-1",
                "started": started,
                "phase": phase,
                "quizz": {"subject": "S", "questions": questions},
                "currentQuestionIndex": idx,
            })
        };

        // Lobby / finished / not-started → no resume.
        assert_eq!(resume_plan_from_snapshot(&snap("WAIT", 0, 3, false)), None);
        assert_eq!(
            resume_plan_from_snapshot(&snap("FINISHED", 2, 3, true)),
            None
        );

        // Finished, but saved before the broadcast → only the finale is repeated.
        let mut finished = snap("FINISHED", 2, 3, true);
        finished["finishBroadcastDone"] = serde_json::json!(true);
        finished["finalResultsProjection"] = serde_json::json!({"displayResults": []});
        assert_eq!(resume_plan_from_snapshot(&finished), None);
        let repeat_finale = Some(ResumePlan {
            game_id: "game-1".into(),
            start_index: 2,
            finish_now: true,
        });
        finished["finishBroadcastDone"] = serde_json::json!(false);
        assert_eq!(resume_plan_from_snapshot(&finished), repeat_finale);
        // Marked as done, but without the result.
        finished["finishBroadcastDone"] = serde_json::json!(true);
        finished["finalResultsProjection"] = serde_json::Value::Null;
        assert_eq!(resume_plan_from_snapshot(&finished), repeat_finale);

        // Pre-reveal → replay the current question (start_index == index).
        for phase in ["SHOW_START", "SHOW_QUESTION", "SELECT_ANSWER"] {
            assert_eq!(
                resume_plan_from_snapshot(&snap(phase, 1, 3, true)),
                Some(ResumePlan {
                    game_id: "game-1".into(),
                    start_index: 1,
                    finish_now: false
                }),
                "pre-reveal phase {phase} must replay the in-flight question"
            );
        }

        // Post-reveal, not last → advance to the next question.
        for phase in ["SHOW_RESULT", "SHOW_ROUND_RECAP", "SHOW_LEADERBOARD"] {
            assert_eq!(
                resume_plan_from_snapshot(&snap(phase, 1, 3, true)),
                Some(ResumePlan {
                    game_id: "game-1".into(),
                    start_index: 2,
                    finish_now: false
                }),
                "post-reveal phase {phase} must advance past the scored question"
            );
        }

        // Post-reveal on the LAST question → finish, never re-open/double-count.
        assert_eq!(
            resume_plan_from_snapshot(&snap("SHOW_RESULT", 2, 3, true)),
            Some(ResumePlan {
                game_id: "game-1".into(),
                start_index: 2,
                finish_now: true
            })
        );
    }

    /// W1-1 New Test: Roundtrip with in-flight answers mid-question.
    /// This tests the critical functionality added in Commit 1: persisting and
    /// restoring current_answers during SELECT_ANSWER phase with an active question.
    /// P1-Bug validation: Crash mid-SELECT_ANSWER with player submissions → Restore keeps answers intact.
    #[test]
    fn test_snapshot_roundtrip_answers_mid_question() {
        // Full snapshot with a real question mid-SELECT_ANSWER
        let snap = serde_json::json!({
            "gameId": "game-1",
            "inviteCode": "invite-xyz",
            "managerClientId": "mgr-client",
            "hostToken": "host-secret",
            "started": true,
            "phase": "SELECT_ANSWER",
            "quizz": {
                "subject": "Test Quiz",
                "questions": [
                    {
                        "question": "What is 2+2?",
                        "answers": ["3", "4", "5"],
                        "cooldown": 0,
                        "time": 10
                    }
                ]
            },
            "quizId": "quiz-1",
            "lowLatencyConfig": {"enabled": false},
            "players": [
                {
                    "id": "p1",
                    "clientId": "c1",
                    "connected": true,
                    "username": "Alice",
                    "points": 100,
                    "streak": 3,
                },
                {
                    "id": "p2",
                    "clientId": "c2",
                    "connected": true,
                    "username": "Bob",
                    "points": 50,
                    "streak": 1,
                },
            ],
            "playerTokens": {
                "p1": "token-alice-secret",
                "p2": "token-bob-secret",
            },
            "autoMode": false,
            "currentQuestionIndex": 0,
            // W1-1: In-flight answers mid-SELECT_ANSWER (the P1-Bug scenario)
            "currentAnswers": [
                {
                    "clientId": "c1",
                    "answerInput": {"answerKey": 1},
                    "responseTimeMs": 500
                },
                {
                    "clientId": "c2",
                    "answerInput": {"answerKey": 0.5},
                    "responseTimeMs": 800
                }
            ],
            "answerOrder": ["c1", "c2"],
            "recapStats": {},
            "questionStats": {},
            "questionsHistory": []
        });

        let restored = game_from_snapshot(&snap).expect("Failed to restore interrupted game");

        // Verify the in-flight answers were restored (P1 bug fix validation)
        assert_eq!(
            restored.engine.current_answers.len(),
            2,
            "Should have 2 in-flight answers"
        );
        assert!(
            restored.engine.current_answers.contains_key("c1"),
            "Answer from c1 missing"
        );
        assert!(
            restored.engine.current_answers.contains_key("c2"),
            "Answer from c2 missing"
        );

        // Whole keys stay JSON integers, decimal slider values survive the roundtrip.
        let key_of = |client_id: &str| {
            game_to_snapshot(&restored)["currentAnswers"]
                .as_array()
                .unwrap()
                .iter()
                .find(|a| a["clientId"] == client_id)
                .unwrap()["answerInput"]["answerKey"]
                .clone()
        };
        assert_eq!(key_of("c1"), serde_json::json!(1));
        assert_eq!(key_of("c2"), serde_json::json!(0.5));

        // Verify answer order was restored
        assert_eq!(
            restored.engine.answer_order.len(),
            2,
            "Should have 2 answers in order"
        );
        assert_eq!(
            restored.engine.answer_order[0], "c1",
            "First answer order incorrect"
        );
        assert_eq!(
            restored.engine.answer_order[1], "c2",
            "Second answer order incorrect"
        );

        // Verify the active question is intact
        assert_eq!(
            restored.engine.current_question_index, 0,
            "Question index mismatch"
        );
        assert_eq!(
            restored.engine.quiz.questions.len(),
            1,
            "Question count mismatch"
        );
    }

    /// W1-1 New Test: Backward compatibility with old snapshots (version 1).
    /// Old snapshots without the new fields should restore gracefully with defaults.
    #[test]
    fn w0_extra_round_fields_wire_and_snapshot() {
        let snap = serde_json::json!({
            "gameId":"old-game", "inviteCode":"123456","managerClientId":"mgr",
            "hostToken":"fixture","autoMode":false,
            "started":true, "phase":"SHOW_RESULT", "currentQuestionIndex":0,
            "quizId":"quiz", "quizz":{"subject":"Old Quiz","questions":[
                {"question":"Old","answers":["A","B"],"solutions":[0],"time":20,"cooldown":5},
                {"question":"Next","answers":["C","D"],"solutions":[1],"time":20,"cooldown":5,"bonus":true,"practice":false}
            ]},
            "players":[{"id":"p1","clientId":"c1","username":"Player","points":10,"streak":1,"connected":true}]
        });
        let mut restored = game_from_snapshot(&snap).unwrap();
        assert_eq!(restored.player_reconnect_status_for("p1").0, "WAIT");
        let next = serde_json::json!(restored.engine.show_question(1).unwrap());
        assert_eq!(next["bonus"], true);
        assert_eq!(next["practice"], false);
    }

    #[test]
    fn test_snapshot_backward_compat_old_snapshot() {
        // Simulate a version 1 snapshot without in-flight answer data
        // Based on the working test_snapshot_integration_multiplay structure
        let snap = serde_json::json!({
            "gameId": "old-game",
            "inviteCode": "old-invite",
            "managerClientId": "mgr-old",
            "hostToken": "old-token",
            "started": true,
            "phase": "SELECT_ANSWER",
            "quizz": {
                "subject": "Old Quiz",
                "questions": []
            },
            "quizId": "quiz-old",
            "lowLatencyConfig": {"enabled": false},
            "players": [
                {
                    "id": "p1",
                    "clientId": "c1",
                    "connected": true,
                    "username": "Player",
                    "points": 10,
                    "streak": 1
                }
            ],
            "playerTokens": {"p1": "token-old"},
            "autoMode": false,
            "currentQuestionIndex": 0
            // NOTE: Missing currentAnswers, answerOrder, recapStats, questionStats, questionsHistory
        });

        let restored = game_from_snapshot(&snap).expect("Failed to restore old snapshot");

        // Verify basic restoration
        assert_eq!(restored.game_id, "old-game");
        assert_eq!(restored.players.len(), 1);
        assert!(restored.display_pairings.is_empty());
        assert_eq!(restored.display_muted, None);

        // Verify new fields have sensible defaults
        assert_eq!(
            restored.engine.current_answers.len(),
            0,
            "Old snapshot should have empty current_answers"
        );
        assert_eq!(
            restored.engine.answer_order.len(),
            0,
            "Old snapshot should have empty answer_order"
        );
        assert_eq!(
            restored.engine.recap_stats.len(),
            0,
            "Old snapshot should have empty recap_stats"
        );
        assert_eq!(
            restored.engine.question_stats.len(),
            0,
            "Old snapshot should have empty question_stats"
        );
        assert_eq!(
            restored.engine.questions_history.len(),
            0,
            "Old snapshot should have empty questions_history"
        );
    }

    #[test]
    fn slider_precision_survives_restore_and_legacy_slider_scores_unchanged() {
        use razzoozle_engine::eval::{evaluate_answer, AnswerInput};

        let game = Game::new(
            "game-slider".into(),
            "SLIDER".into(),
            "manager".into(),
            "quiz".into(),
            crate::state::QuizFixture::load().expect("fixture quiz loads"),
        );
        let mut snapshot = game_to_snapshot(&game);
        snapshot["quizz"]["questions"] = serde_json::json!([{
            "question": "Guess", "type": "slider", "min": 0, "max": 100,
            "correct": 26, "step": 1, "cooldown": 5, "time": 20
        }]);
        let answer = AnswerInput {
            answer_key: Some(31.0),
            answer_keys: None,
            answer_text: None,
        };
        for precision in [None, Some("medium")] {
            if let Some(precision) = precision {
                snapshot["quizz"]["questions"][0]["precision"] = precision.into();
            }
            let legacy_game = game_from_snapshot(&snapshot).expect("restores a legacy slider");
            let legacy_score = evaluate_answer(legacy_game.engine.current_question(), &answer);
            assert!(legacy_score.correct);
            assert_eq!(legacy_score.base, 0.95);
            assert!(game_to_snapshot(&legacy_game)["quizz"]["questions"][0]
                .get("precision")
                .is_none());
        }

        snapshot["quizz"]["questions"][0]["precision"] = "exact".into();
        let exact_game = game_from_snapshot(&snapshot).expect("restores an exact slider");
        assert!(!evaluate_answer(exact_game.engine.current_question(), &answer).correct);
        assert_eq!(
            game_to_snapshot(&exact_game)["quizz"]["questions"][0]["precision"],
            "exact"
        );
    }

    /// v18 persists an active pause and its pre-pause screen.
    #[test]
    fn test_snapshot_version() {
        assert_eq!(SNAPSHOT_VERSION, 18);
    }

    fn restore_single_game_from_envelope(envelope: &serde_json::Value) -> Game {
        let version = envelope["version"]
            .as_u64()
            .expect("snapshot envelope version") as u32;
        assert!(
            (1..=SNAPSHOT_VERSION).contains(&version),
            "test envelope version must be supported"
        );
        let game = envelope["games"]
            .as_array()
            .and_then(|games| games.first())
            .expect("snapshot envelope game");

        game_from_snapshot_with_version(game, version, None).expect("restore game from envelope")
    }

    /// After a restart no socket is alive, and a late display must still get the
    /// status the room saw last rather than the manager's.
    #[test]
    fn restore_disconnects_players_and_keeps_last_display_status() {
        use razzoozle_protocol::status::Status;
        let mut game = Game::new(
            "game-restore".into(),
            "RESTOR".into(),
            "mgr".into(),
            "quiz".into(),
            crate::state::QuizFixture::load().expect("fixture quiz loads"),
        );
        game.add_player("socket-1".into(), "client-1".into(), "Alice".into(), None)
            .unwrap();
        let question = serde_json::json!({ "question": "Q" });
        game.last_display_status = Some((Status::ShowQuestion, question.clone()));
        game.last_manager_status = Some((Status::ShowLeaderboard, serde_json::json!({})));

        let restored = game_from_snapshot(&game_to_snapshot(&game)).expect("restores");

        assert_eq!(restored.players.len(), 1);
        assert!(!restored.has_connected_humans());
        assert!(!restored.engine.players[0].connected);
        assert_eq!(
            restored.display_join_status(),
            ("SHOW_QUESTION".to_string(), question)
        );
    }

    #[test]
    fn item_state_roundtrips_consumed_inventory() {
        let mut game = Game::new(
            "game-items-rt".into(),
            "INVITEM".into(),
            "mgr".into(),
            "quiz".into(),
            razzoozle_protocol::quizz::Quizz {
                subject: "Items".into(),
                questions: vec![],
                archived: None,
                theme_id: None,
                cover: None,
            },
        );
        game.add_player("socket-a".into(), "client-a".into(), "Alice".into(), None)
            .unwrap();
        game.add_player("socket-bot".into(), "client-bot".into(), "Bot".into(), None)
            .unwrap();
        game.players[1].is_bot = Some(true);

        let fresh = game_to_snapshot(&game);
        assert_eq!(fresh["playerItemInventories"]["client-a"]["skip"], 1);
        assert_eq!(fresh["playerItemInventories"]["client-a"]["pushDown"], 1);
        assert!(
            fresh["playerItemInventories"].get("client-bot").is_none(),
            "bot inventories must not cross the snapshot/wire boundary"
        );

        let mut used = fresh.clone();
        used["playerItemInventories"]["client-a"]["skip"] = serde_json::json!(0);
        used["pyramidSkippedQuestionByPlayer"] = serde_json::json!({"client-a": 3});
        used["pyramidPushDownSteps"] = serde_json::json!({"blue": 2});
        let restored = game_from_snapshot(&used).expect("restore v11 item state");
        let roundtrip = game_to_snapshot(&restored);
        assert_eq!(roundtrip["playerItemInventories"]["client-a"]["skip"], 0);
        assert_eq!(roundtrip["pyramidSkippedQuestionByPlayer"]["client-a"], 3);
        assert_eq!(roundtrip["pyramidPushDownSteps"]["blue"], 2);
    }

    #[test]
    fn collected_items_survive_a_restart() {
        let mut game = Game::new(
            "game-collected".into(),
            "INVCOLL".into(),
            "mgr".into(),
            "quiz".into(),
            crate::state::QuizFixture::load().unwrap(),
        );
        for name in ["ada", "ben"] {
            game.add_player(name.into(), name.into(), name.into(), None)
                .unwrap();
        }
        let ada = game.player_item_inventories.get_mut("ada").unwrap();
        ada.skip = 2;
        ada.push_down = 3;
        game.pyramid_item_spawns[1].step = 7;
        game.pyramid_item_spawns[1].spawn_seq = 1;

        let restore = |version: u32| {
            restore_single_game_from_envelope(
                &serde_json::json!({ "version": version, "games": [game_to_snapshot(&game)] }),
            )
        };
        for version in [12, SNAPSHOT_VERSION] {
            let restored = restore(version);
            assert_eq!(
                restored.player_item_inventories, game.player_item_inventories,
                "v{version}"
            );
            // Each slot keeps its kind of item, also after a second restart.
            assert_eq!(restored.pyramid_item_spawns, game.pyramid_item_spawns);
            let again = game_from_snapshot(&game_to_snapshot(&restored)).unwrap();
            assert_eq!(again.pyramid_item_spawns, game.pyramid_item_spawns);
        }
        // Nobody could collect an item before v12.
        let nothing = PlayerItemInventory {
            skip: 0,
            push_down: 0,
        };
        assert!(restore(11)
            .player_item_inventories
            .values()
            .all(|inventory| *inventory == nothing));
    }

    /// A field that the snapshot forgets, or that only one side knows, falls back
    /// to its default after a restart. Nothing else reports that.
    #[test]
    fn every_saved_field_of_a_game_survives_a_restart() {
        use razzoozle_engine::flower_battle::SeasonMode;
        use razzoozle_protocol::experience::{
            FlowerBattleEffect, GameResultPlayerProjection, PowerupOffer, TerminalViewKind,
        };
        use razzoozle_protocol::game::{
            EndScreen, ExperienceMode, LeaderboardMode, SelectedModes, TeamAssignment,
        };

        let quiz = crate::state::QuizFixture::load().unwrap();
        let fresh = Game::new(
            "fresh".into(),
            "000000".into(),
            "mgr".into(),
            "fresh".into(),
            quiz.clone(),
        );
        // At most one entry per map and set, so that their order cannot differ.
        let mut game = Game::new(
            "game-fields".into(),
            "123456".into(),
            "mgr".into(),
            "quiz".into(),
            quiz,
        );
        game.add_player("ada-socket".into(), "ada".into(), "Ada".into(), None)
            .unwrap();
        for player in game.players.iter_mut().chain(&mut game.engine.players) {
            player.connected = false;
            player.team_id = Some("red".into());
            player.identifier_hash = Some("11".into());
            player.points = 700;
            player.streak = 2;
        }
        game.engine.phase = GamePhase::ShowLeaderboard;
        game.manager_client_id = Some("host".into());
        game.console_detached_at_ms = Some(5);
        game.owner_user_id = Some(7);
        game.class_id = Some(3);
        game.created_at_ms -= 40 * 60_000;
        game.low_latency = true;
        game.low_latency_config = serde_json::json!({ "enabled": true });
        game.auto_mode = true;
        game.last_manager_status = Some((Status::ShowStart, serde_json::json!({ "time": 3 })));
        game.last_display_status = Some((Status::ShowPrepared, serde_json::json!({ "a": 1 })));
        game.terminal_view = Some(TerminalViewKind::RecapLeaderboard);
        game.final_results_projection = Some(FinalResultsProjection {
            player_rank: Some(1),
            display_results: vec![GameResultPlayerProjection {
                username: "Ada".into(),
                points: 700,
                rank: 1,
            }],
            team_standings: None,
            winner_team_ids: Some(vec!["red".into()]),
        });
        game.experience_revision.store(9, Ordering::Relaxed);
        // Without `..`: a new mode has to be named here as well.
        game.selected_modes = SelectedModes {
            scoring_mode: Some("accuracy".into()),
            team_mode: Some(true),
            klassen: Some(true),
            end_screen: Some(EndScreen::Top3),
            participant_cap: Some(30),
            experience_mode: Some(ExperienceMode::FlowerBattle),
            team_assignment: TeamAssignment::Auto,
            round_recap: Some(true),
            leaderboard: Some(LeaderboardMode::All),
            time_limit: Some(false),
            team_count: Some(2),
        };
        game.player_cap = Some(30);
        game.flower_battle_previous_attacker
            .insert("blue".into(), Some("red".into()));
        game.flower_battle_effects.set_stage("red", 4);
        game.flower_battle_effects
            .push_effect("red", FlowerBattleEffect::sunbeam(0));
        game.flower_battle_offers.insert(
            ("game-fields".into(), "red".into(), 1),
            PowerupOffer {
                id: "offer".into(),
                offer_type: "sunbeam".into(),
                expires_at: 8,
            },
        );
        game.flower_battle_sun_points.insert("red".into(), 2);
        game.flower_battle_player_status_revision = 6;
        game.flower_battle_winner_team_ids = Some(vec!["red".into()]);
        game.deep_sea_failed = true;
        game.finish_broadcast_done = true;
        game.finale_study = Arc::new(tokio::sync::OnceCell::new_with(Some(Some(
            crate::http::solo::FinaleStudy {
                allowed: true,
                quiz_visible: true,
            },
        ))));
        game.flower_battle_settings =
            crate::state::FlowerBattleSettings::from_config(Some(false), Some(false), Some(2));
        game.season_state.mode = SeasonMode::Balanced;
        game.season_state.dormant_growth.insert("red".into(), 1);
        game.pyramid_confidence_points.insert("red".into(), 300);
        let ada = game.player_item_inventories.get_mut("ada").unwrap();
        ada.skip = 3;
        game.pyramid_skipped_question_by_player
            .insert("ada".into(), 1);
        game.pyramid_push_down_steps.insert("red".into(), 2);
        game.pyramid_item_spawns[2].step = 4;
        game.question_order_seed = Some(12);
        game.shuffled_question_indices = Some(vec![0]);
        game.starting_teams = [true, false, true, false];
        game.add_display_pairing("beamer".into(), String::new(), "Beamer".into());
        game.display_muted = Some(true);

        let restored = game_from_snapshot(&game_to_snapshot(&game)).unwrap();

        macro_rules! fields {
            (saved: $($saved:ident)*; other: $($other:ident)*;) => {{
                // Every field of `Game` is in one of the lists, or this does not compile.
                let Game { $($saved,)* $($other: _,)* } = &game;
                $(
                    let expected = format!("{:?}", $saved);
                    let name = stringify!($saved);
                    assert_ne!(expected, format!("{:?}", fresh.$saved), "{name} needs a value above");
                    assert_eq!(format!("{:?}", restored.$saved), expected, "{name}");
                )*
            }};
        }
        fields! {
            saved:
                game_id invite_code manager_client_id console_detached_at_ms owner_user_id
                class_id host_token players quiz_id created_at_ms low_latency low_latency_config
                auto_mode last_manager_status last_display_status terminal_view
                final_results_projection experience_revision selected_modes player_cap
                flower_battle_previous_attacker flower_battle_effects flower_battle_offers
                flower_battle_sun_points flower_battle_player_status_revision
                flower_battle_winner_team_ids deep_sea_failed finish_broadcast_done finale_study
                flower_battle_seed flower_battle_settings season_state pyramid_confidence_points
                player_item_inventories pyramid_skipped_question_by_player
                pyramid_push_down_steps pyramid_item_spawns question_order_seed
                shuffled_question_indices starting_teams display_pairings display_muted;
            other:
                // Saved in some phases or relative to the clock, each with its own restart test.
                engine interrupted_question window_participants paused paused_state paused_at_ms
                last_show_result_data flower_battle_votes pyramid_confidence_votes
                // Of this process, of the connection or of the running round.
                manager_socket_id manager_session create_request snapshot_instance_id
                last_activity_ms server_seq cooldown_abort auto_wait auto_deadline deadline_ms
                deadline_instant removal_signal question_start_at_server_ms pause_resume
                answer_count_push_pending team_roster_push_pending bot_manager temp_round_recap
                shuffled_chunks shuffled_items pyramid_confidence_results
                pyramid_confidence_resolved display_recap;
        }
    }

    #[test]
    fn resolved_pyramid_wagers_keep_the_team_step_across_a_restart() {
        use crate::socket::manager::game_flow::pyramid_display::current_team_step;

        let mut game = Game::new(
            "game-wager-rt".into(),
            "INVWAGER".into(),
            "mgr".into(),
            "quiz".into(),
            serde_json::from_value(serde_json::json!({
                "subject": "Wager",
                "questions": [{
                    "question": "?", "type": "choice", "answers": ["a", "b"],
                    "solutions": [0], "time": 20, "cooldown": 5
                }]
            }))
            .unwrap(),
        );
        game.selected_modes.experience_mode =
            Some(razzoozle_protocol::game::ExperienceMode::PyramidClimb);
        game.add_player("socket-a".into(), "client-a".into(), "Alice".into(), None)
            .unwrap();
        for player in game.players.iter_mut().chain(&mut game.engine.players) {
            player.team_id = Some("red".into());
            player.points = 500;
        }
        game.engine.phase = GamePhase::ShowLeaderboard;
        game.pyramid_confidence_points.insert("red".into(), 300);
        assert_eq!(current_team_step(&game, "red"), Some(7));

        let mut snapshot = game_to_snapshot(&game);
        let restored = game_from_snapshot(&snapshot).expect("restore wager balance");
        assert_eq!(current_team_step(&restored, "red"), Some(7));

        // Snapshots of older versions carry no balance.
        snapshot
            .as_object_mut()
            .unwrap()
            .remove("pyramidConfidencePoints");
        let old = game_from_snapshot(&snapshot).expect("restore older snapshot");
        assert_eq!(current_team_step(&old, "red"), Some(5));
    }

    #[test]
    fn v11_missing_or_malformed_inventory_never_replenishes_consumed_items() {
        let mut game = Game::new(
            "game-items-v11-corrupt".into(),
            "INV11BAD".into(),
            "mgr".into(),
            "quiz".into(),
            razzoozle_protocol::quizz::Quizz {
                subject: "Items".into(),
                questions: vec![],
                archived: None,
                theme_id: None,
                cover: None,
            },
        );
        game.add_player("socket-a".into(), "client-a".into(), "Alice".into(), None)
            .unwrap();
        let inventory = game
            .player_item_inventories
            .get_mut("client-a")
            .expect("real player inventory");
        inventory.skip = 0;
        inventory.push_down = 0;

        let consumed = game_to_snapshot(&game);
        let mut missing = consumed.clone();
        missing
            .as_object_mut()
            .expect("snapshot object")
            .remove("playerItemInventories");
        let malformed = {
            let mut snapshot = consumed.clone();
            snapshot["playerItemInventories"] =
                serde_json::json!({"client-a": {"skip": "invalid", "pushDown": 0}});
            snapshot
        };
        let out_of_range = {
            let mut snapshot = consumed;
            snapshot["playerItemInventories"] =
                serde_json::json!({"client-a": {"skip": 2, "pushDown": 0}});
            snapshot
        };

        for snapshot in [missing, malformed, out_of_range] {
            let envelope = serde_json::json!({
                "version": 11,
                "games": [snapshot],
            });
            let restored = restore_single_game_from_envelope(&envelope);
            assert_eq!(
                restored.player_item_inventories.get("client-a"),
                Some(&PlayerItemInventory {
                    skip: 0,
                    push_down: 0,
                }),
                "corrupt v11 inventory must fail closed without replenishment"
            );
        }
    }

    #[test]
    fn v10_envelope_migrates_missing_inventory_to_one_each() {
        let mut game = Game::new(
            "game-items-v10".into(),
            "INV10OLD".into(),
            "mgr".into(),
            "quiz".into(),
            razzoozle_protocol::quizz::Quizz {
                subject: "Items".into(),
                questions: vec![],
                archived: None,
                theme_id: None,
                cover: None,
            },
        );
        game.add_player("socket-a".into(), "client-a".into(), "Alice".into(), None)
            .unwrap();

        let mut v10 = game_to_snapshot(&game);
        let object = v10.as_object_mut().expect("snapshot object");
        object.remove("playerItemInventories");
        object.remove("pyramidSkippedQuestionByPlayer");
        object.remove("pyramidPushDownSteps");
        let envelope = serde_json::json!({
            "version": 10,
            "games": [v10],
        });
        let restored_v10 = restore_single_game_from_envelope(&envelope);
        let migrated = game_to_snapshot(&restored_v10);
        assert_eq!(migrated["playerItemInventories"]["client-a"]["skip"], 1);
        assert_eq!(migrated["playerItemInventories"]["client-a"]["pushDown"], 1);
        assert_eq!(
            migrated["pyramidSkippedQuestionByPlayer"],
            serde_json::json!({})
        );
        assert_eq!(migrated["pyramidPushDownSteps"], serde_json::json!({}));
    }

    #[test]
    fn test_flower_battle_player_status_revision_roundtrip_and_v7_default() {
        use razzoozle_protocol::quizz::Quizz;

        let empty_quiz = Quizz {
            subject: "Revision".to_string(),
            questions: vec![],
            archived: None,
            theme_id: None,
            cover: None,
        };
        let mut game = Game::new(
            "game-revision-rt".to_string(),
            "INVREV".to_string(),
            "mgr".to_string(),
            "quiz".to_string(),
            empty_quiz,
        );
        game.flower_battle_player_status_revision = 9_007_199_254_740_993;

        let snap = game_to_snapshot(&game);
        assert_eq!(
            snap.get("flowerBattlePlayerStatusRevision")
                .and_then(|value| value.as_u64()),
            Some(9_007_199_254_740_993),
        );

        let restored = game_from_snapshot(&snap).expect("restore v8");
        assert_eq!(
            restored.flower_battle_player_status_revision,
            9_007_199_254_740_993,
        );

        let mut v7_like = snap;
        v7_like
            .as_object_mut()
            .expect("snapshot object")
            .remove("flowerBattlePlayerStatusRevision");
        let restored_v7 = game_from_snapshot(&v7_like).expect("restore v7-like");
        assert_eq!(restored_v7.flower_battle_player_status_revision, 0);
    }

    /// WP #939A: flowerBattleSeed survives snapshot roundtrip; v6-shaped
    /// snaps (pre-#939A) restore to the safe default (0), never crash, and
    /// never re-roll a fresh random value at restore time.
    #[test]
    fn test_flower_battle_seed_snapshot_roundtrip() {
        use razzoozle_protocol::quizz::Quizz;

        let empty_quiz = Quizz {
            subject: "Seed".to_string(),
            questions: vec![],
            archived: None,
            theme_id: None,
            cover: None,
        };
        let mut game = Game::new(
            "game-seed-rt".to_string(),
            "INVSEEDRT".to_string(),
            "mgr".to_string(),
            "quiz".to_string(),
            empty_quiz,
        );
        game.flower_battle_seed = 987_654_321;

        let snap = game_to_snapshot(&game);
        assert_eq!(
            snap.get("flowerBattleSeed").and_then(|v| v.as_u64()),
            Some(987_654_321),
            "flowerBattleSeed must be present in v7 snapshot"
        );

        let restored = game_from_snapshot(&snap).expect("restore");
        assert_eq!(
            restored.flower_battle_seed, 987_654_321,
            "reconnect/restore must yield the identical seed (FlowerGardenScene determinism)"
        );

        // Defensive: drop flowerBattleSeed (simulates v6 snapshot) → default 0.
        let mut v6_like = snap.clone();
        v6_like
            .as_object_mut()
            .map(|o| o.remove("flowerBattleSeed"));
        let restored_v6 = game_from_snapshot(&v6_like).expect("restore v6-like");
        assert_eq!(
            restored_v6.flower_battle_seed, 0,
            "v6 snap must restore the safe static default, not a crash or fresh reroll"
        );
    }

    /// WP-SEASON-0/4: seasonState survives snapshot roundtrip (v9);
    /// v1–v8-shaped snaps (missing `seasonState`) restore to the safe
    /// `SeasonMode::Off` default, never a crash, never a silent re-roll.
    #[test]
    fn test_season_state_snapshot_roundtrip_v8_to_v9() {
        use razzoozle_engine::flower_battle::{SeasonKind, SeasonMode, WeatherKind, WeatherState};
        use razzoozle_protocol::quizz::Quizz;

        let empty_quiz = Quizz {
            subject: "Season".to_string(),
            questions: vec![],
            archived: None,
            theme_id: None,
            cover: None,
        };
        let mut game = Game::new(
            "game-season-rt".to_string(),
            "INVSEASONRT".to_string(),
            "mgr".to_string(),
            "quiz".to_string(),
            empty_quiz,
        );
        game.season_state.mode = SeasonMode::Balanced;
        game.season_state.current = SeasonKind::Winter;
        game.season_state.schedule.rounds_per_season = [3, 3, 2, 2];
        game.season_state.schedule.total_scored_rounds = 10;
        game.season_state.completed_eligible_scored_round_ordinal = 8;
        game.season_state
            .dormant_growth
            .insert("red".to_string(), 1);
        game.season_state
            .spring_bonus_granted
            .insert("red".to_string());
        game.season_state
            .autumn_offer_granted
            .insert("blue".to_string());
        game.season_state.active_weather = Some(WeatherState {
            kind: WeatherKind::Snow,
            rounds_remaining: 1,
            seed: 987_654,
        });
        game.season_state.announced_weather = Some(WeatherKind::Sunbeam);
        game.season_state.finale_dormant_applied = false;

        let snap = game_to_snapshot(&game);
        assert!(
            snap.get("seasonState").is_some(),
            "seasonState must be present in v9 snapshot"
        );

        let restored = game_from_snapshot(&snap).expect("restore v9");
        assert_eq!(restored.season_state, game.season_state);

        // Defensive: drop seasonState (simulates a v8 snapshot) → safe default.
        let mut v8_like = snap;
        v8_like
            .as_object_mut()
            .expect("snapshot object")
            .remove("seasonState");
        let restored_v8 = game_from_snapshot(&v8_like).expect("restore v8-like");
        assert_eq!(
            restored_v8.season_state,
            razzoozle_engine::flower_battle::SeasonState::default(),
            "v8 snap must restore the safe SeasonMode::Off default, not a crash"
        );
        assert_eq!(restored_v8.season_state.mode, SeasonMode::Off);
    }

    /// WP #932: activeEffects survive roundtrip; v4-shaped snaps restore empty.
    #[test]
    fn test_active_effects_snapshot_roundtrip() {
        use razzoozle_engine::flower_battle::{apply_effects, EffectsState, OfferedEffect};
        use razzoozle_protocol::quizz::Quizz;

        let empty_quiz = Quizz {
            subject: "Fx".to_string(),
            questions: vec![],
            archived: None,
            theme_id: None,
            cover: None,
        };
        let mut game = Game::new(
            "game-fx-rt".to_string(),
            "INVFX".to_string(),
            "mgr".to_string(),
            "quiz".to_string(),
            empty_quiz,
        );
        let mut fx = EffectsState::new();
        apply_effects(&mut fx, "red", OfferedEffect::Sunbeam, "o1").unwrap();
        apply_effects(&mut fx, "blue", OfferedEffect::UmbrellaShield, "o2").unwrap();
        apply_effects(
            &mut fx,
            "red",
            OfferedEffect::AcidRain {
                target_team_id: "blue".into(),
            },
            "o3",
        )
        .unwrap();
        fx.growth_stage.insert("red".into(), 4);
        game.flower_battle_effects = fx;

        let snap = game_to_snapshot(&game);
        assert!(
            snap.get("activeEffects").is_some(),
            "activeEffects must be present in v5 snapshot"
        );
        let restored = game_from_snapshot(&snap).expect("restore");
        assert_eq!(
            restored
                .flower_battle_effects
                .active
                .get("red")
                .map(|v| v.len()),
            Some(1),
            "sunbeam on red"
        );
        assert_eq!(
            restored
                .flower_battle_effects
                .active
                .get("blue")
                .map(|v| v.len()),
            Some(2),
            "umbrella + acid on blue"
        );
        assert_eq!(restored.flower_battle_effects.growth_of("red"), 4);
        assert!(restored
            .flower_battle_effects
            .applied_offers
            .contains_key("o1"));

        // Defensive: drop activeEffects (simulates v4 snapshot) → empty
        let mut v4_like = snap.clone();
        v4_like.as_object_mut().map(|o| o.remove("activeEffects"));
        let restored_v4 = game_from_snapshot(&v4_like).expect("restore v4-like");
        assert!(
            restored_v4.flower_battle_effects.active.is_empty(),
            "v4 snap must restore empty activeEffects"
        );
        assert!(restored_v4.flower_battle_effects.growth_stage.is_empty());
    }

    /// WP #878: experience_mode survives snapshot roundtrip; v2-shaped snaps restore as None.
    #[test]
    fn test_experience_mode_snapshot_roundtrip() {
        use razzoozle_protocol::game::{ExperienceMode, SelectedModes};
        use razzoozle_protocol::quizz::Quizz;

        let empty_quiz = Quizz {
            subject: "Exp".to_string(),
            questions: vec![],
            archived: None,
            theme_id: None,
            cover: None,
        };
        let mut game = Game::new(
            "game-exp-rt".to_string(),
            "INVEXP".to_string(),
            "mgr".to_string(),
            "quiz".to_string(),
            empty_quiz,
        );
        game.selected_modes = SelectedModes {
            scoring_mode: Some("speed".to_string()),
            team_mode: Some(true),
            klassen: None,
            end_screen: None,
            participant_cap: None,
            experience_mode: Some(ExperienceMode::PyramidClimb),
            round_recap: None,
            team_assignment: Default::default(),
            leaderboard: None,
            time_limit: None,
            team_count: None,
        };

        let snap = game_to_snapshot(&game);
        assert_eq!(
            snap.get("selectedModes")
                .and_then(|m| m.get("experienceMode"))
                .and_then(|v| v.as_str()),
            Some("pyramidClimb")
        );
        let restored = game_from_snapshot(&snap).expect("restore");
        assert_eq!(
            restored.selected_modes.experience_mode,
            Some(ExperienceMode::PyramidClimb)
        );

        // Defensive: drop experienceMode (simulates v2 snapshot) → None
        let mut v2_like = snap.clone();
        if let Some(modes) = v2_like.get_mut("selectedModes") {
            modes.as_object_mut().map(|o| o.remove("experienceMode"));
        }
        let restored_v2 = game_from_snapshot(&v2_like).expect("restore v2-like");
        assert_eq!(restored_v2.selected_modes.experience_mode, None);
    }

    #[test]
    fn terminal_cache_and_revision_roundtrip_for_all_modes_with_old_defaults() {
        use razzoozle_protocol::experience::{
            FinalResultsProjection, GameResultPlayerProjection, TerminalViewKind,
        };
        use razzoozle_protocol::game::ExperienceMode;

        let modes = [
            ExperienceMode::Classic,
            ExperienceMode::PyramidClimb,
            ExperienceMode::DeepSeaEscape,
            ExperienceMode::FlowerBattle,
        ];
        let mut last_snapshot = None;
        for mode in modes {
            let mut game = Game::new(
                format!("game-terminal-{mode:?}"),
                "INVFIN".into(),
                "mgr".into(),
                "quiz".into(),
                razzoozle_protocol::quizz::Quizz {
                    subject: "Finale".into(),
                    questions: vec![],
                    archived: None,
                    theme_id: None,
                    cover: None,
                },
            );
            game.selected_modes.experience_mode = Some(mode);
            game.terminal_view = Some(TerminalViewKind::RecapLeaderboard);
            game.final_results_projection = Some(FinalResultsProjection {
                player_rank: None,
                display_results: ["Alice", "Bob"]
                    .into_iter()
                    .map(|username| GameResultPlayerProjection {
                        username: username.into(),
                        points: 500,
                        rank: 1,
                    })
                    .collect(),
                team_standings: None,
                winner_team_ids: Some(vec!["blue".into()]),
            });
            game.experience_revision
                .store(37, std::sync::atomic::Ordering::Relaxed);

            let snapshot = game_to_snapshot(&game);
            let restored = game_from_snapshot(&snapshot).expect("terminal snapshot restore");
            assert_eq!(restored.selected_modes.experience_mode, Some(mode));
            assert_eq!(
                restored.terminal_view,
                Some(TerminalViewKind::RecapLeaderboard)
            );
            assert_eq!(
                restored.final_results_projection,
                game.final_results_projection
            );
            assert_eq!(
                restored
                    .experience_revision
                    .load(std::sync::atomic::Ordering::Relaxed),
                37
            );
            last_snapshot = Some(snapshot);
        }

        let mut old_snapshot = last_snapshot.expect("snapshot fixture");
        old_snapshot["finalResultsProjection"]["displayResults"][1]["rank"] = 2.into();
        let restored_ordinal = game_from_snapshot(&old_snapshot).expect("legacy ordinal ranks");
        assert_eq!(
            restored_ordinal
                .final_results_projection
                .unwrap()
                .display_results[1]
                .rank,
            1
        );

        let old_object = old_snapshot.as_object_mut().expect("snapshot object");
        old_object.remove("terminalView");
        old_object.remove("finalResultsProjection");
        old_object.remove("experienceRevision");
        let restored_old = game_from_snapshot(&old_snapshot).expect("old snapshot restore");
        assert_eq!(restored_old.terminal_view, None);
        assert_eq!(restored_old.final_results_projection, None);
        assert_eq!(
            restored_old
                .experience_revision
                .load(std::sync::atomic::Ordering::Relaxed),
            0
        );
    }

    /// WP #821: Snapshot with instance ID loads successfully with warning if IDs differ
    #[test]
    fn test_snapshot_instance_id_mismatch_warns_and_loads() {
        use crate::socket::test_support::{capture_logs, captured_logs};

        let snap = serde_json::json!({
            "gameId": "game-1",
            "inviteCode": "invite-1",
            "managerClientId": "mgr-client",
            "hostToken": "host-token",
            "started": false,
            "phase": "WAIT",
            "quizz": {"subject": "Test", "questions": []},
            "quizId": "quiz-1",
            "lowLatencyConfig": {"enabled": false},
            "players": [],
            "playerTokens": {},
            "autoMode": false,
            "currentQuestionIndex": 0,
            "snapshotInstanceId": "different-instance-uuid"
        });
        capture_logs();
        let restored = game_from_snapshot(&snap).expect("Should load");
        let logs = captured_logs();
        assert_eq!(restored.game_id, "game-1");
        assert_ne!(restored.snapshot_instance_id, "different-instance-uuid");
        assert!(logs.contains("WARN"), "{logs}");
        assert!(logs.contains("different-instance-uuid"), "{logs}");
        assert!(logs.contains(&restored.snapshot_instance_id), "{logs}");

        let saved = game_to_snapshot(&restored);
        assert!(game_from_snapshot(&saved).is_some());
        let logs = captured_logs();
        assert!(!logs.contains("WARN"), "{logs}");
    }

    /// WP #821: Old snapshot without an instance ID still loads.
    #[test]
    fn test_snapshot_without_instance_id_backward_compat() {
        use crate::socket::test_support::{capture_logs, captured_logs};

        let snap = serde_json::json!({
            "gameId": "old-game",
            "inviteCode": "old-invite",
            "managerClientId": "mgr-old",
            "hostToken": "old-token",
            "started": false,
            "phase": "WAIT",
            "quizz": {"subject": "Old Quiz", "questions": []},
            "quizId": "old-quiz",
            "lowLatencyConfig": {"enabled": false},
            "players": [],
            "playerTokens": {},
            "autoMode": false,
            "currentQuestionIndex": 0
        });
        capture_logs();
        let restored = game_from_snapshot(&snap).expect("Should load old");
        assert_eq!(restored.game_id, "old-game");
        assert!(!restored.snapshot_instance_id.is_empty());
        let logs = captured_logs();
        assert!(!logs.contains("WARN"), "{logs}");
    }

    /// Test roundtrip: pyramid_item_spawns persisted and restored correctly.
    /// v12 Fix validation: PyramidSpawnState with custom positions, spawn_seq, and granted teams.
    #[test]
    fn test_snapshot_roundtrip_pyramid_item_spawns() {
        let snap = serde_json::json!({
            "gameId": "game-pyramid-1",
            "inviteCode": "pyramid-inv",
            "managerClientId": "mgr",
            "hostToken": "token",
            "started": true,
            "phase": "SELECT_ANSWER",
            "quizz": {
                "subject": "Test",
                "questions": [
                    {
                        "question": "Q1?",
                        "answers": ["A", "B"],
                        "cooldown": 0,
                        "time": 10
                    }
                ]
            },
            "quizId": "quiz-1",
            "lowLatencyConfig": {"enabled": false},
            "players": [
                {
                    "id": "p1",
                    "clientId": "c1",
                    "connected": true,
                    "username": "Alice",
                    "points": 100,
                    "streak": 0,
                }
            ],
            "playerTokens": {},
            "autoMode": false,
            "currentQuestionIndex": 0,
            // v12: Pyramid item spawn state with custom positions and granted teams
            "pyramidItemSpawns": [
                {
                    "slotIndex": 0,
                    "step": 3,
                    "itemId": "Skip",
                    "spawnSeq": 1,
                    "grantedTeamIds": ["team-a", "team-b"]
                },
                {
                    "slotIndex": 1,
                    "step": 6,
                    "itemId": "PushDown",
                    "spawnSeq": 2,
                    "grantedTeamIds": ["team-a"]
                },
                {
                    "slotIndex": 2,
                    "step": 7,
                    "itemId": "PushDown",
                    "spawnSeq": 0,
                    "grantedTeamIds": []
                }
            ]
        });

        let restored = game_from_snapshot(&snap).expect("Failed to restore pyramid game");

        // Verify all 3 slots restored correctly
        assert_eq!(restored.pyramid_item_spawns.len(), 3);

        // Slot 0: custom position, Skip item, spawn_seq 1, 2 granted teams
        assert_eq!(restored.pyramid_item_spawns[0].slot_index, 0);
        assert_eq!(restored.pyramid_item_spawns[0].step, 3);
        assert_eq!(
            restored.pyramid_item_spawns[0].item_id,
            razzoozle_protocol::player::ItemTypeId::Skip
        );
        assert_eq!(restored.pyramid_item_spawns[0].spawn_seq, 1);
        assert_eq!(restored.pyramid_item_spawns[0].granted_team_ids.len(), 2);
        assert!(restored.pyramid_item_spawns[0]
            .granted_team_ids
            .contains("team-a"));
        assert!(restored.pyramid_item_spawns[0]
            .granted_team_ids
            .contains("team-b"));

        // Slot 1: custom position, PushDown item, spawn_seq 2, 1 granted team
        assert_eq!(restored.pyramid_item_spawns[1].slot_index, 1);
        assert_eq!(restored.pyramid_item_spawns[1].step, 6);
        assert_eq!(
            restored.pyramid_item_spawns[1].item_id,
            razzoozle_protocol::player::ItemTypeId::PushDown
        );
        assert_eq!(restored.pyramid_item_spawns[1].spawn_seq, 2);
        assert_eq!(restored.pyramid_item_spawns[1].granted_team_ids.len(), 1);
        assert!(restored.pyramid_item_spawns[1]
            .granted_team_ids
            .contains("team-a"));

        // Slot 2: custom position, PushDown item, spawn_seq 0, no granted teams
        assert_eq!(restored.pyramid_item_spawns[2].slot_index, 2);
        assert_eq!(restored.pyramid_item_spawns[2].step, 7);
        assert_eq!(
            restored.pyramid_item_spawns[2].item_id,
            razzoozle_protocol::player::ItemTypeId::PushDown
        );
        assert_eq!(restored.pyramid_item_spawns[2].spawn_seq, 0);
        assert!(restored.pyramid_item_spawns[2].granted_team_ids.is_empty());
    }

    /// Test backward compatibility: v11 snapshot without pyramidItemSpawns loads with defaults.
    /// v12 introduces pyramidItemSpawns; v1–v11 snapshots omit it → safe defaults.
    #[test]
    fn test_snapshot_backward_compat_pyramid_item_spawns_missing() {
        // Simulate a v11 snapshot without pyramidItemSpawns field
        let snap = serde_json::json!({
            "gameId": "game-v11-1",
            "inviteCode": "v11-inv",
            "managerClientId": "mgr",
            "hostToken": "token",
            "started": true,
            "phase": "SELECT_ANSWER",
            "quizz": {
                "subject": "Test",
                "questions": [
                    {
                        "question": "Q1?",
                        "answers": ["A", "B"],
                        "cooldown": 0,
                        "time": 10
                    }
                ]
            },
            "quizId": "quiz-1",
            "lowLatencyConfig": {"enabled": false},
            "players": [
                {
                    "id": "p1",
                    "clientId": "c1",
                    "connected": true,
                    "username": "Alice",
                    "points": 100,
                    "streak": 0,
                }
            ],
            "playerTokens": {},
            "autoMode": false,
            "currentQuestionIndex": 0,
            // v11 snapshots omit pyramidItemSpawns → restore should initialize defaults
        });

        let restored = game_from_snapshot(&snap).expect("Failed to restore v11 snapshot");

        // All 3 slots should be initialized to their defaults (fresh positions)
        assert_eq!(restored.pyramid_item_spawns.len(), 3);

        // Slot 0: default position 2, Skip item, spawn_seq 0, no granted teams
        assert_eq!(restored.pyramid_item_spawns[0].slot_index, 0);
        assert_eq!(restored.pyramid_item_spawns[0].step, 2);
        assert_eq!(
            restored.pyramid_item_spawns[0].item_id,
            razzoozle_protocol::player::ItemTypeId::Skip
        );
        assert_eq!(restored.pyramid_item_spawns[0].spawn_seq, 0);
        assert!(restored.pyramid_item_spawns[0].granted_team_ids.is_empty());

        // Slot 1: default position 5, PushDown item, spawn_seq 0, no granted teams
        assert_eq!(restored.pyramid_item_spawns[1].slot_index, 1);
        assert_eq!(restored.pyramid_item_spawns[1].step, 5);
        assert_eq!(
            restored.pyramid_item_spawns[1].item_id,
            razzoozle_protocol::player::ItemTypeId::PushDown
        );
        assert_eq!(restored.pyramid_item_spawns[1].spawn_seq, 0);
        assert!(restored.pyramid_item_spawns[1].granted_team_ids.is_empty());

        // Slot 2: default position 8, PushDown item, spawn_seq 0, no granted teams
        assert_eq!(restored.pyramid_item_spawns[2].slot_index, 2);
        assert_eq!(restored.pyramid_item_spawns[2].step, 8);
        assert_eq!(
            restored.pyramid_item_spawns[2].item_id,
            razzoozle_protocol::player::ItemTypeId::PushDown
        );
        assert_eq!(restored.pyramid_item_spawns[2].spawn_seq, 0);
        assert!(restored.pyramid_item_spawns[2].granted_team_ids.is_empty());
    }

    #[test]
    fn w009_lobby_snapshot_redistributes_closed_teams_before_start() {
        use serde_json::json;

        let snap = json!({
            "gameId": "game-w009",
            "inviteCode": "654321",
            "managerClientId": "mgr-client",
            "hostToken": "test-token",
            "autoMode": false,
            "started": false,
            "phase": "WAIT",
            "quizz": { "subject": "Test", "questions": [] },
            "quizId": "test-quiz",
            "selectedModes": {
                "scoringMode": "speed",
                "teamMode": true,
                "teamCount": 2
            },
            "startingTeams": [true, false, true, true],
            "players": [
                {
                    "id": "p1",
                    "clientId": "c1",
                    "connected": true,
                    "username": "Ada",
                    "points": 0,
                    "streak": 0,
                    "teamId": "red"
                },
                {
                    "id": "p2",
                    "clientId": "c2",
                    "connected": true,
                    "username": "Ben",
                    "points": 0,
                    "streak": 0,
                    "teamId": "green"
                },
                {
                    "id": "p3",
                    "clientId": "c3",
                    "connected": true,
                    "username": "Cleo",
                    "points": 0,
                    "streak": 0,
                    "teamId": "yellow"
                },
                {
                    "id": "p4",
                    "clientId": "c4",
                    "connected": true,
                    "username": "Dan",
                    "points": 0,
                    "streak": 0
                }
            ]
        });

        let restored = game_from_snapshot(&snap).expect("w009 lobby restores");
        assert_eq!(restored.engine.phase, GamePhase::ShowRoom);
        assert_eq!(restored.players[0].team_id.as_deref(), Some("red"));
        assert_eq!(restored.players[1].team_id.as_deref(), Some("blue"));
        assert_eq!(restored.players[2].team_id.as_deref(), Some("red"));
        assert_eq!(restored.players[3].team_id, None);
        for (p, ep) in restored.players.iter().zip(&restored.engine.players) {
            assert_eq!(p.team_id, ep.team_id);
        }
        assert_eq!(restored.starting_teams, [true, true, false, false]);
    }
}
