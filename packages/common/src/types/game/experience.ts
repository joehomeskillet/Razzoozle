// Content-free `game:experience` transition envelope (WP #877, protocol
// contract WP #876). Mirrors the wire-relevant subset of
// rust/protocol/src/experience.rs::ExperienceTransition — only the fields the
// display components render today. Mode-specific payload fields (team_steps,
// chase) land here once WP #904/#905 need them client-side.
//
// WP-FIN-SHELL (2026-08-09): Added terminalView and resultsProjection for
// finale-wire-contract (docs/design/finale-wire-contract.md).
// WP #939C — added the envelope's `payload` field (previously missing
// entirely, so no display component could read team/background state) plus
// the FlowerBattle-specific payload shape. Hand-mirrored like every other
// FlowerBattle wire type in this repo (see packages/common/src/types/game/
// socket.ts, packages/web/.../flower-battle-scene.types.ts) rather than
// importing across files. New fields are optional so existing minimal
// envelope literals (e.g. ExperienceDisplay's tests) stay valid.
import type { TeamStanding } from "./index"
import type { ItemTypeId } from "./socket"

export interface ExperienceTransition {
  mode: string
  phase: string
  phaseStartedAtServerMs?: number
  phaseDurationMs?: number
  revision?: number
  answered?: number
  total?: number
  terminalView?: "final_results" | "recap_leaderboard"
  /** Title of the quiz while the scene loads: in the phase "intro" and on a reconnect. Older servers do not send it. */
  subject?: string
  // Hand-mirror von rust/protocol/bindings/FinalResultsProjection.ts.
  resultsProjection?: {
    playerRank?: number
    displayResults: Array<{ username: string; points: number; rank: number }>
    teamStandings?: TeamStanding[]
    /** Flower Battle winners by growth. Deep Sea sends an empty list on failure. */
    winnerTeamIds?: string[]
  }
  payload?: ExperiencePayload
}

/** Wire values of `FlowerBattlePhase` (rust/protocol/src/experience.rs). */
export type FlowerBattlePhase =
  | "start"
  | "greeting"
  | "role_assignment"
  | "preparation"
  | "round1"
  | "round2"
  | "round3"
  | "voting"
  | "results"
  | "end"

/** Wire values of `FlowerBattleEffect` (rust/protocol/src/experience.rs). */
export type FlowerBattleActiveEffect = "umbrella_shield" | "acid_rain" | "sunbeam"

/** Per-team public battle state (no solution / Q&A content). */
export interface FlowerBattleTeamState {
  name: string
  members: string[]
  hp: number
  shield: number
  effects: FlowerBattleActiveEffect[]
  /** Cumulative plant growth stage (0..=10). */
  growthStage: number
  sunPoints: number
  /** Points per offer. Zero disables the meter. Absent means three. */
  sunPointsTarget?: number
  previousAttackerTeamId?: string
}

/** Deterministic garden-background seed + fixed recipe version. */
export interface FlowerBattleBackground {
  seed: string
  recipeVersion: number
}

export interface FlowerBattlePowerupOffer {
  id: string
  offerType: string
  expiresAt: number
}

/** Hand-mirrored from rust/protocol/bindings/FlowerBattleSeasonMode.ts. */
export type FlowerBattleSeasonMode = "off" | "visual_only" | "balanced" | "chaotic"

/** Hand-mirrored from rust/protocol/bindings/FlowerBattleSeasonKind.ts. */
export type FlowerBattleSeasonKind = "spring" | "summer" | "autumn" | "winter" | "finale"

/** Hand-mirrored from rust/protocol/bindings/FlowerBattleWeatherKind.ts. */
export type FlowerBattleWeatherKind =
  | "sunbeam"
  | "acid_rain"
  | "umbrella_shield"
  | "fertilizer"
  | "rain"
  | "thunderstorm"
  | "snow"

/** Hand-mirrored from rust/protocol/bindings/FlowerBattleWeatherStatus.ts. */
export interface FlowerBattleWeatherStatus {
  kind: FlowerBattleWeatherKind
  roundsRemaining: number
}

