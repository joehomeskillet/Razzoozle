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
 *
 * Scene backdrop (pybg-2): `assets.sceneBackdrop` (the licensed
 * `pyramid-scene-bg.png`) is the one exception to "hydration only adds
 * children" — when present it REPLACES the sky/sun/jungle-hill/pyramid-body
 * painters' output (see `createPyramidLayers`) instead of layering on top,
 * because those painters draw the same subject matter (sky, pyramid) the
 * backdrop already renders. When active, procedural layers that would double
 * the baked backdrop content (glyph-decor, jungle-foreground) are also
 * disabled, and their sprite hydration is skipped (pyrpol-1).
 */

import { Container, Graphics, Sprite, Texture } from "pixi.js"

import type { PyramidPalette } from "./pyramidPalette"
import { buildGlyphDecorLayer, buildPyramidLayer } from "./buildPyramidStructure"
import {
  buildJungleFarLayer,
  buildJungleForegroundLayer,
  buildJungleMidLayer,
} from "./buildJungleLayers"
import {
  hydrateJungleFarSpriteLayer,
  hydrateJungleMidSpriteLayer,
  hydrateJungleForegroundSpriteLayer,
} from "./jungleSpriteAssets"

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

/** Lighten a Pixi 0xRRGGBB color by blending each channel toward white.
 *  `factor` in (0, 1); higher = lighter. Mirrors flower-battle's
 *  `gardenLayers.ts` `lightenColor` helper (no shared cross-experience
 *  color util exists yet, so this is a local, byte-identical copy). */
function lightenColor(color: number, factor: number): number {
  const red = Math.round(((color >> 16) & 0xff) + (255 - ((color >> 16) & 0xff)) * factor)
  const green = Math.round(((color >> 8) & 0xff) + (255 - ((color >> 8) & 0xff)) * factor)
  const blue = Math.round((color & 0xff) + (255 - (color & 0xff)) * factor)
  return (red << 16) | (green << 8) | blue
}

