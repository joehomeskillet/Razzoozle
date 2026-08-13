/**
 * Garden weather controller (WP-SEASON-1B / SDD §13 Addendum V1.1).
 *
 * Global rain / snow / thunderstorm dressing mounted into `layer-weather`
 * as a sibling of GardenWindLineController (never replaces its children).
 * Fixed pools, seeded RNG, baked alpha textures, reduced-motion =
 * static-visible not hidden. Lightning hard-capped at 2 events per
 * thunderstorm activation (WCAG 2.3.1).
 */

import { Container, Graphics, Sprite, Texture, TextureSource } from "pixi.js"

import {
  ATMOSPHERE_HEIGHT,
  ATMOSPHERE_WIDTH,
  RAIN_DROP_ALPHA_RANGE,
  RAIN_DROP_COUNTS,
  RAIN_DROP_SCALE_RANGE,
  RAIN_DROP_SPEED_RANGE,
  RAIN_DROP_TEXTURE_H,
  RAIN_DROP_TEXTURE_W,
  SNOW_FLAKE_ALPHA_RANGE,
  SNOW_FLAKE_COUNTS,
  SNOW_FLAKE_SCALE_RANGE,
  SNOW_FLAKE_SPEED_RANGE,
  SNOW_FLAKE_TEXTURE_SIZE,
  SNOW_SWAY_AMP_RANGE,
  SNOW_SWAY_FREQ_RANGE,
  THUNDERSTORM_BOLT_CORE_ALPHA,
  THUNDERSTORM_BOLT_CORE_STROKE_WIDTH,
  THUNDERSTORM_BOLT_JOG_RANGE,
  THUNDERSTORM_BOLT_SEGMENTS,
  THUNDERSTORM_BOLT_STROKE_WIDTH,
  THUNDERSTORM_BOLT_VISIBLE_SEC,
  THUNDERSTORM_FIRST_STRIKE_RANGE,
  THUNDERSTORM_MAX_LIGHTNING_EVENTS,
  THUNDERSTORM_SKY_PULSE_ALPHA_MAX,
  THUNDERSTORM_SKY_PULSE_FADE_SEC,
  THUNDERSTORM_SKY_PULSE_HEIGHT_FRAC,
  THUNDERSTORM_STRIKE_GAP_RANGE,
  WEATHER_DEFAULT_SEED,
} from "./garden-atmosphere.constants"
import { createSeededRandom, type SeededRandom } from "./seededRandom"
import type { GardenRenderQuality } from "../../garden-pixi.types"
import type { GardenPalette } from "../gardenPalette"

/** Only the 3 weather-layer-rendered kinds; see GardenSceneSnapshot.season. */
export type GardenWeatherControllerKind = "rain" | "thunderstorm" | "snow"

export interface GardenWeatherControllerOptions {
  container: Container
  palette: GardenPalette
  reducedMotion?: boolean
  quality?: GardenRenderQuality
  seed?: number
}

interface DropSlot {
  sprite: Sprite
  speed: number
  baseX: number
  swayAmp: number
  swayFreq: number
  swayPhase: number
  ageSec: number
  active: boolean
}

export class GardenWeatherController {
  private readonly container: Container
  private readonly palette: GardenPalette
  private readonly reducedMotion: boolean
  private readonly quality: GardenRenderQuality
  private readonly rng: SeededRandom
  private readonly rainTexture: Texture
  private readonly snowTexture: Texture
  private readonly rainSlots: DropSlot[] = []
  private readonly snowSlots: DropSlot[] = []
  private readonly lightningBolt: Graphics
  private readonly skyPulse: Graphics
  private kind: GardenWeatherControllerKind | null = null
  private lightningEventCount = 0
  private strikeScheduleSec: number[] = []
  private activationElapsedSec = 0
  private boltVisibleRemaining = 0
  private pulseAlpha = 0
  private destroyed = false

