/**
 * Procedural PixiJS v8 garden scene (WP-PIX-05A).
 *
 * - One stable root Container with ordered layers
 * - Fixed logical viewport + letterbox fit on updateLayout
 * - Plot anchors from viewport + team count/order only
 * - updateSnapshot mutates the same root/actors (no new Application/canvas/root)
 * - Idempotent destroy
 *
 * Does not edit host lifecycle types; implements GardenScene + updateSnapshot.
 *
 * SDD §30 (probe-v3): tracks a monotonic `revision` counter alongside the
 * per-plant team roster so the E2E identity exposes BOTH the normalized
 * state vector AND the stable Pixi object references — a probe can cross-
 * check them in a single call rather than relying on canvas existence.
 */

import { Container, Sprite, Texture } from "pixi.js"

import type {
  GardenAssetDiagnostics,
  PlantBodyTextures,
  PlantHeadTextures,
  PlantVariantTextures,
} from "../assets/loadGardenSceneAssets"
import type {
  GardenE2EIdentity,
  GardenPixiApplicationHandle,
  GardenRenderQuality,
  GardenScene,
} from "../garden-pixi.types"
import {
  gardenAssetAliasForTexture,
  plantMacroStageForGrowth,
  TEAM_PLANT_KEYS,
} from "../assets/loadGardenSceneAssets"
import {
  defaultPlantColors,
  DummyPlantView,
  plantHeadKeyForIndex,
} from "./DummyPlantView"
import { SkeletonPlantView, potFootOffset } from "./SkeletonPlantView"
import {
  resolveGardenPalette,
  resolveTeamPlotColors,
  type GardenPalette,
} from "./gardenPalette"
import {
  createGardenLayers,
  LAYER_LABELS,
  layoutSkyForVisibleRect,
  setGroundNightTintAmount,
  setPlotTeamMarkerVisible,
  setSkyFinaleNight,
  syncPlotSoil,
  type GardenLayerSet,
  type LayerAssets,
} from "./gardenLayers"
import {
  computeVisibleLogicalRect,
  fitLogicalViewport,
  GARDEN_LOGICAL_HEIGHT,
  GARDEN_LOGICAL_WIDTH,
  type LetterboxTransform,
  type LogicalRect,
} from "./gardenViewport"
import {
  computePlotAnchors,
  MAX_PLOT_TEAMS,
  type PlotAnchor,
} from "./plotAnchors"
import {
  THEME_TOKEN_COLOR_ERROR,
  ThemeTokenColorError,
  resolveThemeTokenColor,
  type ThemeColorResolver,
} from "../../_core/color/resolveThemeColor"
import type {
  BirdSafeZone,
  BoundGardenAtmosphere,
  CreateGardenAtmosphereOptions,
} from "./atmosphere"
import {
  createGardenAtmosphere,
  DEFAULT_ATMOSPHERE_SEED,
  GardenGrowthPuffController,
  GardenLocustController,
  GardenWeatherController,
} from "./atmosphere"
import {
  GardenPowerupEffectController,
  POWERUP_EFFECT_KINDS,
  POWERUP_EFFECT_TEST_PALETTE,
  resolvePowerupEffectPalette,
  type PowerupEffectKind,
  type PowerupEffectPalette,
} from "./PowerupEffectController"
import {
  buildEventBannerController,
  resolveEventBannerPalette,
  type EventBannerController,
  type EventBannerPalette,
} from "./eventBanner"
import type { GardenAtmosphereTextures } from "../assets/loadGardenSceneAssets"
import { createSeededRandom } from "../../shared/random/createSeededRandom"
import { fireFeedback } from "@razzoozle/web/features/experience-kit/feedback/experienceFeedbackService"
import {
  PresenterHud,
  createGardenHudEntries,
} from "../../_core/presenter-hud"

/**
 * Default German banner labels for the three status power-ups (WP-11).
 * Mirrors `flowerPowerupEffects.banner.*` locale keys; GardenScene is
 * non-React so it cannot call useTranslation — host strings stay DE defaults.
 */
const POWERUP_BANNER_LABELS: Record<PowerupEffectKind, string> = {
  acid_rain: "Saurer Regen",
  sunbeam: "Sonnenstrahl",
  umbrella_shield: "Schirm",
}

/** Vitest / non-DOM fallback when resolveEventBannerPalette throws. */
const EVENT_BANNER_TEST_PALETTE: EventBannerPalette = {
  bubbleFill: 0xfaf6e8,
  bubbleOutline: 0xb0b0b0,
  bubbleText: 0x222222,
  bubbleAccent: 0xffd54a,
}

/**
 * Hand-mirrored from rust/protocol/bindings/FlowerBattleWeatherKind.ts.
 * Only the 3 weather-layer-rendered kinds matter here; the other 4
 * (sunbeam/acid_rain/umbrella_shield/fertilizer) already have their
 * own non-weather-layer effect rendering elsewhere and are ignored.
 */
export type GardenWeatherKind = "rain" | "thunderstorm" | "snow"

/**
 * Hand-mirrored from rust/protocol/bindings/FlowerBattleSeasonKind.ts
 * (fix/flb-leaves-autumn-only -- threaded through the same blind-contract
 * pattern as `GardenWeatherKind` above; only `"autumn"` is currently
 * consulted here).
 */
export type GardenSeasonKind =
  | "spring"
  | "summer"
  | "autumn"
  | "winter"
  | "finale"

/** Hand-mirrored from rust/protocol/bindings/FlowerBattleSeasonMode.ts. */
export type GardenSeasonMode = "off" | "visual_only" | "balanced" | "chaotic"

/**
 * WP-SEASON-1B / blind-contract season fields the host will populate once
 * the real server season/weather passthrough lands. Tests drive these
 * directly via `scene.updateSnapshot(...)`.
 */
export interface GardenSceneSeasonSnapshot {
  weather?: GardenWeatherKind | null
  /** Client-only: host computes `current_question_index >= total - 2`. */
  finaleNight?: boolean
  /**
   * fix/flb-leaves-autumn-only: season toggle mode (SDD Sec4/Sec8, mirrors
   * `FlowerBattleSeasonState.mode`). `"off"` (or omitted -- season-less
   * games) means the gust-leaf FX stays wind-only, today's behavior,
   * regardless of `kind`.
   */
  mode?: GardenSeasonMode
  /**
   * fix/flb-leaves-autumn-only: current season (mirrors
   * `FlowerBattleSeasonState.current`). Only consulted when `mode` is
   * an active season mode (not `"off"`) -- gust leaves fly only while
   * `kind === "autumn"`.
   */
  kind?: GardenSeasonKind
}

/**
 * Owner directive "blaetter im wind nur im herbst" (fix/flb-leaves-autumn-
 * only): decides whether the atmosphere's gust-leaf FX may spawn. Season-
 * less games (`mode` omitted or `"off"`) keep today's unrestricted
 * wind-only behavior; once a season mode is active, leaves are gated to
 * `kind === "autumn"`. Pure function -- exported so the rule table is
 * unit-testable without forcing a real wind gust through the seeded RNG.
 */