/* ─────────────────────────────────────────────────────────────────────────
 * Sky — vertical gradient (zenith → horizon) with cloud banks and haze.
 *
 * Builds:
 * - Enhanced vertical gradient: zenith (deep) → horizon (light & warm)
 * - 2 cloud bank layers per FLB idiom: ALL puffs of a bank pathed into one
 *   Graphics, ONE fill() call per bank/stratum → merged silhouette instead
 *   of overlapping alpha-blended discs. Cloud tone: `lightenColor` off
 *   `skyHorizon` (clouds must read lighter than the sky, not just more
 *   transparent).
 * - Horizon haze (bright alpha zone above jungle)
 *
 * (WP-PY-V3: visual polish per FLB gardenLayers idiom, fix-runde-2)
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
  // FLB pattern (gardenLayers.ts): every puff-ellipse of a bank is pathed
  // into the SAME Graphics without an intermediate fill() — only ONE fill()
  // call closes out the whole bank. That is what merges the overlapping
  // ellipses into a single flat-shaded silhouette instead of visibly
  // double-blended, bubble-like discs. Cloud tone is `lightenColor` off
  // `skyHorizon` so clouds read distinctly brighter than the sky behind
  // them (matching sky must never be used as the cloud fill — that was
  // the bug: alpha-only softening of the dark sky token still reads dark).
  const cloudColor = lightenColor(palette.skyHorizon, 0.62)

  // Each bank's puffs share one bottom baseline (center.y = baseline - ry)
  // so the bank silhouette gets a flat underside with a bumpy, domed top —
  // the FLB cumulus read. 2 dense, large banks per stratum beat 3 thin ones.
  const cloudPuffs = [
    [-0.82, 1.0, 0.42],
    [-0.35, 1.14, 0.53],
    [0.22, 1.3, 0.6],
    [0.78, 1.05, 0.46],
    [1.2, 0.82, 0.36],
  ] as const

  // Far clouds: smaller, higher, subtler
  const cloudsFar = new Graphics()
  cloudsFar.label = "clouds-far"
  const cloudFarAlpha = 0.78
  const cloudFarBaselineY = h * 0.21
  const cloudFarScale = 130
  const farBankCenters = [460, 1420] as const
  for (const cx of farBankCenters) {
    for (const [dxRatio, rxRatio, ryRatio] of cloudPuffs) {
      const rx = cloudFarScale * rxRatio
      const ry = cloudFarScale * ryRatio
      cloudsFar.ellipse(cx + dxRatio * cloudFarScale, cloudFarBaselineY - ry, rx, ry)
    }
  }
  cloudsFar.fill({ color: cloudColor, alpha: cloudFarAlpha })
  layer.addChild(cloudsFar)

  // Near clouds: larger, lower, more prominent
  const cloudsNear = new Graphics()
  cloudsNear.label = "clouds-near"
  const cloudNearAlpha = 0.88
  const cloudNearBaselineY = h * 0.42
  const cloudNearScale = 190
  const nearBankCenters = [360, 1580] as const
  for (const cx of nearBankCenters) {
    for (const [dxRatio, rxRatio, ryRatio] of cloudPuffs) {
      const rx = cloudNearScale * rxRatio
      const ry = cloudNearScale * ryRatio
      cloudsNear.ellipse(cx + dxRatio * cloudNearScale, cloudNearBaselineY - ry, rx, ry)
    }
  }
  cloudsNear.fill({ color: cloudColor, alpha: cloudNearAlpha })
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

  /**
   * Jungle vendor sprite sheets (pyr-p5-pysprite-1). Each optional; when
   * supplied, sprites are mounted as overlays on top of the procedural
   * jungle layers. Missing/empty textures trigger fallback: procedural
   * silhouette stays byte-identical to the no-assets render.
   *
   * Frame coords live in native PNG pixels (frame-map.md). Hydration scales
   * them to the live texture size (loader may downscale via jungle_ budget)
   * so UV clips stay in-bounds — see `clipSpriteFrame` + `SHEET_NATIVE_SIZE`.
   * Liana is edge-framed only (left/right); pyramid apex stays clear.
   *
   * - `palmTrees`: palm-trees-01.png (2375×952, 3 palms)
   * - `bushes`: bushes-01.png (2276×1215, 5×3 grid)
   * - `treesGrass`: trees-grass-01.png (2176×1152, 3×2 grid)
   * - `monsteraLeaves`: monstera-leaves-01.png (2431×406, 5 leaves)
   * - `lianaCurtain`: liana-curtain-01.png (1024×547, edge vine framing)
   */
  palmTrees?: Texture
  bushes?: Texture
  treesGrass?: Texture
  monsteraLeaves?: Texture
  lianaCurtain?: Texture

  /**
   * Full-bleed vendor scene backdrop (`structure_scene_bg_01`,
   * `pyramid-scene-bg.png`, 1920×1080 — sky, clouds, jungle horizon, the
   * Chichén-Itzá pyramid, and the foreground meadow baked into one licensed
   * PNG, see WP pybg-2 / frame-map.md). When supplied, this Sprite is
   * mounted as the backmost child of the sky layer and the procedural sky,
   * sun, jungle-hill (far/mid), and pyramid-body painters are skipped
   * entirely by `createPyramidLayers` so the two never overlap. Missing or
   * zero-sized texture keeps the fully procedural scene exactly as before —
   * Sprite-mit-prozeduralem-Fallback-Idiom, same contract as `glyphMotif`.
   * Glyph decor and jungle foreground are also disabled when active (pyrpol-1).
   */
  sceneBackdrop?: Texture
}

/** Emblem sprite fit (longest side, logical px) and vertical anchor ratio. */
const GLYPH_MOTIF_MAX_SIDE = 96
const GLYPH_MOTIF_Y_RATIO = 0.14

/** Edge band horizontal extent as percentage of canvas width (10.94%). */
const EDGE_BAND_WIDTH_PERCENT = 0.1094

/** Horizon line horizontal split as percentage of canvas height (75.7%). */
const HORIZON_SPLIT_HEIGHT_PERCENT = 0.757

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

function hasUsableTexture(texture: Texture | undefined): texture is Texture {
  return texture != null && texture.width > 0 && texture.height > 0
}

/** Bare labeled container — used in place of a procedural builder's output
 *  when the scene backdrop takes over that layer's content (pybg-2). */
function createEmptyLayer(label: PyramidLayerLabel): Container {
  const layer = new Container()
  layer.label = label
  return layer
}

/**
 * Mount the full-bleed scene backdrop as the backmost child of the sky
 * layer, scaled to cover the whole logical canvas. No-op (defensive,
 * mirrors `hydrateGlyphDecorSprite`) when `texture` is missing/zero-sized.
 */
function mountSceneBackdropSprite(sky: Container, texture: Texture | undefined): void {
  if (!hasUsableTexture(texture)) return
  const sprite = new Sprite(texture)
  sprite.label = "scene-backdrop-sprite"
  sprite.position.set(0, 0)
  sprite.width = PYRAMID_LOGICAL_WIDTH
  sprite.height = PYRAMID_LOGICAL_HEIGHT
  sky.addChild(sprite)
}

