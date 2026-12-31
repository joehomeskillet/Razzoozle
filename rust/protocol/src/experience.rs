//! experience.rs — OWNS: game:experience S2C envelope + mode-specific payloads.
//!
//! WP #876 — Protokoll-Contract Experience-Modi (Wave-0-Freeze)
//! WP #927 — FlowerBattle domain contract (payload body + wire types)
//! WP #930 — FlowerBattle sun-points meter (per-team accumulation)
//! WP #931 — FlowerBattle power-up voting (previous_attacker_team_id)
//! WP #932 — FlowerBattle power-up effect state fields (expires/remaining)
//! WP #999 / WP-FLB-21A — S2C power-up event envelopes (Offered/Selected/Applied/Completed)
//! Date: 2026-07-30
//!
//! Wire family: `game:experience` with envelope
//!   { mode, phase, phaseStartedAtServerMs, phaseDurationMs, revision, payload }
//!
//! Anti-cheat / scope: NO question text, answer options, media URLs, or solution
//! content may appear in this envelope (those stay on game:status). See status.rs
//! ShowQuestionData / SelectAnswerData for what deliberately stays OUT of here.
//!
//! FlowerBattle mode-specific detail rides the same ExperienceTransition envelope
//! via `ExperiencePayload::FlowerBattle(FlowerBattlePayload)` — no second state machine.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::game::ExperienceMode;
use crate::player::{ItemTypeId, PyramidConfidenceLevel};
use crate::status::TeamStanding;

/// Wire recipe version for FlowerBattle background composition (SDD §24/§38).
/// Always `1` — not a free field; clients must not invent other values.
pub const FLOWER_BATTLE_RECIPE_VERSION: i32 = 1;

// ============================================================================
// Phase + envelope
// ============================================================================

// ============================================================================
// Terminal View: Finale-Anzeigelogik (WP-FINALE)
// ============================================================================

/// Terminal-View-Art: zeigt, welche Endansicht gerade gilt
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "snake_case")]
pub enum TerminalViewKind {
    /// Spielergebnis / Abschluss der aktuellen Szene
    FinalResults,
    /// Gesamtrangliste (Host drückt "Zurück")
    RecapLeaderboard,
}

/// GameResultPlayer-ähnliche Projektion
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct GameResultPlayerProjection {
    pub username: String,
    pub points: i32,
    pub rank: i32,
}

/// Sichere Ergebnis-Projektion für Finale-Ansicht
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct FinalResultsProjection {
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub player_rank: Option<i32>,
    pub display_results: Vec<GameResultPlayerProjection>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub team_standings: Option<Vec<TeamStanding>>,
    /// Flower Battle winners. Growth decides the battle, so they can have fewer
    /// points than other teams. Deep Sea sends an empty list on failure.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub winner_team_ids: Option<Vec<String>>,
}

/// Experience-mode phase within a live game (exactly 8 values).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "snake_case")]
pub enum ExperiencePhase {
    Intro,
    Question,
    AnswersLocked,
    Resolution,
    WorldTransition,
    LevelComplete,
    GameComplete,
    GameFailed,
}

/// S2C envelope for `game:experience` transitions.
///
/// Seven structural fields + mode-tagged `payload`. No question / media / solution
/// fields — anti-cheat and separation from `game:status`. The only free text is
/// the title of the quiz, and only in the intro.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct ExperienceTransition {
    pub mode: ExperienceMode,
    pub phase: ExperiencePhase,
    pub phase_started_at_server_ms: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub phase_duration_ms: Option<i64>,
    pub revision: i32,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub answered: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub total: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub terminal_view: Option<TerminalViewKind>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub results_projection: Option<FinalResultsProjection>,
    /// Title of the quiz while the scene loads: in the intro and for a screen that
    /// reconnects. Paired screens get no `SHOW_START`.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub subject: Option<String>,
    pub payload: ExperiencePayload,
}

// ============================================================================
// Shared payload fragments
// ============================================================================

// Shared payload fragments
// ============================================================================

/// Per-team climb state (PyramidClimb race form). Replaces the TeamStep stub.
/// `delta`/`last_ratio` are ONLY set in post-reveal broadcasts — reveal
/// discipline is enforced server-side (pattern: DeepSeaPlayerState).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct PyramidTeamState {
    pub team_id: String,
    pub name: String,
    /// 1-based rank: score desc, tie-break team_id asc (deterministic).
    pub rank: i32,
    /// Sum of member `Player.points` (projection, no second economy).
    /// The confidence wager (WP conf-1) never touches this field.
    pub score: i32,
    /// 0..=step_count. Derived from `score` PLUS the team's cumulative
    /// PyramidClimb confidence-wager balance (WP conf-1) — no longer
    /// strictly monotonic once a team starts wagering: a wrong high-stakes
    /// bet can knock a team back down. Wager-free teams keep the old
    /// score-only, always-climbing behavior.
    pub step: i32,
    /// Proportional step based on correct answers / total questions.
    /// Formula: round(correctAnswers * step_count / totalQuestions)
    pub proportional_step: i32,

    /// Steps gained (or LOST, WP conf-1) in the current post-reveal window;
    /// ALWAYS 0 pre-reveal. Can be negative when a confidence wager goes
    /// wrong badly enough to outweigh the round's own quiz-answer climb.
    pub delta: i32,
    /// Members with an answer in for the current question (pre-reveal safe).
    pub answered_count: i32,
    pub member_count: i32,
    /// Correct-member ratio 0..=1 for the revealed question — ONLY post-reveal.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub last_ratio: Option<f64>,
    /// This question's resolved confidence wager (WP conf-1) — `None` when
    /// the team cast no votes this round (the mechanic is optional) or
    /// pre-reveal. Purely informational for the client UI (a follow-up
    /// package); `step`/`delta` already reflect its effect either way.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub confidence_result: Option<PyramidConfidenceOutcome>,
}

/// Resolved PyramidClimb confidence-wager outcome for one team, one question
/// (WP conf-1). See `razzoozle_engine::team_vote::confidence_stake_delta`
/// for the balance table this `delta` was computed from.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct PyramidConfidenceOutcome {
    pub level: PyramidConfidenceLevel,
    pub correct: bool,
    /// Signed PyramidClimb-only score delta actually applied.
    pub delta: i32,
}

/// Deterministic pyramid-decor recipe input (FLB background pattern).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct PyramidBackground {
    pub seed: String,
    pub recipe_version: i32,
}

/// Bump when the client-side pyramid recipe changes incompatibly.
pub const PYRAMID_RECIPE_VERSION: i32 = 1;
/// 9 terraces + temple platform at step 9 (El-Castillo motif, design §1).
pub const PYRAMID_STEP_COUNT: i32 = 9;

/// Per-player race state for the DeepSea fish race
/// (docs/design/tiefsee-fischrennen-design.md §2). Content-free: no
/// question/answer/solution data. `last_correct` is only ever set in
/// post-reveal broadcasts — reveal discipline is enforced server-side.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct DeepSeaPlayerState {
    /// Reconnect-stable identity (`Player.client_id`), never the socket id.
    pub player_id: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub avatar: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub team_id: Option<String>,
    /// 1-based rank in canonical standings order (points desc, username asc).
    pub rank: i32,
    pub score: i32,
    pub streak: i32,
    /// Whether this player has an answer in for the current question (pre-reveal safe).
    pub answered: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub last_correct: Option<bool>,
    /// 0..=1, score normalized to the current leader (leader = 1.0).
    pub progress: f64,
}

/// Deterministic trench-decor recipe input (FLB background pattern).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct DeepSeaBackground {
    pub seed: String,
    pub recipe_version: i32,
}

/// Bump when the client-side trench recipe changes incompatibly.
pub const DEEP_SEA_RECIPE_VERSION: i32 = 1;

// ============================================================================
// FlowerBattle domain contract (WP #927)
// ============================================================================

/// FlowerBattle intra-mode phase (SDD §11 — 10 unit variants).
/// Distinct from [`ExperiencePhase`]; rides inside `FlowerBattleState`, not as a
/// second top-level envelope state machine.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "snake_case")]
pub enum FlowerBattlePhase {
    Start,
    Greeting,
    RoleAssignment,
    Preparation,
    Round1,
    Round2,
    Round3,
    Voting,
    Results,
    End,
}

