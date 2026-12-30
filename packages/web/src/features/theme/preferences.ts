import { useSyncExternalStore } from "react"
import { useThemeStore } from "./store"

const mediaQuery = "(prefers-reduced-motion: reduce)"
/** Share of the normal volume per mode. */
export const soundGains = { off: 0, quiet: 0.3, normal: 1 }
const selectGain = ({ theme, loaded, globalTheme }: ReturnType<typeof useThemeStore.getState>) =>
  loaded || globalTheme ? soundGains[theme.soundMode ?? "normal"] : 1

/** Gain for game sounds. Question media uses its own controls. */
export function soundGain(): number {
  return selectGain(useThemeStore.getState())
}

export function useSoundGain(): number {
  return useThemeStore(selectGain)
}

const systemReducesMotion = () => globalThis.matchMedia?.(mediaQuery).matches ?? false
const subscribeToSystemMotion = (onChange: () => void) => {
  const media = globalThis.matchMedia?.(mediaQuery)
  media?.addEventListener?.("change", onChange)
  return () => media?.removeEventListener?.("change", onChange)
}

export const useMotionMode = () => useThemeStore((s) => s.theme.motionMode ?? "normal")

export function isMotionReduced(): boolean {
  return (useThemeStore.getState().theme.motionMode ?? "normal") !== "normal" || systemReducesMotion()
}

export function useMotionReduced(respectTheme = true): boolean {
  const mode = useMotionMode()
  const systemReduced = useSyncExternalStore(subscribeToSystemMotion, systemReducesMotion, () => false)
  return (respectTheme && mode !== "normal") || systemReduced
}
