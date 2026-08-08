/**
 * Ground Controller — foreground animation of the pyramid base (pyr-p4-d4).
 * Three sub-layers: grass tufts sway gently in wind, dust particles drift low,
 * and shadow shapes drift across the ground. Pool-based with seeded RNG,
 * wind-driven, and fully respects reducedMotion (static final pose).
 *
 * Contract: docs/design/pyramid-wps/contracts/core7-atmosphere-contract.md §4.
 */

import { Container, Graphics } from "pixi.js"
import {
  createParticlePool,
  createWindSampler,
  type AtmosphereController,
  type AtmosphereQuality,
} from "../../../_core/atmosphere"
import { type SeededRandom } from "../../../_core/random"
import type { PyramidPalette } from "../pyramidPalette"
import {
  GROUND_DUST_BOB_AMPLITUDE,
  GROUND_DUST_BOB_FREQUENCY,
  GROUND_DUST_COUNTS,
  GROUND_DUST_SIZE,
  GROUND_DUST_SPAWN_DELAY_MAX,
  GROUND_DUST_SPAWN_DELAY_MIN,
  GROUND_DUST_SPEED,
  GROUND_GRASS_COUNTS,
  GROUND_GRASS_HEIGHT,
  GROUND_GRASS_SWAY_AMP,
  GROUND_GRASS_SWAY_FREQ,
  GROUND_GRASS_WIDTH,
  GROUND_SHADOW_ALPHA,
  GROUND_SHADOW_COUNTS,
  GROUND_SHADOW_DRIFT_MAX,
  GROUND_SHADOW_DRIFT_MIN,
  GROUND_SHADOW_HEIGHT,
  GROUND_SHADOW_SPEED,
  GROUND_SHADOW_WIDTH,
  GROUND_SPAWN_X_MAX,
  GROUND_SPAWN_X_MIN,
  GROUND_SPAWN_Y_MAX,
  GROUND_SPAWN_Y_MIN,
} from "./pyramid-atmosphere.constants"

const STAGE = { width: 1920, height: 1080 } as const
const DELTA_CLAMP = 50

const clampDelta = (ms: number): number => Math.min(DELTA_CLAMP, Math.max(0, ms))
const destroyGraphics = (nodes: ReadonlyArray<Graphics>): void => {
  for (const n of nodes) {
    if (n.parent) n.parent.removeChild(n)
    n.destroy()
  }
}

/**
 * Draw a grass tuft: vertical curved strokes bundled together to form a grassy shape.
 * The tuft sways via rotation to simulate wind bending grass stalks.
 */
function drawGrassTuft(
  g: Graphics,
  width: number,
  height: number,
  color: number,
  lineColor: number,
): void {
  g.clear()
  // Draw 3–4 vertical strokes to simulate bundled grass stalks
  const bundleCount = 3
  const halfW = width / 2
  for (let i = 0; i < bundleCount; i += 1) {
    const x = halfW - (width / (bundleCount + 1)) * (i + 1)
    g.moveTo(x, 0)
    // Slight curve to the blade (quadratic Bézier)
    g.quadraticCurveTo(
      x + width * 0.08,
      -height * 0.5,
      x - width * 0.02,
      -height,
    )
  }
  g.stroke({ color: lineColor, width: 1.8, cap: "round" })
  // Optional: subtle fill behind to give grass volume
  g.ellipse(0, -height * 0.08, width * 0.4, height * 0.08).fill({
    color,
    alpha: 0.65,
  })
}