/// Active temporary status effect on a FlowerBattle team (WP #932).
///
/// Fertilizer is **not** a status — it is applied instantly (+2 growth) and never
/// stored here. Wire shape is internally tagged (`kind` + camelCase fields).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum FlowerBattleEffect {
    /// Next base growth ≥1 gets +1; base 0 keeps this status until first ≥1 growth.
    Sunbeam {
        #[serde(rename = "expiresAfterQuestionId")]
        expires_after_question_id: i32,
    },
    /// Blocks exactly one negative effect, or expires after `remaining_questions`
    /// answered-question ticks (starts at 2).
    UmbrellaShield {
        #[serde(rename = "remainingQuestions")]
        remaining_questions: u8,
    },
    /// Next positive growth of the victim team is reduced by 1 (min 0), then consumed.
    /// If an umbrella shield is active on the victim when acid would apply, both are
    /// consumed and no penalty lands.
    AcidRain {
        #[serde(rename = "sourceTeamId")]
        source_team_id: String,
        #[serde(rename = "expiresAfterQuestionId")]
        expires_after_question_id: i32,
    },
    /// Victim team's growth contribution is zero for the question it targets,
    /// then consumed. Points / ranking are untouched; growth stage never drops.
    /// If an umbrella shield is active on the victim when the swarm would land,
    /// both are consumed and growth proceeds normally (same shield as acid rain).
    LocustSwarm {
        #[serde(rename = "sourceTeamId")]
        source_team_id: String,
        #[serde(rename = "expiresAfterQuestionId")]
        expires_after_question_id: i32,
    },
}

impl FlowerBattleEffect {
    /// Discriminator key matching wire `kind` / offer option ids.
    pub fn kind_key(&self) -> &'static str {
        match self {
            Self::Sunbeam { .. } => "sunbeam",
            Self::UmbrellaShield { .. } => "umbrella_shield",
            Self::AcidRain { .. } => "acid_rain",
            Self::LocustSwarm { .. } => "locust_swarm",
        }
    }

    #[inline]
    pub fn is_sunbeam(&self) -> bool {
        matches!(self, Self::Sunbeam { .. })
    }

    #[inline]
    pub fn is_umbrella_shield(&self) -> bool {
        matches!(self, Self::UmbrellaShield { .. })
    }

    #[inline]
    pub fn is_acid_rain(&self) -> bool {
        matches!(self, Self::AcidRain { .. })
    }

    #[inline]
    pub fn is_locust_swarm(&self) -> bool {
        matches!(self, Self::LocustSwarm { .. })
    }

    /// Negative statuses (max one per target team).
    #[inline]
    pub fn is_negative(&self) -> bool {
        self.is_acid_rain() || self.is_locust_swarm()
    }

    pub fn sunbeam(expires_after_question_id: i32) -> Self {
        Self::Sunbeam {
            expires_after_question_id,
        }
    }

    pub fn umbrella_shield(remaining_questions: u8) -> Self {
        Self::UmbrellaShield {
            remaining_questions,
        }
    }

    pub fn acid_rain(source_team_id: impl Into<String>, expires_after_question_id: i32) -> Self {
        Self::AcidRain {
            source_team_id: source_team_id.into(),
            expires_after_question_id,
        }
    }

    pub fn locust_swarm(source_team_id: impl Into<String>, expires_after_question_id: i32) -> Self {
        Self::LocustSwarm {
            source_team_id: source_team_id.into(),
            expires_after_question_id,
        }
    }
}

/// Deterministic garden-background seed + fixed recipe version.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct FlowerBattleBackground {
    pub seed: String,
    /// Always [`FLOWER_BATTLE_RECIPE_VERSION`] (`1`).
    pub recipe_version: i32,
}

/// Offered power-up choice during a FlowerBattle session.
/// `offer_type` is a free string on the contract surface (typed enum later).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct PowerupOffer {
    pub id: String,
    pub offer_type: String,
    /// Expiry as server epoch ms (same convention as `phaseStartedAtServerMs`).
    pub expires_at: i64,
}

/// Per-team public battle state (no solution / Q&A content).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct FlowerBattleTeamState {
    pub name: String,
    /// Member player UUIDs.
    pub members: Vec<String>,
    pub hp: f32,
    pub shield: i32,
    pub effects: Vec<FlowerBattleEffect>,
    /// Cumulative plant growth stage (0..=10).
    pub growth_stage: i32,
    /// Accumulated sun points for power-up triggers (WP #930).
    pub sun_points: i32,
    /// Points per offer. Zero disables the meter. Absent means three.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub sun_points_target: Option<u8>,
    /// Last team that successfully acid_rain-attacked this team (WP #931).
    /// Used to block back-to-back attacks from the same attacker team.
    /// `None` when never attacked (or after any reset policy lands later).
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub previous_attacker_team_id: Option<String>,
}

// ============================================================================
// FlowerBattle Season/Weather contract (WP-SEASON-0)
// ============================================================================
// Client-facing projection of `razzoozle_engine::flower_battle::SeasonState`
// (docs/sdd/flower-battle-v3-seasons.md §3/§8). Deliberately narrower than the
// engine type: idempotency guard sets (`spring_bonus_granted`,
// `autumn_offer_granted`, `dormant_growth`, `finale_dormant_applied`) are
// server-internal bookkeeping and never ride the wire — the HUD (§8) only
// needs mode/current season/schedule progress/weather status. Additive to
// `FlowerBattleState`, always present (mirrors `background`/`powerups`); a
// `SeasonMode::Off` default keeps pre-Season clients/tests unaffected.

/// One of the four seasons, or the one-shot Finale ("Fruehlingserwachen")
/// event (SDD §1 — never a 5th `ExperiencePhase`/`FlowerBattlePhase`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default, TS)]
#[ts(export)]
#[serde(rename_all = "snake_case")]
pub enum FlowerBattleSeasonKind {
    #[default]
    Spring,
    Summer,
    Autumn,
    Winter,
    Finale,
}

/// Season system activation level (SDD §1/§8). `Balanced` is the product
/// default; `Off` is also the safe fallback for pre-v9 snapshot restore.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default, TS)]
#[ts(export)]
#[serde(rename_all = "snake_case")]
pub enum FlowerBattleSeasonMode {
    #[default]
    Off,
    VisualOnly,
    Balanced,
    Chaotic,
}

/// Weather kind (SDD §3 base 4 + §13 Addendum V1.1 Rain/Thunderstorm/Snow).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "snake_case")]
pub enum FlowerBattleWeatherKind {
    Sunbeam,
    AcidRain,
    UmbrellaShield,
    Fertilizer,
    Rain,
    Thunderstorm,
    Snow,
}

/// Active/announced weather status projection (no seed — server-internal).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct FlowerBattleWeatherStatus {
    pub kind: FlowerBattleWeatherKind,
    pub rounds_remaining: u8,
}

/// Client-facing Season/Weather forecast block (SDD §8) riding inside
/// [`FlowerBattleState`]. WP-SEASON-0 wires this through with default values
/// only — schedule/resolution logic lands in WP-SEASON-1/2/5.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct FlowerBattleSeasonState {
    pub mode: FlowerBattleSeasonMode,
    pub current: FlowerBattleSeasonKind,
    /// `[spring, summer, autumn, winter]` round counts (SDD §4).
    pub rounds_per_season: [u32; 4],
    pub total_scored_rounds: u32,
    /// Rundenbasierter Fortschritt — NIE Wall-Clock (SDD §4).
    pub completed_eligible_scored_round_ordinal: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub active_weather: Option<FlowerBattleWeatherStatus>,
    /// Set exactly one round before `active_weather` (SDD §Weather).
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub announced_weather: Option<FlowerBattleWeatherKind>,
}

/// Full FlowerBattle mode state snapshot body.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct FlowerBattleState {
    pub phase: FlowerBattlePhase,
    pub teams: Vec<FlowerBattleTeamState>,
    pub background: FlowerBattleBackground,
    pub powerups: Vec<PowerupOffer>,
    /// Season/Weather forecast (WP-SEASON-0..7). Always present; `mode: off`
    /// means the season system is inactive for this game.
    pub season: FlowerBattleSeasonState,
    /// Players done with the current question, as in `game:playerAnswer`.
    /// Seeds the counter of a display that joins mid-question.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub answered_count: Option<i32>,
}

/// FlowerBattle payload body inside [`ExperiencePayload`].
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct FlowerBattlePayload {
    pub state: FlowerBattleState,
}

