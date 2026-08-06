/**
 * Ordered pyramid layers (Pyramid Maya scene wave 3, Task pyr-p3-a2).
 *
 * - Child order is the z-order contract tested by PyramidScene tests.
 * - Procedural Graphics placeholders only — no sprites/assets this wave.
 * - All colors are pulled from the resolved `PyramidPalette` (no hex literals).
 *
 * Pattern source: deep-sea/rendering/trenchLayers.ts (builder-per-layer
 * + stable ordered-list idiom).
 */

import { Container, Graphics } from "pixi.js"

import type { PyramidPalette } from "./pyramidPalette"

/** Fixed logical pyramid viewport (design §3: 16:9 presenter canvas). */
export const PYRAMID_LOGICAL_WIDTH = 1920
export const PYRAMID_LOGICAL_HEIGHT = 1080

export const PYRAMID_LAYER_LABELS = [
  "layer-sky",
  "layer-sun",
  "layer-jungle-far",
  "layer-stone",
  "layer-jungle-near",
  "layer-treasure",
  "layer-torch",
  "layer-foreground",
  "layer-presenter-hud",
] as const

export type PyramidLayerLabel = (typeof PYRAMID_LAYER_LABELS)[number]

export interface PyramidLayerSet {
  sky: Container
  sun: Container
  jungleFar: Container
  stone: Container
  jungleNear: Container
  treasure: Container
  torch: Container
  foreground: Container
  presenterHud: Container
  /** Stable ordered list matching PYRAMID_LAYER_LABELS. */
  ordered: Container[]
}

/* ─────────────────────────────────────────────────────────────────────────
 * Sky — two-band horizon gradient (pale sky → warm horizon glow).
 * ────────────────────────────────────────────────────────────────────── */
export function buildSkyLayer(palette: PyramidPalette): Container {
  const layer = new Container()
  layer.label = "layer-sky"
  const w = PYRAMID_LOGICAL_WIDTH
  const h = PYRAMID_LOGICAL_HEIGHT
  const horizonY = h * 0.6

  const topSky = new Graphics()
  topSky.label = "skyTop"
  topSky.rect(0, 0, w, horizonY)
  topSky.fill({ color: palette.sky })
  layer.addChild(topSky)

  const horizonGlow = new Graphics()
  horizonGlow.label = "skyHorizon"
  horizonGlow.rect(0, horizonY, w, h - horizonY)
  horizonGlow.fill({ color: palette.skyHorizon })
  layer.addChild(horizonGlow)

  return layer
}

/* ─────────────────────────────────────────────────────────────────────────
 * Sun — circular orb with subtle glow falloff at horizon.
 * ────────────────────────────────────────────────────────────────────── */
const SUN_RADIUS = 80
const SUN_GLOW_RADIUS = 150

export function buildSunLayer(palette: PyramidPalette): Container {
  const layer = new Container()
  layer.label = "layer-sun"
  const w = PYRAMID_LOGICAL_WIDTH
  const h = PYRAMID_LOGICAL_HEIGHT
  const sunX = w * 0.75
  const sunY = h * 0.55

  const glow = new Graphics()
  glow.label = "sunGlow"
  glow.circle(sunX, sunY, SUN_GLOW_RADIUS)
  glow.fill({ color: palette.torch, alpha: 0.15 })
  layer.addChild(glow)

  const sun = new Graphics()
  sun.label = "sun"
  sun.circle(sunX, sunY, SUN_RADIUS)
  sun.fill({ color: palette.sun })
  layer.addChild(sun)

  return layer
}

/* ─────────────────────────────────────────────────────────────────────────
 * Jungle far — distant tree line silhouette at horizon.
 * ────────────────────────────────────────────────────────────────────── */
