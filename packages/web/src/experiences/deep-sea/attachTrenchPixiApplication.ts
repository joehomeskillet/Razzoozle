/**
 * Imperative PixiJS application lifecycle for the Deep-Sea trench canvas
 * (Scene Wave 3, Task 5). Mirrors attachPyramidPixiApplication's attach/
 * cleanup pattern (mount → ResizeObserver → visibility pause/resume →
 * dispose) with asset-loading support (Task dsw-3).
 *
 * Lifecycle:
 *   init Application
 *   → resolveDeepSeaPalette()
 *   → loadDeepSeaSceneAssets() (production default; never throws — falls
 *     back to `undefined` so the scene stays fully procedural)
 *   → createTrenchScene(app, {palette, reducedMotion, assets, quality})
 *   → ResizeObserver + visibility pause/resume
 *   → dispose (listeners → scene → loaded assets → Application; keep canvas)
 */

import type { Container } from "pixi.js"
import type { CssTokenName } from "@razzoozle/common/theme-tokens"
import { isMotionReduced } from "@razzoozle/web/features/theme/preferences"

import { resolveThemeTokenColor } from "../_core/color/resolveThemeColor"
import { sceneNameSize } from "../_core/display-text"
import { fitLogicalViewport } from "../_core/viewport"
import {
  createTrenchScene,
  type CreateTrenchSceneOptions,
  type TrenchRenderQuality,
  type TrenchScene,
} from "./rendering/TrenchScene"
import { TRENCH_LOGICAL_HEIGHT, TRENCH_LOGICAL_WIDTH } from "./rendering/trenchLayers"
import {
  loadDeepSeaSceneAssets,
  type DeepSeaSceneLoadedAssets,
} from "./assets/loadDeepSeaSceneAssets"

/**
 * Semantic canvas clear color — deep-water token so any uncovered pixel
 * matches the trench depths (mirrors GARDEN_CANVAS_BACKGROUND).
 */
export const DEEP_SEA_CANVAS_BACKGROUND =
  "--deep-sea-water-deep" satisfies CssTokenName

/**
 * TrenchScene (rendering/TrenchScene.ts) has no `updateLayout` — Task 4
 * fits the logical viewport once at construction. The generic
 * `ExperienceScene<TSnapshot>` contract (_core/pixi-host) requires a
 * callable `updateLayout(width, height)` so the host's resize path (owned
 * by this attach layer, not the generic host) can re-fit on canvas resize.
 * `HostedTrenchScene` adds that method without touching TrenchScene.ts.
 */
export type HostedTrenchScene = TrenchScene & {
  updateLayout(width: number, height: number): void
}

function createHostedTrenchScene(
  app: DeepSeaPixiApplicationHandle,
  options: CreateTrenchSceneOptions,
): HostedTrenchScene {
  const scene = createTrenchScene(app, options)
  return Object.assign(scene, {
    updateLayout(width: number, height: number): void {
      const letterbox = fitLogicalViewport(
        width,
        height,
        TRENCH_LOGICAL_WIDTH,
        TRENCH_LOGICAL_HEIGHT,
      )
      scene.root.scale.set(letterbox.scale)
      scene.root.position.set(letterbox.offsetX, letterbox.offsetY)
      scene.setNameSize(sceneNameSize(width, height, letterbox.scale))
    },
  })
}

export interface TrenchPixiResizeObserver {
  observe(target: Element): void
  unobserve(target: Element): void
  disconnect(): void
}

