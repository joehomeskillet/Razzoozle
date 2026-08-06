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
 * - Stacked alpha-shapes for soft zenith→horizon gradient
 * - 2 cloud bank layers (far & near) with overlapping ellipses
 * - Horizon haze (bright alpha zone above jungle)
 *
 * (WP-PY-V3: visual polish per FLB gardenLayers idiom)
 * ────────────────────────────────────────────────────────────────────── */
export function buildSkyLayer(palette: PyramidPalette): Container {
  const layer = new Container()
  layer.label = "layer-sky"
  const w = PYRAMID_LOGICAL_WIDTH
  const h = PYRAMID_LOGICAL_HEIGHT
  const horizonY = h * 0.6

  // --- Soft vertical sky gradient (zenith → horizon) ---
  // Stacked alpha-shapes for weiche Übergänge (no hard band edges)
  const skyGradient = new Graphics()
  skyGradient.label = "sky-gradient"

  // Zenith band (pale sky, full opacity)
  skyGradient.rect(0, 0, w, h * 0.35)
  skyGradient.fill({ color: palette.sky, alpha: 1.0 })

  // Mid-sky transition (gradient via overlapped zone)
  skyGradient.rect(0, h * 0.3, w, h * 0.2)
  skyGradient.fill({ color: palette.sky, alpha: 0.85 })

  // Lower-sky warm transition
  skyGradient.rect(0, h * 0.5, w, h * 0.1)
  skyGradient.fill({ color: palette.skyHorizon, alpha: 0.7 })

  // Horizon glow (warm, fading)
  skyGradient.rect(0, horizonY, w, h - horizonY)
  skyGradient.fill({ color: palette.skyHorizon, alpha: 0.95 })

  layer.addChild(skyGradient)

  // --- Cloud banks (2 strata: far & near) ---
  // Far clouds: lighter, higher, smaller scale
  const cloudsFar = new Graphics()
  cloudsFar.label = "clouds-far"
  const cloudFarStrata = [
    { y: h * 0.15, scale: 0.8, alpha: 0.65 },
    { y: h * 0.25, scale: 0.7, alpha: 0.55 },
  ]
  for (const stratum of cloudFarStrata) {
    for (const [cx, dx] of [
      [320, 0],
      [780, 60],
      [1280, -40],
      [1700, 80],
    ] as const) {
      // Overlapping ellipses for cloud puff effect
      cloudsFar.ellipse(cx + dx, stratum.y, 100 * stratum.scale, 36 * stratum.scale)
      cloudsFar.fill({ color: palette.sky, alpha: stratum.alpha })
      // Brighter rim on right side (light effect)
      cloudsFar.ellipse(
        cx + dx + 55 * stratum.scale,
        stratum.y - 4,
        75 * stratum.scale,
        30 * stratum.scale,
      )
      cloudsFar.fill({ color: palette.skyHorizon, alpha: stratum.alpha * 0.72 })
    }
  }
  layer.addChild(cloudsFar)

  // Near clouds: darker, lower, larger scale
  const cloudsNear = new Graphics()
  cloudsNear.label = "clouds-near"
  const cloudNearStrata = [
    { y: h * 0.38, scale: 1.0, alpha: 0.85 },
    { y: h * 0.48, scale: 0.9, alpha: 0.75 },
  ]
  for (const stratum of cloudNearStrata) {
    for (const [cx, dx] of [
      [280, 20],
      [740, -50],
      [1200, 70],
      [1680, -30],
    ] as const) {
      // Main cloud body
      cloudsNear.ellipse(cx + dx, stratum.y, 120 * stratum.scale, 40 * stratum.scale)
      cloudsNear.fill({ color: palette.skyHorizon, alpha: stratum.alpha })
      // Bright rim
      cloudsNear.ellipse(
        cx + dx + 65 * stratum.scale,
        stratum.y - 6,
        85 * stratum.scale,
        34 * stratum.scale,
      )
      cloudsNear.fill({ color: palette.sky, alpha: stratum.alpha * 0.68 })
    }
  }
  layer.addChild(cloudsNear)

  // --- Horizon haze (bright alpha zone above jungle) ---
  const horizonHaze = new Graphics()
  horizonHaze.label = "horizon-haze"
  // Soft glow band above horizon line
  horizonHaze.rect(0, horizonY - 60, w, 100)
  horizonHaze.fill({ color: palette.skyHorizon, alpha: 0.32 })
  layer.addChild(horizonHaze)

  return layer
}

/* ─────────────────────────────────────────────────────────────────────────
 * Sun — core + 2 halo rings with alpha-falloff + subtle rays.
 *
 * (WP-PY-V3: enhanced glow after gardenLayers.ts sun pattern)
 * ────────────────────────────────────────────────────────────────────── */
const SUN_RADIUS = 80
const SUN_INNER_HALO_RADIUS = 130
const SUN_OUTER_HALO_RADIUS = 200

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

  // --- Outer halo (soft falloff) ---
  const outerHalo = new Graphics()
  outerHalo.label = "sun-outer-halo"
  outerHalo.circle(0, 0, SUN_OUTER_HALO_RADIUS)
  outerHalo.fill({ color: palette.torch, alpha: 0.08 })
  sunHolder.addChild(outerHalo)

  // --- Inner halo (brighter) ---
  const innerHalo = new Graphics()
  innerHalo.label = "sun-inner-halo"
  innerHalo.circle(0, 0, SUN_INNER_HALO_RADIUS)
  innerHalo.fill({ color: palette.torch, alpha: 0.18 })
  sunHolder.addChild(innerHalo)

  // --- Subtle rays (12 directions, soft strokes) ---
  const rays = new Graphics()
  rays.label = "sun-rays"
  for (let i = 0; i < 12; i += 1) {
    const a = (i / 12) * Math.PI * 2
    const x0 = Math.cos(a) * 60
    const y0 = Math.sin(a) * 60
    const x1 = Math.cos(a) * 140
    const y1 = Math.sin(a) * 140
    rays.moveTo(x0, y0)
    rays.lineTo(x1, y1)
    rays.stroke({ color: palette.torch, width: 3, alpha: 0.28 })
  }
  sunHolder.addChild(rays)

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
