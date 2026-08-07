/**
 * Garden rabbit texture bake — sit + hop, drawn as a low-resolution PIXEL grid.
 *
 * The brief: the rabbits must look like they came out of the same game as the
 * existing birds, not like a nicer illustration scaled down. So this is
 * constructed at low resolution from the start — a 30×24 cell grid of integer
 * rectangles, upscaled with nearest-neighbour. Drawing something smooth and
 * shrinking it yields soft edges and a detail density the bird sprite does not
 * have.
 *
 * Measured from `bird-distant-wings-up.png` (259×146) and matched here:
 *  - two flat body blocks, light 21 % / dark 19 % of pixels, hard straight seam
 *  - no contour at all; contrast comes only from the value jump between blocks
 *  - pure black eyes, no pupil, no highlight
 *  - exactly one saturated accent under 2 % of pixels (the bird's beak)
 *  - ~13 relevant shapes in total
 *
 * Tones derive from `GardenPalette` (soil / cloud / ink) and are desaturated
 * toward the bird's grey-brown. The bird's own hex values live in a PNG, where
 * literals are fine; a procedural bake has to go through the palette. The ear
 * accent is NOT `plantPetal` — that maps to `--flower-battle-primary`, so a
 * themed garden would hand the rabbit red or blue ears. Anatomy must not ride
 * on the brand color.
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

/** Sprite grid in cells. One cell is one visible pixel block. */
export const RABBIT_BAKE_WIDTH = 30
export const RABBIT_BAKE_HEIGHT = 24
/**
 * Cells → logical px. The body spans 23 cells, so 2.0 puts it at ~46 logical
 * px — inside the birds' 36–54 px range (`BIRD_SCALE_RANGE` on a 259 px
 * texture). Ears reach above that box on purpose.
 */
export const RABBIT_DISPLAY_SCALE = 2.0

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

/** Linear blend from `a` to `b`. */
function mixColor(a: number, b: number, t: number): number {
  const [ar, ag, ab] = channels(a)
  const [br, bg, bb] = channels(b)
  return pack(ar + (br - ar) * t, ag + (bg - ag) * t, ab + (bb - ab) * t)
}

/** Pull a color toward its own luminance — the bird's fur is grey-brown, not tan. */
function desaturate(color: number, amount: number): number {
  const [r, g, b] = channels(color)
  const l = 0.299 * r + 0.587 * g + 0.114 * b
  return pack(r + (l - r) * amount, g + (l - g) * amount, b + (l - b) * amount)
}

/** Push a color toward warm pink by lifting red and trimming blue. */
function warmer(color: number, amount: number): number {
  const [r, g, b] = channels(color)
  return pack(r + (255 - r) * amount, g - g * amount * 0.25, b - b * amount * 0.45)
}

interface RabbitTones {
  /** Rear body block — the dark half of the value pair. */
  dark: number
  /** Head block — the light half. */
  light: number
  /** Feet, matching the bird's darkest tone. */
  foot: number
  /** Tail puff. */
  tail: number
  /** Ear inner and nose: the single saturated accent. */
  pink: number
  eye: number
}

function tonesFromPalette(palette: GardenPalette): RabbitTones {
  const tan = mixColor(palette.soil, palette.cloud, 0.28)
  const tanLight = mixColor(palette.soil, palette.cloud, 0.6)
  return {
    dark: desaturate(tan, 0.45),
    light: desaturate(tanLight, 0.4),
    foot: desaturate(mixColor(palette.soil, palette.ink, 0.55), 0.3),
    tail: palette.cloud,
    pink: warmer(mixColor(palette.soil, palette.cloud, 0.6), 0.42),
    eye: palette.ink,
  }
}

function applyPixelScaleMode(texture: Texture): Texture {
  // Blocks must stay blocks — bilinear upscaling is exactly what would make
  // this read as "modern" next to the bird PNG.
  if (texture.source) texture.source.scaleMode = "nearest"
  return texture
}

function textureFromCanvas(canvas: HTMLCanvasElement): Texture {
  try {
    return applyPixelScaleMode(Texture.from(canvas))
  } catch (err) {
    console.warn(
      "[GardenRabbitTextures] Texture.from(canvas) failed, falling back:",
      err,
    )
    return applyPixelScaleMode(
      new Texture({
        source: TextureSource.from({
          resource: canvas,
          width: canvas.width,
          height: canvas.height,
        }),
      }),
    )
  }
}

