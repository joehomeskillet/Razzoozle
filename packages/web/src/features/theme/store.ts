import { DEFAULT_THEME, getCustomAppTitle, getCustomLogo, type Theme } from "@razzoozle/common/types/theme"
import { create } from "zustand"

interface ThemeState {
  theme: Theme
  globalTheme: Theme | null
  quizTheme: Theme | null
  setPlayTheme: (_theme: Theme | null) => void
  /** True once a complete theme is available. */
  loaded: boolean
  setTheme: (_theme: Theme) => void
  initializeTheme: (_theme: Theme) => Theme | undefined
}

// A quiz may change the design, but only the global editor owns the skeleton files.
const playTheme = (theme: Theme, global: Theme): Theme => ({
  ...theme,
  characterMode: theme.characterMode ?? global.characterMode
    ?? (getCustomLogo(global.logo) || getCustomAppTitle(global.appTitle) ? "off" : undefined),
  customCssEnabled: global.customCssEnabled,
  customJsEnabled: global.customJsEnabled,
  skeletonVersion: global.skeletonVersion,
})

export const useThemeStore = create<ThemeState>((set, get) => ({
  theme: DEFAULT_THEME,
  globalTheme: null,
  quizTheme: null,
  loaded: false,
  setPlayTheme: (theme) => set((state) => {
    const global = state.globalTheme ?? state.theme
    return theme
      ? { globalTheme: global, quizTheme: theme, theme: playTheme(theme, global) }
      : { globalTheme: null, quizTheme: null, theme: global }
  }),
  setTheme: (theme) => set((state) => ({
    ...(state.quizTheme ? { globalTheme: theme, theme: playTheme(state.quizTheme, theme) } : { theme }),
    loaded: true,
  })),
  initializeTheme: (theme) => {
    const { loaded, setTheme } = get()
    if (loaded) return
    setTheme(theme)
    return get().theme
  },
}))
