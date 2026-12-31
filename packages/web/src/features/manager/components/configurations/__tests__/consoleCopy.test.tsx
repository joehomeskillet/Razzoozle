import { ConfigProvider } from "@razzoozle/web/features/manager/contexts/config-context"
import { SelectConsoleTabProvider } from "@razzoozle/web/features/manager/contexts/select-console-tab"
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
        <SelectConsoleTabProvider onSelect={() => {}}>
          <ConfigGameMode />
        </SelectConsoleTabProvider>
      </ConfigProvider>
    </I18nextProvider>,
  )

  expect(html).toContain("Spielwelten")
  expect(html).toContain("Schnellmodus")
  expect(html).not.toMatch(/Experience-Mod|Low-Latency/)
})

it("kein Text für die Lehrperson sagt Kinder, Schüler oder Spieler", async () => {
  const flatten = (value: unknown, path: string): [string, string][] =>
    typeof value === "string"
      ? [[path, value]]
      : Object.entries(value as object).flatMap(([key, child]) => flatten(child, `${path}.${key}`))
  const texts = [
    ...flatten((await import("../../../../../locales/de/manager.json")).default, "manager"),
    ...flatten((await import("../../../../../locales/de/errors.json")).default, "errors"),
  ]

  expect(texts.filter(([, text]) => /(?<!\p{L})Kind(es)?(?!\p{L})|[Kk]inder|[Ss]chüler|[Ss]pieler(?!gebnis|eignis)/u.test(text))).toEqual([])
})

it("Schlussbild heisst Alle Plätze", async () => {
  const i18n = await managerI18n("de")

  expect(i18n.t("manager:gameMode.endScreenMode.full")).toBe("Alle Plätze")
})

it.each(["de", "en", "es", "fr", "it", "zh"])(
  "die Texte entfallener Ansichten sind weg (%s)",
  async (language) => {
    const i18n = await managerI18n(language)

    for (const key of [
      "theme.templates", "theme.tokens", "theme.animation", "theme.landscape", "theme.sounds", "theme.intro",
      "selectQuizz.intro", "selectQuizz.modeSelector.teamModeHint", "quizz.intro", "result.intro", "media.intro", "exit",
      "quizz.noResultsHint", "result.noResultsHint", "media.noResultsHint", "catalog.noResultsHint", "selectQuizz.chooseClass",
    ]) {
      expect(i18n.exists(`manager:${key}`, { returnObjects: true }), key).toBe(false)
    }
    // Still in use: the design preview, the CSS editor of the dev page and the note of the AI page.
    for (const key of ["theme.preview.title", "theme.animatedBg.css.title", "theme.toast.saved", "ai.intro"]) {
      expect(i18n.exists(`manager:${key}`), key).toBe(true)
    }
  },
)

it.each(["de", "en", "es", "fr", "it", "zh"])(
  "has consistent search placeholders in %s",
  async (language) => {
    const i18n = await managerI18n(language)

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
