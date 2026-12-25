/**
 * Garden locust controller (flower-battle locust-swarm-contract Teil B).
 *
 * Pooled swarm that flies in over a host bed, wheels uneasily around
 * the anchor, then lifts off on cue. Each individual is a body+wing
 * sprite pair on a randomized orbit around (x, y). The pool is a
 * fixed ring of N independent slots — no per-attack allocation.
 *
 * Colors flow only through `sprite.tint`; the controller bakes plain
 * white-alpha masks via `bakeAlphaTexture` (lifted from
 * `GardenGrowthPuffController`). `reducedMotion` short-circuits all
 * motion while keeping every slot visible. Determinism: randomness
 * flows only through the injected `SeededRandom`.
 */

import { Container, Sprite, Texture, TextureSource } from "pixi.js"

import {
  ATMOSPHERE_HEIGHT,
  ATMOSPHERE_WIDTH,
  LOCUST_ANGULAR_SPEED_RANGE,
  LOCUST_ATTACK_COUNT_RANGE,
  LOCUST_BOB_AMP_RANGE,
  LOCUST_BOB_FREQ_RANGE,
  LOCUST_BODY_SIZE,
  LOCUST_DEFAULT_SEED,
  LOCUST_ENTER_DURATION_RANGE,
  LOCUST_ENTRY_EDGE_INSET,
  LOCUST_POOL_SIZE,
  LOCUST_SCALE_RANGE,
  LOCUST_SWARM_RADIUS_RANGE,
  LOCUST_SWARM_VERTICAL_SQUASH,
  LOCUST_WING_FLAP_FREQ_RANGE,
  LOCUST_WING_SIZE,
} from "./garden-atmosphere.constants"
import { createSeededRandom, type SeededRandom } from "./seededRandom"

export interface GardenLocustControllerOptions {
  /** Mount container for every body+wing sprite pair. */
  container: Container
  /** Body color, resolved from theme tokens by the caller. */
  bodyTint: number
  /** Wing color, resolved from theme tokens by the caller. */
  wingTint: number
  /** Reduced-motion preference. Default false. */
  reducedMotion?: boolean
  seed?: number
}

type LocustState = "idle" | "entering" | "swarming" | "exiting"

interface LocustSlot {
  bodySprite: Sprite
  wingSprite: Sprite
  state: LocustState
  attackId: number
  anchorX: number
  anchorY: number
  /** Orbit phase; mutated each swarming tick so the slot loops. */
  phase: number
  angularSpeed: number
  radius: number
  bobAmp: number
  bobFreq: number
  wingFlapFreq: number
  wingFlapPhase: number
  scale: number
  /** Total seconds live (entering + swarming). Drives bob + wing flap. */
  liveElapsed: number
  enterElapsed: number
  enterDuration: number
  enterFromX: number
  enterFromY: number
  exitFromX: number
  exitFromY: number
  exitToX: number
  exitToY: number
  exitElapsed: number
  exitDuration: number
}

const WING_FLAP_MIN_SCALE_Y = 0.35

function mountSprite(
  container: Container,
  label: string,
  tint: number,
  tex: Texture,
): Sprite {
  const sprite = new Sprite(tex)
  sprite.label = label
  sprite.anchor.set(0.5, 0.5)
  sprite.visible = false
  sprite.tint = tint
  container.addChild(sprite)
  return sprite
}

export class GardenLocustController {
  private readonly rng: SeededRandom
  private readonly container: Container
  private readonly reducedMotion: boolean
  private readonly bodyTexture: Texture
  private readonly wingTexture: Texture
  private readonly pool: LocustSlot[] = []
  private destroyed = false
  private attackId = 0

  constructor(options: GardenLocustControllerOptions) {
    this.container = options.container
    this.reducedMotion = options.reducedMotion ?? false
    this.rng = createSeededRandom(options.seed ?? LOCUST_DEFAULT_SEED)
    this.bodyTexture = buildBodyTexture()
    this.wingTexture = buildWingTexture()
    for (let i = 0; i < LOCUST_POOL_SIZE; i += 1) {
      const bodySprite = mountSprite(this.container, `locust-body-${i}`, options.bodyTint, this.bodyTexture)
      const wingSprite = mountSprite(this.container, `locust-wing-${i}`, options.wingTint, this.wingTexture)
      this.pool.push({
        bodySprite, wingSprite, state: "idle",
        attackId: 0, anchorX: 0, anchorY: 0, phase: 0, angularSpeed: 0, radius: 0,
        bobAmp: 0, bobFreq: 0, wingFlapFreq: 0, wingFlapPhase: 0, scale: 1,
        liveElapsed: 0, enterElapsed: 0, enterDuration: 1,
        enterFromX: 0, enterFromY: 0,
        exitFromX: 0, exitFromY: 0, exitToX: 0, exitToY: 0,
        exitElapsed: 0, exitDuration: 1,
      })
    }
  }

