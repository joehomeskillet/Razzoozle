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
 *
 * Sprite hydration (pyr-p5-c): `createPyramidLayers` takes an optional
 * `PyramidLayerAssets` map (loaded by `assets/loadPyramidSceneAssets.ts`).
 * When a texture is supplied, an extra Sprite is mounted on top of the
 * already-procedural layer; without it the layer is byte-for-byte what the
 * builder module drew (Sprite-mit-prozeduralem-Fallback-Idiom, same
 * contract as flower-battle's `gardenLayers.ts` LayerAssets). The frozen
 * `buildPyramidLayer` / `buildGlyphDecorLayer` / `buildJungle*Layer`
 * signatures (§3 Signatur-Freeze) are never touched — hydration only adds
 * children to the Container each builder already returned.
 */

import { Container, Graphics, Sprite, Texture } from "pixi.js"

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
 * Sky — vertical gradient (zenith → horizon) with cloud banks and haze.
 *
 * Builds:
 * - Enhanced vertical gradient: zenith (deep) → horizon (light & warm)
 * - 2 cloud bank layers per FLB idiom: overlapping ellipses merged into
 *   unified cloud silhouettes, white-blue tone, larger & denser
 * - Horizon haze (bright alpha zone above jungle)
 *
 * (WP-PY-V3: visual polish per FLB gardenLayers idiom, fix-runde-1)
 * ────────────────────────────────────────────────────────────────────── */
export function buildSkyLayer(palette: PyramidPalette): Container {
  const layer = new Container()
  layer.label = "layer-sky"
  const w = PYRAMID_LOGICAL_WIDTH
  const h = PYRAMID_LOGICAL_HEIGHT
  const horizonY = h * 0.6

  // --- Enhanced vertical sky gradient (zenith → horizon) ---
  // More intermediate steps & greater color distance for visible contrast.
  // Zenith: deeper sky tone. Horizon: lighter, warmer tone.
  const skyGradient = new Graphics()
  skyGradient.label = "sky-gradient"

  // Zenith band (deep, saturated)
  skyGradient.rect(0, 0, w, h * 0.2)
  skyGradient.fill({ color: palette.sky, alpha: 1.0 })

  // Upper-mid transition (medium depth)
  skyGradient.rect(0, h * 0.2, w, h * 0.15)
  skyGradient.fill({ color: palette.sky, alpha: 0.9 })

  // Mid-sky transition (blending toward horizon)
  skyGradient.rect(0, h * 0.35, w, h * 0.15)
  skyGradient.fill({ color: palette.skyHorizon, alpha: 0.6 })

  // Lower-sky warm transition (lighter)
  skyGradient.rect(0, h * 0.5, w, h * 0.1)
  skyGradient.fill({ color: palette.skyHorizon, alpha: 0.75 })

  // Horizon band (warmest, lightest)
  skyGradient.rect(0, horizonY, w, h - horizonY)
  skyGradient.fill({ color: palette.skyHorizon, alpha: 1.0 })

  layer.addChild(skyGradient)

  // --- Cloud banks (2 dense strata: far & near) ---
  // FLB pattern: per bank, multiple overlapping ellipses in ONE Graphics
  // with ONE fill color → optical merge into unified cloud silhouette.
  // Cloud color: white-ish blue derived from sky token (lighter than zenith).

  // Far clouds: smaller, higher, subtler
  const cloudsFar = new Graphics()
  cloudsFar.label = "clouds-far"
  // Cloud tone: lighter version of sky (opacity-based lightening via alpha)
  const cloudFarAlpha = 0.72
  const cloudFarY = h * 0.18

  // 5 overlapping ellipses per cloud bank to create merged puff
  const farCloudCenters = [380, 920, 1520] as const
  for (const cx of farCloudCenters) {
    // Main body (larger ellipse)
    cloudsFar.ellipse(cx, cloudFarY, 140, 50)
    cloudsFar.fill({ color: palette.sky, alpha: cloudFarAlpha })
    // Overlapping right puff (merges visually)
    cloudsFar.ellipse(cx + 85, cloudFarY - 8, 110, 42)
    cloudsFar.fill({ color: palette.sky, alpha: cloudFarAlpha })
    // Overlapping left puff
    cloudsFar.ellipse(cx - 75, cloudFarY - 10, 100, 38)
    cloudsFar.fill({ color: palette.sky, alpha: cloudFarAlpha })
    // Top-center bubble (rounds top edge)
    cloudsFar.ellipse(cx + 20, cloudFarY - 30, 90, 45)
    cloudsFar.fill({ color: palette.sky, alpha: cloudFarAlpha * 0.9 })
  }
  layer.addChild(cloudsFar)

  // Near clouds: larger, lower, more prominent
  const cloudsNear = new Graphics()
  cloudsNear.label = "clouds-near"
  const cloudNearAlpha = 0.8
  const cloudNearY = h * 0.38

  // 5–6 overlapping ellipses per bank for fuller, denser clouds
  const nearCloudCenters = [360, 1100, 1820] as const
  for (const cx of nearCloudCenters) {
    // Main body (larger)
    cloudsNear.ellipse(cx, cloudNearY, 180, 62)
    cloudsNear.fill({ color: palette.sky, alpha: cloudNearAlpha })
    // Right puff
    cloudsNear.ellipse(cx + 110, cloudNearY - 12, 140, 52)
    cloudsNear.fill({ color: palette.sky, alpha: cloudNearAlpha })
    // Left puff
    cloudsNear.ellipse(cx - 100, cloudNearY - 14, 130, 50)
    cloudsNear.fill({ color: palette.sky, alpha: cloudNearAlpha })
    // Top-center rounded cap
    cloudsNear.ellipse(cx + 30, cloudNearY - 40, 120, 55)
    cloudsNear.fill({ color: palette.sky, alpha: cloudNearAlpha * 0.85 })
    // Extra right-top for fullness
    cloudsNear.ellipse(cx + 140, cloudNearY - 35, 100, 48)
    cloudsNear.fill({ color: palette.sky, alpha: cloudNearAlpha * 0.8 })
  }
  layer.addChild(cloudsNear)

  // --- Horizon haze (bright alpha zone above jungle) ---
  const horizonHaze = new Graphics()
  horizonHaze.label = "horizon-haze"
  horizonHaze.rect(0, horizonY - 80, w, 120)
  horizonHaze.fill({ color: palette.skyHorizon, alpha: 0.4 })
  layer.addChild(horizonHaze)

  return layer
}

/* ─────────────────────────────────────────────────────────────────────────
 * Sun — core + 3 halo rings with alpha-falloff, no rays (per FLB soft glow).
 *
 * (WP-PY-V3: soft halos instead of hard rays, fix-runde-1)
 * ────────────────────────────────────────────────────────────────────── */
const SUN_RADIUS = 80
const SUN_INNER_HALO_RADIUS = 130
const SUN_MIDDLE_HALO_RADIUS = 170
const SUN_OUTER_HALO_RADIUS = 220

export function buildSunLayer(palette: PyramidPalette): Container {
  const layer = new Container()
  layer.label = "layer-sun"
  const w = PYRAMID_LOGICAL_WIDTH
  const h = PYRAMID_LOGICAL_HEIGHT
  const sunX = w * 0.75
  const sunY = h * 0.55

  // --- Sun holder container for repositionability ---
  const sunHolder = new Container()
  sunHolder.label = "sun-holder"
  sunHolder.position.set(sunX, sunY)

  // --- Outer halo (very soft falloff) ---
  const outerHalo = new Graphics()
  outerHalo.label = "sun-outer-halo"
  outerHalo.circle(0, 0, SUN_OUTER_HALO_RADIUS)
  outerHalo.fill({ color: palette.torch, alpha: 0.04 })
  sunHolder.addChild(outerHalo)

  // --- Middle halo (gentle) ---
  const middleHalo = new Graphics()
  middleHalo.label = "sun-middle-halo"
  middleHalo.circle(0, 0, SUN_MIDDLE_HALO_RADIUS)
  middleHalo.fill({ color: palette.torch, alpha: 0.1 })
  sunHolder.addChild(middleHalo)

  // --- Inner halo (brighter) ---
  const innerHalo = new Graphics()
  innerHalo.label = "sun-inner-halo"
  innerHalo.circle(0, 0, SUN_INNER_HALO_RADIUS)
  innerHalo.fill({ color: palette.torch, alpha: 0.22 })
  sunHolder.addChild(innerHalo)

  // --- Sun core ---
  const sunDisc = new Graphics()
  sunDisc.label = "sun-disc"
  sunDisc.circle(0, 0, SUN_RADIUS)
  sunDisc.fill({ color: palette.sun })
  sunHolder.addChild(sunDisc)

  layer.addChild(sunHolder)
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

/**
 * Optional Sprite-hydration map for the structure/deco layers (pyr-p5-c).
 * Every entry is optional; a missing entry leaves the builder's procedural
 * `Graphics` output untouched (existing tests + the no-assets scene render
 * stay exactly as before this WP).
 */
export interface PyramidLayerAssets {
  /**
   * Licensed glyph emblem (vendor/glyphs/quetzalcoatl-symbol-01.png) mounted
   * as an extra centred Sprite on top of `buildGlyphDecorLayer`'s procedural
   * triangle frieze — never replaces it.
   */
  glyphMotif?: Texture
}

/** Emblem sprite fit (longest side, logical px) and vertical anchor ratio. */
const GLYPH_MOTIF_MAX_SIDE = 96
const GLYPH_MOTIF_Y_RATIO = 0.14

/**
 * Mount the licensed glyph emblem on top of the procedural glyph-decor
 * layer when a texture is supplied. No-op (layer stays exactly as
 * `buildGlyphDecorLayer` drew it) when `texture` is undefined or empty —
 * the Sprite-mit-prozeduralem-Fallback-Idiom.
 */
function hydrateGlyphDecorSprite(
  layer: Container,
  texture: Texture | undefined,
): void {
  if (!texture || texture.width <= 0 || texture.height <= 0) return
  const sprite = new Sprite(texture)
  sprite.label = "glyph-motif-sprite"
  sprite.anchor.set(0.5, 0.5)
  const scale = GLYPH_MOTIF_MAX_SIDE / Math.max(texture.width, texture.height)
  sprite.scale.set(scale)
  sprite.position.set(
    PYRAMID_LOGICAL_WIDTH / 2,
    PYRAMID_LOGICAL_HEIGHT * GLYPH_MOTIF_Y_RATIO,
  )
  sprite.alpha = 0.92
  layer.addChild(sprite)
}

export function createPyramidLayers(
  palette: PyramidPalette,
  stepCount: number,
  assets?: PyramidLayerAssets,
): PyramidLayerSet {
  const sky = buildSkyLayer(palette)
  const sun = buildSunLayer(palette)
  const jungleFar = buildJungleFarLayer(palette)
  const jungleMid = buildJungleMidLayer(palette)
  const pyramid = buildPyramidLayer(palette, stepCount)
  const glyphDecor = buildGlyphDecorLayer(palette)
  hydrateGlyphDecorSprite(glyphDecor, assets?.glyphMotif)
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
