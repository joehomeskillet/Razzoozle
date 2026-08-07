/**
 * Plankton controller for deep-sea atmosphere (WP dsatm-1).
 *
 * Drifting plankton particles (small luminescent specs) that spawn and fade
 * over time. Uses the shared current sampler to drift horizontally. Fixed pool,
 * seeded RNG, no runtime allocation.
 */

import { Graphics } from "pixi.js"
import type { Container } from "pixi.js"

import { createSeededRandom, type SeededRandom } from "../../../_core/random"
import type { DeepSeaPalette } from "../deepSeaPalette"
import type { TrenchRenderQuality } from "./trench-atmosphere.constants"
import {
  DELTA_CLAMP_MS,
  PLANKTON_ALPHA,
  PLANKTON_ALPHA_FADEOUT_START,
  PLANKTON_COUNTS,
  PLANKTON_DRIFT_SPEED_MAX,
  PLANKTON_DRIFT_SPEED_MIN,
  PLANKTON_LIFE_MAX_MS,
  PLANKTON_LIFE_MIN_MS,
  PLANKTON_SEED,
  PLANKTON_SIZE_MAX,
  PLANKTON_SIZE_MIN,
  PLANKTON_VERTICAL_DRIFT_MAX,
  PLANKTON_VERTICAL_DRIFT_MIN,
  TRENCH_LOGICAL_HEIGHT,
  TRENCH_LOGICAL_WIDTH,
} from "./trench-atmosphere.constants"

interface Particle {
  gfx: Graphics
  life: number
  lifeTotal: number
  x: number
  y: number
  vx: number
  vy: number
  active: boolean
}

export interface PlanktonControllerOptions {
  container: Container
  palette: DeepSeaPalette
  quality: TrenchRenderQuality
  reducedMotion: boolean
  seed: number
}

function createParticles(
  container: Container,
  palette: DeepSeaPalette,
  quality: TrenchRenderQuality,
  seed: number,
): Particle[] {
  if (quality === "static") return []

  const rng = createSeededRandom(seed + PLANKTON_SEED)
  const particles: Particle[] = []
  const count = PLANKTON_COUNTS[quality]

  for (let i = 0; i < count; i += 1) {
    const size = rng.range(PLANKTON_SIZE_MIN, PLANKTON_SIZE_MAX)
    const gfx = new Graphics()
    gfx.label = `plankton-${i}`
    gfx.circle(0, 0, size)
    gfx.fill({ color: palette.bioGlow, alpha: PLANKTON_ALPHA })
    gfx.visible = false
    container.addChild(gfx)

    particles.push({
      gfx,
      life: 0,
      lifeTotal: 0,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      active: false,
    })
  }

  return particles
}

function spawnPlankton(
  particle: Particle,
  rng: SeededRandom,
  container: Container,
): void {
  particle.x = rng.range(0, TRENCH_LOGICAL_WIDTH)
  particle.y = rng.range(TRENCH_LOGICAL_HEIGHT * 0.3, TRENCH_LOGICAL_HEIGHT)
  particle.vx = rng.range(PLANKTON_DRIFT_SPEED_MIN, PLANKTON_DRIFT_SPEED_MAX) *
    (rng.next() < 0.5 ? -1 : 1)
  particle.vy = rng.range(-PLANKTON_VERTICAL_DRIFT_MAX, -PLANKTON_VERTICAL_DRIFT_MIN)
  particle.lifeTotal = rng.range(PLANKTON_LIFE_MIN_MS, PLANKTON_LIFE_MAX_MS)
  particle.life = particle.lifeTotal
  particle.active = true
  particle.gfx.visible = true
  particle.gfx.position.set(particle.x, particle.y)
}

export function createPlanktonController(
  options: PlanktonControllerOptions,
): { update: (deltaMs: number) => void; destroy: () => void; getCount: () => number } {
  const particles = createParticles(
    options.container,
    options.palette,
    options.quality,
    options.seed,
  )

  const rng = createSeededRandom(options.seed + PLANKTON_SEED)
  let destroyed = false
  let spawnCounter = 0

  return {
    update(deltaMs: number) {
      if (destroyed || options.reducedMotion) return
      const dt = Math.min(DELTA_CLAMP_MS, Math.max(0, deltaMs)) / 1000
      spawnCounter += deltaMs

      // Spawn new particles periodically (every 200-400ms on average)
      const spawnInterval = rng.range(200, 400)
      while (spawnCounter >= spawnInterval) {
        spawnCounter -= spawnInterval
        const inactive = particles.find((p) => !p.active)
        if (inactive) {
          spawnPlankton(inactive, rng, options.container)
        }
      }

      // Update all active particles
      for (const p of particles) {
        if (!p.active) continue

        p.x += p.vx * dt
        p.y += p.vy * dt
        p.life -= deltaMs

        // Wrap around screen edges
        if (p.x < -10) p.x = TRENCH_LOGICAL_WIDTH + 10
        if (p.x > TRENCH_LOGICAL_WIDTH + 10) p.x = -10
        if (p.y < -10) p.y = TRENCH_LOGICAL_HEIGHT + 10

        // Fade out near end of life
        let alpha = PLANKTON_ALPHA
        if (p.life < p.lifeTotal * PLANKTON_ALPHA_FADEOUT_START) {
          const fade = p.life / (p.lifeTotal * PLANKTON_ALPHA_FADEOUT_START)
          alpha = PLANKTON_ALPHA * fade
        }
        p.gfx.alpha = alpha

        // Update position
        p.gfx.position.set(p.x, p.y)

        // Deactivate when life expires
        if (p.life <= 0) {
          p.active = false
          p.gfx.visible = false
        }
      }
    },

    destroy() {
      if (destroyed) return
      destroyed = true
      for (const p of particles) {
        if (p.gfx.parent) {
          p.gfx.parent.removeChild(p.gfx)
        }
        p.gfx.destroy()
      }
      particles.length = 0
    },

    getCount() {
      return particles.length
    },
  }
}
