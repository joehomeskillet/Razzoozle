/**
 * Ordered trench layers (Deep-Sea scene wave 3, Task 4; visual polish
 * wave DS-V1, docs/design/visual-polish-wps.md).
 *
 * - Child order is the z-order contract tested by TrenchScene tests.
 * - Procedural Graphics only — no sprites/assets/textures/filters.
 * - All colors are pulled from the resolved `DeepSeaPalette` (no hex
 *   literals); tints/shades are derived locally via darken/lighten helpers.
 * - Any positional irregularity (kelp sway, coral blade length, stone
 *   scatter) is driven by `SeededRandom` with a fixed literal seed per
 *   feature — deterministic across renders, never `Math.random`.
 *
 * Pattern source: flower-battle/rendering/gardenLayers.ts (builder-per-layer
 * + stable ordered-list idiom; bezier silhouette staffelung; alpha-falloff
 * glow via stacked circles) and pyramid/rendering/buildPyramidStructure.ts
 * (fixed-seed `createSeededRandom` for deterministic scatter).
 */

import { Container, Graphics, Sprite, Texture } from "pixi.js"

import { createSeededRandom, type SeededRandom } from "../../_core/random"
import type { DeepSeaPalette } from "./deepSeaPalette"
import { sectionBaseX, SECTION_WIDTH } from "./trenchWorld"

/** Fixed logical trench viewport (design §3: 16:9 presenter canvas). */
export const TRENCH_LOGICAL_WIDTH = 1920
export const TRENCH_LOGICAL_HEIGHT = 1080

export const TRENCH_LAYER_LABELS = [
  "layer-water-gradient",
  "layer-light-rays",
  "layer-far-rock",
  "layer-bio-decor",
  "layer-predators",
  "layer-player-fish",
  "layer-bubbles",
  "layer-particles",
  "layer-foreground",
  "layer-presenter-hud",
] as const

export type TrenchLayerLabel = (typeof TRENCH_LAYER_LABELS)[number]

export interface TrenchLayerTextures {
  coral: Texture[]
  kelp: Texture[]
  terrain: Texture[]
  decor: Texture[]
}

export interface TrenchLayerSet {
  waterGradient: Container
  lightRays: Container
  farRock: Container
  bioDecor: Container
  predators: Container
  playerFish: Container
  bubbles: Container
  particles: Container
  foreground: Container
  presenterHud: Container
  /** Stable ordered list matching TRENCH_LAYER_LABELS. */
  ordered: Container[]
}

/* ─────────────────────────────────────────────────────────────────────────
 * Color helpers — derive tints/shades from palette tokens only. Kept local
 * (no shared export) to match the established per-file pattern used by
 * gardenLayers.ts / GardenParticleController.
 * ────────────────────────────────────────────────────────────────────── */
function darkenColor(color: number, factor: number): number {
  const red = Math.round(((color >> 16) & 0xff) * factor)
  const green = Math.round(((color >> 8) & 0xff) * factor)
  const blue = Math.round((color & 0xff) * factor)
  return (red << 16) | (green << 8) | blue
}

function lightenColor(color: number, factor: number): number {
  const red = Math.round(((color >> 16) & 0xff) + (255 - ((color >> 16) & 0xff)) * factor)
  const green = Math.round(((color >> 8) & 0xff) + (255 - ((color >> 8) & 0xff)) * factor)
  const blue = Math.round((color & 0xff) + (255 - (color & 0xff)) * factor)
  return (red << 16) | (green << 8) | blue
}

/**
 * Paint a soft vertical fade of `color` from `yTop` down to `yBottom`,
 * anchored at the top and thinning out toward the bottom. Uses `steps`
 * stacked translucent rects (no Pixi gradient fill, no filters) so the
 * accumulated alpha reads as a smooth falloff instead of a hard edge.
 * Callers paint zones back-to-front over a solid base fill so overlapping
 * zones blend into one continuous multi-tone gradient.
 */
