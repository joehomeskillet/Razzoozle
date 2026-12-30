/**
 * Imperative PixiJS application lifecycle for the Flower Battle presenter
 * canvas (WP-02 / WP-19). Mirrors the ParticleCanvas attach/cleanup pattern so
 * unit tests can inject browser + Application fakes without jsdom or WebGL.
 *
 * Lifecycle:
 *   init Application
 *   → load garden SVG bundle (production default only)
 *   → createGardenScene with textures
 *   → ResizeObserver + visibility pause/resume
 *   → dispose (listeners → scene → loaded assets → Application; keep canvas)
 */

import {
  clearGardenAssetDiagnostics,
  loadGardenSceneAssets,
  publishGardenAssetDiagnostics,
  type GardenAssetDiagnostics,
  type GardenAtmosphereTextures,
  type PlantBodyTextures,
  type PlantHeadTextures,
  type PlantVariantTextures,
} from "./assets/loadGardenSceneAssets"
import { GARDEN_SCENE_REQUIRED_ALIASES } from "./assets/garden-scene-asset-urls"
import {
  GARDEN_CANVAS_BACKGROUND,
  type CreateGardenPixiApplication,
  type CreateGardenScene,
  type GardenPixiApplicationHandle,
  type GardenPixiInitOptions,
  type GardenRenderQuality,
  type GardenScene,
} from "./garden-pixi.types"
import { createGardenScene } from "./rendering/GardenScene"
import type { LayerAssets } from "./rendering/gardenLayers"
import { resolveGardenPalette } from "./rendering/gardenPalette"
import { resolveThemeTokenColor } from "../_core/color/resolveThemeColor"
import { isMotionReduced } from "@razzoozle/web/features/theme/preferences"

/**
 * Production default scene factory (WP-PIX-05B).
 * Used only when no preloaded assets are available (tests / static).
 * Production attach path loads assets first, then calls createGardenScene
 * with the loaded LayerAssets map.
 */
export const createDefaultGardenScene: CreateGardenScene = (app) =>
  createGardenScene(app)

export interface GardenPixiResizeObserver {
  observe(target: Element): void
  unobserve(target: Element): void
  disconnect(): void
}

export interface GardenPixiDocument {
  readonly visibilityState: DocumentVisibilityState
  addEventListener(
    type: "visibilitychange",
    listener: EventListenerOrEventListenerObject,
  ): void
  removeEventListener(
    type: "visibilitychange",
    listener: EventListenerOrEventListenerObject,
  ): void
}

/** Injectable browser surface — production uses defaults; tests supply fakes. */
export interface GardenPixiEnvironment {
  devicePixelRatio: number
  ResizeObserver: new (
    callback: ResizeObserverCallback,
  ) => GardenPixiResizeObserver
  document: GardenPixiDocument
}

export interface AttachGardenPixiOptions {
  signal?: AbortSignal
  createApplication?: CreateGardenPixiApplication
  createScene?: CreateGardenScene
  background?: number
  antialias?: boolean
  onReady?: (app: GardenPixiApplicationHandle, scene: GardenScene) => void
  /**
   * When true (default for production default scene), await the garden SVG
   * bundle before createGardenScene. Injected test createScene skips loading.
   */
  loadAssets?: boolean
  /**
   * Render quality tier forwarded to the scene's atmosphere input. When
   * omitted the scene falls back to 'high' (matches `atmosInput.quality ??
   * 'high'` in GardenScene.ts). `static` short-circuits the atmosphere
   * bind, so the option is forwarded verbatim and the scene decides what
   * to do with it.
   */
  quality?: GardenRenderQuality
  /**
   * Upper bound for the resolution passed to Pixi's Application init (V3
   * DPR cap). Defaults to 3 — see the `resolution` comment below for the
   * DPR-2 vs. DPR-3 vs. uncapped history this trades off between.
   */
  maxDpr?: number
}

export interface AttachGardenPixiResult {
  app: GardenPixiApplicationHandle
  scene: GardenScene
  prefersReducedMotion: boolean
  dispose: () => void
}

function createDefaultEnvironment(): GardenPixiEnvironment {
  return {
    devicePixelRatio: window.devicePixelRatio,
    ResizeObserver: window.ResizeObserver,
    document,
  }
}

async function createDefaultApplication(
  options: GardenPixiInitOptions,
): Promise<GardenPixiApplicationHandle> {
  const { Application } = await import("pixi.js")
  const app = new Application()
  await app.init({
    canvas: options.canvas,
    width: options.width,
    height: options.height,
    background: options.background,
    resolution: options.resolution,
    autoDensity: options.autoDensity,
    antialias: options.antialias,
    autoStart: false,
  })
  return app
}

