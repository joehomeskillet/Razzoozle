/**
 * Jungle layer builders (pyr-p3-a3, polished PY-V2 visual-polish pass).
 *
 * Three silhouette layers providing visual depth, FLB-idiom (Garden scene:
 * `flower-battle/rendering/gardenLayers.ts`) staggering — round/cone tree
 * crowns fern/ferns, ground scatter (grass, rocks, bushes, flower dots):
 * - buildJungleFarLayer: hazy horizon tree line (jungleFar, lightened + faded).
 * - buildJungleMidLayer: mid-ground tree row + foliage band (jungleMid).
 * - buildJungleForegroundLayer: near foreground ferns + full ground scatter
 *   (jungleNear, darkest/most saturated — reads closest to camera).
 *
 * All colors resolve from PyramidPalette tokens only (no hex literals); the
 * `darkenColor`/`lightenColor` helpers below derive shades from those tokens
 * (same local-helper pattern as gardenLayers.ts). Irregularity (tree jitter)
 * uses `createSeededRandom` — never `Math.random`.
 *
 * Contract: docs/design/pyramid-wps/contracts/client-contract.md §3.
 * Layer labels (`layer-jungle-far` / `-mid` / `-foreground`) and exported
 * signatures are frozen — see docs/design/visual-polish-wps.md (PY-V2).
 */

import { Container, Graphics } from "pixi.js"

import { createSeededRandom } from "../../_core/random"
import type { PyramidPalette } from "./pyramidPalette"
import { PYRAMID_LOGICAL } from "./stepMath"

/** Darken a Pixi 0xRRGGBB color by scaling each channel toward black. */
function darkenColor(color: number, factor: number): number {
  const red = Math.round(((color >> 16) & 0xff) * factor)
  const green = Math.round(((color >> 8) & 0xff) * factor)
  const blue = Math.round((color & 0xff) * factor)
  return (red << 16) | (green << 8) | blue
}

/** Lighten a Pixi 0xRRGGBB color by blending each channel toward white. */
function lightenColor(color: number, factor: number): number {
  const red = Math.round(((color >> 16) & 0xff) + (255 - ((color >> 16) & 0xff)) * factor)
  const green = Math.round(((color >> 8) & 0xff) + (255 - ((color >> 8) & 0xff)) * factor)
  const blue = Math.round((color & 0xff) + (255 - (color & 0xff)) * factor)
  return (red << 16) | (green << 8) | blue
}

type TreeCrownKind = "round" | "cone"

interface TreeSpec {
  /** Horizontal position as a fraction of PYRAMID_LOGICAL.width. */
  xFrac: number
  kind: TreeCrownKind
  height: number
  radius: number
}

/**
 * Draw one round- or cone-crowned tree silhouette (trunk + crown) into `g`.
 * Cone crowns use a quadratic bulge on each flank (organic edge) instead of
 * a stiff triangle.
 */
function drawTree(
  g: Graphics,
  x: number,
  groundY: number,
  height: number,
  radius: number,
  kind: TreeCrownKind,
  crownColor: number,
  trunkColor: number,
): void {
  const trunkHeight = height * 0.24
  const trunkWidth = Math.max(4, radius * 0.24)
  const trunkTop = groundY - trunkHeight
  g.roundRect(x - trunkWidth / 2, trunkTop, trunkWidth, trunkHeight, trunkWidth * 0.3)
  g.fill({ color: trunkColor, alpha: 0.9 })

  const crownHeight = height - trunkHeight
  if (kind === "round") {
    g.ellipse(x, trunkTop - crownHeight * 0.55, radius, crownHeight * 0.55)
    g.fill({ color: crownColor })
  } else {
    const apexY = trunkTop - crownHeight
    const flankCtrlY = trunkTop - crownHeight * 0.5
    g.moveTo(x - radius, trunkTop)
    g.quadraticCurveTo(x - radius * 0.35, flankCtrlY, x, apexY)
    g.quadraticCurveTo(x + radius * 0.35, flankCtrlY, x + radius, trunkTop)
    g.closePath()
    g.fill({ color: crownColor })
  }
}

/** Far tree row — smallest, edge-inclusive so the margins beside the
 *  pyramid stay populated instead of reading empty. */