function paintSoftVerticalFade(
  g: Graphics,
  yTop: number,
  yBottom: number,
  width: number,
  color: number,
  steps: number,
): void {
  const totalH = yBottom - yTop
  if (totalH <= 0 || steps <= 0) return
  const alphaPerStep = 1 / steps
  for (let i = 0; i < steps; i += 1) {
    const h = totalH * (1 - i / steps)
    g.rect(0, yTop, width, h)
    g.fill({ color, alpha: alphaPerStep })
  }
}

/* ─────────────────────────────────────────────────────────────────────────
 * Water gradient — multi-stage vertical fade (top → mid → deep) built from
 * overlapping stacked-alpha zones instead of three hard-edged bands.
 * ────────────────────────────────────────────────────────────────────── */
export function buildWaterGradientLayer(palette: DeepSeaPalette): Container {
  const layer = new Container()
  layer.label = "layer-water-gradient"
  const w = TRENCH_LOGICAL_WIDTH
  const h = TRENCH_LOGICAL_HEIGHT

  const g = new Graphics()
  g.label = "waterGradient"

  // Solid deep base — every fade above resolves cleanly to the darkest
  // tone at the trench floor no matter how many translucent zones stack.
  g.rect(0, 0, w, h)
  g.fill({ color: palette.waterDeep })

  // Mid tone rises from the base and thins out by ~72% depth.
  paintSoftVerticalFade(g, 0, h * 0.72, w, palette.waterMid, 7)
  // Sunlit surface tone fades out earlier (~38% depth), overlapping the mid
  // zone so the seam between the two never reads as a hard band edge.
  paintSoftVerticalFade(g, 0, h * 0.38, w, palette.waterTop, 6)

  layer.addChild(g)
  return layer
}

/* ─────────────────────────────────────────────────────────────────────────
 * Light rays — slanted trapezoid shafts, each with a wide dim outer halo
 * and a narrower brighter inner core (two brightness tiers = alpha
 * falloff without a blur filter). Seeded jitter keeps the row organic.
 * ────────────────────────────────────────────────────────────────────── */
const LIGHT_RAY_COUNT = 4
const LIGHT_RAY_WIDTH = 90
const LIGHT_RAY_SLANT = 140
const LIGHT_RAY_DEPTH_RATIO = 0.7
const LIGHT_RAY_ALPHA_OUTER = 0.08
const LIGHT_RAY_ALPHA_INNER = 0.2
const LIGHT_RAY_SEED = 0x71ba5

function drawRayTrapezoid(
  layer: Container,
  topX: number,
  topWidth: number,
  slant: number,
  bottomY: number,
  color: number,
  alpha: number,
  label: string,
): void {
  const ray = new Graphics()
  ray.label = label
  ray.moveTo(topX, 0)
  ray.lineTo(topX + topWidth, 0)
  ray.lineTo(topX + topWidth - slant, bottomY)
  ray.lineTo(topX - slant, bottomY)
  ray.closePath()
  ray.fill({ color, alpha })
  layer.addChild(ray)
}

export function buildLightRaysLayer(palette: DeepSeaPalette): Container {
  const layer = new Container()
  layer.label = "layer-light-rays"
  const w = TRENCH_LOGICAL_WIDTH
  const rayBottom = TRENCH_LOGICAL_HEIGHT * LIGHT_RAY_DEPTH_RATIO
  const rng = createSeededRandom(LIGHT_RAY_SEED)

  for (let i = 0; i < LIGHT_RAY_COUNT; i += 1) {
    const jitter = rng.range(-24, 24)
    const scale = rng.range(0.85, 1.15)
    const topX = w * (0.15 + i * 0.22) + jitter
    const outerWidth = LIGHT_RAY_WIDTH * scale
    const innerWidth = outerWidth * 0.5
    const slant = LIGHT_RAY_SLANT * scale

    drawRayTrapezoid(
      layer,
      topX,
      outerWidth,
      slant,
      rayBottom,
      palette.lightRay,
      LIGHT_RAY_ALPHA_OUTER,
      `lightRay-outer-${i}`,
    )
    drawRayTrapezoid(
      layer,
      topX + (outerWidth - innerWidth) / 2,
      innerWidth,
      slant * 0.6,
      rayBottom * 0.8,
      palette.lightRay,
      LIGHT_RAY_ALPHA_INNER,
      `lightRay-inner-${i}`,
    )
  }

  return layer
}

