//! status.rs — OWNS: Status enum + StatusDataMap discriminated union
//! (the game:status / GAME.STATUS payload), plus RoundRecapAward.
//!

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use ts_rs::TS;

// Import Player from sibling module
use crate::game::{LeaderboardMode, TeamAssignment};
use crate::player::Player;
use crate::quizz::{Hotspot, QuestionMedia, SequencingItem};

// RoundRecapKey enum
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum RoundRecapKey {
    FastestFinger,
    FirstCorrect,
    Streak,
    HighestRoundScore,
    RankClimber,
    AchievementUnlock,
    SlowestPlayer,
    MostWrong,
}

/// RoundRecapAward for per-round highlights
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct RoundRecapAward {
    pub key: RoundRecapKey,
    pub winner_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub winner_avatar: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub value: Option<i32>,
}

/// TokenPos: per-token POS assignment (wortarten reveal)
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TokenPos {
    pub token: String,
    pub pos: String,
}

// Status enum
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[ts(export)]
pub enum Status {
    #[serde(rename = "SHOW_ROOM")]
    ShowRoom,
    #[serde(rename = "SHOW_START")]
    ShowStart,
    #[serde(rename = "SHOW_PREPARED")]
    ShowPrepared,
    #[serde(rename = "SHOW_QUESTION")]
    ShowQuestion,
    #[serde(rename = "SELECT_ANSWER")]
    SelectAnswer,
    #[serde(rename = "SHOW_RESULT")]
    ShowResult,
    #[serde(rename = "SHOW_RESPONSES")]
    ShowResponses,
    #[serde(rename = "SHOW_ROUND_RECAP")]
    ShowRoundRecap,
    #[serde(rename = "SHOW_LEADERBOARD")]
    ShowLeaderboard,
    #[serde(rename = "FINISHED")]
    Finished,
    #[serde(rename = "WAIT")]
    Wait,
    #[serde(rename = "PAUSED")]
    Paused,
}

