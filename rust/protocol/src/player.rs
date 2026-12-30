//! player.rs — OWNS: the Player type, PLAYER S2C payloads
//! (player:successReconnect, player:updateLeaderboard, player:answerAck,
//! player:itemResult), plus CLOCK (clock:ping/pong) and METRICS
//! (metrics:report/subscribe/health) payloads.
//!
// filled by WP-player

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::experience::{DeepSeaPlayerStatus, FlowerBattlePlayerStatus, PyramidPlayerStatus};

// ============================================================================
// Core Player Type
// ============================================================================

/// Player type: core game participant data.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct Player {
    pub id: String,
    pub client_id: String,
    pub connected: bool,
    pub username: String,
    pub points: i32,
    pub streak: i32,
    #[serde(skip)]
    #[ts(skip)]
    pub player_token: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub is_bot: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub avatar: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub achievements: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub team_id: Option<String>,
    // Read legacy snapshots. New snapshots persist this separately from the wire roster.
    #[serde(skip_serializing)]
    #[ts(skip)]
    pub identifier_hash: Option<String>,
}

/// Question progress marker.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct GameUpdateQuestion {
    pub current: i32,
    pub total: i32,
}

// ============================================================================
// PLAYER S2C Payloads
// ============================================================================

/// Reason for answer acceptance/rejection (low-latency mode).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "snake_case")]
pub enum AnswerAckReason {
    Ok,
    Duplicate,
    TooLate,
    InvalidQuestion,
    InvalidAnswer,
}

/// Verdict on one answer. Sent for every answer with a `client_message_id`, and
/// for every accepted one in low-latency mode.
/// Emitted on `player:answerAck`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct AnswerAck {
    pub accepted: bool,
    pub reason: AnswerAckReason,
    pub server_received_at_ms: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub client_message_id: Option<String>,
}

/// Status payload (placeholder for cross-module type).
// FIXME cross-module: status.rs not yet written
pub type StatusValue = serde_json::Value;

/// A single player's confirmed choice, never the team's ballots.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum FlowerBattleVote {
    Powerup(String),
    TargetTeam(String),
}

/// Player reconnect payload emitted on `player:successReconnect`.
///
/// `flower_battle_player_status` is present only for FlowerBattle games and is
/// built from live game state + the reconnecting player's own team (never a
/// guessed/first-map team). Absent for other experience modes.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct PlayerSuccessReconnect {
    pub game_id: String,
    #[ts(type = "any")]
    pub status: StatusValue,
    pub player: PlayerReconnectInfo,
    pub current_question: GameUpdateQuestion,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub already_answered: Option<bool>,
    /// Set with `already_answered` when the player skipped the question: it is
    /// locked for them, but there is no answer.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub skipped: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub flower_battle_player_status: Option<FlowerBattlePlayerStatus>,
    /// `pyramid_player_status` mirrors `flower_battle_player_status`: present
    /// only for PyramidClimb games, built from live game state + the
    /// reconnecting player's own team (never guessed). Absent otherwise
    /// (WP-1306/pyws-1).
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub pyramid_player_status: Option<PyramidPlayerStatus>,
    /// `deep_sea_player_status` mirrors `pyramid_player_status`/
    /// `flower_battle_player_status`: present only for DeepSeaEscape games,
    /// built from live game state + the reconnecting player's own
    /// `client_id` (never guessed). Absent otherwise (WP-1307/dsws-1).
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub deep_sea_player_status: Option<DeepSeaPlayerStatus>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional, inline)]
    pub flower_battle_vote: Option<FlowerBattleVote>,
}

/// Minimal player info in reconnect.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct PlayerReconnectInfo {
    pub username: String,
    pub points: i32,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub avatar: Option<String>,
    /// Always sent: `null` clears a team the phone still remembers.
    pub team_id: Option<String>,
}

/// Leaderboard update payload.
/// Emitted on `player:updateLeaderboard`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct PlayerUpdateLeaderboard {
    pub leaderboard: Vec<LeaderboardPlayer>,
    /// The team this phone asked for and did not get. Only in the answer to that
    /// phone: a roster without it can also be about someone else's choice.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub refused_team: Option<String>,
}

/// Lobby roster row, sent to player sockets.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct LeaderboardPlayer {
    pub id: String,
    pub username: String,
    pub connected: bool,
    pub points: i32,
    pub streak: i32,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub avatar: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub team_id: Option<String>,
}

