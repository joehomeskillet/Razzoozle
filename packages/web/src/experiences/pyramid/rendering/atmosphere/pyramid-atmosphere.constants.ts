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
export const INSECTS_SPAWN_DELAY_MAX = 2400

/** Safe-zone constraints (no repainting HUD/climbers/sun) */
export const SAFE_ZONE_TOP_HUD_Y = 0.94