export interface TrenchPixiDocument {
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
export interface TrenchPixiEnvironment {
  devicePixelRatio: number
  ResizeObserver: new (
    callback: ResizeObserverCallback,
  ) => TrenchPixiResizeObserver
  document: TrenchPixiDocument
}

/**
 * Full Pixi Application surface the attach lifecycle depends on (init,
 * resize, ticker start/stop, destroy). Kept local to this attach layer —
 * TrenchScene.ts's own `TrenchPixiApplicationHandle` is a narrower
 * structural subset it depends on directly, decoupled from this one
 * (same decoupling rationale as TrenchScene.ts's own type comment).
 */
export interface DeepSeaPixiApplicationHandle {
  readonly canvas: HTMLCanvasElement
  readonly renderer: {
    resize: (width: number, height: number) => void
    readonly width: number
    readonly height: number
  }
  readonly stage: {
    addChild: (child: Container) => unknown
  }
  readonly ticker: {
    start: () => void
    stop: () => void
    add?: (fn: (ticker: { deltaTime: number }) => void) => void
    remove?: (fn: (ticker: { deltaTime: number }) => void) => void
    addOnce?: (fn: () => void, context: undefined, priority: number) => void
  }
  destroy: (
    rendererDestroyOptions?: boolean | { removeView?: boolean },
    options?: {
      children?: boolean
      texture?: boolean
      /** PixiJS v8 name for v7 `baseTexture`. */
      textureSource?: boolean
    },
  ) => void
}

export interface TrenchPixiInitOptions {
  canvas: HTMLCanvasElement
  width: number
  height: number
  background: number
  resolution: number
  autoDensity: boolean
  antialias: boolean
}

export type CreateTrenchPixiApplication = (
  options: TrenchPixiInitOptions,
) => Promise<DeepSeaPixiApplicationHandle>

export type CreateTrenchSceneFn = (
  app: DeepSeaPixiApplicationHandle,
) => HostedTrenchScene

export interface AttachTrenchPixiOptions {
  signal?: AbortSignal
  createApplication?: CreateTrenchPixiApplication
  createScene?: CreateTrenchSceneFn
  background?: number
  antialias?: boolean
  onReady?: (app: DeepSeaPixiApplicationHandle, scene: HostedTrenchScene) => void
  /**
   * Render quality tier forwarded to `createTrenchScene`'s options. Omitted
   * defaults to 'high' inside createTrenchScene.
   */
  quality?: TrenchRenderQuality
  /** Upper bound for the resolution passed to Pixi's Application init. */
  maxDpr?: number
  /** Test-Injektion; ohne Angabe lädt der Attach-Pfad selbst. */
  assets?: DeepSeaSceneLoadedAssets
  /** Default true; false = rein prozedural (Preview/Tests). */
  loadAssets?: boolean
  /** Forwarded to `createTrenchScene`. */
  moreLabel?: CreateTrenchSceneOptions["moreLabel"]
}

export interface AttachTrenchPixiResult {
  app: DeepSeaPixiApplicationHandle
  scene: HostedTrenchScene
  prefersReducedMotion: boolean
  dispose: () => void
}

function createDefaultEnvironment(): TrenchPixiEnvironment {
  return {
    devicePixelRatio: window.devicePixelRatio,
    ResizeObserver: window.ResizeObserver,
    document,
  }
}

async function createDefaultApplication(
  options: TrenchPixiInitOptions,
): Promise<DeepSeaPixiApplicationHandle> {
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
 * Resolve the vendor asset bundle for the default scene path. Injected
 * `options.assets` (tests) wins outright; otherwise loads the production
 * bundle unless `loadAssets` is explicitly `false`. Never throws — a failed
 * or partial load falls back to the fully procedural scene (pyramid loader
 * precedent, attachPyramidPixiApplication.ts).
 */
async function resolveDeepSeaSceneAssets(
  options: AttachTrenchPixiOptions,
): Promise<DeepSeaSceneLoadedAssets | undefined> {
  if (options.assets) return options.assets
  if (options.loadAssets === false) return undefined
  try {
    return await loadDeepSeaSceneAssets(options.signal)
  } catch {
    return undefined
  }
}

/** Read the canvas's CSS pixel size for the renderer init/resize path (see attachGardenPixiApplication's readCanvasSize for the fractional-size rationale). */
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
export async function attachTrenchPixiApplication(
  canvas: HTMLCanvasElement,
  options: AttachTrenchPixiOptions = {},
  environment: TrenchPixiEnvironment = createDefaultEnvironment(),
): Promise<AttachTrenchPixiResult> {
  const { signal } = options
  if (signal?.aborted) throw signal.reason
  const createApplication = options.createApplication ?? createDefaultApplication
  const background =
    typeof options.background === "number"
      ? options.background
      : resolveThemeTokenColor(DEEP_SEA_CANVAS_BACKGROUND)
  const antialias = options.antialias ?? true

  const prefersReducedMotion = isMotionReduced()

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

  let scene: HostedTrenchScene | undefined
  let releaseAssets: (() => void) | undefined
  let resizeObserver: TrenchPixiResizeObserver | undefined
  let observingCanvas = false
  let visibilityListenerRegistered = false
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
      if (scene) {
        runCleanupStep(() => scene?.destroy())
      }
      runCleanupStep(() => releaseAssets?.())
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
    if (options.createScene) {
      scene = options.createScene(app)
    } else {
      const assets = await resolveDeepSeaSceneAssets(options)
      if (signal?.aborted) {
        assets?.release?.()
        throw signal.reason
      }
      releaseAssets = assets?.release
      scene = createHostedTrenchScene(app, {
        reducedMotion: prefersReducedMotion,
        quality: options.quality,
        assets,
        moreLabel: options.moreLabel,
      })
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
    throw new Error("Trench scene initialization completed without a scene")
  }

  return { app, scene, prefersReducedMotion, dispose: cleanup }
}