/* ─────────────────────────────────────────────────────────────────────────
 * Far rock — two silhouette ridges with organic bezier edges (far, lighter/
 * behind; near, darker/front), plus seafloor decor (sand wave, stone
 * scatter, starfish/shell landmarks) riding the near ridge's bottom edge.
 * ────────────────────────────────────────────────────────────────────── */
const SEAFLOOR_SEED = 0x5ea1f0

/* Seafloor decoration configuration: stone scatter and shell/starfish density
 * controlled by named constants to allow easy tuning. All positions/sizes/rotations
 * derived from seeded RNG (never Math.random). */
const SEAFLOOR_STONE_COUNT = 32
const SEAFLOOR_STONE_SIZES = [0.8, 1.0, 1.3] as const // Scale factors for 3 size tiers
const SEAFLOOR_DECOR_COUNT = 16 // Total starfish/shell spots
const SEAFLOOR_DECOR_SIZES = [0.75, 1.0, 1.25] as const // Scale factors for 3 size tiers

function drawStarfish(
  layer: Container,
  cx: number,
  cy: number,
  color: number,
  scale: number = 1.0,
  rotationDeg: number = 0,
): void {
  const g = new Graphics()
  g.label = `seafloor-starfish-${Math.round(cx)}`
  const outerR = 11 * scale
  const innerR = 4.5 * scale
  const points = 5
  const rotationRad = (rotationDeg * Math.PI) / 180
  for (let i = 0; i <= points * 2; i += 1) {
    const r = i % 2 === 0 ? outerR : innerR
    const a = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2 + rotationRad
    const x = cx + Math.cos(a) * r
    const y = cy + Math.sin(a) * r
    if (i === 0) g.moveTo(x, y)
    else g.lineTo(x, y)
  }
  g.closePath()
  g.fill({ color, alpha: 0.55 })
  layer.addChild(g)
}

function drawShell(
  layer: Container,
  cx: number,
  cy: number,
  color: number,
  scale: number = 1.0,
  rotationDeg: number = 0,
): void {
  const g = new Graphics()
  g.label = `seafloor-shell-${Math.round(cx)}`
  const shellW = 16 * scale
  const shellH = 10 * scale
  const rotationRad = (rotationDeg * Math.PI) / 180

  // Helper to rotate point around shell center
  const rotatePoint = (px: number, py: number): [number, number] => {
    const cos = Math.cos(rotationRad)
    const sin = Math.sin(rotationRad)
    return [px * cos - py * sin, px * sin + py * cos]
  }

  const [p1x, p1y] = rotatePoint(-shellW / 2, 0)
  const [p2x, p2y] = rotatePoint(-shellW / 2, -shellH)
  const [p3x, p3y] = rotatePoint(shellW / 2, -shellH)
  const [p4x, p4y] = rotatePoint(shellW / 2, 0)
  const [p5x, p5y] = rotatePoint(shellW / 4, shellH * 0.3)
  const [p6x, p6y] = rotatePoint(-shellW / 4, shellH * 0.3)

  g.moveTo(cx + p1x, cy + p1y)
  g.bezierCurveTo(
    cx + p2x,
    cy + p2y,
    cx + p3x,
    cy + p3y,
    cx + p4x,
    cy + p4y,
  )
  g.bezierCurveTo(cx + p5x, cy + p5y, cx + p6x, cy + p6y, cx + p1x, cy + p1y)
  g.closePath()
  g.fill({ color, alpha: 0.5 })
  // Fluting ribs — darker tone of the same fill, low alpha (rule: contours
  // are a tint of the fill, never a black outline).
  for (let i = -1; i <= 1; i += 1) {
    const [ribStartX, ribStartY] = rotatePoint(0, -shellH * 0.85)
    const [ribEndX, ribEndY] = rotatePoint(i * (shellW * 0.28), -shellH * 0.1)
    g.moveTo(cx + ribStartX, cy + ribStartY)
    g.lineTo(cx + ribEndX, cy + ribEndY)
  }
  g.stroke({ color: darkenColor(color, 0.55), width: 1, alpha: 0.4 })
  layer.addChild(g)
}

