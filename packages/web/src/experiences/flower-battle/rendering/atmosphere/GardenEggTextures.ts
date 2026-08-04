/**
 * Garden egg texture bake step (FU-EGGPROP).
 *
 * All Canvas2D / buffer-fallback drawing for the falling-egg system lives
 * here, split out of `GardenEggController.ts` so the controller stays
 * focused on pooling + physics — mirrors the existing
 * `ButterflyTypeGenerator.ts` / `ButterflyTypeBake.ts` split for the
 * butterfly system.
 *
 * Adventure-Time style pass (docs/sdd/flower-battle-plant-style-rules.md):
 *   - Contour 5-8 % of the shape's OWN width (Regel 1), round line joins /
 *     caps, fill-then-stroke.
 *   - Egg silhouette is a slightly irregular oval, not a perfect ellipse
 *     ("leicht unrundes Oval").
 *   - One flat cel-shade shadow band along the bottom (Regel 4). Reuses
 *     the same technique `SkeletonPlantView.ts` already uses for plant-
 *     part shading: the outline/ink color painted at low alpha over the
 *     fill, not a computed HSL hue/sat/lightness shift.
 *   - Shell shards get the same relative-contour treatment as the egg
 *     (their outline used to be a fixed 0.5px stroke that goes matschig
 *     once the shards shrink along with a smaller, bird-coupled egg).
 *
 * Every shape bakes at a higher pixel resolution than its smallest
 * expected on-screen size — birds (and therefore eggs, see
 * `EGG_TO_BIRD_WIDTH_FRACTION`) can be as small as ~36px wide — and gets
 * scaled DOWN at spawn time via `sprite.scale`, so the contour stays
 * crisp instead of going soft/blocky at the small logical sizes
 * FU-EGGPROP now produces.
 */

import { Texture, TextureSource } from "pixi.js"

import { createSeededRandom } from "./seededRandom"

/**
 * Test escape hatch from `scratchpad/followups/fu-s-brief.md`: when running
 * under the `node` vitest env (no `document` / Canvas2D), the Canvas2D
 * bake path is skipped and textures are synthesized from a deterministic
 * per-pixel RGBA buffer that mirrors the Canvas2D output 1:1.
 */
export const SKIP_CANVAS_BAKE =
  typeof (globalThis as { __gardenEggSkipCanvas?: boolean })
    .__gardenEggSkipCanvas === "boolean"
    ? (globalThis as { __gardenEggSkipCanvas?: boolean })
        .__gardenEggSkipCanvas === true
    : typeof document === "undefined"

export interface Point2D {
  x: number
  y: number
}

/** Convert 0xRRGGBB to a CSS `#rrggbb` string for Canvas2D fill/stroke styles. */
export function hexToCssColor(n: number): string {
  return `#${n.toString(16).padStart(6, "0")}`
}

// ---------------------------------------------------------------------
// Shared polygon helpers (egg silhouette + shard silhouettes + yolk splat)
// ---------------------------------------------------------------------

function isPointInPolygon(point: Point2D, points: readonly Point2D[]): boolean {
  let inside = false
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const a = points[i]!
    const b = points[j]!
    if (
      a.y > point.y !== b.y > point.y &&
      point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x
    ) {
      inside = !inside
    }
  }
  return inside
}

function distanceToPolygon(point: Point2D, points: readonly Point2D[]): number {
  let distance = Number.POSITIVE_INFINITY
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i]!
    const b = points[(i + 1) % points.length]!
    const dx = b.x - a.x
    const dy = b.y - a.y
    const lengthSquared = dx * dx + dy * dy
    const t = Math.max(
      0,
      Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared),
    )
    distance = Math.min(
      distance,
      Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy)),
    )
  }
  return distance
}

/**
 * Sample `count` points around an ellipse (rx, ry centered at w/2, h/2),
 * jittering each point's radius within `jitterRange` so the silhouette
 * reads as organic rather than a perfect ellipse. The egg passes a tight
 * range ("leicht unrund"); the yolk splat keeps the wide default range it
 * already used before FU-EGGPROP.
 */
