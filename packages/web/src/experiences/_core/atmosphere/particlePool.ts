/**
 * Fixed sprite / particle slot pool (CORE-7 contract, §2).
 *
 * No runtime allocation — all slots are pre-constructed and reused. The pool
 * size is fixed at construction time based on quality tier. Seeded init
 * ensures deterministic phase assignment.
 */

import type { SeededRandom } from "../random"
import type { AtmosphereQuality, QualityCounts } from "./types"

/**
 * One reusable particle slot: position, phase (for deterministic animation),
 * and a flexible data object for controller-specific state.
 */
export interface ParticleSlot {
  /** Whether this slot is currently animating. */
  active: boolean
  /** Deterministic animation phase (seeded), used for keyframe offset. */
  phase: number
  /** Logical X position. */
  x: number
  /** Logical Y position. */
  y: number
  /** Extensible data map for controller-specific values (velocities, etc.). */
  data: Record<string, number>
}

export interface ParticlePoolOptions {
  /** Quality counts per tier ("static" → 0). */
  counts: QualityCounts
  /** Active quality tier. */
  quality: AtmosphereQuality
  /** Seeded RNG for deterministic phase assignment. */
  random: SeededRandom
  /**
   * Initialization callback — called once per slot at pool construction.
   * Slot is guaranteed to be inactive (active = false) at init time.
   */
  init(slot: ParticleSlot, index: number): void
}

export interface ParticlePool {
  /** Read-only array of all slots (active and inactive). */
  readonly slots: ReadonlyArray<ParticleSlot>

  /**
   * Call `fn` for each active slot. Safe to modify slot state inside `fn`
   * (e.g., set `active = false`).
   */
  forEachActive(fn: (slot: ParticleSlot) => void): void

  /** Idempotent destroy (no-op if already destroyed). */
  destroy(): void
}

/**
 * Create a fixed-size particle pool from a quality tier and count table.
 * All slots are pre-allocated and seeded; no runtime allocation during
 * animation.
 */
export function createParticlePool(
  opts: ParticlePoolOptions,
): ParticlePool {
  const count = opts.counts[opts.quality]
  const slots: ParticleSlot[] = []

  // Pre-allocate all slots
  for (let i = 0; i < count; i += 1) {
    const slot: ParticleSlot = {
      active: false,
      phase: opts.random.range(0, Math.PI * 2),
      x: 0,
      y: 0,
      data: {},
    }
    slots.push(slot)
    opts.init(slot, i)
  }

  return {
    slots: Object.freeze(slots) as ReadonlyArray<ParticleSlot>,

    forEachActive(fn: (slot: ParticleSlot) => void): void {
      for (const slot of slots) {
        if (slot.active) {
          fn(slot)
        }
      }
    },

    destroy(): void {
      // No cleanup needed — slots can be garbage-collected normally
    },
  }
}