/**
 * Hand-mirrored from rust/protocol/bindings/FlowerBattleSeasonState.ts
 * (WP-SEASON-WIRE). Optional on FlowerBattleState so existing minimal
 * envelope literals (e.g. ExperienceDisplay's tests) stay valid.
 */
export interface FlowerBattleSeasonState {
  mode: FlowerBattleSeasonMode
  current: FlowerBattleSeasonKind
  /** `[spring, summer, autumn, winter]` round counts (SDD §4). */
  roundsPerSeason: [number, number, number, number]
  totalScoredRounds: number
  /** Rundenbasierter Fortschritt — NIE Wall-Clock (SDD §4). */
  completedEligibleScoredRoundOrdinal: number
  activeWeather?: FlowerBattleWeatherStatus
  /** Set exactly one round before `activeWeather` (SDD §Weather). */
  announcedWeather?: FlowerBattleWeatherKind
}

export interface FlowerBattleState {
  phase: FlowerBattlePhase
  teams: FlowerBattleTeamState[]
  background: FlowerBattleBackground
  powerups: FlowerBattlePowerupOffer[]
  season?: FlowerBattleSeasonState
  /** Players done with the current question; older servers do not send it. */
  answeredCount?: number
}

/** Hand-mirrored from rust/protocol/bindings/DeepSeaPlayerState.ts. */
export interface DeepSeaPlayerState {
  playerId: string
  name: string
  avatar?: string
  teamId?: string
  rank: number
  score: number
  streak: number
  answered: boolean
  lastCorrect?: boolean
  progress: number
}

/** Hand-mirrored from rust/protocol/bindings/PyramidConfidenceLevel.ts. */
export type PyramidConfidenceLevel = "low" | "medium" | "high"

/** Hand-mirrored from rust/protocol/bindings/PyramidConfidenceOutcome.ts. */
export interface PyramidConfidenceOutcome {
  level: PyramidConfidenceLevel
  correct: boolean
  delta: number
}

/** Hand-mirrored from rust/protocol/bindings/PyramidItemSpawn.ts. */
export interface PyramidItemSpawn {
  slotIndex: number
  step: number
  itemId: ItemTypeId
  spawnSeq: number
}
/** Hand-mirrored from rust/protocol/bindings/PyramidItemCounts.ts. */
export interface PyramidItemCounts {
  skip: number
  pushDown: number
}
/** Hand-mirrored from rust/protocol/bindings/PyramidTeamState.ts. */
export interface PyramidTeamState {
  teamId: string
  name: string
  rank: number
  score: number
  step: number
  delta: number
  answeredCount: number
  memberCount: number
  lastRatio?: number
  /** Continuous step value for smooth climbing (WP P0-3); interpolated between terrace positions. Omit if not supported. */
  proportionalStep?: number
  /** Resolved this-round confidence wager (WP conf-1); omit pre-resolve. */
  confidenceResult?: PyramidConfidenceOutcome
}

/** Hand-mirrored from rust/protocol/bindings/PyramidBackground.ts. */
export interface PyramidBackground {
  seed: string
  recipeVersion: number
}

/** Hand-mirrored from rust/protocol/bindings/DeepSeaBackground.ts. */
export interface DeepSeaBackground {
  seed: string
  recipeVersion: number
}

/** Client-side view of the DeepSea payload body (players + background). */
export interface DeepSeaState {
  players: DeepSeaPlayerState[]
  background: DeepSeaBackground
  isFinalStretch?: boolean
}

/** Matches the Rust serde tag and content fields for each experience. */
export type ExperiencePayload =
  | { mode: "classic" }
  | { mode: "flowerBattle"; data: { state: FlowerBattleState } }
  | { mode: "deepSea"; data: DeepSeaState }
  | { mode: "pyramid"; data: PyramidState }

export interface PyramidState {
  teamSteps: PyramidTeamState[]
  stepCount: number
  background: PyramidBackground
  isFinalStretch?: boolean
  phase?: string
  itemSpawns?: PyramidItemSpawn[]
}