/**
 * Cover the pale edge bands of the backdrop PNG with opaque rectangles to hide
 * luminance mismatches at the frame edges (pyrpol-1).
 * Backdrop PNG is 1920px wide but real content is only x=210…1710 (10.94%).
 * Left and right bands get sky color above horizon (75.7%), meadow color below.
 */
function coverBackdropEdgeBands(sky: Container, palette: PyramidPalette): void {
  const w = PYRAMID_LOGICAL_WIDTH
  const h = PYRAMID_LOGICAL_HEIGHT
  const horizonY = h * HORIZON_SPLIT_HEIGHT_PERCENT
  const bandWidth = w * EDGE_BAND_WIDTH_PERCENT

  const edges = new Graphics()
  edges.label = "backdrop-edge-covers"

  // Top-left band: sky color
  edges.rect(0, 0, bandWidth, horizonY)
  edges.fill({ color: palette.sky, alpha: 1.0 })

  // Bottom-left band: jungle near/meadow color
  edges.rect(0, horizonY, bandWidth, h - horizonY)
  edges.fill({ color: palette.jungleNear, alpha: 1.0 })

  // Top-right band: sky color
  edges.rect(w - bandWidth, 0, bandWidth, horizonY)
  edges.fill({ color: palette.sky, alpha: 1.0 })

  // Bottom-right band: jungle near/meadow color
  edges.rect(w - bandWidth, horizonY, bandWidth, h - horizonY)
  edges.fill({ color: palette.jungleNear, alpha: 1.0 })

  sky.addChild(edges)
}

export function createPyramidLayers(
  palette: PyramidPalette,
  stepCount: number,
  assets?: PyramidLayerAssets,
): PyramidLayerSet {
  // Sprite-mit-prozeduralem-Fallback-Idiom, scene-wide: when the licensed
  // scene backdrop is loaded, it replaces the procedural sky/sun/jungle-hill
  // (far+mid)/pyramid-body painters outright (instead of layering an extra
  // Sprite on top of them, unlike glyphMotif/jungle overlays below) so the
  // photographic backdrop and the hand-drawn silhouettes never double up.
  // Without a usable texture this branch never triggers — byte-identical to
  // the pre-pybg-2 procedural scene.
  const backdropActive = hasUsableTexture(assets?.sceneBackdrop)

  const sky = backdropActive ? createEmptyLayer("layer-sky") : buildSkyLayer(palette)
  mountSceneBackdropSprite(sky, assets?.sceneBackdrop)
  if (backdropActive) {
    coverBackdropEdgeBands(sky, palette)
  }
  const sun = backdropActive ? createEmptyLayer("layer-sun") : buildSunLayer(palette)
  const jungleFar = backdropActive
    ? createEmptyLayer("layer-jungle-far")
    : buildJungleFarLayer(palette)
  const jungleMid = backdropActive
    ? createEmptyLayer("layer-jungle-mid")
    : buildJungleMidLayer(palette)
  const pyramid = backdropActive
    ? createEmptyLayer("layer-pyramid")
    : buildPyramidLayer(palette, stepCount)
  const glyphDecor = backdropActive
    ? createEmptyLayer("layer-glyph-decor")
    : buildGlyphDecorLayer(palette)
  if (!backdropActive) {
    hydrateGlyphDecorSprite(glyphDecor, assets?.glyphMotif)
  }
  const teamClimbers = buildTeamClimbersLayer()
  const jungleForeground = backdropActive
    ? createEmptyLayer("layer-jungle-foreground")
    : buildJungleForegroundLayer(palette)
  const particles = buildParticlesLayer()
  const presenterHud = buildPresenterHudLayer()

  // Mount jungle sprite overlays when assets are provided (pyr-p5-pysprite-1).
  // Procedural silhouettes stay byte-identical when assets are missing.
  // Skip hydration when backdrop is active to avoid doubling vegetation (pyrpol-1).
  if (!backdropActive) {
    hydrateJungleFarSpriteLayer(jungleFar, assets?.palmTrees, assets?.treesGrass)
    hydrateJungleMidSpriteLayer(jungleMid, assets?.palmTrees, assets?.treesGrass, assets?.bushes)
    hydrateJungleForegroundSpriteLayer(
      jungleForeground,
      assets?.bushes,
      assets?.monsteraLeaves,
      assets?.lianaCurtain,
    )
  }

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