function paintSeafloorDecor(
  layer: Container,
  palette: DeepSeaPalette,
  sectionIndex: number = 0,
  terrainTextures?: Texture[],
  decorTextures?: Texture[],
): void {
  const w = TRENCH_LOGICAL_WIDTH
  const h = TRENCH_LOGICAL_HEIGHT
  const sectionSeed = SEAFLOOR_SEED ^ (sectionIndex * 0x10000)
  const rng = createSeededRandom(sectionSeed)
  const sandColor = lightenColor(palette.rockFar, 0.4)
  const stoneColor = darkenColor(palette.rock, 0.25)

  // Sand wave line — a shallow bezier ribbon riding just above the rock
  // silhouette's bottom edge. Always paint procedurally; no sprite alternative.
  const sand = new Graphics()
  sand.label = "seafloor-sand"
  const sandTop = h * 0.955
  sand.moveTo(0, h)
  sand.lineTo(0, sandTop)
  sand.bezierCurveTo(w * 0.15, sandTop - 10, w * 0.3, sandTop + 12, w * 0.5, sandTop - 6)
  sand.bezierCurveTo(w * 0.7, sandTop - 18, w * 0.85, sandTop + 8, w, sandTop - 4)
  sand.lineTo(w, h)
  sand.closePath()
  sand.fill({ color: sandColor, alpha: 0.9 })
  layer.addChild(sand)

  // Stone scatter — use terrain sprites if available, otherwise draw procedurally.
  // Sprites win; no overlap.
  if (terrainTextures && terrainTextures.length > 0) {
    for (let i = 0; i < SEAFLOOR_STONE_COUNT; i += 1) {
      // Distribute stones across the width, with random spacing via seeded RNG
      const xBase = (w / SEAFLOOR_STONE_COUNT) * i
      const x = xBase + rng.range(-36, 36)
      const y = h * rng.range(0.96, 0.99)
      const textureIdx = i % terrainTextures.length
      const sizeIdx = i % SEAFLOOR_STONE_SIZES.length
      const scale = SEAFLOOR_STONE_SIZES[sizeIdx]
      const sprite = new Sprite(terrainTextures[textureIdx]!)
      sprite.x = x
      sprite.y = y
      sprite.scale.set(scale)
      sprite.anchor.set(0.5, 0.5)
      sprite.label = `seafloor-terrain-${i}`
      layer.addChild(sprite)
    }
  } else {
    // Procedural fallback: stone scatter on the sand line with size tiers.
    const stones = new Graphics()
    stones.label = "seafloor-stones"
    for (let i = 0; i < SEAFLOOR_STONE_COUNT; i += 1) {
      const xBase = (w / SEAFLOOR_STONE_COUNT) * i
      const x = xBase + rng.range(-36, 36)
      const y = h * rng.range(0.96, 0.99)
      const sizeIdx = i % SEAFLOOR_STONE_SIZES.length
      const scale = SEAFLOOR_STONE_SIZES[sizeIdx]
      const r = rng.range(3, 7) * scale
      const tintAlpha = rng.range(0.6, 0.8)
      stones.ellipse(x, y, r * 1.4, r)
      stones.fill({ color: stoneColor, alpha: tintAlpha })
    }
    layer.addChild(stones)
  }

  // Scattered starfish and shell landmarks — increased from 4 to 16+ with size/rotation variance.
  // Use decor sprites if available; otherwise draw procedurally. Sprite wins; procedural code
  // doesn't run additionally. Safe zones: avoid bottom-left HUD area (0-300px x, h-150px y).
  const shellSpots: ReadonlyArray<readonly [number, number, "star" | "shell"]> = [
    [0.17, 0.972, "star"],   // Far left — stays right of the 300px HUD safe zone
    [0.195, 0.978, "shell"],
    [0.22, 0.975, "star"],
    [0.30, 0.980, "shell"],
    [0.38, 0.973, "star"],
    [0.45, 0.979, "shell"],
    [0.52, 0.976, "star"],   // Center
    [0.60, 0.981, "shell"],
    [0.68, 0.974, "star"],
    [0.75, 0.980, "shell"],
    [0.82, 0.977, "star"],
    [0.90, 0.982, "shell"],
    [0.96, 0.975, "star"],   // Far right
  ]

  if (decorTextures && decorTextures.length > 0) {
    // Sprites only; distribute across slots with size variation
    let decorIdx = 0
    for (const [fx, fy] of shellSpots) {
      if (decorIdx < decorTextures.length && decorIdx < SEAFLOOR_DECOR_COUNT) {
        const sizeIdx = decorIdx % SEAFLOOR_DECOR_SIZES.length
        const scale = SEAFLOOR_DECOR_SIZES[sizeIdx]
        const sprite = new Sprite(decorTextures[decorIdx]!)
        sprite.x = w * fx
        sprite.y = h * fy
        sprite.scale.set(scale)
        sprite.anchor.set(0.5, 0.5)
        sprite.label = `seafloor-decor-${decorIdx}`
        layer.addChild(sprite)
        decorIdx += 1
      }
    }
  } else {
    // Procedural fallback: draw starfish and shells with size and rotation variance.
    let decorIdx = 0
    const starColor = palette.bioGlow
    const shellColor = palette.accentCyan
    for (const [fx, fy, kind] of shellSpots) {
      if (decorIdx < SEAFLOOR_DECOR_COUNT) {
        const sizeIdx = decorIdx % SEAFLOOR_DECOR_SIZES.length
        const scale = SEAFLOOR_DECOR_SIZES[sizeIdx]
        const rotation = rng.range(0, 15) // Light rotation: 0-15 degrees
        if (kind === "star") {
          drawStarfish(layer, w * fx, h * fy, starColor, scale, rotation)
        } else {
          drawShell(layer, w * fx, h * fy, shellColor, scale, rotation)
        }
        decorIdx += 1
      }
    }
  }
}

