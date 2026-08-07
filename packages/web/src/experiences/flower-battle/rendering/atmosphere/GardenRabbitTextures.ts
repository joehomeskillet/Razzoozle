/**
 * Garden rabbit texture bake — sit + hop silhouettes.
 *
 * Drawn as closed POLYGONS, not stacked ellipses. The bird sprite
 * (`bird-distant-wings-up.png`) is the style reference the owner named, and it
 * works for three reasons a pile of ovals cannot reproduce: a closed silhouette
 * with hard edges, one large value jump between two flat fills, and details
 * that break out past the outline (wing tip, beak). A rabbit needs the same:
 * pointed ears breaking the contour, a compact body, one black eye, one warm
 * accent. Ovals only ever read as a heap of ovals at ~60 logical px.
 *
 * Both render paths consume the SAME polygon data: Canvas2D fills it directly,
 * and the `SKIP_CANVAS_BAKE` buffer path (vitest `node` env, no `document`)
 * rasterises it by ray-casting. No beziers — keeping the two paths on identical
 * geometry matters more than perfectly round curves at this size.
 *
 * Colors derive from `GardenPalette` (soil / cloud / ink). The ear accent is
 * mixed from soil+cloud rather than taking `plantPetal`: that token maps to
 * `--flower-battle-primary`, so a themed garden would hand the rabbit red or
 * blue ears. Anatomy must not ride on the brand color.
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
/** Final on-screen scale — bake width 96 → ~69 logical px. */
export const RABBIT_DISPLAY_SCALE = 0.72
/** Outline width as a fraction of bake width. */
const OUTLINE_FRACTION = 0.022

function hexToCssColor(n: number): string {
  return `#${n.toString(16).padStart(6, "0")}`
}

const channels = (c: number): [number, number, number] => [
  (c >> 16) & 0xff,
  (c >> 8) & 0xff,
  c & 0xff,
]

const pack = (r: number, g: number, b: number): number =>
  (Math.max(0, Math.min(255, Math.round(r))) << 16) |
  (Math.max(0, Math.min(255, Math.round(g))) << 8) |
  Math.max(0, Math.min(255, Math.round(b)))

/** Blend each channel toward white. */
function lightenColor(color: number, factor: number): number {
  const [r, g, b] = channels(color)
  return pack(
    r + (255 - r) * factor,
    g + (255 - g) * factor,
    b + (255 - b) * factor,
  )
}

/** Linear blend from `a` to `b`. */
function mixColor(a: number, b: number, t: number): number {
  const [ar, ag, ab] = channels(a)
  const [br, bg, bb] = channels(b)
  return pack(ar + (br - ar) * t, ag + (bg - ag) * t, ab + (bb - ab) * t)
}

/** Push a color toward warm pink by lifting red and trimming blue. */
function warmer(color: number, amount: number): number {
  const [r, g, b] = channels(color)
  return pack(r + (255 - r) * amount, g - g * amount * 0.12, b - b * amount * 0.3)
}

interface RabbitTones {
  /** Body fill — the dark half of the value pair. */
  fur: number
  /** Head and haunch highlight — the light half. */
  furLight: number
  /** Chest, tail puff, ear rim. */
  belly: number
  /** Ear inner: the single saturated accent, the bird's orange beak. */
  earInner: number
  ink: number
}

function tonesFromPalette(palette: GardenPalette): RabbitTones {
  return {
    fur: lightenColor(palette.soil, 0.06),
    furLight: lightenColor(palette.soil, 0.5),
    belly: palette.cloud,
    // Warm pink from soil+cream, NOT plantPetal (see file header).
    earInner: warmer(mixColor(palette.soil, palette.cloud, 0.62), 0.28),
    ink: palette.ink,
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

/** Point in bake-canvas pixels. */
type Point = readonly [number, number]

type Shape = {
  /** Closed polygon in bake px. Detail shapes carry no outline. */
  points: readonly Point[]
  color: number
  /** Outlined silhouette part (body, ears) vs. flat detail (eye, tail). */
  outlined?: boolean
}

/** Regular polygon — used for eye, nose and tail so both paths share code. */
function circlePoly(cx: number, cy: number, r: number, steps = 14): Point[] {
  const pts: Point[] = []
  for (let i = 0; i < steps; i += 1) {
    const a = (i / steps) * Math.PI * 2
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r])
  }
  return pts
}

function pointInPoly(x: number, y: number, pts: readonly Point[]): boolean {
  let inside = false
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i += 1) {
    const [xi, yi] = pts[i]!
    const [xj, yj] = pts[j]!
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
      inside = !inside
    }
  }
  return inside
}

/** Shortest distance from a point to a polygon's edges, in bake px. */
function distToPolyEdge(x: number, y: number, pts: readonly Point[]): number {
  let best = Number.POSITIVE_INFINITY
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i += 1) {
    const [xi, yi] = pts[i]!
    const [xj, yj] = pts[j]!
    const dx = xj - xi
    const dy = yj - yi
    const len2 = dx * dx + dy * dy
    const t =
      len2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - xi) * dx + (y - yi) * dy) / len2))
    best = Math.min(best, Math.hypot(x - (xi + t * dx), y - (yi + t * dy)))
  }
  return best
}

