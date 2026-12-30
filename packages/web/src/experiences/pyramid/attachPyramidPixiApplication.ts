/**
 * Imperative PixiJS application lifecycle for the Pyramid canvas
 * (PyramidScene Wave, Task pyr-p3-e). Mirrors attachTrenchPixiApplication's attach/
 * cleanup pattern (mount → ResizeObserver → visibility pause/resume →
 * dispose) — Pyramid's rendering is procedural by default and hydrates with
 * the vendor Vecteezy sprite bundle when available (pyw-1 wiring).
 *
 * Lifecycle:
 *   init Application
 *   → resolvePyramidPalette()
 *   → loadPyramidSceneAssets() (production default; never throws — falls
 *     back to `undefined` so the scene stays fully procedural)
 *   → createPyramidScene(app, {palette, reducedMotion, quality, assets})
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
  createPyramidScene,
  type CreatePyramidSceneOptions,
  type PyramidScene,
} from "./rendering/PyramidScene"
import type { ClimberFigureMode } from "./rendering/ClimberView"
import {
  PYRAMID_LOGICAL_HEIGHT,
  PYRAMID_LOGICAL_WIDTH,
} from "./rendering/pyramidLayers"
import type { ExperienceRenderQuality } from "../_core/pixi-host"
import type { AtmosphereQuality } from "../_core/atmosphere"
import {
  loadPyramidSceneAssets,
  type PyramidSceneLoadedAssets,
} from "./assets/loadPyramidSceneAssets"

/**
 * Pyramid's atmosphere contract (core7-atmosphere-contract.md §4) only
 * distinguishes 'static' | 'low' | 'high' pool tiers — there is no 'medium'
 * tier the way the host-facing `ExperienceRenderQuality` has one. The host's
 * 'medium' collapses to the atmosphere's 'low' (nearest reduced tier);
 * 'static' and 'high' pass through verbatim; omitted defaults to 'high'
 * (createPyramidScene's own default, mirrored here for an explicit result).
 */
function toAtmosphereQuality(
  quality: ExperienceRenderQuality | undefined,
): AtmosphereQuality {
  if (quality === "static" || quality === "high") return quality
  if (quality === undefined) return "high"
  return "low" // "medium" | "low" both collapse to the atmosphere's 'low' tier
}

/**
 * Semantic canvas clear color — pyramid background token so any uncovered pixel
 * matches the pyramid environment (mirrors DEEP_SEA_CANVAS_BACKGROUND).
 */
export const PYRAMID_CANVAS_BACKGROUND =
  "--pyramid-sky" satisfies CssTokenName

/**
 * PyramidScene has no `updateLayout` — logical viewport is fitted once
 * at construction. The generic `ExperienceScene<TSnapshot>` contract requires
 * a callable `updateLayout(width, height)` for the host's resize path.
 * `HostedPyramidScene` adds that method without touching PyramidScene.ts.
 */
export type HostedPyramidScene = PyramidScene & {
  updateLayout(width: number, height: number): void
}

function createHostedPyramidScene(
  app: PyramidPixiApplicationHandle,
  options: CreatePyramidSceneOptions = {},
): HostedPyramidScene {
  const scene = createPyramidScene(app, options)
  return Object.assign(scene, {
    updateLayout(width: number, height: number): void {
      const letterbox = fitLogicalViewport(
        width,
        height,
        PYRAMID_LOGICAL_WIDTH,
        PYRAMID_LOGICAL_HEIGHT,
      )
      scene.root.scale.set(letterbox.scale)
      scene.root.position.set(letterbox.offsetX, letterbox.offsetY)
      scene.setNameSize(sceneNameSize(width, height, letterbox.scale))
    },
  })
}

export interface PyramidPixiResizeObserver {
  observe(target: Element): void
  unobserve(target: Element): void
  disconnect(): void
}

export interface PyramidPixiDocument {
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
export interface PyramidPixiEnvironment {
  devicePixelRatio: number
  ResizeObserver: new (
    callback: ResizeObserverCallback,
  ) => PyramidPixiResizeObserver
  document: PyramidPixiDocument
}

/**
 * Full Pixi Application surface the attach lifecycle depends on (init,
 * resize, ticker start/stop, destroy). Kept local to this attach layer —
 * PyramidScene.ts's own `PyramidPixiApplicationHandle` is a narrower
 * structural subset it depends on directly.
 */
export interface PyramidPixiApplicationHandle {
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
  }
  destroy: (
    rendererDestroyOptions?: boolean | { removeView?: boolean },
    options?: {
      children?: boolean
      texture?: boolean
      textureSource?: boolean
    },
  ) => void
}