export function buildFarRockLayer(
  palette: DeepSeaPalette,
  sectionIndex: number = 0,
  _sectionWidth: number = SECTION_WIDTH,
  terrainTextures?: Texture[],
  decorTextures?: Texture[],
): Container {
  const layer = new Container()
  layer.label = "layer-far-rock"
  const w = TRENCH_LOGICAL_WIDTH
  const h = TRENCH_LOGICAL_HEIGHT

  const baseX = sectionBaseX(sectionIndex)
  const rockFar = new Graphics()
  rockFar.label = "rockFar"
  rockFar.moveTo(baseX, h)
  rockFar.lineTo(baseX, h * 0.84)
  rockFar.bezierCurveTo(baseX + w * 0.14, h * 0.7, baseX + w * 0.28, h * 0.88, baseX + w * 0.42, h * 0.76)
  rockFar.bezierCurveTo(baseX + w * 0.56, h * 0.64, baseX + w * 0.7, h * 0.86, baseX + w * 0.86, h * 0.74)
  rockFar.lineTo(baseX + w, h * 0.8)
  rockFar.lineTo(baseX + w, h)
  rockFar.closePath()
  rockFar.fill({ color: palette.rockFar, alpha: 0.85 })
  layer.addChild(rockFar)

  const rock = new Graphics()
  rock.label = "rock"
  rock.moveTo(baseX, h)
  rock.lineTo(baseX, h * 0.93)
  rock.bezierCurveTo(baseX + w * 0.16, h * 0.82, baseX + w * 0.3, h * 0.97, baseX + w * 0.46, h * 0.88)
  rock.bezierCurveTo(baseX + w * 0.62, h * 0.78, baseX + w * 0.76, h * 0.96, baseX + w * 0.9, h * 0.86)
  rock.lineTo(baseX + w, h * 0.9)
  rock.lineTo(baseX + w, h)
  rock.closePath()
  rock.fill({ color: palette.rock })
  layer.addChild(rock)

  // Boden decor lives inside this layer (frozen layer contract: no new
  // labels) so it reads as trench-floor detail well below the fish lanes.
  paintSeafloorDecor(layer, palette, sectionIndex, terrainTextures, decorTextures)

  return layer
}

