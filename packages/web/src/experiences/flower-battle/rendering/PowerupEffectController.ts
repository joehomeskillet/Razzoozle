/**
 * Power-up effect controller (WP-3 / Gitea #1346).
 *
 * Pooled one-shot burst for the three status power-ups that land in
 * `team.effects[]` but had no presenter-canvas animation:
 *   - acid_rain        (enemy, negative)
 *   - sunbeam          (own team, positive)
 *   - umbrella_shield  (own team, protect)
 *
 * Shape mirrors `GardenGrowthPuffController`: fixed pool, soft baked
 * alpha textures (white + `sprite.tint`), `spawn` / `update` / `destroy`.
 *
 * Animation (R9/R10/R11): fade-in → scale-up → glow over ~0.5 s. Glow is
 * a multi-stop radial gradient (≥16 feather steps), never a hard alpha
 * disc. Exactly one draw path per motif (sprite only; no Graphics
 * overlay when a texture is bound).
 *
 * Determinism: no Math.random / Date.now — positions are deterministic
 * offsets from the spawn anchor.
 */

import type { CssTokenName } from "@razzoozle/common/theme-tokens"
import { Container, Sprite, Texture, TextureSource } from "pixi.js"

import {
  resolveThemeTokenColor,
  type ThemeColorResolver,
} from "../../_core/color/resolveThemeColor"

/** Wire-names that this controller animates (subset of server effects). */
export const POWERUP_EFFECT_KINDS = [
  "acid_rain",
  "sunbeam",
  "umbrella_shield",
] as const

export type PowerupEffectKind = (typeof POWERUP_EFFECT_KINDS)[number]

export function isPowerupEffectKind(value: string): value is PowerupEffectKind {
  return (POWERUP_EFFECT_KINDS as readonly string[]).includes(value)
}

/** Public URL path under packages/web/public for each kind. */
export const POWERUP_EFFECT_ASSET_PATHS: Record<PowerupEffectKind, string> = {
  acid_rain: "/items/PowerUps/acid_rain.png",
  sunbeam: "/items/PowerUps/sunbeam.png",
  umbrella_shield: "/items/PowerUps/umbrella_shield.png",
}

/**
 * Per-kind tints for the burst sprites.
 * acid_rain = ink (negative), sunbeam = sun (positive),
 * umbrella_shield = cloud (protect). Token-only — no hex in production.
 */
export interface PowerupEffectPalette {
  acid_rain: number
  sunbeam: number
  umbrella_shield: number
}

/** Semantic token map (same resolve pattern as gardenPalette / powerupLegend). */
export const POWERUP_EFFECT_PALETTE_TOKENS = {
  acid_rain: "--flower-battle-ink",
  sunbeam: "--flower-battle-sun",
  umbrella_shield: "--flower-battle-cloud",
} as const satisfies Record<keyof PowerupEffectPalette, CssTokenName>

/**
 * Hardcoded hex palette for vitest / non-DOM environments (no getComputedStyle).
 * Mirrors `packages/web/src/index.css` (`--flower-battle-ink` / `sun` / `cloud`).
 * Production always resolves via `resolvePowerupEffectPalette` + theme tokens;
 * GardenScene falls back here only when resolution throws ThemeTokenColorError.
 */
export const POWERUP_EFFECT_TEST_PALETTE: PowerupEffectPalette = {
  acid_rain: 0x242236, // --flower-battle-ink
  sunbeam: 0xffd54a, // --flower-battle-sun
  umbrella_shield: 0xf5f5f5, // --flower-battle-cloud
}

/** Resolve power-up burst tints via the theme-token pipeline. */
export function resolvePowerupEffectPalette(
  resolveColor: ThemeColorResolver = resolveThemeTokenColor,
): PowerupEffectPalette {
  return {
    acid_rain: resolveColor(POWERUP_EFFECT_PALETTE_TOKENS.acid_rain),
    sunbeam: resolveColor(POWERUP_EFFECT_PALETTE_TOKENS.sunbeam),
    umbrella_shield: resolveColor(POWERUP_EFFECT_PALETTE_TOKENS.umbrella_shield),
  }
}