/// Personalized FlowerBattle state for one player.
///
/// Emitted only to the player's current socket on
/// `game:flowerBattle:playerStatus`. Team assignment and all battle values are
/// server-authoritative; clients must not infer a team from the public snapshot.
/// `revision` is a server-issued monotonic LWW ticket encoded as a canonical
/// decimal string so the full persisted `u64` range stays exact in JavaScript.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct FlowerBattlePlayerStatus {
    pub game_id: String,
    pub revision: String,
    pub question_index: i32,
    pub team_id: Option<String>,
    pub growth_stage: u8,
    pub max_growth_stage: u8,
    pub sun_points: u8,
    /// Points per offer. Zero disables the meter. Absent means three.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub sun_points_target: Option<u8>,
    pub active_effects: Vec<FlowerBattleEffect>,
    pub victory_resolved: bool,
    pub winner_team_ids: Vec<String>,
    pub is_winner: bool,
}

// ============================================================================
// FlowerBattle power-up vote C2S (WP #931 / SEC-01)
// ============================================================================

/// C2S payload for `player:flowerBattle:submitPowerupVote`.
///
/// `player_token` is **required** on the wire (SEC-01): server matches it against
/// the stored token for the socket's clientId before recording the vote.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct PowerupVotePayload {
    pub game_id: String,
    /// Index into the active offer option list.
    pub option_index: usize,
    /// Server-minted per-player secret from `game:successJoin` / localStorage.
    pub player_token: String,
    // Echoed in PowerupVoteAck; without it a denial is only a generic error event. (line-comment avoids ts-rs 10.x trailing-whitespace bug)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub client_message_id: Option<String>,
    // Offer the player voted on. Absent on tabs opened before this field. (line-comment avoids ts-rs 10.x trailing-whitespace bug)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub offer_id: Option<String>,
}

/// C2S payload for `player:flowerBattle:submitPowerupTargetVote`.
///
/// `player_token` is **required** (SEC-01) — same gate as [`PowerupVotePayload`].
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct TargetVotePayload {
    pub game_id: String,
    pub target_team_id: String,
    /// Server-minted per-player secret from `game:successJoin` / localStorage.
    pub player_token: String,
    // Echoed in PowerupVoteAck; without it a denial is only a generic error event. (line-comment avoids ts-rs 10.x trailing-whitespace bug)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub client_message_id: Option<String>,
    // Offer the selection came from. Absent on tabs opened before this field. (line-comment avoids ts-rs 10.x trailing-whitespace bug)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub offer_id: Option<String>,
}

// ============================================================================
// FlowerBattle power-up S2C envelopes (WP #999 / WP-FLB-21A)
// ============================================================================
// Event names stay in `constants::flower_battle` and TS EVENTS.FLOWER_BATTLE.
// Wire shapes only here — no engine import (avoid crate cycle); applied result
// is a stable protocol-local tagged union mirroring engine semantics.

/// S2C `game:flowerBattle:powerupOffered`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct PowerupOffered {
    pub game_id: String,
    pub team_id: String,
    pub offer: PowerupOffer,
}

/// S2C `game:flowerBattle:powerupSelected`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct PowerupSelected {
    pub game_id: String,
    pub team_id: String,
    pub offer_id: String,
    // Index into the active offer option list. (line-comment avoids ts-rs 10.x trailing-whitespace bug)
    pub option_index: usize,
    pub option_id: String,
    // Server epoch ms — deadline of the resolved vote, not the emit time. (line-comment avoids ts-rs 10.x trailing-whitespace bug)
    #[ts(type = "number")]
    pub selected_at_server_ms: i64,
    // Present only while a target vote is open for this selection. (line-comment avoids ts-rs 10.x trailing-whitespace bug)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub target_vote: Option<PowerupTargetVote>,
}

/// Open target vote carried by [`PowerupSelected`] — mirrors the server's vote state.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct PowerupTargetVote {
    // Server epoch ms — votes after this are rejected. (line-comment avoids ts-rs 10.x trailing-whitespace bug)
    #[ts(type = "number")]
    pub deadline_at_server_ms: i64,
    pub candidates: Vec<PowerupTargetCandidate>,
}

/// One opposing team in a [`PowerupTargetVote`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct PowerupTargetCandidate {
    pub team_id: String,
    // Umbrella shield active — still a legal target. (line-comment avoids ts-rs 10.x trailing-whitespace bug)
    pub shielded: bool,
    // False when the anti-repeat rule or an active negative effect blocks this team. (line-comment avoids ts-rs 10.x trailing-whitespace bug)
    pub selectable: bool,
}

/// Stable wire shape for the power-up application result.
///
/// Protocol-local (not engine `AppliedEffect`) so clients get a typed tagged
/// union without pulling engine into the protocol crate.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum PowerupAppliedResult {
    /// Instant stage bump (no lasting status).
    Fertilizer {
        #[serde(rename = "growthStage")]
        growth_stage: u8,
    },
    /// Status stored on the (possibly different) target team.
    Status {
        #[serde(rename = "teamId")]
        team_id: String,
        effect: FlowerBattleEffect,
    },
    /// Placeholder after snapshot restore (offer id known; payload not rehydrated).
    RestoredIdempotent,
}

/// S2C `game:flowerBattle:powerupApplied`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct PowerupApplied {
    pub game_id: String,
    pub source_team_id: String,
    pub option_id: String,
    // Absent for self-buffs (fertilizer / sunbeam / umbrella_shield). (line-comment avoids ts-rs 10.x trailing-whitespace bug)
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub target_team_id: Option<String>,
    pub applied: PowerupAppliedResult,
}

/// S2C `game:flowerBattle:gameCompleted`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct FlowerBattleCompleted {
    pub game_id: String,
    pub winner_team_ids: Vec<String>,
}

// ============================================================================
// Pending item vote + vote ack (V3 Wave-0-Freeze)
// ============================================================================
// V3 §11/§12 Wave-0-Freeze, Verdrahtung in Folge-WPs. Additive contract only
// -- no handler wiring / engine integration in this WP.

/// Consensus state of a [`PendingItemVote`].
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "snake_case")]
pub enum PendingItemVoteStatus {
    Open,
    Accepted,
    Rejected,
    Expired,
}

/// Pending item (power-up) vote awaiting team consensus.
///
/// V3 §11/§12 Wave-0-Freeze, Verdrahtung in Folge-WPs. No Q&A / solution
/// content -- same anti-cheat scope as the rest of `game:experience`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct PendingItemVote {
    pub vote_id: String,
    pub window_id: String,
    pub actor_team_id: String,
    pub proposed_by_player_id: String,
    pub item: String,
    /// Absent for self-buff items (mirrors [`PowerupApplied::target_team_id`]).
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub target_team_id: Option<String>,
    pub eligible_player_ids: Vec<String>,
    pub yes_player_ids: Vec<String>,
    pub no_player_ids: Vec<String>,
    pub opens_at_server_ms: i64,
    pub expires_at_server_ms: i64,
    pub status: PendingItemVoteStatus,
}

/// S2C ack for `game:flowerBattle:powerupVoteAck` -- command-level
/// acknowledgement of a player's cast vote on a [`PendingItemVote`].
///
/// V3 §11/§12 Wave-0-Freeze, Verdrahtung in Folge-WPs.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct PowerupVoteAck {
    pub client_message_id: String,
    pub accepted: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub reason: Option<String>,
    pub battle_revision: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub vote_id: Option<String>,
}

// ============================================================================
// Mode-tagged payload union (pattern: status.rs GameStatus)
// ============================================================================

/// Mode-specific payload body. Tagged union: `{ mode, data }`.
/// Classic remains a unit arm; FlowerBattle carries [`FlowerBattlePayload`].
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "mode", content = "data")]
#[ts(export)]
pub enum ExperiencePayload {
    #[serde(rename = "classic")]
    Classic,
    #[serde(rename = "pyramid")]
    Pyramid(PyramidPayload),
    #[serde(rename = "deepSea")]
    DeepSea(DeepSeaPayload),
    /// Attachment point for FlowerBattle domain state (WP #927).
    #[serde(rename = "flowerBattle")]
    FlowerBattle(FlowerBattlePayload),
}

