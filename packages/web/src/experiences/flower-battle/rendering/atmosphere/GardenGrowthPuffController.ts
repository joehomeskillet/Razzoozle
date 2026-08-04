/**
 * Garden growth-puff controller (WP-PUFF).
 *
 * Pooled one-shot burst fired when a team's plant jumps a growth stage:
 * soft smoke wisps drift up from the pot rim while four-ray sparks fan
 * radially upward and fade. Same shape as `GardenEggController` — fixed
 * object pools, procedurally baked shapes, `spawn(x, y)` / `update(dtMs)`
 * / `destroy()`.
 *
 * Colors are never baked or chosen here: every shape bakes as plain white
 * alpha geometry; the caller's `smokeTint` / `sparkTint` are applied via
 * `sprite.tint` — the pattern `GardenParticleController` and
 * `GardenButterflyController` already use for palette-driven color.
 *
 * Determinism: randomness flows only through the injected `SeededRandom`
 * — no `Math.random()`, no `Date.now()`.
 */

import { Container, Sprite, Texture, TextureSource } from "pixi.js"

import {
  GROWTH_PUFF_DEFAULT_SEED,
  GROWTH_PUFF_SMOKE_COUNT_RANGE,
  GROWTH_PUFF_SMOKE_DRIFT_VX_RANGE,
  GROWTH_PUFF_SMOKE_DRIFT_VY_RANGE,
  GROWTH_PUFF_SMOKE_FADE_DURATION_MS,
  GROWTH_PUFF_SMOKE_GROWTH_FACTOR,
  GROWTH_PUFF_SMOKE_POOL_SIZE,
  GROWTH_PUFF_SMOKE_START_ALPHA,
  GROWTH_PUFF_SMOKE_VARIANT_SIZES,
  GROWTH_PUFF_SPARK_ANGLE_RANGE_DEG,
  GROWTH_PUFF_SPARK_COUNT_RANGE,
  GROWTH_PUFF_SPARK_GRAVITY,
  GROWTH_PUFF_SPARK_LIFETIME_RANGE_MS,
  GROWTH_PUFF_SPARK_POOL_SIZE,
  GROWTH_PUFF_SPARK_SPEED_RANGE,
  GROWTH_PUFF_SPARK_TEXTURE_SIZE,
  GROWTH_PUFF_SPARK_TWINKLE_FREQ_RANGE,
} from "./garden-atmosphere.constants"
import { createSeededRandom, type SeededRandom } from "./seededRandom"

export interface GardenGrowthPuffControllerOptions {
  /** Container for the smoke wisps (mount behind the plant). */
  smokeContainer: Container
  /** Container for the sparks (mount in front of the plant). */
  sparkContainer: Container
  /** Smoke tint, resolved from theme tokens by the caller. */
  smokeTint: number
  /** Spark tint, resolved from theme tokens by the caller. */
  sparkTint: number
  /** true → effect fully off (prefers-reduced-motion). Default false. */
  reducedMotion?: boolean
  seed?: number
}

interface PuffSlot {
  sprite: Sprite
  active: boolean
  ageMs: number
  lifetimeMs: number
}

interface SmokeSlot extends PuffSlot {
  vx: number
  vy: number
  baseScale: number
}

interface SparkSlot extends PuffSlot {
  x: number
  y: number
  vx: number
  vy: number
  twinklePhase: number
  twinkleFreq: number
}

const SMOKE_VARIANT_SEEDS = [0x7051, 0x7052, 0x7053] as const

interface SmokeCircle {
  cx: number
  cy: number
  r: number
}
interface SmokeGeometry {
  readonly size: number
  readonly circles: readonly SmokeCircle[]
}

/**
 * 2–3 overlapping-circle cloud blobs, baked once per module load (pure
 * geometry, no GPU resource) — same "describe once, bake per instance"
 * split `GardenEggController` uses for `SHARD_VARIANTS`.
 */