impl From<&Player> for LeaderboardPlayer {
    fn from(player: &Player) -> Self {
        Self {
            id: player.id.clone(),
            username: player.username.clone(),
            connected: player.connected,
            points: player.points,
            streak: player.streak,
            avatar: player.avatar.clone(),
            team_id: player.team_id.clone(),
        }
    }
}

// ============================================================================
// CLOCK S2C Payloads (Low-Latency Mode)
// ============================================================================

/// Clock sync ping (client monotonic timestamp).
/// Sent on `clock:ping`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct ClockPing {
    pub client_send_mono_ms: i64,
}

/// Clock sync pong response.
/// Emitted on `clock:pong`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct ClockPong {
    pub client_send_mono_ms: i64,
    pub server_now_ms: i64,
}

// ============================================================================
// METRICS C2S/S2C Payloads (Low-Latency Mode)
// ============================================================================

/// Metric kind enum.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub enum MetricKind {
    #[serde(rename = "rtt")]
    Rtt,
    #[serde(rename = "clockOffset")]
    ClockOffset,
    #[serde(rename = "answerAck")]
    AnswerAck,
}

/// Metrics sample report (client->server).
/// Sent on `metrics:report`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct MetricsReport {
    pub kind: MetricKind,
    pub value: f64,
}

/// Metrics subscription (client->server).
/// Sent on `metrics:subscribe`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct MetricsSubscribe {
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub game_id: Option<String>,
}

/// Metric percentiles (one bucket of rolling samples).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct MetricPercentiles {
    #[ts(optional)]
    pub p50: Option<f64>,
    #[ts(optional)]
    pub p95: Option<f64>,
    pub count: i32,
}

/// Metrics health snapshot (server->host).
/// Emitted on `metrics:health`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct MetricsHealthSnapshot {
    pub rtt: MetricPercentiles,
    pub clock_offset: MetricPercentiles,
    pub answer_ack: MetricPercentiles,
    pub reconnect_count: u64,
    pub rejected: std::collections::HashMap<String, u64>,
}

// ============================================================================
// PLAYER C2S Payloads (SEC-00: Contract Freeze)
// ============================================================================

/// SEC-00: canonical incoming wire shape of `player:selectedAnswer`.
/// Data container holding all answer submission fields.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PlayerSelectedAnswerData {
    /// Option index, or the slider value (may be fractional).
    #[serde(
        rename = "answerKey",
        default,
        skip_serializing_if = "Option::is_none",
        serialize_with = "crate::results_display::serialize_answer_number"
    )]
    pub answer_key: Option<f64>,
    #[serde(rename = "answerKeys", skip_serializing_if = "Option::is_none")]
    pub answer_keys: Option<Vec<i32>>,
    #[serde(rename = "answerText", skip_serializing_if = "Option::is_none")]
    pub answer_text: Option<String>,
    #[serde(rename = "clientMessageId", skip_serializing_if = "Option::is_none")]
    pub client_message_id: Option<String>,
    #[serde(rename = "playerToken", skip_serializing_if = "Option::is_none")]
    pub player_token: Option<String>,
    /// Zero-based question the player saw; an answer to another one is dropped.
    #[serde(rename = "questionIndex", skip_serializing_if = "Option::is_none")]
    pub question_index: Option<u32>,
}

/// SEC-00: canonical incoming wire shape of `player:selectedAnswer` with gameId.
/// This is the FROZEN contract — answer.rs parses ad-hoc serde_json::Value today;
/// SEC-04 will use this Type for parsing. Tests verify round-trip + legacy compat.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PlayerSelectedAnswer {
    #[serde(rename = "gameId")]
    pub game_id: String,
    pub data: PlayerSelectedAnswerData,
}

/// PyramidClimb confidence-wager level (WP conf-1). The team votes on this
/// during `GamePhase::ShowResult` (after the regular answer is in). Votes are
/// collected server-side and resolved once when leaving ShowResult so the
/// stake lands before the climb re-projects. High stakes more points if the
/// team's majority answer is correct, costs more if it is wrong — see
/// `razzoozle_engine::team_vote::confidence_stake_delta`.
/// Distinct from the exclusive `confidence` question type (`ConfidenceLevel` in TS).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "lowercase")]
pub enum PyramidConfidenceLevel {
    Low,
    Medium,
    High,
}

/// C2S payload for `player:selectConfidence`.
///
/// SEC-01: `player_token` is **required**, same gate as the FlowerBattle
/// power-up votes (`PowerupVotePayload`) — clientId alone is not auth.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct PlayerSelectConfidence {
    pub game_id: String,
    pub confidence: PyramidConfidenceLevel,
    pub player_token: String,
}

