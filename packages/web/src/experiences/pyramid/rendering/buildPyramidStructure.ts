/**
 * Pyramid structure builders (pyr-p3-a2, polished per PY-V1 visual-polish WP).
 *
 * - buildPyramidLayer: stepped pyramid with terraced stone blocks, temple base, gold accent.
 * - buildGlyphDecorLayer: procedural glyph decoration with sparse triangle frieze.
 *
 * Uses stepMath.terraceYForStep() to position each terrace, alternating stone/stoneShade,
 * with soft tone contours (no flat-black outlines). All colors from PyramidPalette — new
 * tones are runtime-derived mixes (darken/lighten/mix) of existing palette channels, never
 * hardcoded hex (docs/design/visual-polish-wps.md, WP PY-V1).
 *
 * Contract: docs/design/pyramid-wps/contracts/client-contract.md §3.
 */

import { Container, Graphics } from "pixi.js"

import { createSeededRandom, type SeededRandom } from "../../_core/random"
import type { PyramidPalette } from "./pyramidPalette"
import { PYRAMID_LOGICAL, terraceYForStep } from "./stepMath"

/** Terrace block proportions: width scales linearly with step. */
const PYRAMID_BASE_WIDTH = 1600
const PYRAMID_TOP_WIDTH = 200
const TERRACE_HEIGHT = 50

/** Contour (tone) width for pyramid edges — a darkened shade of the fill, not flat ink. */
const CONTOUR_WIDTH = 3
const CONTOUR_ALPHA = 0.3
const CONTOUR_DARKEN_FACTOR = 0.5

/** Gold accent on temple platform (top step). */
const TEMPLE_ACCENT_HEIGHT = 30
const TEMPLE_ACCENT_Y_OFFSET = 40
const GOLD_GLINT_LIGHTEN = 0.5
const GOLD_GLINT_ALPHA = 0.55

/** Glyph decoration triangle parameters. */
const GLYPH_TRIANGLE_SIZE = 16
const GLYPH_CONTOUR_WIDTH = 1
const FRIEZE_ALT_MIX = 0.5
const FRIEZE_INLAY_ALPHA = 0.85

/** Deterministic seed for terrace detail (joints/weathering/moss) — visual-only, no Math.random. */
const STRUCTURE_DETAIL_SEED = 0x5075

/** Stone joints — short vertical mortar lines, offset per row, seeded jitter. */
const JOINT_SPACING = 90
const JOINT_JITTER = 6
const JOINT_HEIGHT_RATIO = 0.6
const JOINT_ALPHA = 0.28
const JOINT_DARKEN_FACTOR = 0.55

/** Weathering — sparse lighter/darker patches across each terrace face. */
const WEATHER_PATCH_ALPHA = 0.14
const WEATHER_MIN_W = 28
const WEATHER_MAX_W = 60
const WEATHER_MIN_H = 10
const WEATHER_MAX_H = 18
const WEATHER_LIGHTEN = 0.22
const WEATHER_DARKEN = 0.32

/** Moss accents — sparse small arcs at step edges, jade/stone blend, biased toward the base. */
const MOSS_ALPHA = 0.6
const MOSS_MIN_RADIUS = 7
const MOSS_MAX_RADIUS = 13
const MOSS_JADE_MIX = 0.4
const MOSS_EDGE_MARGIN_MIN = 4
const MOSS_EDGE_MARGIN_MAX = 18
const MOSS_BASE_CHANCE = 0.55
const MOSS_HEIGHT_FALLOFF = 0.4

/** Central staircase — narrow tread stack running from the base to the temple platform. */
const STAIRCASE_WIDTH = 110
const STAIRCASE_WIDTH_RATIO = 0.45
const STAIRCASE_DARK_FACTOR = 0.82
const STAIRCASE_HIGHLIGHT_HEIGHT = 4
const STAIRCASE_HIGHLIGHT_LIGHTEN = 0.2
const STAIRCASE_HIGHLIGHT_ALPHA = 0.5

/**
 * Darken a Pixi 0xRRGGBB color by scaling each channel toward black.
 * `factor` in (0, 1); lower = darker. Local per-file helper (matches the
 * established pattern in gardenLayers.ts / GardenParticleController.ts —
 * no shared export, kept next to its single caller module).
 */
