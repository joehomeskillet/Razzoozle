import { resolveCharacters } from "@razzoozle/web/features/characters/useCharacters"
import { sceneListeners, type Scene, type Surface } from "@razzoozle/web/features/theme/apply"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import { useLayoutEffect, useSyncExternalStore } from "react"

/** "side": the six rows of names of a class leave less room. */
export type LandscapeFit = "full" | "side" | "none"

/** Height of Raz and Zoo per scene, in shares of 12.89 % of the width. */
const STAGE: Partial<Record<Scene, number>> = { lobby: 0.7, podium: 0.68 }

/** Height in px of the figures at the bottom of the screen; 0 where they have no room. */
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
  // The wide entry shows the figures of the waiting room.
  if (scene === "start" && ratio >= 1) return landscapeHeight("lobby", "stage", fit, width, height)
  if ((scene !== "start" && scene !== "lobby") || height <= 576) return 0
  // An upright tablet has empty ground for one in each corner. No text gives way for them.
  if (ratio >= 0.6) return ratio < 1 && width >= 640 && height >= 900 ? width * 0.2 : 0
  return width * 0.5488 * (ratio >= 0.5 || height <= 768 ? 0.65 : 1)
}

/** An upright phone is too narrow for a figure in each corner. */
export const figuresFor = (surface: "stage" | "phone", width: number, height: number) =>
  surface === "phone" && width / height < 0.6 ? "duo" : "pair"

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

/** For a view that brings its own figure: the bottom of the screen stays empty. */
export function NoLandscape(): null {
  useLandscapeFit("none")
  return null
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

const currentScene = () => document.documentElement.getAttribute("data-scene") as Scene

/**
 * Height of the place at the bottom that fits the current scene, view, window and theme.
 * An upright phone keeps it without figures too, so that no text moves with the setting.
 */
export function useLandscapeHeight(surface: Surface): number {
  const height = useSyncExternalStore(
    subscribe,
    () => surface === "console" ? 0 : landscapeHeight(currentScene(), surface, current, window.innerWidth, window.innerHeight),
    () => 0,
  )
  const podium = useSyncExternalStore(subscribe, () => surface !== "console" && currentScene() === "podium", () => false)
  const kept = useThemeStore(({ theme }) => {
    if (height === 0 || surface === "console") return false
    if (resolveCharacters(theme, "lobby", surface) === "off") {
      return figuresFor(surface, window.innerWidth, window.innerHeight) === "duo" &&
        theme.backgrounds.animated.playerGame.type !== "none"
    }
    // The podium is a moment as well: reduced characters stay away from it.
    return !podium || resolveCharacters(theme, "moment", surface) !== "off"
  })
  return kept ? height : 0
}
