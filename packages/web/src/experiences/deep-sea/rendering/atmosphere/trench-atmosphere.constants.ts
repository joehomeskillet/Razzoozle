/**
 * Deep-Sea atmosphere constants (WP dsatm-1).
 *
 * All numeric values for the trench atmosphere system: bubble pools,
 * plankton, light rays, current envelope, animation speeds. No magic
 * numbers in controller bodies — all configuration lives here.
 *
 * Reference: flower-battle/rendering/atmosphere/garden-atmosphere.constants.ts
 * (770 lines, ~140 constants). Deep-Sea is leaner: ~100 constants across
 * 4 sub-systems.
 */

type TrenchQualityCounts = Readonly<Record<TrenchRenderQuality, number>>

export type TrenchRenderQuality = "high" | "medium" | "low" | "static"

/** ────────────────────────────────────────────────────────────────
 * BUBBLE POOL (TrenchBubbleController)
 * ─────────────────────────────────────────────────────────────── */

/** Fixed bubble pool size per quality tier. */
export const BUBBLE_COUNTS: TrenchQualityCounts = {
  high: 24,
  medium: 16,
  low: 8,
  static: 0,
}

export const BUBBLE_RADIUS_MIN = 3
export const BUBBLE_RADIUS_MAX = 8
export const BUBBLE_RISE_SPEED_MIN = 30
export const BUBBLE_RISE_SPEED_MAX = 70
export const BUBBLE_WOBBLE_AMP = 6
export const BUBBLE_WOBBLE_HZ = 1.4
export const BUBBLE_BURST_SPEED_MULT = 2.2
export const BUBBLE_BURST_DURATION_MS = 500
export const BUBBLE_ALPHA = 0.5

/** Overtake bubble burst: activate 7 pooled bubbles for 700ms when fish rank improves. */
export const OVERTAKE_BURST_BUBBLE_COUNT = 7
export const OVERTAKE_BURST_DURATION_MS = 700

/** Seeded RNG seed for bubbles — ensures deterministic sequence. */
export const BUBBLE_SEED = 424242

/** ────────────────────────────────────────────────────────────────
 * PLANKTON POOL (TrenchPlanktonController)
 * ─────────────────────────────────────────────────────────────── */

/** Drifting plankton particles (small luminescent specs). */
export const PLANKTON_COUNTS: TrenchQualityCounts = {
  high: 20,
  medium: 12,
  low: 6,
  static: 0,
}

export const PLANKTON_SIZE_MIN = 0.5
export const PLANKTON_SIZE_MAX = 2.5
export const PLANKTON_DRIFT_SPEED_MIN = 10
export const PLANKTON_DRIFT_SPEED_MAX = 30
export const PLANKTON_VERTICAL_DRIFT_MIN = 5
export const PLANKTON_VERTICAL_DRIFT_MAX = 15
export const PLANKTON_LIFE_MIN_MS = 3000
export const PLANKTON_LIFE_MAX_MS = 8000
export const PLANKTON_ALPHA = 0.6
export const PLANKTON_ALPHA_FADEOUT_START = 0.3 // Fraction of life when fadeout begins

/** Seeded seed for plankton so it doesn't sync with bubbles. */
export const PLANKTON_SEED = 111111

/** ────────────────────────────────────────────────────────────────
 * LIGHT RAYS (TrenchLightRaysController)
 * ─────────────────────────────────────────────────────────────── */

/** Wandering light rays filtering down from above. */
export const LIGHT_RAY_COUNTS: TrenchQualityCounts = {
  high: 12,
  medium: 8,
  low: 4,
  static: 0,
}

export const LIGHT_RAY_WIDTH_MIN = 15
export const LIGHT_RAY_WIDTH_MAX = 40
export const LIGHT_RAY_HEIGHT = 800
export const LIGHT_RAY_DRIFT_SPEED_MIN = 5
export const LIGHT_RAY_DRIFT_SPEED_MAX = 15
export const LIGHT_RAY_PULSE_HZ = 0.3
export const LIGHT_RAY_ALPHA_MIN = 0.05
export const LIGHT_RAY_ALPHA_MAX = 0.25

