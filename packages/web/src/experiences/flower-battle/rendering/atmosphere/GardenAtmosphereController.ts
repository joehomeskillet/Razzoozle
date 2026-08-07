/**
 * Garden atmosphere aggregator.
 *
 * Single facade that owns the wind, bird, rabbit, particle, and wind-line
 * sub-controllers. The scene drives this through
 * `update(deltaMs)` after each Pixi ticker frame. Idempotent
 * `destroy()` tears down every owned child.
 *
 * Why this exists: keeps the sub-controllers decoupled for unit
 * testing while presenting a single, stable API to `GardenScene`. The
 * facade never adds allocation pressure — `update()` only writes to
 * pre-built Pixi nodes.
 *
 * FU-Q: a single `GardenWindField` instance is created here and
 * shared with `GardenWindLineController` and
 * `GardenParticleController` so speed-lines and gust leaves stay
 * coherent (same wind direction + same corridor midline).
 */

import { Container, type Texture } from "pixi.js"

import type { GardenPalette } from "../gardenPalette"
import type { GardenRenderQuality } from "../../garden-pixi.types"
import {
  GardenBirdController,
  type BirdSafeZone,
  type GardenBirdTextures,
} from "./GardenBirdController"
import { GardenEggController } from "./GardenEggController"
import { GardenRabbitController } from "./GardenRabbitController"
import {
  GardenParticleController,
} from "./GardenParticleController"
import {
  GardenWindController,
} from "./GardenWindController"
import {
  GardenWindLineController,
} from "./GardenWindLineController"
import {
  type ThemeColorResolver,
} from "../../../_core/color/resolveThemeColor"
import {
  ATMOSPHERE_HEIGHT,
  WIND_FIELD_FLIP_INTERVAL_RANGE,
  type WindFieldState,
} from "./garden-atmosphere.constants"
import {
  DEFAULT_ATMOSPHERE_SEED,
  createSeededRandom,
  type SeededRandom,
} from "./seededRandom"

export interface GardenAtmosphereInput {
  /**
   * Pixi sky-life layer (background — behind distant hills). Reserved for
   * future sky objects. Deprecated for birds: see `skyLifeForeground`.
   * Kept so pre-FU-I callers continue to compile.
   */
  skyLife: Container
  /**
   * FU-I: Pixi sky-life foreground layer — birds mount here so they render
   * ABOVE distant hills / bushes and BELOW grass / trees / fence / plots /
   * flowers. Plumbed straight through to GardenBirdController.
   */
  skyLifeForeground: Container
  /** Pixi ambient layer — motes + gust leaves. */
  ambient: Container
  /** Pixi weather layer — reserved for future wind-blown leaves / pollen. */
  weather: Container
  /**
   * Pixi fence layer — mount point for the rabbits. It sits after the tree
   * layers but before soil-plots and flower-teams in LAYER_LABELS, which is
   * the only band satisfying both owner rules at once: in front of the fence,
   * behind the plants.
   */
  fence: Container
  /** Pixi grass layer — animated tufts. */
  grass: Container
  /** Resolved palette. */
  palette: GardenPalette
  /** Quality tier. `static` short-circuits the bind. */
  quality: GardenRenderQuality
  /** Suppresses all motion when true. */
  prefersReducedMotion: boolean
  /** Seed for the deterministic RNG. */
  seed?: number
  /** Bird wing-up / wing-down textures. Null = empty bird pool. */
  birdTextures?: GardenBirdTextures | null
  /** Wind-leaves textures. Empty = no gust leaves spawn. */
  windLeafTextures?: readonly Texture[]
  /** Mote texture. Null = no motes. */
  moteTexture?: Texture | null
  /** Plot-band safe zones (logical px). Birds reject spawns inside these. */
  safeZones?: readonly BirdSafeZone[]
  /** Sun-holder world position (logical px). Non-null enables the
   *  `SUN_SAFE_RADIUS` exclusion; null disables it (back-compatible). */
  sunPosition?: { x: number; y: number } | null
  /**
   * Color resolver for theme-token lookups. Currently unused inside
   * the aggregator (no owned sub-controller resolves a token color at
   * bind time); kept for callers / tests that already pass it.
   */
  resolveColor?: ThemeColorResolver
  /**
   * FU-R: dedicated container for falling egg sprites. Birds drop
   * via the `GardenEggController` mounted on this layer. Falls back
   * to a private container when omitted (so unit tests can omit it).
   */
  eggContainer?: Container
  /** FU-R: dedicated container for shell-shatter sprites. */
  eggShatterContainer?: Container
  /** FU-R: dedicated container for yolk splats. */
  eggYolkContainer?: Container
  /**
   * FU-R: plant anchor positions (logical px) used to pick the
   * impact-Y line for falling eggs. Empty array → use the constant
   * fall-line (`EGG_IMPACT_Y_FRACTION` × `ATMOSPHERE_HEIGHT`).
   */
  flowerAnchors?: readonly { x: number; y: number }[]
}

