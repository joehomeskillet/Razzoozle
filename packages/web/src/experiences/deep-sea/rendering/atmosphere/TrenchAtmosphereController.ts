/**
 * Trench atmosphere aggregator (WP dsatm-1).
 *
 * Single facade that owns bubble, plankton, light-ray, and kelp
 * sub-controllers. The scene drives this via `update(deltaMs)` after each
 * Pixi ticker frame. Idempotent `destroy()` tears down all owned children.
 *
 * Pattern source: flower-battle/rendering/atmosphere/GardenAtmosphereController.ts
 * Simplified for four sub-systems instead of six (no eggs, no birds/rabbits).
 *
 * Seeded RNG is shared but each sub-controller gets its own seed via constants
 * so the current doesn't interfere with individual particle timing (Prinzip 7).
 *
 * Static quality is a strict no-op facade (FU-J: scene never binds atmosphere
 * in static path; if injected anyway, return noop). reducedMotion gates each
 * sub-controller's `update()` independently, never stops rendering (Prinzip 9).
 */

import { Container } from "pixi.js"

import {
  createNoopAtmosphere,
  type AtmosphereController,
  type ExperienceAtmosphere,
} from "../../../_core/atmosphere"
import type { DeepSeaPalette } from "../deepSeaPalette"
import type { TrenchRenderQuality } from "./trench-atmosphere.constants"
import {
  DEFAULT_ATMOSPHERE_SEED,
  DELTA_CLAMP_MS,
  TRENCH_LOGICAL_HEIGHT,
  TRENCH_LOGICAL_WIDTH,
} from "./trench-atmosphere.constants"
import { createBubbleController } from "./TrenchBubbleController"
import { createPlanktonController } from "./TrenchPlanktonController"
import { createLightRayController } from "./TrenchLightRaysController"
import { createKelpController } from "./TrenchKelpController"
import { createTrenchMidwaterController } from "./TrenchMidwaterController"

export interface TrenchAtmosphereOptions {
  /** Pixi bubbles layer (or any container for bubble sprites). */
  bubbles: Container
  /** Pixi foreground layer (for light rays, kelp, etc.). */
  foreground: Container
  /** Dedicated midwater layer; falls back to foreground until scene wiring is approved. */
  midwater?: Container
  /** Resolved deep-sea palette. */
  palette: DeepSeaPalette
  /** Quality tier. `static` short-circuits to noop. */
  quality: TrenchRenderQuality
  /** Suppresses animation when true (static renders still visible). */
  reducedMotion: boolean
  /** Seed for the deterministic RNG (optional). */
  seed?: number
}

export interface BoundTrenchAtmosphere extends ExperienceAtmosphere {
  /** Test hook: get bubble pool stats. */
  getBubbleCount(): number
  getActiveBubbleCount(): number
  /** Test hook: get other sub-system stats. */
  getPlanktonCount(): number
  getLightRayCount(): number
  getKelpCount(): number
  getMidwaterCount(): number
  /** Elapsed time in seconds (for debug). */
  getElapsedSeconds(): number
  /** Trigger an overtake bubble burst at the given world position. */
  burstBubbles(x: number, y: number): void
}

function clampDelta(ms: number): number {
  return Math.min(DELTA_CLAMP_MS, Math.max(0, ms))
}

export function createTrenchAtmosphere(
  options: TrenchAtmosphereOptions,
): BoundTrenchAtmosphere {
  // Static quality is defensive: the scene should never bind atmosphere
  // at static quality. If a test injects it anyway, return strict no-op.
  if (options.quality === "static") {
    return createNoopTrenchAtmosphere()
  }

  const seed = options.seed ?? DEFAULT_ATMOSPHERE_SEED
  let elapsedMs = 0

  const bubbles = createBubbleController({
    container: options.bubbles,
    palette: options.palette,
    quality: options.quality,
    reducedMotion: options.reducedMotion,
    seed,
  })

  const plankton = createPlanktonController({
    container: options.foreground,
    palette: options.palette,
    quality: options.quality,
    reducedMotion: options.reducedMotion,
    seed,
  })

  const lightRays = createLightRayController({
    container: options.foreground,
    palette: options.palette,
    quality: options.quality,
    reducedMotion: options.reducedMotion,
    seed,
  })

  const kelp = createKelpController({
    container: options.foreground,
    palette: options.palette,
    quality: options.quality,
    reducedMotion: options.reducedMotion,
    seed,
  })

  const midwater = createTrenchMidwaterController({
    container: options.midwater ?? options.foreground,
    palette: options.palette,
    quality: options.quality,
    reducedMotion: options.reducedMotion,
    seed,
  })

  let destroyed = false

  return {
    update(deltaMs: number): void {
      if (destroyed) return
      const dt = clampDelta(deltaMs)
      elapsedMs += dt

      // Each sub-controller decides internally whether to animate
      // based on reducedMotion (Prinzip 9: per-controller, not global).
      bubbles.update(dt)
      plankton.update(dt)
      lightRays.update(dt)
      kelp.update(dt)
      midwater.update(dt)
    },

    destroy(): void {
      if (destroyed) return
      destroyed = true

      bubbles.destroy()
      plankton.destroy()
      lightRays.destroy()
      kelp.destroy()
      midwater.destroy()
    },

    // Test hooks
    getBubbleCount(): number {
      return (bubbles as any).getCount?.() ?? 0
    },

    getActiveBubbleCount(): number {
      return (bubbles as any).getActiveCount?.() ?? 0
    },

    getPlanktonCount(): number {
      return (plankton as any).getCount?.() ?? 0
    },

    getLightRayCount(): number {
      return (lightRays as any).getCount?.() ?? 0
    },

    getKelpCount(): number {
      return (kelp as any).getCount?.() ?? 0
    },

    getMidwaterCount(): number {
      return midwater.getCount()
    },

    getElapsedSeconds(): number {
      return elapsedMs / 1000
    },

    burstBubbles(x: number, y: number): void {
      if (!destroyed) {
        bubbles.burstBubbles(x, y)
      }
    },
  }
}

function createNoopTrenchAtmosphere(): BoundTrenchAtmosphere {
  return {
    ...createNoopAtmosphere(),
    getBubbleCount: () => 0,
    getActiveBubbleCount: () => 0,
    getPlanktonCount: () => 0,
    getLightRayCount: () => 0,
    getKelpCount: () => 0,
    getMidwaterCount: () => 0,
    getElapsedSeconds: () => 0,
    burstBubbles: () => {
      // No-op for static quality
    },
  } as BoundTrenchAtmosphere
}
