/**
 * Garden rabbit controller.
 *
 * Owns a fixed pool of Pixi Sprite rabbits mounted on the ground
 * (`grass`) layer — same architectural shape as `GardenBirdController`
 * (pool-based, seeded-deterministic, quality-gated, safe-zone rejection
 * sampling, idempotent destroy), but as a ground hopper instead of a
 * sky flier.
 *
 * Sighting cadence (owner: sparse, occasional — "1–2 Hasen"):
 *   first sighting 4–9 s after bind, then every 18–35 s. Much rarer
 *   than birds' 2.5–6 s / 6–12 s bands so rabbits read as rare meadow
 *   guests rather than a constant flock.
 *
 * Reduced-motion (deliberate DIFFERENCE from birds):
 *   birds empty their pool; rabbits spawn exactly ONE statically
 *   visible sit rabbit ("statisch-sichtbar") and never animate it.
 */

import { Container, Sprite, Texture } from "pixi.js"

import type { GardenPalette } from "../gardenPalette"
import type { GardenRenderQuality } from "../../garden-pixi.types"
import { ATMOSPHERE_HEIGHT, ATMOSPHERE_WIDTH } from "./garden-atmosphere.constants"
import {
  type BirdSafeZone,
} from "./GardenBirdController"
import {
  buildRabbitHopTexture,
  buildRabbitSitTexture,
  RABBIT_DISPLAY_SCALE,
} from "./GardenRabbitTextures"
import { createSeededRandom, type SeededRandom } from "./seededRandom"

/** Sparse pool — "1–2 Hasen", never a crowd. */
export const RABBIT_COUNTS: Record<GardenRenderQuality, number> = {
  high: 2,
  medium: 1,
  low: 1,
  static: 0,
}

/**
 * Ground Y band as a fraction of ATMOSPHERE_HEIGHT.
 * Deliberately just below the near-tree trunk floor (~0.748 —
 * `buildNearTreesLayer` procedural trunks start at 0.6×H and extend
 * 160px, and near-trees are a full-opacity occlusion layer ABOVE
 * grass in LAYER_LABELS). Sitting in [0.75, 0.79] keeps rabbits in
 * the open grass strip between that trunk floor and the soil-plot
 * ground line (0.80), while still hugging the fence's bottom edge
 * (fenceBottomY ≈ 0.76) so occasional picket-edge occlusion remains.
 * Critical for reducedMotion: that branch places ONE fixed sit rabbit
 * for the whole game — a spawn inside the tree-occlusion zone would
 * stay fully invisible for the entire sighting.
 */
export const RABBIT_Y_BAND: readonly [number, number] = [0.75, 0.79]

/** First-sighting delay (ms). Longer than birds' 2.5–6 s band. */
export const RABBIT_FIRST_SPAWN_RANGE_MS: readonly [number, number] = [
  4_000, 9_000,
]

/** Repeat sighting cadence (ms). Longer than birds' 6–12 s band. */
export const RABBIT_SPAWN_INTERVAL_RANGE_MS: readonly [number, number] = [
  18_000, 35_000,
]

const RABBIT_HOP_COUNT_RANGE: readonly [number, number] = [3, 7]
const RABBIT_HOP_DURATION_RANGE_MS: readonly [number, number] = [250, 450]
const RABBIT_HOP_HEIGHT_RANGE: readonly [number, number] = [15, 30]
const RABBIT_HOP_DISTANCE_RANGE: readonly [number, number] = [40, 90]
const RABBIT_SIT_PAUSE_RANGE_MS: readonly [number, number] = [400, 1_200]
const RABBIT_SPAWN_RETRY_LIMIT = 8
const RABBIT_DIRECTION_REVERSE_CHANCE = 0.3

type RabbitPhase = "sitting" | "hopping"

interface RabbitSlot {
  sprite: Sprite
  active: boolean
  state: RabbitPhase
  /** Travelling direction (-1 = left, +1 = right). */
  direction: 1 | -1
  /** Ground Y (logical px) — hop arcs bump sprite.y above this. */
  baseY: number
  /** Hops remaining in this sighting before retire. */
  hopsRemaining: number
  /** ms spent in the current sitting pause / hop. */
  phaseElapsedMs: number
  /** Target duration of the current phase (ms). */
  phaseDurationMs: number
  /** Hop start X (logical px). */
  hopFromX: number
  /** Hop end X (logical px). */
  hopToX: number
  /** Parabolic hop height (logical px). */
  hopHeight: number
}

export interface GardenRabbitControllerOptions {
  seed?: number
  quality: GardenRenderQuality
  reducedMotion?: boolean
  /** Mount point — aggregator passes `grass`. */
  groundLayer: Container
  palette: GardenPalette
  /**
   * Reuse the bird controller's exported rect type — generic safe-zone
   * rectangles (team plots etc.). Do not invent a RabbitSafeZone alias.
   */
  safeZones?: readonly BirdSafeZone[]
  /** Test override hook — tighten to make assertions deterministic. */
  spawnIntervalRangeMs?: readonly [number, number]
  /** Test override hook — first-sighting delay band. */
  firstSpawnRangeMs?: readonly [number, number]
}

