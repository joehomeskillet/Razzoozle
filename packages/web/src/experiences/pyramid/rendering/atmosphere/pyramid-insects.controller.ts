/**
 * Insect swarm controller — cohesion-driven cloud at canopy edge (pyr-p4-d3b).
 * Tiny dark silhouettes drift slowly, bob fast/jittery, and maintain collective cloud
 * appearance via soft cohesion radius. Part of PyramidAtmosphereController aggregator.
 *
 * Contract: docs/design/pyramid-wps/contracts/core7-atmosphere-contract.md §4.
 * CRITICAL: Never spawn in bird zone (0.05–0.25); always at canopy edge (0.38).
 * Tint: palette.ink (dark specs), NOT palette.jungleMid (prevents green-ellipse trap).
 */

import { Container, Graphics } from "pixi.js"

import {
  createNoopAtmosphere,
  createParticlePool,
  type AtmosphereController,
  type AtmosphereQuality,
} from "../../../_core/atmosphere"
import { type SeededRandom } from "../../../_core/random"
import type { PyramidPalette } from "../pyramidPalette"
import {
  INSECTS_BOB_AMPLITUDE,
  INSECTS_BOB_FREQUENCY,
  INSECTS_COHESION_RADIUS,
  INSECTS_COUNTS,
  INSECTS_DRIFT_SPEED,
  INSECTS_SPAWN_DELAY_MAX,
  INSECTS_SPAWN_DELAY_MIN,
  INSECTS_SPAWN_X_MAX,
  INSECTS_SPAWN_X_MIN,
  INSECTS_SPAWN_Y,
  INSECTS_SPAWN_Y_VARIANCE,
  INSECTS_TINY_SIZE,
  SAFE_ZONE_TOP_HUD_Y,
} from "./pyramid-atmosphere.constants"

const DELTA_CLAMP = 50
const STAGE = { width: 1920, height: 1080 } as const

const clampDelta = (ms: number): number => Math.min(DELTA_CLAMP, Math.max(0, ms))
const destroyGraphics = (nodes: ReadonlyArray<Graphics>): void => {
  for (const n of nodes) {
    if (n.parent) n.parent.removeChild(n)
    n.destroy()
  }
}

export function createInsectsController(opts: {
  container: Container
  palette: PyramidPalette
  quality: AtmosphereQuality
  reducedMotion: boolean
  random: SeededRandom
}): AtmosphereController {
  if (opts.quality === "static") return createNoopAtmosphere()

  const pool = createParticlePool({
    counts: INSECTS_COUNTS,
    quality: opts.quality,
    random: opts.random,
    init: (slot) => {
      slot.active = true
      // Spawn at canopy edge (y=0.38 ± 0.08 variance)
      slot.x =
        opts.random.range(
          INSECTS_SPAWN_X_MIN * STAGE.width,
          INSECTS_SPAWN_X_MAX * STAGE.width,
        )
      slot.y =
        (INSECTS_SPAWN_Y +
          opts.random.range(-INSECTS_SPAWN_Y_VARIANCE, INSECTS_SPAWN_Y_VARIANCE)) *
        STAGE.height
      // Horizontal drift speed (slow)
      slot.data.driftDir = opts.random.next() < 0.5 ? -1 : 1
      // Phase for vertical bob oscillation
      slot.data.bobPhase = opts.random.range(0, Math.PI * 2)
      // Spawn delay before visible
      slot.data.spawnDelayMs = opts.random.range(
        INSECTS_SPAWN_DELAY_MIN,
        INSECTS_SPAWN_DELAY_MAX,
      )
      slot.data.elapsedMs = 0
    },
  })

  const sprites: Graphics[] = []
  const baseYs: number[] = []

  // Initialize graphics: tiny circles (stroke, not fill) for each insect
  for (let i = 0; i < pool.slots.length; i += 1) {
    const slot = pool.slots[i]!
    const sprite = new Graphics()
    sprite.label = `pyramid-insect-${i}`
    // Draw tiny circle with stroke (dark silhouette, not filled blob)
    sprite.circle(0, 0, INSECTS_TINY_SIZE).stroke({
      color: opts.palette.ink,
      width: 0.8,
    })
    sprite.position.set(slot.x, slot.y)
    sprite.visible = false // Hidden until spawn delay elapses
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

      for (let i = 0; i < pool.slots.length; i += 1) {
        const slot = pool.slots[i]!
        const sprite = sprites[i]!

        // Track spawn age
        slot.data.elapsedMs = (slot.data.elapsedMs ?? 0) + dt * 1000
        const spawnDelay = slot.data.spawnDelayMs ?? INSECTS_SPAWN_DELAY_MIN

        // Hide until spawn delay elapsed
        if ((slot.data.elapsedMs ?? 0) < spawnDelay) {
          sprite.visible = false
          continue
        }

        sprite.visible = true

        // Horizontal drift (slow, 18 px/s)
        const driftDir = slot.data.driftDir ?? 1
        const newX = sprite.x + driftDir * INSECTS_DRIFT_SPEED * dt
        sprite.x =
          newX > STAGE.width + 20 ? -20 : newX < -20 ? STAGE.width + 20 : newX
        slot.x = sprite.x

        // Vertical bob (fast, 2.4 Hz, jittery)
        const bobPhase = slot.data.bobPhase ?? 0
        const bobSin = Math.sin(
          elapsedMs * 0.001 * INSECTS_BOB_FREQUENCY * Math.PI * 2 + bobPhase,
        )
        sprite.y = (slot.y ?? baseYs[i]!) + bobSin * INSECTS_BOB_AMPLITUDE

        // Safe zone: hide if too high (above HUD)
        sprite.visible = sprite.visible && sprite.y < STAGE.height * SAFE_ZONE_TOP_HUD_Y
      }

      // Cohesion: soft-clamp particles toward neighbors within radius
      for (let i = 0; i < pool.slots.length; i += 1) {
        const slot = pool.slots[i]!
        const sprite = sprites[i]!
        if (!sprite.visible) continue

        let sumX = 0
        let sumY = 0
        let count = 0
        for (let j = 0; j < pool.slots.length; j += 1) {
          if (i === j) continue
          const _other = pool.slots[j]!
          const otherSprite = sprites[j]!
          if (!otherSprite.visible) continue

          const dx = otherSprite.x - sprite.x
          const dy = otherSprite.y - sprite.y
          const distSq = dx * dx + dy * dy
          const radiusSq = INSECTS_COHESION_RADIUS * INSECTS_COHESION_RADIUS

          if (distSq < radiusSq) {
            sumX += otherSprite.x
            sumY += otherSprite.y
            count += 1
          }
        }

        if (count > 0) {
          const centerX = sumX / count
          const centerY = sumY / count
          const pullStrength = 0.05 * dt // gentle attraction
          sprite.x += (centerX - sprite.x) * pullStrength
          sprite.y += (centerY - sprite.y) * pullStrength
          slot.x = sprite.x
        }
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