/**
 * Read the canvas's CSS pixel size for the renderer init / resize path.
 *
 * WP3 (FB-HUD-WP3): keep the exact fractional `clientWidth/clientHeight` (no
 * `Math.round`). Rounding to an integer pushes the canvas to a sub-pixel
 * position inside its flex/grid parent slot, and the compositor then resamples
 * it bilinearly → canvas content looks blurred even when the backing store is
 * pixel-perfect. Passing the fractional value lets Pixi set
 * `canvas.style.{width,height}` to the layout's true size; the backing store
 * is still derived by multiplying by `resolution`, so 1 device-pixel = 1/CSS-
 * pixel/2/3 mapping stays intact.
 *
 * `Math.max(1, …)` keeps the backing store non-zero during the brief hidden
 * pre-attach window (a 0×0 parent reports clientWidth=0 and would force a 0×0
 * `app.renderer.resize` that Pixi v8 treats as destroy).
 */
function readCanvasSize(box: HTMLElement): {
  width: number
  height: number
} {
  return {
    width: Math.max(1, box.clientWidth || 1),
    height: Math.max(1, box.clientHeight || 1),
  }
}

/**
 * Initializes a PixiJS Application on `canvas`, wires resize + visibility
 * listeners, and returns an idempotent dispose function.
 */
