/**
 * Garden egg controller (FU-R).
 *
 * Pooled falling-egg + shell-shatter + yolk-splat system driven by bird
 * drops. Three independent object pools (egg / shell / yolk), each on
 * its own Pixi layer so the host can depth-order the effect:
 *
 *   stageEggs     — falling egg sprites
 *   stageShatter  — shell fragments in flight
 *   stageYolk     — yolk splat + 1-2 mini dots
 *
 * Birds invoke `spawn(birdX, birdY, birdWidthPx)` — the third param is
 * the dropping bird's rendered width (logical px), so each egg's size is
 * coupled to the specific bird that dropped it
 * (`EGG_TO_BIRD_WIDTH_FRACTION` × bird width) instead of a fixed
 * constant. The controller routes the rest: pick the closest plant anchor
 * (when available) to derive the `impactY` line, integrate gravity,
 * shatter on contact, fade the yolk.
 *
 * Determinism: all randomness flows through the injected `SeededRandom`
 * so the same seed always produces the same shatter.
 */

import { Container, Sprite, type Texture } from "pixi.js"

import {
  EGG_TO_BIRD_WIDTH_FRACTION,
  EGG_FALLBACK_BIRD_WIDTH_PX,
  EGG_LEGACY_REFERENCE_WIDTH_PX,
  ATMOSPHERE_HEIGHT,
} from "./garden-atmosphere.constants"
import {
  EGGS_ENABLED,
  EGG_GRAVITY,
  EGG_IMPACT_Y_FRACTION,
  EGG_POOL_SIZE,
  EGG_SHATTER_POOL_SIZE,
  EGG_SHATTER_PIECE_COUNT_RANGE,
  EGG_SHELL_FADE_DURATION_RANGE,
  EGG_TERMINAL_VEL,
  EGG_YOLK_FADE_DURATION_RANGE,
  EGG_YOLK_POOL_SIZE,
  PIECE_GRAVITY,
} from "./garden-atmosphere.constants"
import {
  buildEggTexture,
  buildMiniYolkTexture,
  buildShardTexture,
  buildYolkTexture,
  EGG_BAKE_WIDTH,
  SHARD_BAKE_OVERSAMPLE,
  SHARD_VARIANTS,
  YOLK_BAKE_OVERSAMPLE,
  YOLK_TEXTURE_SEED,
} from "./GardenEggTextures"
import { createSeededRandom, type SeededRandom } from "./seededRandom"

export interface GardenEggControllerOptions {
  eggContainer: Container
  shatterContainer: Container
  yolkContainer: Container
  /** Plant anchor positions (logical px). Empty → fall-line default. */
  flowerAnchors?: readonly { x: number; y: number }[]
  seed?: number
  /** Enable egg spawning for this instance. Defaults to EGGS_ENABLED constant.
   *  Tests can pass `true` here to enable egg mechanics; production uses the
   *  global constant. */
  enableEggs?: boolean
}

export interface GardenEggStats {
  activeEggs: number
  activeShatters: number
  activeYolks: number
}

interface EggSlot {
  sprite: Sprite
  active: boolean
  x: number
  y: number
  vy: number
  impactY: number
  /** Shard/yolk size multiplier for THIS specific egg (set per-spawn from
   *  the dropping bird's width). */
  scaleFactor: number
}

interface ShellSlot {
  sprite: Sprite
  active: boolean
  landed: boolean
  fadeSec: number
  fadeDuration: number
  groundY: number
  vx: number
  vy: number
  vRot: number
}

interface YolkSlot {
  sprite: Sprite
  active: boolean
  fadeSec: number
  fadeDuration: number
  isMini: boolean
}

/**
 * FU-V (SHARD-V): per-piece fade-duration jitter (±15 %) and per-piece
 * size-variance range (0.7× – 1.3×). Both sampled at shatter time so
 * different pieces vanish at different times and land at different
 * sizes — the brief's "unterschiedliche grösse beim zerbrechen,
 * zerfallsmuster".
 */
const SHARD_FADE_DURATION_JITTER: readonly [number, number] = [0.85, 1.15]
const SHARD_SCALE_RANGE: readonly [number, number] = [0.7, 1.3]