/// Item identity on the wire (WP p0-add-items-skeleton). Wire-stable enum —
/// adding a new variant is a backwards-incompatible change (R23). The first
/// two variants cover the skeleton: skip the current question, or push a
/// rival team down one step.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "kebab-case")]
pub enum ItemTypeId {
    Skip,
    PushDown,
}

/// C2S payload for `player:item:apply`.
///
/// SEC-01: `player_token` is **required**, same gate as
/// `PlayerSelectConfidence` / `PowerupVotePayload`. `target_team_id` is
/// optional and currently only meaningful for `PushDown` (skip ignores it).
/// `question_index` is the zero-based question on the player's screen when the
/// item was tapped; the server refuses the item once another question is open.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct PlayerItemApply {
    pub game_id: String,
    pub question_index: u32,
    pub item_id: ItemTypeId,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub target_team_id: Option<String>,
    pub player_token: String,
}

/// S2C payload for `player:itemResult` — server ack/deny response emitted to the
/// socket that initiated the `player:item:apply` request.
///
/// Additive wire contract (R23 — new event, no changes to existing payloads).
/// Wire-stable: accepted=true on success, accepted=false on any error. Failure
/// reasons are not exposed on this event (logged server-side only).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct PlayerItemResult {
    pub accepted: bool,
    pub item_id: ItemTypeId,
    #[ts(optional)]
    pub target_team_id: Option<String>,
}

/// S2C payload for `player:item:granted` — server-authoritative inventory
/// increment when a player's team's climber reaches (or is already past, in one
/// jump) a pickup's step. R23 additive. Delivered ONLY to the recipient's own
/// connected socket (pattern: `flower_battle_emit::emit_player_statuses`) —
/// never room-broadcast (per-player inventory truth, not public game state).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct PlayerItemGranted {
    pub game_id: String,
    pub item_id: ItemTypeId,
    /// Authoritative post-grant count for `item_id` (client sets, not adds —
    /// closes any optimistic-drift window).
    pub new_count: u8,
    /// Which team's climb triggered the grant (toast copy context).
    pub team_id: String,
}