export class GardenRabbitController {
  private readonly rng: SeededRandom
  private readonly quality: GardenRenderQuality
  private readonly reducedMotion: boolean
  private readonly groundLayer: Container
  private readonly pool: RabbitSlot[] = []
  private readonly spawnIntervalRangeMs: readonly [number, number]
  private readonly firstSpawnRangeMs: readonly [number, number]
  private readonly safeZones: readonly BirdSafeZone[]
  private readonly sitTexture: Texture
  private readonly hopTexture: Texture
  private nextSpawnAtMs = 0
  private elapsedMs = 0
  private destroyed = false

  constructor(options: GardenRabbitControllerOptions) {
    if (!options.groundLayer) {
      throw new Error("GardenRabbitController requires groundLayer")
    }
    this.quality = options.quality
    this.reducedMotion = options.reducedMotion ?? false
    this.groundLayer = options.groundLayer
    this.safeZones = options.safeZones ?? []
    this.spawnIntervalRangeMs =
      options.spawnIntervalRangeMs ?? RABBIT_SPAWN_INTERVAL_RANGE_MS
    this.firstSpawnRangeMs =
      options.firstSpawnRangeMs ?? RABBIT_FIRST_SPAWN_RANGE_MS
    this.rng = createSeededRandom(options.seed ?? 0xc0ffee)

    // Bake once per controller instance (no cross-controller cache —
    // exactly one GardenRabbitController per atmosphere bind).
    this.sitTexture = buildRabbitSitTexture(options.palette)
    this.hopTexture = buildRabbitHopTexture(options.palette)

    // reducedMotion: "statisch-sichtbar" — exactly ONE sit rabbit, no
    // animation. Quality-gated pool sizes are ignored in this branch.
    if (this.reducedMotion) {
      this.nextSpawnAtMs = Number.POSITIVE_INFINITY
      const slot = this.makeSlot(0, this.sitTexture)
      const spot = this.pickSafeDestination() ?? {
        x: ATMOSPHERE_WIDTH * 0.5,
        y: ATMOSPHERE_HEIGHT * ((RABBIT_Y_BAND[0] + RABBIT_Y_BAND[1]) / 2),
      }
      slot.sprite.position.set(spot.x, spot.y)
      slot.sprite.visible = true
      slot.active = true
      slot.state = "sitting"
      slot.baseY = spot.y
      this.pool.push(slot)
      return
    }

    const poolSize = RABBIT_COUNTS[this.quality]
    if (poolSize === 0) {
      this.nextSpawnAtMs = Number.POSITIVE_INFINITY
      return
    }

    for (let i = 0; i < poolSize; i += 1) {
      this.pool.push(this.makeSlot(i, this.sitTexture))
    }

    // Stagger the first sighting so we don't dump a rabbit at t=0.
    // Uses the dedicated first-spawn band (4–9 s) — longer than birds'
    // 2.5–6 s so rabbits read as rare meadow guests.
    this.nextSpawnAtMs = this.rng.rangeInt(
      this.firstSpawnRangeMs[0],
      this.firstSpawnRangeMs[1],
    )
  }

  private makeSlot(index: number, texture: Texture): RabbitSlot {
    const sprite = new Sprite(texture)
    sprite.label = `rabbit-${index}`
    sprite.anchor.set(0.5, 0.85)
    sprite.visible = false
    sprite.scale.set(RABBIT_DISPLAY_SCALE)
    this.groundLayer.addChild(sprite)
    return {
      sprite,
      active: false,
      state: "sitting",
      direction: 1,
      baseY: 0,
      hopsRemaining: 0,
      phaseElapsedMs: 0,
      phaseDurationMs: 0,
      hopFromX: 0,
      hopToX: 0,
      hopHeight: 0,
    }
  }

  /** Current pool size (== configured maximum rabbits). */
  getRabbitCount(): number {
    return this.pool.length
  }

  /** Active (currently sighted) rabbit count. */
  getActiveRabbitCount(): number {
    let count = 0
    for (const slot of this.pool) {
      if (slot.active) count += 1
    }
    return count
  }

  update(deltaMs: number): void {
    if (this.destroyed || this.reducedMotion) return
    const clamped = Math.min(50, Math.max(0, deltaMs))
    this.elapsedMs += clamped

    if (this.elapsedMs >= this.nextSpawnAtMs) {
      this.trySpawn()
      this.nextSpawnAtMs =
        this.elapsedMs +
        this.rng.rangeInt(
          this.spawnIntervalRangeMs[0],
          this.spawnIntervalRangeMs[1],
        )
    }

    for (const slot of this.pool) {
      if (!slot.active) continue
      this.advanceSlot(slot, clamped)
    }
  }

