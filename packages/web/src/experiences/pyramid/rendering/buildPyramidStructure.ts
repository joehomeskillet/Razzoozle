/**
 * Pyramid structure builders (pyr-p3-a2).
 *
 * - buildPyramidLayer: stepped pyramid with terraced stone blocks, temple base, gold accent.
 * - buildGlyphDecorLayer: placeholder for glyph/carving decoration.
 *
 * Uses stepMath.terraceYForStep() to position each terrace, alternating stone/stoneShade,
 * ink contours. All colors from PyramidPalette (no hex literals).
 *
 * Contract: docs/design/pyramid-wps/contracts/client-contract.md §3.
 */

import { Container, Graphics } from "pixi.js"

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
 * Glyph decoration layer (placeholder).
 * Will be populated with carved glyphs/hieroglyphs in a later wave.
 */
export function buildGlyphDecorLayer(_palette: PyramidPalette): Container {
  const layer = new Container()
  layer.label = "layer-glyph-decor"
  return layer
}
