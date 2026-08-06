/**
 * Ordered trench layers (Deep-Sea scene wave 3, Task 4).
 *
 * - Child order is the z-order contract tested by TrenchScene tests.
 * - Procedural Graphics placeholders only — no sprites/assets this wave.
 * - All colors are pulled from the resolved `DeepSeaPalette` (no hex literals).
 *
 * Pattern source: flower-battle/rendering/gardenLayers.ts (builder-per-layer
 * + stable ordered-list idiom).
 */

import { Container, Graphics } from "pixi.js"

import type { DeepSeaPalette } from "./deepSeaPalette"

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
  "layer-foreground",
  "layer-presenter-hud",
] as const

export type TrenchLayerLabel = (typeof TRENCH_LAYER_LABELS)[number]

export interface TrenchLayerSet {
  waterGradient: Container
  lightRays: Container
  farRock: Container
  bioDecor: Container
  predators: Container
  playerFish: Container
  bubbles: Container
  foreground: Container
  presenterHud: Container
  /** Stable ordered list matching TRENCH_LAYER_LABELS. */
  ordered: Container[]
}

/* ─────────────────────────────────────────────────────────────────────────
 * Water gradient — three stacked bands (top → mid → deep). A true Pixi
 * gradient fill is unnecessary for this wave's procedural placeholder.
 * ────────────────────────────────────────────────────────────────────── */
export function buildWaterGradientLayer(palette: DeepSeaPalette): Container {
  const layer = new Container()
  layer.label = "layer-water-gradient"
  const w = TRENCH_LOGICAL_WIDTH
  const bandH = TRENCH_LOGICAL_HEIGHT / 3

  const top = new Graphics()
  top.label = "waterTop"
  top.rect(0, 0, w, bandH)
  top.fill({ color: palette.waterTop })
  layer.addChild(top)

  const mid = new Graphics()
  mid.label = "waterMid"
  mid.rect(0, bandH, w, bandH)
  mid.fill({ color: palette.waterMid })
  layer.addChild(mid)

  const deep = new Graphics()
  deep.label = "waterDeep"
  deep.rect(0, bandH * 2, w, bandH)
  deep.fill({ color: palette.waterDeep })
  layer.addChild(deep)

  return layer
}

/* ─────────────────────────────────────────────────────────────────────────
 * Light rays — four slanted translucent shafts falling from the surface.
 * ────────────────────────────────────────────────────────────────────── */
const LIGHT_RAY_COUNT = 4
const LIGHT_RAY_WIDTH = 90
const LIGHT_RAY_SLANT = 140
const LIGHT_RAY_DEPTH_RATIO = 0.7
const LIGHT_RAY_ALPHA = 0.12

export function buildLightRaysLayer(palette: DeepSeaPalette): Container {
  const layer = new Container()
  layer.label = "layer-light-rays"
  const w = TRENCH_LOGICAL_WIDTH
  const rayBottom = TRENCH_LOGICAL_HEIGHT * LIGHT_RAY_DEPTH_RATIO

  for (let i = 0; i < LIGHT_RAY_COUNT; i += 1) {
    const topX = w * (0.15 + i * 0.22)
    const ray = new Graphics()
    ray.label = `lightRay-${i}`
    ray.moveTo(topX, 0)
    ray.lineTo(topX + LIGHT_RAY_WIDTH, 0)
    ray.lineTo(topX + LIGHT_RAY_WIDTH - LIGHT_RAY_SLANT, rayBottom)
    ray.lineTo(topX - LIGHT_RAY_SLANT, rayBottom)
    ray.closePath()
    ray.fill({ color: palette.lightRay, alpha: LIGHT_RAY_ALPHA })
    layer.addChild(ray)
  }

  return layer
}

/* ─────────────────────────────────────────────────────────────────────────
 * Far rock — two silhouette ridges (far, lighter/behind; near, darker/front).
 * ────────────────────────────────────────────────────────────────────── */
export function buildFarRockLayer(palette: DeepSeaPalette): Container {
  const layer = new Container()
  layer.label = "layer-far-rock"
  const w = TRENCH_LOGICAL_WIDTH
  const h = TRENCH_LOGICAL_HEIGHT

  const rockFar = new Graphics()
  rockFar.label = "rockFar"
  rockFar.moveTo(0, h)
  rockFar.lineTo(0, h * 0.82)
  rockFar.lineTo(w * 0.18, h * 0.74)
  rockFar.lineTo(w * 0.4, h * 0.86)
  rockFar.lineTo(w * 0.62, h * 0.72)
  rockFar.lineTo(w * 0.84, h * 0.82)
  rockFar.lineTo(w, h * 0.76)
  rockFar.lineTo(w, h)
  rockFar.closePath()
  rockFar.fill({ color: palette.rockFar, alpha: 0.85 })
  layer.addChild(rockFar)

  const rock = new Graphics()
  rock.label = "rock"
  rock.moveTo(0, h)
  rock.lineTo(0, h * 0.92)
  rock.lineTo(w * 0.22, h * 0.86)
  rock.lineTo(w * 0.46, h * 0.95)
  rock.lineTo(w * 0.68, h * 0.84)
  rock.lineTo(w * 0.88, h * 0.93)
  rock.lineTo(w, h * 0.88)
  rock.lineTo(w, h)
  rock.closePath()
  rock.fill({ color: palette.rock })
  layer.addChild(rock)

  return layer
}

/* ─────────────────────────────────────────────────────────────────────────
 * Bio decor — six bioluminescent glow dots along the rock line.
 * ────────────────────────────────────────────────────────────────────── */
const BIO_DECOR_SPOTS: ReadonlyArray<readonly [number, number, number]> = [
  [0.08, 0.9, 5],
  [0.24, 0.86, 4],
  [0.4, 0.93, 6],
  [0.58, 0.85, 4],
  [0.74, 0.91, 5],
  [0.9, 0.87, 4],
]

export function buildBioDecorLayer(palette: DeepSeaPalette): Container {
  const layer = new Container()
  layer.label = "layer-bio-decor"
  const w = TRENCH_LOGICAL_WIDTH
  const h = TRENCH_LOGICAL_HEIGHT

  for (let i = 0; i < BIO_DECOR_SPOTS.length; i += 1) {
    const [fx, fy, r] = BIO_DECOR_SPOTS[i]!
    const glow = new Graphics()
    glow.label = `bioGlow-${i}`
    glow.circle(w * fx, h * fy, r)
    glow.fill({ color: palette.bioGlow, alpha: 0.8 })
    layer.addChild(glow)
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
 * Foreground — bottom vignette so the frame edge reads as trench floor haze.
 * ────────────────────────────────────────────────────────────────────── */
export function buildForegroundLayer(palette: DeepSeaPalette): Container {
  const layer = new Container()
  layer.label = "layer-foreground"
  const h = TRENCH_LOGICAL_HEIGHT
  const vignette = new Graphics()
  vignette.label = "foreground-vignette"
  vignette.rect(0, h * 0.88, TRENCH_LOGICAL_WIDTH, h * 0.12)
  vignette.fill({ color: palette.ink, alpha: 0.35 })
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

export function createTrenchLayers(palette: DeepSeaPalette): TrenchLayerSet {
  const waterGradient = buildWaterGradientLayer(palette)
  const lightRays = buildLightRaysLayer(palette)
  const farRock = buildFarRockLayer(palette)
  const bioDecor = buildBioDecorLayer(palette)
  const predators = buildPredatorsLayer()
  const playerFish = buildPlayerFishLayer()
  const bubbles = buildBubblesLayer()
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
      foreground,
      presenterHud,
    ],
  }
}
