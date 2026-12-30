import { DEFAULT_THEME } from "@razzoozle/common/types/theme"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import ThemePreviewPanel from "./ThemePreviewPanel"

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

describe("ThemePreviewPanel", () => {
  it("shows separate start, question and ranking scenes for themes without animated settings", () => {
    const { animated: _animated, ...legacyBackgrounds } = DEFAULT_THEME.backgrounds
    const theme = { ...DEFAULT_THEME, backgrounds: legacyBackgrounds as typeof DEFAULT_THEME.backgrounds }
    const preview = renderToStaticMarkup(<ThemePreviewPanel theme={theme} />)
    for (const scene of ["start", "question", "ranking"]) {
      expect(preview).toContain(`data-scene="${scene}"`)
    }
    expect(preview).toContain('viewBox="0 0 390 214"')
    expect(preview).toContain('viewBox="0 0 1366 176"')
  })

  it.each([
    ["managerGame", "1366 176", "390 214"],
    ["playerGame", "390 214", "1366 176"],
  ] as const)("hides only the landscape disabled by %s", (slot, hidden, visible) => {
    const { backgrounds } = DEFAULT_THEME
    const theme = {
      ...DEFAULT_THEME,
      backgrounds: {
        ...backgrounds,
        animated: { ...backgrounds.animated, [slot]: { ...backgrounds.animated[slot], type: "none" } },
      },
    }
    const preview = renderToStaticMarkup(<ThemePreviewPanel theme={theme} />)
    expect(preview).not.toContain(`viewBox="0 0 ${hidden}"`)
    expect(preview).toContain(`viewBox="0 0 ${visible}"`)
  })
})