/* ─────────────────────────────────────────────────────────────────────────
 * Bio decor — bioluminescent glow dots (alpha-falloff halo), kelp stalk
 * groups (bezier, seeded sway) and coral fans (seeded blade length).
 * ────────────────────────────────────────────────────────────────────── */
const BIO_DECOR_SPOTS: ReadonlyArray<readonly [number, number, number]> = [
  [0.08, 0.9, 5],
  [0.24, 0.86, 4],
  [0.4, 0.93, 6],
  [0.58, 0.85, 4],
  [0.74, 0.91, 5],
  [0.9, 0.87, 4],
]

function drawBioGlow(layer: Container, x: number, y: number, r: number, color: number, label: string): void {
  const g = new Graphics()
  g.label = label
  // Alpha-falloff halo — three concentric circles, no blur filter.
  g.circle(x, y, r * 2.4)
  g.fill({ color, alpha: 0.12 })
  g.circle(x, y, r * 1.5)
  g.fill({ color, alpha: 0.28 })
  g.circle(x, y, r)
  g.fill({ color, alpha: 0.85 })
  layer.addChild(g)
}

const KELP_SEED = 0xbe1900
interface KelpGroupSpot {
  readonly x: number
  readonly baseY: number
  readonly count: number
}
const KELP_GROUPS: readonly KelpGroupSpot[] = [
  { x: 0.06, baseY: 0.94, count: 3 },
  { x: 0.32, baseY: 0.95, count: 2 },
  { x: 0.78, baseY: 0.93, count: 3 },
]

function drawKelpStalk(
  layer: Container,
  x: number,
  baseY: number,
  height: number,
  segments: number,
  stemColor: number,
  tipGlowColor: number,
  rng: SeededRandom,
): void {
  const g = new Graphics()
  g.label = `kelp-${Math.round(x)}-${Math.round(baseY)}`
  const segLen = height / segments
  let cx = x
  let cy = baseY
  g.moveTo(cx, cy)
  for (let s = 0; s < segments; s += 1) {
    const sway = rng.range(-18, 18)
    const nx = x + sway * (s + 1) * 0.4
    const ny = baseY - segLen * (s + 1)
    const c1x = cx + rng.range(-10, 10)
    const c1y = cy - segLen * 0.5
    g.bezierCurveTo(c1x, c1y, nx, ny + segLen * 0.3, nx, ny)
    cx = nx
    cy = ny
  }
  g.stroke({ color: stemColor, width: 4, alpha: 0.8 })
  // Faint bioluminescent frond-tip glow.
  g.circle(cx, cy, 5)
  g.fill({ color: tipGlowColor, alpha: 0.5 })
  layer.addChild(g)
}

function paintKelpGroups(layer: Container, palette: DeepSeaPalette, sectionIndex: number, kelpTextures?: Texture[]): void {
  const w = TRENCH_LOGICAL_WIDTH
  const h = TRENCH_LOGICAL_HEIGHT
  const baseX = sectionBaseX(sectionIndex)
  // Combine base seed with section index to get deterministic per-section variation
  const seed = KELP_SEED ^ (sectionIndex * 0x12345)
  const rng = createSeededRandom(seed)
  const stemColor = darkenColor(palette.bioGlow, 0.35)

  if (kelpTextures && kelpTextures.length > 0) {
    // Use kelp sprites from the dedicated texture array.
    let kelpIdx = 0
    for (const group of KELP_GROUPS) {
      const groupX = baseX + w * group.x
      const baseY = h * group.baseY
      for (let i = 0; i < group.count; i += 1) {
        if (kelpIdx < kelpTextures.length) {
          const x = groupX + rng.range(-26, 26) + i * rng.range(14, 26)
          const sprite = new Sprite(kelpTextures[kelpIdx]!)
          sprite.x = x
          sprite.y = baseY
          sprite.anchor.set(0.5, 1)
          sprite.label = `kelp-sprite-${kelpIdx}`
          layer.addChild(sprite)
          kelpIdx += 1
        }
      }
    }
  } else {
    // Procedural fallback: draw kelp stalks procedurally.
    for (const group of KELP_GROUPS) {
      const groupX = baseX + w * group.x
      const baseY = h * group.baseY
      for (let i = 0; i < group.count; i += 1) {
        const stalkHeight = rng.range(110, 190)
        const segments = rng.rangeInt(3, 5)
        const x = groupX + rng.range(-26, 26) + i * rng.range(14, 26)
        drawKelpStalk(layer, x, baseY, stalkHeight, segments, stemColor, palette.bioGlow, rng)
      }
    }
  }
}

