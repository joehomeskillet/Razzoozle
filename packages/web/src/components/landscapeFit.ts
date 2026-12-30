import { sceneListeners, type Scene, type Surface } from "@razzoozle/web/features/theme/apply"
import { useLayoutEffect, useSyncExternalStore } from "react"

export type LandscapeFit = "full" | "side" | "none"

/** Share of the drawn height per scene; the picture is squeezed, never cut. */
const STAGE: Partial<Record<Scene, number>> = { lobby: 0.7, podium: 0.68, ranking: 0.54 }

/** Height in px of the landscape at the bottom of the screen; 0 where it has no room. */
export function landscapeHeight(
  scene: Scene, surface: "stage" | "phone", fit: LandscapeFit, width: number, height: number,
): number {
  const ratio = width / height
  if (fit === "none") return 0
  if (surface === "stage") {
    const share = STAGE[scene]
    if (!share || height < 720 || width < 1024 || ratio >= 2) return 0
    return width * 0.1289 * (fit === "side" ? 0.54 : share)
  }
  // The wide entry shows the picture of the waiting room.
  if (scene === "start" && ratio >= 1) return landscapeHeight("lobby", "stage", fit, width, height)
  if ((scene !== "start" && scene !== "lobby") || ratio >= 0.6 || height <= 576) return 0
  return width * 0.5488 * (ratio >= 0.5 || height <= 768 ? 0.65 : 1)
}

let current: LandscapeFit = "full"
const fitListeners = new Set<() => void>()
const setFit = (fit: LandscapeFit) => {
  current = fit
  fitListeners.forEach((listener) => listener())
}

/** A view tells how much room it leaves. This holds while it is mounted, then "full" again. */
export function useLandscapeFit(fit: LandscapeFit): void {
  useLayoutEffect(() => {
    setFit(fit)
    return () => setFit("full")
  }, [fit])
}

const subscribe = (listener: () => void) => {
  sceneListeners.add(listener)
  fitListeners.add(listener)
  window.addEventListener("resize", listener)
  return () => {
    sceneListeners.delete(listener)
    fitListeners.delete(listener)
    window.removeEventListener("resize", listener)
  }
}

/** The height that fits the current scene, view and window. */
export const useLandscapeHeight = (surface: Surface) => useSyncExternalStore(
  subscribe,
  () => surface === "console" ? 0 : landscapeHeight(
    document.documentElement.getAttribute("data-scene") as Scene, surface, current, window.innerWidth, window.innerHeight,
  ),
  () => 0,
)