const FAR_TREES: readonly TreeSpec[] = [
  { xFrac: 0.03, kind: "round", height: 100, radius: 34 },
  { xFrac: 0.13, kind: "cone", height: 120, radius: 30 },
  { xFrac: 0.23, kind: "round", height: 90, radius: 32 },
  { xFrac: 0.34, kind: "cone", height: 130, radius: 34 },
  { xFrac: 0.45, kind: "round", height: 105, radius: 36 },
  { xFrac: 0.56, kind: "cone", height: 115, radius: 30 },
  { xFrac: 0.67, kind: "round", height: 95, radius: 32 },
  { xFrac: 0.78, kind: "cone", height: 125, radius: 34 },
  { xFrac: 0.88, kind: "round", height: 100, radius: 34 },
  { xFrac: 0.96, kind: "cone", height: 110, radius: 28 },
]

/** Mid tree row — taller & closer than the far row, sparser placement. */
const MID_TREES: readonly TreeSpec[] = [
  { xFrac: 0.05, kind: "cone", height: 170, radius: 50 },
  { xFrac: 0.19, kind: "round", height: 155, radius: 54 },
  { xFrac: 0.35, kind: "cone", height: 180, radius: 48 },
  { xFrac: 0.5, kind: "round", height: 160, radius: 52 },
  { xFrac: 0.65, kind: "cone", height: 175, radius: 50 },
  { xFrac: 0.81, kind: "round", height: 150, radius: 54 },
  { xFrac: 0.95, kind: "cone", height: 165, radius: 46 },
]

/**
 * Far jungle — hazy horizon: a soft bezier ridge silhouette plus a row of
 * small round/cone tree crowns, lightened + faded for depth (fern = heller/
 * entsättigter than the nearer layers, per FLB checklist §2).
 */
export function buildJungleFarLayer(palette: PyramidPalette): Container {
  const layer = new Container()
  layer.label = "layer-jungle-far"
  const w = PYRAMID_LOGICAL.width
  const h = PYRAMID_LOGICAL.height
  const rng = createSeededRandom(0x4a51)

  const ridge = new Graphics()
  ridge.label = "jungleRidgeFar"
  ridge.moveTo(0, h * 0.58)
  ridge.bezierCurveTo(w * 0.15, h * 0.5, w * 0.32, h * 0.6, w * 0.48, h * 0.52)
  ridge.bezierCurveTo(w * 0.64, h * 0.46, w * 0.82, h * 0.58, w, h * 0.52)
  ridge.lineTo(w, h * 0.64)
  ridge.lineTo(0, h * 0.64)
  ridge.closePath()
  ridge.fill({ color: lightenColor(palette.jungleFar, 0.18), alpha: 0.55 })
  layer.addChild(ridge)

  const crownColor = lightenColor(palette.jungleFar, 0.1)
  const trunkColor = darkenColor(crownColor, 0.55)
  const trees = new Graphics()
  trees.label = "jungleTreesFar"
  for (const spec of FAR_TREES) {
    const x = w * spec.xFrac + rng.range(-14, 14)
    const groundY = h * 0.6 + rng.range(-6, 6)
    const height = spec.height + rng.range(-10, 10)
    const radius = spec.radius + rng.range(-4, 4)
    drawTree(trees, x, groundY, height, radius, spec.kind, crownColor, trunkColor)
  }
  trees.alpha = 0.8
  layer.addChild(trees)

  return layer
}

/**
 * Mid jungle — mid-ground foliage band plus a taller, denser row of tree
 * crowns (medium tone/opacity — between the hazy far row and the dark near
 * foreground).
 */
