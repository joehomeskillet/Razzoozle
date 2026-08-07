/**
 * Deep-Sea dramaturgie constants — all numbers for scene moments.
 * Follows principle 3 (all numbers in one file, no magic numbers in controllers).
 * Reference: docs/design/scene-quality-direction.md § 2.
 *
 * Phase moments:
 * - "round-start": new round begins
 * - "leadchange": rank shifted (player overtook another)
 * - "streak": player streak >= 3 (aura pulse)
 */

/** Timeout (ms) to debounce phase/leadchange signals (avoids double-fire on rapid updates). */
export const PHASE_DEBOUNCE_MS = 50

/** Aura pulse when streak >= 3: scale from 1.0 to this max. */
export const AURA_PULSE_SCALE_MAX = 1.15

/** Aura pulse duration (ms) — time for one pulse animation. */
export const AURA_PULSE_DURATION_MS = 400

/** Aura pulse count per streak update — how many times to pulse. */
export const AURA_PULSE_COUNT = 2

/** Overtake effect: sparkle/bubble burst at the overtaken position. */
export const OVERTAKE_BUBBLE_BURST_SCALE = 1.2

/** Overtake visual: how many bubbles to emit on leadchange. */
export const OVERTAKE_BUBBLE_COUNT = 3

/** Round-start effect: aura shimmer intensity (0-1). */
export const ROUND_START_SHIMMER_INTENSITY = 0.6

/** Bubble burst pool: max bubbles per scene. Shared pool to avoid GC churn. */
export const BUBBLE_POOL_SPAWN_PER_OVERTAKE = 5

/** All streaks spawn with staggered timing (Principle 6: no sync start). */
export const STREAK_AURA_SPAWN_SCATTER_MS = 60
