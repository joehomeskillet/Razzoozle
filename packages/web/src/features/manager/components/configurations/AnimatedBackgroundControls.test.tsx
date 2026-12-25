import { DEFAULT_THEME } from "@razzoozle/common/types/theme"
import { createInstance } from "i18next"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { describe, expect, it } from "vitest"

import AnimatedBackgroundControls from "./AnimatedBackgroundControls"

async function managerI18n(language: string) {
  const i18n = createInstance()
  await i18n.init({
    lng: language,
    fallbackLng: false,
    ns: ["manager"],
    resources: {
      [language]: {
        manager: (await import(`../../../../locales/${language}/manager.json`))
          .default,
      },
    },
  })
  return i18n
}

describe("AnimatedBackgroundControls off-state label", () => {
  it("labels the disabled animation state 'Kein Hintergrund' instead of 'Hintergrundbild' in German", async () => {
    const i18n = await managerI18n("de")
    const value = {
      ...DEFAULT_THEME.backgrounds.animated,
      auth: { ...DEFAULT_THEME.backgrounds.animated.auth, type: "none" as const },
    }

    const html = renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <AnimatedBackgroundControls
          hideCssEditor
          value={value}
          onChange={() => undefined}
          cssValue=""
          onCssChange={() => undefined}
        />
      </I18nextProvider>,
    )

    expect(html).toContain("Kein Hintergrund")
    expect(html).not.toContain("Hintergrundbild")
  })

  it.each([
    ["de", "Kein Hintergrund"],
    ["en", "No background"],
    ["es", "Sin fondo"],
    ["fr", "Aucun arrière-plan"],
    ["it", "Nessuno sfondo"],
    ["zh", "无背景"],
  ] as const)(
    "renders translated off-state label in %s",
    async (language, expectedLabel) => {
      const i18n = await managerI18n(language)
      const value = {
        ...DEFAULT_THEME.backgrounds.animated,
        auth: {
          ...DEFAULT_THEME.backgrounds.animated.auth,
          type: "none" as const,
        },
      }

      const html = renderToStaticMarkup(
        <I18nextProvider i18n={i18n}>
          <AnimatedBackgroundControls
            hideCssEditor
            value={value}
            onChange={() => undefined}
            cssValue=""
            onCssChange={() => undefined}
          />
        </I18nextProvider>,
      )

      expect(html).toContain(expectedLabel)
      expect(html).not.toContain("mode.none")
    },
  )
})