export function computeSeasonalLeavesEnabled(
  season: GardenSceneSeasonSnapshot | undefined,
): boolean {
  const mode = season?.mode ?? "off"
  if (mode === "off") return true
  return season?.kind === "autumn"
}

/**
 * Plot-band safe-zone footprint (logical px). Anchors are plot *centres*
 * in the visible band — extend the rectangle 400×440 around each centre
 * so any bird sprite whose sampled destination falls inside is rejected
 * by `pickSafeDestination`. Values are larger than the soil container so
 * birds can never spawn over a planted team.
 */
const SAFE_ZONE_HALF_WIDTH = 200
const SAFE_ZONE_HALF_HEIGHT = 220

/**
 * Finale-Nacht ground-dim fade duration (seconds). SDD addendum: the
 * ground tint (meadow/trees/hills/fence/soil) fades in sync with the sky's
 * hard-cut swap in normal motion; reducedMotion snaps instantly instead
 * (see `nextFinaleNight` handling below).
 */
const GROUND_NIGHT_TINT_FADE_SEC = 0.6

function anchorsToSafeZones(
  anchors: readonly { x: number; y: number }[],
): BirdSafeZone[] {
  return anchors.map((a) => ({
    x: a.x,
    y: a.y,
    width: SAFE_ZONE_HALF_WIDTH * 2,
    height: SAFE_ZONE_HALF_HEIGHT * 2,
  }))
}

/**
 * Blueten-Battle plant-skeleton contract: seed = game-id + team-id
 * (docs/sdd/flower-battle-plant-skeleton-contract.md). `gameSeed` carries
 * FlowerBattleBackground.seed (forwarded via GardenBattleCanvasHost's
 * `seed` prop); `teamIdentity` carries GardenSceneTeamSnapshot.name, which
 * for Blueten-Battle already IS the server's stable team_id slug. Missing
 * gameSeed (tests / legacy callers without it) falls back to the team
 * identity alone -- same team looks identical across every game, a
 * documented, acceptable degradation (not a bug). Same
 * hash-a-string-then-floor-into-range idiom as SkeletonPlantView's
 * `derivePartSeed` -- SkeletonPlantView itself is unrelated/unchanged.
 */
function derivePlantSeed(
  gameSeed: string | number | undefined,
  teamIdentity: string,
): number {
  const identity =
    gameSeed === undefined || gameSeed === ""
      ? teamIdentity
      : `${gameSeed}:${teamIdentity}`
  return Math.floor(createSeededRandom(identity)() * 0x7fffffff)
}

export interface GardenSceneTeamSnapshot {
  /** Stable team identity (server team_id) — never shown when `displayName` is set. */
  name: string
  /** Translated name for the ranking and the event banner. */
  displayName?: string
  growthStage: number
  /**
   * Active power-up effect kinds for this team this tick (server wire
   * names, e.g. "locust_swarm"). Mirrors
   * `FlowerBattleTeamState.effects` one level up (host-facing string
   * union) as plain strings here so this file stays decoupled from the
   * flower-battle feature types. Optional -- omitted by tests / legacy
   * callers, treated as no active effects.
   */
  effects?: readonly string[]
}

export interface GardenSceneSnapshot {
  teams: readonly GardenSceneTeamSnapshot[]
  /** Optional phase label for tests / future HUD — does not move anchors. */
  phase?: string
  /**
   * Server-derived per-game seed (FlowerBattleBackground.seed), forwarded
   * from GardenBattleCanvasHost's `seed` prop. Combined with each team's
   * stable identity (`teams[i].name`, which for Blueten-Battle already is
   * the server's team_id slug) to derive a per-team plant seed. Optional --
   * omitted by tests / legacy callers.
   */
  gameSeed?: string | number
  /**
   * WP-SEASON-1B / blind-contract season + weather passthrough. Optional —
   * omitted by legacy callers; host populates once server wire lands.
   */
  season?: GardenSceneSeasonSnapshot
  /** Team IDs that won the game. Optional — empty until game completes. */
  winnerTeamIds?: readonly string[]
}

/**
 * Layout probe for the immersive experience contract (WP §16.2).
 * All rect values are in *logical* scene coordinates so tests can assert
 * the safe-content contract without a real canvas.
 */
export interface GardenLayoutDiagnostics {
  viewport: { width: number; height: number }
  letterbox: LetterboxTransform | null
  visibleRect: LogicalRect | null
  plotAnchors: readonly { x: number; y: number }[]
  /** Per-plant world bounds re-projected into logical coordinates. */
  plantBoundsLogical: readonly LogicalRect[]
  allAnchorsInsideVisibleRect: boolean
  allPlantsInsideVisibleRect: boolean
}

export interface ProceduralGardenScene extends GardenScene {
  readonly root: Container
  readonly layers: Readonly<GardenLayerSet>
  readonly phase: string | null
  /**
   * SDD §30 probe-v3: normalized-state revision. Increments on every
   * successful `updateSnapshot`. Same value across two probes means no
   * further normalization happened in between.
   */
  readonly revision: number
  /** Asset-load diagnostics from the attach path (null when procedural-only). */
  readonly assetDiagnostics: GardenAssetDiagnostics | null
  updateSnapshot(snapshot: GardenSceneSnapshot): void
  getE2EIdentity(): GardenE2EIdentity
  getPlotAnchors(): readonly PlotAnchor[]
  getLogicalSize(): { width: number; height: number }
  getLetterbox(): ReturnType<typeof fitLogicalViewport> | null
  /** Visible logical band after cover-crop (null before first layout). */
  getVisibleRect(): LogicalRect | null
  getLayoutDiagnostics(): GardenLayoutDiagnostics
  /**
   * FU-C test hook: returns the plot-band safe zones currently derived from
   * the plot anchors. Order matches `getPlotAnchors()`. Empty before the
   * first `updateSnapshot` / when no atmosphere was bound at construction
   * time (no-op in that legacy path).
   */
  getAtmosphereSafeZones(): readonly BirdSafeZone[]
  /** True when every visible asset plant has completed its stage transition. */
  arePlantTransitionsSettled(): boolean
}

export interface CreateGardenSceneOptions {
  /** Inject a fully resolved palette (tests). */
  palette?: GardenPalette
  /** Inject token → color resolution (tests / SSR). */
  resolveColor?: ThemeColorResolver
  /**
   * When false, root is not attached to app.stage (tests that only inspect the
   * scene graph). Default true when stage is present.
   */
  attachToStage?: boolean
  /** Preloaded layer textures (production path after loadGardenSceneAssets). */
  layerAssets?: LayerAssets
  /** Preloaded flower-head textures per style. */
  plantHeads?: Partial<PlantHeadTextures>
  /** Preloaded stem / leaf / pot body textures for asset-built flowers. */
  plantBody?: PlantBodyTextures
  /**
   * Full-color Fluent production plant stage textures per species. When
   * present for a species, the procedural `SkeletonPlantView` (WP-FLB
   * plant-render-contract Module 3, direct replacement for the retired
   * `AssetPlantView` sprite path) is used for that species. Missing species
   * fall back independently to DummyPlantView.
   */
  plantVariants?: PlantVariantTextures | null
  /**
   * Honours `prefers-reduced-motion`: disables the stage transition
   * (SkeletonPlantView). Forwarded from the attach path.
   */
  prefersReducedMotion?: boolean
  /** Diagnostics snapshot for E2E / window probe. */
  assetDiagnostics?: GardenAssetDiagnostics | null
/**
 * Optional wind / bird / mote / gust-leaf atmosphere (Task 2). When
 * present the scene drives the controller from the existing ticker.
 * Undefined keeps the legacy no-atmosphere path (existing tests stay
 * green).
 */
atmosphere?: GardenAtmosphereInput
}