  attack(x: number, y: number, intensity = 1): number {
    if (this.destroyed) return 0
    this.attackId++
    const clamped = Math.min(1, Math.max(0, intensity))
    const target = Math.max(
      1,
      Math.round(
        this.rng.rangeInt(
          LOCUST_ATTACK_COUNT_RANGE[0],
          LOCUST_ATTACK_COUNT_RANGE[1],
        ) * clamped,
      ),
    )
    for (let i = 0; i < target; i += 1) {
      const slot = this.pool.find((s) => s.state === "idle") ?? this.pool.find((s) => s.state === "exiting")
      if (!slot) break
      slot.attackId = this.attackId
      this.spawnSlot(slot, x, y)
    }
    return this.attackId
  }

  moveAnchor(x: number, y: number): void {
    for (const slot of this.pool) {
      if (slot.state === "idle" || slot.state === "exiting") continue
      const dx = x - slot.anchorX
      const dy = y - slot.anchorY
      slot.bodySprite.x += dx
      slot.bodySprite.y += dy
      slot.wingSprite.position.copyFrom(slot.bodySprite.position)
      slot.enterFromX += dx
      slot.enterFromY += dy
      slot.anchorX = x
      slot.anchorY = y
    }
  }

  release(attackId: number): void {
    if (this.destroyed) return
    for (const slot of this.pool) {
      if (slot.state === "idle" || slot.state === "exiting") continue
      if (slot.attackId !== attackId) continue
      this.startExit(slot)
    }
  }

  update(dtMs: number): void {
    if (this.destroyed) return
    const dt = Math.min(0.1, Math.max(0, dtMs / 1000))
    if (this.reducedMotion) return
    for (const slot of this.pool) {
      if (slot.state === "idle") continue
      this.tickSlot(slot, dt)
    }
  }

  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    for (const slot of this.pool) {
      if (slot.bodySprite.parent) slot.bodySprite.parent.removeChild(slot.bodySprite)
      slot.bodySprite.destroy()
      if (slot.wingSprite.parent) slot.wingSprite.parent.removeChild(slot.wingSprite)
      slot.wingSprite.destroy()
    }
    this.pool.length = 0
    this.bodyTexture.destroy(true)
    this.wingTexture.destroy(true)
  }

  private spawnSlot(slot: LocustSlot, x: number, y: number): void {
    slot.anchorX = x
    slot.anchorY = y
    slot.phase = this.rng.range(0, Math.PI * 2)
    const dirSign = this.rng.next() < 0.5 ? -1 : 1
    slot.angularSpeed = this.rng.range(...LOCUST_ANGULAR_SPEED_RANGE) * dirSign
    slot.radius = this.rng.range(...LOCUST_SWARM_RADIUS_RANGE)
    slot.bobAmp = this.rng.range(...LOCUST_BOB_AMP_RANGE)
    slot.bobFreq = this.rng.range(...LOCUST_BOB_FREQ_RANGE)
    slot.wingFlapFreq = this.rng.range(...LOCUST_WING_FLAP_FREQ_RANGE) / 2
    slot.wingFlapPhase = this.rng.range(0, Math.PI * 2)
    slot.scale = this.rng.range(...LOCUST_SCALE_RANGE)
    slot.liveElapsed = 0
    slot.enterElapsed = 0
    slot.enterDuration = this.rng.range(...LOCUST_ENTER_DURATION_RANGE)
    slot.exitElapsed = 0
    slot.exitDuration = 1
    slot.bodySprite.scale.set(slot.scale, slot.scale)

    if (this.reducedMotion) {
      const orbit = orbitPoint(x, y, slot.phase, slot.radius)
      slot.bodySprite.position.set(orbit.x, orbit.y)
      slot.wingSprite.position.set(orbit.x, orbit.y)
      slot.wingSprite.scale.set(slot.scale, WING_FLAP_MIN_SCALE_Y * slot.scale)
      slot.bodySprite.visible = true
      slot.wingSprite.visible = true
      slot.state = "swarming"
      return
    }

    const from = pickEdgePoint(this.rng)
    slot.enterFromX = from.x
    slot.enterFromY = from.y
    slot.bodySprite.position.set(from.x, from.y)
    slot.wingSprite.position.set(from.x, from.y)
    slot.bodySprite.visible = true
    slot.wingSprite.visible = true
    slot.state = "entering"
  }

  private startExit(slot: LocustSlot): void {
    if (this.reducedMotion) {
      this.deactivate(slot)
      return
    }
    const cur = slot.bodySprite.position
    const to = pickEdgePoint(this.rng)
    slot.exitFromX = cur.x
    slot.exitFromY = cur.y
    slot.exitToX = to.x
    slot.exitToY = to.y
    slot.exitElapsed = 0
    slot.exitDuration = 0.5
    slot.state = "exiting"
  }

  private tickSlot(slot: LocustSlot, dt: number): void {
    if (slot.state === "entering") {
      slot.liveElapsed += dt
      slot.enterElapsed += dt
      const raw = Math.min(1, Math.max(0, slot.enterElapsed / slot.enterDuration))
      const t = smoothstep(raw)
      const target = orbitPoint(slot.anchorX, slot.anchorY, slot.phase, slot.radius)
      slot.bodySprite.position.set(
        lerp(slot.enterFromX, target.x, t),
        lerp(slot.enterFromY, target.y, t),
      )
      slot.wingSprite.position.copyFrom(slot.bodySprite.position)
      this.applyWingFlap(slot)
      if (raw >= 1) slot.state = "swarming"
      return
    }
    if (slot.state === "swarming") {
      slot.liveElapsed += dt
      slot.phase += slot.angularSpeed * dt
      const orb = orbitPoint(slot.anchorX, slot.anchorY, slot.phase, slot.radius)
      const bob =
        Math.sin(slot.liveElapsed * slot.bobFreq * Math.PI * 2) * slot.bobAmp
      slot.bodySprite.position.set(orb.x, orb.y + bob)
      slot.wingSprite.position.set(orb.x, orb.y + bob)
      this.applyWingFlap(slot)
      return
    }
    slot.exitElapsed += dt
    const raw = Math.min(1, Math.max(0, slot.exitElapsed / slot.exitDuration))
    const t = smoothstep(raw)
    slot.bodySprite.position.set(
      lerp(slot.exitFromX, slot.exitToX, t),
      lerp(slot.exitFromY, slot.exitToY, t),
    )
    slot.wingSprite.position.copyFrom(slot.bodySprite.position)
    if (slot.exitElapsed >= slot.exitDuration - Number.EPSILON) this.deactivate(slot)
  }

  private applyWingFlap(slot: LocustSlot): void {
    const s = 0.5 + 0.5 * Math.sin(slot.wingFlapPhase + slot.liveElapsed * slot.wingFlapFreq * Math.PI * 2)
    slot.wingSprite.scale.set(slot.scale, lerp(WING_FLAP_MIN_SCALE_Y, 1, s) * slot.scale)
  }

  private deactivate(slot: LocustSlot): void {
    slot.state = "idle"
    slot.bodySprite.visible = false
    slot.wingSprite.visible = false
  }
}