// Data structs for each status variant

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ShowRoomData {
    pub text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub invite_code: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub team_mode: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional, type = "2 | 3 | 4")]
    pub team_count: Option<u8>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ShowStartData {
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub question_count: Option<u32>,
    pub time: i32,
    pub subject: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ShowPreparedData {
    pub total_answers: i32,
    pub question_number: i32,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[serde(rename = "type")]
    #[ts(optional)]
    pub question_type: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ShowQuestionData {
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub bonus: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub practice: Option<bool>,
    pub question: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub answers: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub display_order: Option<Vec<i32>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub media: Option<QuestionMedia>,
    pub cooldown: i32,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub submitted_by: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SelectAnswerData {
    pub question: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub answers: Option<Vec<String>>,
    /// Same permutation as in SHOW_QUESTION, which a reconnecting player misses.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub display_order: Option<Vec<i32>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub media: Option<QuestionMedia>,
    pub time: i32,
    pub total_player: i32,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[serde(rename = "type")]
    #[ts(optional)]
    pub question_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub min: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub max: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub step: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub unit: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub shuffled_chunks: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub shuffled_items: Option<Vec<SequencingItem>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub server_seq: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub server_now_ms: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub question_start_at_server_ms: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub answer_deadline_at_server_ms: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub submitted_by: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub sentence: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub tokens: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub pos_set: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none", rename = "disabledTokens")]
    #[ts(optional)]
    pub disabled_tokens: Option<Vec<i32>>,
    /// Fill-blank: text segments around slots (no solutions).
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub segments: Option<Vec<String>>,
    /// Fill-blank: per-slot option lists only (correctIndex stripped — anti-cheat).
    #[serde(skip_serializing_if = "Option::is_none", rename = "slotOptions")]
    #[ts(optional)]
    pub slot_options: Option<Vec<Vec<String>>>,
    /// Matching: left labels + option lists only (correctIndex stripped).
    #[serde(skip_serializing_if = "Option::is_none", rename = "matchItems")]
    #[ts(optional)]
    pub match_items: Option<Vec<MatchItemPlay>>,
    /// Drop-pin coordinate space. Zones stay on the server. Absent means legacy frame.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub hotspot_space: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub bonus: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub practice: Option<bool>,
    // Present as false when the host controls when to reveal.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional, type = "false")]
    pub time_limit: Option<bool>,
}

/// Matching play-time row (no correctIndex — anti-cheat).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct MatchItemPlay {
    pub label: String,
    pub options: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ShowResultData {
    pub correct: bool,
    pub message: String,
    pub points: i32,
    pub my_points: i32,
    pub rank: i32,
    pub ahead_of_me: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub streak: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub streak_bonus: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub bonus: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub practice: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub first_correct: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub first_correct_bonus: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub poll: Option<bool>,
    /// A part of the answer was right. Also in practice questions, which earn no points.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub partial: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub achievements: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub bonus_points: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub player_count: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub correct_indices: Option<Vec<u32>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub responses: Option<Vec<u32>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub correct_answer: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub correct_chunks: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub correct_options: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub correct_matches: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub correct_match_pairs: Option<Vec<(String, String)>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub correct_hotspot_index: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub drop_pin: Option<DropPinRevealData>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub correct_order: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub items: Option<Vec<SequencingItem>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub correct_token_pos: Option<Vec<TokenPos>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub auto_advance_ms: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub round_recap: Option<Vec<RoundRecapAward>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub scoring_mode: Option<ScoringMode>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub text_responses: Option<HashMap<String, i32>>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct DropPinPoint {
    pub x: f64,
    pub y: f64,
}

/// Drop-pin solution, sent only once answers have closed.
/// The player pin is private to the recipient, when present.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct DropPinRevealData {
    pub image_url: String,
    pub hotspots: Vec<Hotspot>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub hotspot_space: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub player_pin: Option<DropPinPoint>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum ScoringMode {
    Speed,
    Accuracy,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ShowResponsesData {
    pub question: String,
    pub responses: HashMap<String, i32>,
    pub solutions: Vec<i32>,
    pub answers: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub media: Option<QuestionMedia>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[serde(rename = "type")]
    #[ts(optional)]
    pub question_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub correct: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[serde(rename = "correctAnswer")]
    #[ts(optional)]
    pub correct_answer: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub unit: Option<String>,
    // WP-H gap 4: Node spreads the FULL Question object (`...question`) onto
    // SHOW_RESPONSES, so cooldown/time always ride along and min/max come with
    // it for slider questions. Node parity: results-broadcast.ts:201-226.
    pub cooldown: i32,
    pub time: i32,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub min: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub max: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub step: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub average_guess: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub text_responses: Option<HashMap<String, i32>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub accepted_answers: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub match_mode: Option<MatchMode>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub chunks: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub correct_chunks: Option<Vec<String>>,
    // Authored text around the fill-blank slots in the stage reveal.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub segments: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub correct_options: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub correct_matches: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub correct_match_pairs: Option<Vec<(String, String)>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub correct_hotspot_index: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub drop_pin: Option<DropPinRevealData>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub correct_order: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub items: Option<Vec<SequencingItem>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub correct_token_pos: Option<Vec<TokenPos>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub round_recap: Option<Vec<RoundRecapAward>>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum MatchMode {
    Exact,
    Normalized,
    Fuzzy,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ShowRoundRecapData {
    pub round_recap: Vec<RoundRecapAward>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub round: Option<usize>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ShowLeaderboardData {
    pub old_leaderboard: Vec<Player>,
    pub leaderboard: Vec<Player>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub view: Option<LeaderboardMode>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub team_standings: Option<Vec<TeamStanding>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub auto_advance_ms: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub round_recap: Option<Vec<RoundRecapAward>>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TeamStanding {
    pub team_id: String,
    pub points: i32,
    pub player_count: i32,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub growth_stage: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub rank: Option<i32>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct FinishedData {
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub player_count: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub quiz_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub study_allowed: Option<bool>,
    pub subject: String,
    pub top: Vec<Player>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub rank: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub team_standings: Option<Vec<TeamStanding>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    #[ts(type = "any")]
    pub recap: Option<serde_json::Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub auto_mode: Option<bool>,
    // W1-M3b: the host-selected end-screen render mode (full/top3/private),
    // echoed from the game's SelectedModes snapshot (W1-M2) so both the
    // manager (Podium) and player (PlayerFinished) clients can branch their
    // render. OPTIONAL/additive — absent for old clients/games created before
    // the snapshot existed.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub end_screen: Option<crate::game::EndScreen>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PlayerTeamStanding {
    pub rank: i32,
    pub points: i32,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub team_ahead: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct WaitData {
    pub text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub team_mode: Option<bool>,
    /// Sent only when the server assigns the team. Omitted for self-select and
    /// for payloads from before the field existed, so old phones keep the picker.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub team_assignment: Option<TeamAssignment>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional, type = "2 | 3 | 4")]
    pub team_count: Option<u8>,
    /// This player's team while the server assigns it. Omitted for self-select
    /// and for phones that joined before the field existed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub team_id: Option<String>,
    /// The other players who have a team, in the lobby of a game with teams. Only
    /// the own team while the server assigns it. Omitted while nobody has one.
    /// Later choices come as `player:updateLeaderboard`, later joins as a new WAIT.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub team_roster: Option<Vec<LobbyTeamMember>>,
}

/// Names and teams only: a phone needs no ids of the others.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct LobbyTeamMember {
    pub username: String,
    pub team_id: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PausedData {
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub reason: Option<String>,
}

/// GameStatus discriminated union: status name + data
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "name", content = "data")]
#[ts(export)]
pub enum GameStatus {
    #[serde(rename = "SHOW_ROOM")]
    ShowRoom(ShowRoomData),
    #[serde(rename = "SHOW_START")]
    ShowStart(ShowStartData),
    #[serde(rename = "SHOW_PREPARED")]
    ShowPrepared(ShowPreparedData),
    #[serde(rename = "SHOW_QUESTION")]
    ShowQuestion(ShowQuestionData),
    #[serde(rename = "SELECT_ANSWER")]
    SelectAnswer(SelectAnswerData),
    #[serde(rename = "SHOW_RESULT")]
    ShowResult(ShowResultData),
    #[serde(rename = "SHOW_RESPONSES")]
    ShowResponses(ShowResponsesData),
    #[serde(rename = "SHOW_ROUND_RECAP")]
    ShowRoundRecap(ShowRoundRecapData),
    #[serde(rename = "SHOW_LEADERBOARD")]
    ShowLeaderboard(ShowLeaderboardData),
    #[serde(rename = "FINISHED")]
    Finished(FinishedData),
    #[serde(rename = "WAIT")]
    Wait(WaitData),
    #[serde(rename = "PAUSED")]
    Paused(PausedData),
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn show_result_data(
        correct_options: Option<Vec<String>>,
        correct_matches: Option<Vec<String>>,
        correct_hotspot_index: Option<i32>,
    ) -> ShowResultData {
        ShowResultData {
            correct_indices: None,
            responses: None,
            correct: true,
            message: "Correct".to_string(),
            points: 100,
            my_points: 500,
            rank: 1,
            ahead_of_me: None,
            streak: None,
            streak_bonus: None,
            bonus: None,
            practice: None,
            first_correct: None,
            first_correct_bonus: None,
            poll: None,
            partial: None,
            achievements: None,
            bonus_points: None,
            player_count: None,
            correct_answer: None,
            correct_chunks: None,
            correct_options,
            correct_matches,
            correct_match_pairs: None,
            correct_hotspot_index,
            drop_pin: None,
            correct_order: None,
            items: None,
            correct_token_pos: None,
            auto_advance_ms: None,
            round_recap: None,
            scoring_mode: None,
            text_responses: None,
        }
    }

    #[test]
    fn show_leaderboard_view_is_optional() {
        let mut wire = json!({"oldLeaderboard": [], "leaderboard": []});
        let legacy: ShowLeaderboardData = serde_json::from_value(wire.clone()).unwrap();
        assert_eq!(serde_json::to_value(legacy).unwrap(), wire);

        wire["view"] = json!("top5");
        let top5: ShowLeaderboardData = serde_json::from_value(wire.clone()).unwrap();
        assert_eq!(serde_json::to_value(top5).unwrap(), wire);
    }

    #[test]
    fn show_result_serializes_correct_options() {
        let value = serde_json::to_value(show_result_data(
            Some(vec!["Alpha".to_string(), "Beta".to_string()]),
            None,
            None,
        ))
        .unwrap();

        assert_eq!(value.get("correctOptions"), Some(&json!(["Alpha", "Beta"])));
    }

    #[test]
    fn show_result_omits_absent_additive_correctness_fields() {
        let value = serde_json::to_value(show_result_data(None, None, None)).unwrap();

        assert!(value.get("correctOptions").is_none());
        assert!(value.get("correctMatches").is_none());
        assert!(value.get("correctMatchPairs").is_none());
        assert!(value.get("correctHotspotIndex").is_none());
    }

    #[test]
    fn show_responses_deserializes_correct_matches_and_hotspot_index() {
        let value = json!({
            "question": "Match these",
            "responses": {},
            "solutions": [],
            "answers": [],
            "cooldown": 5,
            "time": 20,
            "correctMatches": ["A=1", "B=2"],
            "correctHotspotIndex": 3
        });

        let data: ShowResponsesData = serde_json::from_value(value).unwrap();

        assert_eq!(
            data.correct_matches,
            Some(vec!["A=1".to_string(), "B=2".to_string()])
        );
        assert_eq!(data.correct_hotspot_index, Some(3));
        assert_eq!(data.correct_options, None);
    }

    #[test]
    fn test_show_start_roundtrip() {
        let json = json!({"name": "SHOW_START", "data": {"time": 5000, "subject": "Quiz"}});
        let status: GameStatus = serde_json::from_value(json.clone()).unwrap();
        match &status {
            GameStatus::ShowStart(d) => assert_eq!(d.time, 5000),
            _ => panic!(),
        }
        assert_eq!(serde_json::to_value(&status).unwrap(), json);
    }

    #[test]
    fn test_show_result_with_recap() {
        let json = json!({
            "name": "SHOW_RESULT",
            "data": {
                "correct": true,
                "message": "OK",
                "points": 100,
                "myPoints": 500,
                "rank": 1,
                "aheadOfMe": null,
                "roundRecap": [{
                    "key": "fastest_finger",
                    "winnerName": "Alice",
                    "value": 1000
                }],
                "scoringMode": "speed"
            }
        });
        let status: GameStatus = serde_json::from_value(json.clone()).unwrap();
        match &status {
            GameStatus::ShowResult(d) => {
                assert!(d.correct);
                assert_eq!(d.round_recap.as_ref().unwrap().len(), 1);
            }
            _ => panic!(),
        }
        assert_eq!(serde_json::to_value(&status).unwrap(), json);
    }
}