function tracePoly(ctx: CanvasRenderingContext2D, pts: readonly Point[]): void {
  ctx.beginPath()
  ctx.moveTo(pts[0]![0], pts[0]![1])
  for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i]![0], pts[i]![1])
  ctx.closePath()
}

function drawShapes(
  ctx: CanvasRenderingContext2D,
  shapes: readonly Shape[],
  ink: number,
  lineWidth: number,
): void {
  const silhouette = shapes.filter((s) => s.outlined)
  ctx.lineJoin = "round"
  ctx.lineCap = "round"
  ctx.lineWidth = lineWidth
  ctx.strokeStyle = hexToCssColor(ink)
  // Outline first, under the fills: the stroke straddles the edge, so drawing
  // fills on top keeps it a clean outer rim instead of eating the interior.
  for (const s of silhouette) {
    tracePoly(ctx, s.points)
    ctx.stroke()
  }
  for (const s of shapes) {
    tracePoly(ctx, s.points)
    ctx.fillStyle = hexToCssColor(s.color)
    ctx.fill()
  }
}

function bufferFromShapes(
  shapes: readonly Shape[],
  ink: number,
  lineWidth: number,
): Texture {
  const half = lineWidth / 2
  const silhouette = shapes.filter((s) => s.outlined)
  return bufferTexture(RABBIT_BAKE_WIDTH, RABBIT_BAKE_HEIGHT, (x, y) => {
    const px = x + 0.5
    const py = y + 0.5
    let color = 0
    // Painter's order, last shape wins — mirrors the Canvas2D fill order.
    for (const s of shapes) {
      if (pointInPoly(px, py, s.points)) color = s.color
    }
    if (color !== 0) return color
    // Outside every fill: the outline ring still belongs to the sprite.
    for (const s of silhouette) {
      if (distToPolyEdge(px, py, s.points) <= half) return ink
    }
    return 0
  })
}

/**
 * Sitting rabbit, facing right. Compact haunch, small head, two upright ears
 * whose tips break past the body contour — the silhouette cue that reads as
 * "rabbit" before any detail is legible.
 */
function sitShapes(t: RabbitTones): Shape[] {
  const W = RABBIT_BAKE_WIDTH
  const H = RABBIT_BAKE_HEIGHT
  const p = (fx: number, fy: number): Point => [W * fx, H * fy]
  return [
    // Haunch + back + chest as one closed body.
    {
      outlined: true,
      color: t.fur,
      points: [
        p(0.76, 0.52), // muzzle
        p(0.81, 0.58),
        p(0.82, 0.7), // chest front
        p(0.79, 0.84),
        p(0.7, 0.92), // front paw
        p(0.44, 0.94),
        p(0.24, 0.91), // rump bottom
        p(0.12, 0.8),
        p(0.13, 0.66), // rump back
        p(0.22, 0.56),
        p(0.38, 0.51), // back line
        p(0.52, 0.49),
        p(0.62, 0.46), // nape
        p(0.71, 0.46), // forehead
      ],
    },
    // Ears — separate polygons so their tips overhang the body outline.
    {
      outlined: true,
      color: t.fur,
      points: [p(0.6, 0.49), p(0.55, 0.28), p(0.55, 0.13), p(0.635, 0.1), p(0.685, 0.25), p(0.7, 0.46)],
    },
    {
      outlined: true,
      color: t.fur,
      points: [p(0.73, 0.47), p(0.745, 0.26), p(0.81, 0.12), p(0.875, 0.145), p(0.855, 0.3), p(0.805, 0.49)],
    },
    // Head + chest highlight. The straight back edge is the point: one hard
    // value break across a large area, exactly how the bird separates its two
    // body blocks. A small patch would read as a stain instead.
    {
      color: t.furLight,
      points: [
        p(0.76, 0.52),
        p(0.81, 0.58),
        p(0.82, 0.7),
        p(0.79, 0.84),
        p(0.7, 0.92),
        p(0.55, 0.93),
        p(0.52, 0.6),
        p(0.55, 0.49),
        p(0.62, 0.46),
        p(0.71, 0.46),
      ],
    },
    // Hind leg — lifts the rump out of the flat body mass.
    {
      color: t.furLight,
      points: [
        p(0.3, 0.92),
        p(0.2, 0.87),
        p(0.16, 0.77),
        p(0.22, 0.68),
        p(0.33, 0.66),
        p(0.42, 0.74),
        p(0.44, 0.86),
        p(0.4, 0.93),
      ],
    },
    // Chest patch.
    {
      color: t.belly,
      points: [p(0.78, 0.78), p(0.79, 0.86), p(0.7, 0.92), p(0.6, 0.91), p(0.63, 0.79)],
    },
    // Ear inners — the one saturated accent.
    {
      color: t.earInner,
      points: [p(0.605, 0.46), p(0.585, 0.28), p(0.595, 0.17), p(0.638, 0.16), p(0.662, 0.27), p(0.668, 0.44)],
    },
    {
      color: t.earInner,
      points: [p(0.755, 0.45), p(0.765, 0.27), p(0.81, 0.18), p(0.845, 0.2), p(0.828, 0.31), p(0.795, 0.46)],
    },
    // Tail puff.
    { color: t.belly, points: circlePoly(W * 0.14, H * 0.71, W * 0.088) },
    // Eye — pure ink, no pupil or highlight (bird idiom).
    { color: t.ink, points: circlePoly(W * 0.695, H * 0.585, W * 0.058) },
    // Nose.
    { color: t.ink, points: circlePoly(W * 0.795, H * 0.615, W * 0.028) },
  ]
}

