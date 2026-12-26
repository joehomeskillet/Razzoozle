import type { SoundSlot } from "@razzoozle/common/constants"
import { DEFAULT_THEME, type Theme } from "@razzoozle/common/types/theme"
import { create } from "zustand"

interface ThemeState {
  theme: Theme
  globalTheme: Theme | null
  setPlayTheme: (_theme: Theme | null) => void
  /** True once a complete theme is available. */
  loaded: boolean
  pendingSounds: Partial<Theme["sounds"]>
  setTheme: (_theme: Theme) => void
  setSound: (_slot: SoundSlot, _assetRef: string) => void
  initializeTheme: (_theme: Theme) => Theme | undefined
}

// A quiz may change the design, but only the global editor owns the skeleton files.
const playTheme = (theme: Theme, global: Theme): Theme => ({
  ...theme,
  customCssEnabled: global.customCssEnabled,
  customJsEnabled: global.customJsEnabled,
  skeletonVersion: global.skeletonVersion,
})

export const useThemeStore = create<ThemeState>((set, get) => ({
  theme: DEFAULT_THEME,
  globalTheme: null,
  loaded: false,
  pendingSounds: {},
  setPlayTheme: (theme) => set((state) => {
    const global = state.globalTheme ?? state.theme
    return theme
      ? { globalTheme: global, theme: playTheme(theme, global) }
      : { globalTheme: null, theme: global }
  }),
  setTheme: (theme) => set((state) => ({
    ...(state.globalTheme ? { globalTheme: theme, theme: playTheme(state.theme, theme) } : { theme }),
    loaded: true, pendingSounds: {},
  })),
  setSound: (slot, assetRef) => set(({ theme, loaded, pendingSounds }) => ({
    theme: { ...theme, sounds: { ...theme.sounds, [slot]: assetRef } },
    pendingSounds: loaded ? pendingSounds : { ...pendingSounds, [slot]: assetRef },
  })),
  initializeTheme: (theme) => {
    const { loaded, pendingSounds, setTheme } = get()
    if (loaded) return
    const next = { ...theme, sounds: { ...theme.sounds, ...pendingSounds } }
    setTheme(next)
    return get().theme
  },
}))
