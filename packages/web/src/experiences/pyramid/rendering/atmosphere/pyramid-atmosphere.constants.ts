/**
 * Pyramid atmosphere pool-size constants (pyr-p4-d1).
 * Verbatim from core7-atmosphere-contract.md §4.
 */

import type { QualityCounts } from "../../../_core/atmosphere"

/** Jungle leaves — wind-driven, jungleMid-tint, drifts across stage. */
export const FALLING_LEAF_COUNTS: QualityCounts = {
  high: 12,
  low: 6,
  static: 0,
}

/** Torch embers — pulsing sparks at terrace-torch anchors, torch/gold tint. */
export const TORCH_GLOW_COUNTS: QualityCounts = {
  high: 8,
  low: 4,
  static: 0,
}

/** Sky clouds — slow parallax in layer-sky, statically visible. */
export const CLOUD_COUNTS: QualityCounts = {
  high: 3,
  low: 2,
  static: 0,
}

/** Glyph pulse — alpha-pulse on layer-glyph-decor children, glyph/jade tint. */
export const GLYPH_PULSE_COUNTS: QualityCounts = {
  high: 4,
  low: 2,
  static: 0,
}

/* ─────────────────────────────────────────────────────────────────────────
 * BIRDS (soaring flocks, high sky, loose formation)
 * ───────────────────────────────────────────────────────────────────────── */
export const BIRDS_COUNTS: QualityCounts = { high: 6, low: 3, static: 0 }
export const BIRDS_MIN_Y = 0.05          // top 5% of stage
export const BIRDS_MAX_Y = 0.25          // down to 25%
export const BIRDS_SPEED = 80            // pixels/sec
export const BIRDS_BOB_AMPLITUDE = 12    // vertical undulation
export const BIRDS_BOB_FREQUENCY = 1.2   // Hz (slower than leaves)
export const BIRDS_WIDTH = 16            // logical pixels (wingspan)
export const BIRDS_HEIGHT = 8            // wing-raise amplitude (silhouette height)
export const BIRDS_WING_SWAP_MIN = 180   // ms — flap cadence
export const BIRDS_WING_SWAP_MAX = 280   // ms
export const BIRDS_SPAWN_DELAY_MIN = 800 // ms before bird enters from edge
export const BIRDS_SPAWN_DELAY_MAX = 4000

/* ─────────────────────────────────────────────────────────────────────────
 * RAPTORS (circling predators, thermal spirals)
 * ───────────────────────────────────────────────────────────────────────── */
export const RAPTOR_COUNTS: QualityCounts = { high: 2, low: 1, static: 0 }
export const RAPTOR_Y = 0.12              // ~120px from top
export const RAPTOR_HOVER_RADIUS = 120   // pixels around center
export const RAPTOR_CYCLE_TIME = 12000   // ms per full spiral
export const RAPTOR_BOB_AMPLITUDE = 20   // gentle rise/fall
export const RAPTOR_BOB_FREQUENCY = 0.4  // very slow oscillation
export const RAPTOR_WIDTH = 24           // larger than flock birds
export const RAPTOR_HEIGHT = 12

/* ─────────────────────────────────────────────────────────────────────────
 * INSECTS (swarming clouds, canopy edge)
 * ───────────────────────────────────────────────────────────────────────── */
export const INSECTS_COUNTS: QualityCounts = { high: 16, low: 8, static: 0 }
export const INSECTS_SPAWN_Y = 0.38           // canopy edge
export const INSECTS_SPAWN_Y_VARIANCE = 0.08  // ±4% height variance
export const INSECTS_SPAWN_X_MIN = 0.15       // left 15%
export const INSECTS_SPAWN_X_MAX = 0.85       // right 15%
export const INSECTS_DRIFT_SPEED = 18         // pixels/sec (slow drift)
export const INSECTS_BOB_AMPLITUDE = 25       // vertical dance
export const INSECTS_BOB_FREQUENCY = 2.4      // Hz (fast, jittery)
export const INSECTS_COHESION_RADIUS = 40     // swarm keeps together
export const INSECTS_TINY_SIZE = 1.5          // individual dots
export const INSECTS_COLLECTIVE_SIZE = 40     // swarm appears as coherent cloud
export const INSECTS_SPAWN_DELAY_MIN = 600    // ms
export const INSECTS_SPAWN_DELAY_MAX = 2400

/* ─────────────────────────────────────────────────────────────────────────
 * Palette tint mappings (CRITICAL: prevent green-ellipse fallacy)
 * ───────────────────────────────────────────────────────────────────────── */
export const BIRDS_TINT_PALETTE = "ink"       // dark silhouette
export const RAPTOR_TINT_PALETTE = "jungleFar" // dark, distant
export const INSECTS_TINT_PALETTE = "ink"     // tiny dark specks

/* ─────────────────────────────────────────────────────────────────────────
 * Safe-zone constraints (no repainting HUD/climbers/sun)
 * ───────────────────────────────────────────────────────────────────────── */
export const SAFE_ZONE_TOP_HUD_Y = 0.94       // birds/insects below this → hidden
export const SAFE_ZONE_CLIMBER_Y_MIN = 0.42
export const SAFE_ZONE_CLIMBER_Y_MAX = 0.95
export const SAFE_ZONE_CLIMBER_X_MIN = 0.25
export const SAFE_ZONE_CLIMBER_X_MAX = 0.75

/* ─────────────────────────────────────────────────────────────────────────
 * Reduced-motion fallbacks (static renders when motion disabled)
 * ───────────────────────────────────────────────────────────────────────── */
export const REDUCED_MOTION_BIRDS_STATIC_Y = 0.15
export const REDUCED_MOTION_INSECTS_STATIC_Y = 0.40
export const REDUCED_MOTION_RAPTORS_VISIBLE = true
/** Insects (swarm cloud, canopy edge) — cohesion-driven, ink-tint, jittery bob. */
export const INSECTS_COUNTS: QualityCounts = {
  high: 16,
  low: 8,
  static: 0,
}
export const INSECTS_SPAWN_Y = 0.38
export const INSECTS_SPAWN_Y_VARIANCE = 0.08
export const INSECTS_SPAWN_X_MIN = 0.15
export const INSECTS_SPAWN_X_MAX = 0.85
export const INSECTS_DRIFT_SPEED = 18
export const INSECTS_BOB_AMPLITUDE = 25
export const INSECTS_BOB_FREQUENCY = 2.4
export const INSECTS_COHESION_RADIUS = 40
export const INSECTS_TINY_SIZE = 1.5
export const INSECTS_SPAWN_DELAY_MIN = 600
/** Safe-zone constraints (no repainting HUD/climbers/sun) */
export const SAFE_ZONE_TOP_HUD_Y = 0.94