function darkenColor(color: number, factor: number): number {
  const red = Math.round(((color >> 16) & 0xff) * factor)
  const green = Math.round(((color >> 8) & 0xff) * factor)
  const blue = Math.round((color & 0xff) * factor)
  return (red << 16) | (green << 8) | blue
}

/** Lighten a Pixi 0xRRGGBB color by blending each channel toward white.
 *  `factor` in (0, 1); higher = lighter. Mirror of darkenColor above. */
function lightenColor(color: number, factor: number): number {
  const red = Math.round(((color >> 16) & 0xff) + (255 - ((color >> 16) & 0xff)) * factor)
  const green = Math.round(((color >> 8) & 0xff) + (255 - ((color >> 8) & 0xff)) * factor)
  const blue = Math.round((color & 0xff) + (255 - (color & 0xff)) * factor)
  return (red << 16) | (green << 8) | blue
}

/** Blend two Pixi 0xRRGGBB colors channel-wise. `t` in [0, 1]; 0 = pure `a`, 1 = pure `b`. */
function mixColor(a: number, b: number, t: number): number {
  const ar = (a >> 16) & 0xff
  const ag = (a >> 8) & 0xff
  const ab = a & 0xff
  const br = (b >> 16) & 0xff
  const bg = (b >> 8) & 0xff
  const bb = b & 0xff
  const red = Math.round(ar + (br - ar) * t)
  const green = Math.round(ag + (bg - ag) * t)
  const blue = Math.round(ab + (bb - ab) * t)
  return (red << 16) | (green << 8) | blue
}

/**
 * Per-terrace polish pass: stone joints, weathering patches, and sparse moss
 * accents — all deterministic (seeded), all derived from the terrace's own
 * fill color or the palette's jade/stoneShade tokens (checklist items 5-7,
 * docs/design/visual-polish-wps.md).
 */
function drawTerraceDetail(
  layer: Container,
  rng: SeededRandom,
  palette: PyramidPalette,
  x: number,
  y: number,
  width: number,
  height: number,
  fillColor: number,
  step: number,
  stepCount: number,
): void {
  const detail = new Graphics()
  detail.label = `pyramidTerraceDetail-${step}`

  // Stone joints — short vertical mortar lines, offset per row, seeded jitter.
  const jointColor = darkenColor(fillColor, JOINT_DARKEN_FACTOR)
  const rowOffset = step % 2 === 0 ? 0 : JOINT_SPACING / 2
  const jointTop = y + (height * (1 - JOINT_HEIGHT_RATIO)) / 2
  const jointBottom = jointTop + height * JOINT_HEIGHT_RATIO
  for (let jx = x + rowOffset + JOINT_SPACING / 2; jx < x + width; jx += JOINT_SPACING) {
    const jitter = rng.range(-JOINT_JITTER, JOINT_JITTER)
    detail.moveTo(jx + jitter, jointTop)
    detail.lineTo(jx + jitter, jointBottom)
    detail.stroke({ color: jointColor, width: 1, alpha: JOINT_ALPHA })
  }

  // Weathering — sparse lighter/darker patches across the terrace face.
  const patchCount = Math.max(1, Math.round(width / 260))
  for (let i = 0; i < patchCount; i += 1) {
    const px = x + rng.range(width * 0.12, width * 0.88)
    const py = y + height / 2 + rng.range(-height * 0.2, height * 0.2)
    const rw = rng.range(WEATHER_MIN_W, WEATHER_MAX_W)
    const rh = rng.range(WEATHER_MIN_H, WEATHER_MAX_H)
    const tone =
      rng.next() > 0.5 ? lightenColor(fillColor, WEATHER_LIGHTEN) : darkenColor(fillColor, WEATHER_DARKEN)
    detail.ellipse(px, py, rw, rh)
    detail.fill({ color: tone, alpha: WEATHER_PATCH_ALPHA })
  }

  // Moss accents — sparse, biased toward the base, faded out near the temple.
  const heightRatio = stepCount === 0 ? 0 : step / stepCount
  const mossChance = MOSS_BASE_CHANCE - heightRatio * MOSS_HEIGHT_FALLOFF
  if (rng.next() < mossChance) {
    const mossColor = mixColor(palette.jade, palette.stoneShade, MOSS_JADE_MIX)
    const onRight = rng.next() > 0.5
    const edgeX = onRight
      ? x + width - rng.range(MOSS_EDGE_MARGIN_MIN, MOSS_EDGE_MARGIN_MAX)
      : x + rng.range(MOSS_EDGE_MARGIN_MIN, MOSS_EDGE_MARGIN_MAX)
    const radius = rng.range(MOSS_MIN_RADIUS, MOSS_MAX_RADIUS)
    detail.arc(edgeX, y + height, radius, Math.PI, Math.PI * 2)
    detail.fill({ color: mossColor, alpha: MOSS_ALPHA })
  }

  layer.addChild(detail)
}