  private advanceSlot(slot: RabbitSlot, deltaMs: number): void {
    slot.phaseElapsedMs += deltaMs
    if (slot.state === "sitting") {
      if (slot.phaseElapsedMs >= slot.phaseDurationMs) {
        if (slot.hopsRemaining <= 0) {
          this.retire(slot)
          return
        }
        this.beginHop(slot)
      }
      return
    }

    // hopping
    const t = Math.min(1, slot.phaseElapsedMs / Math.max(1, slot.phaseDurationMs))
    slot.sprite.x = slot.hopFromX + (slot.hopToX - slot.hopFromX) * t
    // Sine-arc Y bump: peaks at t=0.5, returns to baseY at t=0/1.
    slot.sprite.y = slot.baseY - Math.sin(t * Math.PI) * slot.hopHeight
    if (t >= 1) {
      slot.hopsRemaining -= 1
      slot.sprite.x = slot.hopToX
      slot.sprite.y = slot.baseY
      if (slot.hopsRemaining <= 0) {
        this.retire(slot)
        return
      }
      // Occasional (~30%) direction reversal between hops.
      if (this.rng.next() < RABBIT_DIRECTION_REVERSE_CHANCE) {
        slot.direction = slot.direction === 1 ? -1 : 1
      }
      this.beginSit(slot)
    }
  }

  private beginSit(slot: RabbitSlot): void {
    slot.state = "sitting"
    slot.sprite.texture = this.sitTexture
    slot.phaseElapsedMs = 0
    slot.phaseDurationMs = this.rng.rangeInt(
      RABBIT_SIT_PAUSE_RANGE_MS[0],
      RABBIT_SIT_PAUSE_RANGE_MS[1],
    )
  }

  private beginHop(slot: RabbitSlot): void {
    slot.state = "hopping"
    slot.sprite.texture = this.hopTexture
    slot.phaseElapsedMs = 0
    slot.phaseDurationMs = this.rng.rangeInt(
      RABBIT_HOP_DURATION_RANGE_MS[0],
      RABBIT_HOP_DURATION_RANGE_MS[1],
    )
    slot.hopHeight = this.rng.range(
      RABBIT_HOP_HEIGHT_RANGE[0],
      RABBIT_HOP_HEIGHT_RANGE[1],
    )
    const dist = this.rng.range(
      RABBIT_HOP_DISTANCE_RANGE[0],
      RABBIT_HOP_DISTANCE_RANGE[1],
    )
    slot.hopFromX = slot.sprite.x
    let toX = slot.hopFromX + slot.direction * dist
    // Soft clamp so a long hop chain doesn't leave the canvas.
    const margin = 40
    if (toX < margin) {
      toX = margin
      slot.direction = 1
    } else if (toX > ATMOSPHERE_WIDTH - margin) {
      toX = ATMOSPHERE_WIDTH - margin
      slot.direction = -1
    }
    slot.hopToX = toX
    const scale = RABBIT_DISPLAY_SCALE
    slot.sprite.scale.set(
      slot.direction === -1 ? -scale : scale,
      scale,
    )
  }

  private retire(slot: RabbitSlot): void {
    slot.active = false
    slot.sprite.visible = false
    slot.hopsRemaining = 0
    slot.state = "sitting"
    slot.sprite.texture = this.sitTexture
  }

  private trySpawn(): void {
    const free = this.pool.find((s) => !s.active)
    if (!free) return
    const spot = this.pickSafeDestination()
    if (!spot) return
    const dir: 1 | -1 = this.rng.next() < 0.5 ? 1 : -1
    free.baseY = spot.y
    free.sprite.position.set(spot.x, spot.y)
    free.direction = dir
    free.hopsRemaining = this.rng.rangeInt(
      RABBIT_HOP_COUNT_RANGE[0],
      RABBIT_HOP_COUNT_RANGE[1],
    )
    const scale = RABBIT_DISPLAY_SCALE
    free.sprite.scale.set(dir === -1 ? -scale : scale, scale)
    free.sprite.texture = this.sitTexture
    free.sprite.visible = true
    free.active = true
    this.beginSit(free)
  }

  private pickSafeDestination(): { x: number; y: number } | null {
    const yMin = ATMOSPHERE_HEIGHT * RABBIT_Y_BAND[0]
    const yMax = ATMOSPHERE_HEIGHT * RABBIT_Y_BAND[1]

    const isInSafeZone = (x: number, y: number): boolean => {
      for (const zone of this.safeZones) {
        if (
          x >= zone.x &&
          x <= zone.x + zone.width &&
          y >= zone.y &&
          y <= zone.y + zone.height
        ) {
          return true
        }
      }
      return false
    }

    for (let attempt = 0; attempt < RABBIT_SPAWN_RETRY_LIMIT; attempt += 1) {
      const x = this.rng.range(40, ATMOSPHERE_WIDTH - 40)
      const y = this.rng.range(yMin, yMax)
      if (!isInSafeZone(x, y)) return { x, y }
    }
    return null
  }

  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    for (const slot of this.pool) {
      if (slot.sprite.parent) {
        slot.sprite.parent.removeChild(slot.sprite)
      }
      slot.sprite.destroy()
    }
    this.pool.length = 0
  }
}