function orbitPoint(
  anchorX: number,
  anchorY: number,
  phase: number,
  radius: number,
): { x: number; y: number } {
  return {
    x: anchorX + Math.cos(phase) * radius,
    y: anchorY + Math.sin(phase) * radius * LOCUST_SWARM_VERTICAL_SQUASH,
  }
}

function pickEdgePoint(rng: SeededRandom): { x: number; y: number } {
  const yInside = rng.range(0, ATMOSPHERE_HEIGHT)
  const xInside = rng.range(0, ATMOSPHERE_WIDTH)
  switch (rng.rangeInt(0, 3)) {
    case 0: return { x: -LOCUST_ENTRY_EDGE_INSET, y: yInside }
    case 1: return { x: ATMOSPHERE_WIDTH + LOCUST_ENTRY_EDGE_INSET, y: yInside }
    case 2: return { x: xInside, y: -LOCUST_ENTRY_EDGE_INSET }
    default: return { x: xInside, y: ATMOSPHERE_HEIGHT + LOCUST_ENTRY_EDGE_INSET }
  }
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

function smoothstep(t: number): number {
  const c = Math.min(1, Math.max(0, t))
  return c * c * (3 - 2 * c)
}

/** Small ellipse (rx > ry): the locust thorax silhouette. */
function buildBodyTexture(): Texture {
  return bakeAlphaTexture(LOCUST_BODY_SIZE, (x, y) => {
    const cx = LOCUST_BODY_SIZE / 2
    const cy = LOCUST_BODY_SIZE / 2
    const rx = LOCUST_BODY_SIZE / 2 - 0.5
    const ry = rx * 0.55
    const dx = (x + 0.5 - cx) / rx
    const dy = (y + 0.5 - cy) / ry
    return dx * dx + dy * dy <= 1 ? 1 : 0
  })
}

/**
 * Diamond wing: L1-distance from centre ≤ r. The four vertices
 * (cx, cy±r) / (cx±r, cy) of the polygon are exactly the unit L1-ball.
 */
function buildWingTexture(): Texture {
  const size = LOCUST_WING_SIZE
  const cx = size / 2
  const cy = size / 2
  const r = size / 2 - 0.5
  return bakeAlphaTexture(size, (x, y) =>
    Math.abs(x + 0.5 - cx) + Math.abs(y + 0.5 - cy) <= r ? 1 : 0,
  )
}

/**
 * Plain-white alpha-mask texture: RGB always 255 so `sprite.tint`
 * fully controls color. Falls back to a raw RGBA buffer when Canvas2D
 * is missing — node vitest has `document` but its stubbed canvas
 * lacks `getContext`. Same escape hatch `GardenGrowthPuffController`
 * uses.
 */
function bakeAlphaTexture(
  size: number,
  alphaAt: (x: number, y: number) => number,
): Texture {
  if (typeof document !== "undefined") {
    const canvas = document.createElement("canvas")
    canvas.width = size
    canvas.height = size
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