export interface PyramidPixiInitOptions {
  canvas: HTMLCanvasElement
  width: number
  height: number
  background: number
  resolution: number
  autoDensity: boolean
  antialias: boolean
}

export type CreatePyramidPixiApplication = (
  options: PyramidPixiInitOptions,
) => Promise<PyramidPixiApplicationHandle>

export type CreatePyramidSceneFn = (
  app: PyramidPixiApplicationHandle,
) => HostedPyramidScene

export interface AttachPyramidPixiOptions {
  signal?: AbortSignal
  createApplication?: CreatePyramidPixiApplication
  createScene?: CreatePyramidSceneFn
  background?: number
  antialias?: boolean
  onReady?: (
    app: PyramidPixiApplicationHandle,
    scene: HostedPyramidScene,
  ) => void
  /** Render quality tier forwarded to createPyramidScene. Omitted defaults to 'high'. */
  quality?: ExperienceRenderQuality
  /** Upper bound for the resolution passed to Pixi's Application init. */
  maxDpr?: number
  /** Test-Injektion; ohne Angabe lädt der Attach-Pfad selbst. */
  assets?: PyramidSceneLoadedAssets
  /** Default true; false = rein prozedural (Preview/Tests). */
  loadAssets?: boolean
  /**
   * Climber figure render mode forwarded to createPyramidScene. Omitted
   * defaults to 'sprite' (mayafig-3). Today this is set only by
   * `pyramid-preview-main.ts` for visual acceptance; production callers
   * that want a different mode pass it through their own attach options.
   */
  figureMode?: ClimberFigureMode
}

export interface AttachPyramidPixiResult {
  app: PyramidPixiApplicationHandle
  scene: HostedPyramidScene
  prefersReducedMotion: boolean
  dispose: () => void
}

function createDefaultEnvironment(): PyramidPixiEnvironment {
  return {
    devicePixelRatio: window.devicePixelRatio,
    ResizeObserver: window.ResizeObserver,
    document,
  }
}

async function createDefaultApplication(
  options: PyramidPixiInitOptions,
): Promise<PyramidPixiApplicationHandle> {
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
 * or partial load falls back to the fully procedural scene (garden loader
 * precedent, flower-battle/attachGardenPixiApplication.ts).
 */
async function resolvePyramidSceneAssets(
  options: AttachPyramidPixiOptions,
): Promise<PyramidSceneLoadedAssets | undefined> {
  if (options.assets) return options.assets
  if (options.loadAssets === false) return undefined
  try {
    return await loadPyramidSceneAssets(options.signal)
  } catch {
    return undefined
  }
}

/** Read the canvas's CSS pixel size for the renderer init/resize path. */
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
export async function attachPyramidPixiApplication(
  canvas: HTMLCanvasElement,
  options: AttachPyramidPixiOptions = {},
  environment: PyramidPixiEnvironment = createDefaultEnvironment(),
): Promise<AttachPyramidPixiResult> {
  const { signal } = options
  if (signal?.aborted) throw signal.reason
  const createApplication = options.createApplication ?? createDefaultApplication
  const background =
    typeof options.background === "number"
      ? options.background
      : resolveThemeTokenColor(PYRAMID_CANVAS_BACKGROUND)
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

  let scene: HostedPyramidScene | undefined
  let releaseAssets: (() => void) | undefined
  let resizeObserver: PyramidPixiResizeObserver | undefined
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
      const assets = await resolvePyramidSceneAssets(options)
      if (signal?.aborted) {
        assets?.release?.()
        throw signal.reason
      }
      releaseAssets = assets?.release
      scene = createHostedPyramidScene(app, {
        assets,
        reducedMotion: prefersReducedMotion,
        quality: toAtmosphereQuality(options.quality),
        figureMode: options.figureMode,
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
    throw new Error("Pyramid scene initialization completed without a scene")
  }

  return { app, scene, prefersReducedMotion, dispose: cleanup }
}