export function createGroundController(opts: {
  container: Container
  palette: PyramidPalette
  quality: AtmosphereQuality
  reducedMotion: boolean
  random: SeededRandom
}): AtmosphereController {
  const wind = createWindSampler({ random: opts.random })

  // Grass pool
  const grassPool = createParticlePool({
    counts: GROUND_GRASS_COUNTS,
    quality: opts.quality,
    random: opts.random,
    init: (slot) => {
      slot.active = true
      slot.x = opts.random.range(
        STAGE.width * GROUND_SPAWN_X_MIN,
        STAGE.width * GROUND_SPAWN_X_MAX,
      )
      slot.y = opts.random.range(
        STAGE.height * GROUND_SPAWN_Y_MIN,
        STAGE.height * GROUND_SPAWN_Y_MAX,
      )
      slot.data.swayPhase = opts.random.range(0, Math.PI * 2)
      slot.data.swaySpeed = opts.random.range(0.7, 1.3) // speed variation for wind
    },
  })

  // Dust pool
  const dustPool = createParticlePool({
    counts: GROUND_DUST_COUNTS,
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
      slot.data.bobPhase = opts.random.range(0, Math.PI * 2)
      slot.data.spawnDelayMs = opts.random.range(
        GROUND_DUST_SPAWN_DELAY_MIN,
        GROUND_DUST_SPAWN_DELAY_MAX,
      )
    },
  })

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

  const grassSprites: Graphics[] = []
  const dustSprites: Graphics[] = []
  const shadowSprites: Graphics[] = []
  const grassBaseYs: number[] = []
  const dustBaseYs: number[] = []

  // Initialize shadow sprites first so they stay beneath grass and dust.
  for (let i = 0; i < shadowPool.slots.length; i += 1) {
    const slot = shadowPool.slots[i]!
    const sprite = new Graphics()
    sprite.label = `pyramid-shadow-${i}`
    // Shadow blob: soft ellipse underneath the grass. Alpha lives on the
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

  // Initialize grass sprites
  for (let i = 0; i < grassPool.slots.length; i += 1) {
    const slot = grassPool.slots[i]!
    const sprite = new Graphics()
    sprite.label = `pyramid-grass-${i}`
    drawGrassTuft(
      sprite,
      GROUND_GRASS_WIDTH,
      GROUND_GRASS_HEIGHT,
      opts.palette.jungleMid,
      opts.palette.ink,
    )
    sprite.position.set(slot.x, slot.y)
    opts.container.addChild(sprite)
    grassSprites.push(sprite)
    grassBaseYs.push(slot.y)
  }

  // Initialize dust sprites
  for (let i = 0; i < dustPool.slots.length; i += 1) {
    const slot = dustPool.slots[i]!
    const sprite = new Graphics()
    sprite.label = `pyramid-dust-${i}`
    sprite.circle(0, 0, GROUND_DUST_SIZE).fill({
      color: opts.palette.stoneShade,
    })
    sprite.position.set(slot.x, slot.y)
    sprite.visible = opts.reducedMotion
    opts.container.addChild(sprite)
    dustSprites.push(sprite)
    dustBaseYs.push(slot.y)
  }

  let elapsedMs = 0
  let destroyed = false

  return {
    update(deltaMs) {
      if (destroyed || opts.reducedMotion) return
      const dt = clampDelta(deltaMs) / 1000
      elapsedMs += dt * 1000
      const sample = wind.sample(elapsedMs)

      // Update grass: sway in wind
      for (let i = 0; i < grassPool.slots.length; i += 1) {
        const slot = grassPool.slots[i]!
        const sprite = grassSprites[i]!
        const swayPhase = (slot.data.swayPhase ?? 0)
        const swaySpeed = (slot.data.swaySpeed ?? 1.0)
        // Rotation angle in degrees based on wind + sway oscillation
        const windInfluence = sample.dirX * 3
        const swayOsc = Math.sin(
          elapsedMs * 0.001 * GROUND_GRASS_SWAY_FREQ * Math.PI * 2 + swayPhase,
        )
        const rotation =
          (windInfluence + swayOsc * GROUND_GRASS_SWAY_AMP * swaySpeed) *
          (Math.PI / 180)
        sprite.rotation = rotation
      }

      // Update dust: drift low with slow bob
      for (let i = 0; i < dustPool.slots.length; i += 1) {
        const slot = dustPool.slots[i]!
        const sprite = dustSprites[i]!

        const spawnDelay = slot.data.spawnDelayMs ?? 0
        if (elapsedMs < spawnDelay) {
          sprite.visible = false
          continue
        }
        sprite.visible = true

        const driftDir = (slot.data.driftDir ?? 1)
        const newX =
          sprite.x + (driftDir * GROUND_DUST_SPEED + sample.dirX * 8) * dt
        sprite.x =
          newX > STAGE.width + 20 ? -20 : newX < -20 ? STAGE.width + 20 : newX

        // Vertical bob
        sprite.y =
          (dustBaseYs[i] ?? slot.y) +
          Math.sin(
            elapsedMs * 0.001 * GROUND_DUST_BOB_FREQUENCY * Math.PI * 2 +
              (slot.data.bobPhase ?? 0),
          ) *
            GROUND_DUST_BOB_AMPLITUDE
      }

      // Update shadows: slow drift across ground with gentle undulation
      for (let i = 0; i < shadowPool.slots.length; i += 1) {
        const slot = shadowPool.slots[i]!
        const sprite = shadowSprites[i]!

        const driftDir = (slot.data.driftDir ?? 1)
        const newX = sprite.x + driftDir * GROUND_SHADOW_SPEED * dt
        sprite.x =
          newX > STAGE.width + GROUND_SHADOW_WIDTH
            ? -GROUND_SHADOW_WIDTH
            : newX < -GROUND_SHADOW_WIDTH
              ? STAGE.width + GROUND_SHADOW_WIDTH
              : newX

        // Slow cyclical alpha breathing for shadow
        const driftCycle = (slot.data.driftCycle ?? 4500)
        const driftPhase = (slot.data.driftPhase ?? 0)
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
      destroyGraphics(grassSprites)
      destroyGraphics(dustSprites)
      destroyGraphics(shadowSprites)
      grassSprites.length = 0
      dustSprites.length = 0
      shadowSprites.length = 0
      grassBaseYs.length = 0
      dustBaseYs.length = 0
      grassPool.destroy()
      dustPool.destroy()
      shadowPool.destroy()
    },
  }
}
