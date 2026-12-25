/**
 * Birds Controller — soaring flocks migrating across high sky (pyr-p4-d1).
 * Pool-based with seeded RNG, wind-driven horizontal drift, vertical bob,
 * and M-shaped silhouette animation (wing flap every 180–280ms).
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
  BIRDS_BOB_AMPLITUDE,
  BIRDS_BOB_FREQUENCY,
  BIRDS_COUNTS,
  BIRDS_HEIGHT,
  BIRDS_MAX_Y,
  BIRDS_MIN_Y,
  BIRDS_SPAWN_DELAY_MAX,
  BIRDS_SPAWN_DELAY_MIN,
  BIRDS_SPEED,
  BIRDS_WIDTH,
  BIRDS_WING_SWAP_MAX,
  BIRDS_WING_SWAP_MIN,
  SAFE_ZONE_TOP_HUD_Y,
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
 * Draw a distant flying-bird mark: a shallow stroked "M" (two wingtips at
 * the baseline, a raised centre, wing peaks in between). This strokes the
 * outline instead of filling a blob. `wingsUp` mirrors the arc vertically
 * to fake a flap: wings raised above the body vs. swept below it.
 *
 * CRITICAL: Called EVERY frame when wingSwapAtMs has elapsed.
 * `g.clear()` ensures no residual ellipse.
 */
function drawBird(
  g: Graphics,
  width: number,           // BIRDS_WIDTH: 16
  wingHeight: number,      // BIRDS_HEIGHT: 8
  wingsUp: boolean,        // current flap frame
  color: number            // opts.palette.ink (NEVER palette.jungleMid)
): void {
  g.clear()  // CRITICAL: erase old shape
  const halfW = width / 2
  const sign = wingsUp ? -1 : 1  // invert wing arc top/bottom
  g.moveTo(-halfW, 0)
  // Left wing: quadratic Bézier from (-halfW, 0) through control point to center
  g.quadraticCurveTo(-halfW * 0.45, sign * wingHeight, 0, sign * wingHeight * 0.3)
  // Right wing: mirror
  g.quadraticCurveTo(halfW * 0.45, sign * wingHeight, halfW, 0)
  // Stroke (NOT fill) with wing-proportional width
  g.stroke({
    color,
    width: Math.max(1.4, width * 0.14),  // ~2–3px for 16px wingspan
    cap: "round",
    join: "round",
  })
}

export function createBirdsController(opts: {
  container: Container
  palette: PyramidPalette
  quality: AtmosphereQuality
  reducedMotion: boolean
  random: SeededRandom
}): AtmosphereController {
  const wind = createWindSampler({ random: opts.random })
  const pool = createParticlePool({
    counts: BIRDS_COUNTS,
    quality: opts.quality,
    random: opts.random,
    init: (slot) => {
      slot.active = true
      slot.x = opts.random.next() < 0.5 ? -BIRDS_WIDTH : STAGE.width + BIRDS_WIDTH
      slot.y = opts.random.range(STAGE.height * BIRDS_MIN_Y, STAGE.height * BIRDS_MAX_Y)
      slot.data.speedX = opts.random.next() < 0.5 ? -BIRDS_SPEED : BIRDS_SPEED
      slot.data.bobPhase = opts.random.range(0, Math.PI * 2)
      slot.data.wingSwapAtMs = opts.random.range(BIRDS_WING_SWAP_MIN, BIRDS_WING_SWAP_MAX)
      slot.data.wingsUp = opts.random.next() < 0.5 ? 1 : 0
      slot.data.wingElapsedMs = 0
      slot.data.spawnDelayMs = opts.random.range(BIRDS_SPAWN_DELAY_MIN, BIRDS_SPAWN_DELAY_MAX)
    },
  })

  const sprites: Graphics[] = []
  const baseYs: number[] = []

  for (let i = 0; i < pool.slots.length; i += 1) {
    const slot = pool.slots[i]!
    const sprite = new Graphics()
    sprite.label = `pyramid-bird-${i}`
    sprite.position.set(slot.x, slot.y)
    sprite.visible = false
    drawBird(sprite, BIRDS_WIDTH, BIRDS_HEIGHT, true, opts.palette.ink)
    sprite.scale.y = slot.data.wingsUp ? 1 : -1
    opts.container.addChild(sprite)
    sprites.push(sprite)
    baseYs.push(slot.y)
  }

  let elapsedMs = 0
  let destroyed = false

  return {
    update(deltaMs) {
      if (destroyed || opts.reducedMotion) return
      const dt = clampDelta(deltaMs) / 1000
      elapsedMs += dt * 1000
      const sample = wind.sample(elapsedMs)

      for (let i = 0; i < pool.slots.length; i += 1) {
        const slot = pool.slots[i]!
        const sprite = sprites[i]!

        // Spawn delay
        const spawnDelay = (slot.data.spawnDelayMs ?? 0)
        if (elapsedMs < spawnDelay) {
          sprite.visible = false
          continue
        }
        sprite.visible = true

        // Wing flap timing
        const wingElapsed = (slot.data.wingElapsedMs ?? 0) + dt * 1000
        const wingSwapInterval = (slot.data.wingSwapAtMs ?? BIRDS_WING_SWAP_MIN)
        let wingsUp = slot.data.wingsUp === 1
        if (wingElapsed >= wingSwapInterval) {
          wingsUp = !wingsUp
          sprite.scale.y = wingsUp ? 1 : -1
          slot.data.wingsUp = wingsUp ? 1 : 0
          slot.data.wingElapsedMs = 0
        } else {
          slot.data.wingElapsedMs = wingElapsed
        }

        // Draw bird with current wing state


        // Horizontal drift (wind + base speed)
        const newX = sprite.x + ((slot.data.speedX ?? 0) + sample.dirX * 12) * dt
        sprite.x = newX > STAGE.width + BIRDS_WIDTH ? -BIRDS_WIDTH : newX < -BIRDS_WIDTH ? STAGE.width + BIRDS_WIDTH : newX

        // Vertical bob
        sprite.y =
          (baseYs[i] ?? slot.y) +
          Math.sin(elapsedMs * 0.001 * BIRDS_BOB_FREQUENCY * Math.PI * 2 + (slot.data.bobPhase ?? 0)) *
            BIRDS_BOB_AMPLITUDE

        // Safe-zone check (hide if too close to HUD)
        sprite.visible = sprite.y < STAGE.height * SAFE_ZONE_TOP_HUD_Y
      }
    },

    destroy() {
      if (destroyed) return
      destroyed = true
      destroyGraphics(sprites)
      sprites.length = 0
      baseYs.length = 0
      pool.destroy()
    },
  }
}
