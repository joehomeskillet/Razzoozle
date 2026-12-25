/**
 * Garden rabbit controller.
 *
 * Owns a fixed pool of Pixi Sprite rabbits mounted on the ground
 * (`grass`) layer — same architectural shape as `GardenBirdController`
 * (pool-based, seeded-deterministic, quality-gated, safe-zone rejection
 * sampling, idempotent destroy), but as a ground hopper instead of a
 * sky flier.
 *
 * Permanent residents (owner: "es sollen 3 hasen ständig rumhüpfen"):
 *   three rabbits are placed once at bind and stay visible for the whole
 *   game — no sighting cadence, no despawn timers, no retiring. They
 *   loop forever between short sit pauses and hops, occasionally
 *   reversing direction; at the field edge or a safe zone they turn
 *   around instead of leaving the canvas.
 *
 * Always in FRONT of the fence (owner: "hasen immer vor dem zaun"):
 *   the aggregator mounts this controller on the `weather` layer, which
 *   sits AFTER `layer-fence` (and the tree layers) in LAYER_LABELS — so
 *   rabbits are never occluded by pickets or trunks. Their ground band
 *   is derived from the actual fence baseline (`FENCE_BOTTOM_Y_RATIO`)
 *   so they hop on the front meadow strip below the fence line.
 *
 * Reduced-motion (deliberate DIFFERENCE from birds):
 *   birds empty their pool; rabbits keep the same three residents
 *   statically visible ("statisch-sichtbar") and never animate them.
 */

import { Container, Sprite, Texture } from "pixi.js"

import type { GardenPalette } from "../gardenPalette"
import type { GardenRenderQuality } from "../../garden-pixi.types"
import { FENCE_BOTTOM_Y_RATIO } from "../gardenLayers"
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

/**
 * Permanent-resident pool — three rabbits on every animated tier so the
 * garden reads the same on weaker devices. `static` quality never binds
 * the atmosphere (the DOM fallback renders instead), so it stays 0.
 */
export const RABBIT_COUNTS: Record<GardenRenderQuality, number> = {
  high: 3,
  medium: 3,
  low: 3,
  static: 0,
}

/**
 * Ground Y band as a fraction of ATMOSPHERE_HEIGHT — the front meadow
 * strip BELOW the fence baseline (owner: "hasen immer vor dem zaun").
 * Derived from the actual fence position (`FENCE_BOTTOM_Y_RATIO`, the
 * bottom of the picket band in `buildFenceLayer`) instead of a guessed
 * number: the band starts just under the fence line and ends at the
 * soil-plot ground line (PLOT_GROUND_Y_RATIO = 0.80), so rabbits read
 * as sitting on the open lawn in front of the fence, never inside the
 * forest band behind it. Team plots / HUD stay excluded via safeZones.
 */
export const RABBIT_Y_BAND: readonly [number, number] = [
  FENCE_BOTTOM_Y_RATIO + 0.01,
  FENCE_BOTTOM_Y_RATIO + 0.04,
]

const RABBIT_HOP_DURATION_RANGE_MS: readonly [number, number] = [250, 450]
const RABBIT_HOP_HEIGHT_RANGE: readonly [number, number] = [15, 30]
const RABBIT_HOP_DISTANCE_RANGE: readonly [number, number] = [40, 90]
const RABBIT_SIT_PAUSE_RANGE_MS: readonly [number, number] = [400, 1_200]
const RABBIT_SPAWN_RETRY_LIMIT = 8
const RABBIT_DIRECTION_REVERSE_CHANCE = 0.3
/** Horizontal keep-in margin (logical px) — hops never target beyond it. */
const RABBIT_FIELD_MARGIN = 40

type RabbitPhase = "sitting" | "hopping"

interface RabbitSlot {
  sprite: Sprite
  state: RabbitPhase
  /** Travelling direction (-1 = left, +1 = right). */
  direction: 1 | -1
  /** Ground Y (logical px) — hop arcs bump sprite.y above this. */
  baseY: number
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
  /**
   * Mount point — aggregator passes `weather` (`layer-weather`), which
   * renders AFTER `layer-fence` so rabbits always sit in front of the
   * fence ("hasen immer vor dem zaun").
   */
  groundLayer: Container
  palette: GardenPalette
  /**
   * Reuse the bird controller's exported rect type — generic safe-zone
   * rectangles (team plots etc.). Do not invent a RabbitSafeZone alias.
   */
  safeZones?: readonly BirdSafeZone[]
}

export class GardenRabbitController {
  private readonly rng: SeededRandom
  private readonly quality: GardenRenderQuality
  private readonly reducedMotion: boolean
  private readonly groundLayer: Container
  private readonly pool: RabbitSlot[] = []
  private readonly safeZones: readonly BirdSafeZone[]
  private readonly sitTexture: Texture
  private readonly hopTexture: Texture
  private destroyed = false