/// Live server state of one collectible pickup slot (position + type +
/// idempotency generation). Always exactly 3 entries, ordered by
/// `slot_index`. Positions live in the SAME `step` domain as
/// `PyramidTeamState.step` (0..=9) — NOT `proportional_step`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct PyramidItemSpawn {
    /// Stable slot identity (0..3), constant across respawns.
    pub slot_index: i32,
    /// Terrace 1..=8 (never 0 = start, never 9 = temple/finish).
    pub step: i32,
    /// Fixed per `slot_index` — see §4.1 (never re-rolled on respawn).
    pub item_id: ItemTypeId,
    /// Increments on every collect+respawn. The idempotency/generation key
    /// — a (team_id, slot_index, spawn_seq) triple can grant at most once.
    pub spawn_seq: u32,
}
/// Per-player item inventory mirror for reconnect (R23 additive, protocol-native).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct PyramidItemCounts {
    pub skip: i32,
    pub push_down: i32,
}
/// PyramidClimb payload body — team climb projection (stateless per emit).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct PyramidPayload {
    pub team_steps: Vec<PyramidTeamState>,
    /// Mirrors PYRAMID_STEP_COUNT so the client renders terraces from data.
    pub step_count: i32,
    pub background: PyramidBackground,
    pub is_final_stretch: bool,
    pub item_spawns: Vec<PyramidItemSpawn>,
}

/// Personalized PyramidClimb status for one player (WP-1306/pyws-1).
///
/// Resolves the gap flagged by WP-pyr-p6-b2: the room broadcast
/// (`PyramidPayload.team_steps`) carries every team's row but never says
/// which one is the reconnecting client's own team, and `PlayerReconnectInfo`
/// stays mode-agnostic (`username`, `points`, shared by every experience
/// mode) on purpose.
///
/// Sent on `player:successReconnect` and live as `player:pyramidStatus`, built
/// from the SAME stateless team-step projection the broadcast uses, keyed by
/// the receiving player's own `team_id` — never a guessed/first team (pattern:
/// `FlowerBattlePlayerStatus`). No `name` field: pyramid teams have no
/// separate display name, `PyramidTeamState.name` already equals `team_id`.
/// No `revision`: every status is a full snapshot, built and sent under one Game
/// guard on both paths, so the ordered socket delivers them oldest to newest.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct PyramidPlayerStatus {
    pub game_id: String,
    pub team_id: Option<String>,
    /// Mirrors `PyramidPayload.step_count` (== `PYRAMID_STEP_COUNT`) so the
    /// client can render step progress without waiting for a broadcast.
    pub step_count: i32,
    /// Same field semantics as `PyramidTeamState` for the player's own team.
    /// `0` when `team_id` is absent or unresolved — never guessed (mirrors
    /// `FlowerBattlePlayerStatus.growth_stage`/`sun_points`).
    pub rank: i32,
    pub score: i32,
    pub step: i32,
    pub delta: i32,
    pub answered_count: i32,
    pub member_count: i32,
    pub item_counts: PyramidItemCounts,
    /// Teams this player may push down now (above step 0, own team excluded),
    /// sorted by id. Ids only: the standings of other teams stay on the
    /// display. Empty without an own team.
    pub target_team_ids: Vec<String>,
}

/// DeepSeaEscape payload body — fish race projection (stateless per emit).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct DeepSeaPayload {
    pub players: Vec<DeepSeaPlayerState>,
    pub background: DeepSeaBackground,
    pub is_final_stretch: bool,
}

