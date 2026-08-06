/**
 * Pyramid layer stack orchestrator (pyr-p3-a1).
 *
 * Exports PYRAMID_LAYER_LABELS contract (§3: 10 layers in z-order).
 * Builds inline layers (sky, sun, particles, presenter-hud) + pulls from builder modules:
 * - buildPyramidStructure.ts: buildPyramidLayer, buildGlyphDecorLayer
 * - buildJungleLayers.ts: buildJungleFarLayer, buildJungleMidLayer, buildJungleForegroundLayer
 *
 * Pattern source: deep-sea/rendering/trenchLayers.ts (builder-per-layer +
 * stable ordered-list idiom). Contract: docs/design/pyramid-wps/contracts/client-contract.md §3.
 */

import { Container, Graphics } from "pixi.js"

import type { PyramidPalette } from "./pyramidPalette"
import { buildGlyphDecorLayer, buildPyramidLayer } from "./buildPyramidStructure"
import {
  buildJungleFarLayer,
  buildJungleForegroundLayer,
  buildJungleMidLayer,
} from "./buildJungleLayers"

/** Fixed logical pyramid viewport (design §3: 16:9 presenter canvas). */
export const PYRAMID_LOGICAL_WIDTH = 1920
export const PYRAMID_LOGICAL_HEIGHT = 1080

/** Layer labels in z-order (child order === array order, test contract). */
export const PYRAMID_LAYER_LABELS = [
  "layer-sky",
  "layer-sun",
  "layer-jungle-far",
  "layer-jungle-mid",
  "layer-pyramid",
  "layer-glyph-decor",
  "layer-team-climbers",
  "layer-jungle-foreground",
  "layer-particles",
  "layer-presenter-hud",
] as const

export type PyramidLayerLabel = (typeof PYRAMID_LAYER_LABELS)[number]

export interface PyramidLayerSet {
  sky: Container
  sun: Container
  jungleFar: Container
  jungleMid: Container
  pyramid: Container
  glyphDecor: Container
  teamClimbers: Container
  jungleForeground: Container
  particles: Container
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
 * Team climbers — empty anchor container; PyramidScene mounts climber slots here.
 * ────────────────────────────────────────────────────────────────────── */
export function buildTeamClimbersLayer(): Container {
  const layer = new Container()
  layer.label = "layer-team-climbers"
  return layer
}

/* ─────────────────────────────────────────────────────────────────────────
 * Particles — empty anchor container; PyramidScene mounts effects here.
 * ────────────────────────────────────────────────────────────────────── */
export function buildParticlesLayer(): Container {
  const layer = new Container()
  layer.label = "layer-particles"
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

export function createPyramidLayers(
  palette: PyramidPalette,
  stepCount: number,
): PyramidLayerSet {
  const sky = buildSkyLayer(palette)
  const sun = buildSunLayer(palette)
  const jungleFar = buildJungleFarLayer(palette)
  const jungleMid = buildJungleMidLayer(palette)
  const pyramid = buildPyramidLayer(palette, stepCount)
  const glyphDecor = buildGlyphDecorLayer(palette)
  const teamClimbers = buildTeamClimbersLayer()
  const jungleForeground = buildJungleForegroundLayer(palette)
  const particles = buildParticlesLayer()
  const presenterHud = buildPresenterHudLayer()

  return {
    sky,
    sun,
    jungleFar,
    jungleMid,
    pyramid,
    glyphDecor,
    teamClimbers,
    jungleForeground,
    particles,
    presenterHud,
    ordered: [
      sky,
      sun,
      jungleFar,
      jungleMid,
      pyramid,
      glyphDecor,
      teamClimbers,
      jungleForeground,
      particles,
      presenterHud,
    ],
  }
}