const SMOKE_VARIANT_GEOMETRIES: readonly SmokeGeometry[] =
  GROWTH_PUFF_SMOKE_VARIANT_SIZES.map((size, i) => {
    const rng = createSeededRandom(SMOKE_VARIANT_SEEDS[i % SMOKE_VARIANT_SEEDS.length]!)
    const circles: SmokeCircle[] = Array.from({ length: 3 }, () => ({
      cx: size / 2 + rng.range(-size * 0.16, size * 0.16),
      cy: size / 2 + rng.range(-size * 0.16, size * 0.16),
      r: size * rng.range(0.26, 0.38),
    }))
    return { size, circles }
  })

export class GardenGrowthPuffController {
  private readonly rng: SeededRandom
  private readonly smokeContainer: Container
  private readonly sparkContainer: Container
  private readonly reducedMotion: boolean
  private readonly smokeTextures: Texture[]
  private readonly sparkTexture: Texture
  private readonly smokePool: SmokeSlot[] = []
  private readonly sparkPool: SparkSlot[] = []
  private destroyed = false

  constructor(options: GardenGrowthPuffControllerOptions) {
    this.smokeContainer = options.smokeContainer
    this.sparkContainer = options.sparkContainer
    this.reducedMotion = options.reducedMotion ?? false
    this.rng = createSeededRandom(options.seed ?? GROWTH_PUFF_DEFAULT_SEED)

    this.smokeTextures = SMOKE_VARIANT_GEOMETRIES.map(buildSmokeTexture)
    this.sparkTexture = buildSparkTexture()

    for (let i = 0; i < GROWTH_PUFF_SMOKE_POOL_SIZE; i += 1) {
      const sprite = new Sprite(this.smokeTextures[i % this.smokeTextures.length]!)
      sprite.label = `growth-puff-smoke-${i}`
      sprite.anchor.set(0.5, 0.5)
      sprite.visible = false
      sprite.tint = options.smokeTint
      this.smokeContainer.addChild(sprite)
      this.smokePool.push({
        sprite,
        active: false,
        ageMs: 0,
        lifetimeMs: 1,
        vx: 0,
        vy: 0,
        baseScale: 1,
      })
    }
    for (let i = 0; i < GROWTH_PUFF_SPARK_POOL_SIZE; i += 1) {
      const sprite = new Sprite(this.sparkTexture)
      sprite.label = `growth-puff-spark-${i}`
      sprite.anchor.set(0.5, 0.5)
      sprite.visible = false
      sprite.tint = options.sparkTint
      this.sparkContainer.addChild(sprite)
      this.sparkPool.push({
        sprite,
        active: false,
        ageMs: 0,
        lifetimeMs: 1,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        twinklePhase: 0,
        twinkleFreq: 1,
      })
    }
  }

  spawn(x: number, y: number, intensity = 1): void {
    if (this.destroyed || this.reducedMotion) return
    const clamped = Math.min(1, Math.max(0, intensity))
    this.spawnSmoke(x, y, clamped)
    this.spawnSparks(x, y, clamped)
  }