/**
 * Lightweight input the host passes through to opt into the garden
 * atmosphere. The scene pulls containers / palette from itself and feeds
 * them to `createGardenAtmosphere`.
 *
 * Task 3: `atmosphereTextures` carries the loaded bird / wind-leaf / mote
 * textures (and observation-only pollen / sparkle / ring). When provided
 * the scene unpacks the bird pair, leaves, and mote into the controller
 * options. When omitted every controller degrades to an empty pool, so
 * pre-Task 3 tests that pass only `{ seed }` continue to work.
 */
export interface GardenAtmosphereInput {
  prefersReducedMotion?: boolean
  quality?: GardenRenderQuality
  seed?: number
  /** Task 3 production wiring (optional; null leaves keep their empty pool). */
  atmosphereTextures?: GardenAtmosphereTextures | null
}

type StageHost = GardenPixiApplicationHandle & {
  stage?: { addChild: (child: Container) => unknown }
  ticker?: {
    add?: (fn: (ticker: { deltaTime: number }) => void) => void
    remove?: (fn: (ticker: { deltaTime: number }) => void) => void
  }
}

export function createGardenScene(
  app: GardenPixiApplicationHandle,
  options: CreateGardenSceneOptions = {},
): ProceduralGardenScene {
  const resolveColor = options.resolveColor ?? resolveThemeTokenColor
  const palette = options.palette ?? resolveGardenPalette(resolveColor)
  const layerAssets = options.layerAssets
  const plantHeads = options.plantHeads
  const plantBody = options.plantBody
  const plantVariants = options.plantVariants ?? null
  // Production attach (attachGardenPixiApplication) historically only threaded
  // matchMedia into `atmosphere.prefersReducedMotion`. Weather / plants / FX
  // all read this scene-level flag — fall back so the production path and the
  // atmosphere path stay in sync (WP-SEASON-1B thunderstorm reduced-motion bolt).
  const prefersReducedMotion =
    options.prefersReducedMotion ??
    options.atmosphere?.prefersReducedMotion ??
    false
  const assetDiagnostics = options.assetDiagnostics ?? null
  const usedAliasSet = new Set<string>()
  if (assetDiagnostics) {
    // Loading says what is available; scene traversal below is the sole source
    // of truth for what production actually selected into a visible Sprite.
    assetDiagnostics.usedSpriteAliases.length = 0
  }

  function recordUsedSpriteAliases(
    container: Container,
    ancestorsVisible = true,
  ): void {
    if (!assetDiagnostics || !ancestorsVisible) return
    for (const child of container.children) {
      const visible = ancestorsVisible && child.visible
      if (!visible) continue
      if (child instanceof Sprite) {
        const alias = gardenAssetAliasForTexture(child.texture)
        if (alias && !usedAliasSet.has(alias)) {
          usedAliasSet.add(alias)
          assetDiagnostics.usedSpriteAliases.push(alias)
        }
      }
      if (child instanceof Container && child.children.length > 0) {
        recordUsedSpriteAliases(child, visible)
      }
    }
  }

  const root = new Container()
  root.label = "garden-root"

  const layers = createGardenLayers(palette, layerAssets)
  for (const layer of layers.ordered) {
    root.addChild(layer)
  }
  // Presenter standings strip (WP #1380) — mounts into the reserved empty layer.
  const hud = new PresenterHud({
    sceneName: "garden",
    width: GARDEN_LOGICAL_WIDTH,
    height: GARDEN_LOGICAL_HEIGHT,
    bgColor: palette.cloud,
    // Hierarchy (WP-15 / #1380): on cream chips, ink-green foreground is the
    // most readable primary; sun is border accent only (brighter, not body text).
    textColor: palette.foreground,
    accentColor: palette.sun,
    valueFormat: "Stage %d",
  })
  hud.mount(layers.presenterHud)
  recordUsedSpriteAliases(root)

  const attach = options.attachToStage !== false
  const stageHost = app as StageHost
  const stage = stageHost.stage
  if (attach && stage) {
    stage.addChild(root)
  }

  // Soft cloud parallax (P1) — far clouds drift slower than near clouds.
  const cloudSprites = layers.sky.children.filter(
    (c) => typeof c.label === "string" && c.label.startsWith("cloud-sprite-"),
  )
  const cloudBaseX = cloudSprites.map((c) => c.x)

  // WP-SEASON-1B: single global weather controller (rain/snow/thunderstorm)
  // mounted into `layers.weather` as a sibling of GardenWindLineController.
  // Always constructed (unlike optional atmosphere) so snapshot-driven
  // weather works in tests without an atmosphere bind.
  const weatherController = new GardenWeatherController({
    container: layers.weather,
    palette,
    reducedMotion: prefersReducedMotion,
    quality: options.atmosphere?.quality ?? "high",
    seed: options.atmosphere?.seed ?? DEFAULT_ATMOSPHERE_SEED,
  })
  /** Edge-trigger guard — setWeather only on real kind transitions. */
  let lastWeatherKind: GardenWeatherKind | null = null
  /** Edge-trigger guard — finale-night sky/moon/firefly swap. */
  let lastFinaleNight = false
  /**
   * fix/flb-leaves-autumn-only edge-trigger guard — initialized to `true`
   * to match `GardenParticleController`'s own default, so a first
   * snapshot with no season data (or `mode: "off"`) never fires an
   * unnecessary setter call.
   */
  let lastLeavesEnabled = true
  /**
   * Ground-dim blend fraction (0 = day, 1 = night) + its ramp target.
   * `onTick` below advances `groundNightT` toward `groundNightTarget` over
   * `GROUND_NIGHT_TINT_FADE_SEC` in normal motion; reducedMotion snaps both
   * to the same value immediately (no tick-driven ramp).
   */
  let groundNightT = 0
  let groundNightTarget = 0

  // Task 2: optional atmosphere (wind / birds / motes / gust leaves).
  // When `atmosphere` is undefined the legacy code path is unchanged.
  // FU-C (Minor-5 wiring): plot anchors drive the bird controller's
  // `safeZones` so birds reject spawns over team plots. The closure-local
  // `safeZones` mirrors `anchors` and is recomputed on every rebuild; at
  // bind time anchors is empty (no snapshot applied yet) so an empty
  // array is passed — the bird controller short-circuits on empty zones.
  let safeZones: BirdSafeZone[] = []
  // Declared up here (instead of in the lower batch) so the atmosphere
  // bind below can read the current anchors — none have been computed
  // yet, so the bind sees an empty safeZones list.
  let anchors: PlotAnchor[] = []
  let atmosphere: BoundGardenAtmosphere | null = null
  if (options.atmosphere) {
    const atmosInput = options.atmosphere
    // Task 3: unpack the loaded atmosphere textures into the controller
    // factory. Bird pair → GardenBirdTextures; windLeaves/mote →
    // GardenParticleController. The legacy `birdTextures`/`windLeafTextures`/
    // `moteTexture` fields on the controller input are unchanged — we just
    // bridge the new host-facing `atmosphereTextures` into them.
    const tex = atmosInput.atmosphereTextures ?? null
    const birdTextures =
      tex && tex.birdUp && tex.birdDown
        ? { up: tex.birdUp, down: tex.birdDown }
        : null
    safeZones = anchorsToSafeZones(anchors)
    // FU-R: bird drops target the closest plot anchor (impactY).
    const flowerAnchors = anchors.map((a) => ({ x: a.x, y: a.y }))
    // FU-R: dedicated Pixi containers for the falling-egg system. The
    // scene owns the three sublayers so the bird drops always render
    // inside the scene graph (no orphan Containers).
    const eggLayer = new Container()
    eggLayer.label = "layer-eggs"
    const eggShatterLayer = new Container()
    eggShatterLayer.label = "layer-egg-shatter"
    const eggYolkLayer = new Container()
    eggYolkLayer.label = "layer-egg-yolk"
    layers.ambient.addChild(eggLayer, eggShatterLayer, eggYolkLayer)
    // FU-A (Minor-1): plumb the sun-holder position to the bird controller
    // so its sun-safe exclusion is the post-letterbox value, not the
    // default fallback. The full `scene.updateLayout()` runs again at the
    // bottom of this function and is idempotent for the sun on the same
    // host size. We re-derive the post-layout sun x/y here (same source
    // `layoutSkyForVisibleRect` uses) and refresh the cloud parallax base
    // so the first onTick doesn't drift from the initial cloud position.
    const initialWidth = app.renderer?.width ?? GARDEN_LOGICAL_WIDTH
    const initialHeight = app.renderer?.height ?? GARDEN_LOGICAL_HEIGHT
    const initialLetterbox = fitLogicalViewport(initialWidth, initialHeight)
    const initialVisibleRect = computeVisibleLogicalRect(initialLetterbox)
    layoutSkyForVisibleRect(layers.sky, initialVisibleRect)
    for (let i = 0; i < cloudSprites.length; i += 1) {
      cloudBaseX[i] = cloudSprites[i]!.x
    }
    const sunHolder = layers.sky.children.find(
      (c) => c.label === "sun-holder",
    )
    const sunPos = sunHolder ? { x: sunHolder.x, y: sunHolder.y } : null
    const atmosOptions: CreateGardenAtmosphereOptions = {
      skyLife: layers.skyLife,
      // FU-I: pass the foreground layer so birds render above distant hills.
      skyLifeForeground: layers.skyLifeForeground,
      ambient: layers.ambient,
      weather: layers.weather,
      fence: layers.fence,
      grass: layers.grass,
      palette,
      quality: atmosInput.quality ?? "high",
      prefersReducedMotion: atmosInput.prefersReducedMotion ?? false,
      seed: atmosInput.seed,
      birdTextures,
      windLeafTextures: tex ? tex.windLeaves : [],
      moteTexture: tex ? tex.mote : null,
      safeZones,
      sunPosition: sunPos,
      // FU-R: plumb the plot anchors + dedicated egg layers so bird
      // drops can shatter on the actual plant height. The host can
      // keep the default `new Container()` fallback by omitting them
      // (tests do this).
      eggContainer: eggLayer,
      eggShatterContainer: eggShatterLayer,
      eggYolkContainer: eggYolkLayer,
      flowerAnchors,
    }
    // Lazy import to keep GardenScene.ts free of the sub-controller
    // graph (the scene only depends on the factory + input shape).
    atmosphere = createGardenAtmosphere(atmosOptions)
  }

  let parallaxT = 0
  const onTick = (ticker: { deltaTime: number }): void => {
    if (destroyed) return
    parallaxT += ticker.deltaTime * 0.012
    for (let i = 0; i < cloudSprites.length; i += 1) {
      const spr = cloudSprites[i]!
      const far = String(spr.label).includes("far")
      const amp = far ? 18 : 36
      const speed = far ? 0.35 : 0.7
      spr.x = cloudBaseX[i]! + Math.sin(parallaxT * speed + i) * amp
    }
    // FU-P: cloud stretch rides the same wind envelope as the speed-
    // lines + gust leaves. We compute the band-limited wind sample
    // inline (same `parallaxT` phase as the parallax loop, same
    // primary/secondary frequencies as WIND_FREQ_PRIMARY /
    // WIND_FREQ_SECONDARY) so the visible stretch is in lock-step
    // with the parallax drift and the wind-lines alpha.
    if (cloudSprites.length > 0) {
      const windSample =
        Math.sin(parallaxT * 0.55) * 0.55 +
        Math.sin(parallaxT * 0.17) * 0.25
      const stretch = Math.min(0.05, Math.abs(windSample) * 0.05)
      for (let i = 0; i < cloudSprites.length; i += 1) {
        const spr = cloudSprites[i]!
        spr.scale.x = 1 + stretch
      }
    }
    // Atmosphere + growth-puff pools drive off the SAME ticker delta,
    // clamped to [0, 50] ms per the atmosphere brief.
    const deltaMs = Math.min(50, Math.max(0, ticker.deltaTime * (1000 / 60)))
    // Finale-Nacht ground-dim soft fade (reducedMotion already snapped both
    // values equal above, so this is a no-op under reducedMotion).
    if (groundNightT !== groundNightTarget) {
      const step = (deltaMs / 1000) / GROUND_NIGHT_TINT_FADE_SEC
      groundNightT =
        groundNightT < groundNightTarget
          ? Math.min(groundNightTarget, groundNightT + step)
          : Math.max(groundNightTarget, groundNightT - step)
      setGroundNightTintAmount(layers, groundNightT)
    }
    if (atmosphere) {
      atmosphere.update(deltaMs)
    }
    weatherController.update(deltaMs)
    for (const puff of growthPuffs) {
      puff.update(deltaMs)
    }
    for (const locust of locusts) {
      locust.update(deltaMs)
    }
    for (const fx of powerupEffects) {
      fx.update(deltaMs)
    }
    // WP-11: event-banner queue/timeline rides the same clamped delta.
    eventBanner.tick(deltaMs)
    // Drive per-plant stage transitions (SkeletonPlantView only; no-op otherwise).
    for (const plant of plants) {
      if (plant instanceof SkeletonPlantView) {
        plant.update(ticker.deltaTime)
      }
    }
  }
  if (typeof stageHost.ticker?.add === "function") {
    stageHost.ticker.add(onTick)
  }

  let destroyed = false
  let letterbox: ReturnType<typeof fitLogicalViewport> | null = null
  let lastVisibleRect: LogicalRect | null = null
  let phase: string | null = null
  let lastTeamCount = 0
  // SDD §30 probe-v3: monotonic normalized-state revision counter.
  let revision = 0
  // Union: SkeletonPlantView when Fluent variants are available, else DummyPlantView.
  type PlantView = DummyPlantView | SkeletonPlantView
  const plants: PlantView[] = []
  // Growth-stage puff (WP-PUFF wiring): one controller per plant slot,
  // mounted directly inside that plant's own root (see mountGrowthPuff)
  // so the smoke/spark pools share the plant's stable, identity-locked
  // z-order instead of a new scene-wide layer (which would break the
  // `layers.actors.children === plant roots` contract other tests rely
  // on). Parallel to `plants` by index.
  const growthPuffs: GardenGrowthPuffController[] = []
  // Locust-swarm debuff renderer (flower-battle-locust-swarm-contract):
  // one controller per plant slot, mounted on the scene-wide
  // `layers.ambient` layer (world/logical coordinates, NOT the plant
  // root) so the swarm can fly in from a screen edge and wheel directly
  // over the plot anchor. Parallel to `plants` by index. `locustActive[i]`
  // tracks the debuff's prior on/off state so `attack`/`release` fire
  // only on a real transition -- same guard shape as the growth puffs.
  const locusts: GardenLocustController[] = []
  const locustActive: boolean[] = []
  // WP-3 power-up bursts (acid_rain / sunbeam / umbrella_shield): one
  // controller per plant slot on `layers.ambient`, edge-triggered from
  // `team.effects[]` the same way locust_swarm fires attack/release.
  const powerupEffects: GardenPowerupEffectController[] = []
  const powerupActive: Array<Record<PowerupEffectKind, boolean>> = []
  // WP-11: single scene-wide event-banner (queue + 3 s hold) on
  // `layers.eventBanner`. Pushed in parallel with powerupEffects.spawn on
  // edge-trigger; lifecycle mirrors growth-puff create/tick/destroy.
  let eventBannerPalette: EventBannerPalette
  try {
    eventBannerPalette = resolveEventBannerPalette(resolveColor)
  } catch (err) {
    if (
      err instanceof ThemeTokenColorError ||
      (err as { code?: string }).code === THEME_TOKEN_COLOR_ERROR
    ) {
      eventBannerPalette = EVENT_BANNER_TEST_PALETTE
    } else {
      throw err
    }
  }
  const eventBanner: EventBannerController = buildEventBannerController({
    palette: eventBannerPalette,
    onAdvance: () => {},
    prefersReducedMotion,
  })
  // Distinguish the mounted controller root from the empty layer anchor.
  eventBanner.container.label = "event-banner-layer"
  layers.eventBanner?.addChild(eventBanner.container)
  const teamNames: string[] = []
  // FB-HUD4: per-plot Pixi team HUD (pill + meters) is gone. Per-team cards
  // live under each plant in the DOM (PlantTeamCard). The canvas
  // `presenterHud` layer hosts the global standings strip (PresenterHud).
  let teamTints: number[] = []
  let lastWinnerTeamIds = new Set<string>()

  function arePlantTransitionsSettled(): boolean {
    for (const plant of plants) {
      if (!(plant instanceof SkeletonPlantView)) continue
      if (!plant.isTransitionSettled()) return false
    }
    return true
  }

  function headTextureForIndex(index: number): Texture | undefined {
    if (!plantHeads) return undefined
    const key = plantHeadKeyForIndex(index)
    return plantHeads[key]
  }

  function ensureTeamTints(count: number): void {
    if (teamTints.length >= count) return
    // Production attach passes `palette` but team petal colours MUST come from
    // --team-red/blue/green/yellow — not reused hill/leaf palette channels
    // (which washed teams 1–3 into greens). Prefer live team tokens always.
    const resolver = options.resolveColor ?? resolveThemeTokenColor
    try {
      const resolved = resolveTeamPlotColors(count, resolver)
      if (resolved.length > 0) {
        teamTints = resolved.slice()
        while (teamTints.length < count) {
          teamTints.push(resolved[teamTints.length % resolved.length]!)
        }
        return
      }
    } catch {
      // Theme tokens unavailable (unit tests without CSS vars).
    }
    if (options.palette) {
      // Offline fallback: distinct palette channels only (no hill greens for blue).
      const fallback = [
        options.palette.plantPetal,
        options.palette.sun,
        options.palette.plantLeaf,
        options.palette.sky,
      ]
      teamTints = []
      for (let i = 0; i < count; i += 1) {
        teamTints.push(fallback[i % fallback.length]!)
      }
      return
    }
    teamTints = resolveTeamPlotColors(count, resolveThemeTokenColor)
  }

  /**
   * Mount a growth-stage puff controller directly inside `plant.root`:
   * smoke as the very first child (behind pot/stem/head), sparks as the
   * last child (in front of everything). The plant's own children are
   * only ever added once, in its constructor, so this ordering stays
   * stable for the plant's whole lifetime. Spawning at local (0, 0)
   * already lands on the plot anchor, because `plant.root.position` is
   * kept in sync with `anchors[i]` on every snapshot below — no separate
   * coordinate is invented here.
   */
  function mountGrowthPuff(plant: PlantView): GardenGrowthPuffController {
    const smokeContainer = new Container()
    smokeContainer.label = "growth-puff-smoke"
    const sparkContainer = new Container()
    sparkContainer.label = "growth-puff-spark"
    plant.root.addChildAt(smokeContainer, 0)
    plant.root.addChild(sparkContainer)
    return new GardenGrowthPuffController({
      smokeContainer,
      sparkContainer,
      smokeTint: palette.cloud,
      sparkTint: palette.sun,
      reducedMotion: prefersReducedMotion,
    })
  }

  /**
   * One locust-swarm controller per plant slot, mounted on the shared
   * `layers.ambient` layer. Body and wings both use the team's own tint
   * (single locust species, colored per team per the frozen contract) --
   * resolved from `teamTints`, which `rebuildPlotsForCount` always
   * populates via `ensureTeamTints` before this runs.
   */
  function mountLocustController(index: number): GardenLocustController {
    const tint = teamTints[index] ?? palette.plantPetal
    return new GardenLocustController({
      container: layers.ambient,
      bodyTint: tint,
      wingTint: tint,
      reducedMotion: prefersReducedMotion,
    })
  }

  /**
   * One power-up burst controller per plant slot on the shared ambient
   * layer. Tints come from resolvePowerupEffectPalette (theme tokens) so
   * production never bakes a hard hex: acid_rain = ink (negative), sunbeam
   * = sun (positive), umbrella_shield = cloud (protect).
   *
   * Prefer already-resolved garden palette channels (injected TEST_PALETTE
   * or production resolveGardenPalette). If resolution still throws
   * ThemeTokenColorError (vitest without getComputedStyle), fall back to
   * POWERUP_EFFECT_TEST_PALETTE.
   */
  function mountPowerupEffectController(): GardenPowerupEffectController {
    let effectPalette: PowerupEffectPalette
    try {
      effectPalette = resolvePowerupEffectPalette((token) => {
        switch (token) {
          case "--flower-battle-ink":
            return palette.ink
          case "--flower-battle-sun":
            return palette.sun
          case "--flower-battle-cloud":
            return palette.cloud
          default:
            return resolveColor(token)
        }
      })
    } catch (err) {
      if (
        err instanceof ThemeTokenColorError ||
        (err as { code?: string }).code === THEME_TOKEN_COLOR_ERROR
      ) {
        effectPalette = POWERUP_EFFECT_TEST_PALETTE
      } else {
        throw err
      }
    }
    return new GardenPowerupEffectController({
      container: layers.powerup,
      palette: effectPalette,
      reducedMotion: prefersReducedMotion,
    })
  }

  function emptyPowerupActive(): Record<PowerupEffectKind, boolean> {
    return {
      acid_rain: false,
      sunbeam: false,
      umbrella_shield: false,
    }
  }

  function rebuildPlotsForCount(
    teamCount: number,
    teamIdentities: readonly string[],
    gameSeed: string | number | undefined,
  ): void {
    const nextAnchors = computePlotAnchors(
      teamCount,
      GARDEN_LOGICAL_WIDTH,
      GARDEN_LOGICAL_HEIGHT,
      lastVisibleRect ?? undefined,
    )
    anchors = nextAnchors
    // Plant-render-contract Module 3: SkeletonPlantView's maxWidth is derived
    // from the *actual* plot spacing (anchors are evenly spaced, so the gap
    // between any two adjacent anchors is the same value) — at four teams on
    // the 1920-wide logical frame that is ~486px; 0.85 of it per the frozen
    // contract (docs/sdd/flower-battle-plant-render-contract.md, Module 3).
    const plotSpacing =
      anchors.length > 1 ? anchors[1]!.x - anchors[0]!.x : GARDEN_LOGICAL_WIDTH
    // FU-C: re-derive bird safe zones so the list follows the plot count
    // (2 → 3 → 4 teams). The closure-local snapshot mirrors anchors; the
    // bird controller's frozen copy was already populated at bind time.
    safeZones = anchorsToSafeZones(anchors)
    lastTeamCount = teamCount
    ensureTeamTints(teamCount)
    syncPlotSoil(
      layers.plots,
      anchors,
      palette.soil,
      palette.soilEdge,
      teamTints,
      palette.teamMeterFrame,
      layerAssets?.soilPlots,
    )

    // Grow/shrink plant views while reusing existing instances by index.
    while (plants.length > teamCount) {
      const removed = plants.pop()
      // Tear the puff down before its host plant so it never keeps a
      // dangling pool reference into a container that's about to be
      // destroyed as part of `plant.destroy()`.
      growthPuffs.pop()?.destroy()
      locusts.pop()?.destroy()
      locustActive.pop()
      powerupEffects.pop()?.destroy()
      powerupActive.pop()
      removed?.destroy()
    }
    while (teamNames.length > teamCount) {
      teamNames.pop()
    }
    while (plants.length < teamCount) {
      const index = plants.length
      const tint = teamTints[index] ?? palette.plantPetal
      // High-quality production path: procedural SkeletonPlantView per slot,
      // team tint only on the bloom (see below). Falls back to the legacy
      // asset-built DummyPlantView when plantVariants are unavailable.
      const speciesKey = TEAM_PLANT_KEYS[index % TEAM_PLANT_KEYS.length]!
      const variants = plantVariants?.[speciesKey]
      let plant: PlantView
      if (variants) {
        // Plant-render-contract Module 3: per-team seed is derived from
        // gameSeed + the team's stable identity slug (see derivePlantSeed
        // above). When gameSeed is absent the seed collapses to the team
        // identity alone -- the same team then looks identical across every
        // game, a documented acceptable degradation (see helper doc).
        plant = new SkeletonPlantView({
          label: `actor-plant-${index}`,
          seed: derivePlantSeed(gameSeed, teamIdentities[index] ?? String(index)),
          bloomTint: tint,
          palette: {
            stem: palette.plantStem,
            leaf: palette.plantLeaf,
            pot: palette.soil,
            ink: palette.teamMeterFrame,
          },
          maxHeight: 480,
          maxWidth: plotSpacing * 0.85,
          reducedMotion: prefersReducedMotion,
        })
      } else {
        plant = new DummyPlantView({
          colors: {
            ...defaultPlantColors(palette),
            petal: tint,
          },
          label: `actor-plant-${index}`,
          headTexture: headTextureForIndex(index),
          stemTexture: plantBody?.stem,
          leafTexture: plantBody?.leaf,
          potTexture: plantBody?.pot,
        })
      }
      plants.push(plant)
      growthPuffs.push(mountGrowthPuff(plant))
      locusts.push(mountLocustController(index))
      locustActive.push(false)
      powerupEffects.push(mountPowerupEffectController())
      powerupActive.push(emptyPowerupActive())
      // SDD §30 probe-v3: per-plant team name parallel to the actorPlants
      // array; defaults to "" until the next updateSnapshot applies a name.
      teamNames.push("")
      layers.actors.addChild(plant.root)
    }

    for (let i = 0; i < plants.length; i += 1) {
      const anchor = anchors[i]!
      const plant = plants[i]!
      plant.root.position.set(anchor.x, anchor.y)
    }
  }

  /**
   * Re-derive anchors for the *current* team count after a viewport change.
   * Pure reposition: plant views, soil containers, and team tints are
   * reused — only positions move into the visible band (identity-stable,
   * SDD §30). No-op before the first snapshot or when layout is unchanged.
   */
  function relayoutAnchors(): void {
    if (lastTeamCount === 0 || anchors.length === 0) return
    anchors = computePlotAnchors(
      lastTeamCount,
      GARDEN_LOGICAL_WIDTH,
      GARDEN_LOGICAL_HEIGHT,
      lastVisibleRect ?? undefined,
    )
    syncPlotSoil(
      layers.plots,
      anchors,
      palette.soil,
      palette.soilEdge,
      teamTints,
      palette.teamMeterFrame,
      layerAssets?.soilPlots,
    )
    for (let i = 0; i < plants.length; i += 1) {
      const anchor = anchors[i]
      if (anchor) {
        plants[i]!.root.position.set(anchor.x, anchor.y)
      }
    }
  }

  const scene: ProceduralGardenScene = {
    get root() {
      return root
    },
    get layers() {
      return layers
    },
    get phase() {
      return phase
    },
    get revision() {
      return revision
    },
    get assetDiagnostics() {
      return assetDiagnostics
    },

    getPlotAnchors() {
      return anchors
    },

    getLogicalSize() {
      return { width: GARDEN_LOGICAL_WIDTH, height: GARDEN_LOGICAL_HEIGHT }
    },

    getLetterbox() {
      return letterbox
    },

    getVisibleRect() {
      return lastVisibleRect
    },

    getLayoutDiagnostics(): GardenLayoutDiagnostics {
      const lb = letterbox
      const vis = lastVisibleRect
      const plantBoundsLogical: LogicalRect[] = plants.map((plant) => {
        const b = plant.root.getBounds()
        if (!lb || !(lb.scale > 0)) {
          return { x: b.x, y: b.y, width: b.width, height: b.height }
        }
        // Re-project world (screen) bounds back into logical coordinates so
        // the safe-content contract can be asserted transform-agnostically.
        return {
          x: (b.x - lb.offsetX) / lb.scale,
          y: (b.y - lb.offsetY) / lb.scale,
          width: b.width / lb.scale,
          height: b.height / lb.scale,
        }
      })
      const rectInside = (r: LogicalRect, tol = 1): boolean =>
        vis == null ||
        (r.x >= vis.x - tol &&
          r.y >= vis.y - tol &&
          r.x + r.width <= vis.x + vis.width + tol &&
          r.y + r.height <= vis.y + vis.height + tol)
      const pointInside = (p: { x: number; y: number }, tol = 1): boolean =>
        vis == null ||
        (p.x >= vis.x - tol &&
          p.x <= vis.x + vis.width + tol &&
          p.y >= vis.y - tol &&
          p.y <= vis.y + vis.height + tol)
      return {
        viewport: lb
          ? { width: lb.screen.width, height: lb.screen.height }
          : { width: GARDEN_LOGICAL_WIDTH, height: GARDEN_LOGICAL_HEIGHT },
        letterbox: lb,
        visibleRect: vis,
        plotAnchors: anchors.map((a) => ({ x: a.x, y: a.y })),
        plantBoundsLogical,
        allAnchorsInsideVisibleRect: anchors.every((a) => pointInside(a)),
        allPlantsInsideVisibleRect: plantBoundsLogical.every((r) =>
          rectInside(r),
        ),
      }
    },

    arePlantTransitionsSettled,

    getAtmosphereSafeZones() {
      return safeZones
    },

    getE2EIdentity(): GardenE2EIdentity {
      // SDD §30 probe-v3: every per-plant parallel array is sliced to the
      // teamNames length (= the snapshot team count, NOT the layout-padded
      // plant count) so identity.* stays length-aligned with the wire
      // roster. Layout-padded plants carry no team identity and would
      // otherwise leak placeholder values (empty name, growth 0) into
      // the probe.
      const count = teamNames.length
      return {
        root,
        actorPlants: plants.slice(0, count).map((plant) => plant.root),
        labels: plants
          .slice(0, count)
          .map((_, index) => `actor-plant-${index}`),
        revision,
        teamNames: teamNames.slice(),
        growthStages: plants
          .slice(0, count)
          .map((plant) => plant.getGrowthStage()),
      }
    },

    updateLayout(width: number, height: number): void {
      if (destroyed) return
      letterbox = fitLogicalViewport(width, height)
      root.scale.set(letterbox.scale)
      root.position.set(letterbox.offsetX, letterbox.offsetY)
      // Safe-content contract (WP immersive §11/§13): compute the visible
      // logical band after cover-fit and pull sky objects + plot anchors
      // back inside it, so non-16:9 hosts never amputate gameplay content.
      lastVisibleRect = computeVisibleLogicalRect(letterbox)
      layoutSkyForVisibleRect(layers.sky, lastVisibleRect)
      // Cloud parallax bases follow the clamped cloud positions.
      for (let i = 0; i < cloudSprites.length; i += 1) {
        cloudBaseX[i] = cloudSprites[i]!.x
      }
      relayoutAnchors()
    },

    updateSnapshot(snapshot: GardenSceneSnapshot): void {
      if (destroyed) return
      phase = snapshot.phase ?? null

      const teams = snapshot.teams.slice(0, MAX_PLOT_TEAMS)
      // Supported presenter range is 2–4; pad layout count to min 2 for anchors.
      const layoutCount = Math.max(2, teams.length || 2)
      const count = Math.min(MAX_PLOT_TEAMS, layoutCount)

      if (count !== lastTeamCount || anchors.length === 0) {
        rebuildPlotsForCount(
          count,
          teams.map((t) => t.name),
          snapshot.gameSeed,
        )
      }

      // Growth / phase only — never recompute anchors when count is stable.
      for (let i = 0; i < plants.length; i += 1) {
        const team = teams[i]
        const plant = plants[i]!
        // Declared here (instead of at the bottom, where the legacy
        // position-sync read it) so the locust attack/release call below
        // can target the same anchor without re-deriving it.
        const anchor = anchors[i]
        const nextGrowth = team?.growthStage ?? 0
        const prevGrowth = plant.getGrowthStage()
        plant.setGrowthStage(nextGrowth)
        // Team-tinted plot marker follows the pot's own visibility gate
        // (SkeletonPlantView.updatePotVisibility: growthStage > 0) so it
        // never floats alone before the pot/stem exist.
        setPlotTeamMarkerVisible(layers.plots, i, nextGrowth > 0)
        // WP-PUFF wiring: fire the smoke+spark burst only on a REAL stage
        // change (never on every snapshot). Full intensity (1.0) on a
        // macro-stage change (plantMacroStageForGrowth flips) or on the
        // very first sprout (stage 0 → anything, e.g. 0 → 1, which maps
        // to the same "seedling" macro stage and would otherwise miss
        // the macro check); a smaller in-between-macro step (e.g. 3 → 4,
        // still "sprout") gets the reduced 0.45 puff.
        if (nextGrowth !== prevGrowth) {
          const nextMacro = plantMacroStageForGrowth(nextGrowth)
          const prevMacro = plantMacroStageForGrowth(prevGrowth)
          const intensity =
            prevGrowth === 0 || nextMacro !== prevMacro ? 1 : 0.45
          growthPuffs[i]?.spawn(0, 0, intensity)
        }
        // SDD §30 probe-v3: record the team name bound to this plant slot
        // so the E2E identity carries the normalized team identity, not
        // just a positional index. teamNames follows the snapshot team
        // count (not the layout-padded count) so probes can rely on
        // length parity with the wire roster.
        teamNames[i] = team?.name ?? ""
        // Locust-swarm debuff (flower-battle-locust-swarm-contract): fire
        // attack()/release() only on a real on/off transition of the
        // "locust_swarm" effect -- never on every snapshot, same guard
        // shape as the growth puff above.
        const nextLocustActive = team?.effects?.includes("locust_swarm") ?? false
        if (anchor && nextLocustActive !== locustActive[i]) {
          if (nextLocustActive) {
            locusts[i]?.attack(anchor.x, anchor.y, 1)
          } else {
            locusts[i]?.release(anchor.x, anchor.y)
          }
        }
        locustActive[i] = nextLocustActive
        // WP-3 power-up bursts: edge-trigger spawn() only when a tracked
        // kind newly appears in team.effects[] (never on every snapshot).
        // Off-transitions do not re-fire — the one-shot lifetime handles fade.
        // WP-11: also push a text moment onto the scene event-banner queue.
        const prevPower = powerupActive[i] ?? emptyPowerupActive()
        const nextEffects = team?.effects ?? []
        const teamId = teamNames[i] ?? ""
        const teamLabel = team?.displayName ?? teamId
        // R20 / #1346: banner identity dot uses the named team's plot tint,
        // never PowerupEffectController kind colors (ink/sun/cloud).
        const teamBannerTint = teamTints[i] ?? teamTints[0] ?? palette.plantPetal
        for (const kind of POWERUP_EFFECT_KINDS) {
          const nextOn = nextEffects.includes(kind)
          if (anchor && nextOn && !prevPower[kind]) {
            const floorY = kind === "acid_rain" ? anchor.y + potFootOffset() : undefined
            powerupEffects[i]?.spawn(kind, anchor.x, anchor.y, floorY)
            eventBanner.push({
              id: `${teamId}-${kind}`,
              priority: 10,
              teamName: teamLabel,
              powerupName: POWERUP_BANNER_LABELS[kind],
              accentColor: teamBannerTint,
              kind,
            })
          }
          prevPower[kind] = nextOn
        }

        // Fallback (R4 chain visibility): if effects array is non-empty but edge
        // detection may have missed the transition, explicitly activate any effect
        // that's currently active but not yet in prevPower (handles init races).
        if (anchor && nextEffects.length > 0 && powerupEffects[i]) {
          for (const effect of nextEffects) {
            if ((POWERUP_EFFECT_KINDS as readonly string[]).includes(effect)) {
              const kind = effect as PowerupEffectKind
              if (!prevPower[kind]) {
                const floorY = kind === "acid_rain" ? anchor.y + potFootOffset() : undefined
                powerupEffects[i].spawn(kind, anchor.x, anchor.y, floorY)
                eventBanner.push({
                  id: `${teamId}-${kind}`,
                  priority: 10,
                  teamName: teamLabel,
                  powerupName: POWERUP_BANNER_LABELS[kind],
                  accentColor: teamBannerTint,
                  kind,
                })
                prevPower[kind] = true
              }
            }
          }
        }

        powerupActive[i] = prevPower
        // Keep plant on its ground anchor (defensive against accidental moves).
        if (anchor) {
          plant.root.position.set(anchor.x, anchor.y)
        }
      }
      // WP-SEASON-1B weather: edge-trigger setWeather only on real kind
      // transitions (same guard shape as locustActive above).
      const nextWeather = snapshot.season?.weather ?? null
      if (nextWeather !== lastWeatherKind) {
        weatherController.setWeather(nextWeather)
        lastWeatherKind = nextWeather
      }
      // WP-SEASON-1B finale-night: hard-cut sky/moon + firefly recolor.
      // Finale-night overrides season sky; weather keeps rendering on
      // layer-weather above (z-order already correct — no LAYER_LABELS change).
      const nextFinaleNight = snapshot.season?.finaleNight ?? false
      if (nextFinaleNight !== lastFinaleNight) {
        setSkyFinaleNight(layers.sky, nextFinaleNight)
        atmosphere?.setNightMode(nextFinaleNight)
        lastFinaleNight = nextFinaleNight
        // Ground dim (meadow/trees/hills/fence/soil): reducedMotion snaps
        // instantly; normal motion ramps via onTick below, synced with the
        // sky's hard-cut swap above.
        groundNightTarget = nextFinaleNight ? 1 : 0
        if (prefersReducedMotion) {
          groundNightT = groundNightTarget
          setGroundNightTintAmount(layers, groundNightT)
        }
      }
      // fix/flb-leaves-autumn-only: edge-trigger the gust-leaf gate only
      // on real on/off transitions (same guard shape as weather/finale-
      // night above). Soft stop: disabling never clears leaves already
      // in flight (GardenParticleController.setSeasonalLeavesEnabled),
      // they retire through their existing ballistic lifetime.
      const nextLeavesEnabled = computeSeasonalLeavesEnabled(snapshot.season)
      if (nextLeavesEnabled !== lastLeavesEnabled) {
        atmosphere?.setSeasonalLeavesEnabled(nextLeavesEnabled)
        lastLeavesEnabled = nextLeavesEnabled
      }
      recordUsedSpriteAliases(layers.actors)
      // SDD §30 probe-v3: drop padded slots beyond the snapshot team
      // count so teamNames.length === teams.length even when layout pads
      // to a minimum of 2 anchors for visual stability.
      while (teamNames.length > teams.length) {
        teamNames.pop()
      }
      // Flower Battle winner display: update plant scales for winning teams
      // (show with a slight scale increase). Edge-trigger only on real changes.
      const nextWinnerTeamIds = new Set(snapshot.winnerTeamIds ?? [])
      let winnersChanged = nextWinnerTeamIds.size !== lastWinnerTeamIds.size
      if (!winnersChanged) {
        for (const id of nextWinnerTeamIds) {
          if (!lastWinnerTeamIds.has(id)) {
            winnersChanged = true
            break
          }
        }
      }
      if (winnersChanged) {
        for (let i = 0; i < plants.length; i += 1) {
          const plant = plants[i]!
          const teamName = teamNames[i] ?? ""
          const isWinner = nextWinnerTeamIds.has(teamName)
          plant.root.scale.set(isWinner ? 1.1 : 1.0)
        }
        // Bloom moment audio: edge-trigger on first (or changed) winners only.
        // Cue 'achievement' → tierGold.mp3 + hapticAchievement (owner: FLB-Bloom tierGold).
        if (nextWinnerTeamIds.size > 0) {
          fireFeedback("achievement")
        }
        lastWinnerTeamIds = nextWinnerTeamIds
      }
      // SDD §30 probe-v3: bump revision exactly once per applied snapshot,
      // even when the team count stays stable — the cross-check between
      // identity.revision and identity.teamNames depends on it.
      revision += 1
      hud.update(createGardenHudEntries([...teams]))
    },

    destroy(): void {
      if (destroyed) return
      destroyed = true
      // Task 2: tear down the atmosphere BEFORE removing the ticker so
      // any in-flight `update()` cannot race a half-destroyed controller.
      atmosphere?.destroy()
      atmosphere = null
      // Weather owns baked textures — free before the shared weather
      // layer is swept by `root.destroy({ children: true })` below.
      weatherController.destroy()
      if (typeof stageHost.ticker?.remove === "function") {
        stageHost.ticker.remove(onTick)
      }
      // Growth puffs are nested inside their plant's root — tear them
      // down first so `plant.destroy()` never races a pool it still owns.
      for (const puff of growthPuffs) {
        puff.destroy()
      }
      growthPuffs.length = 0
      // Locusts own baked textures (frees them explicitly, same as the
      // growth puffs) -- tear down before the shared `layers.ambient`
      // container gets swept by `root.destroy({ children: true })` below.
      for (const locust of locusts) {
        locust.destroy()
      }
      locusts.length = 0
      locustActive.length = 0
      for (const fx of powerupEffects) {
        fx.destroy()
      }
      powerupEffects.length = 0
      powerupActive.length = 0
      // WP-11: drop banner queue + hide before the layer is swept by root.destroy.
      eventBanner.clear()
      for (const plant of plants) {
        plant.destroy()
      }
      plants.length = 0
      teamNames.length = 0
      anchors = []
      lastTeamCount = 0
      hud.destroy()
      if (root.parent) {
        root.parent.removeChild(root)
      }
      root.destroy({ children: true })
    },
  }

  // Initial layout from current renderer size when available.
  const rw = app.renderer?.width ?? GARDEN_LOGICAL_WIDTH
  const rh = app.renderer?.height ?? GARDEN_LOGICAL_HEIGHT
  scene.updateLayout(rw, rh)

  return scene
}

/** Stable layer order contract for tests and docs. */
export { LAYER_LABELS }