export async function attachGardenPixiApplication(
  canvas: HTMLCanvasElement,
  options: AttachGardenPixiOptions = {},
  environment: GardenPixiEnvironment = createDefaultEnvironment(),
): Promise<AttachGardenPixiResult> {
  const { signal } = options
  if (signal?.aborted) throw signal.reason
  const createApplication =
    options.createApplication ?? createDefaultApplication
  const createScene = options.createScene ?? createDefaultGardenScene
  // Explicit numeric override bypasses theme lookup (tests / special hosts).
  // Default path resolves --surface-2; unresolved tokens throw ThemeTokenColorError
  // so the host can fall back to the static DOM garden (no hard-coded hex).
  const background =
    typeof options.background === "number"
      ? options.background
      : resolveThemeTokenColor(GARDEN_CANVAS_BACKGROUND)
  const antialias = options.antialias ?? true

  const prefersReducedMotion = isMotionReduced()

  // WP3 (FB-HUD-WP3) removed the old `Math.min(dpr, 2)` cap: it clamped
  // high-DPR beamers / phones (DPR 3+) to a 2× backing store, so the browser
  // then bilinear-upscaled the canvas to fill every device pixel — that was
  // the source of the presenter / HUD blur on 3× displays.
  //
  // V3 DPR cap: uncapped DPR still lets DPR 4+ hardware (some Android
  // tablets / rare beamers) allocate an unbounded backing store, which can
  // exhaust GPU memory on large presenter canvases. Re-introduce a cap, but
  // at 3 instead of 2 — this keeps the WP3 fix intact for DPR-3 displays
  // (still pixel-aligned, no re-sampling) while bounding the extreme end.
  // `maxDpr` lets a host override the ceiling if 3 is still too high/low.
  const resolution = Math.min(
    environment.devicePixelRatio || 1,
    options.maxDpr ?? (options.quality === "low" ? 2 : 3),
  )
  // Pixi autoDensity pins the canvas size inline. Only its host follows layout.
  const box = canvas.parentElement ?? canvas
  const { width, height } = readCanvasSize(box)

  const app = await createApplication({
    canvas,
    width,
    height,
    background,
    resolution,
    autoDensity: true,
    antialias: antialias && !prefersReducedMotion,
  })

  let scene: GardenScene | undefined
  let releaseLoadedAssets: (() => void) | undefined
  let resizeObserver: GardenPixiResizeObserver | undefined
  let observingCanvas = false
  let visibilityListenerRegistered = false
  let diagnosticsPublished = false
  let cleanupRunning = false
  let cleanupComplete = false

  function onVisibilityChange(): void {
    if (cleanupRunning || cleanupComplete) return
    if (environment.document.visibilityState === "hidden") {
      app.ticker.stop()
    } else if (prefersReducedMotion) {
      (app as { render?: () => void }).render?.()
    } else {
      app.ticker.start()
    }
  }

  function runCleanupStep(step: () => void): void {
    try {
      step()
    } catch {
      // Cleanup is best-effort and initialization errors keep precedence.
    }
  }

  function cleanup(): void {
    if (cleanupRunning || cleanupComplete) return
    cleanupRunning = true
    signal?.removeEventListener("abort", cleanup)
    try {
      runCleanupStep(() => app.ticker.stop())
      if (observingCanvas && resizeObserver) {
        runCleanupStep(() => resizeObserver?.disconnect())
      }
      if (visibilityListenerRegistered) {
        runCleanupStep(() =>
          environment.document.removeEventListener(
            "visibilitychange",
            onVisibilityChange,
          ),
        )
      }
      if (diagnosticsPublished) {
        runCleanupStep(clearGardenAssetDiagnostics)
      }
      if (scene) {
        runCleanupStep(() => scene?.destroy())
      }
      runCleanupStep(() => releaseLoadedAssets?.())
      runCleanupStep(() =>
        app.destroy(
          { removeView: false },
          { children: true, texture: false, textureSource: false },
        ),
      )
    } finally {
      cleanupComplete = true
      cleanupRunning = false
    }
  }

  try {
    if (signal?.aborted) throw signal.reason
    signal?.addEventListener("abort", cleanup)
    ;(app as { render?: () => void }).render?.()
    // Production path: load SVG textures BEFORE scene construction so layers
    // mount Sprites instead of procedural Graphics. Injected createScene
    // (unit tests) skips the network/Pixi Assets work unless loadAssets=true.
    const shouldLoadAssets =
      options.loadAssets === true ||
      (options.loadAssets !== false && options.createScene == null)

    if (shouldLoadAssets && options.createScene == null) {
      const palette = resolveGardenPalette(resolveThemeTokenColor)
      // Asset load must never abort the match: on throw, fall back to the
      // procedural Graphics path and still publish diagnostics for probes.
      let layerAssets: LayerAssets | undefined
      let plantHeads: Partial<PlantHeadTextures> | undefined
      let plantBody: PlantBodyTextures | undefined
      let plantVariants: PlantVariantTextures | null = null
      let atmosphereTextures: GardenAtmosphereTextures | null = null
      let assetDiagnostics: GardenAssetDiagnostics | null = null
      try {
        const loaded = await loadGardenSceneAssets(palette, signal)
        if (signal?.aborted) {
          loaded.release?.()
          throw signal.reason
        }
        releaseLoadedAssets = loaded.release
        layerAssets = loaded.layers
        plantHeads = loaded.plantHeads
        plantBody = loaded.plantBody
        plantVariants = loaded.plantVariants
        atmosphereTextures = loaded.atmosphere
        assetDiagnostics = loaded.diagnostics
        publishGardenAssetDiagnostics(loaded.diagnostics)
        diagnosticsPublished = true
        if (
          typeof console !== "undefined" &&
          typeof console.info === "function"
        ) {
          console.info("[flower-battle] garden assets", {
            complete: loaded.complete,
            loaded: loaded.diagnostics.loadedAliases.length,
            missing: loaded.diagnostics.missingAliases,
            usedSprites: loaded.diagnostics.usedSpriteAliases,
          })
        }
      } catch (loadError) {
        if (signal?.aborted) throw signal.reason
        const failed: GardenAssetDiagnostics = {
          requiredAliases: [...GARDEN_SCENE_REQUIRED_ALIASES],
          loadedAliases: [],
          missingAliases: [...GARDEN_SCENE_REQUIRED_ALIASES],
          failedUrls: [],
          fallbackAliases: [...GARDEN_SCENE_REQUIRED_ALIASES],
          usedSpriteAliases: [],
        }
        assetDiagnostics = failed
        publishGardenAssetDiagnostics(failed)
        diagnosticsPublished = true
        if (
          typeof console !== "undefined" &&
          typeof console.warn === "function"
        ) {
          console.warn(
            "[flower-battle] garden assets load failed; using procedural scene",
            loadError,
          )
        }
      }
      scene = createGardenScene(app, {
        palette,
        layerAssets,
        plantHeads,
        plantBody,
        plantVariants,
        // Scene-level flag drives weather bolt / plant transitions / FX.
        // Also mirrored into atmosphere for wind/birds/motes.
        prefersReducedMotion,
        // Task 3 + FU-D: production wiring feeds the loaded bird / wind-leaf /
        // mote textures into the atmosphere controllers, and the host's
        // `quality` knob is forwarded verbatim. The scene already falls back
        // to 'high' via `atmosInput.quality ?? 'high'` when the option is
        // omitted, so pre-FU-D callers (no `quality` set) keep their default.
        atmosphere: {
          prefersReducedMotion,
          atmosphereTextures,
          quality: options.quality,
        },
        assetDiagnostics,
      })
    } else {
      scene = createScene(app)
    }
    scene.updateLayout(width, height)

    const resize = (): void => {
      if (cleanupRunning || cleanupComplete || !scene) return
      const size = readCanvasSize(box)
      app.renderer.resize(size.width, size.height)
      scene.updateLayout(size.width, size.height)
      if (prefersReducedMotion && environment.document.visibilityState !== "hidden") {
        (app as { render?: () => void }).render?.()
      }
    }

    resizeObserver = new environment.ResizeObserver(() => resize())
    resizeObserver.observe(box)
    observingCanvas = true

    environment.document.addEventListener(
      "visibilitychange",
      onVisibilityChange,
    )
    visibilityListenerRegistered = true

    // Honour current hidden state (e.g. attach while backgrounded).
    if (options.quality === "low") (app.ticker as { maxFPS?: number }).maxFPS = 30
    if (prefersReducedMotion || environment.document.visibilityState === "hidden") {
      app.ticker.stop()
    } else {
      app.ticker.start()
    }

    options.onReady?.(app, scene)
  } catch (error) {
    cleanup()
    throw error
  }

  if (!scene) {
    cleanup()
    throw new Error("Garden scene initialization completed without a scene")
  }

  return { app, scene, prefersReducedMotion, dispose: cleanup }
}