/// Personalized DeepSeaEscape status for one player (WP-1307/dsws-1).
///
/// Same gap as `PyramidPlayerStatus` (see there), one experience mode over:
/// the room broadcast (`DeepSeaPayload.players`) carries every player's fish
/// but a reconnecting client can't tell which entry is its own, and
/// `PlayerReconnectInfo` stays mode-agnostic on purpose. Unlike Pyramid, a
/// fish belongs to exactly one player (not a team) — `DeepSeaPlayerState`
/// already carries a stable `player_id` (`Player.client_id`), so identity is
/// never ambiguous/absent the way `team_id` can be.
///
/// Emitted on `player:successReconnect` and, after every resolution, as
/// `player:deepSeaStatus`. Built from the SAME stateless
/// race projection the broadcast uses (`deep_sea_display::build_player_states`),
/// keyed by the reconnecting player's own `client_id` — never the first
/// standings row. No `name`: `PlayerReconnectInfo.username` in the SAME
/// envelope already carries it. No `avatar`/`teamId`/`answered`/`lastCorrect`:
/// not rendered by `DeepSeaPlayerStatus.tsx`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct DeepSeaPlayerStatus {
    pub game_id: String,
    pub player_id: String,
    /// Same field semantics as `DeepSeaPlayerState` for this player's own
    /// row. `0`/`0.0` when no matching standings row exists (should not
    /// normally happen once the player has reconnected) — never guessed.
    pub rank: i32,
    pub score: i32,
    pub streak: i32,
    pub progress: f64,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::game::ExperienceMode;
    use serde_json::json;

    #[test]
    fn experience_phase_wire_values() {
        let phases = [
            (ExperiencePhase::Intro, "intro"),
            (ExperiencePhase::Question, "question"),
            (ExperiencePhase::AnswersLocked, "answers_locked"),
            (ExperiencePhase::Resolution, "resolution"),
            (ExperiencePhase::WorldTransition, "world_transition"),
            (ExperiencePhase::LevelComplete, "level_complete"),
            (ExperiencePhase::GameComplete, "game_complete"),
            (ExperiencePhase::GameFailed, "game_failed"),
        ];
        for (phase, expected) in phases {
            assert_eq!(serde_json::to_value(phase).unwrap(), json!(expected));
        }
    }

    #[test]
    fn flower_battle_phase_wire_values() {
        let phases = [
            (FlowerBattlePhase::Start, "start"),
            (FlowerBattlePhase::Greeting, "greeting"),
            (FlowerBattlePhase::RoleAssignment, "role_assignment"),
            (FlowerBattlePhase::Preparation, "preparation"),
            (FlowerBattlePhase::Round1, "round1"),
            (FlowerBattlePhase::Round2, "round2"),
            (FlowerBattlePhase::Round3, "round3"),
            (FlowerBattlePhase::Voting, "voting"),
            (FlowerBattlePhase::Results, "results"),
            (FlowerBattlePhase::End, "end"),
        ];
        assert_eq!(phases.len(), 10);
        for (phase, expected) in phases {
            assert_eq!(serde_json::to_value(phase).unwrap(), json!(expected));
        }
    }

    #[test]
    fn flower_battle_effect_wire_values() {
        // Internally tagged objects (WP #932 status payloads).
        assert_eq!(
            serde_json::to_value(FlowerBattleEffect::sunbeam(7)).unwrap(),
            json!({"kind": "sunbeam", "expiresAfterQuestionId": 7})
        );
        assert_eq!(
            serde_json::to_value(FlowerBattleEffect::umbrella_shield(2)).unwrap(),
            json!({"kind": "umbrella_shield", "remainingQuestions": 2})
        );
        assert_eq!(
            serde_json::to_value(FlowerBattleEffect::acid_rain("red", 3)).unwrap(),
            json!({
                "kind": "acid_rain",
                "sourceTeamId": "red",
                "expiresAfterQuestionId": 3
            })
        );
        // Locust swarm mirrors acid_rain's wire shape exactly (WP-FLB-locust).
        assert_eq!(
            serde_json::to_value(FlowerBattleEffect::locust_swarm("red", 3)).unwrap(),
            json!({
                "kind": "locust_swarm",
                "sourceTeamId": "red",
                "expiresAfterQuestionId": 3
            })
        );
        assert!(FlowerBattleEffect::acid_rain("red", 0).is_negative());
        assert!(FlowerBattleEffect::locust_swarm("red", 0).is_negative());
        assert!(!FlowerBattleEffect::sunbeam(0).is_negative());
        assert!(!FlowerBattleEffect::umbrella_shield(1).is_negative());
    }

    #[test]
    fn flower_battle_payload_serialization() {
        let p = ExperiencePayload::FlowerBattle(FlowerBattlePayload {
            state: FlowerBattleState {
                phase: FlowerBattlePhase::Round1,
                teams: vec![FlowerBattleTeamState {
                    name: "Rose".into(),
                    members: vec!["uuid-a".into()],
                    hp: 100.0,
                    shield: 0,
                    effects: vec![FlowerBattleEffect::sunbeam(0)],
                    growth_stage: 4,
                    sun_points: 2,
                    sun_points_target: Some(5),
                    previous_attacker_team_id: Some("Violet".into()),
                }],
                background: FlowerBattleBackground {
                    seed: "sess-seed-1".into(),
                    recipe_version: FLOWER_BATTLE_RECIPE_VERSION,
                },
                powerups: vec![PowerupOffer {
                    id: "pu-1".into(),
                    offer_type: "sunbeam".into(),
                    expires_at: 1_700_000_000_500,
                }],
                season: FlowerBattleSeasonState::default(),
                answered_count: Some(3),
            },
        });
        let v = serde_json::to_value(&p).unwrap();
        assert_eq!(v["mode"], "flowerBattle");
        assert_eq!(v["data"]["state"]["phase"], "round1");
        assert_eq!(v["data"]["state"]["answeredCount"], 3);
        assert_eq!(v["data"]["state"]["background"]["seed"], "sess-seed-1");
        // Hard literal: recipeVersion must wire as 1 (never free).
        assert_eq!(v["data"]["state"]["background"]["recipeVersion"], 1);
        assert_eq!(FLOWER_BATTLE_RECIPE_VERSION, 1);
        assert_eq!(v["data"]["state"]["teams"][0]["name"], "Rose");
        assert_eq!(v["data"]["state"]["teams"][0]["hp"], 100.0);
        assert_eq!(
            v["data"]["state"]["teams"][0]["effects"][0]["kind"],
            "sunbeam"
        );
        assert_eq!(
            v["data"]["state"]["teams"][0]["effects"][0]["expiresAfterQuestionId"],
            0
        );
        assert_eq!(v["data"]["state"]["teams"][0]["sunPoints"], 2);
        assert_eq!(v["data"]["state"]["teams"][0]["sunPointsTarget"], 5);
        assert_eq!(
            v["data"]["state"]["teams"][0]["previousAttackerTeamId"],
            "Violet"
        );
        assert_eq!(v["data"]["state"]["powerups"][0]["id"], "pu-1");
        assert_eq!(
            v["data"]["state"]["powerups"][0]["expiresAt"],
            1_700_000_000_500_i64
        );
        assert_eq!(v["data"]["state"]["powerups"][0]["offerType"], "sunbeam");
        // Round-trip
        let back: ExperiencePayload = serde_json::from_value(v).unwrap();
        assert_eq!(back, p);
    }

    /// WP-SEASON-0: `season` rides the FlowerBattle envelope additively.
    /// Default (mode `off`) serializes camelCase with weather fields
    /// omitted; a populated state (active + announced weather) round-trips.
    #[test]
    fn flower_battle_season_state_serializes_camel_case_and_round_trips() {
        let off = FlowerBattleSeasonState::default();
        let v = serde_json::to_value(&off).unwrap();
        assert_eq!(v["mode"], "off");
        assert_eq!(v["current"], "spring");
        assert_eq!(v["roundsPerSeason"], json!([0, 0, 0, 0]));
        assert_eq!(v["totalScoredRounds"], 0);
        assert_eq!(v["completedEligibleScoredRoundOrdinal"], 0);
        assert!(v.get("activeWeather").is_none());
        assert!(v.get("announcedWeather").is_none());
        let back: FlowerBattleSeasonState = serde_json::from_value(v).unwrap();
        assert_eq!(back, off);

        let populated = FlowerBattleSeasonState {
            mode: FlowerBattleSeasonMode::Balanced,
            current: FlowerBattleSeasonKind::Winter,
            rounds_per_season: [3, 3, 2, 2],
            total_scored_rounds: 10,
            completed_eligible_scored_round_ordinal: 9,
            active_weather: Some(FlowerBattleWeatherStatus {
                kind: FlowerBattleWeatherKind::Sunbeam,
                rounds_remaining: 1,
            }),
            announced_weather: Some(FlowerBattleWeatherKind::Snow),
        };
        let v = serde_json::to_value(&populated).unwrap();
        assert_eq!(v["mode"], "balanced");
        assert_eq!(v["current"], "winter");
        assert_eq!(v["roundsPerSeason"], json!([3, 3, 2, 2]));
        assert_eq!(v["activeWeather"]["kind"], "sunbeam");
        assert_eq!(v["activeWeather"]["roundsRemaining"], 1);
        assert_eq!(v["announcedWeather"], "snow");
        let back: FlowerBattleSeasonState = serde_json::from_value(v).unwrap();
        assert_eq!(back, populated);
    }

    #[test]
    fn flower_battle_player_status_serialization_is_camel_case_and_structured() {
        let status = FlowerBattlePlayerStatus {
            game_id: "game-1".into(),
            revision: "42".into(),
            question_index: 2,
            team_id: Some("blue".into()),
            growth_stage: 7,
            max_growth_stage: 10,
            sun_points: 3,
            sun_points_target: None,
            active_effects: vec![
                FlowerBattleEffect::umbrella_shield(1),
                FlowerBattleEffect::acid_rain("red", 0),
            ],
            victory_resolved: true,
            winner_team_ids: vec!["blue".into(), "green".into()],
            is_winner: true,
        };

        let value = serde_json::to_value(status).unwrap();
        assert_eq!(value["revision"], "42");
        assert_eq!(value["gameId"], "game-1");
        assert_eq!(value["questionIndex"], 2);
        assert_eq!(value["teamId"], "blue");
        assert_eq!(value["growthStage"], 7);
        assert_eq!(value["maxGrowthStage"], 10);
        assert_eq!(value["sunPoints"], 3);
        assert!(value.get("sunPointsTarget").is_none());
        assert_eq!(value["activeEffects"][0]["kind"], "umbrella_shield");
        assert_eq!(value["activeEffects"][1]["sourceTeamId"], "red");
        assert_eq!(value["winnerTeamIds"], json!(["blue", "green"]));
        assert_eq!(value["isWinner"], true);
        assert!(value.get("game_id").is_none());
    }

    #[test]
    fn experience_payload_tagged_union_no_value_field() {
        let pyramid = ExperiencePayload::Pyramid(PyramidPayload {
            team_steps: vec![PyramidTeamState {
                team_id: "red".into(),
                name: "Red".into(),
                rank: 1,
                score: 100,
                step: 2,
                proportional_step: 0,
                delta: 1,
                answered_count: 1,
                member_count: 1,
                last_ratio: None,
                confidence_result: None,
            }],
            step_count: 9,
            background: PyramidBackground {
                seed: "test".into(),
                recipe_version: PYRAMID_RECIPE_VERSION,
            },
            is_final_stretch: false,
            item_spawns: vec![],
        });
        let v = serde_json::to_value(&pyramid).unwrap();
        assert_eq!(v["mode"], "pyramid");
        assert!(v.get("data").is_some());
        assert!(v.get("value").is_none());

        let classic = ExperiencePayload::Classic;
        let v = serde_json::to_value(&classic).unwrap();
        assert_eq!(v, json!({"mode": "classic"}));

        let flower = ExperiencePayload::FlowerBattle(FlowerBattlePayload {
            state: FlowerBattleState {
                phase: FlowerBattlePhase::Start,
                teams: vec![],
                background: FlowerBattleBackground {
                    seed: "x".into(),
                    recipe_version: 1,
                },
                powerups: vec![],
                season: FlowerBattleSeasonState::default(),
                answered_count: None,
            },
        });
        let v = serde_json::to_value(&flower).unwrap();
        assert_eq!(v["mode"], "flowerBattle");
        assert!(v.get("data").is_some());
        assert!(v["data"]["state"].get("answeredCount").is_none());
        assert!(v.get("value").is_none());
    }

    #[test]
    fn experience_transition_envelope_fields() {
        let t = ExperienceTransition {
            mode: ExperienceMode::PyramidClimb,
            phase: ExperiencePhase::Question,
            phase_started_at_server_ms: 1_700_000_000_000,
            phase_duration_ms: Some(20_000),
            revision: 3,
            answered: Some(7),
            total: Some(12),
            terminal_view: None,
            results_projection: None,
            subject: None,
            payload: ExperiencePayload::Pyramid(PyramidPayload {
                team_steps: vec![],
                step_count: PYRAMID_STEP_COUNT,
                background: PyramidBackground {
                    seed: "test".into(),
                    recipe_version: PYRAMID_RECIPE_VERSION,
                },
                is_final_stretch: false,
                item_spawns: vec![],
            }),
        };
        let v = serde_json::to_value(&t).unwrap();
        assert_eq!(v["mode"], "pyramidClimb");
        assert_eq!(v["phase"], "question");
        assert_eq!(v["phaseStartedAtServerMs"], 1_700_000_000_000_i64);
        assert_eq!(v["phaseDurationMs"], 20_000);
        assert_eq!(v["revision"], 3);
        assert_eq!(v["answered"], 7);
        assert_eq!(v["total"], 12);
        assert!(v["payload"].is_object());
        // No question/answer/media/solution free-text keys on the envelope.
        for forbidden in [
            "question",
            "answers",
            "media",
            "solutions",
            "correct",
            "message",
            "value",
        ] {
            assert!(
                v.get(forbidden).is_none(),
                "forbidden key present: {forbidden}"
            );
        }

        let t_without_progress = ExperienceTransition {
            answered: None,
            total: None,
            ..t
        };
        let v = serde_json::to_value(&t_without_progress).unwrap();
        assert!(v.get("answered").is_none());
        assert!(v.get("total").is_none());
    }

    #[test]
    fn powerup_vote_payload_requires_player_token() {
        let p = PowerupVotePayload {
            game_id: "g1".into(),
            option_index: 1,
            player_token: "tok-a".into(),
            client_message_id: None,
            offer_id: None,
        };
        let v = serde_json::to_value(&p).unwrap();
        assert_eq!(v["gameId"], "g1");
        assert_eq!(v["optionIndex"], 1);
        assert_eq!(v["playerToken"], "tok-a");
        let back: PowerupVotePayload = serde_json::from_value(v).unwrap();
        assert_eq!(back, p);

        // Missing playerToken must fail deserialize (SEC-01 required field).
        let missing = json!({"gameId": "g1", "optionIndex": 0});
        assert!(serde_json::from_value::<PowerupVotePayload>(missing).is_err());

        // Tabs opened before offerId existed must still deserialize.
        let legacy = json!({"gameId": "g1", "optionIndex": 0, "playerToken": "tok-a"});
        let old: PowerupVotePayload = serde_json::from_value(legacy).unwrap();
        assert_eq!(old.offer_id, None);
        let named =
            json!({"gameId": "g1", "optionIndex": 0, "playerToken": "tok-a", "offerId": "offer-b"});
        let current: PowerupVotePayload = serde_json::from_value(named).unwrap();
        assert_eq!(current.offer_id.as_deref(), Some("offer-b"));
    }

    #[test]
    fn target_vote_payload_requires_player_token() {
        let p = TargetVotePayload {
            game_id: "g1".into(),
            target_team_id: "blue".into(),
            player_token: "tok-b".into(),
            client_message_id: Some("msg-1".into()),
            offer_id: None,
        };
        let v = serde_json::to_value(&p).unwrap();
        assert_eq!(v["gameId"], "g1");
        assert_eq!(v["targetTeamId"], "blue");
        assert_eq!(v["playerToken"], "tok-b");
        assert_eq!(v["clientMessageId"], "msg-1");
        let back: TargetVotePayload = serde_json::from_value(v).unwrap();
        assert_eq!(back, p);

        let missing = json!({"gameId": "g1", "targetTeamId": "blue"});
        assert!(serde_json::from_value::<TargetVotePayload>(missing).is_err());

        let legacy = json!({"gameId": "g1", "targetTeamId": "blue", "playerToken": "tok-b"});
        let old: TargetVotePayload = serde_json::from_value(legacy).unwrap();
        assert_eq!(old.offer_id, None);
    }

    // -------------------------------------------------------------------------
    // WP-FLB-21A / #999 — S2C power-up event envelopes (golden serde)
    // -------------------------------------------------------------------------

    #[test]
    fn powerup_offered_s2c_golden() {
        let offered = PowerupOffered {
            game_id: "g1".into(),
            team_id: "blue".into(),
            offer: PowerupOffer {
                id: "offer-1".into(),
                offer_type: "fertilizer,sunbeam,acid_rain".into(),
                expires_at: 1_700_000_000_500,
            },
        };
        let v = serde_json::to_value(&offered).unwrap();
        assert_eq!(
            v,
            json!({
                "gameId": "g1",
                "teamId": "blue",
                "offer": {
                    "id": "offer-1",
                    "offerType": "fertilizer,sunbeam,acid_rain",
                    "expiresAt": 1_700_000_000_500_i64
                }
            })
        );
        // No Q&A / secret fields on this envelope.
        for forbidden in ["question", "answers", "playerToken", "secret", "correct"] {
            assert!(v.get(forbidden).is_none(), "forbidden key: {forbidden}");
        }
        let back: PowerupOffered = serde_json::from_value(v).unwrap();
        assert_eq!(back, offered);
    }

    #[test]
    fn powerup_selected_s2c_golden() {
        let selected = PowerupSelected {
            game_id: "g1".into(),
            team_id: "blue".into(),
            offer_id: "offer-1".into(),
            option_index: 1,
            option_id: "sunbeam".into(),
            selected_at_server_ms: 1_700_000_001_000,
            target_vote: None,
        };
        let v = serde_json::to_value(&selected).unwrap();
        assert_eq!(
            v,
            json!({
                "gameId": "g1",
                "teamId": "blue",
                "offerId": "offer-1",
                "optionIndex": 1,
                "optionId": "sunbeam",
                "selectedAtServerMs": 1_700_000_001_000_i64
            })
        );
        let back: PowerupSelected = serde_json::from_value(v).unwrap();
        assert_eq!(back, selected);
    }

    // The web test TargetTeamVote.test.tsx feeds this exact payload to the client.
    #[test]
    fn powerup_selected_target_vote_golden() {
        let selected = PowerupSelected {
            game_id: "game-1".into(),
            team_id: "red".into(),
            offer_id: "offer-1".into(),
            option_index: 2,
            option_id: "acid_rain".into(),
            selected_at_server_ms: 1_700_000_001_000,
            target_vote: Some(PowerupTargetVote {
                deadline_at_server_ms: 1_700_000_020_000,
                candidates: vec![PowerupTargetCandidate {
                    team_id: "blue".into(),
                    shielded: true,
                    selectable: true,
                }],
            }),
        };
        let v = serde_json::to_value(&selected).unwrap();
        assert_eq!(
            v,
            json!({
                "gameId": "game-1",
                "teamId": "red",
                "offerId": "offer-1",
                "optionIndex": 2,
                "optionId": "acid_rain",
                "selectedAtServerMs": 1_700_000_001_000_i64,
                "targetVote": {
                    "deadlineAtServerMs": 1_700_000_020_000_i64,
                    "candidates": [{ "teamId": "blue", "shielded": true, "selectable": true }]
                }
            })
        );
        let back: PowerupSelected = serde_json::from_value(v).unwrap();
        assert_eq!(back, selected);
    }

    #[test]
    fn powerup_applied_s2c_golden_fertilizer_and_status() {
        // Self-buff: no targetTeamId; applied = fertilizer instant growth.
        let fert = PowerupApplied {
            game_id: "g1".into(),
            source_team_id: "blue".into(),
            option_id: "fertilizer".into(),
            target_team_id: None,
            applied: PowerupAppliedResult::Fertilizer { growth_stage: 4 },
        };
        let v = serde_json::to_value(&fert).unwrap();
        assert_eq!(
            v,
            json!({
                "gameId": "g1",
                "sourceTeamId": "blue",
                "optionId": "fertilizer",
                "applied": { "kind": "fertilizer", "growthStage": 4 }
            })
        );
        assert!(v.get("targetTeamId").is_none());
        let back: PowerupApplied = serde_json::from_value(v).unwrap();
        assert_eq!(back, fert);

        // Targeted status: acid_rain with targetTeamId + applied status arm.
        let acid = PowerupApplied {
            game_id: "g1".into(),
            source_team_id: "blue".into(),
            option_id: "acid_rain".into(),
            target_team_id: Some("red".into()),
            applied: PowerupAppliedResult::Status {
                team_id: "red".into(),
                effect: FlowerBattleEffect::acid_rain("blue", 0),
            },
        };
        let v = serde_json::to_value(&acid).unwrap();
        assert_eq!(
            v,
            json!({
                "gameId": "g1",
                "sourceTeamId": "blue",
                "optionId": "acid_rain",
                "targetTeamId": "red",
                "applied": {
                    "kind": "status",
                    "teamId": "red",
                    "effect": {
                        "kind": "acid_rain",
                        "sourceTeamId": "blue",
                        "expiresAfterQuestionId": 0
                    }
                }
            })
        );
        let back: PowerupApplied = serde_json::from_value(v).unwrap();
        assert_eq!(back, acid);

        // Restored idempotent placeholder (reconnect / snapshot path).
        let restored = PowerupApplied {
            game_id: "g1".into(),
            source_team_id: "blue".into(),
            option_id: "sunbeam".into(),
            target_team_id: None,
            applied: PowerupAppliedResult::RestoredIdempotent,
        };
        let v = serde_json::to_value(&restored).unwrap();
        assert_eq!(
            v,
            json!({
                "gameId": "g1",
                "sourceTeamId": "blue",
                "optionId": "sunbeam",
                "applied": { "kind": "restored_idempotent" }
            })
        );
        let back: PowerupApplied = serde_json::from_value(v).unwrap();
        assert_eq!(back, restored);
    }

    #[test]
    fn powerup_applied_s2c_golden_locust_swarm() {
        // Locust swarm mirrors acid_rain's targeted-status shape exactly.
        let locust = PowerupApplied {
            game_id: "g1".into(),
            source_team_id: "blue".into(),
            option_id: "locust_swarm".into(),
            target_team_id: Some("red".into()),
            applied: PowerupAppliedResult::Status {
                team_id: "red".into(),
                effect: FlowerBattleEffect::locust_swarm("blue", 0),
            },
        };
        let v = serde_json::to_value(&locust).unwrap();
        assert_eq!(
            v,
            json!({
                "gameId": "g1",
                "sourceTeamId": "blue",
                "optionId": "locust_swarm",
                "targetTeamId": "red",
                "applied": {
                    "kind": "status",
                    "teamId": "red",
                    "effect": {
                        "kind": "locust_swarm",
                        "sourceTeamId": "blue",
                        "expiresAfterQuestionId": 0
                    }
                }
            })
        );
        let back: PowerupApplied = serde_json::from_value(v).unwrap();
        assert_eq!(back, locust);
    }

    #[test]
    fn flower_battle_completed_s2c_golden() {
        let completed = FlowerBattleCompleted {
            game_id: "g1".into(),
            winner_team_ids: vec!["blue".into(), "green".into()],
        };
        let v = serde_json::to_value(&completed).unwrap();
        assert_eq!(
            v,
            json!({
                "gameId": "g1",
                "winnerTeamIds": ["blue", "green"]
            })
        );
        for forbidden in ["question", "answers", "secret", "playerToken", "teams"] {
            assert!(v.get(forbidden).is_none(), "forbidden key: {forbidden}");
        }
        let back: FlowerBattleCompleted = serde_json::from_value(v).unwrap();
        assert_eq!(back, completed);
    }

    // -------------------------------------------------------------------------
    // V3 Wave-0-Freeze -- pending item vote + vote ack (golden serde)
    // -------------------------------------------------------------------------

    #[test]
    fn pending_item_vote_status_wire_values() {
        let statuses = [
            (PendingItemVoteStatus::Open, "open"),
            (PendingItemVoteStatus::Accepted, "accepted"),
            (PendingItemVoteStatus::Rejected, "rejected"),
            (PendingItemVoteStatus::Expired, "expired"),
        ];
        for (status, expected) in statuses {
            assert_eq!(serde_json::to_value(status).unwrap(), json!(expected));
        }
    }

    #[test]
    fn pending_item_vote_golden_roundtrip() {
        let vote = PendingItemVote {
            vote_id: "vote-1".into(),
            window_id: "window-1".into(),
            actor_team_id: "blue".into(),
            proposed_by_player_id: "player-1".into(),
            item: "sunbeam".into(),
            target_team_id: Some("green".into()),
            eligible_player_ids: vec!["player-1".into(), "player-2".into()],
            yes_player_ids: vec!["player-1".into()],
            no_player_ids: vec![],
            opens_at_server_ms: 1_700_000_000_000,
            expires_at_server_ms: 1_700_000_010_000,
            status: PendingItemVoteStatus::Open,
        };
        let v = serde_json::to_value(&vote).unwrap();
        assert_eq!(
            v,
            json!({
                "voteId": "vote-1",
                "windowId": "window-1",
                "actorTeamId": "blue",
                "proposedByPlayerId": "player-1",
                "item": "sunbeam",
                "targetTeamId": "green",
                "eligiblePlayerIds": ["player-1", "player-2"],
                "yesPlayerIds": ["player-1"],
                "noPlayerIds": [],
                "opensAtServerMs": 1_700_000_000_000_i64,
                "expiresAtServerMs": 1_700_000_010_000_i64,
                "status": "open"
            })
        );
        // No question/answer/solution content on the vote envelope -- same
        // anti-cheat scope as the rest of `game:experience`.
        for forbidden in ["question", "answers", "playerToken", "secret", "correct"] {
            assert!(v.get(forbidden).is_none(), "forbidden key: {forbidden}");
        }
        let back: PendingItemVote = serde_json::from_value(v).unwrap();
        assert_eq!(back, vote);
    }

    #[test]
    fn pending_item_vote_target_team_id_omitted_when_absent() {
        let vote = PendingItemVote {
            vote_id: "vote-2".into(),
            window_id: "window-2".into(),
            actor_team_id: "blue".into(),
            proposed_by_player_id: "player-1".into(),
            item: "fertilizer".into(),
            target_team_id: None,
            eligible_player_ids: vec![],
            yes_player_ids: vec![],
            no_player_ids: vec![],
            opens_at_server_ms: 0,
            expires_at_server_ms: 0,
            status: PendingItemVoteStatus::Expired,
        };
        let v = serde_json::to_value(&vote).unwrap();
        assert!(v.get("targetTeamId").is_none());
        let back: PendingItemVote = serde_json::from_value(v).unwrap();
        assert_eq!(back, vote);
    }

    #[test]
    fn powerup_vote_ack_accepted_golden() {
        let ack = PowerupVoteAck {
            client_message_id: "msg-1".into(),
            accepted: true,
            reason: None,
            battle_revision: "42".into(),
            vote_id: Some("vote-1".into()),
        };
        let v = serde_json::to_value(&ack).unwrap();
        assert_eq!(
            v,
            json!({
                "clientMessageId": "msg-1",
                "accepted": true,
                "battleRevision": "42",
                "voteId": "vote-1"
            })
        );
        assert!(v.get("reason").is_none());
        for forbidden in ["question", "answers", "secret", "correct"] {
            assert!(v.get(forbidden).is_none(), "forbidden key: {forbidden}");
        }
        let back: PowerupVoteAck = serde_json::from_value(v).unwrap();
        assert_eq!(back, ack);
    }

    #[test]
    fn powerup_vote_ack_rejected_with_reason() {
        let ack = PowerupVoteAck {
            client_message_id: "msg-2".into(),
            accepted: false,
            reason: Some("already_voted".into()),
            battle_revision: "43".into(),
            vote_id: None,
        };
        let v = serde_json::to_value(&ack).unwrap();
        assert_eq!(v["accepted"], false);
        assert_eq!(v["reason"], "already_voted");
        assert!(v.get("voteId").is_none());
        let back: PowerupVoteAck = serde_json::from_value(v).unwrap();
        assert_eq!(back, ack);
    }

    #[test]
    fn deep_sea_payload_wire_shape() {
        let payload = ExperiencePayload::DeepSea(DeepSeaPayload {
            players: vec![DeepSeaPlayerState {
                player_id: "c1".into(),
                name: "Ada".into(),
                avatar: None,
                team_id: Some("red".into()),
                rank: 1,
                score: 300,
                streak: 2,
                answered: true,
                last_correct: Some(true),
                progress: 1.0,
            }],
            background: DeepSeaBackground {
                seed: "12345".into(),
                recipe_version: DEEP_SEA_RECIPE_VERSION,
            },
            is_final_stretch: false,
        });
        let value = serde_json::to_value(&payload).unwrap();
        assert_eq!(value["mode"], "deepSea");
        let p = &value["data"]["players"][0];
        assert_eq!(p["playerId"], "c1");
        assert_eq!(p["teamId"], "red");
        assert_eq!(p["lastCorrect"], true);
        assert_eq!(p["progress"], 1.0);
        assert!(p.get("avatar").is_none(), "None options must be omitted");
        assert_eq!(value["data"]["background"]["recipeVersion"], 1);
    }

    #[test]
    fn deep_sea_pre_reveal_omits_last_correct() {
        let state = DeepSeaPlayerState {
            player_id: "c1".into(),
            name: "Ada".into(),
            avatar: None,
            team_id: None,
            rank: 1,
            score: 0,
            streak: 0,
            answered: false,
            last_correct: None,
            progress: 0.0,
        };
        let value = serde_json::to_value(&state).unwrap();
        assert!(value.get("lastCorrect").is_none());
    }

    #[test]
    fn pyramid_payload_pre_reveal_omits_delta_and_last_ratio() {
        let payload = ExperiencePayload::Pyramid(PyramidPayload {
            team_steps: vec![
                PyramidTeamState {
                    team_id: "team-red".into(),
                    name: "Rot".into(),
                    rank: 1,
                    score: 300,
                    step: 3,
                    proportional_step: 0,
                    delta: 0,
                    answered_count: 1,
                    member_count: 2,
                    last_ratio: None,
                    confidence_result: None,
                },
                PyramidTeamState {
                    team_id: "team-blue".into(),
                    name: "Blau".into(),
                    rank: 2,
                    score: 150,
                    step: 2,
                    proportional_step: 0,
                    delta: 0,
                    answered_count: 0,
                    member_count: 2,
                    last_ratio: None,
                    confidence_result: None,
                },
            ],
            step_count: 9,
            background: PyramidBackground {
                seed: "1234567890123456789".into(),
                recipe_version: PYRAMID_RECIPE_VERSION,
            },
            is_final_stretch: false,
            item_spawns: vec![],
        });

        let value = serde_json::to_value(&payload).unwrap();
        assert_eq!(value["mode"], "pyramid");

        let team_steps = &value["data"]["teamSteps"];
        assert_eq!(team_steps.as_array().unwrap().len(), 2);

        let red = &team_steps[0];
        assert_eq!(red["teamId"], "team-red");
        assert_eq!(red["name"], "Rot");
        assert_eq!(red["rank"], 1);
        assert_eq!(red["score"], 300);
        assert_eq!(red["step"], 3);
        assert_eq!(red["delta"], 0);
        assert_eq!(red["answeredCount"], 1);
        assert_eq!(red["memberCount"], 2);
        assert!(
            red.get("lastRatio").is_none(),
            "pre-reveal must omit lastRatio"
        );

        let blue = &team_steps[1];
        assert_eq!(blue["teamId"], "team-blue");
        assert_eq!(blue["name"], "Blau");
        assert_eq!(blue["rank"], 2);
        assert_eq!(blue["score"], 150);
        assert_eq!(blue["step"], 2);
        assert_eq!(blue["delta"], 0);
        assert!(blue.get("lastRatio").is_none());

        assert_eq!(value["data"]["stepCount"], 9);
        assert_eq!(value["data"]["background"]["seed"], "1234567890123456789");
        assert_eq!(value["data"]["background"]["recipeVersion"], 1);

        let back: ExperiencePayload = serde_json::from_value(value).unwrap();
        assert_eq!(back, payload);
    }

    #[test]
    fn pyramid_payload_post_reveal_includes_delta_and_last_ratio() {
        let payload = ExperiencePayload::Pyramid(PyramidPayload {
            team_steps: vec![
                PyramidTeamState {
                    team_id: "team-red".into(),
                    name: "Rot".into(),
                    rank: 1,
                    score: 300,
                    step: 3,
                    proportional_step: 0,
                    delta: 1,
                    answered_count: 1,
                    member_count: 2,
                    last_ratio: Some(1.0),
                    confidence_result: None,
                },
                PyramidTeamState {
                    team_id: "team-blue".into(),
                    name: "Blau".into(),
                    rank: 2,
                    score: 150,
                    step: 2,
                    proportional_step: 0,
                    delta: 0,
                    answered_count: 0,
                    member_count: 2,
                    last_ratio: Some(0.5),
                    confidence_result: None,
                },
            ],
            step_count: 9,
            background: PyramidBackground {
                seed: "1234567890123456789".into(),
                recipe_version: PYRAMID_RECIPE_VERSION,
            },
            is_final_stretch: false,
            item_spawns: vec![],
        });

        let value = serde_json::to_value(&payload).unwrap();
        assert_eq!(value["mode"], "pyramid");

        let red = &value["data"]["teamSteps"][0];
        assert_eq!(red["delta"], 1, "post-reveal red must have delta=1");
        assert_eq!(
            red["lastRatio"], 1.0,
            "post-reveal red must have lastRatio=1.0 for all correct"
        );

        let blue = &value["data"]["teamSteps"][1];
        assert_eq!(blue["delta"], 0, "post-reveal blue must have delta=0");
        assert_eq!(
            blue["lastRatio"], 0.5,
            "post-reveal blue must have lastRatio=0.5 for half correct"
        );

        assert_eq!(value["data"]["stepCount"], 9);
        assert_eq!(value["data"]["background"]["recipeVersion"], 1);

        let back: ExperiencePayload = serde_json::from_value(value).unwrap();
        assert_eq!(back, payload);
    }
    #[test]
    fn final_results_projection_has_game_result_player_like_fields() {
        let proj = FinalResultsProjection {
            player_rank: Some(2),
            display_results: vec![
                GameResultPlayerProjection {
                    username: "Alice".into(),
                    points: 450,
                    rank: 1,
                },
                GameResultPlayerProjection {
                    username: "Bob".into(),
                    points: 350,
                    rank: 2,
                },
            ],
            team_standings: None,
            winner_team_ids: None,
        };
        let v = serde_json::to_value(&proj).unwrap();
        assert_eq!(v["playerRank"], 2);
        assert_eq!(v["displayResults"].as_array().unwrap().len(), 2);
        assert_eq!(v["displayResults"][0]["username"], "Alice");
        assert_eq!(v["displayResults"][0]["points"], 450);
        assert_eq!(v["displayResults"][0]["rank"], 1);
    }

    #[test]
    fn terminal_view_kind_wire_values() {
        let views = [
            (TerminalViewKind::FinalResults, "final_results"),
            (TerminalViewKind::RecapLeaderboard, "recap_leaderboard"),
        ];
        for (kind, expected) in views {
            assert_eq!(serde_json::to_value(kind).unwrap(), json!(expected));
        }
    }

    #[test]
    fn experience_transition_with_terminal_view_pyramid() {
        let t = ExperienceTransition {
            mode: ExperienceMode::PyramidClimb,
            phase: ExperiencePhase::GameComplete,
            phase_started_at_server_ms: 1_700_000_000_000,
            phase_duration_ms: None,
            revision: 42,
            answered: None,
            total: None,
            terminal_view: Some(TerminalViewKind::FinalResults),
            results_projection: Some(FinalResultsProjection {
                player_rank: Some(1),
                display_results: vec![GameResultPlayerProjection {
                    username: "Team Red".into(),
                    points: 1000,
                    rank: 1,
                }],
                team_standings: None,
                winner_team_ids: None,
            }),
            subject: None,
            payload: ExperiencePayload::Pyramid(PyramidPayload {
                team_steps: vec![],
                step_count: 9,
                background: PyramidBackground {
                    seed: "test".into(),
                    recipe_version: 1,
                },
                is_final_stretch: false,
                item_spawns: vec![],
            }),
        };
        let v = serde_json::to_value(&t).unwrap();
        assert_eq!(v["phase"], "game_complete");
        assert_eq!(v["terminalView"], "final_results");
        assert_eq!(v["resultsProjection"]["playerRank"], 1);

        let back: ExperienceTransition = serde_json::from_value(v).unwrap();
        assert_eq!(back.terminal_view, t.terminal_view);
    }

    #[test]
    fn experience_transition_terminal_view_optional_and_omitted_when_absent() {
        let t = ExperienceTransition {
            mode: ExperienceMode::Classic,
            phase: ExperiencePhase::Question,
            phase_started_at_server_ms: 1_700_000_000_000,
            phase_duration_ms: None,
            revision: 1,
            answered: None,
            total: None,
            terminal_view: None,
            results_projection: None,
            subject: None,
            payload: ExperiencePayload::Classic,
        };
        let v = serde_json::to_value(&t).unwrap();
        assert!(v.get("terminalView").is_none());
        assert!(v.get("resultsProjection").is_none());
        assert!(v.get("subject").is_none());
    }

    #[test]
    fn final_results_projection_no_sensitive_finished_data_fields() {
        let proj = FinalResultsProjection {
            player_rank: Some(1),
            display_results: vec![GameResultPlayerProjection {
                username: "Alice".into(),
                points: 500,
                rank: 1,
            }],
            team_standings: None,
            winner_team_ids: None,
        };
        let v = serde_json::to_value(&proj).unwrap();

        for forbidden in ["recap", "subject", "top", "autoMode", "endScreen"] {
            assert!(
                v.get(forbidden).is_none(),
                "forbidden FinishedData field present: {forbidden}"
            );
        }
    }
}