/** One slot per kind so concurrent different power-ups never steal each other. */
export const POWERUP_EFFECT_POOL_SIZE = POWERUP_EFFECT_KINDS.length

/** Total one-shot lifetime — peak glow lands near the middle (~0.5 s). */
export const POWERUP_EFFECT_LIFETIME_MS = 900
/** Fade-in + scale-up window (ms). */
export const POWERUP_EFFECT_ENTER_MS = 220
/** Peak glow hold after enter (ms). */
export const POWERUP_EFFECT_GLOW_PEAK_MS = 280
/** Icon display size (matches 64×64 asset, screen scale). */
export const POWERUP_EFFECT_ICON_PX = 72
/** Soft radial glow texture size (px). Larger → smoother feather. */
export const POWERUP_EFFECT_GLOW_TEXTURE_SIZE = 64
/** Peak glow alpha — intensity target, not 1.0 (R9). */
export const POWERUP_EFFECT_GLOW_PEAK_ALPHA = 0.35
/** Peak icon alpha. */
export const POWERUP_EFFECT_ICON_PEAK_ALPHA = 0.95
/** Start scale for the enter ramp. */
export const POWERUP_EFFECT_SCALE_START = 0.35
/** End scale at full size. */
export const POWERUP_EFFECT_SCALE_END = 1.15
/** Vertical lift above the plot anchor so the icon sits over the plant head. */
export const POWERUP_EFFECT_ANCHOR_Y_OFFSET = -170
/** Fallback icon bake size when no external texture is supplied. */
export const POWERUP_EFFECT_BAKE_ICON_SIZE = 64

export interface GardenPowerupEffectControllerOptions {
  /** Mount target — scene ambient layer (world/logical coordinates). */
  container: Container
  /**
   * Per-kind tints from `resolvePowerupEffectPalette`.
   * Sprites bake white so tint fully controls color (token-only, no hex).
   */
  palette: PowerupEffectPalette
  /**
   * Optional preloaded 64×64 textures. Missing kinds fall back to a soft
   * baked silhouette (R11: only one path is active — never both).
   */
  textures?: Partial<Record<PowerupEffectKind, Texture>>
  /** true → spawn/update are no-ops (prefers-reduced-motion). */
  reducedMotion?: boolean
}

/** @deprecated Prefer GardenPowerupEffectControllerOptions. */
export type PowerupEffectControllerOptions = GardenPowerupEffectControllerOptions

interface EffectSlot {
  icon: Sprite
  glow: Sprite
  active: boolean
  ageMs: number
  lifetimeMs: number
  kind: PowerupEffectKind
  baseX: number
  baseY: number
}

export class GardenPowerupEffectController {
  private readonly container: Container
  private readonly reducedMotion: boolean
  private readonly palette: PowerupEffectPalette
  private readonly iconTextures: Record<PowerupEffectKind, Texture>
  private readonly ownsIconTexture: Record<PowerupEffectKind, boolean>
  private readonly glowTexture: Texture
  private readonly pool: EffectSlot[] = []
  private destroyed = false

  constructor(options: GardenPowerupEffectControllerOptions) {
    this.container = options.container
    this.reducedMotion = options.reducedMotion ?? false
    this.palette = options.palette

    this.ownsIconTexture = {
      acid_rain: false,
      sunbeam: false,
      umbrella_shield: false,
    }
    this.iconTextures = {
      acid_rain: options.textures?.acid_rain ?? bakeIconTexture("acid_rain"),
      sunbeam: options.textures?.sunbeam ?? bakeIconTexture("sunbeam"),
      umbrella_shield:
        options.textures?.umbrella_shield ?? bakeIconTexture("umbrella_shield"),
    }
    for (const kind of POWERUP_EFFECT_KINDS) {
      if (!options.textures?.[kind]) this.ownsIconTexture[kind] = true
    }

    this.glowTexture = bakeGlowTexture(POWERUP_EFFECT_GLOW_TEXTURE_SIZE)

    for (let i = 0; i < POWERUP_EFFECT_POOL_SIZE; i += 1) {
      const kind = POWERUP_EFFECT_KINDS[i % POWERUP_EFFECT_KINDS.length]!
      const glow = new Sprite(this.glowTexture)
      glow.label = `powerup-effect-glow-${i}`
      glow.anchor.set(0.5, 0.5)
      glow.visible = false
      glow.tint = this.palette[kind]

      const icon = new Sprite(this.iconTextures[kind])
      icon.label = `powerup-effect-icon-${i}`
      icon.anchor.set(0.5, 0.5)
      icon.visible = false
      icon.tint = this.palette[kind]

      // Glow behind icon (add glow first).
      this.container.addChild(glow)
      this.container.addChild(icon)
      this.pool.push({
        icon,
        glow,
        active: false,
        ageMs: 0,
        lifetimeMs: POWERUP_EFFECT_LIFETIME_MS,
        kind,
        baseX: 0,
        baseY: 0,
      })
    }
  }