export function buildJungleMidLayer(palette: PyramidPalette): Container {
  const layer = new Container()
  layer.label = "layer-jungle-mid"
  const w = PYRAMID_LOGICAL.width
  const h = PYRAMID_LOGICAL.height
  const rng = createSeededRandom(0x6d1e)

  const foliage = new Graphics()
  foliage.label = "jungleFoliageMid"
  foliage.moveTo(0, h * 0.68)
  foliage.bezierCurveTo(w * 0.14, h * 0.6, w * 0.3, h * 0.7, w * 0.46, h * 0.62)
  foliage.bezierCurveTo(w * 0.62, h * 0.56, w * 0.8, h * 0.68, w, h * 0.6)
  foliage.lineTo(w, h * 0.8)
  foliage.lineTo(0, h * 0.8)
  foliage.closePath()
  foliage.fill({ color: palette.jungleMid, alpha: 0.88 })
  layer.addChild(foliage)

  const trunkColor = darkenColor(palette.jungleMid, 0.5)
  const trees = new Graphics()
  trees.label = "jungleTreesMid"
  for (let i = 0; i < MID_TREES.length; i += 1) {
    const spec = MID_TREES[i]!
    const x = w * spec.xFrac + rng.range(-18, 18)
    const groundY = h * 0.68 + rng.range(-8, 8)
    const height = spec.height + rng.range(-14, 14)
    const radius = spec.radius + rng.range(-6, 6)
    // Alternate a touch lighter/darker per tree so the row doesn't read flat.
    const crownColor =
      i % 2 === 0 ? lightenColor(palette.jungleMid, 0.05) : darkenColor(palette.jungleMid, 0.92)
    drawTree(trees, x, groundY, height, radius, spec.kind, crownColor, trunkColor)
  }
  layer.addChild(trees)

  return layer
}

/** Draw one small fern/frond cluster — 3 curved blades fanning upward. */
function drawFern(g: Graphics, x: number, baseY: number, scale: number, color: number): void {
  const length = 42 * scale
  for (const angle of [-0.5, 0, 0.5]) {
    const ctrlX = x + Math.sin(angle) * length * 0.3
    const ctrlY = baseY - length * 0.55
    const tipX = x + Math.sin(angle) * length * 0.55
    const tipY = baseY - length
    g.moveTo(x, baseY)
    g.quadraticCurveTo(ctrlX, ctrlY, tipX, tipY)
    g.stroke({ color, width: 5 * scale, alpha: 0.92 })
  }
}

/** Draw one small ground-hugging grass tuft (flattened ellipse blade). */
function drawGrassTuft(g: Graphics, x: number, y: number, scale: number, color: number): void {
  g.ellipse(x, y, 16 * scale, 5 * scale)
  g.fill({ color, alpha: 0.8 })
}

/** Draw one small rounded stone with a faint ink contour (alpha ≤ 0.35). */
function drawRock(g: Graphics, x: number, y: number, w: number, palette: PyramidPalette): void {
  g.ellipse(x, y, w, w * 0.55)
  g.fill({ color: palette.stoneShade })
  g.stroke({ color: palette.ink, width: 1.5, alpha: 0.3 })
}

/** Draw one small bush clump — three overlapping ellipses. */
function drawBushClump(g: Graphics, x: number, y: number, color: number): void {
  g.ellipse(x - 14, y, 24, 15)
  g.ellipse(x + 14, y, 24, 15)
  g.ellipse(x, y - 9, 28, 18)
  g.fill({ color, alpha: 0.92 })
}

/** Draw one sparse blossom accent — a tiny two-dot color pop. */
function drawFlowerAccent(g: Graphics, x: number, y: number, color: number): void {
  g.circle(x, y, 5)
  g.fill({ color, alpha: 0.95 })
  g.circle(x + 8, y - 3, 3.5)
  g.fill({ color, alpha: 0.85 })
}

/** Fern cluster placements (x fraction of width, y fraction of height, scale). */
const FERN_PLACEMENTS: readonly [number, number, number][] = [
  [0.02, 0.79, 1.1],
  [0.09, 0.775, 0.9],
  [0.2, 0.785, 1.0],
  [0.33, 0.78, 0.85],
  [0.5, 0.785, 1.05],
  [0.63, 0.78, 0.9],
  [0.77, 0.785, 1.0],
  [0.89, 0.775, 0.95],
  [0.97, 0.79, 1.1],
]

