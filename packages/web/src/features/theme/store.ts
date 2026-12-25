import { DEFAULT_THEME, type Theme } from "@razzoozle/common/types/theme"
import { create } from "zustand"

interface ThemeState {
  theme: Theme
  /** False while `theme` is still the bundled default nobody has confirmed. */
  loaded: boolean
  setTheme: (_theme: Theme) => void
}

export const useThemeStore = create<ThemeState>((set) => ({
  theme: DEFAULT_THEME,
  loaded: false,
  setTheme: (theme) => set({ theme, loaded: true }),
}))