  /**
   * Fire the one-shot enter animation for `kind` at world (x, y).
   * Reuses the slot bound to that kind (fixed 1:1 pool mapping).
   */
  spawn(kind: PowerupEffectKind, x: number, y: number): void {
    if (this.destroyed || this.reducedMotion) return
    const slot = this.pool.find((s) => s.kind === kind) ?? this.pool[0]
    if (!slot) return

    slot.kind = kind
    slot.baseX = x
    slot.baseY = y + POWERUP_EFFECT_ANCHOR_Y_OFFSET
    slot.ageMs = 0
    slot.lifetimeMs = POWERUP_EFFECT_LIFETIME_MS
    slot.active = true

    const tex = this.iconTextures[kind]
    slot.icon.texture = tex
    slot.icon.tint = this.palette[kind]
    slot.glow.tint = this.palette[kind]

    // Fit icon to POWERUP_EFFECT_ICON_PX regardless of texture pixel size.
    const fit = POWERUP_EFFECT_ICON_PX / Math.max(1, tex.width)
    slot.icon.scale.set(fit * POWERUP_EFFECT_SCALE_START)
    slot.glow.scale.set(1.1)
    slot.icon.position.set(slot.baseX, slot.baseY)
    slot.glow.position.set(slot.baseX, slot.baseY)
    slot.icon.alpha = 0
    slot.glow.alpha = 0
    slot.icon.visible = true
    slot.glow.visible = true
  }

  update(dtMs: number): void {
    if (this.destroyed || this.reducedMotion) return
    const dt = Math.min(100, Math.max(0, dtMs))
    for (const slot of this.pool) {
      if (!slot.active) continue
      slot.ageMs += dt
      if (slot.ageMs >= slot.lifetimeMs) {
        slot.active = false
        slot.icon.visible = false
        slot.glow.visible = false
        continue
      }
      applyEffectFrame(slot)
    }
  }

  /** True when any slot for `kind` is currently animating. */
  isActive(kind: PowerupEffectKind): boolean {
    return this.pool.some((s) => s.active && s.kind === kind)
  }

  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    for (const slot of this.pool) {
      if (slot.icon.parent) slot.icon.parent.removeChild(slot.icon)
      if (slot.glow.parent) slot.glow.parent.removeChild(slot.glow)
      slot.icon.destroy()
      slot.glow.destroy()
    }
    this.pool.length = 0
    for (const kind of POWERUP_EFFECT_KINDS) {
      if (this.ownsIconTexture[kind]) this.iconTextures[kind].destroy(true)
    }
    this.glowTexture.destroy(true)
  }
}

/** Back-compat alias — prefer GardenPowerupEffectController. */
export { GardenPowerupEffectController as PowerupEffectController }

/**
 * Envelope: 0→enter fade+scale, enter→peak glow, peak→end fade-out.
 * Smooth continuous curves (no hard steps) so crops show soft edges (R9/R10).
 */