export function buildJungleFarLayer(palette: PyramidPalette): Container {
  const layer = new Container()
  layer.label = "layer-jungle-far"
  const w = PYRAMID_LOGICAL_WIDTH
  const h = PYRAMID_LOGICAL_HEIGHT

  const treeLine = new Graphics()
  treeLine.label = "treeLine"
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

/* ─────────────────────────────────────────────────────────────────────────
 * Stone — pyramid silhouette with stepped base layers.
 * ────────────────────────────────────────────────────────────────────── */
export function buildStoneLayer(palette: PyramidPalette): Container {
  const layer = new Container()
  layer.label = "layer-stone"
  const w = PYRAMID_LOGICAL_WIDTH
  const h = PYRAMID_LOGICAL_HEIGHT

  const pyramid = new Graphics()
  pyramid.label = "pyramid"
  pyramid.moveTo(w * 0.5, h * 0.2)
  pyramid.lineTo(w * 0.15, h * 0.65)
  pyramid.lineTo(w * 0.85, h * 0.65)
  pyramid.closePath()
  pyramid.fill({ color: palette.stone })
  layer.addChild(pyramid)

  const pyramidShade = new Graphics()
  pyramidShade.label = "pyramidShade"
  pyramidShade.moveTo(w * 0.5, h * 0.2)
  pyramidShade.lineTo(w * 0.85, h * 0.65)
  pyramidShade.lineTo(w * 0.5, h * 0.65)
  pyramidShade.closePath()
  pyramidShade.fill({ color: palette.stoneShade })
  layer.addChild(pyramidShade)

  const base = new Graphics()
  base.label = "pyramidBase"
  base.rect(w * 0.1, h * 0.65, w * 0.8, h * 0.15)
  base.fill({ color: palette.stoneDeep })
  layer.addChild(base)

  return layer
}

/* ─────────────────────────────────────────────────────────────────────────
 * Jungle near — foreground dense foliage texture hint.
 * ────────────────────────────────────────────────────────────────────── */
export function buildJungleNearLayer(palette: PyramidPalette): Container {
  const layer = new Container()
  layer.label = "layer-jungle-near"
  const w = PYRAMID_LOGICAL_WIDTH
  const h = PYRAMID_LOGICAL_HEIGHT

  const foliage = new Graphics()
  foliage.label = "foliage"
  foliage.rect(0, h * 0.8, w, h * 0.2)
  foliage.fill({ color: palette.jungleNear, alpha: 0.6 })
  layer.addChild(foliage)

  return layer
}

/* ─────────────────────────────────────────────────────────────────────────
 * Treasure — placeholder container for gold/jade highlights (populated later).
 * ────────────────────────────────────────────────────────────────────── */
export function buildTreasureLayer(): Container {
  const layer = new Container()
  layer.label = "layer-treasure"
  return layer
}

/* ─────────────────────────────────────────────────────────────────────────
 * Torch — placeholder container for torch/glyph effects (populated later).
 * ────────────────────────────────────────────────────────────────────── */
export function buildTorchLayer(): Container {
  const layer = new Container()
  layer.label = "layer-torch"
  return layer
}

/* ─────────────────────────────────────────────────────────────────────────
 * Foreground — bottom vignette for frame edge depth perception.
 * ────────────────────────────────────────────────────────────────────── */
export function buildForegroundLayer(palette: PyramidPalette): Container {
  const layer = new Container()
  layer.label = "layer-foreground"
  const h = PYRAMID_LOGICAL_HEIGHT
  const vignette = new Graphics()
  vignette.label = "foregroundVignette"
  vignette.rect(0, h * 0.88, PYRAMID_LOGICAL_WIDTH, h * 0.12)
  vignette.fill({ color: palette.ink, alpha: 0.3 })
  layer.addChild(vignette)
  return layer
}

/* ─────────────────────────────────────────────────────────────────────────
 * Presenter HUD — reserved empty layer for DOM/canvas overlay.
 * ────────────────────────────────────────────────────────────────────── */
export function buildPresenterHudLayer(): Container {
  const layer = new Container()
  layer.label = "layer-presenter-hud"
  return layer
}

export function createPyramidLayers(palette: PyramidPalette): PyramidLayerSet {
  const sky = buildSkyLayer(palette)
  const sun = buildSunLayer(palette)
  const jungleFar = buildJungleFarLayer(palette)
  const stone = buildStoneLayer(palette)
  const jungleNear = buildJungleNearLayer(palette)
  const treasure = buildTreasureLayer()
  const torch = buildTorchLayer()
  const foreground = buildForegroundLayer(palette)
  const presenterHud = buildPresenterHudLayer()

  return {
    sky,
    sun,
    jungleFar,
    stone,
    jungleNear,
    treasure,
    torch,
    foreground,
    presenterHud,
    ordered: [sky, sun, jungleFar, stone, jungleNear, treasure, torch, foreground, presenterHud],
  }
}