  constructor(options: GardenWeatherControllerOptions) {
    this.container = options.container
    this.palette = options.palette
    this.reducedMotion = options.reducedMotion ?? false
    this.quality = options.quality ?? "high"
    this.rng = createSeededRandom(options.seed ?? WEATHER_DEFAULT_SEED)
    this.rainTexture = buildRainDropTexture()
    this.snowTexture = buildSnowFlakeTexture()

    const rainCount = RAIN_DROP_COUNTS[this.quality]
    for (let i = 0; i < rainCount; i += 1) {
      this.rainSlots.push(this.mountDrop(`weather-rain-drop-${i}`, this.rainTexture))
    }
    const snowCount = SNOW_FLAKE_COUNTS[this.quality]
    for (let i = 0; i < snowCount; i += 1) {
      this.snowSlots.push(this.mountDrop(`weather-snow-flake-${i}`, this.snowTexture))
    }

    // Lightning bolt is O(1) and carries weather-state signal — keep it on
    // every quality tier (low/static still may show a static bolt under
    // thunderstorm). Particle density for rain/snow is already 0 on those
    // tiers via RAIN_DROP_COUNTS / SNOW_FLAKE_COUNTS.
    this.lightningBolt = new Graphics()
    this.lightningBolt.label = "weather-lightning-bolt"
    this.lightningBolt.visible = false
    this.container.addChild(this.lightningBolt)

    this.skyPulse = new Graphics()
    this.skyPulse.label = "weather-sky-pulse"
    this.skyPulse.visible = false
    this.skyPulse.rect(
      0,
      0,
      ATMOSPHERE_WIDTH,
      ATMOSPHERE_HEIGHT * THUNDERSTORM_SKY_PULSE_HEIGHT_FRAC,
    )
    this.skyPulse.fill({ color: this.palette.cloud, alpha: 1 })
    this.skyPulse.alpha = 0
    this.container.addChild(this.skyPulse)
  }

  setWeather(kind: GardenWeatherControllerKind | null): void {
    if (this.destroyed) return
    if (kind === this.kind) return
    this.kind = kind
    this.deactivateRain()
    this.deactivateSnow()
    this.hideThunder()
    // Synchronous sky-pulse guard for reduced-motion or pre-update scenarios
    this.skyPulse.visible = false
    this.skyPulse.alpha = 0
    this.lightningEventCount = 0
    this.strikeScheduleSec = []
    this.activationElapsedSec = 0
    this.boltVisibleRemaining = 0
    this.pulseAlpha = 0

    if (kind === "rain") {
      this.activateRain()
    } else if (kind === "snow") {
      this.activateSnow()
    } else if (kind === "thunderstorm") {
      this.activateThunder()
    }
  }