export interface BoundGardenAtmosphere {
  update(deltaMs: number): void
  destroy(): void
  /** Test hooks. */
  setGustPeriod(minMs: number, maxMs: number): void
  forceNextGustAt(msFromNow: number): void
  getBirdCount(): number
  getActiveBirdCount(): number
  getRabbitCount(): number
  getActiveRabbitCount(): number
  getMoteCount(): number
  getGustLeafCount(): number
  getGustLeafCapacity(): number
  getWindSample(): number
  getElapsedSeconds(): number
  /** FU-R: stats for the egg subsystem (active eggs, shell pieces, yolk splats). */
  getEggStats(): {
    activeEggs: number
    activeShatters: number
    activeYolks: number
  }
  /**
   * Finale-Nacht firefly mode (WP-SEASON-1B / SDD §14). Forwards to the
   * particle controller's mote recolor + pulse. No-op on static-quality
   * facades.
   */
  setNightMode(active: boolean): void
  /**
   * Owner directive "blätter im wind nur im herbst" (fix/flb-leaves-
   * autumn-only). Forwards to the particle controller's gust-leaf gate —
   * see `GardenParticleController.setSeasonalLeavesEnabled`. No-op on
   * static-quality facades.
   */
  setSeasonalLeavesEnabled(enabled: boolean): void
}

/* --------------------------------------------------------------------------
 * Shared WindField (FU-Q).
 *
 * Single source of truth for `direction` (1 = LTR, -1 = RTL) and
 * `midlineY` (the speed-line corridor centre). The aggregator creates
 * one instance and threads it into both the wind-line controller
 * (which stacks the 6 lines around `midlineY`) and the particle
 * controller (which spawns leaves within ±30 px of `midlineY`).
 * ------------------------------------------------------------------------*/

const DEFAULT_WIND_MIDLINE_FRAC = 0.4

export class GardenWindField {
  private state: WindFieldState = {
    direction: 1,
    midlineY: ATMOSPHERE_HEIGHT * DEFAULT_WIND_MIDLINE_FRAC,
  }
  private readonly rng: SeededRandom
  private elapsedSec = 0
  private nextFlipAtSec: number

  constructor(seed: number) {
    this.rng = createSeededRandom(seed)
    this.nextFlipAtSec = this.rng.range(
      WIND_FIELD_FLIP_INTERVAL_RANGE[0],
      WIND_FIELD_FLIP_INTERVAL_RANGE[1],
    )
  }

  getState(): WindFieldState {
    return this.state
  }

  update(deltaMs: number): void {
    const clamped = Math.min(50, Math.max(0, deltaMs))
    const dt = clamped / 1000
    this.elapsedSec += dt
    if (this.elapsedSec >= this.nextFlipAtSec) {
      const flipped: 1 | -1 = this.state.direction === 1 ? -1 : 1
      this.state = {
        direction: flipped,
        midlineY: this.state.midlineY,
      }
      this.elapsedSec = 0
      this.nextFlipAtSec = this.rng.range(
        WIND_FIELD_FLIP_INTERVAL_RANGE[0],
        WIND_FIELD_FLIP_INTERVAL_RANGE[1],
      )
    }
  }
}

export interface CreateGardenAtmosphereOptions extends GardenAtmosphereInput {}

