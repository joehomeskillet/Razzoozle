/**
 * Pure wind math extracted from `GardenWindController` (FLB).
 *
 * Wind model: two sine waves (0.55 Hz, 0.17 Hz) plus a gust envelope
 * (ramp → peak → decay). The sampler is stateful (gust scheduling,
 * phases) but deterministic (seeded RNG, no Math.random()).
 *
 * Contract: byte-identical sequences for identical seeds (test-verified
 * in pyr-p4-e).
 */

import type { SeededRandom } from "../random"

export interface WindSample {
  /** Direction X component (signed, [-1, 1]). */
  dirX: number
  /** Wind strength (unsigned, [0, 1], combining base + gust). */
  strength: number
}

/**
 * Pure envelope: returns gust amplitude [0, 1] given elapsed time (ms)
 * since the gust started. Exposed for unit testing without instantiation.
 */
export function computeGustEnvelope(
  elapsedSinceGustMs: number,
  rampMs: number,
  peakMs: number,
  decayMs: number,
): number {
  if (elapsedSinceGustMs < 0) return 0
  if (elapsedSinceGustMs < rampMs) {
    return elapsedSinceGustMs / rampMs
  }
  if (elapsedSinceGustMs < rampMs + peakMs) {
    return 1
  }
  const decayStart = rampMs + peakMs
  if (elapsedSinceGustMs < decayStart + decayMs) {
    return 1 - (elapsedSinceGustMs - decayStart) / decayMs
  }
  return 0
}

/**
 * Pure wind sample: combines two sine waves with current gust amplitude.
 * Exposed for verification of determinism without instantiation.
 */
export function computeWindSample(
  tSeconds: number,
  phase1: number,
  phase2: number,
  currentGust: number,
): number {
  // Wind constants (from garden-atmosphere.constants.ts)
  const WIND_FREQ_PRIMARY = 0.55
  const WIND_FREQ_SECONDARY = 0.17
  const WIND_PRIMARY_AMP = 0.55
  const WIND_SECONDARY_AMP = 0.25
  const WIND_GUST_AMP = 0.75

  const a =
    Math.sin(tSeconds * WIND_FREQ_PRIMARY + phase1) * WIND_PRIMARY_AMP
  const b =
    Math.sin(tSeconds * WIND_FREQ_SECONDARY + phase2) * WIND_SECONDARY_AMP
  const combined = a + b + currentGust * WIND_GUST_AMP

  if (combined > 1) return 1
  if (combined < -1) return -1
  return combined
}

interface ActiveGust {
  startedAtMs: number
  rampMs: number
  peakMs: number
  decayMs: number
}

export interface WindSamplerOptions {
  random: SeededRandom
  /** Optional phase overrides (radians) for deterministic testing. */
  phase1?: number
  phase2?: number
}

/**
 * Deterministic wind sampler — stateful but seeded. Returns wind direction +
 * strength given absolute elapsed time (ms). Gust scheduling is deterministic
 * via the seeded RNG.
 */
export function createWindSampler(opts: WindSamplerOptions) {
  const random = opts.random
  const phase1 =
    opts.phase1 ?? random.range(0, Math.PI * 2)
  const phase2 =
    opts.phase2 ?? random.range(0, Math.PI * 2)

  // Gust tuning constants
  const GUST_PERIOD_MIN = 2000 // ms
  const GUST_PERIOD_MAX = 5000 // ms
  const GUST_RAMP_MIN = 500
  const GUST_RAMP_MAX = 800
  const GUST_PEAK_MS = 100
  const GUST_DECAY_MIN = 1200
  const GUST_DECAY_MAX = 2000

  let nextGustAtMs = random.rangeInt(GUST_PERIOD_MIN, GUST_PERIOD_MAX)
  let activeGust: ActiveGust | null = null
  let lastSampleTMs = 0

  return {
    /**
     * Sample wind at absolute elapsed time (ms). State advances: if time
     * crosses the next gust threshold, a new gust starts. Must be called
     * with monotonically increasing (or at least non-regressing) time values
     * for determinism.
     */
    sample(tMs: number): WindSample {
      lastSampleTMs = tMs

      // Check if we should start a new gust
      if (activeGust === null && tMs >= nextGustAtMs) {
        activeGust = {
          startedAtMs: tMs,
          rampMs: random.rangeInt(GUST_RAMP_MIN, GUST_RAMP_MAX),
          peakMs: GUST_PEAK_MS,
          decayMs: random.rangeInt(GUST_DECAY_MIN, GUST_DECAY_MAX),
        }
      }

      let currentGustAmplitude = 0
      if (activeGust !== null) {
        const env = computeGustEnvelope(
          tMs - activeGust.startedAtMs,
          activeGust.rampMs,
          activeGust.peakMs,
          activeGust.decayMs,
        )
        if (env <= 0) {
          // Gust finished
          activeGust = null
          nextGustAtMs =
            tMs + random.rangeInt(GUST_PERIOD_MIN, GUST_PERIOD_MAX)
        } else {
          currentGustAmplitude = env
        }
      }

      const tSeconds = tMs / 1000
      const dirX = computeWindSample(
        tSeconds,
        phase1,
        phase2,
        currentGustAmplitude,
      )
      const strength = Math.abs(dirX)

      return { dirX, strength }
    },

    /**
     * Force the next gust to fire at `msFromNow` (relative to the current time).
     * Primarily for testing.
     */
    scheduleGust(msFromNow: number): void {
      nextGustAtMs = Math.max(0, lastSampleTMs + msFromNow)
      activeGust = null // Ensure old gust doesn't interfere
    },
  }
}