/**
 * Central staircase — a narrow stack of stone treads running from the base
 * terrace to the top platform, tapering with the pyramid's own width so it
 * never pokes past the outline. Drawn on top of every terrace block so it
 * reads as carved into the front face (docs/design/visual-polish-wps.md,
 * "zentrale Treppe vom Fuß zur Kappe").
 */
function buildCentralStaircase(palette: PyramidPalette, stepCount: number): Container {
  const stair = new Container()
  stair.label = "layer-pyramid-staircase"
  const centerX = PYRAMID_LOGICAL.width / 2

  for (let step = 0; step <= stepCount; step += 1) {
    const y = terraceYForStep(step, stepCount)
    const ratio = stepCount === 0 ? 0 : step / stepCount
    const blockWidth = PYRAMID_BASE_WIDTH + (PYRAMID_TOP_WIDTH - PYRAMID_BASE_WIDTH) * ratio
    const width = Math.min(STAIRCASE_WIDTH, blockWidth * STAIRCASE_WIDTH_RATIO)
    const x = centerX - width / 2

    const treadColor = step % 2 === 0 ? palette.stoneDeep : darkenColor(palette.stoneDeep, STAIRCASE_DARK_FACTOR)
    const tread = new Graphics()
    tread.label = `pyramidStair-${step}`
    tread.rect(x, y, width, TERRACE_HEIGHT)
    tread.fill({ color: treadColor })
    tread.stroke({ color: darkenColor(treadColor, CONTOUR_DARKEN_FACTOR), width: CONTOUR_WIDTH, alpha: CONTOUR_ALPHA })
    // Tread highlight — thin lighter strip along the top edge (catch-light).
    tread.rect(x, y, width, STAIRCASE_HIGHLIGHT_HEIGHT)
    tread.fill({ color: lightenColor(treadColor, STAIRCASE_HIGHLIGHT_LIGHTEN), alpha: STAIRCASE_HIGHLIGHT_ALPHA })
    stair.addChild(tread)
  }

  return stair
}

/**
 * Build stepped pyramid with terraced stone blocks.
 * Each step is a horizontally-centered rectangle, alternating stone/stoneShade,
 * with soft tone contours, mortar joints, weathering, and moss accents. A
 * central staircase runs from the base to the temple; the temple platform
 * (top) has a stoneDeep base and a gold accent with a glancing highlight.
 */