const CORAL_SEED = 0xc0a1f0
const CORAL_SPOTS: ReadonlyArray<readonly [number, number, 0 | 1]> = [
  [0.2, 0.965, 0],
  [0.5, 0.97, 1],
  [0.85, 0.96, 0],
]

function drawCoralFan(layer: Container, x: number, y: number, color: number, rng: SeededRandom): void {
  const g = new Graphics()
  g.label = `coral-fan-${Math.round(x)}`
  const bladeCount = 5
  const spread = Math.PI * 0.55
  const startAngle = -Math.PI / 2 - spread / 2
  const bladeHalfWidth = 0.11
  for (let i = 0; i < bladeCount; i += 1) {
    const a = startAngle + (spread / (bladeCount - 1)) * i
    const len = rng.range(26, 40)
    const tipX = x + Math.cos(a) * len * 1.08
    const tipY = y + Math.sin(a) * len * 1.08
    g.moveTo(x, y)
    g.lineTo(x + Math.cos(a - bladeHalfWidth) * len, y + Math.sin(a - bladeHalfWidth) * len)
    g.lineTo(tipX, tipY)
    g.lineTo(x + Math.cos(a + bladeHalfWidth) * len, y + Math.sin(a + bladeHalfWidth) * len)
    g.closePath()
    g.fill({ color, alpha: 0.5 })
  }
  // Holdfast nub — darker tint of the same fill, no black outline.
  g.circle(x, y, 6)
  g.fill({ color: darkenColor(color, 0.5), alpha: 0.7 })
  layer.addChild(g)
}

function paintCoralFans(layer: Container, palette: DeepSeaPalette, sectionIndex: number, coralTextures?: Texture[]): void {
  const w = TRENCH_LOGICAL_WIDTH
  const h = TRENCH_LOGICAL_HEIGHT
  const baseX = sectionBaseX(sectionIndex)
  const seed = CORAL_SEED ^ (sectionIndex * 0x54321)
  const rng = createSeededRandom(seed)
  const colors: readonly [number, number] = [palette.accentViolet, palette.accentCyan]

  if (coralTextures && coralTextures.length > 0) {
    // Use coral sprites from the dedicated texture array.
    let coralIdx = 0
    for (const [fx, fy] of CORAL_SPOTS) {
      if (coralIdx < coralTextures.length) {
        const sprite = new Sprite(coralTextures[coralIdx]!)
        sprite.x = baseX + w * fx
        sprite.y = h * fy
        sprite.anchor.set(0.5, 0.5)
        sprite.label = `coral-sprite-${coralIdx}`
        layer.addChild(sprite)
        coralIdx += 1
      }
    }
  } else {
    // Procedural fallback: draw coral fans procedurally.
    for (const [fx, fy, colorIdx] of CORAL_SPOTS) {
      drawCoralFan(layer, baseX + w * fx, h * fy, colors[colorIdx], rng)
    }
  }
}

export function buildBioDecorLayer(palette: DeepSeaPalette, sectionIndex: number = 0, sectionWidth: number = SECTION_WIDTH, coralTextures?: Texture[], kelpTextures?: Texture[]): Container {
  const layer = new Container()
  layer.label = "layer-bio-decor"
  const h = TRENCH_LOGICAL_HEIGHT
  const baseX = sectionBaseX(sectionIndex)
  const w = sectionWidth

  paintKelpGroups(layer, palette, sectionIndex, kelpTextures)
  paintCoralFans(layer, palette, sectionIndex, coralTextures)

  for (let i = 0; i < BIO_DECOR_SPOTS.length; i += 1) {
    const [fx, fy, r] = BIO_DECOR_SPOTS[i]!
    drawBioGlow(layer, baseX + w * fx, h * fy, r, palette.bioGlow, `bioGlow-${i}`)
  }

  return layer
}

