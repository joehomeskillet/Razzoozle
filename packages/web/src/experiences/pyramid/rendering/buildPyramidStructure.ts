/**
 * Pyramid structure builders (pyr-p3-a2).
 *
 * - buildPyramidLayer: stepped pyramid with terraced stone blocks, temple base, gold accent.
 * - buildGlyphDecorLayer: procedural glyph decoration with sparse triangle frieze.
 *
 * Uses stepMath.terraceYForStep() to position each terrace, alternating stone/stoneShade,
 * ink contours. All colors from PyramidPalette (no hex literals).
 *
 * Contract: docs/design/pyramid-wps/contracts/client-contract.md §3.
 */

import { Container, Graphics } from "pixi.js"

import { createSeededRandom } from "../../_core/random"
import type { PyramidPalette } from "./pyramidPalette"
import { PYRAMID_LOGICAL, terraceYForStep } from "./stepMath"

/** Terrace block proportions: width scales linearly with step. */
const PYRAMID_BASE_WIDTH = 1600
const PYRAMID_TOP_WIDTH = 200
const TERRACE_HEIGHT = 50

/** Contour (ink) width for pyramid edges. */
const CONTOUR_WIDTH = 3

/** Gold accent on temple platform (top step). */
const TEMPLE_ACCENT_HEIGHT = 30
const TEMPLE_ACCENT_Y_OFFSET = 40

/** Glyph decoration triangle parameters. */
const GLYPH_TRIANGLE_SIZE = 16
const GLYPH_CONTOUR_WIDTH = 1

/**
 * Build stepped pyramid with terraced stone blocks.
 * Each step is a horizontally-centered rectangle, alternating stone/stoneShade,
 * with ink contours. Temple platform (top) has stoneDeep base + gold accent.
 */
export function buildPyramidLayer(palette: PyramidPalette, stepCount: number): Container {
  const layer = new Container()
  layer.label = "layer-pyramid"

  const w = PYRAMID_LOGICAL.width
  const centerX = w / 2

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
    block.stroke({ color: palette.ink, width: CONTOUR_WIDTH })
    layer.addChild(block)
  }

  // Temple platform (top step, stoneDeep)
  const templeY = terraceYForStep(stepCount, stepCount)
  const templeWidth = PYRAMID_TOP_WIDTH
  const templeX = centerX - templeWidth / 2
  const temple = new Graphics()
  temple.label = "templeBase"
  temple.rect(templeX, templeY - TEMPLE_ACCENT_Y_OFFSET, templeWidth, TEMPLE_ACCENT_Y_OFFSET)
  temple.fill({ color: palette.stoneDeep })
  temple.stroke({ color: palette.ink, width: CONTOUR_WIDTH })
  layer.addChild(temple)

  // Gold accent on temple top
  const accent = new Graphics()
  accent.label = "templeAccent"
  accent.rect(templeX, templeY - TEMPLE_ACCENT_Y_OFFSET - TEMPLE_ACCENT_HEIGHT, templeWidth, TEMPLE_ACCENT_HEIGHT)
  accent.fill({ color: palette.gold })
  layer.addChild(accent)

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
 * - Palette colors: glyph (primary), jade (highlights), ink (contours)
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

  // Create sparse triangle frieze along pyramid base edge
  const baseTriangleSpacing = 120
  const baseY = pyramidBaseY - 10

  for (let x = centerX - PYRAMID_BASE_WIDTH / 2 + 60; x < centerX + PYRAMID_BASE_WIDTH / 2; x += baseTriangleSpacing) {
    // Alternate triangle color using seeded random
    const colorIndex = rng.rangeInt(0, 2)
    const triangleColor = colorIndex === 0 ? palette.glyph : palette.jade
    const contourColor = palette.ink

    // Draw small equilateral triangle pointing up
    drawDecorTriangle(
      layer,
      x,
      baseY,
      GLYPH_TRIANGLE_SIZE,
      triangleColor,
      contourColor,
      `glyphTri-base-${Math.floor(x)}`,
    )
  }

  // Add corner accent triangles at pyramid edges (sparse placement)
  const cornerPositions = [
    { x: centerX - PYRAMID_BASE_WIDTH / 2 + 40, y: pyramidBaseY - 30, label: "glyphTri-corner-left" },
    { x: centerX + PYRAMID_BASE_WIDTH / 2 - 40, y: pyramidBaseY - 30, label: "glyphTri-corner-right" },
  ]

  for (const pos of cornerPositions) {
    drawDecorTriangle(layer, pos.x, pos.y, GLYPH_TRIANGLE_SIZE * 1.2, palette.jade, palette.ink, pos.label)
  }

  // Temple top accent: small triangles
  const templeY = pyramidBaseY * 0.15
  const templeTopX = centerX
  drawDecorTriangle(
    layer,
    templeTopX,
    templeY + 15,
    GLYPH_TRIANGLE_SIZE * 0.8,
    palette.glyph,
    palette.ink,
    "glyphTri-temple-top",
  )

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
 * @param strokeColor - Contour color (palette numeric)
 * @param label - Sprite label for debugging
 */
function drawDecorTriangle(
  layer: Container,
  centerX: number,
  baseY: number,
  size: number,
  fillColor: number,
  strokeColor: number,
  label: string,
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
  triangle.stroke({ color: strokeColor, width: GLYPH_CONTOUR_WIDTH })

  layer.addChild(triangle)
}