export class GardenEggController {
  private readonly rng: SeededRandom
  private readonly eggContainer: Container
  private readonly shatterContainer: Container
  private readonly yolkContainer: Container
  private readonly flowerAnchors: readonly { x: number; y: number }[]
  private readonly enableEggs: boolean
  private readonly eggPool: EggSlot[] = []
  private readonly shatterPool: ShellSlot[] = []
  private readonly yolkPool: YolkSlot[] = []
  private readonly shardTextures: Texture[]
  private readonly eggTexture: Texture
  private readonly yolkTexture: Texture
  private readonly miniYolkTextures: Texture[]
  private destroyed = false

  constructor(options: GardenEggControllerOptions) {
    this.eggContainer = options.eggContainer
    this.shatterContainer = options.shatterContainer
    this.yolkContainer = options.yolkContainer
    this.flowerAnchors = options.flowerAnchors ?? []
    this.enableEggs = options.enableEggs ?? EGGS_ENABLED
    this.rng = createSeededRandom(options.seed ?? 0xe995)

    const eggTexture = buildEggTexture()
    const shardTextures: Texture[] = SHARD_VARIANTS.map(buildShardTexture)
    this.shardTextures = shardTextures
    const yolkTexture = buildYolkTexture()
    const miniYolkTextures = Array.from(
      { length: EGG_YOLK_POOL_SIZE - 1 },
      (_, i) => buildMiniYolkTexture(YOLK_TEXTURE_SEED + i),
    )
    this.eggTexture = eggTexture
    this.yolkTexture = yolkTexture
    this.miniYolkTextures = miniYolkTextures

    for (let i = 0; i < EGG_POOL_SIZE; i += 1) {
      const sprite = new Sprite(eggTexture)
      sprite.label = `egg-${i}`
      sprite.anchor.set(0.5, 0.5)
      sprite.visible = false
      this.eggContainer.addChild(sprite)
      this.eggPool.push({
        sprite,
        active: false,
        x: 0,
        y: 0,
        vy: 0,
        impactY: 0,
        scaleFactor: 1,
      })
    }
    for (let i = 0; i < EGG_SHATTER_POOL_SIZE; i += 1) {
      const tex = shardTextures[i % shardTextures.length]!
      const sprite = new Sprite(tex)
      sprite.label = `shell-${i}`
      sprite.anchor.set(0.5, 0.5)
      sprite.visible = false
      this.shatterContainer.addChild(sprite)
      this.shatterPool.push({
        sprite,
        active: false,
        landed: false,
        fadeSec: 0,
        fadeDuration: 1,
        groundY: 0,
        vx: 0,
        vy: 0,
        vRot: 0,
      })
    }
    for (let i = 0; i < EGG_YOLK_POOL_SIZE; i += 1) {
      const tex = i === 0 ? yolkTexture : miniYolkTextures[i - 1]!
      const sprite = new Sprite(tex)
      sprite.label = `yolk-${i}`
      sprite.anchor.set(0.5, 0.5)
      sprite.visible = false
      this.yolkContainer.addChild(sprite)
      this.yolkPool.push({
        sprite,
        active: false,
        fadeSec: 0,
        fadeDuration: 1,
        isMini: i !== 0,
      })
    }
  }

  spawn(
    birdX: number,
    birdY: number,
    birdWidthPx: number = EGG_FALLBACK_BIRD_WIDTH_PX,
  ): void {
    if (this.destroyed) return
    if (!this.enableEggs) return
    const slot = this.eggPool.find((s) => !s.active)
    if (!slot) return
    const impactY = this.resolveImpactY(birdX)
    const eggWidthLogical = birdWidthPx * EGG_TO_BIRD_WIDTH_FRACTION
    slot.x = birdX
    slot.y = birdY
    slot.vy = 0
    slot.impactY = impactY
    slot.scaleFactor = eggWidthLogical / EGG_LEGACY_REFERENCE_WIDTH_PX
    slot.sprite.position.set(birdX, birdY)
    slot.sprite.scale.set(eggWidthLogical / EGG_BAKE_WIDTH)
    slot.sprite.alpha = 1
    slot.sprite.visible = true
    slot.active = true
  }

