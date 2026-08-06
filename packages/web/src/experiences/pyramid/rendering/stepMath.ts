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
