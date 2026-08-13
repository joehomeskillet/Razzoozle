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

// ─────────────────────────────────────────────────────────────────────────
// BIRDS (soaring flocks, high sky, loose formation)
// ─────────────────────────────────────────────────────────────────────────
export const BIRDS_COUNTS: QualityCounts = { high: 6, low: 3, static: 0 }
export const BIRDS_MIN_Y = 0.05 // top 5% of stage
export const BIRDS_MAX_Y = 0.25 // down to 25%
export const BIRDS_SPEED = 80 // pixels/sec
export const BIRDS_BOB_AMPLITUDE = 12 // vertical undulation
export const BIRDS_BOB_FREQUENCY = 1.2 // Hz (slower than leaves)
export const BIRDS_WIDTH = 16 // logical pixels (wingspan)
export const BIRDS_HEIGHT = 8 // wing-raise amplitude (silhouette height)
export const BIRDS_WING_SWAP_MIN = 180 // ms — flap cadence
export const BIRDS_WING_SWAP_MAX = 280 // ms
export const BIRDS_SPAWN_DELAY_MIN = 800 // ms before bird enters from edge
export const BIRDS_SPAWN_DELAY_MAX = 4000

// ─────────────────────────────────────────────────────────────────────────
// RAPTORS (circling predators, thermal spirals)
// ─────────────────────────────────────────────────────────────────────────
export const RAPTOR_COUNTS: QualityCounts = { high: 2, low: 1, static: 0 }
export const RAPTOR_Y = 0.12 // ~120px from top
export const RAPTOR_HOVER_RADIUS = 120 // pixels around center
export const RAPTOR_CYCLE_TIME = 12000 // ms per full spiral
export const RAPTOR_BOB_AMPLITUDE = 20 // gentle rise/fall
export const RAPTOR_BOB_FREQUENCY = 0.4 // very slow oscillation
export const RAPTOR_WIDTH = 24 // larger than flock birds
export const RAPTOR_HEIGHT = 12

// ─────────────────────────────────────────────────────────────────────────
// INSECTS (swarming clouds, canopy edge)
// ─────────────────────────────────────────────────────────────────────────
// Zeroed: insect swarm read as jumping dark dots in the pyramid preview.
export const INSECTS_COUNTS: QualityCounts = { high: 0, low: 0, static: 0 }
export const INSECTS_SPAWN_Y = 0.38 // canopy edge
export const INSECTS_SPAWN_Y_VARIANCE = 0.08 // ±4% height variance
export const INSECTS_SPAWN_X_MIN = 0.15 // left 15%
export const INSECTS_SPAWN_X_MAX = 0.85 // right 15%
export const INSECTS_DRIFT_SPEED = 18 // pixels/sec (slow drift)
export const INSECTS_BOB_AMPLITUDE = 25 // vertical dance
export const INSECTS_BOB_FREQUENCY = 2.4 // Hz (fast, jittery)
export const INSECTS_COHESION_RADIUS = 40 // swarm keeps together
export const INSECTS_TINY_SIZE = 1.5 // individual dots
export const INSECTS_COLLECTIVE_SIZE = 40 // swarm appears as coherent cloud
export const INSECTS_SPAWN_DELAY_MIN = 600 // ms
export const INSECTS_SPAWN_DELAY_MAX = 2400

// ─────────────────────────────────────────────────────────────────────────
// GROUND (foreground animation: grass tufts, dust particles, shadow drift)
// ─────────────────────────────────────────────────────────────────────────
export const GROUND_GRASS_COUNTS: QualityCounts = { high: 8, low: 4, static: 0 }
// Zeroed: ambient dust motes read as jumping colored dots in the preview.
export const GROUND_DUST_COUNTS: QualityCounts = { high: 0, low: 0, static: 0 }
export const GROUND_SHADOW_COUNTS: QualityCounts = {
  high: 2,
  low: 1,
  static: 0,
}
export const GROUND_SPAWN_Y_MIN = 0.85 // visible foreground band
export const GROUND_SPAWN_Y_MAX = 0.93
export const GROUND_SPAWN_X_MIN = 0.05 // left margin
export const GROUND_SPAWN_X_MAX = 0.95 // right margin
export const GROUND_GRASS_SWAY_AMP = 12 // max rotation in degrees
export const GROUND_GRASS_SWAY_FREQ = 0.5 // Hz (gentle wind rhythm)
export const GROUND_GRASS_WIDTH = 18 // logical pixels
export const GROUND_GRASS_HEIGHT = 28 // logical pixels
export const GROUND_DUST_SPEED = 48 // pixels/sec (visible drift)
export const GROUND_DUST_BOB_AMPLITUDE = 18 // vertical bob
export const GROUND_DUST_BOB_FREQUENCY = 0.7 // Hz
export const GROUND_DUST_SIZE = 2.5 // visible motes
export const GROUND_DUST_SPAWN_DELAY_MIN = 400
export const GROUND_DUST_SPAWN_DELAY_MAX = 1800
export const GROUND_SHADOW_SPEED = 20 // pixels/sec
export const GROUND_SHADOW_DRIFT_MIN = 3000 // ms cycle time
export const GROUND_SHADOW_DRIFT_MAX = 6000
export const GROUND_SHADOW_WIDTH = 240 // shadow blob width
export const GROUND_SHADOW_HEIGHT = 64 // shadow blob height
export const GROUND_SHADOW_ALPHA = 0.12 // subtle overlay