  update(dtMs: number): void {
    if (this.destroyed) return
    if (this.reducedMotion) return
    const dt = Math.min(0.1, Math.max(0, dtMs / 1000))
    if (this.kind === "rain") {
      this.tickRain(dt)
    } else if (this.kind === "snow") {
      this.tickSnow(dt)
    } else if (this.kind === "thunderstorm") {
      this.tickThunder(dt)
    }
  }

  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    for (const slot of this.rainSlots) {
      if (slot.sprite.parent) slot.sprite.parent.removeChild(slot.sprite)
      slot.sprite.destroy()
    }
    this.rainSlots.length = 0
    for (const slot of this.snowSlots) {
      if (slot.sprite.parent) slot.sprite.parent.removeChild(slot.sprite)
      slot.sprite.destroy()
    }
    this.snowSlots.length = 0
    if (this.lightningBolt.parent) {
      this.lightningBolt.parent.removeChild(this.lightningBolt)
    }
    this.lightningBolt.destroy()
    if (this.skyPulse.parent) {
      this.skyPulse.parent.removeChild(this.skyPulse)
    }
    this.skyPulse.destroy()
    this.rainTexture.destroy(true)
    this.snowTexture.destroy(true)
    this.kind = null
  }

  /** Active rain or snow particles currently visible. */
  getActiveDropCount(): number {
    let n = 0
    for (const slot of this.rainSlots) {
      if (slot.active) n += 1
    }
    for (const slot of this.snowSlots) {
      if (slot.active) n += 1
    }
    return n
  }

  /** Lightning events fired since the current thunderstorm activation. */
  getLightningEventCount(): number {
    return this.lightningEventCount
  }

  private mountDrop(label: string, tex: Texture): DropSlot {
    const sprite = new Sprite(tex)
    sprite.label = label
    sprite.anchor.set(0.5, 0.5)
    sprite.visible = false
    sprite.tint = this.palette.cloud
    this.container.addChild(sprite)
    return {
      sprite,
      speed: 0,
      baseX: 0,
      swayAmp: 0,
      swayFreq: 0,
      swayPhase: 0,
      ageSec: 0,
      active: false,
    }
  }

  private activateRain(): void {
    for (const slot of this.rainSlots) {
      this.respawnRain(slot, /* initialScatter */ true)
    }
  }

  private deactivateRain(): void {
    for (const slot of this.rainSlots) {
      slot.active = false
      slot.sprite.visible = false
    }
  }

  private respawnRain(slot: DropSlot, initialScatter: boolean): void {
    slot.baseX = this.rng.range(0, ATMOSPHERE_WIDTH)
    const y = initialScatter
      ? this.rng.range(-40, ATMOSPHERE_HEIGHT)
      : this.rng.range(-60, -10)
    slot.speed = this.rng.range(RAIN_DROP_SPEED_RANGE[0], RAIN_DROP_SPEED_RANGE[1])
    const scale = this.rng.range(RAIN_DROP_SCALE_RANGE[0], RAIN_DROP_SCALE_RANGE[1])
    slot.sprite.scale.set(scale)
    slot.sprite.alpha = this.rng.range(
      RAIN_DROP_ALPHA_RANGE[0],
      RAIN_DROP_ALPHA_RANGE[1],
    )
    slot.sprite.tint = this.palette.cloud
    slot.sprite.position.set(slot.baseX, y)
    slot.sprite.visible = true
    slot.active = true
    slot.ageSec = 0
  }

  private tickRain(dt: number): void {
    for (const slot of this.rainSlots) {
      if (!slot.active) continue
      slot.sprite.y += slot.speed * dt
      if (slot.sprite.y > ATMOSPHERE_HEIGHT + 20) {
        this.respawnRain(slot, false)
      }
    }
  }

  private activateSnow(): void {
    for (const slot of this.snowSlots) {
      this.respawnSnow(slot, /* initialScatter */ true)
    }
  }

  private deactivateSnow(): void {
    for (const slot of this.snowSlots) {
      slot.active = false
      slot.sprite.visible = false
    }
  }

  private respawnSnow(slot: DropSlot, initialScatter: boolean): void {
    slot.baseX = this.rng.range(0, ATMOSPHERE_WIDTH)
    const y = initialScatter
      ? this.rng.range(-30, ATMOSPHERE_HEIGHT)
      : this.rng.range(-40, -8)
    slot.speed = this.rng.range(SNOW_FLAKE_SPEED_RANGE[0], SNOW_FLAKE_SPEED_RANGE[1])
    slot.swayAmp = this.rng.range(SNOW_SWAY_AMP_RANGE[0], SNOW_SWAY_AMP_RANGE[1])
    slot.swayFreq = this.rng.range(SNOW_SWAY_FREQ_RANGE[0], SNOW_SWAY_FREQ_RANGE[1])
    slot.swayPhase = this.rng.range(0, Math.PI * 2)
    slot.ageSec = 0
    const scale = this.rng.range(SNOW_FLAKE_SCALE_RANGE[0], SNOW_FLAKE_SCALE_RANGE[1])
    slot.sprite.scale.set(scale)
    slot.sprite.alpha = this.rng.range(
      SNOW_FLAKE_ALPHA_RANGE[0],
      SNOW_FLAKE_ALPHA_RANGE[1],
    )
    slot.sprite.tint = this.palette.cloud
    slot.sprite.position.set(slot.baseX, y)
    slot.sprite.visible = true
    slot.active = true
  }

  private tickSnow(dt: number): void {
    for (const slot of this.snowSlots) {
      if (!slot.active) continue
      slot.ageSec += dt
      slot.sprite.y += slot.speed * dt
      slot.sprite.x =
        slot.baseX +
        Math.sin(slot.ageSec * slot.swayFreq * Math.PI * 2 + slot.swayPhase) *
          slot.swayAmp
      if (slot.sprite.y > ATMOSPHERE_HEIGHT + 20) {
        this.respawnSnow(slot, false)
      }
    }
  }

  private activateThunder(): void {
    if (this.reducedMotion) {
      // SDD §13: bolt statically visible, NO brightness pulse.
      this.drawBolt(ATMOSPHERE_WIDTH * 0.55)
      this.lightningBolt.visible = true
      this.skyPulse.visible = false
      this.skyPulse.alpha = 0
      return
    }
    const first = this.rng.range(
      THUNDERSTORM_FIRST_STRIKE_RANGE[0],
      THUNDERSTORM_FIRST_STRIKE_RANGE[1],
    )
    const gap = this.rng.range(
      THUNDERSTORM_STRIKE_GAP_RANGE[0],
      THUNDERSTORM_STRIKE_GAP_RANGE[1],
    )
    this.strikeScheduleSec = [first, first + gap]
    this.activationElapsedSec = 0
  }

  private hideThunder(): void {
    this.lightningBolt.visible = false
    this.lightningBolt.clear()
    this.skyPulse.visible = false
    this.skyPulse.alpha = 0
    this.pulseAlpha = 0
  }

  private tickThunder(dt: number): void {
    this.activationElapsedSec += dt
    while (
      this.strikeScheduleSec.length > 0 &&
      this.lightningEventCount < THUNDERSTORM_MAX_LIGHTNING_EVENTS &&
      this.activationElapsedSec >= this.strikeScheduleSec[0]!
    ) {
      this.strikeScheduleSec.shift()
      this.fireLightning()
    }
    if (this.boltVisibleRemaining > 0) {
      this.boltVisibleRemaining -= dt
      if (this.boltVisibleRemaining <= 0) {
        this.lightningBolt.visible = false
      }
    }
    if (this.pulseAlpha > 0) {
      this.pulseAlpha = Math.max(
        0,
        this.pulseAlpha - (THUNDERSTORM_SKY_PULSE_ALPHA_MAX / THUNDERSTORM_SKY_PULSE_FADE_SEC) * dt,
      )
      this.skyPulse.alpha = this.pulseAlpha
      this.skyPulse.visible = this.pulseAlpha > 0.001
    }
  }

  private fireLightning(): void {
    if (this.lightningEventCount >= THUNDERSTORM_MAX_LIGHTNING_EVENTS) return
    const x = this.rng.range(ATMOSPHERE_WIDTH * 0.15, ATMOSPHERE_WIDTH * 0.85)
    this.drawBolt(x)
    this.lightningBolt.visible = true
    this.boltVisibleRemaining = THUNDERSTORM_BOLT_VISIBLE_SEC
    this.pulseAlpha = THUNDERSTORM_SKY_PULSE_ALPHA_MAX
    this.skyPulse.alpha = this.pulseAlpha
    this.skyPulse.visible = true
    this.lightningEventCount += 1
  }

  /**
   * AT-style (Adventure Time) jagged ink bolt (SDD V1.1 §13 addendum):
   * a thick `palette.ink` contour with `THUNDERSTORM_BOLT_SEGMENTS` hard
   * zigzag joints from sky toward ground, plus a narrower bright
   * `palette.sun`-derived core so the bolt reads as a hot flash inside a
   * dark outline. Never `palette.foreground` — that token resolves to the
   * SAME green as the bush/stem tokens (see GardenPalette.ink doc), which
   * previously made the bolt read as a thin plant-colored squiggle.
   */
  private drawBolt(startX: number): void {
    const g = this.lightningBolt
    g.clear()
    const endY = ATMOSPHERE_HEIGHT * THUNDERSTORM_SKY_PULSE_HEIGHT_FRAC + 40
    const points: Array<{ x: number; y: number }> = [{ x: startX, y: 0 }]
    let x = startX
    for (let i = 1; i <= THUNDERSTORM_BOLT_SEGMENTS; i += 1) {
      const y = endY * (i / THUNDERSTORM_BOLT_SEGMENTS)
      // Hard alternating zigzag — deterministic sign per joint so the path
      // reads as jagged zacken, not a random-walk wobble that can cancel
      // itself out into a near-straight thin line.
      const sign = i % 2 === 0 ? 1 : -1
      x += sign * this.rng.range(THUNDERSTORM_BOLT_JOG_RANGE[0], THUNDERSTORM_BOLT_JOG_RANGE[1])
      points.push({ x, y })
    }

    const tracePath = (): void => {
      g.moveTo(points[0]!.x, points[0]!.y)
      for (let i = 1; i < points.length; i += 1) {
        g.lineTo(points[i]!.x, points[i]!.y)
      }
    }

    // Thick dark-ink contour.
    tracePath()
    g.stroke({
      color: this.palette.ink,
      width: THUNDERSTORM_BOLT_STROKE_WIDTH,
      alpha: 0.95,
      cap: "round",
      join: "round",
    })
    // Narrower warm core — same path, redrawn (stroke() consumes the path).
    tracePath()
    g.stroke({
      color: this.palette.sun,
      width: THUNDERSTORM_BOLT_CORE_STROKE_WIDTH,
      alpha: THUNDERSTORM_BOLT_CORE_ALPHA,
      cap: "round",
      join: "round",
    })
  }
}

