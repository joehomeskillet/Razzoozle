/**
 * Stable lane Y per player (sorted by playerId), X = normalized progress.
 */

/** FNV-1a 32-bit over the playerId — stable numeric seed. */
export function laneSeed(playerId: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < playerId.length; i += 1) {
    hash ^= playerId.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

/** Allow room above the first fish for its label, the standings and the host toolbar. */
export const LANE_BAND_MIN = 0.26
export const LANE_BAND_MAX = 0.82
/**
 * A display has no toolbar and puts the name beside the fish. Its lanes keep
 * this distance (logical px) to the standings and the timer, for half a fish
 * and its sway. At 16:9 that leaves 25 lanes the height of a name.
 */
export const DISPLAY_LANE_CLEARANCE = 22
/** Timer and counters at the bottom of a display, in CSS px at a 16px root font. */
export const DISPLAY_BOTTOM_HUD = 80
/** Between two columns of the starting line, in logical px. */
export const START_COLUMN_WIDTH = 240

/**
 * Stable lanes until the roster changes. Stagger the crowded starting line only.
 * Four columns keep a class of 30 clear of each other's names. A display has the
 * name beside the fish, where a fourth column would take the place of names.
 */
export function fishLanes(
  ids: Set<string>,
  bandMin = LANE_BAND_MIN,
  bandMax = LANE_BAND_MAX,
  maxColumns = 4,
) {
  const columns = Math.min(maxColumns, Math.ceil(ids.size / 8))
  return new Map([...ids].sort().map((id, index) => {
    const y = ids.size === 1
      ? 0.5
      : bandMin + (index / (ids.size - 1)) * (bandMax - bandMin)
    return [id, { y, startOffset: (index % columns) * START_COLUMN_WIDTH }]
  }))
}

/** X position (logical px) for a progress value on a 1920-wide field with margins. */
export const RACE_X_MIN = 160
export const RACE_X_MAX = 1760
export function raceXForProgress(progress: number): number {
  const p = Math.min(1, Math.max(0, progress))
  return RACE_X_MIN + p * (RACE_X_MAX - RACE_X_MIN)
}

/** World-scaled X position. Computed from trenchWorld constants (§2.1 deepsea-sidescroll.md). */
// ponytail: These constants are defined locally here. Merged into trenchWorld.ts in Wave B.
export const WORLD_INTRO_PAD = 480
export const WORLD_SECTION_WIDTH = 1440
export const WORLD_FINISH_PAD = 640

/**
 * Calculate world width for a given question count.
 * Formula: worldWidth = INTRO_PAD + questionCount·SECTION_WIDTH + FINISH_PAD
 * Examples: 12 questions ≈ 18400 px, 17 questions ≈ 25600 px.
 */
export function worldWidth(questionCount: number): number {
  return WORLD_INTRO_PAD + questionCount * WORLD_SECTION_WIDTH + WORLD_FINISH_PAD
}

/**
 * X position (logical px) for a progress value on a scrolling world.
 * Scales across the full world width based on question count.
 * Formula: worldXForProgress = INTRO_PAD + p·(worldWidth − INTRO_PAD − FINISH_PAD)
 * 
 * At p=0: returns INTRO_PAD (start of the race field).
 * At p=1: returns (INTRO_PAD + questionCount·SECTION_WIDTH) (end of race, before finish pad).
 * Maintains ranking order: higher progress → further right on screen.
 */
export function worldXForProgress(progress: number, questionCount: number): number {
  const p = Math.min(1, Math.max(0, progress))
  const world = worldWidth(questionCount)
  return WORLD_INTRO_PAD + p * (world - WORLD_INTRO_PAD - WORLD_FINISH_PAD)
}
