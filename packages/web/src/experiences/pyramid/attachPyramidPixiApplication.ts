/**
 * Imperative PixiJS application lifecycle for the Pyramid canvas
 * (PyramidScene Wave, Task pyr-p3-e). Mirrors attachTrenchPixiApplication's attach/
 * cleanup pattern (mount → ResizeObserver → visibility pause/resume →
 * dispose) — Pyramid's rendering is fully procedural (createPyramidScene).
 *
 * Lifecycle:
 *   init Application
 *   → resolvePyramidPalette()
 *   → createPyramidScene(app, {palette, reducedMotion})
 *   → ResizeObserver + visibility pause/resume
 *   → dispose (listeners → scene → Application; keep canvas)
 */

import type { Container } from "pixi.js"
import type { CssTokenName } from "@razzoozle/common/theme-tokens"

import { resolveThemeTokenColor } from "../_core/color/resolveThemeColor"
import { fitLogicalViewport } from "../_core/viewport"
import {
  createPyramidScene,
  type PyramidScene,
} from "./rendering/PyramidScene"
import {
  PYRAMID_LOGICAL_HEIGHT,
  PYRAMID_LOGICAL_WIDTH,
} from "./rendering/pyramidLayers"
import type { ExperienceRenderQuality } from "../_core/pixi-host"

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
): HostedPyramidScene {
  const scene = createPyramidScene(app)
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
  matchMedia: (query: string) => { matches: boolean }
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
    matchMedia: (query) => window.matchMedia(query),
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
    autoStart: true,
  })
  return app
}

/** Read the canvas's CSS pixel size for the renderer init/resize path. */
function readCanvasSize(canvas: HTMLCanvasElement): {
  width: number
  height: number
} {
  return {
    width: Math.max(1, canvas.clientWidth || 1),
    height: Math.max(1, canvas.clientHeight || 1),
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
  const createApplication = options.createApplication ?? createDefaultApplication
  const background =
    typeof options.background === "number"
      ? options.background
      : resolveThemeTokenColor(PYRAMID_CANVAS_BACKGROUND)
  const antialias = options.antialias ?? true

  const prefersReducedMotion = environment.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches

  const resolution = Math.min(
    environment.devicePixelRatio || 1,
    options.maxDpr ?? 3,
  )
  const { width, height } = readCanvasSize(canvas)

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
  let resizeObserver: PyramidPixiResizeObserver | undefined
  let observingCanvas = false
  let visibilityListenerRegistered = false
  let cleanupRunning = false
  let cleanupComplete = false

  function onVisibilityChange(): void {
    if (cleanupRunning || cleanupComplete) return
    if (environment.document.visibilityState === "hidden") {
      app.ticker.stop()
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
    if (options.createScene) {
      scene = options.createScene(app)
    } else {
      scene = createHostedPyramidScene(app)
    }
    scene.updateLayout(width, height)

    const resize = (): void => {
      if (cleanupRunning || cleanupComplete || !scene) return
      const size = readCanvasSize(canvas)
      app.renderer.resize(size.width, size.height)
      scene.updateLayout(size.width, size.height)
    }

    resizeObserver = new environment.ResizeObserver(() => resize())
    resizeObserver.observe(canvas)
    observingCanvas = true

    environment.document.addEventListener(
      "visibilitychange",
      onVisibilityChange,
    )
    visibilityListenerRegistered = true

    // Honour current hidden state (e.g. attach while backgrounded).
    if (environment.document.visibilityState === "hidden") {
      app.ticker.stop()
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
