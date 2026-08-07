/**
 * Light ray controller for deep-sea atmosphere (WP dsatm-1).
 *
 * Wandering light rays filtering down from above, pulsing gently.
 * Fixed pool, seeded positions, deterministic drift. Adds visible depth
 * and movement without overwhelming the race interface.
 */

import { Graphics } from "pixi.js"
import type { Container } from "pixi.js"

import { createSeededRandom, type SeededRandom } from "../../../_core/random"
import type { DeepSeaPalette } from "../deepSeaPalette"
import type { TrenchRenderQuality } from "./trench-atmosphere.constants"
import {
  DELTA_CLAMP_MS,
  LIGHT_RAY_ALPHA_MAX,
  LIGHT_RAY_ALPHA_MIN,
  LIGHT_RAY_COUNTS,
  LIGHT_RAY_DRIFT_SPEED_MAX,
  LIGHT_RAY_DRIFT_SPEED_MIN,
  LIGHT_RAY_HEIGHT,
  LIGHT_RAY_PULSE_HZ,
  LIGHT_RAY_SEED,
  LIGHT_RAY_WIDTH_MAX,
  LIGHT_RAY_WIDTH_MIN,
  TRENCH_LOGICAL_HEIGHT,
  TRENCH_LOGICAL_WIDTH,
} from "./trench-atmosphere.constants"

interface LightRay {
  gfx: Graphics
  baseX: number
  y: number
  width: number
  driftSpeed: number
  phase: number
}

export interface LightRayControllerOptions {
  container: Container
  palette: DeepSeaPalette
  quality: TrenchRenderQuality
  reducedMotion: boolean
  seed: number
}

function createLightRays(
  container: Container,
  palette: DeepSeaPalette,
  quality: TrenchRenderQuality,
  seed: number,
): LightRay[] {
  if (quality === "static") return []

  const rng = createSeededRandom(seed + LIGHT_RAY_SEED)
  const rays: LightRay[] = []
  const count = LIGHT_RAY_COUNTS[quality]

  for (let i = 0; i < count; i += 1) {
    const width = rng.range(LIGHT_RAY_WIDTH_MIN, LIGHT_RAY_WIDTH_MAX)
    const gfx = new Graphics()
    gfx.label = `light-ray-${i}`
    gfx.rect(-width / 2, 0, width, LIGHT_RAY_HEIGHT)
    gfx.fill({ color: palette.bioGlow, alpha: LIGHT_RAY_ALPHA_MIN })
    const baseX = rng.range(0, TRENCH_LOGICAL_WIDTH)
    gfx.position.set(baseX, rng.range(0, TRENCH_LOGICAL_HEIGHT * 0.5))
    container.addChild(gfx)

    rays.push({
      gfx,
      baseX,
      y: gfx.y,
      width,
      driftSpeed: rng.range(LIGHT_RAY_DRIFT_SPEED_MIN, LIGHT_RAY_DRIFT_SPEED_MAX) *
        (rng.next() < 0.5 ? -1 : 1),
      phase: rng.range(0, Math.PI * 2),
    })
  }

  return rays
}

export function createLightRayController(
  options: LightRayControllerOptions,
): { update: (deltaMs: number) => void; destroy: () => void; getCount: () => number } {
  const rays = createLightRays(
    options.container,
    options.palette,
    options.quality,
    options.seed,
  )

  let elapsedMs = 0
  let destroyed = false

  return {
    update(deltaMs: number) {
      if (destroyed) return
      const dt = Math.min(DELTA_CLAMP_MS, Math.max(0, deltaMs)) / 1000
      elapsedMs += dt

      // Update all rays
      for (const ray of rays) {
        // Drift horizontally
        ray.gfx.x = ray.baseX + ray.driftSpeed * elapsedMs

        // Wrap around screen
        if (ray.gfx.x < -ray.width - 20) {
          ray.gfx.x = TRENCH_LOGICAL_WIDTH + ray.width + 20
        } else if (ray.gfx.x > TRENCH_LOGICAL_WIDTH + ray.width + 20) {
          ray.gfx.x = -ray.width - 20
        }

        // Pulse alpha (only if not reducedMotion)
        if (!options.reducedMotion) {
          const pulse = Math.sin(elapsedMs * LIGHT_RAY_PULSE_HZ * Math.PI * 2 + ray.phase)
          const alphaMid = (LIGHT_RAY_ALPHA_MIN + LIGHT_RAY_ALPHA_MAX) / 2
          const alphaRange = (LIGHT_RAY_ALPHA_MAX - LIGHT_RAY_ALPHA_MIN) / 2
          ray.gfx.alpha = alphaMid + pulse * alphaRange
        } else {
          // Static visibility when reducedMotion (Prinzip 9)
          ray.gfx.alpha = (LIGHT_RAY_ALPHA_MIN + LIGHT_RAY_ALPHA_MAX) / 2
        }
      }
    },

    destroy() {
      if (destroyed) return
      destroyed = true
      for (const ray of rays) {
        if (ray.gfx.parent) {
          ray.gfx.parent.removeChild(ray.gfx)
        }
        ray.gfx.destroy()
      }
      rays.length = 0
    },

    getCount() {
      return rays.length
    },
  }
}