function buildIrregularOvalPoints(
  w: number,
  h: number,
  rx: number,
  ry: number,
  count: number,
  seed: number,
  jitterRange: readonly [number, number] = [0.75, 1.25],
): Point2D[] {
  const rng = createSeededRandom(seed)
  const cx = w / 2
  const cy = h / 2
  const jitterMin = jitterRange[0]
  const jitterSpan = jitterRange[1] - jitterRange[0]
  return Array.from({ length: count }, (_, i) => {
    const theta = (i / count) * Math.PI * 2
    const cos = Math.cos(theta)
    const sin = Math.sin(theta)
    const baseRadius = 1 / Math.sqrt((cos * cos) / (rx * rx) + (sin * sin) / (ry * ry))
    const radius = baseRadius * (jitterMin + jitterSpan * rng.next())
    return { x: cx + cos * radius, y: cy + sin * radius }
  })
}

/** `lineTo`-only path: the first `lineTo` on an empty subpath behaves as
 *  `moveTo`, so this closes a polygon in one loop. */
function traceClosedPath(ctx: CanvasRenderingContext2D, points: readonly Point2D[]): void {
  ctx.beginPath()
  for (const point of points) ctx.lineTo(point.x, point.y)
  ctx.closePath()
}

function textureFromCanvas(canvas: HTMLCanvasElement): Texture {
  try {
    return Texture.from(canvas)
  } catch (err) {
    console.warn("[GardenEggTextures] Texture.from(canvas) failed, falling back:", err)
    return new Texture({
      source: TextureSource.from({
        resource: canvas,
        width: canvas.width,
        height: canvas.height,
      }),
    })
  }
}

function bufferTexture(w: number, h: number, pick: (x: number, y: number) => number): Texture {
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
  return new Texture({ source: TextureSource.from({ resource: buf, width: w, height: h }) })
}

/** Composite `overlay` over `base` at `alpha` — mirrors what
 *  `ctx.globalAlpha` compositing does, for the buffer-fallback path. */
function blendOverlay(base: number, overlay: number, alpha: number): number {
  const br = (base >> 16) & 0xff
  const bg = (base >> 8) & 0xff
  const bb = base & 0xff
  const or_ = (overlay >> 16) & 0xff
  const og = (overlay >> 8) & 0xff
  const ob = overlay & 0xff
  const r = Math.round(br * (1 - alpha) + or_ * alpha)
  const g = Math.round(bg * (1 - alpha) + og * alpha)
  const b = Math.round(bb * (1 - alpha) + ob * alpha)
  return (r << 16) | (g << 8) | b
}

// ---------------------------------------------------------------------
// Egg
// ---------------------------------------------------------------------

const EGG_TINT = 0xfff4ba
const EGG_OUTLINE = 0x6b4423

/** Bake canvas size (px) — well above the ~12-19 logical-px eggs
 *  FU-EGGPROP produces, so the contour stays crisp after scale-down. */
export const EGG_BAKE_WIDTH = 64
export const EGG_BAKE_HEIGHT = 74
const EGG_OUTLINE_FRACTION = 0.06 // mid of the plant style rule's 5-8% band
const EGG_SHADOW_ALPHA = 0.22 // matches SkeletonPlantView's shade-overlay alpha
const EGG_SHADOW_Y_FRACTION = 0.55 // shadow sits low (Regel 4)
const EGG_OVAL_JITTER_RANGE: readonly [number, number] = [0.9, 1.1]
const EGG_OVAL_POINT_COUNT = 12
const EGG_SHAPE_SEED = 0xe99e

const EGG_SHADOW_TINT = blendOverlay(EGG_TINT, EGG_OUTLINE, EGG_SHADOW_ALPHA)

function buildEggOvalPoints(): Point2D[] {
  const rx = EGG_BAKE_WIDTH * 0.4
  const ry = EGG_BAKE_HEIGHT * 0.4
  return buildIrregularOvalPoints(
    EGG_BAKE_WIDTH,
    EGG_BAKE_HEIGHT,
    rx,
    ry,
    EGG_OVAL_POINT_COUNT,
    EGG_SHAPE_SEED,
    EGG_OVAL_JITTER_RANGE,
  )
}

function bufferEggTexture(points: readonly Point2D[]): Texture {
  const outlineHalfWidth = (EGG_BAKE_WIDTH * EGG_OUTLINE_FRACTION) / 2
  const shadowY = EGG_BAKE_HEIGHT * EGG_SHADOW_Y_FRACTION
  return bufferTexture(EGG_BAKE_WIDTH, EGG_BAKE_HEIGHT, (x, y) => {
    const point = { x: x + 0.5, y: y + 0.5 }
    if (!isPointInPolygon(point, points)) return 0
    if (distanceToPolygon(point, points) <= outlineHalfWidth) return EGG_OUTLINE
    if (point.y >= shadowY) return EGG_SHADOW_TINT
    return EGG_TINT
  })
}

