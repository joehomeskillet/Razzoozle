/**
 * Bubble controller for deep-sea atmosphere (WP dsatm-1).
 *
 * Fixed pool of 24 seeded bubbles rising with deterministic phases.
 * Integrates the existing trenchBubbles logic into the atmosphere
 * aggregator pattern. Pool is empty at quality: "static";
 * reducedMotion keeps the pool visible but skips motion.
 */

import { Graphics } from "pixi.js"
import type { Container } from "pixi.js"

import { createSeededRandom, type SeededRandom } from "../../../_core/random"
import type { DeepSeaPalette } from "../deepSeaPalette"
import type { TrenchRenderQuality } from "./trench-atmosphere.constants"
import {
  BUBBLE_ALPHA,
  BUBBLE_BURST_DURATION_MS,
  BUBBLE_COUNTS,
  BUBBLE_RADIUS_MAX,
  BUBBLE_RADIUS_MIN,
  BUBBLE_RISE_SPEED_MAX,
  BUBBLE_RISE_SPEED_MIN,
  BUBBLE_SEED,
  BUBBLE_WOBBLE_AMP,
  BUBBLE_WOBBLE_HZ,
  DELTA_CLAMP_MS,
  OVERTAKE_BURST_BUBBLE_COUNT,
  OVERTAKE_BURST_DURATION_MS,
  TRENCH_LOGICAL_HEIGHT,
  TRENCH_LOGICAL_WIDTH,
} from "./trench-atmosphere.constants"

interface Bubble {
  gfx: Graphics
  baseX: number
  speed: number
  phase: number
  burstT: number
}

export interface BubbleControllerOptions {
  container: Container
  palette: DeepSeaPalette
  quality: TrenchRenderQuality
  reducedMotion: boolean
  seed: number
}

function createBubbles(
  container: Container,
  palette: DeepSeaPalette,
  quality: TrenchRenderQuality,
  seed: number,
): Bubble[] {
  if (quality === "static") return []

  const rng = createSeededRandom(seed + BUBBLE_SEED)
  const bubbles: Bubble[] = []
  const count = BUBBLE_COUNTS[quality]

  for (let i = 0; i < count; i += 1) {
    const radius = rng.range(BUBBLE_RADIUS_MIN, BUBBLE_RADIUS_MAX)
    const gfx = new Graphics()
    gfx.label = `bubble-${i}`
    gfx.circle(0, 0, radius)
    gfx.fill({ color: palette.bubble, alpha: BUBBLE_ALPHA })
    const baseX = rng.range(0, TRENCH_LOGICAL_WIDTH)
    gfx.position.set(baseX, rng.range(0, TRENCH_LOGICAL_HEIGHT))
    container.addChild(gfx)

    bubbles.push({
      gfx,
      baseX,
      speed: rng.range(BUBBLE_RISE_SPEED_MIN, BUBBLE_RISE_SPEED_MAX),
      phase: rng.range(0, Math.PI * 2),
      burstT: 0,
    })
  }

  return bubbles
}

function updateBubbles(
  bubbles: readonly Bubble[],
  deltaMs: number,
  timeSec: number,
): void {
  const dt = Math.min(DELTA_CLAMP_MS, Math.max(0, deltaMs)) / 1000

  for (const b of bubbles) {
    const riseSpeed = b.burstT > 0 ? b.speed * 2.2 : b.speed
    b.gfx.y -= riseSpeed * dt
    b.gfx.x = b.baseX + Math.sin((timeSec + b.phase) * BUBBLE_WOBBLE_HZ) * BUBBLE_WOBBLE_AMP
    if (b.burstT > 0) b.burstT = Math.max(0, b.burstT - deltaMs)
    if (b.gfx.y < -BUBBLE_RADIUS_MAX) {
      b.gfx.y = TRENCH_LOGICAL_HEIGHT + BUBBLE_RADIUS_MAX
    }
  }
}

function createBubbleBurster(
  bubbles: Bubble[],
  palette: DeepSeaPalette,
  seed: number,
): (x: number, y: number) => void {
  const rng = createSeededRandom(seed + BUBBLE_SEED + 1000)

  return (x: number, y: number) => {
    for (let i = 0; i < Math.min(3, bubbles.length); i += 1) {
      const idx = rng.rangeInt(0, bubbles.length)
      const b = bubbles[idx]!
      if (b && b.burstT <= 0) {
        b.gfx.x = x
        b.gfx.y = y
        b.burstT = BUBBLE_BURST_DURATION_MS
      }
    }
  }
}

function createOvertakeBurster(
  bubbles: Bubble[],
  seed: number,
): (x: number, y: number) => void {
  const rng = createSeededRandom(seed + BUBBLE_SEED + 2000)

  return (x: number, y: number) => {
    let activated = 0
    for (let attempt = 0; attempt < bubbles.length && activated < OVERTAKE_BURST_BUBBLE_COUNT; attempt += 1) {
      const idx = rng.rangeInt(0, bubbles.length)
      const b = bubbles[idx]!
      if (b && b.burstT <= 0) {
        b.gfx.x = x
        b.gfx.y = y
        b.burstT = OVERTAKE_BURST_DURATION_MS
        activated += 1
      }
    }
  }
}

export function createBubbleController(
  options: BubbleControllerOptions,
): {
  update: (deltaMs: number) => void
  destroy: () => void
  getCount: () => number
  getActiveCount: () => number
  burstBubbles: (x: number, y: number) => void
} {
  const bubbles = createBubbles(
    options.container,
    options.palette,
    options.quality,
    options.seed,
  )

  const burster = createBubbleBurster(bubbles, options.palette, options.seed)
  const overtakeBurster = createOvertakeBurster(bubbles, options.seed)
  let elapsedMs = 0
  let destroyed = false

  return {
    update(deltaMs: number) {
      if (destroyed || options.reducedMotion) return
      const dt = Math.min(DELTA_CLAMP_MS, Math.max(0, deltaMs))
      elapsedMs += dt
      updateBubbles(bubbles, dt, elapsedMs / 1000)
    },

    destroy() {
      if (destroyed) return
      destroyed = true
      for (const b of bubbles) {
        if (b.gfx.parent) {
          b.gfx.parent.removeChild(b.gfx)
        }
        b.gfx.destroy()
      }
      bubbles.length = 0
    },

    getCount() {
      return bubbles.length
    },

    getActiveCount() {
      return bubbles.filter((b) => b.burstT > 0).length
    },

    burstBubbles(x: number, y: number) {
      overtakeBurster(x, y)
    },
  }
}