// ─────────────────────────────────────────────────────────────────────────
// Palette tint mappings (CRITICAL: prevent green-ellipse fallacy)
// ─────────────────────────────────────────────────────────────────────────
export const BIRDS_TINT_PALETTE = "ink" // dark silhouette
export const RAPTOR_TINT_PALETTE = "jungleFar" // dark, distant
export const INSECTS_TINT_PALETTE = "ink" // tiny dark specks
export const GROUND_GRASS_TINT_PALETTE = "jungleMid" // green grass
export const GROUND_DUST_TINT_PALETTE = "stoneShade" // dust is earthy
export const GROUND_SHADOW_TINT_PALETTE = "stoneDeep" // shadow is deep

// ─────────────────────────────────────────────────────────────────────────
// Safe-zone constraints (no repainting HUD/climbers/sun)
// ─────────────────────────────────────────────────────────────────────────
export const SAFE_ZONE_TOP_HUD_Y = 0.94 // birds/insects below this → hidden
export const SAFE_ZONE_CLIMBER_Y_MIN = 0.42
export const SAFE_ZONE_CLIMBER_Y_MAX = 0.95
export const SAFE_ZONE_CLIMBER_X_MIN = 0.25
export const SAFE_ZONE_CLIMBER_X_MAX = 0.75

// ─────────────────────────────────────────────────────────────────────────
// Reduced-motion fallbacks (static renders when motion disabled)
// ─────────────────────────────────────────────────────────────────────────
export const REDUCED_MOTION_BIRDS_STATIC_Y = 0.15
export const REDUCED_MOTION_INSECTS_STATIC_Y = 0.4
export const REDUCED_MOTION_RAPTORS_VISIBLE = true
export const REDUCED_MOTION_GROUND_STATIC = true

// ─────────────────────────────────────────────────────────────────────────
// FOREGROUND (pyr-fg-v2)
// Jungle-framing clusters at scene edges: side clusters stay outside the
// climber safe rectangle, bottom clusters sit just below it. The safe rect
// is given in PIXELS (not fractions) so the boundary check is exact:
//   x ∈ [480, 1440], y ∈ [453.6, 1026]
// Sprite bboxes — including half-width + sway amplitude — must remain
// disjoint from that rectangle at every animation frame.
// ─────────────────────────────────────────────────────────────────────────
export const FOREGROUND_COUNTS: QualityCounts = { high: 8, low: 4, static: 0 }

// Safe rectangle — climbers must remain visible inside this area.
export const FOREGROUND_SAFE_X_MIN = 480
export const FOREGROUND_SAFE_X_MAX = 1440
export const FOREGROUND_SAFE_Y_MIN = 453.6
export const FOREGROUND_SAFE_Y_MAX = 1026

// Cluster sizing (leaf/vine cluster mark).
export const FOREGROUND_WIDTH_MIN = 36
export const FOREGROUND_WIDTH_MAX = 60
export const FOREGROUND_HEIGHT_MIN = 36
export const FOREGROUND_HEIGHT_MAX = 60

// Sway envelope — ambient wind drift, side clusters only.
export const FOREGROUND_SWAY_AMP = 8 // pixels, max horizontal drift
export const FOREGROUND_SWAY_FREQ = 0.3 // Hz (slow, gentle wind)

// Deterministic spawn delay — staggered so the foreground eases in.
export const FOREGROUND_SPAWN_DELAY_MIN = 200
export const FOREGROUND_SPAWN_DELAY_MAX = 1200

// Palette — dark, distant jungle silhouette.
export const FOREGROUND_TINT_PALETTE = "jungleFar"