function applyEffectFrame(slot: EffectSlot): void {
  const t = slot.ageMs / slot.lifetimeMs
  const enter = Math.min(1, slot.ageMs / POWERUP_EFFECT_ENTER_MS)
  // Smoothstep enter for scale + icon alpha.
  const enterEase = enter * enter * (3 - 2 * enter)
  const scale =
    POWERUP_EFFECT_SCALE_START +
    (POWERUP_EFFECT_SCALE_END - POWERUP_EFFECT_SCALE_START) * enterEase
  const texW = Math.max(1, slot.icon.texture.width)
  const fit = POWERUP_EFFECT_ICON_PX / texW
  slot.icon.scale.set(fit * scale)

  // Icon alpha: rise in enter, hold, then fall in the last third.
  let iconAlpha: number
  if (slot.ageMs < POWERUP_EFFECT_ENTER_MS) {
    iconAlpha = POWERUP_EFFECT_ICON_PEAK_ALPHA * enterEase
  } else if (slot.ageMs < POWERUP_EFFECT_ENTER_MS + POWERUP_EFFECT_GLOW_PEAK_MS) {
    iconAlpha = POWERUP_EFFECT_ICON_PEAK_ALPHA
  } else {
    const outStart = POWERUP_EFFECT_ENTER_MS + POWERUP_EFFECT_GLOW_PEAK_MS
    const outT = Math.min(
      1,
      (slot.ageMs - outStart) / Math.max(1, slot.lifetimeMs - outStart),
    )
    const outEase = outT * outT * (3 - 2 * outT)
    iconAlpha = POWERUP_EFFECT_ICON_PEAK_ALPHA * (1 - outEase)
  }
  slot.icon.alpha = iconAlpha

  // Glow peaks around mid-enter + hold, soft falloff (target 0.35, R9).
  const glowPhase = Math.min(1, slot.ageMs / (POWERUP_EFFECT_ENTER_MS * 0.85))
  const glowIn = glowPhase * glowPhase * (3 - 2 * glowPhase)
  const glowOut = t * t // quadratic fade toward end
  const glowAlpha =
    POWERUP_EFFECT_GLOW_PEAK_ALPHA * glowIn * (1 - glowOut * 0.85)
  slot.glow.alpha = Math.max(0, Math.min(POWERUP_EFFECT_GLOW_PEAK_ALPHA, glowAlpha))
  // Gentle scale breathe on the glow so the soft feather reads as light.
  const glowScale = 1.05 + 0.35 * glowIn * (1 - glowOut)
  slot.glow.scale.set(glowScale)

  slot.icon.position.set(slot.baseX, slot.baseY)
  slot.glow.position.set(slot.baseX, slot.baseY)
}

/** Soft multi-stop radial glow — ≥16 feather levels, never a hard disc (R9/R10). */
function bakeGlowTexture(size: number): Texture {
  const cx = size / 2
  const cy = size / 2
  const maxR = size / 2 - 0.5
  return bakeAlphaTexture(size, (x, y) => {
    const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / maxR
    if (d >= 1) return 0
    // Cosine falloff ≈ continuous soft edge; quantizes cleanly across ≥16 bands.
    const soft = 0.5 + 0.5 * Math.cos(Math.PI * d)
    return soft * soft
  })
}

/**
 * Baked white silhouette fallback when PNG assets are unavailable (node
 * vitest, failed load). One motif path only — callers that supply a real
 * texture never also draw this geometry (R11).
 */
function bakeIconTexture(kind: PowerupEffectKind): Texture {
  const size = POWERUP_EFFECT_BAKE_ICON_SIZE
  switch (kind) {
    case "acid_rain":
      return bakeAcidRainIcon(size)
    case "sunbeam":
      return bakeSunbeamIcon(size)
    case "umbrella_shield":
      return bakeUmbrellaIcon(size)
  }
}

function bakeAcidRainIcon(size: number): Texture {
  // Soft cloud blob + three falling droplets (all feathered).
  const cx = size / 2
  const cy = size * 0.38
  return bakeAlphaTexture(size, (x, y) => {
    const px = x + 0.5
    const py = y + 0.5
    let a = 0
    // Three overlapping cloud circles with feather.
    const blobs: Array<[number, number, number]> = [
      [cx - 10, cy, 11],
      [cx, cy - 4, 14],
      [cx + 10, cy, 11],
    ]
    for (const [bx, by, r] of blobs) {
      a = Math.max(a, softCircle(px, py, bx, by, r, r * 0.35))
    }
    // Soft droplets below the cloud.
    const drops: Array<[number, number]> = [
      [cx - 8, cy + 16],
      [cx, cy + 20],
      [cx + 8, cy + 16],
    ]
    for (const [dx, dy] of drops) {
      a = Math.max(a, softDrop(px, py, dx, dy, 4))
    }
    return a
  })
}