/**
 * Hop posture: body stretched forward and lifted, ears swept back, legs
 * extended. Like the bird's two frames, the whole body shifts — not just one
 * limb — so the change reads at small size.
 */
function hopShapes(t: RabbitTones): Shape[] {
  const W = RABBIT_BAKE_WIDTH
  const H = RABBIT_BAKE_HEIGHT
  const p = (fx: number, fy: number): Point => [W * fx, H * fy]
  return [
    {
      outlined: true,
      color: t.fur,
      points: [
        p(0.82, 0.42), // muzzle, lifted and forward
        p(0.87, 0.48),
        p(0.87, 0.58),
        p(0.8, 0.66), // front leg reaching
        p(0.66, 0.7),
        p(0.46, 0.73),
        p(0.28, 0.78), // rear leg trailing
        p(0.12, 0.75),
        p(0.1, 0.62),
        p(0.2, 0.53),
        p(0.4, 0.45), // stretched back
        p(0.6, 0.38),
        p(0.74, 0.35),
      ],
    },
    // Ears swept back over the body.
    {
      outlined: true,
      color: t.fur,
      points: [p(0.68, 0.38), p(0.5, 0.28), p(0.34, 0.22), p(0.31, 0.29), p(0.47, 0.36), p(0.65, 0.43)],
    },
    {
      outlined: true,
      color: t.fur,
      points: [p(0.75, 0.36), p(0.6, 0.22), p(0.47, 0.13), p(0.43, 0.19), p(0.55, 0.31), p(0.71, 0.41)],
    },
    // Head highlight — same large-area value break as the sitting frame.
    {
      color: t.furLight,
      points: [p(0.82, 0.42), p(0.87, 0.48), p(0.87, 0.58), p(0.8, 0.66), p(0.66, 0.7), p(0.62, 0.52), p(0.68, 0.4), p(0.74, 0.35)],
    },
    // Hind leg, extended.
    {
      color: t.furLight,
      points: [p(0.3, 0.77), p(0.18, 0.73), p(0.14, 0.65), p(0.22, 0.58), p(0.34, 0.58), p(0.42, 0.66), p(0.4, 0.75)],
    },
    // Chest patch.
    {
      color: t.belly,
      points: [p(0.83, 0.58), p(0.79, 0.66), p(0.68, 0.69), p(0.66, 0.6), p(0.75, 0.57)],
    },
    // Ear inners.
    {
      color: t.earInner,
      points: [p(0.66, 0.39), p(0.5, 0.3), p(0.37, 0.25), p(0.355, 0.29), p(0.49, 0.35), p(0.635, 0.42)],
    },
    {
      color: t.earInner,
      points: [p(0.73, 0.37), p(0.6, 0.25), p(0.49, 0.17), p(0.47, 0.205), p(0.57, 0.31), p(0.7, 0.4)],
    },
    // Tail puff.
    { color: t.belly, points: circlePoly(W * 0.12, H * 0.67, W * 0.088) },
    // Eye + nose.
    { color: t.ink, points: circlePoly(W * 0.785, H * 0.465, W * 0.058) },
    { color: t.ink, points: circlePoly(W * 0.855, H * 0.5, W * 0.028) },
  ]
}

function bakeFrame(shapes: readonly Shape[], ink: number): Texture {
  const lineWidth = RABBIT_BAKE_WIDTH * OUTLINE_FRACTION
  if (SKIP_CANVAS_BAKE) return bufferFromShapes(shapes, ink, lineWidth)
  const canvas = document.createElement("canvas")
  canvas.width = RABBIT_BAKE_WIDTH
  canvas.height = RABBIT_BAKE_HEIGHT
  const ctx = canvas.getContext("2d")
  if (!ctx) return bufferFromShapes(shapes, ink, lineWidth)
  drawShapes(ctx, shapes, ink, lineWidth)
  return textureFromCanvas(canvas)
}

export function buildRabbitSitTexture(palette: GardenPalette): Texture {
  const tones = tonesFromPalette(palette)
  return bakeFrame(sitShapes(tones), tones.ink)
}

export function buildRabbitHopTexture(palette: GardenPalette): Texture {
  const tones = tonesFromPalette(palette)
  return bakeFrame(hopShapes(tones), tones.ink)
}