export function buildPyramidLayer(palette: PyramidPalette, stepCount: number): Container {
  const layer = new Container()
  layer.label = "layer-pyramid"

  const w = PYRAMID_LOGICAL.width
  const centerX = w / 2
  const rng = createSeededRandom(STRUCTURE_DETAIL_SEED)

  // Draw terraces (steps 0 to stepCount)
  for (let step = 0; step <= stepCount; step++) {
    const y = terraceYForStep(step, stepCount)
    const ratio = stepCount === 0 ? 0 : step / stepCount
    const blockWidth = PYRAMID_BASE_WIDTH + (PYRAMID_TOP_WIDTH - PYRAMID_BASE_WIDTH) * ratio
    const x = centerX - blockWidth / 2

    const fillColor = step % 2 === 0 ? palette.stone : palette.stoneShade
    const block = new Graphics()
    block.label = `pyramidStep-${step}`
    block.rect(x, y, blockWidth, TERRACE_HEIGHT)
    block.fill({ color: fillColor })
    block.stroke({ color: darkenColor(fillColor, CONTOUR_DARKEN_FACTOR), width: CONTOUR_WIDTH, alpha: CONTOUR_ALPHA })
    layer.addChild(block)

    drawTerraceDetail(layer, rng, palette, x, y, blockWidth, TERRACE_HEIGHT, fillColor, step, stepCount)
  }

  // Central staircase — carved on top of every terrace band.
  layer.addChild(buildCentralStaircase(palette, stepCount))

  // Temple platform (top step, stoneDeep)
  const templeY = terraceYForStep(stepCount, stepCount)
  const templeWidth = PYRAMID_TOP_WIDTH
  const templeX = centerX - templeWidth / 2
  const temple = new Graphics()
  temple.label = "templeBase"
  temple.rect(templeX, templeY - TEMPLE_ACCENT_Y_OFFSET, templeWidth, TEMPLE_ACCENT_Y_OFFSET)
  temple.fill({ color: palette.stoneDeep })
  temple.stroke({
    color: darkenColor(palette.stoneDeep, CONTOUR_DARKEN_FACTOR),
    width: CONTOUR_WIDTH,
    alpha: CONTOUR_ALPHA,
  })
  layer.addChild(temple)

  // Gold accent on temple top, with a glancing highlight facet.
  const accentY = templeY - TEMPLE_ACCENT_Y_OFFSET - TEMPLE_ACCENT_HEIGHT
  const accent = new Graphics()
  accent.label = "templeAccent"
  accent.rect(templeX, accentY, templeWidth, TEMPLE_ACCENT_HEIGHT)
  accent.fill({ color: palette.gold })
  layer.addChild(accent)

  const glint = new Graphics()
  glint.label = "templeAccentGlint"
  glint.moveTo(templeX + templeWidth * 0.12, accentY)
  glint.lineTo(templeX + templeWidth * 0.52, accentY)
  glint.lineTo(templeX + templeWidth * 0.3, accentY + TEMPLE_ACCENT_HEIGHT)
  glint.closePath()
  glint.fill({ color: lightenColor(palette.gold, GOLD_GLINT_LIGHTEN), alpha: GOLD_GLINT_ALPHA })
  layer.addChild(glint)

  return layer
}

/**
 * Glyph decoration layer with procedural triangle frieze.
 *
 * Adds sparse, fixed triangle decorations along the pyramid perimeter.
 * Uses seeded deterministic randomness for consistent visual patterns.
 * Sprite-with-fallback: attempt to place glyph sprites, fall back to procedural triangles.
 *
 * Triangle frieze properties:
 * - Equilateral triangles (16px nominal size)
 * - Fill colors integrated into the stone palette (glyph + a stoneShade/glyph
 *   blend) instead of the raw jade token, which read as scattered turquoise
 *   confetti against the stone terraces (visual-polish-wps.md, PY-V1).
 * - Contours are a darkened shade of each triangle's own fill at reduced
 *   alpha, matching the terrace contour treatment (no flat-black outlines).
 * - jade is kept as a single sparse "precious inlay" accent at the temple
 *   apex rather than a repeated fill color.
 * - Sparse placement (few, small triangles)
 * - Deterministic seed (0x1249 for issue #1249)
 * - No random placement; fixed positions on pyramid edges
 */
