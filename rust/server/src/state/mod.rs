//! state.rs — In-memory game registry and state management.

use lazy_static::lazy_static;
use razzoozle_protocol::quizz::Quizz;
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::time::{SystemTime, UNIX_EPOCH};

mod empty_grace;
mod eviction;
mod game;
mod rate_limit;
mod registry;
#[cfg(test)]
mod role_tests;
pub mod snapshot;
pub mod socket_role;
#[cfg(test)]
pub(crate) mod tests;

pub use game::{AnswerWindow, Game, PlayerItemInventory, PyramidSpawnState};
pub use rate_limit::{client_throttle_key, RateLimiter};
pub use registry::GameRegistry;

// Resource caps (parity with Node)
pub const MAX_ACTIVE_GAMES: usize = 100;
pub const MAX_PLAYERS_PER_GAME: usize = 200;

// #477 — a manager may configure a lower per-game participant cap
// (ParticipantCapSetting.tsx). MAX_PLAYERS_PER_GAME stays the hard server
// ceiling: a configured value may only LOWER it, never raise it. `None`,
// `0`, and negative values all mean "no cap requested" and resolve to the
// hard ceiling — "unlimited" in this system means 200, not infinite. A
// requested value above the ceiling is clamped down to it rather than
// rejected outright, mirroring how the other per-game mode requests at
// game creation (socket/game.rs) degrade gracefully instead of failing
// the whole game creation.
pub fn resolve_player_cap(requested: Option<i64>) -> Option<usize> {
    match requested {
        Some(v) if v > 0 => Some((v as usize).min(MAX_PLAYERS_PER_GAME)),
        _ => None,
    }
}

pub const USERNAME_MIN_LEN: usize = 2;
pub const USERNAME_MAX_LEN: usize = 20;
pub const AVATAR_MAX_CHARS: usize = 64 * 1024;

// Valid team identifiers for team-mode games (parity with Node's TEAMS enum,
// packages/common/src/constants.ts).
pub const TEAMS: [&str; 4] = ["red", "blue", "green", "yellow"];

// Game eviction: TTL for finished/stale games (milliseconds)
pub const GAME_EVICTION_TTL_MS: u64 = 300_000; // 5 minutes

// ── Path-traversal protection ─────────────────────────────────────────────────
// Validate asset IDs (quiz/result file names) to prevent path-traversal attacks
lazy_static! {
    static ref SAFE_ID_REGEX: Regex = Regex::new("^[A-Za-z0-9_-]+$").unwrap();
}

const RESERVED_IDS: &[&str] = &["__proto__", "constructor", "prototype"];

/// Validate that an asset ID (quiz id, result id, etc.) is safe for use in file paths.
/// Rejects path-traversal attempts like "../../etc/passwd" and reserved prototype-pollution keys.
pub fn safe_asset_id(id: &str) -> Result<(), String> {
    if !SAFE_ID_REGEX.is_match(id) {
        return Err("Invalid asset id: contains forbidden characters".to_string());
    }

    if RESERVED_IDS.contains(&id) {
        return Err("Invalid asset id: reserved keyword".to_string());
    }

    Ok(())
}

// ── Solo results rate limiting and caps ────────────────────────────────────────
/// Budget per client key for a 60-second window. A class sharing one school IP
/// needs 35 × (1 quiz load + 30 answers + 1 score submission) = 1120 calls,
/// leaving 80 calls for retries or reloads.
pub const SOLO_RATE_MAX_PER_CLIENT: i32 = 1200;
pub const AUTH_RATE_MAX_PER_CLIENT: i32 = 10; // max 10 auth failures/min per client IP
pub const SOLO_RATE_WINDOW_MS: u64 = 60_000; // 60 seconds

/// Only missing public assignment IDs count against this per-client budget.
pub const ASSIGNMENT_MISS_RATE_MAX_PER_CLIENT: i32 = 120;

// ── Public question submission rate limiting (durable per-client + global cap) ──
pub const SUBMISSION_RATE_MAX_PER_CLIENT: i32 = 3; // max 3 submissions/60s per durable client
pub const SUBMISSION_RATE_WINDOW_MS: u64 = 60_000; // 60 seconds
pub const SUBMISSION_GLOBAL_MAX: i32 = 60; // max 60 submissions/min server-wide
pub const SUBMISSION_GLOBAL_WINDOW_MS: u64 = 60_000; // 60 seconds

// ── Student PIN validation rate limiting ──────────────────────────────────────
pub const PIN_RATE_MAX_PER_CLIENT: i32 = 3; // throttle once failures exceed 3 in 60s per key
pub const PIN_RATE_WINDOW_MS: u64 = 60_000; // 60 seconds
/// PIN checks per client key and window, apart from the solo budget. A class sharing one
/// school IP needs at most 35 × 5 = 175, so three classes can start at the same time.
pub const PIN_CHECK_RATE_MAX_PER_CLIENT: i32 = 600;
/// Hard limit for the entries of each PIN table.
pub const PIN_RATE_MAX_KEYS: usize = 10_000;

// ── Klassen live-join PIN throttle (A9 dual: game-scoped 5 fails / 5 min) ─────
pub const KLASSEN_PIN_RATE_MAX: i32 = 5; // max 5 failed PIN attempts / 5 min per (game, client_ip)
pub const KLASSEN_PIN_RATE_WINDOW_MS: u64 = 300_000; // 5 minutes

// ── Game-create rate limiting (per-authenticated-user) ──────────────────────────
/// SEC-03: max game-creates per authenticated user per window.
pub const GAME_CREATE_RATE_MAX_PER_USER: i32 = 60; // 60 creates/hour
pub const GAME_CREATE_RATE_WINDOW_MS: u64 = 3_600_000; // 1 hour

pub fn get_now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct QuizFixture {
    pub subject: String,
    pub questions: Vec<serde_json::Value>,
}

impl QuizFixture {
    /// Load fixture quiz (embedded at compile time so the server runs from any
    /// cwd — a runtime relative path panicked unless launched from rust/server/).
    pub fn load() -> Result<Quizz, Box<dyn std::error::Error>> {
        let contents = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/fixture-quiz.json"));
        let quiz: Quizz = serde_json::from_str(contents)?;
        Ok(quiz)
    }
}

// ── Solo-score payload structure caps ─────────────────────────────────────
pub const SOLO_SCORE_PLAYER_NAME_MAX: usize = 100; // Characters: solo_results.player_name VARCHAR(100)
pub const SOLO_SCORE_ANSWER_TEXT_MAX: usize = 10_000; // Max single answer text
pub const SOLO_SCORE_ASSIGNMENT_ID_MAX: usize = 255; // Max assignment ID length