  update(dtMs: number): void {
    if (this.destroyed || this.reducedMotion) return
    const dt = Math.min(100, Math.max(0, dtMs))
    const dtSec = dt / 1000
    this.tickPool(this.smokePool, dt, (slot, t) => {
      slot.sprite.x += slot.vx * dtSec
      slot.sprite.y += slot.vy * dtSec
      const scale = slot.baseScale * (1 + (GROWTH_PUFF_SMOKE_GROWTH_FACTOR - 1) * t)
      slot.sprite.scale.set(scale, scale)
      slot.sprite.alpha = GROWTH_PUFF_SMOKE_START_ALPHA * (1 - t)
    })
    this.tickPool(this.sparkPool, dt, (slot, t) => {
      slot.vy += GROWTH_PUFF_SPARK_GRAVITY * dtSec
      slot.x += slot.vx * dtSec
      slot.y += slot.vy * dtSec
      slot.sprite.position.set(slot.x, slot.y)
      const phase = slot.twinklePhase + (slot.ageMs / 1000) * slot.twinkleFreq * Math.PI * 2
      slot.sprite.alpha = (1 - t) * (0.5 + 0.5 * Math.sin(phase))
    })
  }

  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    for (const slot of this.smokePool) {
      if (slot.sprite.parent) slot.sprite.parent.removeChild(slot.sprite)
      slot.sprite.destroy()
    }
    this.smokePool.length = 0
    for (const slot of this.sparkPool) {
      if (slot.sprite.parent) slot.sprite.parent.removeChild(slot.sprite)
      slot.sprite.destroy()
    }
    this.sparkPool.length = 0
    for (const t of this.smokeTextures) t.destroy(true)
    this.sparkTexture.destroy(true)
  }

  private spawnSmoke(x: number, y: number, intensity: number): void {
    const count = this.scaledCount(GROWTH_PUFF_SMOKE_COUNT_RANGE, intensity)
    for (let i = 0; i < count; i += 1) {
      const slot = this.acquireSlot(this.smokePool)
      if (!slot) return
      const variantIdx = this.rng.rangeInt(0, this.smokeTextures.length - 1)
      slot.sprite.texture = this.smokeTextures[variantIdx]!
      const baseScale = this.rng.range(0.85, 1.15) * (0.7 + 0.3 * intensity)
      slot.baseScale = baseScale
      slot.sprite.scale.set(baseScale, baseScale)
      slot.sprite.rotation = this.rng.range(0, Math.PI * 2)
      slot.sprite.position.set(x + this.rng.range(-4, 4), y + this.rng.range(-2, 2))
      slot.vx = this.rng.range(...GROWTH_PUFF_SMOKE_DRIFT_VX_RANGE)
      slot.vy = this.rng.range(...GROWTH_PUFF_SMOKE_DRIFT_VY_RANGE)
      slot.ageMs = 0
      slot.lifetimeMs = GROWTH_PUFF_SMOKE_FADE_DURATION_MS
      slot.sprite.alpha = GROWTH_PUFF_SMOKE_START_ALPHA
      slot.sprite.visible = true
      slot.active = true
    }
  }

  private spawnSparks(x: number, y: number, intensity: number): void {
    const count = this.scaledCount(GROWTH_PUFF_SPARK_COUNT_RANGE, intensity)
    for (let i = 0; i < count; i += 1) {
      const slot = this.acquireSlot(this.sparkPool)
      if (!slot) return
      const angle = (this.rng.range(...GROWTH_PUFF_SPARK_ANGLE_RANGE_DEG) * Math.PI) / 180
      const speed =
        this.rng.range(...GROWTH_PUFF_SPARK_SPEED_RANGE) * (0.6 + 0.4 * intensity)
      slot.x = x
      slot.y = y
      slot.vx = Math.cos(angle) * speed
      slot.vy = Math.sin(angle) * speed
      slot.ageMs = 0
      slot.lifetimeMs = this.rng.range(...GROWTH_PUFF_SPARK_LIFETIME_RANGE_MS)
      slot.twinklePhase = this.rng.range(0, Math.PI * 2)
      slot.twinkleFreq = this.rng.range(...GROWTH_PUFF_SPARK_TWINKLE_FREQ_RANGE)
      const scale = this.rng.range(0.7, 1.1) * (0.7 + 0.3 * intensity)
      slot.sprite.scale.set(scale, scale)
      slot.sprite.position.set(x, y)
      slot.sprite.alpha = 1
      slot.sprite.visible = true
      slot.active = true
    }
  }

  /** `count × intensity`, floored at 1 particle per spawn call. */
  private scaledCount(range: readonly [number, number], intensity: number): number {
    return Math.max(1, Math.round(this.rng.rangeInt(...range) * intensity))
  }

  /** Free slot if available, else the one closest to natural expiry. */
  private acquireSlot<T extends PuffSlot>(pool: T[]): T | undefined {
    if (pool.length === 0) return undefined
    const free = pool.find((s) => !s.active)
    if (free) return free
    let oldest = pool[0]!
    let oldestRemaining = oldest.lifetimeMs - oldest.ageMs
    for (const s of pool) {
      const remaining = s.lifetimeMs - s.ageMs
      if (remaining < oldestRemaining) {
        oldest = s
        oldestRemaining = remaining
      }
    }
    return oldest
  }

  private tickPool<T extends PuffSlot>(
    pool: T[],
    dtMs: number,
    integrate: (slot: T, t: number) => void,
  ): void {
    for (const slot of pool) {
      if (!slot.active) continue
      slot.ageMs += dtMs
      if (slot.ageMs >= slot.lifetimeMs) {
        slot.active = false
        slot.sprite.visible = false
        continue
      }
      integrate(slot, slot.ageMs / slot.lifetimeMs)
    }
  }
}

