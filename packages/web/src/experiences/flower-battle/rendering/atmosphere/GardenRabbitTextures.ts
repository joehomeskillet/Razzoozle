/**
 * Garden rabbit texture bake — sit + hop silhouettes.
 *
 * Architecture mirrors `GardenEggTextures.ts`: Canvas2D primary path with a
 * `SKIP_CANVAS_BAKE` / buffer-fallback escape hatch for the vitest `node`
 * environment (no `document`). Soft ellipse/bezier blobs only — no irregular
 * polygon machinery (overkill for a bunny silhouette).
 *
 * Plant-style contour (Regel 1): fill structure ellipses, stroke them, then
 * fill shade patches (belly / ear-inner) WITHOUT stroke so thin ears keep a
 * visible two-tone fill. Contour ~5% of bake width. Colors from
 * `GardenPalette` (soil / cloud / ink).
 *
 * Bake at ~2× oversample of the final on-screen size so the contour stays
 * crisp after `sprite.scale` divides it back down (same reasoning as
 * `EGG_BAKE_WIDTH` / `EGG_BAKE_HEIGHT`). Height is taller than width so
 * long upright ears fit inside the canvas with margin (no y<0 clip).
 */

import { Texture, TextureSource } from "pixi.js"

import type { GardenPalette } from "../gardenPalette"

/**
 * Test escape hatch: when running under the `node` vitest env (no
 * `document` / Canvas2D), skip Canvas2D and synthesize from a deterministic
 * per-pixel RGBA buffer.
 */
export const SKIP_CANVAS_BAKE =
  typeof (globalThis as { __gardenRabbitSkipCanvas?: boolean })
    .__gardenRabbitSkipCanvas === "boolean"
    ? (globalThis as { __gardenRabbitSkipCanvas?: boolean })
        .__gardenRabbitSkipCanvas === true
    : typeof document === "undefined"

/** Bake canvas size (px) — ~2× oversample; tall so ears clear the top edge. */
export const RABBIT_BAKE_WIDTH = 96
export const RABBIT_BAKE_HEIGHT = 120
/** Final on-screen scale = 1 / oversample so bake width 96 → ~60 logical px. */
export const RABBIT_DISPLAY_SCALE = 0.62
/** ~1.5% of bake width — razor contour for sharp silhouette. */
const OUTLINE_FRACTION = 0.015

function hexToCssColor(n: number): string {
  return `#${n.toString(16).padStart(6, "0")}`
}

/** Lighten a Pixi 0xRRGGBB color by blending each channel toward white. */
function lightenColor(color: number, factor: number): number {
  const red = Math.round(
    ((color >> 16) & 0xff) + (255 - ((color >> 16) & 0xff)) * factor,
  )
  const green = Math.round(
    ((color >> 8) & 0xff) + (255 - ((color >> 8) & 0xff)) * factor,
  )
  const blue = Math.round(
    (color & 0xff) + (255 - (color & 0xff)) * factor,
  )
  return (red << 16) | (green << 8) | blue
}

interface RabbitTones {
  fur: number
  furLight: number
  belly: number
  ink: number
  plantPetal: number
}

function tonesFromPalette(palette: GardenPalette): RabbitTones {
  // Wide value spread — fur=dark soil, furLight=bright head, for clear
  // body/head silhouette separation at ~59px on-screen.
  return {
    fur: lightenColor(palette.soil, 0.05),
    furLight: lightenColor(palette.soil, 0.55),
    belly: palette.cloud,
    ink: palette.ink,
    plantPetal: palette.plantPetal,
  }
}

function textureFromCanvas(canvas: HTMLCanvasElement): Texture {
  try {
    return Texture.from(canvas)
  } catch (err) {
    console.warn(
      "[GardenRabbitTextures] Texture.from(canvas) failed, falling back:",
      err,
    )
    return new Texture({
      source: TextureSource.from({
        resource: canvas,
        width: canvas.width,
        height: canvas.height,
      }),
    })
  }
}

function bufferTexture(
  w: number,
  h: number,
  pick: (x: number, y: number) => number,
): Texture {
  const buf = new Uint8Array(w * h * 4)
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const c = pick(x, y)
      const i = (y * w + x) * 4
      buf[i] = (c >> 16) & 0xff
      buf[i + 1] = (c >> 8) & 0xff
      buf[i + 2] = c & 0xff
      buf[i + 3] = c === 0 ? 0 : 0xff
    }
  }
  return new Texture({
    source: TextureSource.from({ resource: buf, width: w, height: h }),
  })
}