/** `[x, y, w, h]` in grid cells. */
type Cell = readonly [number, number, number, number]
type Block = { rect: Cell; color: number }

/**
 * Sitting rabbit, facing right. Two flat body blocks with a straight vertical
 * seam (the bird's idiom), upright ears breaking the body outline, three feet,
 * two black eyes, one pink nose, one pale tail.
 */
function sitBlocks(t: RabbitTones): Block[] {
  return [
    // Ears — they clear the body, so the silhouette reads before any detail.
    { rect: [15, 0, 4, 10], color: t.dark },
    { rect: [21, 0, 4, 10], color: t.dark },
    { rect: [16, 2, 2, 6], color: t.pink },
    { rect: [22, 2, 2, 6], color: t.pink },
    // Tail, poking out behind the rump.
    { rect: [1, 12, 4, 5], color: t.tail },
    // Rear body block (dark) and head block (light), hard seam between them.
    { rect: [4, 9, 13, 10], color: t.dark },
    { rect: [17, 8, 10, 11], color: t.light },
    // Feet.
    { rect: [5, 19, 4, 2], color: t.foot },
    { rect: [11, 19, 4, 2], color: t.foot },
    { rect: [18, 19, 4, 2], color: t.foot },
    // Eyes — flat black, no pupil or highlight.
    { rect: [20, 12, 1, 2], color: t.eye },
    { rect: [24, 12, 1, 2], color: t.eye },
    // Nose.
    { rect: [22, 15, 2, 2], color: t.pink },
  ]
}

/**
 * Hop frame. Like the bird's two frames, the whole body shifts rather than one
 * limb moving: everything rises a cell, the ears tilt back, the feet tuck in.
 */
function hopBlocks(t: RabbitTones): Block[] {
  return [
    // Ears swept back — the rear one leans further than the front one.
    { rect: [13, 1, 4, 9], color: t.dark },
    { rect: [19, 0, 4, 10], color: t.dark },
    { rect: [14, 3, 2, 5], color: t.pink },
    { rect: [20, 2, 2, 6], color: t.pink },
    { rect: [1, 11, 4, 5], color: t.tail },
    { rect: [4, 8, 13, 10], color: t.dark },
    { rect: [17, 7, 10, 11], color: t.light },
    // Feet tucked: two under the body instead of three spread out.
    { rect: [7, 18, 5, 2], color: t.foot },
    { rect: [17, 18, 5, 2], color: t.foot },
    { rect: [20, 11, 1, 2], color: t.eye },
    { rect: [24, 11, 1, 2], color: t.eye },
    { rect: [22, 14, 2, 2], color: t.pink },
  ]
}

function bufferFromBlocks(blocks: readonly Block[]): Texture {
  const w = RABBIT_BAKE_WIDTH
  const h = RABBIT_BAKE_HEIGHT
  const buf = new Uint8Array(w * h * 4)
  for (const { rect, color } of blocks) {
    const [bx, by, bw, bh] = rect
    for (let y = by; y < by + bh; y += 1) {
      for (let x = bx; x < bx + bw; x += 1) {
        if (x < 0 || y < 0 || x >= w || y >= h) continue
        const i = (y * w + x) * 4
        buf[i] = (color >> 16) & 0xff
        buf[i + 1] = (color >> 8) & 0xff
        buf[i + 2] = color & 0xff
        buf[i + 3] = 0xff
      }
    }
  }
  return applyPixelScaleMode(
    new Texture({
      source: TextureSource.from({ resource: buf, width: w, height: h }),
    }),
  )
}

function bakeFrame(blocks: readonly Block[]): Texture {
  if (SKIP_CANVAS_BAKE) return bufferFromBlocks(blocks)
  const canvas = document.createElement("canvas")
  canvas.width = RABBIT_BAKE_WIDTH
  canvas.height = RABBIT_BAKE_HEIGHT
  const ctx = canvas.getContext("2d")
  if (!ctx) return bufferFromBlocks(blocks)
  for (const { rect, color } of blocks) {
    ctx.fillStyle = hexToCssColor(color)
    ctx.fillRect(rect[0], rect[1], rect[2], rect[3])
  }
  return textureFromCanvas(canvas)
}

export function buildRabbitSitTexture(palette: GardenPalette): Texture {
  return bakeFrame(sitBlocks(tonesFromPalette(palette)))
}

export function buildRabbitHopTexture(palette: GardenPalette): Texture {
  return bakeFrame(hopBlocks(tonesFromPalette(palette)))
}
