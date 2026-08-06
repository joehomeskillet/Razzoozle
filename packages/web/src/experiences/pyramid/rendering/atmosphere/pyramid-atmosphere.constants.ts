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