  constructor(options: GardenRabbitControllerOptions) {
    if (!options.groundLayer) {
      throw new Error("GardenRabbitController requires groundLayer")
    }
    this.quality = options.quality
    this.reducedMotion = options.reducedMotion ?? false
    this.groundLayer = options.groundLayer
    this.safeZones = options.safeZones ?? []
    this.rng = createSeededRandom(options.seed ?? 0xc0ffee)

    // Bake once per controller instance (no cross-controller cache —
    // exactly one GardenRabbitController per atmosphere bind).
    this.sitTexture = buildRabbitSitTexture(options.palette)
    this.hopTexture = buildRabbitHopTexture(options.palette)

    // Permanent residents: place every rabbit once at bind — visible
    // immediately, never despawned. reducedMotion shares this placement
    // ("statisch-sichtbar", drei statt einem) and simply never animates
    // because update() no-ops in that branch.
    const poolSize = RABBIT_COUNTS[this.quality]
    for (let i = 0; i < poolSize; i += 1) {
      const slot = this.makeSlot(i, this.sitTexture)
      this.placeResident(slot, i)
      this.pool.push(slot)
    }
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
      state: "sitting",
      direction: 1,
      baseY: 0,
      phaseElapsedMs: 0,
      phaseDurationMs: 0,
      hopFromX: 0,
      hopToX: 0,
      hopHeight: 0,
    }
  }

  /** One-time bind placement — the rabbit stays in the scene forever. */
  private placeResident(slot: RabbitSlot, index: number): void {
    const spot = this.pickSafeDestination() ?? {
      // Rejection sampling exhausted — deterministic spread along the
      // band midline so the resident is still visible no matter what.
      x: ATMOSPHERE_WIDTH * (0.2 + 0.3 * index),
      y: ATMOSPHERE_HEIGHT * ((RABBIT_Y_BAND[0] + RABBIT_Y_BAND[1]) / 2),
    }
    slot.baseY = spot.y
    slot.sprite.position.set(spot.x, spot.y)
    slot.direction = this.rng.next() < 0.5 ? 1 : -1
    const scale = RABBIT_DISPLAY_SCALE
    slot.sprite.scale.set(slot.direction === -1 ? -scale : scale, scale)
    slot.sprite.visible = true
    this.beginSit(slot)
  }

  /** Current pool size (== configured maximum rabbits). */
  getRabbitCount(): number {
    return this.pool.length
  }

  /**
   * Active rabbit count. Residents are permanent, so this equals the
   * pool size for the controller's whole life (0 after destroy).
   */
  getActiveRabbitCount(): number {
    return this.pool.length
  }

  update(deltaMs: number): void {
    if (this.destroyed || this.reducedMotion) return
    const clamped = Math.min(50, Math.max(0, deltaMs))
    for (const slot of this.pool) {
      this.advanceSlot(slot, clamped)
      // Keep all three residents visible, but only one hopping on low quality.
      if (this.quality === "low") break
    }
  }

  private advanceSlot(slot: RabbitSlot, deltaMs: number): void {
    slot.phaseElapsedMs += deltaMs
    if (slot.state === "sitting") {
      if (slot.phaseElapsedMs >= slot.phaseDurationMs) {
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
      slot.sprite.x = slot.hopToX
      slot.sprite.y = slot.baseY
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
    slot.hopToX = this.resolveHopTarget(slot, dist)
    const scale = RABBIT_DISPLAY_SCALE
    slot.sprite.scale.set(
      slot.direction === -1 ? -scale : scale,
      scale,
    )
  }

  /**
   * Pick the landing X for the next hop. Residents never leave the
   * canvas and never land inside a safe zone (HUD strip, team plots):
   * blocked forward → turn around; blocked both ways → hop in place.
   */
  private resolveHopTarget(slot: RabbitSlot, dist: number): number {
    const clamp = (x: number): number =>
      Math.min(ATMOSPHERE_WIDTH - RABBIT_FIELD_MARGIN, Math.max(RABBIT_FIELD_MARGIN, x))
    const forward = clamp(slot.hopFromX + slot.direction * dist)
    const hitEdge = forward !== slot.hopFromX + slot.direction * dist
    if (!hitEdge && !this.isInSafeZone(forward, slot.baseY)) {
      return forward
    }
    const reversed: 1 | -1 = slot.direction === 1 ? -1 : 1
    const back = clamp(slot.hopFromX + reversed * dist)
    if (!this.isInSafeZone(back, slot.baseY)) {
      slot.direction = reversed
      return back
    }
    return slot.hopFromX
  }

  private isInSafeZone(x: number, y: number): boolean {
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

  private pickSafeDestination(): { x: number; y: number } | null {
    const yMin = ATMOSPHERE_HEIGHT * RABBIT_Y_BAND[0]
    const yMax = ATMOSPHERE_HEIGHT * RABBIT_Y_BAND[1]

    for (let attempt = 0; attempt < RABBIT_SPAWN_RETRY_LIMIT; attempt += 1) {
      const x = this.rng.range(
        RABBIT_FIELD_MARGIN,
        ATMOSPHERE_WIDTH - RABBIT_FIELD_MARGIN,
      )
      const y = this.rng.range(yMin, yMax)
      if (!this.isInSafeZone(x, y)) return { x, y }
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
    this.sitTexture.destroy(true)
    this.hopTexture.destroy(true)
    this.pool.length = 0
  }
}