/** Ground-scatter grass tuft placements — dense coverage across the band. */
const GRASS_TUFT_PLACEMENTS: readonly [number, number, number][] = [
  [0.04, 0.83, 0.9],
  [0.11, 0.88, 1.05],
  [0.18, 0.82, 0.85],
  [0.25, 0.9, 1.0],
  [0.31, 0.85, 0.95],
  [0.38, 0.93, 1.1],
  [0.44, 0.86, 0.9],
  [0.52, 0.96, 1.05],
  [0.58, 0.84, 0.95],
  [0.65, 0.91, 1.0],
  [0.71, 0.87, 0.9],
  [0.76, 0.95, 1.1],
  [0.82, 0.83, 0.95],
  [0.88, 0.9, 1.0],
  [0.93, 0.86, 0.9],
  [0.98, 0.93, 1.05],
]

/** Rock placements — mostly toward the margins so they read against the trunk of the scene. */
const ROCK_PLACEMENTS: readonly [number, number, number][] = [
  [0.05, 0.9, 20],
  [0.16, 0.95, 16],
  [0.84, 0.94, 18],
  [0.94, 0.89, 22],
  [0.45, 0.97, 14],
]

/** Bush clump placements — fill the empty flanks beside the pyramid first. */
const BUSH_PLACEMENTS: readonly [number, number][] = [
  [0.03, 0.87],
  [0.13, 0.92],
  [0.87, 0.91],
  [0.96, 0.86],
  [0.6, 0.95],
]

/** Sparse blossom accent placements — small color pops among the scatter. */
const FLOWER_PLACEMENTS: readonly [number, number][] = [
  [0.07, 0.885],
  [0.22, 0.94],
  [0.4, 0.9],
  [0.68, 0.885],
  [0.85, 0.935],
  [0.91, 0.87],
]

/**
 * Jungle foreground — near foreground dense vegetation. Opaque base band at
 * the frame bottom (unchanged footprint), with ferns/fronds along its top
 * edge and full-band ground scatter (grass, rocks, bushes, flower accents)
 * so the near layer never reads as a flat plate.
 */
export function buildJungleForegroundLayer(palette: PyramidPalette): Container {
  const layer = new Container()
  layer.label = "layer-jungle-foreground"
  const w = PYRAMID_LOGICAL.width
  const h = PYRAMID_LOGICAL.height

  const foliageFore = new Graphics()
  foliageFore.label = "foliageForeground"
  foliageFore.rect(0, h * 0.78, w, h * 0.22)
  foliageFore.fill({ color: palette.jungleNear })
  layer.addChild(foliageFore)

  const ferns = new Graphics()
  ferns.label = "jungleFerns"
  const fernColorA = lightenColor(palette.jungleNear, 0.15)
  const fernColorB = palette.jungleMid
  for (let i = 0; i < FERN_PLACEMENTS.length; i += 1) {
    const [xFrac, yFrac, scale] = FERN_PLACEMENTS[i]!
    drawFern(ferns, w * xFrac, h * yFrac, scale, i % 2 === 0 ? fernColorA : fernColorB)
  }
  layer.addChild(ferns)

  const scatter = new Graphics()
  scatter.label = "jungleGroundScatter"
  const tuftColorA = palette.jungleMid
  const tuftColorB = darkenColor(palette.jungleNear, 0.7)
  for (let i = 0; i < GRASS_TUFT_PLACEMENTS.length; i += 1) {
    const [xFrac, yFrac, scale] = GRASS_TUFT_PLACEMENTS[i]!
    drawGrassTuft(scatter, w * xFrac, h * yFrac, scale, i % 2 === 0 ? tuftColorA : tuftColorB)
  }
  for (const [xFrac, yFrac, radius] of ROCK_PLACEMENTS) {
    drawRock(scatter, w * xFrac, h * yFrac, radius, palette)
  }
  const bushColor = darkenColor(palette.jungleMid, 0.85)
  for (const [xFrac, yFrac] of BUSH_PLACEMENTS) {
    drawBushClump(scatter, w * xFrac, h * yFrac, bushColor)
  }
  const flowerColors = [palette.gold, palette.torch, palette.jade]
  for (let i = 0; i < FLOWER_PLACEMENTS.length; i += 1) {
    const [xFrac, yFrac] = FLOWER_PLACEMENTS[i]!
    drawFlowerAccent(scatter, w * xFrac, h * yFrac, flowerColors[i % flowerColors.length]!)
  }
  layer.addChild(scatter)

  return layer
}