/* ─────────────────────────────────────────────────────────────────────────
 * Predators — empty anchor container; populated by a later wave.
 * ────────────────────────────────────────────────────────────────────── */
export function buildPredatorsLayer(): Container {
  const layer = new Container()
  layer.label = "layer-predators"
  return layer
}

/* ─────────────────────────────────────────────────────────────────────────
 * Player fish — empty anchor container; TrenchScene mounts fish slots here.
 * ────────────────────────────────────────────────────────────────────── */
export function buildPlayerFishLayer(): Container {
  const layer = new Container()
  layer.label = "layer-player-fish"
  return layer
}

/* ─────────────────────────────────────────────────────────────────────────
 * Bubbles — empty anchor container; TrenchScene mounts the bubble pool here.
 * ────────────────────────────────────────────────────────────────────── */
export function buildBubblesLayer(): Container {
  const layer = new Container()
  layer.label = "layer-bubbles"
  return layer
}

/* ─────────────────────────────────────────────────────────────────────────
 * Particles — empty anchor container; TrenchScene mounts effects here.
 * ────────────────────────────────────────────────────────────────────── */
export function buildParticlesLayer(): Container {
  const layer = new Container()
  layer.label = "layer-particles"
  return layer
}

/* ─────────────────────────────────────────────────────────────────────────
 * Foreground — bottom vignette so the frame edge reads as trench floor haze.
 * Uses stacked translucent rects (same pattern as water gradient) to create
 * a soft fade instead of a hard edge.
 * ────────────────────────────────────────────────────────────────────── */
export function buildForegroundLayer(palette: DeepSeaPalette): Container {
  const layer = new Container()
  layer.label = "layer-foreground"
  const h = TRENCH_LOGICAL_HEIGHT
  const w = TRENCH_LOGICAL_WIDTH
  const vignette = new Graphics()
  vignette.label = "foreground-vignette"

  // Soft fade from transparent to dark — stacked rects with progressive alpha
  // so the seam reads as haze rather than a hard edge.
  const yStart = h * 0.88
  const yEnd = h
  const totalH = yEnd - yStart
  // 24 bands: at 5 the band boundaries still read as stripes across bright
  // coral; 24 puts each step below the visible contrast threshold.
  const steps = 24
  const alphaPerStep = 0.35 / steps

  for (let i = 0; i < steps; i += 1) {
    const yPos = yStart + (totalH * i) / steps
    const rectH = totalH / steps
    const alpha = alphaPerStep * (i + 1)
    vignette.rect(0, yPos, w, rectH)
    vignette.fill({ color: palette.ink, alpha })
  }

  layer.addChild(vignette)
  return layer
}

/* ─────────────────────────────────────────────────────────────────────────
 * Presenter HUD — reserved empty layer for a future DOM/canvas overlay.
 * ────────────────────────────────────────────────────────────────────── */
export function buildPresenterHudLayer(): Container {
  const layer = new Container()
  layer.label = "layer-presenter-hud"
  return layer
}

export function createTrenchLayers(palette: DeepSeaPalette, textures?: TrenchLayerTextures): TrenchLayerSet {
  const waterGradient = buildWaterGradientLayer(palette)
  const lightRays = buildLightRaysLayer(palette)
  const farRock = buildFarRockLayer(palette, 0, SECTION_WIDTH, textures?.terrain, textures?.decor)
  const bioDecor = buildBioDecorLayer(palette, 0, SECTION_WIDTH, textures?.coral, textures?.kelp)
  const predators = buildPredatorsLayer()
  const playerFish = buildPlayerFishLayer()
  const bubbles = buildBubblesLayer()
  const particles = buildParticlesLayer()
  const foreground = buildForegroundLayer(palette)
  const presenterHud = buildPresenterHudLayer()

  return {
    waterGradient,
    lightRays,
    farRock,
    bioDecor,
    predators,
    playerFish,
    bubbles,
    particles,
    foreground,
    presenterHud,
    ordered: [
      waterGradient,
      lightRays,
      farRock,
      bioDecor,
      predators,
      playerFish,
      bubbles,
      particles,
      foreground,
      presenterHud,
    ],
  }
}
