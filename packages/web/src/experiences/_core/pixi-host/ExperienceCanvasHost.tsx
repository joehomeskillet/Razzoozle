/**
 * ExperienceCanvasHost — generic PixiJS Application lifecycle shell (CORE-4).
 *
 * Extracted from `GardenBattleCanvasHost` (WP-02 / WP-PIX-05B / ADR-013).
 * Owns mount/resize/visibility/destroy (via the experience-supplied `attach`
 * function), refs-against-reattach, an error boundary, the render-quality
 * resolver, snapshot threading into the same scene instance (never remount),
 * and the guarded canvas-local E2E identity probe. Experience-specific
 * concerns (fallback markup, event overlays, asset loading, scene factory,
 * background-token resolution) are injected via props — see
 * `experience-pixi.types.ts`.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import type { Ticker } from "pixi.js"

import {
  isChunkFailure,
  reloadWhenReachable,
} from "@razzoozle/web/utils/chunkRecovery"

import { ExperienceCanvasErrorBoundary } from "./ExperienceCanvasErrorBoundary"
import {
  clearExperienceE2EProbe,
  isExperienceE2EProbeEnabled,
  publishExperienceE2EProbe,
  wrapDisposeWithProbeClear,
} from "./experienceE2EProbe"
import {
  canApplyExperienceQualityDowngrade,
  createSlowFrameMonitor,
  detectInitialExperienceRenderQuality,
  experienceRenderQualitySession,
  readExperienceHardwareHints,
  readTickerFrameMs,
  type ExperienceHardwareHints,
  type ExperienceTickerLike,
} from "./experienceRenderQuality"
import type {
  ExperienceCanvasHostProps,
  ExperiencePixiHookValue,
  ExperienceRenderQuality,
  ExperienceScene,
} from "./experience-pixi.types"

const ExperienceCanvasHostContext = createContext<ExperiencePixiHookValue>({
  app: null,
  isReady: false,
  error: null,
  scene: null,
})

/**
 * Access the live Pixi Application / scene from a descendant rendered inside
 * an ExperienceCanvasHost tree (e.g. via its `overlays` or `fallback` prop).
 * Outside a host tree, returns the idle defaults.
 */
export function useExperienceCanvasHost(): ExperiencePixiHookValue {
  return useContext(ExperienceCanvasHostContext)
}

/** Resolve quality: static wins; omitted picks startup hardware tier; reduced-motion demotes to low. */
export function resolveExperienceRenderQuality(
  quality: ExperienceRenderQuality | undefined,
  prefersReducedMotion: boolean,
  hardwareHints?: ExperienceHardwareHints,
): ExperienceRenderQuality {
  if (quality !== undefined) {
    if (quality === "static") return "static"
    if (prefersReducedMotion && quality === "high") return "low"
    return quality
  }
  const initial = detectInitialExperienceRenderQuality(hardwareHints)
  if (prefersReducedMotion && initial !== "static") return "low"
  return initial
}

