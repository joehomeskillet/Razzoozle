/**
 * Pyramid climbing pure geometry module.
 * Deterministic functions for terrace Y positions, lane X positions, and waypoint generation.
 * No randomness, no Pixi, no DOM — pure math.
 * Contract: docs/design/pyramid-wps/contracts/client-contract.md §4
 */

/** Logical canvas dimensions for pyramid layout. */
export const PYRAMID_LOGICAL = { width: 1920, height: 1080 } as const;

/** Base Y coordinate (bottom terrace where climbers start). */
export const CLIMB_BASE_Y = 950;

/** Top Y coordinate (temple platform where climbers finish). */
export const CLIMB_TOP_Y = 190;

/**
 * Calculate Y position of a terrace standing surface for a given step.
 * Linear interpolation from CLIMB_BASE_Y (step 0) to CLIMB_TOP_Y (step = stepCount).
 * Clamped to [0, stepCount].
 *
 * @param step Current step (0 = base, stepCount = top)
 * @param stepCount Total number of steps
 * @returns Y coordinate in logical pixels
 */
export function terraceYForStep(step: number, stepCount: number): number {
  const clampedStep = Math.max(0, Math.min(step, stepCount));
  const ratio = stepCount === 0 ? 0 : clampedStep / stepCount;
  return CLIMB_BASE_Y + (CLIMB_TOP_Y - CLIMB_BASE_Y) * ratio;
}

/**
 * Calculate X position of climbing lane for a team slot.
 * Supports 2–4 teams, centered on pyramid, non-overlapping, symmetric.
 * Uses even distribution across available width [160, 1760].
 *
 * @param slot Team slot index (0-based)
 * @param teamCount Total number of teams (2–4)
 * @returns X coordinate in logical pixels
 */
export function laneXForTeamSlot(slot: number, teamCount: number): number {
  // Clamp team count to valid range [2, 4]
  const validTeamCount = Math.max(2, Math.min(teamCount, 4));

  // Even distribution within margin [160, 1760] (1600px available)
  const laneStartMargin = 160;
  const availableWidth = 1600;

  // Position: laneStart + (slot + 0.5) / teamCount * availableWidth
  const laneX = laneStartMargin + ((slot + 0.5) / validTeamCount) * availableWidth;

  return laneX;
}

/**
 * Generate waypoint path from one step to another.
 * Waypoints are step-by-step (never diagonal), at the given lane X coordinate.
 * Clamped to [0, stepCount].
 *
 * @param fromStep Starting step
 * @param toStep Ending step
 * @param stepCount Total number of steps
 * @param laneX X coordinate for all waypoints
 * @returns Array of { x, y } waypoints in order
 */
export function climbWaypoints(
  fromStep: number,
  toStep: number,
  stepCount: number,
  laneX: number,
): ReadonlyArray<{ x: number; y: number }> {
  // Clamp both step values
  const clampedFrom = Math.max(0, Math.min(fromStep, stepCount));
  const clampedTo = Math.max(0, Math.min(toStep, stepCount));

  // Generate waypoints from clampedFrom to clampedTo (inclusive)
  const waypoints: Array<{ x: number; y: number }> = [];
  const step = clampedFrom <= clampedTo ? 1 : -1;

  let current = clampedFrom;
  while ((step > 0 && current <= clampedTo) || (step < 0 && current >= clampedTo)) {
    waypoints.push({
      x: laneX,
      y: terraceYForStep(current, stepCount),
    });
    current += step;
  }

  return waypoints;
}

/**
 * Backdrop-aware terrace geometry (WP pybg-2) — additive to the procedural
 * `terraceYForStep`/`laneXForTeamSlot` pair above, which stay untouched and
 * keep driving the no-backdrop fallback scene. Used only when
 * `PyramidScene` has a usable `sceneBackdrop` texture (the licensed
 * `pyramid-scene-bg.png`) so climbers stand on the PAINTED stair edges of
 * that image instead of the procedural pyramid's own terrace positions.
 *
 * Coordinates are transcribed verbatim (not re-measured) from
 * `packages/web/src/assets/experiences/pyramid/source/vendor/structure/frame-map.md`
 * §"Sichtbare Stufenkanten" — 8 measured stair treads, ordered top (closest
 * to the temple platform) → base (grass line). A step/stepCount ratio snaps
 * to the nearest tread so climbers always stand on a painted stair edge —
 * never between treads ("in der Luft"), never inside the temple, never off
 * the tread's own width ("daneben").
 */
const BACKDROP_STEP_Y_PERCENT = [
  35.0, 39.4, 44.0, 48.8, 54.4, 60.8, 68.1, 74.3,
] as const;

const BACKDROP_STEP_X_PERCENT: ReadonlyArray<readonly [number, number]> = [
  [37.1, 65.4],
  [33.9, 68.1],
  [30.9, 71.3],
  [28.9, 74.5],
  [24.0, 78.4],
  [19.7, 82.6],
  [19.4, 79.2],
  [15.1, 89.0],
];

/**
 * Map a step ratio (0 = base, 1 = temple) to a backdrop tread index
 * (0 = topmost measured tread, `BACKDROP_STEP_Y_PERCENT.length - 1` = base).
 */
function backdropTreadIndex(step: number, stepCount: number): number {
  const clampedStep = Math.max(0, Math.min(step, stepCount));
  const ratio = stepCount === 0 ? 0 : clampedStep / stepCount;
  const lastIndex = BACKDROP_STEP_Y_PERCENT.length - 1;
  return Math.round((1 - ratio) * lastIndex);
}

/**
 * Y position (logical px) of the painted stair tread for `step`/`stepCount`,
 * snapped to the nearest of the 8 measured backdrop stair edges.
 *
 * @param step Current step (0 = base, stepCount = top)
 * @param stepCount Total number of steps
 * @returns Y coordinate in logical pixels, always one of the 8 measured tread edges
 */
export function backdropTerraceYForStep(step: number, stepCount: number): number {
  const index = backdropTreadIndex(step, stepCount);
  return (BACKDROP_STEP_Y_PERCENT[index]! / 100) * PYRAMID_LOGICAL.height;
}

/**
 * X position (logical px) for team `slot` (of `teamCount`, clamped to
 * [2, 4] — same contract as `laneXForTeamSlot`) standing on the backdrop
 * stair tread for `step`/`stepCount`. Evenly distributed within that
 * specific tread's measured X-extent so climbers stay on the visible stone,
 * non-overlapping, never hanging off the tread's edge.
 *
 * @param step Current step (0 = base, stepCount = top)
 * @param stepCount Total number of steps
 * @param slot Team slot index (0-based)
 * @param teamCount Total number of teams (2–4)
 * @returns X coordinate in logical pixels, within the tread's measured bounds
 */
export function backdropLaneXForStep(
  step: number,
  stepCount: number,
  slot: number,
  teamCount: number,
): number {
  const validTeamCount = Math.max(2, Math.min(teamCount, 4));
  const index = backdropTreadIndex(step, stepCount);
  const [minPercent, maxPercent] = BACKDROP_STEP_X_PERCENT[index]!;
  const treadWidthPercent = maxPercent - minPercent;
  const xPercent = minPercent + ((slot + 0.5) / validTeamCount) * treadWidthPercent;
  return (xPercent / 100) * PYRAMID_LOGICAL.width;
}
