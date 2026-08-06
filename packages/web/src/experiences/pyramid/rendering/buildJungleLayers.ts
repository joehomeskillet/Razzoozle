/**
 * Jungle layer builders (pyr-p3-a3).
 *
 * Three silhouette layers providing visual depth:
 * - buildJungleFarLayer: distant tree line at horizon (jungleFar, low opacity).
 * - buildJungleMidLayer: mid-ground foliage band (jungleMid, medium opacity).
 * - buildJungleForegroundLayer: near foreground dense vegetation (jungleNear, opaque).
 *
 * All colors from PyramidPalette (no hex literals).
 * Contract: docs/design/pyramid-wps/contracts/client-contract.md §3.
 */

import { Container, Graphics } from "pixi.js"

import type { PyramidPalette } from "./pyramidPalette"
import { PYRAMID_LOGICAL } from "./stepMath"

/**
 * Far jungle — distant tree line silhouette at horizon.
 * Drawn as a wavy polygon, minimal detail, distant feel.
 */
export function buildJungleFarLayer(palette: PyramidPalette): Container {
  const layer = new Container()
  layer.label = "layer-jungle-far"
  const w = PYRAMID_LOGICAL.width
  const h = PYRAMID_LOGICAL.height

  const treeLine = new Graphics()
  treeLine.label = "treeLineFar"
  treeLine.moveTo(0, h * 0.58)
  treeLine.lineTo(w * 0.12, h * 0.52)
  treeLine.lineTo(w * 0.25, h * 0.56)
  treeLine.lineTo(w * 0.38, h * 0.50)
  treeLine.lineTo(w * 0.52, h * 0.54)
  treeLine.lineTo(w * 0.68, h * 0.48)
  treeLine.lineTo(w * 0.82, h * 0.55)
  treeLine.lineTo(w, h * 0.52)
  treeLine.lineTo(w, h * 0.62)
  treeLine.lineTo(0, h * 0.62)
  treeLine.closePath()
  treeLine.fill({ color: palette.jungleFar, alpha: 0.7 })
  layer.addChild(treeLine)

  return layer
}

/**
 * Mid jungle — mid-ground foliage band with slight texture variation.
 * Drawn as stacked bands with irregular edges for depth.
 */
export function buildJungleMidLayer(palette: PyramidPalette): Container {
  const layer = new Container()
  layer.label = "layer-jungle-mid"
  const w = PYRAMID_LOGICAL.width
  const h = PYRAMID_LOGICAL.height

  const foliageMid = new Graphics()
  foliageMid.label = "foliageMid"
  foliageMid.moveTo(0, h * 0.65)
  foliageMid.lineTo(w * 0.08, h * 0.62)
  foliageMid.lineTo(w * 0.22, h * 0.64)
  foliageMid.lineTo(w * 0.35, h * 0.60)
  foliageMid.lineTo(w * 0.50, h * 0.63)
  foliageMid.lineTo(w * 0.68, h * 0.61)
  foliageMid.lineTo(w * 0.80, h * 0.65)
  foliageMid.lineTo(w, h * 0.62)
  foliageMid.lineTo(w, h * 0.78)
  foliageMid.lineTo(0, h * 0.78)
  foliageMid.closePath()
  foliageMid.fill({ color: palette.jungleMid, alpha: 0.8 })
  layer.addChild(foliageMid)

  return layer
}

/**
 * Jungle foreground — near foreground dense vegetation.
 * Opaque band at frame bottom for depth perception and frame edge softening.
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

  return layer
}