type EllipseSpec = {
  cx: number
  cy: number
  rx: number
  ry: number
  color: number
  /** Shade patches are fill-only (no contour) so thin ears stay two-toned. */
  shade?: boolean
}

function inEllipse(
  x: number,
  y: number,
  e: EllipseSpec,
): boolean {
  const dx = (x - e.cx) / e.rx
  const dy = (y - e.cy) / e.ry
  return dx * dx + dy * dy <= 1
}

/**
 * Soft distance-to-ellipse-edge in bake px — used by the buffer path to
 * fake the Canvas2D contour stroke.
 */
function ellipseEdgeDist(
  x: number,
  y: number,
  e: EllipseSpec,
): number {
  const dx = (x - e.cx) / e.rx
  const dy = (y - e.cy) / e.ry
  const r = Math.sqrt(dx * dx + dy * dy)
  if (r > 1) return Number.POSITIVE_INFINITY
  // Approximate outward-normal distance in bake px.
  const nx = dx / (r || 1)
  const ny = dy / (r || 1)
  const edgeX = e.cx + nx * e.rx
  const edgeY = e.cy + ny * e.ry
  return Math.hypot(edgeX - x, edgeY - y)
}

function drawEllipses(
  ctx: CanvasRenderingContext2D,
  ellipses: readonly EllipseSpec[],
  stroke: number,
  lineWidth: number,
): void {
  const structure = ellipses.filter((e) => !e.shade)
  const shade = ellipses.filter((e) => e.shade)
  // Fill structure first…
  for (const e of structure) {
    ctx.beginPath()
    ctx.ellipse(e.cx, e.cy, e.rx, e.ry, 0, 0, Math.PI * 2)
    ctx.fillStyle = hexToCssColor(e.color)
    ctx.fill()
  }
  // …stroke only structure (Regel 1 contour)…
  ctx.lineJoin = "round"
  ctx.lineCap = "round"
  ctx.lineWidth = lineWidth
  ctx.strokeStyle = hexToCssColor(stroke)
  for (const e of structure) {
    ctx.beginPath()
    ctx.ellipse(e.cx, e.cy, e.rx, e.ry, 0, 0, Math.PI * 2)
    ctx.stroke()
  }
  // …then fill shade patches on top with NO stroke (ear-inner / belly).
  for (const e of shade) {
    ctx.beginPath()
    ctx.ellipse(e.cx, e.cy, e.rx, e.ry, 0, 0, Math.PI * 2)
    ctx.fillStyle = hexToCssColor(e.color)
    ctx.fill()
  }
}

function bufferFromEllipses(
  ellipses: readonly EllipseSpec[],
  ink: number,
  lineWidth: number,
): Texture {
  const half = lineWidth / 2
  const structure = ellipses.filter((e) => !e.shade)
  const shade = ellipses.filter((e) => e.shade)
  return bufferTexture(RABBIT_BAKE_WIDTH, RABBIT_BAKE_HEIGHT, (x, y) => {
    const px = x + 0.5
    const py = y + 0.5
    let fill = 0
    let nearestEdge = Number.POSITIVE_INFINITY
    for (const e of structure) {
      if (inEllipse(px, py, e)) {
        fill = e.color
        nearestEdge = Math.min(nearestEdge, ellipseEdgeDist(px, py, e))
      }
    }
    if (fill === 0) return 0
    let color = nearestEdge <= half ? ink : fill
    for (const e of shade) {
      if (inEllipse(px, py, e)) color = e.color
    }
    return color
  })
}

/**
 * Ear half-width must clear the centered outline: lineWidth/2 =
 * (W * OUTLINE_FRACTION) / 2 ≈ 1.9px. Keep rx ≳ 2× that so fur fill stays
 * visible inside the ink stroke. Ear tops stay ≥ ~5 bake-px inside [0, H];
 * ear bottoms must overlap the head (no floating-pod gap).
 */