  update(dtMs: number): void {
    if (this.destroyed) return
    const dt = Math.min(0.1, Math.max(0, dtMs / 1000))
    // Gravity + velocity live in the "per-frame at 60 fps" frame of
    // reference (AGY spec: EGG_GRAVITY = 0.38 px/frame²). Convert
    // elapsed seconds to frames so the numbers land on the same
    // physics scale as the rest of the atmosphere.
    const frames = dt * 60
    for (const egg of this.eggPool) {
      if (!egg.active) continue
      egg.vy = Math.min(egg.vy + EGG_GRAVITY * frames, EGG_TERMINAL_VEL)
      egg.y += egg.vy * frames
      egg.sprite.y = egg.y
      if (egg.y >= egg.impactY) {
        this.triggerShatter(egg.x, egg.y, egg.impactY, egg.scaleFactor)
        this.releaseEgg(egg)
      }
    }
    for (const piece of this.shatterPool) {
      if (!piece.active) continue
      if (!piece.landed) {
        piece.vy = Math.min(piece.vy + PIECE_GRAVITY * frames, EGG_TERMINAL_VEL)
        piece.sprite.x += piece.vx * frames
        piece.sprite.y += piece.vy * frames
        piece.sprite.rotation += piece.vRot * frames
        if (piece.sprite.y >= piece.groundY) {
          piece.sprite.y = piece.groundY
          piece.landed = true
        }
        continue
      }
      piece.fadeSec += dt
      const t = 1 - piece.fadeSec / piece.fadeDuration
      // FU-V (DECAY-V): ease-out fade (alpha = (clamp(t, 0, 1))²) so
      // shells linger a bit at full opacity then drop off — combined
      // with the per-piece ±15 % jitter above, different shards within
      // the same shatter event vanish at slightly different times.
      // Clamp-then-square (not square-then-clamp) is required so that
      // alpha actually reaches 0 once fadeSec ≥ fadeDuration and the
      // recycle branch below fires.
      const alpha = Math.max(0, t) ** 2
      piece.sprite.alpha = alpha
      if (alpha <= 0) {
        this.releaseShatter(piece)
      }
    }
    for (const yolk of this.yolkPool) {
      if (!yolk.active) continue
      yolk.fadeSec += dt
      const t = 1 - yolk.fadeSec / yolk.fadeDuration
      yolk.sprite.alpha = Math.max(0, t)
      if (t <= 0) {
        this.releaseYolk(yolk)
      }
    }
  }

  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    for (const egg of this.eggPool) {
      if (egg.sprite.parent) egg.sprite.parent.removeChild(egg.sprite)
      egg.sprite.destroy()
    }
    this.eggPool.length = 0
    for (const piece of this.shatterPool) {
      if (piece.sprite.parent) piece.sprite.parent.removeChild(piece.sprite)
      piece.sprite.destroy()
    }
    this.shatterPool.length = 0
    for (const yolk of this.yolkPool) {
      if (yolk.sprite.parent) yolk.sprite.parent.removeChild(yolk.sprite)
      yolk.sprite.destroy()
    }
    this.yolkPool.length = 0
    for (const t of this.shardTextures) t.destroy(true)
    this.eggTexture.destroy(true)
    this.yolkTexture.destroy(true)
    for (const t of this.miniYolkTextures) t.destroy(true)
  }

  getStats(): GardenEggStats {
    let eggs = 0
    let shatters = 0
    let yolks = 0
    for (const s of this.eggPool) if (s.active) eggs += 1
    for (const s of this.shatterPool) if (s.active) shatters += 1
    for (const s of this.yolkPool) if (s.active) yolks += 1
    return { activeEggs: eggs, activeShatters: shatters, activeYolks: yolks }
  }

  private resolveImpactY(birdX: number): number {
    if (this.flowerAnchors.length === 0) {
      return ATMOSPHERE_HEIGHT * EGG_IMPACT_Y_FRACTION
    }
    let best = this.flowerAnchors[0]!
    let bestDx = Math.abs(best.x - birdX)
    for (let i = 1; i < this.flowerAnchors.length; i += 1) {
      const a = this.flowerAnchors[i]!
      const dx = Math.abs(a.x - birdX)
      if (dx < bestDx) {
        best = a
        bestDx = dx
      }
    }
    return best.y
  }

  private triggerShatter(
    x: number,
    y: number,
    impactY: number,
    scaleFactor: number,
  ): void {
    const count = this.rng.rangeInt(
      EGG_SHATTER_PIECE_COUNT_RANGE[0],
      EGG_SHATTER_PIECE_COUNT_RANGE[1],
    )
    for (let i = 0; i < count; i += 1) {
      const slot = this.shatterPool.find((s) => !s.active)
      if (!slot) return
      slot.vx = this.rng.range(-1.5, 1.5)
      slot.vy = this.rng.range(-3, -1)
      slot.vRot = this.rng.range(-0.15, 0.15)
      slot.landed = false
      slot.fadeSec = 0
      // FU-V (SHARD-V): per-piece ±15 % fade-duration jitter so shards
      // vanish at slightly different times (some pieces persist up to
      // ~1.5 s longer than others — staggered decay).
      slot.fadeDuration =
        this.rng.range(
          EGG_SHELL_FADE_DURATION_RANGE[0],
          EGG_SHELL_FADE_DURATION_RANGE[1],
        ) *
        this.rng.range(
          SHARD_FADE_DURATION_JITTER[0],
          SHARD_FADE_DURATION_JITTER[1],
        )
      slot.groundY = impactY + this.rng.range(0, 3)
      // FU-V (SHARD-V): each piece draws a random shard variant so the
      // shatter looks like a mix of distinct zig-zag fragments rather
      // than 32 copies of the same polygon.
      const variantIdx = this.rng.rangeInt(0, SHARD_VARIANTS.length - 1)
      slot.sprite.texture = this.shardTextures[variantIdx]!
      slot.sprite.position.set(x, y)
      slot.sprite.rotation = 0
      slot.sprite.alpha = 1
      slot.sprite.visible = true
      // FU-V (SHARD-V): widen per-piece scale to ±30 % (was [0.7, 1.0])
      // so fragments visibly differ in size. FU-EGGPROP: additionally
      // coupled to the dropping bird via `scaleFactor / SHARD_BAKE_OVERSAMPLE`
      // so a smaller (bird-coupled) egg produces proportionally smaller
      // debris. Two independent `rng.range` draws keep the old x/y jitter
      // behaviour (slightly non-square pieces).
      const shardScaleX =
        (this.rng.range(SHARD_SCALE_RANGE[0], SHARD_SCALE_RANGE[1]) * scaleFactor) /
        SHARD_BAKE_OVERSAMPLE
      const shardScaleY =
        (this.rng.range(SHARD_SCALE_RANGE[0], SHARD_SCALE_RANGE[1]) * scaleFactor) /
        SHARD_BAKE_OVERSAMPLE
      slot.sprite.scale.set(shardScaleX, shardScaleY)
      slot.active = true
    }
    const main = this.yolkPool.find((s) => !s.active && !s.isMini)
    if (main) {
      main.fadeSec = 0
      main.fadeDuration = this.rng.range(
        EGG_YOLK_FADE_DURATION_RANGE[0],
        EGG_YOLK_FADE_DURATION_RANGE[1],
      )
      main.sprite.position.set(x, y + 1)
      main.sprite.alpha = 0.9
      const yolkScale = scaleFactor / YOLK_BAKE_OVERSAMPLE
      main.sprite.scale.set(yolkScale, yolkScale)
      main.sprite.visible = true
      main.active = true
    }
    let placed = 0
    for (const yolk of this.yolkPool) {
      if (placed >= 2) break
      if (yolk.active || !yolk.isMini) continue
      yolk.fadeSec = 0
      yolk.fadeDuration = this.rng.range(0.4, 0.8)
      yolk.sprite.position.set(
        x + this.rng.range(-2, 2),
        y + this.rng.range(0, 2),
      )
      yolk.sprite.alpha = 0.85
      yolk.sprite.scale.set(
        (this.rng.range(0.6, 0.9) * scaleFactor) / YOLK_BAKE_OVERSAMPLE,
        (this.rng.range(0.6, 0.9) * scaleFactor) / YOLK_BAKE_OVERSAMPLE,
      )
      yolk.sprite.visible = true
      yolk.active = true
      placed += 1
    }
  }

  private releaseEgg(slot: EggSlot): void {
    slot.active = false
    slot.sprite.visible = false
  }

  private releaseShatter(slot: ShellSlot): void {
    slot.active = false
    slot.sprite.visible = false
  }

  private releaseYolk(slot: YolkSlot): void {
    slot.active = false
    slot.sprite.visible = false
  }
}