/** Elongated ellipse streak (white alpha mask for tint). */
function buildRainDropTexture(): Texture {
  const w = RAIN_DROP_TEXTURE_W
  const h = RAIN_DROP_TEXTURE_H
  return bakeAlphaTexture(w, h, (x, y) => {
    const cx = w / 2
    const cy = h / 2
    const rx = w / 2 - 0.3
    const ry = h / 2 - 0.3
    const dx = (x + 0.5 - cx) / rx
    const dy = (y + 0.5 - cy) / ry
    return dx * dx + dy * dy <= 1 ? 1 : 0
  })
}

/** Soft circular flake (white alpha mask for tint). */
function buildSnowFlakeTexture(): Texture {
  const size = SNOW_FLAKE_TEXTURE_SIZE
  const cx = size / 2
  const cy = size / 2
  const r = size / 2 - 0.5
  return bakeAlphaTexture(size, size, (x, y) => {
    const dx = x + 0.5 - cx
    const dy = y + 0.5 - cy
    const d = Math.sqrt(dx * dx + dy * dy)
    if (d > r) return 0
    // Soft edge falloff.
    return Math.max(0, 1 - d / r)
  })
}

/**
 * Plain-white alpha-mask texture: RGB always 255 so `sprite.tint`
 * fully controls color. Same Canvas2D / raw-buffer escape hatch as
 * GardenLocustController.
 */