/** Sitting posture: rounded body + long upright ears + small round tail puff. */
function sitEllipses(t: RabbitTones): EllipseSpec[] {
  const W = RABBIT_BAKE_WIDTH
  const H = RABBIT_BAKE_HEIGHT
  return [
    // Body blob (compact haunch) — low so ears own the upper third
    { cx: W * 0.48, cy: H * 0.8, rx: W * 0.28, ry: H * 0.14, color: t.fur },
    // Head — lighter, nestled on the body
    { cx: W * 0.56, cy: H * 0.58, rx: W * 0.17, ry: H * 0.13, color: t.furLight },
    // Long upright ears — planted into the head; tops ≈ 8 bake-px (stroke
    // outer ≥ ~6, no flat clip); tip gap; rx≈9.6 ≈ 5× half-stroke
    { cx: W * 0.43, cy: H * 0.29, rx: W * 0.1, ry: H * 0.22, color: t.fur },
    { cx: W * 0.69, cy: H * 0.27, rx: W * 0.1, ry: H * 0.22, color: t.fur },
    // Tail puff (structure — needs its own soft contour)
    { cx: W * 0.24, cy: H * 0.74, rx: W * 0.09, ry: H * 0.07, color: t.belly },
    // Eyes (≈10% of head width)
    { cx: W * 0.52, cy: H * 0.565, rx: W * 0.05, ry: H * 0.04, color: t.ink },
    { cx: W * 0.60, cy: H * 0.565, rx: W * 0.05, ry: H * 0.04, color: t.ink },
    // Ear inners (saturated accent) + belly — shade only (no stroke)
    {
      cx: W * 0.43,
      cy: H * 0.3,
      rx: W * 0.045,
      ry: H * 0.13,
      color: t.plantPetal,
      shade: true,
    },
    {
      cx: W * 0.69,
      cy: H * 0.28,
      rx: W * 0.045,
      ry: H * 0.13,
      color: t.plantPetal,
      shade: true,
    },
    {
      cx: W * 0.5,
      cy: H * 0.86,
      rx: W * 0.14,
      ry: H * 0.06,
      color: t.belly,
      shade: true,
    },
  ]
}

/** Hop posture: body stretched/leaning, ears trailing back, same tail puff. */
function hopEllipses(t: RabbitTones): EllipseSpec[] {
  const W = RABBIT_BAKE_WIDTH
  const H = RABBIT_BAKE_HEIGHT
  return [
    // Stretched body leaning into the hop (rightward)
    { cx: W * 0.5, cy: H * 0.68, rx: W * 0.3, ry: H * 0.13, color: t.fur },
    // Head forward
    { cx: W * 0.74, cy: H * 0.54, rx: W * 0.14, ry: H * 0.1, color: t.furLight },
    // Ears trailing back — thin axis (ry) clears outline half-width
    { cx: W * 0.38, cy: H * 0.4, rx: W * 0.2, ry: H * 0.075, color: t.fur },
    { cx: W * 0.46, cy: H * 0.3, rx: W * 0.21, ry: H * 0.075, color: t.fur },
    // Tail puff
    { cx: W * 0.2, cy: H * 0.64, rx: W * 0.09, ry: H * 0.07, color: t.belly },
    // Eyes (≈10% of head width)
    { cx: W * 0.712, cy: H * 0.53, rx: W * 0.05, ry: H * 0.04, color: t.ink },
    { cx: W * 0.768, cy: H * 0.53, rx: W * 0.05, ry: H * 0.04, color: t.ink },
    // Shade patches
    {
      cx: W * 0.38,
      cy: H * 0.4,
      rx: W * 0.12,
      ry: H * 0.032,
      color: t.plantPetal,
      shade: true,
    },
    {
      cx: W * 0.46,
      cy: H * 0.3,
      rx: W * 0.13,
      ry: H * 0.032,
      color: t.plantPetal,
      shade: true,
    },
    {
      cx: W * 0.52,
      cy: H * 0.74,
      rx: W * 0.14,
      ry: H * 0.055,
      color: t.belly,
      shade: true,
    },
  ]
}

function bakeFrame(
  ellipses: readonly EllipseSpec[],
  ink: number,
): Texture {
  const lineWidth = RABBIT_BAKE_WIDTH * OUTLINE_FRACTION
  if (SKIP_CANVAS_BAKE) return bufferFromEllipses(ellipses, ink, lineWidth)
  const canvas = document.createElement("canvas")
  canvas.width = RABBIT_BAKE_WIDTH
  canvas.height = RABBIT_BAKE_HEIGHT
  const ctx = canvas.getContext("2d")
  if (!ctx) return bufferFromEllipses(ellipses, ink, lineWidth)
  drawEllipses(ctx, ellipses, ink, lineWidth)
  return textureFromCanvas(canvas)
}

export function buildRabbitSitTexture(palette: GardenPalette): Texture {
  const tones = tonesFromPalette(palette)
  return bakeFrame(sitEllipses(tones), tones.ink)
}

export function buildRabbitHopTexture(palette: GardenPalette): Texture {
  const tones = tonesFromPalette(palette)
  return bakeFrame(hopEllipses(tones), tones.ink)
}