function bakeSunbeamIcon(size: number): Texture {
  const cx = size / 2
  const cy = size / 2
  return bakeAlphaTexture(size, (x, y) => {
    const px = x + 0.5
    const py = y + 0.5
    let a = softCircle(px, py, cx, cy, 9, 5)
    // Five soft rays as elongated ellipses around the disc.
    for (let i = 0; i < 5; i += 1) {
      const theta = (i / 5) * Math.PI * 2 - Math.PI / 2
      const rx = cx + Math.cos(theta) * 20
      const ry = cy + Math.sin(theta) * 20
      a = Math.max(a, softRay(px, py, cx, cy, rx, ry, 3.2))
    }
    return a
  })
}

function bakeUmbrellaIcon(size: number): Texture {
  const cx = size / 2
  const canopyY = size * 0.38
  return bakeAlphaTexture(size, (x, y) => {
    const px = x + 0.5
    const py = y + 0.5
    let a = 0
    // Semi-circle canopy (upper half of soft disc + horizontal cut).
    const canopyR = 16
    if (py <= canopyY + 2) {
      a = Math.max(a, softCircle(px, py, cx, canopyY, canopyR, 4))
    }
    // Soft pole.
    const poleHalf = 1.6
    if (py >= canopyY && py <= size * 0.78) {
      const dx = Math.abs(px - cx)
      const poleA = Math.max(0, 1 - dx / (poleHalf + 2))
      a = Math.max(a, poleA * poleA)
    }
    // Soft hook tip.
    a = Math.max(a, softCircle(px, py, cx - 3, size * 0.78, 3.5, 2))
    return a
  })
}

function softCircle(
  px: number,
  py: number,
  cx: number,
  cy: number,
  r: number,
  feather: number,
): number {
  const d = Math.hypot(px - cx, py - cy) - r
  if (d <= 0) return 1
  if (d >= feather) return 0
  const t = 1 - d / feather
  return t * t * (3 - 2 * t)
}

function softDrop(
  px: number,
  py: number,
  cx: number,
  cy: number,
  r: number,
): number {
  // Teardrop ≈ circle squashed upward.
  const dx = (px - cx) / r
  const dy = (py - cy) / (r * 1.35)
  const d = Math.hypot(dx, dy)
  if (d >= 1) return 0
  const t = 1 - d
  return t * t * (3 - 2 * t)
}

function softRay(
  px: number,
  py: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  halfWidth: number,
): number {
  const vx = x1 - x0
  const vy = y1 - y0
  const len = Math.hypot(vx, vy) || 1
  const ux = vx / len
  const uy = vy / len
  const wx = px - x0
  const wy = py - y0
  const along = wx * ux + wy * uy
  if (along < 0 || along > len) return 0
  const perp = Math.abs(wx * -uy + wy * ux)
  if (perp >= halfWidth + 2) return 0
  const t = Math.max(0, 1 - perp / (halfWidth + 2))
  // Soft tip falloff.
  const tip = Math.min(1, along / (len * 0.2), (len - along) / (len * 0.25))
  return t * t * (3 - 2 * t) * Math.max(0.2, tip)
}

function bakeAlphaTexture(
  size: number,
  alphaAt: (x: number, y: number) => number,
): Texture {
  if (typeof document !== "undefined") {
    const canvas = document.createElement("canvas")
    canvas.width = size
    canvas.height = size
    const ctx =
      typeof canvas.getContext === "function" ? canvas.getContext("2d") : null
    if (ctx) {
      const imageData = ctx.createImageData(size, size)
      writeAlphaPixels(size, alphaAt, imageData.data)
      ctx.putImageData(imageData, 0, 0)
      try {
        return Texture.from(canvas)
      } catch {
        return new Texture({
          source: TextureSource.from({
            resource: canvas,
            width: size,
            height: size,
          }),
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