function readPrefersReducedMotion(): boolean {
  if (
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    return false
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches
}

/**
 * Format a non-Error attach rejection without Object default stringification
 * (`[object Object]`), which oxlint no-base-to-string rejects.
 */
function formatUnknownAttachError(caught: unknown): string {
  if (caught == null) return "PixiJS init failed"
  if (typeof caught === "string") return caught
  if (
    typeof caught === "number" ||
    typeof caught === "boolean" ||
    typeof caught === "bigint"
  ) {
    return String(caught)
  }
  if (typeof caught === "symbol") {
    return caught.description ?? "PixiJS init failed"
  }
  try {
    const json = JSON.stringify(caught)
    if (typeof json === "string") return json
  } catch {
    // Circular / non-serializable values fall through.
  }
  return "PixiJS init failed"
}

/**
 * Generic React host for a PixiJS canvas. Default quality path calls the
 * injected `attach`; quality="static" or attach/render errors fall back to
 * the injected `fallback` node.
 */
export function ExperienceCanvasHost<
  TSnapshot,
  TScene extends ExperienceScene<TSnapshot> = ExperienceScene<TSnapshot>,
  TAttachOptions = unknown,
  TEnvironment = unknown,
>({
  quality,
  seed,
  recipeVersion,
  defaultRecipeVersion,
  phase,
  onReady,
  onError,
  onSceneReady,
  onFinaleShown,
  className = "",
  testId,
  canvasTestId,
  ariaLabel,
  fallback,
  overlays,
  backgroundToken,
  attach,
  snapshot,
  keepLastNonEmpty,
  e2eProbeQueryParam,
  e2eProbePropertyName,
  collectLayoutDiagnostics,
  attachOptions,
  environment,
  hostRef: hostRefProp,
}: ExperienceCanvasHostProps<TSnapshot, TScene, TAttachOptions, TEnvironment>) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const ownHostRef = useRef<HTMLDivElement | null>(null)
  const hostRef = hostRefProp ?? ownHostRef
  const disposeRef = useRef<(() => void) | undefined>(undefined)
  const [app, setApp] = useState<unknown>(null)
  const liveScene = useRef<TScene | null>(null)
  const [scene, setScene] = useState<TScene | null>(null)
  const [isReady, setIsReady] = useState(false)
  const [error, setError] = useState<Error | null>(null)

  const [prefersReducedMotion, setReducedMotion] = useState(readPrefersReducedMotion)
  useEffect(() => {
    const media = window.matchMedia?.("(prefers-reduced-motion: reduce)")
    const sync = () => setReducedMotion(Boolean(media?.matches))
    media?.addEventListener?.("change", sync)
    sync()
    return () => media?.removeEventListener?.("change", sync)
  }, [])
  const [initialHardwareHints] = useState(readExperienceHardwareHints)
  const [downgradePending, setDowngradePending] = useState(false)
  const [runtimeDowngraded, setRuntimeDowngraded] = useState(
    () => experienceRenderQualitySession.slowFramesDetected,
  )
  const phaseRef = useRef(phase)
  phaseRef.current = phase

  const baseQuality = resolveExperienceRenderQuality(
    quality,
    prefersReducedMotion,
    initialHardwareHints,
  )
  const effectiveQuality =
    runtimeDowngraded && baseQuality !== "static" ? "low" : baseQuality
  const useStatic = effectiveQuality === "static" || error !== null
  const e2eProbeEnabled = isExperienceE2EProbeEnabled(e2eProbeQueryParam)

  // Stable callback / inject refs so parent re-renders never re-init Pixi
  // solely due to attach/attachOptions/environment object identity
  // (WP-PIX-05B). Config props (backgroundToken, probe identity, layout
  // diagnostics collector) are equally stable across an experience's
  // lifetime, so they are read the same way — none of them belong in the
  // mount effect's dependency array.
  const onReadyRef = useRef(onReady)
  const onErrorRef = useRef(onError)
  const attachRef = useRef(attach)
  const attachOptionsRef = useRef(attachOptions)
  const environmentRef = useRef(environment)
  const backgroundTokenRef = useRef(backgroundToken)
  const e2eProbePropertyNameRef = useRef(e2eProbePropertyName)
  const collectLayoutDiagnosticsRef = useRef(collectLayoutDiagnostics)
  onReadyRef.current = onReady
  onErrorRef.current = onError
  attachRef.current = attach
  attachOptionsRef.current = attachOptions
  environmentRef.current = environment
  backgroundTokenRef.current = backgroundToken
  e2eProbePropertyNameRef.current = e2eProbePropertyName
  collectLayoutDiagnosticsRef.current = collectLayoutDiagnostics

  // Optional roster-style buffering: retain the last snapshot considered
  // "non-empty" by the caller instead of threading a transiently-empty one
  // into the scene. When `keepLastNonEmpty` is omitted, every snapshot
  // passes straight through (the caller already buffers upstream).
  const lastNonEmptySnapshotRef = useRef<TSnapshot>(snapshot)
  if (!keepLastNonEmpty || keepLastNonEmpty(snapshot)) {
    lastNonEmptySnapshotRef.current = snapshot
  }
  const effectiveSnapshot = lastNonEmptySnapshotRef.current

  const disposeCurrent = useCallback(
    (canvas: HTMLCanvasElement | null): void => {
      const dispose = disposeRef.current
      disposeRef.current = undefined
      liveScene.current = null
      clearExperienceE2EProbe(canvas, e2eProbePropertyNameRef.current)
      dispose?.()
    },
    [],
  )

  useEffect(() => {
    if (effectiveQuality === "static") {
      disposeCurrent(canvasRef.current)
      setApp(null)
      setScene(null)
      setIsReady(false)
      setError(null)
      return
    }

    const canvas = canvasRef.current
    if (!canvas) return

    setScene(null)
    setApp(null)
    setIsReady(false)
    let cancelled = false
    let stopReload: (() => void) | undefined

    void (async () => {
      try {
        const result = await attachRef.current(canvas, {
          quality: effectiveQuality,
          backgroundToken: backgroundTokenRef.current,
          attachOptions: attachOptionsRef.current,
          environment: environmentRef.current,
          onReady: (handle, nextScene) => {
            if (cancelled) return
            setApp(handle)
            liveScene.current = nextScene
            setScene(nextScene)
            setIsReady(true)
            setError(null)
            onReadyRef.current?.(handle)
          },
        })

        const dispose = wrapDisposeWithProbeClear(
          canvas,
          e2eProbePropertyNameRef.current,
          result.dispose,
        )
        if (cancelled) {
          dispose()
          return
        }
        disposeRef.current = dispose
      } catch (caught) {
        if (cancelled) {
          clearExperienceE2EProbe(canvas, e2eProbePropertyNameRef.current)
          return
        }
        disposeCurrent(canvas)
        setApp(null)
        setScene(null)
        setIsReady(false)
        const nextError =
          caught instanceof Error
            ? caught
            : new Error(formatUnknownAttachError(caught))
        setError(nextError)
        onErrorRef.current?.(nextError)
        // The fallback carries the game until the renderer can load.
        if (isChunkFailure(caught)) {
          stopReload = reloadWhenReachable()
        }
      }
    })()

    return () => {
      cancelled = true
      stopReload?.()
      disposeCurrent(canvas)
      // Avoid setState-after-unmount; next mount starts from idle defaults.
    }
    // attach / attachOptions / environment / config read via refs — identity
    // must not reattach.
  }, [effectiveQuality, prefersReducedMotion, disposeCurrent])

  // Push the live snapshot into the same scene instance (no remount).
  useEffect(() => {
    if (!scene || scene !== liveScene.current || typeof scene.updateSnapshot !== "function") return
    scene.updateSnapshot(effectiveSnapshot)
    if (prefersReducedMotion && document.visibilityState !== "hidden") {
      (app as { render?: () => void } | null)?.render?.()
    }
  }, [scene, effectiveSnapshot, app, prefersReducedMotion])

  useEffect(() => {
    if (!isReady || useStatic || !onSceneReady) return
    onSceneReady(true)
    return () => onSceneReady(false)
  }, [isReady, useStatic, onSceneReady])

  // index.css pauses the page backdrop behind a running scene.
  useEffect(() => {
    if (!isReady || useStatic) return
    document.body.setAttribute("data-scene-running", "")
    return () => document.body.removeAttribute("data-scene-running")
  }, [isReady, useStatic])

  // Apply a deferred runtime downgrade only once outside a running question.
  useEffect(() => {
    if (effectiveQuality === "low" || effectiveQuality === "static") {
      if (downgradePending) setDowngradePending(false)
      return
    }
    if (!downgradePending || runtimeDowngraded) return
    if (!canApplyExperienceQualityDowngrade(phase)) return
    setDowngradePending(false)
    setRuntimeDowngraded(true)
  }, [downgradePending, runtimeDowngraded, effectiveQuality, phase])

  // Measure real ticker frame intervals; downgrade once if 2s mean stays clearly > 30 ms.
  useEffect(() => {
    if (
      !isReady ||
      useStatic ||
      prefersReducedMotion ||
      runtimeDowngraded ||
      downgradePending ||
      (effectiveQuality !== "high" && effectiveQuality !== "medium")
    ) {
      return
    }
    const ticker = (app as { ticker?: ExperienceTickerLike } | null)?.ticker
    if (!ticker || typeof ticker.add !== "function") return

    const monitor = createSlowFrameMonitor()
    let triggered = false
    const detachFrameListener = (): void => {
      triggered = true
      try {
        ticker.remove?.(onFrame)
      } catch {
        // Pixi Ticker.destroy() clears _head when attach disposes before later effect cleanups.
      }
    }
    const onFrame = (tick: ExperienceTickerLike): void => {
      if (triggered || document.visibilityState === "hidden") return
      const frameMs = readTickerFrameMs(tick)
      if (frameMs === null || !monitor.record(frameMs)) return
      detachFrameListener()
      experienceRenderQualitySession.slowFramesDetected = true
      if (canApplyExperienceQualityDowngrade(phaseRef.current)) {
        setRuntimeDowngraded(true)
      } else {
        setDowngradePending(true)
      }
    }
    const onVisibilityChange = (): void => {
      if (document.visibilityState === "hidden") {
        monitor.reset()
      }
    }

    ticker.add(onFrame)
    document.addEventListener?.("visibilitychange", onVisibilityChange)
    return () => {
      detachFrameListener()
      document.removeEventListener?.("visibilitychange", onVisibilityChange)
    }
  }, [
    app,
    isReady,
    useStatic,
    prefersReducedMotion,
    runtimeDowngraded,
    downgradePending,
    effectiveQuality,
  ])

  useEffect(() => {
    if (!onFinaleShown || (!useStatic && scene !== liveScene.current)) return
    if (useStatic || (isReady && prefersReducedMotion)) {
      if (document.visibilityState === "hidden") {
        const visible = () => {
          if (document.visibilityState !== "hidden") onFinaleShown()
        }
        document.addEventListener("visibilitychange", visible)
        return () => document.removeEventListener("visibilitychange", visible)
      }
      onFinaleShown()
      return
    }
    if (!isReady) return
    // The snapshot effect above runs first. Pixi renders at LOW priority.
    const ticker = (app as { ticker?: Ticker } | null)?.ticker
    let cancelled = false
    ticker?.addOnce?.(() => {
      if (!cancelled) onFinaleShown()
    }, undefined, -50) // UPDATE_PRIORITY.UTILITY; importing it would load Pixi on the join page
    return () => {
      cancelled = true
    }
  }, [app, scene, isReady, useStatic, onFinaleShown, prefersReducedMotion])

  // Guarded canvas-local E2E identity probe (no window global).
  useEffect(() => {
    const propertyName = e2eProbePropertyNameRef.current
    if (useStatic || !isReady || !e2eProbeEnabled) {
      clearExperienceE2EProbe(canvasRef.current, propertyName)
      return
    }
    const canvas = canvasRef.current
    if (!canvas || !scene || typeof scene.getE2EIdentity !== "function") {
      clearExperienceE2EProbe(canvas, propertyName)
      return
    }

    publishExperienceE2EProbe(
      canvas,
      scene,
      propertyName,
      collectLayoutDiagnosticsRef.current,
    )
    // `canvas`/`propertyName` are copied above so the cleanup doesn't read
    // `.current` after it may have changed (react-hooks/exhaustive-deps).
    return () => {
      clearExperienceE2EProbe(canvas, propertyName)
    }
  }, [scene, isReady, useStatic, e2eProbeEnabled])

  const contextValue = useMemo<ExperiencePixiHookValue>(
    () => ({ app, isReady, error, scene }),
    [app, isReady, error, scene],
  )

  // Resolve synchronously against the host's OWN current `error` state (no
  // context round-trip) — a function fallback sees the correct reason on
  // this exact render, including quality flipping back to "static" once
  // `error` resets to null.
  const staticFallbackNode = useMemo(
    () => (typeof fallback === "function" ? fallback(error) : fallback),
    [fallback, error],
  )

  return (
    <ExperienceCanvasHostContext.Provider value={contextValue}>
      <ExperienceCanvasErrorBoundary
        onError={(boundaryError) => {
          disposeCurrent(canvasRef.current)
          setApp(null)
          setScene(null)
          setIsReady(false)
          setError(boundaryError)
          onErrorRef.current?.(boundaryError)
        }}
        fallback={fallback}
      >
        <div
          data-testid={testId}
          data-quality={effectiveQuality}
          data-ready={isReady ? "true" : "false"}
          data-reduced-motion={prefersReducedMotion ? "true" : "false"}
          data-seed={seed ?? 0}
          data-recipe-version={recipeVersion ?? defaultRecipeVersion}
          data-phase={phase ?? ""}
          ref={hostRef}
          className={`relative h-full min-h-0 w-full overflow-hidden ${className}`.trim()}
        >
          {useStatic ? (
            staticFallbackNode
          ) : (
            <>
              {/*
                WP3 (FB-HUD-WP3) — Canvas-HUD render-path hygiene:
                `block h-full w-full` only — no `transform`, no `filter`, no
                `backdrop-filter`, no `will-change: transform`. Anything that
                promotes the canvas into a compositor layer with a sub-pixel
                transform re-samples the WebGL bitmap bilinearly and re-introduces
                the blur the renderer fix (fractional canvas size + DPR-conformant
                resolution) just removed. Size comes from CSS box layout; Pixi
                keeps the canvas pixel-aligned via the values it sets on
                `canvas.style.{width,height}`.
              */}
              {/* Pixi loses the WebGL context when the previous renderer is destroyed. */}
              <canvas
                key={`${prefersReducedMotion}-${runtimeDowngraded}`}
                ref={canvasRef}
                data-testid={canvasTestId}
                role="region"
                aria-label={ariaLabel}
                className="block h-full w-full"
              />
              {overlays}
            </>
          )}
        </div>
      </ExperienceCanvasErrorBoundary>
    </ExperienceCanvasHostContext.Provider>
  )
}

export default ExperienceCanvasHost
