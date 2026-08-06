/**
 * Hybrid position model (design §3, Groq-checked): stable lane Y per player
 * (seeded from playerId — reconnect-stable), X = normalized progress.
 */
import { createSeededRandom } from "../../_core/random"

/** FNV-1a 32-bit over the playerId — stable numeric seed. */
export function laneSeed(playerId: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < playerId.length; i += 1) {
    hash ^= playerId.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

/** Lane band: fraction of the playfield height [0.18, 0.82] to keep clear of HUD safe zones. */
export const LANE_BAND_MIN = 0.18
export const LANE_BAND_MAX = 0.82

/**
 * Deterministic lane Y (fraction of logical height) for a player.
 * Same playerId -> same lane, independent of joining order.
 */
export function laneYForPlayer(playerId: string): number {
  const rng = createSeededRandom(laneSeed(playerId))
  return LANE_BAND_MIN + rng.next() * (LANE_BAND_MAX - LANE_BAND_MIN)
}

/** X position (logical px) for a progress value on a 1920-wide field with margins. */
export const RACE_X_MIN = 160
export const RACE_X_MAX = 1760
export function raceXForProgress(progress: number): number {
  const p = Math.min(1, Math.max(0, progress))
  return RACE_X_MIN + p * (RACE_X_MAX - RACE_X_MIN)
}