// ============================================================================
// Tests
// ============================================================================

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn test_player_roundtrip() {
        let player = Player {
            id: "p1".to_string(),
            client_id: "c1".to_string(),
            connected: true,
            username: "Alice".to_string(),
            points: 100,
            streak: 3,
            player_token: None,
            is_bot: None,
            avatar: Some("data:image/svg+xml,...".to_string()),
            achievements: Some(vec!["first_correct".to_string()]),
            team_id: None,
            identifier_hash: None,
        };

        let json_str = serde_json::to_string(&player).unwrap();
        let restored: Player = serde_json::from_str(&json_str).unwrap();
        assert_eq!(player, restored);
    }

    #[test]
    fn test_answer_ack_roundtrip() {
        let ack = AnswerAck {
            accepted: true,
            reason: AnswerAckReason::Ok,
            server_received_at_ms: 1234567890,
            client_message_id: Some("tap-123".to_string()),
        };

        let json_str = serde_json::to_string(&ack).unwrap();
        let restored: AnswerAck = serde_json::from_str(&json_str).unwrap();
        assert_eq!(ack, restored);
    }

    #[test]
    fn test_player_success_reconnect_roundtrip() {
        let payload = PlayerSuccessReconnect {
            game_id: "g1".to_string(),
            status: json!({"name": "SHOW_QUESTION", "data": {}}),
            player: PlayerReconnectInfo {
                username: "Bob".to_string(),
                points: 50,
                avatar: Some("dicebear:micah:Bob".to_string()),
                team_id: Some("red".to_string()),
            },
            current_question: GameUpdateQuestion {
                current: 2,
                total: 5,
            },
            already_answered: Some(true),
            skipped: None,
            flower_battle_player_status: None,
            flower_battle_vote: None,
            pyramid_player_status: None,
            deep_sea_player_status: None,
        };

        let json_str = serde_json::to_string(&payload).unwrap();
        let restored: PlayerSuccessReconnect = serde_json::from_str(&json_str).unwrap();
        assert_eq!(payload, restored);
    }

    #[test]
    fn test_metrics_health_snapshot_roundtrip() {
        let snapshot = MetricsHealthSnapshot {
            rtt: MetricPercentiles {
                p50: Some(50.0),
                p95: Some(100.0),
                count: 10,
            },
            clock_offset: MetricPercentiles {
                p50: Some(5.0),
                p95: Some(15.0),
                count: 10,
            },
            answer_ack: MetricPercentiles {
                p50: None,
                p95: None,
                count: 0,
            },
            reconnect_count: 1,
            rejected: [("duplicate".to_string(), 2)].iter().cloned().collect(),
        };

        let json_str = serde_json::to_string(&snapshot).unwrap();
        let restored: MetricsHealthSnapshot = serde_json::from_str(&json_str).unwrap();
        assert_eq!(snapshot, restored);
    }

    #[test]
    fn test_player_selected_answer_roundtrip_all_fields() {
        let payload = PlayerSelectedAnswer {
            game_id: "g123".to_string(),
            data: PlayerSelectedAnswerData {
                answer_key: Some(1.0),
                answer_keys: Some(vec![0, 2]),
                answer_text: Some("typed answer".to_string()),
                client_message_id: Some("msg-456".to_string()),
                player_token: Some("token-abc123".to_string()),
                question_index: Some(2),
            },
        };

        let json_str = serde_json::to_string(&payload).unwrap();
        let json: serde_json::Value = serde_json::from_str(&json_str).unwrap();

        assert_eq!(json["gameId"], "g123");
        assert_eq!(json["data"]["answerKey"], 1);
        assert_eq!(json["data"]["answerKeys"], json!([0, 2]));
        assert_eq!(json["data"]["answerText"], "typed answer");
        assert_eq!(json["data"]["clientMessageId"], "msg-456");
        assert_eq!(json["data"]["playerToken"], "token-abc123");
        assert_eq!(json["data"]["questionIndex"], 2);

        let restored: PlayerSelectedAnswer = serde_json::from_str(&json_str).unwrap();
        assert_eq!(payload, restored);
    }

    #[test]
    fn test_player_selected_answer_legacy_without_token() {
        let legacy_json = json!({
            "gameId": "g456",
            "data": {
                "answerKey": 2,
                "answerText": "old client"
            }
        });

        let payload: PlayerSelectedAnswer = serde_json::from_value(legacy_json).unwrap();

        assert_eq!(payload.game_id, "g456");
        assert_eq!(payload.data.answer_key, Some(2.0));
        assert_eq!(payload.data.answer_text, Some("old client".to_string()));
        assert_eq!(payload.data.client_message_id, None);
        assert_eq!(payload.data.player_token, None);
    }

    #[test]
    fn test_player_selected_answer_skip_none_fields() {
        let payload = PlayerSelectedAnswer {
            game_id: "g789".to_string(),
            data: PlayerSelectedAnswerData {
                answer_key: Some(0.0),
                answer_keys: None,
                answer_text: None,
                client_message_id: None,
                player_token: None,
                question_index: None,
            },
        };

        let json_str = serde_json::to_string(&payload).unwrap();
        let json: serde_json::Value = serde_json::from_str(&json_str).unwrap();

        assert!(json["data"]["answerKey"].is_number());
        assert!(!json["data"].as_object().unwrap().contains_key("answerKeys"));
        assert!(!json["data"].as_object().unwrap().contains_key("answerText"));
        assert!(!json["data"]
            .as_object()
            .unwrap()
            .contains_key("clientMessageId"));
        assert!(!json["data"]
            .as_object()
            .unwrap()
            .contains_key("playerToken"));
    }

    #[test]
    fn test_player_select_confidence_roundtrip() {
        let payload = PlayerSelectConfidence {
            game_id: "g-pyramid".to_string(),
            confidence: PyramidConfidenceLevel::High,
            player_token: "tok-abc".to_string(),
        };

        let json_str = serde_json::to_string(&payload).unwrap();
        let json: serde_json::Value = serde_json::from_str(&json_str).unwrap();

        assert_eq!(json["gameId"], "g-pyramid");
        assert_eq!(json["confidence"], "high");
        assert_eq!(json["playerToken"], "tok-abc");

        let restored: PlayerSelectConfidence = serde_json::from_str(&json_str).unwrap();
        assert_eq!(payload, restored);
    }

    #[test]
    fn test_pyramid_confidence_level_lowercase_wire() {
        let json = json!({
            "gameId": "g1",
            "confidence": "medium",
            "playerToken": "tok-1"
        });

        let payload: PlayerSelectConfidence = serde_json::from_value(json).unwrap();
        assert_eq!(payload.confidence, PyramidConfidenceLevel::Medium);
    }

    #[test]
    fn test_player_select_confidence_missing_token_rejected() {
        // SEC-01: player_token is required — a legacy/malformed payload
        // without it must fail to deserialize, not silently default.
        let json = json!({
            "gameId": "g1",
            "confidence": "low"
        });
        assert!(serde_json::from_value::<PlayerSelectConfidence>(json).is_err());
    }

    #[test]
    fn test_player_item_apply_roundtrip_skip() {
        let payload = PlayerItemApply {
            game_id: "g1".to_string(),
            question_index: 2,
            item_id: ItemTypeId::Skip,
            target_team_id: None,
            player_token: "tok-skip".to_string(),
        };

        let json_str = serde_json::to_string(&payload).unwrap();
        let restored: PlayerItemApply = serde_json::from_str(&json_str).unwrap();
        assert_eq!(payload, restored);
        assert_eq!(restored.item_id, ItemTypeId::Skip);
        assert!(restored.target_team_id.is_none());

        let v: serde_json::Value = serde_json::from_str(&json_str).unwrap();
        // Wire shape: camelCase top-level, kebab-case for itemId (R23).
        assert_eq!(v["gameId"], "g1");
        assert_eq!(v["questionIndex"], 2);
        assert_eq!(v["itemId"], "skip");
        assert_eq!(v["playerToken"], "tok-skip");
        assert!(v.get("targetTeamId").is_none());
    }

    #[test]
    fn test_player_item_apply_roundtrip_push_down_with_target() {
        let payload = PlayerItemApply {
            game_id: "g1".to_string(),
            question_index: 2,
            item_id: ItemTypeId::PushDown,
            target_team_id: Some("blue".to_string()),
            player_token: "tok-pd".to_string(),
        };

        let json_str = serde_json::to_string(&payload).unwrap();
        let restored: PlayerItemApply = serde_json::from_str(&json_str).unwrap();
        assert_eq!(payload, restored);
        assert_eq!(restored.item_id, ItemTypeId::PushDown);
        assert_eq!(restored.target_team_id.as_deref(), Some("blue"));

        let v: serde_json::Value = serde_json::from_str(&json_str).unwrap();
        assert_eq!(v["itemId"], "push-down");
        assert_eq!(v["targetTeamId"], "blue");
    }

    #[test]
    fn test_player_item_apply_missing_token_rejected() {
        // SEC-01: player_token required.
        let json = json!({
            "gameId": "g1",
            "questionIndex": 2,
            "itemId": "skip"
        });
        assert!(serde_json::from_value::<PlayerItemApply>(json).is_err());
    }

    #[test]
    fn test_player_item_apply_missing_question_rejected() {
        // Without the question a late item could hit the next one.
        let json = json!({
            "gameId": "g1",
            "itemId": "skip",
            "playerToken": "tok"
        });
        assert!(serde_json::from_value::<PlayerItemApply>(json).is_err());
    }

    #[test]
    fn test_player_item_apply_unknown_item_id_rejected() {
        // R23: wire enum is closed — a stray string deserializes to nothing.
        let json = json!({
            "gameId": "g1",
            "questionIndex": 2,
            "itemId": "wat",
            "playerToken": "tok"
        });
        assert!(serde_json::from_value::<PlayerItemApply>(json).is_err());
    }

    #[test]
    fn test_player_item_result_roundtrip_accepted_skip() {
        let result = PlayerItemResult {
            accepted: true,
            item_id: ItemTypeId::Skip,
            target_team_id: None,
        };

        let json_str = serde_json::to_string(&result).unwrap();
        let restored: PlayerItemResult = serde_json::from_str(&json_str).unwrap();
        assert_eq!(result, restored);
        assert!(restored.accepted);
        assert_eq!(restored.item_id, ItemTypeId::Skip);
        assert!(restored.target_team_id.is_none());

        let v: serde_json::Value = serde_json::from_str(&json_str).unwrap();
        assert_eq!(v["accepted"], true);
        assert_eq!(v["itemId"], "skip");
    }

    #[test]
    fn test_player_item_result_roundtrip_denied_push_down() {
        let result = PlayerItemResult {
            accepted: false,
            item_id: ItemTypeId::PushDown,
            target_team_id: Some("red".to_string()),
        };

        let json_str = serde_json::to_string(&result).unwrap();
        let restored: PlayerItemResult = serde_json::from_str(&json_str).unwrap();
        assert_eq!(result, restored);
        assert!(!restored.accepted);
        assert_eq!(restored.item_id, ItemTypeId::PushDown);
        assert_eq!(restored.target_team_id.as_deref(), Some("red"));

        let v: serde_json::Value = serde_json::from_str(&json_str).unwrap();
        assert_eq!(v["accepted"], false);
        assert_eq!(v["itemId"], "push-down");
        assert_eq!(v["targetTeamId"], "red");
    }
}
