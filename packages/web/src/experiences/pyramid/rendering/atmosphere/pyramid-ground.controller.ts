/**
 * Ground Controller — foreground animation of the pyramid base (pyr-p4-d4).
 * Shadow shapes drift across the ground. Dust motes were removed — they read as
 * jumping colored dots in the pyramid preview.
 * Pool-based with seeded RNG, and fully respects reducedMotion (static final pose).
 *
 * Contract: docs/design/pyramid-wps/contracts/core7-atmosphere-contract.md §4.
 *
 * WP-5 fix: Disabled grass tufts (green decorative elements causing visual noise).
 * Dust particles removed (jumping dots). Shadows remain.
 */

import { Container, Graphics } from "pixi.js"
import {
  createParticlePool,
  type AtmosphereController,
  type AtmosphereQuality,
} from "../../../_core/atmosphere"
import { type SeededRandom } from "../../../_core/random"
import type { PyramidPalette } from "../pyramidPalette"
import {
  GROUND_SHADOW_ALPHA,
  GROUND_SHADOW_COUNTS,
  GROUND_SHADOW_DRIFT_MAX,
  GROUND_SHADOW_DRIFT_MIN,
  GROUND_SHADOW_HEIGHT,
  GROUND_SHADOW_SPEED,
  GROUND_SHADOW_WIDTH,
  GROUND_SPAWN_Y_MAX,
  GROUND_SPAWN_Y_MIN,
} from "./pyramid-atmosphere.constants"

const STAGE = { width: 1920, height: 1080 } as const
const DELTA_CLAMP = 50

const clampDelta = (ms: number): number =>
  Math.min(DELTA_CLAMP, Math.max(0, ms))
const destroyGraphics = (nodes: ReadonlyArray<Graphics>): void => {
  for (const n of nodes) {
    if (n.parent) n.parent.removeChild(n)
    n.destroy()
  }
}

export function createGroundController(opts: {
  container: Container
  palette: PyramidPalette
  quality: AtmosphereQuality
  reducedMotion: boolean
  random: SeededRandom
}): AtmosphereController {
  // Shadow pool
  const shadowPool = createParticlePool({
    counts: GROUND_SHADOW_COUNTS,
    quality: opts.quality,
    random: opts.random,
    init: (slot) => {
      slot.active = true
      slot.x = opts.random.range(0, STAGE.width)
      slot.y = opts.random.range(
        STAGE.height * GROUND_SPAWN_Y_MIN,
        STAGE.height * GROUND_SPAWN_Y_MAX,
      )
      slot.data.driftDir = opts.random.next() < 0.5 ? -1 : 1
      slot.data.driftCycle = opts.random.range(
        GROUND_SHADOW_DRIFT_MIN,
        GROUND_SHADOW_DRIFT_MAX,
      )
      slot.data.driftPhase = opts.random.range(0, Math.PI * 2)
    },
  })

  const shadowSprites: Graphics[] = []

  // Initialize shadow sprites.
  for (let i = 0; i < shadowPool.slots.length; i += 1) {
    const slot = shadowPool.slots[i]!
    const sprite = new Graphics()
    sprite.label = `pyramid-shadow-${i}`
    // Shadow blob: soft ellipse underneath the ground elements. Alpha lives on the
    // sprite so the pulse is applied once instead of multiplying two alphas.
    sprite
      .ellipse(0, 0, GROUND_SHADOW_WIDTH / 2, GROUND_SHADOW_HEIGHT / 2)
      .fill({
        color: opts.palette.stoneDeep,
      })
    sprite.position.set(slot.x, slot.y)
    sprite.alpha = GROUND_SHADOW_ALPHA
    opts.container.addChild(sprite)
    shadowSprites.push(sprite)
  }

  let elapsedMs = 0
  let destroyed = false

  return {
    update(deltaMs) {
      if (destroyed || opts.reducedMotion) return
      const dt = clampDelta(deltaMs) / 1000
      elapsedMs += dt * 1000

      // Update shadows: slow drift across ground with gentle undulation
      for (let i = 0; i < shadowPool.slots.length; i += 1) {
        const slot = shadowPool.slots[i]!
        const sprite = shadowSprites[i]!

        const driftDir = slot.data.driftDir ?? 1
        const newX = sprite.x + driftDir * GROUND_SHADOW_SPEED * dt
        sprite.x =
          newX > STAGE.width + GROUND_SHADOW_WIDTH
            ? -GROUND_SHADOW_WIDTH
            : newX < -GROUND_SHADOW_WIDTH
              ? STAGE.width + GROUND_SHADOW_WIDTH
              : newX

        // Slow cyclical alpha breathing for shadow
        const driftCycle = slot.data.driftCycle ?? 4500
        const driftPhase = slot.data.driftPhase ?? 0
        const alpha =
          GROUND_SHADOW_ALPHA *
          (0.75 +
            0.25 *
              Math.sin(
                elapsedMs * 0.001 * (1000 / driftCycle) * Math.PI * 2 +
                  driftPhase,
              ))
        sprite.alpha = alpha
      }
    },

    destroy() {
      if (destroyed) return
      destroyed = true
      destroyGraphics(shadowSprites)
      shadowSprites.length = 0
      shadowPool.destroy()
    },
  }
}
