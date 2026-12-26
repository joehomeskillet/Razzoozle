import { THEME_TOKENS } from "@razzoozle/common/theme-tokens"
import { ConfigProvider } from "@razzoozle/web/features/manager/contexts/config-context"
import { createInstance } from "i18next"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { expect, it } from "vitest"

import ConfigGameMode from "../ConfigGameMode"

async function managerI18n(language: string) {
  const i18n = createInstance()
  await i18n.init({
    lng: language,
    fallbackLng: false,
    ns: ["manager"],
    resources: {
      [language]: {
        manager: (await import(`../../../../../locales/${language}/manager.json`)).default,
      },
    },
  })
  return i18n
}

it("uses the German console terms in the game-mode screen", async () => {
  const i18n = await managerI18n("de")
  const html = renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <ConfigProvider data={{ quizz: [], results: [], submissions: [] }}>
        <ConfigGameMode />
      </ConfigProvider>
    </I18nextProvider>,
  )

  expect(html).toContain("Spielwelten")
  expect(html).toContain("Schnellmodus")
  expect(html).not.toMatch(/Experience-Mod|Low-Latency/)
})

it.each(["de", "en", "es", "fr", "it", "zh"])(
  "has complete theme labels and consistent search placeholders in %s",
  async (language) => {
    const i18n = await managerI18n(language)

    expect(i18n.t("manager:theme.preview.sampleAnswer", { label: "D" })).toContain("D")
    expect(i18n.t("manager:theme.templates.deleteConfirm", { name: "Herbst" })).toContain("Herbst")
    for (const key of ["importError", "readError"]) {
      expect(i18n.exists(`manager:theme.templates.${key}`)).toBe(true)
    }
    for (const key of ["teamsTiers", "statesMisc"]) {
      expect(i18n.exists(`manager:theme.tokens.${key}.title`)).toBe(true)
    }
    for (const token of THEME_TOKENS) {
      expect(i18n.exists(`manager:theme.tokens.fields.${token.path}`)).toBe(true)
    }
    const ellipsisEnding = language === "de" ? /\u00a0…$/u : /\S…$/u
    for (const section of ["result", "media", "users"]) {
      expect(i18n.t(`manager:${section}.searchPlaceholder`))
        .toMatch(language === "zh" ? / …$/u : ellipsisEnding)
    }
    for (const key of ["quizz", "catalog", "templates", "mediaPicker"]) {
      expect(i18n.t(`manager:${key}.searchPlaceholder`))
        .toMatch(ellipsisEnding)
    }
  },
)
