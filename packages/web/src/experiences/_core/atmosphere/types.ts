/**
 * `_core/atmosphere` — generic atmosphere contract (CORE-7, pyr-p4-a).
 *
 * Extracted from the FLB atmosphere framework (`experience-client-framework-
 * reference.md` §2.1) once a third game (Pyramid) needed the same shape.
 * Every atmosphere controller — FLB or Pyramid — follows this contract:
 *
 * 1. Fixed pool, no runtime allocation: sprites/slots are built at
 *    construction and reused, never allocated mid-animation.
 * 2. Seeded, deterministic: routes exclusively through `SeededRandom`
 *    (Mulberry32, `_core/random`); never `Math.random()` in an animation
 *    path. Same seed ⇒ identical sequence.
 * 3. `reducedMotion` is frozen at construction, never toggled live.
 * 4. Quality tiers are a data table (`QualityCounts`), not branching code;
 *    `"static"` ⇒ 0 for every tier.
 * 5. `update(deltaMs)` + idempotent `destroy()`, driven by the scene's own
 *    ticker — a controller never owns a ticker.
 *
 * Scope (bindend, `core7-atmosphere-contract.md` §1): types + noop only.
 * Fauna/weather/concrete controllers stay per-game.
 */

import type { SeededRandom } from "../random"

/** One controller: no own ticker, pool fixed at construction, reducedMotion
 *  frozen at construction (Referenz §2.1, Punkte 1-5). */
export interface AtmosphereController {
  update(deltaMs: number): void
  /** Idempotent — safe to call more than once. */
  destroy(): void
}

export type AtmosphereQuality = "static" | "low" | "high"

export interface AtmosphereBaseOptions {
  quality: AtmosphereQuality
  reducedMotion: boolean
  /** Seeded RNG from `_core/random` — never `Math.random()` in the
   *  animation path. */
  random: SeededRandom
  /** Injected logical stage instead of per-game `*_LOGICAL_*` constants. */
  stage: { width: number; height: number }
}

/** Quality table as data: pool sizes per tier, `"static"` ⇒ 0. */
export type QualityCounts = Readonly<Record<AtmosphereQuality, number>>

/** Aggregator facade of an experience's atmosphere. */
export interface ExperienceAtmosphere extends AtmosphereController {
  /** Optional shared hook — not every game's atmosphere has a night mode. */
  setNightMode?(on: boolean): void
}