function buildSmokeTexture(geometry: SmokeGeometry): Texture {
  const feather = geometry.size * 0.22
  return bakeAlphaTexture(geometry.size, (x, y) => {
    const px = x + 0.5
    const py = y + 0.5
    let best = 0
    for (const c of geometry.circles) {
      const d = Math.hypot(px - c.cx, py - c.cy) - c.r
      const a = d <= 0 ? 1 : Math.max(0, 1 - d / feather)
      if (a > best) best = a
    }
    return best
  })
}

/** Deterministic 4-point sparkle: 8 vertices alternating outer/inner radius. */
function buildSparkTexture(): Texture {
  const size = GROWTH_PUFF_SPARK_TEXTURE_SIZE
  const cx = size / 2
  const cy = size / 2
  const outerR = size / 2 - 0.5
  const innerR = outerR * 0.32
  const points: Array<[number, number]> = []
  for (let i = 0; i < 8; i += 1) {
    const r = i % 2 === 0 ? outerR : innerR
    const theta = (i / 8) * Math.PI * 2 - Math.PI / 2
    points.push([cx + Math.cos(theta) * r, cy + Math.sin(theta) * r])
  }
  return bakeAlphaTexture(size, (x, y) => (isInsideStar(x, y, points) ? 1 : 0))
}

function isInsideStar(
  x: number,
  y: number,
  points: ReadonlyArray<readonly [number, number]>,
): boolean {
  const px = x + 0.5
  const py = y + 0.5
  let inside = false
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const a = points[i]!
    const b = points[j]!
    if (
      a[1] > py !== b[1] > py &&
      px < ((b[0] - a[0]) * (py - a[1])) / (b[1] - a[1]) + a[0]
    ) {
      inside = !inside
    }
  }
  return inside
}

/**
 * Bake a plain-white alpha-mask texture: `alphaAt` returns per-pixel alpha
 * in [0, 1]; RGB is always white so `sprite.tint` fully controls color.
 * Falls back to a raw RGBA buffer when Canvas2D isn't available (node
 * vitest env) — same escape hatch `GardenEggController` uses.
 */
function bakeAlphaTexture(
  size: number,
  alphaAt: (x: number, y: number) => number,
): Texture {
  if (typeof document !== "undefined") {
    const canvas = document.createElement("canvas")
    canvas.width = size
    canvas.height = size
    // Guard: in vitest the stubbed canvas may lack getContext entirely —
    // fall through to the raw RGBA buffer when it is absent or returns null.
    const ctx = typeof canvas.getContext === "function" ? canvas.getContext("2d") : null
    if (ctx) {
      const imageData = ctx.createImageData(size, size)
      writeAlphaPixels(size, alphaAt, imageData.data)
      ctx.putImageData(imageData, 0, 0)
      try {
        return Texture.from(canvas)
      } catch {
        return new Texture({
          source: TextureSource.from({ resource: canvas, width: size, height: size }),
        })
      }
    }
  }
  const buf = new Uint8Array(size * size * 4)
  writeAlphaPixels(size, alphaAt, buf)
  return new Texture({
    source: TextureSource.from({ resource: buf, width: size, height: size }),
  })
}

function writeAlphaPixels(
  size: number,
  alphaAt: (x: number, y: number) => number,
  out: Uint8ClampedArray | Uint8Array,
): void {
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const a = Math.min(1, Math.max(0, alphaAt(x, y)))
      const i = (y * size + x) * 4
      out[i] = 255
      out[i + 1] = 255
      out[i + 2] = 255
      out[i + 3] = Math.round(a * 255)
    }
  }
}