export function createGardenAtmosphere(
  options: CreateGardenAtmosphereOptions,
): BoundGardenAtmosphere {
  // `static` quality is defensive: the scene never binds the atmosphere in
  // that path. If a test injects it anyway, return a strict no-op.
  if (options.quality === "static") {
    return createNoopAtmosphere()
  }

  const seed = options.seed ?? DEFAULT_ATMOSPHERE_SEED
  const wind = new GardenWindController({
    seed,
    reducedMotion: options.prefersReducedMotion,
  })
  const windField = new GardenWindField(seed)
  const eggContainer = options.eggContainer ?? new Container()
  const eggShatterContainer =
    options.eggShatterContainer ?? new Container()
  const eggYolkContainer = options.eggYolkContainer ?? new Container()
  const eggs = new GardenEggController({
    eggContainer,
    shatterContainer: eggShatterContainer,
    yolkContainer: eggYolkContainer,
    flowerAnchors: options.flowerAnchors ?? [],
    seed,
  })
  const birds = new GardenBirdController({
    seed,
    quality: options.quality,
    reducedMotion: options.prefersReducedMotion,
    // FU-I: plumb the new foreground layer so birds render above distant
    // hills. The legacy `skyLife` option is also passed so pre-FU-I code
    // paths remain covered if a caller sets only one.
    skyLifeForeground: options.skyLifeForeground,
    skyLife: options.skyLife,
    birdTextures: options.birdTextures ?? null,
    safeZones: options.safeZones ?? [],
    sunPosition: options.sunPosition ?? null,
    // FU-R: wire bird drops into the egg controller. FU-EGGPROP: the
    // bird's own rendered width is threaded through so each egg is sized
    // relative to the specific bird that dropped it.
    eggDropper: (x, y, birdWidthPx) => eggs.spawn(x, y, birdWidthPx),
  })
  // Ground hoppers — mounted on `layer-fence`, which sits after the tree
  // layers but before soil-plots and flower-teams in LAYER_LABELS. That band
  // is the only one satisfying both owner rules at once: added after the
  // pickets they render in front of the fence ("hasen immer vor dem zaun"),
  // and being an earlier layer than the plots they pass behind the plants
  // ("hasen müssen hinter den pflanzen sein"). `weather` would put them in
  // front of everything.
  const rabbits = new GardenRabbitController({
    seed,
    quality: options.quality,
    reducedMotion: options.prefersReducedMotion,
    groundLayer: options.fence,
    palette: options.palette,
    safeZones: options.safeZones ?? [],
  })
  const particles = new GardenParticleController({
    seed,
    quality: options.quality,
    reducedMotion: options.prefersReducedMotion,
    ambient: options.ambient,
    grass: options.grass,
    moteTexture: options.moteTexture ?? null,
    windLeafTextures: options.windLeafTextures ?? [],
    palette: options.palette,
    windField,
  })
  // FU-P, FU-Q: cream-yellow Bezier speed-lines in the weather layer.
  // The 6 lines stack tightly around the shared `WindField.midlineY`
  // and drift in the current `windField.direction`.
  const windLines = options.weather
    ? new GardenWindLineController({
        weather: options.weather,
        seed,
        windField,
        reducedMotion: options.prefersReducedMotion,
        quality: options.quality,
      })
    : null

  let destroyed = false

  function update(deltaMs: number): void {
    if (destroyed) return
    const clamped = Math.min(50, Math.max(0, deltaMs))
    const sample = wind.update(clamped)
    windField.update(clamped)
    birds.update(clamped)
    rabbits.update(clamped)
    eggs.update(clamped)
    particles.update(clamped, sample)
    if (windLines) windLines.update(clamped, sample)
  }

  function destroy(): void {
    if (destroyed) return
    destroyed = true
    birds.destroy()
    rabbits.destroy()
    eggs.destroy()
    particles.destroy()
    if (windLines) windLines.destroy()
  }

  return {
    update,
    destroy,
    setGustPeriod: (min, max) => wind.setGustPeriod(min, max),
    forceNextGustAt: (msFromNow) => wind.forceNextGustAt(msFromNow),
    getBirdCount: () => birds.getBirdCount(),
    getActiveBirdCount: () => birds.getActiveBirdCount(),
    getRabbitCount: () => rabbits.getRabbitCount(),
    getActiveRabbitCount: () => rabbits.getActiveRabbitCount(),
    getMoteCount: () => particles.getMoteCount(),
    getGustLeafCount: () => particles.getGustLeafCount(),
    getGustLeafCapacity: () => particles.getGustLeafCapacity(),
    getWindSample: () => wind.getSample(),
    getElapsedSeconds: () => wind.getElapsedSeconds(),
    getEggStats: () => eggs.getStats(),
    setNightMode: (active) => particles.setNightMode(active),
    setSeasonalLeavesEnabled: (enabled) =>
      particles.setSeasonalLeavesEnabled(enabled),
  }
}

function createNoopAtmosphere(): BoundGardenAtmosphere {
  return {
    update: () => {},
    destroy: () => {},
    setGustPeriod: () => {},
    forceNextGustAt: () => {},
    getBirdCount: () => 0,
    getActiveBirdCount: () => 0,
    getRabbitCount: () => 0,
    getActiveRabbitCount: () => 0,
    getMoteCount: () => 0,
    getGustLeafCount: () => 0,
    getGustLeafCapacity: () => 0,
    getWindSample: () => 0,
    getElapsedSeconds: () => 0,
    getEggStats: () => ({ activeEggs: 0, activeShatters: 0, activeYolks: 0 }),
    setNightMode: () => {},
    setSeasonalLeavesEnabled: () => {},
  }
}