export function buildGlyphDecorLayer(palette: PyramidPalette): Container {
  const layer = new Container()
  layer.label = "layer-glyph-decor"

  // Seeded random for deterministic but varied triangle positioning
  const rng = createSeededRandom(0x1249)

  const centerX = PYRAMID_LOGICAL.width / 2
  const pyramidBaseY = PYRAMID_LOGICAL.height * 0.7

  // Stone-integrated alternate frieze tone (replaces the raw jade fill).
  const friezeAlt = mixColor(palette.stoneShade, palette.glyph, FRIEZE_ALT_MIX)

  // Create sparse triangle frieze along pyramid base edge
  const baseTriangleSpacing = 120
  const baseY = pyramidBaseY - 10

  for (let x = centerX - PYRAMID_BASE_WIDTH / 2 + 60; x < centerX + PYRAMID_BASE_WIDTH / 2; x += baseTriangleSpacing) {
    // Alternate triangle color using seeded random
    const colorIndex = rng.rangeInt(0, 2)
    const triangleColor = colorIndex === 0 ? palette.glyph : friezeAlt

    // Draw small equilateral triangle pointing up
    drawDecorTriangle(
      layer,
      x,
      baseY,
      GLYPH_TRIANGLE_SIZE,
      triangleColor,
      darkenColor(triangleColor, CONTOUR_DARKEN_FACTOR),
      `glyphTri-base-${Math.floor(x)}`,
      CONTOUR_ALPHA,
    )
  }

  // Add corner accent triangles at pyramid edges (sparse placement)
  const cornerPositions = [
    { x: centerX - PYRAMID_BASE_WIDTH / 2 + 40, y: pyramidBaseY - 30, label: "glyphTri-corner-left" },
    { x: centerX + PYRAMID_BASE_WIDTH / 2 - 40, y: pyramidBaseY - 30, label: "glyphTri-corner-right" },
  ]

  for (const pos of cornerPositions) {
    drawDecorTriangle(
      layer,
      pos.x,
      pos.y,
      GLYPH_TRIANGLE_SIZE * 1.2,
      friezeAlt,
      darkenColor(friezeAlt, CONTOUR_DARKEN_FACTOR),
      pos.label,
      CONTOUR_ALPHA,
    )
  }

  // Temple top accent: small triangle + a single jade inlay accent
  const templeY = pyramidBaseY * 0.15
  const templeTopX = centerX
  drawDecorTriangle(
    layer,
    templeTopX,
    templeY + 15,
    GLYPH_TRIANGLE_SIZE * 0.8,
    palette.glyph,
    darkenColor(palette.glyph, CONTOUR_DARKEN_FACTOR),
    "glyphTri-temple-top",
    CONTOUR_ALPHA,
  )

  // Single jade inlay accent at the temple apex — a deliberate carved
  // highlight (not a scattered turquoise fill) so the jade token still
  // integrates as a sparse precious-stone detail, per the polish checklist.
  const inlay = new Graphics()
  inlay.label = "glyphTri-temple-inlay"
  inlay.circle(templeTopX, templeY + 15 - GLYPH_TRIANGLE_SIZE * 0.35, GLYPH_TRIANGLE_SIZE * 0.18)
  inlay.fill({ color: palette.jade, alpha: FRIEZE_INLAY_ALPHA })
  layer.addChild(inlay)

  return layer
}

/**
 * Helper: Draw a single equilateral triangle with palette colors.
 * Triangle points upward (apex at top).
 *
 * @param layer - Container to add triangle to
 * @param centerX - Horizontal center of triangle
 * @param baseY - Y position of base (triangle extends upward)
 * @param size - Side length in pixels
 * @param fillColor - Palette color (numeric)
 * @param strokeColor - Contour color (derived, numeric)
 * @param label - Sprite label for debugging
 * @param strokeAlpha - Contour alpha (kept ≤0.35, never a flat-black outline)
 */
function drawDecorTriangle(
  layer: Container,
  centerX: number,
  baseY: number,
  size: number,
  fillColor: number,
  strokeColor: number,
  label: string,
  strokeAlpha: number,
): void {
  // Equilateral triangle: base at baseY, apex above
  const height = (Math.sqrt(3) / 2) * size
  const halfSize = size / 2

  const triangle = new Graphics()
  triangle.label = label

  // Three points: apex (top) + two base corners
  // Using moveTo/lineTo/closePath for polygon drawing (Pixi v8 API)
  triangle.moveTo(centerX, baseY - height) // apex
  triangle.lineTo(centerX - halfSize, baseY) // left corner
  triangle.lineTo(centerX + halfSize, baseY) // right corner
  triangle.closePath()

  triangle.fill({ color: fillColor })
  triangle.stroke({ color: strokeColor, width: GLYPH_CONTOUR_WIDTH, alpha: strokeAlpha })

  layer.addChild(triangle)
}
