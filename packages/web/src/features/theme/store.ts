import type { SoundSlot } from "@razzoozle/common/constants"
import { DEFAULT_THEME, type Theme } from "@razzoozle/common/types/theme"
import { create } from "zustand"

interface ThemeState {
  theme: Theme
  /** True once a complete theme is available. */
  loaded: boolean
  pendingSounds: Partial<Theme["sounds"]>
  setTheme: (_theme: Theme) => void
  setSound: (_slot: SoundSlot, _assetRef: string) => void
  initializeTheme: (_theme: Theme) => Theme | undefined
}

export const useThemeStore = create<ThemeState>((set, get) => ({
  theme: DEFAULT_THEME,
  loaded: false,
  pendingSounds: {},
  setTheme: (theme) => set({ theme, loaded: true, pendingSounds: {} }),
  setSound: (slot, assetRef) => set(({ theme, loaded, pendingSounds }) => ({
    theme: { ...theme, sounds: { ...theme.sounds, [slot]: assetRef } },
    pendingSounds: loaded ? pendingSounds : { ...pendingSounds, [slot]: assetRef },
  })),
  initializeTheme: (theme) => {
    const { loaded, pendingSounds, setTheme } = get()
    if (loaded) return
    const next = { ...theme, sounds: { ...theme.sounds, ...pendingSounds } }
    setTheme(next)
    return next
  },
}))