export function buildEggTexture(): Texture {
  const points = buildEggOvalPoints()
  if (SKIP_CANVAS_BAKE) return bufferEggTexture(points)
  const canvas = document.createElement("canvas")
  canvas.width = EGG_BAKE_WIDTH
  canvas.height = EGG_BAKE_HEIGHT
  const ctx = canvas.getContext("2d")
  if (!ctx) return bufferEggTexture(points)
  traceClosedPath(ctx, points)
  ctx.fillStyle = hexToCssColor(EGG_TINT)
  ctx.fill()
  // Cel-shade shadow band, clipped to the silhouette just filled.
  ctx.save()
  ctx.clip()
  ctx.globalAlpha = EGG_SHADOW_ALPHA
  ctx.fillStyle = hexToCssColor(EGG_OUTLINE)
  ctx.fillRect(0, EGG_BAKE_HEIGHT * EGG_SHADOW_Y_FRACTION, EGG_BAKE_WIDTH, EGG_BAKE_HEIGHT)
  ctx.restore()
  // Contour last (Regel 1: fill, then stroke). Round joins/caps so the
  // polygon's vertices read as a soft oval, not a faceted shape. Reuses
  // the still-current path from `traceClosedPath` above.
  ctx.lineJoin = "round"
  ctx.lineCap = "round"
  ctx.lineWidth = EGG_BAKE_WIDTH * EGG_OUTLINE_FRACTION
  ctx.strokeStyle = hexToCssColor(EGG_OUTLINE)
  ctx.stroke()
  return textureFromCanvas(canvas)
}

// ---------------------------------------------------------------------
// Shell shards
// ---------------------------------------------------------------------

export const SHARD_BAKE_OVERSAMPLE = 2
const SHARD_VARIANT_COUNT = 3
/**
 * FU-T "5× from original 4×4" target sizes, doubled (FU-EGGPROP) so the
 * contour survives the per-spawn scale-down applied for the bird-coupled
 * egg size. Distinct sizes keep a small baseline size variety.
 */
export const SHARD_BAKE_SIZES = [18, 20, 22].map((s) => s * SHARD_BAKE_OVERSAMPLE)
const SHARD_TINTS = [0xfff4ba, 0xfff9d6, 0xffe6b3] as const
/** Same relative-contour rule as the egg (Regel 1) — was a fixed 0.5px
 *  stroke that went matschig once shards shrink with the egg. */
const SHARD_OUTLINE_FRACTION = 0.06
const SHARD_ANGLE_COUNT = 8
const SHARD_RADIUS_MIN_FRACTION = 0.45
const SHARD_RADIUS_MAX_FRACTION = 1.0

export interface ShardVariant {
  readonly size: number
  readonly tint: number
  readonly points: ReadonlyArray<Point2D>
}

/**
 * Three jagged zig-zag shell-shard variants baked once per module — each
 * a distinct 8-angle polygon with radii sampled in [0.45, 1.0] × maxR, so
 * the outline stays highly irregular. Mulberry32 seeds (0xa1, 0xa2, 0xa3)
 * keep the variant outlines deterministic.
 */
export const SHARD_VARIANTS: readonly ShardVariant[] = (() => {
  const out: ShardVariant[] = []
  for (let i = 0; i < SHARD_VARIANT_COUNT; i += 1) {
    const rng = createSeededRandom(0xa1 + i)
    const size = SHARD_BAKE_SIZES[i]!
    const tint = SHARD_TINTS[i]!
    const cx = size / 2
    const cy = size / 2
    const maxR = size / 2 - SHARD_BAKE_OVERSAMPLE
    const points: Point2D[] = []
    for (let j = 0; j < SHARD_ANGLE_COUNT; j += 1) {
      const baseTheta = (j / SHARD_ANGLE_COUNT) * Math.PI * 2
      const jitter = rng.range(0, Math.PI / 8)
      const theta = baseTheta + jitter
      const r = rng.range(SHARD_RADIUS_MIN_FRACTION, SHARD_RADIUS_MAX_FRACTION) * maxR
      points.push({ x: cx + Math.cos(theta) * r, y: cy + Math.sin(theta) * r })
    }
    out.push({ size, tint, points })
  }
  return out
})()

