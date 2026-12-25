/**
 * Trench camera module (pure, phase-aware camera math).
 * Design: docs/design/deepsea-sidescroll.md §2.2
 *
 * - No Pixi dependency: state in, state out.
 * - Lerp-smoothed follow of the leader (60% viewport width bias).
 * - Deadzone to suppress idle-sway jitter.
 * - Phase-gated: pans from AnswersLocked through WorldTransition, frozen in Question.
 *   GameComplete cuts to the leader: the end is celebrated there.
 * - Clamped to [0, worldWidth − viewportWidth].
 * - Reduced-motion: snap instead of lerp.
 */

/** Lerp factor per tick (~0.06 = smooth 60fps follow, ~2 second convergence). */
export const CAMERA_LERP = 0.06

/** Deadzone ±48px: no movement when distance to target < this threshold (suppresses jitter). */
export const CAMERA_DEADZONE = 48

/**
 * Calculate camera target: leader at 60% of viewport width (forward bias).
 * Ensures field ahead of leader is visible, matches Mario-style side-scroller.
 *
 * @param leaderWorldX - World X position of the leading player.
 * @param viewportWidth - Logical viewport width (e.g., 1920).
 * @returns Target camera X position.
 */
export function calculateTargetCameraX(leaderWorldX: number, viewportWidth: number): number {
  return leaderWorldX - 0.6 * viewportWidth
}

/**
 * Clamp camera X to valid bounds [0, worldWidth − viewportWidth].
 * Prevents panning beyond world edges.
 *
 * @param cameraX - Current camera X.
 * @param worldWidth - Total world width.
 * @param viewportWidth - Logical viewport width.
 * @returns Clamped camera X.
 */
export function clampCameraX(
  cameraX: number,
  worldWidth: number,
  viewportWidth: number
): number {
  const maxX = Math.max(0, worldWidth - viewportWidth)
  return Math.max(0, Math.min(cameraX, maxX))
}

/**
 * Update camera position with lerp smoothing, deadzone filter, and world clamping.
 * Moves toward target unless diff is within deadzone (suppresses jitter in idle).
 *
 * @param currentX - Current camera X position.
 * @param targetX - Target camera X position (from calculateTargetCameraX).
 * @param worldWidth - Total world width (for clamping).
 * @param viewportWidth - Logical viewport width (for clamping).
 * @param lerp - Lerp factor (default CAMERA_LERP ≈ 0.06). Tunable for responsiveness.
 * @param deadzone - Deadzone threshold (default CAMERA_DEADZONE = 48px).
 * @returns New camera X position, clamped to [0, worldWidth − viewportWidth].
 *
 * Example (12 questions, leader at world X=2000):
 *   targetX = 2000 − 0.6·1920 = 1152
 *   currentX = 800, diff = 352 > deadzone, so update:
 *   newX = 800 + 352·0.06 = 821.12, clamped → 821
 */
export function updateCameraX(
  currentX: number,
  targetX: number,
  worldWidth: number,
  viewportWidth: number,
  lerp: number = CAMERA_LERP,
  deadzone: number = CAMERA_DEADZONE
): number {
  const diff = targetX - currentX

  // Deadzone filter: if distance is small, do not move (suppresses jitter).
  if (Math.abs(diff) < deadzone) {
    return currentX
  }

  // Lerp smoothly toward target.
  const newX = currentX + diff * lerp

  // Clamp to world bounds.
  return clampCameraX(newX, worldWidth, viewportWidth)
}

/**
 * Snap camera directly to target (for reduced-motion preference).
 * Bypasses lerp; used when `prefers-reduced-motion` is active.
 *
 * @param targetX - Target camera X position.
 * @param worldWidth - Total world width (for clamping).
 * @param viewportWidth - Logical viewport width (for clamping).
 * @returns New camera X, directly at target and clamped.
 */
export function snapTo(
  targetX: number,
  worldWidth: number,
  viewportWidth: number
): number {
  return clampCameraX(targetX, worldWidth, viewportWidth)
}

/**
 * Determine if camera should pan during the given phase.
 * AnswersLocked already carries the new scores, before Resolution and WorldTransition.
 * Frozen in Question (readability) and GameComplete (updatePhase cuts there).
 *
 * @param phase - Experience phase (snake_case from wire, e.g., "question", "resolution", "game_complete").
 * @returns true if camera should pan; false if frozen.
 */
export function shouldUpdateCameraForPhase(phase: string): boolean {
  // WP-DS-B3 FIX: Include "preview" for dev preview rendering; production phases: answers_locked, resolution, world_transition.
  return phase === "answers_locked" || phase === "resolution" || phase === "world_transition" || phase === "preview"
}

// ---------------------------------------------------------------------------
// Stateful Factory (Contract-API aus WP A4; dünner Adapter über den puren
// Funktionen oben). Merge-Integration WP A3+A4.
// ---------------------------------------------------------------------------

/** Phase wie auf dem Draht (snake_case) ODER PascalCase aus Tests. */
export type ExperiencePhase = string

export interface TrenchCameraConfig {
  viewportWidth: number
  worldWidth: number
  cameraLerp?: number
  deadzone?: number
  reducedMotion?: boolean
}

export interface TrenchCamera {
  updateTarget(targetX: number, targetY?: number): void
  updatePhase(phase: ExperiencePhase): void
  tick(deltaMs: number): void
  getCameraX(): number
  /** Where the current pan ends. */
  getTargetX(): number
}

const normalizePhase = (phase: string): string =>
  phase.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase()

export function createTrenchCamera(config: TrenchCameraConfig): TrenchCamera {
  let fromX = 0
  let elapsed = 0
  const deadzone = config.deadzone ?? CAMERA_DEADZONE
  const maxX = Math.max(0, config.worldWidth - config.viewportWidth)
  const clamp = (v: number): number => Math.min(Math.max(v, 0), maxX)

  let cameraX = 0
  let targetX = 0
  let initialized = false
  // Rennstart: erste Zielsetzung SNAPPT (kein Pan aus dem Welt-Ursprung).
  let phase: ExperiencePhase = "resolution"

  return {
    updateTarget(nextTargetX: number): void {
      const clamped = clamp(nextTargetX)
      if (initialized && clamped === targetX) return
      if (!initialized || config.reducedMotion || Math.abs(clamped - cameraX) > config.viewportWidth) {
        cameraX = clamped
        targetX = clamped
        initialized = true
        return
      }
      fromX = cameraX
      elapsed = 0
      targetX = Math.abs(clamped - cameraX) <= deadzone ? cameraX : clamped
    },
    updatePhase(nextPhase: ExperiencePhase): void {
      phase = normalizePhase(nextPhase)
      // Ticks may have been missing since the last points (background tab).
      if (!shouldUpdateCameraForPhase(phase)) {
        cameraX = targetX
      }
    },
    tick(deltaMs: number): void {
      if (cameraX === targetX || !shouldUpdateCameraForPhase(phase)) return
      elapsed = Math.min(300, elapsed + deltaMs)
      cameraX = fromX + (targetX - fromX) * (1 - (1 - elapsed / 300) ** 3)
    },
    getCameraX(): number {
      return cameraX
    },
    getTargetX(): number {
      return targetX
    },
  }
}

/** Alias auf die pure Update-Funktion (Contract-Importname aus WP A4). */
export const updateCamera = updateCameraX
