import type { Team } from "@razzoozle/common/constants"

import type { PowerupType } from "@razzoozle/web/features/game/components/player/flower-battle.types"

/** Mirrors rust/protocol FlowerBattleEffect (snake_case wire values). */
export type FlowerBattleActiveEffect =
  | "umbrella_shield"
  | "acid_rain"
  | "sunbeam"
  | "locust_swarm"

/**
 * Per-team public battle state for presenter/scene components (no Q&A content).
 * Hand-mirrored from rust/protocol/bindings/FlowerBattleTeamState.ts.
 */
export interface FlowerBattleTeamState {
  name: string
  members: string[]
  hp: number
  shield: number
  effects: FlowerBattleActiveEffect[]
  /**
   * Cumulative plant growth stage (0..=10). Wire field
   * since #933/L-08 — feeds FlowerPlant directly (WP #939C), never derived
   * from sunPoints.
   */
  growthStage: number
  sunPoints: number
  sunPointsTarget?: number
  previousAttackerTeamId?: string
}

/** Optional active power-up highlight for the presenter HUD. */
export interface PowerUpData {
  type: PowerupType
  teamName?: string
}

export type FlowerBattleSunPointsByTeam = Partial<Record<Team, number>>

/** Mirrors rust/protocol/bindings/FlowerBattleSeasonKind.ts. */
export type FlowerBattleSeasonKind =
  | "spring"
  | "summer"
  | "autumn"
  | "winter"
  | "finale"

/** Mirrors rust/protocol/bindings/FlowerBattleSeasonMode.ts. */
export type FlowerBattleSeasonMode =
  | "off"
  | "visual_only"
  | "balanced"
  | "chaotic"

/** Mirrors rust/protocol/bindings/FlowerBattleWeatherKind.ts. */
export type FlowerBattleWeatherKind =
  | "sunbeam"
  | "acid_rain"
  | "umbrella_shield"
  | "fertilizer"
  | "rain"
  | "thunderstorm"
  | "snow"

/** Mirrors rust/protocol/bindings/FlowerBattleWeatherStatus.ts. */
export interface FlowerBattleWeatherStatus {
  kind: FlowerBattleWeatherKind
  roundsRemaining: number
}

/**
 * Compact HUD-side Season/Weather projection (WP-SEASON-1C). Intentionally
 * omits roundsPerSeason / totalScoredRounds / completedEligibleScoredRoundOrdinal
 * from the full FlowerBattleSeasonState wire type — this WP renders the
 * compact "season · weather" line only; a later WP adds the progress bar
 * when it needs those counters (YAGNI).
 */
export interface FlowerBattleSeasonHudState {
  mode: FlowerBattleSeasonMode
  current: FlowerBattleSeasonKind
  activeWeather?: FlowerBattleWeatherStatus
}
