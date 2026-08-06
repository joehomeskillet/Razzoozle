/**
 * Ambient bubble pool — fixed 24 Graphics circles rising with seeded
 * phases (Deep-Sea scene wave 3, Task 4). Pool is empty at
 * `quality: "static"`; reducedMotion keeps the pool visible but skips
 * motion ("static visible").
 */
import { Graphics } from "pixi.js"

import { createSeededRandom } from "../../_core/random"
import type { DeepSeaPalette } from "./deepSeaPalette"
import { TRENCH_LOGICAL_HEIGHT, TRENCH_LOGICAL_WIDTH } from "./trenchLayers"

/** Render quality tiers. `static` skips the ambient bubble pool entirely. */
export type TrenchRenderQuality = "high" | "medium" | "low" | "static"

const BUBBLE_POOL_SIZE = 24
const BUBBLE_RADIUS_MIN = 3
const BUBBLE_RADIUS_MAX = 8
const BUBBLE_RISE_SPEED_MIN = 30
const BUBBLE_RISE_SPEED_MAX = 70
const AMBIENT_BUBBLE_SEED = 424242
const BURST_JITTER_SEED = 909090
const BURST_COUNT = 3
const BURST_DURATION_MS = 500

export interface Bubble {
  gfx: Graphics
  baseX: number
  speed: number
  phase: number
  burstT: number
}

/** Fixed pool of 24 seeded bubbles; empty array at `quality: "static"`. */
export function buildBubblePool(
  palette: DeepSeaPalette,
  quality: TrenchRenderQuality,
): Bubble[] {
  if (quality === "static") return []
  const rng = createSeededRandom(AMBIENT_BUBBLE_SEED)
  const bubbles: Bubble[] = []
  for (let i = 0; i < BUBBLE_POOL_SIZE; i += 1) {
    const radius = rng.range(BUBBLE_RADIUS_MIN, BUBBLE_RADIUS_MAX)
    const gfx = new Graphics()
    gfx.label = `bubble-${i}`
    gfx.circle(0, 0, radius)
    gfx.fill({ color: palette.bubble, alpha: 0.5 })
    const baseX = rng.range(0, TRENCH_LOGICAL_WIDTH)
    gfx.position.set(baseX, rng.range(0, TRENCH_LOGICAL_HEIGHT))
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

/** Advances every bubble one tick — no-op call site skips this under reducedMotion. */
export function updateBubbles(
  bubbles: readonly Bubble[],
  deltaMs: number,
  timeSec: number,
): void {
  const dt = deltaMs / 1000
  for (const b of bubbles) {
    const riseSpeed = b.burstT > 0 ? b.speed * 2.2 : b.speed
    b.gfx.y -= riseSpeed * dt
    b.gfx.x = b.baseX + Math.sin((timeSec + b.phase) * 1.4) * 6
    if (b.burstT > 0) b.burstT = Math.max(0, b.burstT - deltaMs)
    if (b.gfx.y < -BUBBLE_RADIUS_MAX) {
      b.gfx.y = TRENCH_LOGICAL_HEIGHT + BUBBLE_RADIUS_MAX
    }
  }
}

/**
 * Returns a burst trigger closed over a deterministic seeded RNG and a
 * round-robin cursor into the fixed pool — reuses existing bubbles (no
 * new Graphics) so the pool size stays exactly 24.
 */
export function createBubbleBurster(
  bubbles: readonly Bubble[],
): (x: number, y: number) => void {
  const rng = createSeededRandom(BURST_JITTER_SEED)
  let cursor = 0
  return (x: number, y: number): void => {
    if (bubbles.length === 0) return
    for (let i = 0; i < BURST_COUNT; i += 1) {
      const b = bubbles[cursor % bubbles.length]!
      cursor += 1
      const jitterX = rng.range(-18, 18)
      const jitterY = rng.range(-10, 10)
      b.gfx.position.set(x + jitterX, y + jitterY)
      b.baseX = x + jitterX
      b.burstT = BURST_DURATION_MS
    }
  }
}
