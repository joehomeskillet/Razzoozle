// Content-free `game:experience` transition envelope (WP #877, protocol
// contract WP #876). Mirrors the wire-relevant subset of
// rust/protocol/src/experience.rs::ExperienceTransition — only the fields the
// display components render today. Mode-specific payload fields (team_steps,
// chase) land here once WP #904/#905 need them client-side.
//
// WP #939C — added the envelope's `payload` field (previously missing
// entirely, so no display component could read team/background state) plus
// the FlowerBattle-specific payload shape. Hand-mirrored like every other
// FlowerBattle wire type in this repo (see packages/common/src/types/game/
// socket.ts, packages/web/.../flower-battle-scene.types.ts) rather than
// importing across files. New fields are optional so existing minimal
// envelope literals (e.g. ExperienceDisplay's tests) stay valid.
export interface ExperienceTransition {
  mode: string
  phase: string
  phaseStartedAtServerMs?: number
  phaseDurationMs?: number
  revision?: number
  answered?: number
  total?: number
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
  /** Cumulative plant growth stage (0..=10); win at 10 (WP #933). */
  growthStage: number
  sunPoints: number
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

/**
 * Points multiplier active for the CURRENT question (owner decision
 * 2026-08-07, "Schlussrunden zählen doppelt" — WP tens-1). `1.0` outside the
 * finale window (last two questions), `2.0`
 * (`razzoozle_engine::scoring::FINALE_SCORE_MULTIPLIER`) inside it —
 * server-computed so the client never hardcodes the value; it only needs
 * `> 1.0` to show a finale badge (HUD badge = separate WP hud-finale-1).
 * Optional on the client view so minimal envelope literals in tests stay valid;
 * the live wire always sends a number on PyramidPayload / DeepSeaPayload.
 */
export type FinaleScoreMultiplier = number

/** Client-side view of the DeepSea payload body (players + background). */
export interface DeepSeaState {
  players: DeepSeaPlayerState[]
  background: DeepSeaBackground
  finaleScoreMultiplier?: FinaleScoreMultiplier
}

/** Client-side view of the Pyramid payload body. */
export interface PyramidState {
  teamSteps: PyramidTeamState[]
  stepCount: number
  background: PyramidBackground
  finaleScoreMultiplier?: FinaleScoreMultiplier
}

/**
 * Mode-tagged payload body inside `ExperienceTransition.payload`. FlowerBattle
 * (`data.state`), DeepSea (`data.players` / `data.background`) and Pyramid
 * (`data.teamSteps` / `data.stepCount`, not yet consumed by any display
 * component) are modeled here.
 */
export interface ExperiencePayload {
  mode: string
  data?: {
    state?: FlowerBattleState
    players?: DeepSeaPlayerState[]
    background?: DeepSeaBackground | PyramidBackground
    teamSteps?: PyramidTeamState[]
    stepCount?: number
    finaleScoreMultiplier?: FinaleScoreMultiplier
  }
}