function bakeAlphaTexture(
  width: number,
  height: number,
  alphaAt: (x: number, y: number) => number,
): Texture {
  if (
    typeof document !== "undefined" &&
    typeof document.createElement === "function"
  ) {
    const canvas = document.createElement("canvas")
    canvas.width = width
    canvas.height = height
    const ctx =
      typeof canvas.getContext === "function" ? canvas.getContext("2d") : null
    if (ctx) {
      const imageData = ctx.createImageData(width, height)
      writeAlphaPixels(width, height, alphaAt, imageData.data)
      ctx.putImageData(imageData, 0, 0)
      try {
        return Texture.from(canvas)
      } catch {
        return new Texture({
          source: TextureSource.from({
            resource: canvas,
            width,
            height,
          }),
        })
      }
    }
  }
  const buf = new Uint8Array(width * height * 4)
  writeAlphaPixels(width, height, alphaAt, buf)
  return new Texture({
    source: TextureSource.from({ resource: buf, width, height }),
  })
}

function writeAlphaPixels(
  width: number,
  height: number,
  alphaAt: (x: number, y: number) => number,
  out: Uint8ClampedArray | Uint8Array,
): void {
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const a = Math.min(1, Math.max(0, alphaAt(x, y)))
      const i = (y * width + x) * 4
      out[i] = 255
      out[i + 1] = 255
      out[i + 2] = 255
      out[i + 3] = Math.round(a * 255)
    }
  }
}
