import { DEFAULT_THEME, type Theme } from "@razzoozle/common/types/theme"
import { resolveCharacterMode } from "@razzoozle/web/features/characters/useCharacters"
import { afterEach, expect, it } from "vitest"

import { useThemeStore } from "./store"

afterEach(() => useThemeStore.setState(useThemeStore.getInitialState(), true))

const currentTheme = () => useThemeStore.getState().theme
const schoolLogo = "/theme/school.svg"

it("prefers the template's choice and inherits the latest global choice when the template has none", () => {
  const { setTheme, setPlayTheme } = useThemeStore.getState()
  const global: Theme = { ...DEFAULT_THEME, characterMode: "off" }
  setTheme(global)
  setPlayTheme({ ...DEFAULT_THEME, characterMode: "full" })
  expect(currentTheme().characterMode).toBe("full")

  setPlayTheme(DEFAULT_THEME)
  expect(currentTheme().characterMode).toBe("off")
  const updated: Theme = { ...global, characterMode: "reduced" }
  setTheme(updated)
  expect(currentTheme().characterMode).toBe("reduced")

  setPlayTheme(null)
  expect(currentTheme()).toBe(updated)
})

it.each([{ logo: schoolLogo }, { appTitle: "Schule Seeblick" }])(
  "uses global branding %o for the automatic character mode with an unbranded template", (branding) => {
    const { setTheme, setPlayTheme } = useThemeStore.getState()
    setTheme({ ...DEFAULT_THEME, ...branding })
    setPlayTheme({ ...DEFAULT_THEME, logo: "/theme/razzoozle-logo.svg" })
    expect(resolveCharacterMode(currentTheme())).toBe("off")
    expect(currentTheme().logo).toBe("/theme/razzoozle-logo.svg")

    setTheme(DEFAULT_THEME)
    expect(resolveCharacterMode(currentTheme())).toBe("full")
  },
)