/** Seeded seed for light rays (independent oscillation). */
export const LIGHT_RAY_SEED = 222222

/** ────────────────────────────────────────────────────────────────
 * KELP (TrenchKelpController)
 * ─────────────────────────────────────────────────────────────── */

/** Tall kelp swaying with the current (visual only, no collision). */
export const KELP_COUNTS: TrenchQualityCounts = {
  high: 6,
  medium: 4,
  low: 2,
  static: 0,
}

export const KELP_SEGMENT_COUNT = 8
export const KELP_SEGMENT_LENGTH = 20
export const KELP_SWAY_AMP = 12
export const KELP_SWAY_HZ = 0.4
export const KELP_ALPHA = 0.7

/** Seeded seed for kelp swaying patterns (deterministic per-plant). */
export const KELP_SEED = 333333

/** ────────────────────────────────────────────────────────────────
 * CURRENT / WATER FLOW (TrenchCurrentController)
 * ─────────────────────────────────────────────────────────────── */

/**
 * Seeded deterministic current sampler — shared signal that drives
 * plankton drift, light-ray movement, kelp sway, and future features.
 * Analogous to GardenWindController in Flower-Battle (but adapted for
 * water flow instead of air wind).
 */
export const CURRENT_SEED = 555555

/** Primary oscillation frequency (Hz) for base current flow. */
export const CURRENT_FREQ_PRIMARY = 0.35

/** Secondary oscillation frequency (Hz) for current variation. */
export const CURRENT_FREQ_SECONDARY = 0.12

/** Amplitude of primary component (signed, [-1, 1]). */
export const CURRENT_PRIMARY_AMP = 0.5

/** Amplitude of secondary component. */
export const CURRENT_SECONDARY_AMP = 0.25

/** Gust-like surge amplitude when a current spike occurs. */
export const CURRENT_GUST_AMP = 0.6

/** Gust envelope: time to ramp up (ms). */
export const CURRENT_GUST_RAMP_MIN = 400
export const CURRENT_GUST_RAMP_MAX = 700

/** Gust envelope: time at peak (ms). */
export const CURRENT_GUST_PEAK_MS = 150

/** Gust envelope: time to decay (ms). */
export const CURRENT_GUST_DECAY_MIN = 1000
export const CURRENT_GUST_DECAY_MAX = 1800

/** Minimum time between gust events (ms). */
export const CURRENT_GUST_PERIOD_MIN = 2500

/** Maximum time between gust events (ms). */
export const CURRENT_GUST_PERIOD_MAX = 6000

/** ────────────────────────────────────────────────────────────────
 * SCENE LAYOUT
 * ─────────────────────────────────────────────────────────────── */

export const TRENCH_LOGICAL_WIDTH = 1920
export const TRENCH_LOGICAL_HEIGHT = 1080

export const MIDWATER_COUNTS: Readonly<Record<TrenchRenderQuality, number>> = {
  high: 19,
  medium: 12,
  low: 6,
  static: 0,
}

export const MIDWATER_SEED = 444444
export const MIDWATER_SIZE_MIN = 3
export const MIDWATER_SIZE_MAX = 12
export const MIDWATER_ALPHA = 0.36
export const MIDWATER_ALPHA_CEILING = 0.72
export const MIDWATER_DRIFT_MIN = 5
export const MIDWATER_DRIFT_MAX = 15
export const MIDWATER_Y_MIN = 80
export const MIDWATER_Y_MAX = TRENCH_LOGICAL_HEIGHT * 0.58

/** Delta time clamping to prevent wild jumps on frame drops. */
export const DELTA_CLAMP_MS = 50

/** Default RNG seed if none provided at construction. */
export const DEFAULT_ATMOSPHERE_SEED = 0x9a7e5c2d
