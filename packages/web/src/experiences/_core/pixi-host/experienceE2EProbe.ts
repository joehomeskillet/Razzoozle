/**
 * Guarded canvas-local E2E identity probe (CORE-4).
 *
 * Extracted from GardenBattleCanvasHost's `GARDEN_E2E_PROBE_*` helpers.
 * Property/query-param names are experience-supplied strings so each
 * experience keeps its own probe namespace (e.g. `__razzoozleGardenE2E`).
 */

import type { ExperienceE2EProbeHandle } from "./experience-pixi.types"

/** Structural subset of ExperienceScene the probe actually reads. */
interface E2EProbeCapableScene {
  getE2EIdentity?(): unknown
  getLayoutDiagnostics?(): unknown
}

export function isExperienceE2EProbeEnabled(queryParam: string): boolean {
  if (typeof window === "undefined") return false
  try {
    return (
      new URLSearchParams(window.location.search).get(queryParam) === "1"
    )
  } catch {
    return false
  }
}

export function clearExperienceE2EProbe(
  canvas: HTMLCanvasElement | null,
  propertyName: string,
): void {
  if (!canvas) return
  if (!Object.hasOwn(canvas, propertyName)) return
  // configurable:true allows synchronous delete on dispose/unmount.
  delete (canvas as HTMLCanvasElement & Record<string, unknown>)[
    propertyName
  ]
}

export function wrapDisposeWithProbeClear(
  canvas: HTMLCanvasElement,
  propertyName: string,
  dispose: () => void,
): () => void {
  let disposed = false
  return () => {
    if (disposed) return
    disposed = true
    clearExperienceE2EProbe(canvas, propertyName)
    dispose()
  }
}

export function publishExperienceE2EProbe(
  canvas: HTMLCanvasElement,
  scene: E2EProbeCapableScene,
  propertyName: string,
  collectLayoutDiagnostics: (canvas: HTMLCanvasElement) => unknown,
): void {
  if (typeof scene.getE2EIdentity !== "function") return

  const sceneRef: { current: E2EProbeCapableScene } = { current: scene }
  const handle: ExperienceE2EProbeHandle = {
    getE2EIdentity: () => {
      const current = sceneRef.current
      if (typeof current.getE2EIdentity !== "function") {
        throw new Error("Experience E2E probe scene unavailable")
      }
      return current.getE2EIdentity()
    },
  }
  if (typeof scene.getLayoutDiagnostics === "function") {
    handle.getLayoutDiagnostics = () => {
      const current = sceneRef.current
      if (typeof current.getLayoutDiagnostics !== "function") {
        throw new Error("Experience layout diagnostics scene unavailable")
      }
      return current.getLayoutDiagnostics()
    }
  }
  handle.getExperienceLayoutDiagnostics = () =>
    collectLayoutDiagnostics(canvas)

  Object.defineProperty(canvas, propertyName, {
    configurable: true,
    enumerable: false,
    writable: false,
    value: handle,
  })
}