function bufferShardTexture(size: number, tint: number, points: ReadonlyArray<Point2D>): Texture {
  const outlineHalfWidth = (size * SHARD_OUTLINE_FRACTION) / 2
  return bufferTexture(size, size, (x, y) => {
    const point = { x: x + 0.5, y: y + 0.5 }
    if (!isPointInPolygon(point, points)) return 0
    return distanceToPolygon(point, points) <= outlineHalfWidth ? EGG_OUTLINE : tint
  })
}

export function buildShardTexture(variant: ShardVariant): Texture {
  const { size, tint, points } = variant
  if (SKIP_CANVAS_BAKE) return bufferShardTexture(size, tint, points)
  const canvas = document.createElement("canvas")
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext("2d")
  if (!ctx) return bufferShardTexture(size, tint, points)
  traceClosedPath(ctx, points)
  ctx.fillStyle = hexToCssColor(tint)
  ctx.fill()
  ctx.lineJoin = "round"
  ctx.lineCap = "round"
  ctx.lineWidth = size * SHARD_OUTLINE_FRACTION
  ctx.strokeStyle = hexToCssColor(EGG_OUTLINE)
  ctx.stroke()
  return textureFromCanvas(canvas)
}

// ---------------------------------------------------------------------
// Yolk splat (main + mini dots)
// ---------------------------------------------------------------------

const YOLK_TINT = 0xf4a261
const YOLK_OUTLINE = 0xd97a3a
export const YOLK_TEXTURE_SEED = 0xe995

const YOLK_TINT_HEX = hexToCssColor(YOLK_TINT)
const YOLK_OUTLINE_HEX = hexToCssColor(YOLK_OUTLINE)

/** Bake resolution bump (FU-EGGPROP), same reasoning as the shards above. */
export const YOLK_BAKE_OVERSAMPLE = 2
export const YOLK_MAIN_BAKE_WIDTH = 24 * YOLK_BAKE_OVERSAMPLE
export const YOLK_MAIN_BAKE_HEIGHT = 9 * YOLK_BAKE_OVERSAMPLE
export const YOLK_MINI_BAKE_SIZE = 6 * YOLK_BAKE_OVERSAMPLE

export function buildYolkTexture(): Texture {
  const w = YOLK_MAIN_BAKE_WIDTH
  const h = YOLK_MAIN_BAKE_HEIGHT
  const points = buildIrregularOvalPoints(
    w,
    h,
    11 * YOLK_BAKE_OVERSAMPLE,
    4 * YOLK_BAKE_OVERSAMPLE,
    12,
    YOLK_TEXTURE_SEED,
  )
  const lineWidth = 0.8 * YOLK_BAKE_OVERSAMPLE
  if (SKIP_CANVAS_BAKE) {
    return bufferTexture(w, h, (x, y) => {
      const point = { x: x + 0.5, y: y + 0.5 }
      if (!isPointInPolygon(point, points)) return 0
      return distanceToPolygon(point, points) <= lineWidth ? YOLK_OUTLINE : YOLK_TINT
    })
  }
  const canvas = document.createElement("canvas")
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext("2d")
  if (!ctx) return bufferTexture(w, h, () => 0)
  traceClosedPath(ctx, points)
  ctx.fillStyle = YOLK_TINT_HEX
  ctx.fill()
  ctx.strokeStyle = YOLK_OUTLINE_HEX
  ctx.lineWidth = lineWidth
  ctx.stroke()
  return textureFromCanvas(canvas)
}

export function buildMiniYolkTexture(seed: number): Texture {
  const w = YOLK_MINI_BAKE_SIZE
  const h = YOLK_MINI_BAKE_SIZE
  const points = buildIrregularOvalPoints(
    w,
    h,
    2.4 * YOLK_BAKE_OVERSAMPLE,
    2.4 * YOLK_BAKE_OVERSAMPLE,
    6,
    seed,
  )
  if (SKIP_CANVAS_BAKE) {
    return bufferTexture(w, h, (x, y) =>
      isPointInPolygon({ x: x + 0.5, y: y + 0.5 }, points) ? YOLK_TINT : 0,
    )
  }
  const canvas = document.createElement("canvas")
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext("2d")
  if (!ctx) return bufferTexture(w, h, () => 0)
  traceClosedPath(ctx, points)
  ctx.fillStyle = YOLK_TINT_HEX
  ctx.fill()
  return textureFromCanvas(canvas)
}
