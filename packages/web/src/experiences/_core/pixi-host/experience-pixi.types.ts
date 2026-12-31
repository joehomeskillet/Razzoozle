/**
 * Generic PixiJS Application host contracts (CORE-4).
 *
 * Extracted from the Flower Battle `GardenBattleCanvasHost` mount/resize/
 * visibility/destroy lifecycle (WP-02 / WP-PIX-05B) so other experiences
 * (deep-sea, ...) can reuse the same shell without re-deriving the
 * reattach-safety, error-boundary, quality-resolver, snapshot-threading, and
 * E2E-probe plumbing. FLB-specific pieces (fallback markup, event bubble,
 * background token resolution, asset loading, scene factory) stay in each
 * experience's own adapter and attach() implementation — this module only
 * defines the shape the generic host needs to drive them.
 */

import type { ReactNode, RefObject } from "react"
import type { CssTokenName } from "@razzoozle/common/theme-tokens"

/** Render quality tiers. `static` skips WebGL and uses a DOM fallback. */
export type ExperienceRenderQuality = "high" | "medium" | "low" | "static"

/**
 * Minimal scene contract the host resizes/destroys and optionally snapshots.
 * Mirrors `GardenScene` (garden-pixi.types.ts) generically over TSnapshot.
 */
export interface ExperienceScene<TSnapshot> {
  updateLayout(width: number, height: number): void
  destroy(): void
  updateSnapshot?(snapshot: TSnapshot): void
  /** Optional internal E2E probe — production procedural scenes implement it. */
  getE2EIdentity?(): unknown
  /** Optional layout diagnostics probe re-exported through the E2E handle. */
  getLayoutDiagnostics?(): unknown
}

/**
 * Read-only canvas handle published when the experience's E2E probe query
 * param is present (guarded — never installed otherwise).
 */
export interface ExperienceE2EProbeHandle {
  getE2EIdentity(): unknown
  getLayoutDiagnostics?(): unknown
  /**
   * Always present on a published probe handle (DOM-level layout
   * diagnostics) — optional in the type only because the handle object is
   * built up incrementally before this field is assigned.
   */
  getExperienceLayoutDiagnostics?(): unknown
}

/** Live hook value exposed to descendants rendered inside the host tree. */
export interface ExperiencePixiHookValue {
  app: unknown
  isReady: boolean
  error: Error | null
  scene: unknown
}

/** Options handed to `attach` on every (re)attach attempt. */
export interface ExperienceAttachOptions<TScene, TAttachOptions, TEnvironment> {
  signal: AbortSignal
  quality: ExperienceRenderQuality
  backgroundToken: CssTokenName
  attachOptions?: TAttachOptions
  environment?: TEnvironment
  onReady: (handle: unknown, scene: TScene) => void
}

export interface ExperienceAttachResult<TScene> {
  scene: TScene
  dispose: () => void
}

/**
 * Experience-specific imperative attach function (e.g. the FLB adapter wraps
 * `attachGardenPixiApplication`). Owns Application init, asset loading, and
 * scene-factory selection — the generic host only calls it and reacts to its
 * result / `onReady` callback.
 */
export type ExperienceAttachFn<TScene, TAttachOptions, TEnvironment> = (
  canvas: HTMLCanvasElement,
  opts: ExperienceAttachOptions<TScene, TAttachOptions, TEnvironment>,
) => Promise<ExperienceAttachResult<TScene>>

export type ExperienceSceneRenderer = "webgl" | "static"

export interface ExperienceFinaleCallbacks {
  /** The view on screen, or null while it loads. */
  onSceneReady?: (renderer: ExperienceSceneRenderer | null) => void
  /** Called after the first finale frame, or when the static fallback is shown. */
  onFinaleShown?: () => void
}

export interface ExperienceCanvasHostProps<
  TSnapshot,
  TScene extends ExperienceScene<TSnapshot> = ExperienceScene<TSnapshot>,
  TAttachOptions = unknown,
  TEnvironment = unknown,
> extends ExperienceFinaleCallbacks {
  /** Outer host div `data-testid` (experience-specific, e.g. "garden-battle-canvas-host"). */
  testId: string
  /** Canvas element `data-testid` (experience-specific, e.g. "garden-pixi-canvas"). */
  canvasTestId: string
  /** Canvas `aria-label` (experience-specific, e.g. "Flower Battle garden scene"). */
  ariaLabel: string
  className?: string

  quality?: ExperienceRenderQuality
  seed?: number | string
  recipeVersion?: number | string
  /** Fallback for the `data-recipe-version` attribute when `recipeVersion` is omitted. */
  defaultRecipeVersion: number | string
  phase?: string
  onReady?: (app: unknown) => void
  onError?: (error: Error) => void

  /**
   * Rendered whenever the host is showing the static path (quality="static",
   * attach failure, or a caught render error in the live subtree). Rendered
   * as a descendant of the host's context provider, so a plain node may read
   * live state (e.g. `error`) via the experience's own context hook wrapper.
   * A function form is called synchronously with the current error (the
   * host's own state on the top-level static path, the error boundary's own
   * caught error on the render-crash path) — use it when the fallback needs
   * the error on the very first paint, with no context-propagation lag.
   */
  fallback: ReactNode | ((error: Error | null) => ReactNode)
  /** Rendered alongside the canvas on the live (non-static) path only. */
  overlays?: ReactNode
  backgroundToken: CssTokenName
  attach: ExperienceAttachFn<TScene, TAttachOptions, TEnvironment>
  snapshot: TSnapshot
  /**
   * Optional: retain the last snapshot for which this predicate returns true
   * instead of threading a transiently-empty one into the scene. Omit to
   * pass every snapshot through unchanged (e.g. when the caller already
   * buffers upstream, as the FLB adapter does for its roster).
   */
  keepLastNonEmpty?: (snapshot: TSnapshot) => boolean

  /** URLSearchParams flag name that enables the canvas-local E2E probe. */
  e2eProbeQueryParam: string
  /** Non-enumerable property name attached to the host canvas only. */
  e2eProbePropertyName: string
  /** Builds the DOM-level layout diagnostics half of the E2E probe handle. */
  collectLayoutDiagnostics: (canvas: HTMLCanvasElement) => unknown

  /** Test-only: inject attach options (Application/scene factories). */
  attachOptions?: TAttachOptions
  /** Test-only: inject browser environment for attach. */
  environment?: TEnvironment

  /** Outer host ref, so adapters can measure the mounted div (e.g. overlay viewport). */
  hostRef?: RefObject<HTMLDivElement | null>
}
