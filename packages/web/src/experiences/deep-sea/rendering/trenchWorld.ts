/**
 * World geometry for horizontally scrolling Tiefsee scene.
 * Pure functions for section layout, camera bounds, and culling.
 *
 * Design contract: docs/design/deepsea-sidescroll.md §2
 * - World is composed of sections (SECTION_WIDTH = 1440 px each)
 * - Intro padding, N question sections, finish padding
 * - Player fish position scales from progress value onto world width
 * - Culling limits visible sections to 3 maximum
 */

/** Section dimensions and padding (in logical pixels). */
export const SECTION_WIDTH = 1440 // ¾ viewport width
export const INTRO_PAD = 480
export const FINISH_PAD = 640

/** Viewport width (constant, from trenchLayers.ts). */
export const VIEWPORT_WIDTH = 1920

/** Maximum visible sections for rendering budget. */
export const MAX_VISIBLE_SECTIONS = 3

/** Player fish start X position in world coordinates. */
export const WORLD_X_MIN = 160

/**
 * Total world width for a given question count.
 * Formula: INTRO_PAD + questionCount × SECTION_WIDTH + FINISH_PAD
 */
export function worldWidth(questionCount: number): number {
  return INTRO_PAD + questionCount * SECTION_WIDTH + FINISH_PAD
}

/**
 * Player fish world X position for a progress value [0..1].
 * Scales from WORLD_X_MIN to (worldWidth - FINISH_PAD), so the fish
 * has room to reach progress=1 before the final padding.
 *
 * Formula: WORLD_X_MIN + progress × (worldWidth - WORLD_X_MIN - FINISH_PAD)
 */
export function worldXForProgress(progress: number, questionCount: number): number {
  const p = Math.min(1, Math.max(0, progress))
  const width = worldWidth(questionCount)
  return WORLD_X_MIN + p * (width - WORLD_X_MIN - FINISH_PAD)
}

/**
 * Section index (0-based) for a given world X coordinate.
 * Section i spans [INTRO_PAD + i×SECTION_WIDTH, INTRO_PAD + (i+1)×SECTION_WIDTH).
 */
export function sectionIndexForWorldX(worldX: number): number {
  const relativeX = worldX - INTRO_PAD
  return Math.max(0, Math.floor(relativeX / SECTION_WIDTH))
}

/**
 * Left and right bounds (in world coordinates) for a section.
 */
/** Start-X eines Abschnitts (Contract-API aus WP A2). */
export function sectionBaseX(sectionIndex: number): number {
  return INTRO_PAD + sectionIndex * SECTION_WIDTH
}

export function sectionBounds(sectionIndex: number): { min: number; max: number } {
  const min = sectionBaseX(sectionIndex)
  const max = min + SECTION_WIDTH
  return { min, max }
}

/**
 * Array of visible section indices given a camera X position and question count.
 * A section is visible if it overlaps the camera viewport [cameraX, cameraX + VIEWPORT_WIDTH].
 *
 * Returns indices limited to MAX_VISIBLE_SECTIONS (3), in ascending order.
 */
export function visibleSectionIndices(
  cameraX: number,
  questionCount: number
): number[] {
  const width = worldWidth(questionCount)
  const cameraEnd = Math.min(cameraX + VIEWPORT_WIDTH, width)

  // Find first section that overlaps with camera window
  const firstIndex = Math.max(
    0,
    Math.floor((cameraX - INTRO_PAD) / SECTION_WIDTH)
  )

  // Find last section that overlaps with camera window
  const lastIndex = Math.min(
    questionCount - 1,
    Math.floor((cameraEnd - INTRO_PAD) / SECTION_WIDTH)
  )

  const indices: number[] = []
  for (let i = firstIndex; i <= lastIndex; i++) {
    indices.push(i)
  }

  // Enforce 3-section maximum for rendering budget
  return indices.slice(0, MAX_VISIBLE_SECTIONS)
}

/**
 * Clamp a camera X position to valid bounds [0, worldWidth - VIEWPORT_WIDTH].
 * Ensures the viewport never shows beyond the world edges.
 */
export function clampCameraX(cameraX: number, questionCount: number): number {
  const width = worldWidth(questionCount)
  const maxCameraX = Math.max(0, width - VIEWPORT_WIDTH)
  return Math.min(maxCameraX, Math.max(0, cameraX))
}
