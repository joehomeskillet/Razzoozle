import { createInstance } from "i18next"
import type { ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { describe, expect, it, vi } from "vitest"

import deGame from "../../../locales/de/game.json"
import enGame from "../../../locales/en/game.json"
import esGame from "../../../locales/es/game.json"
import frGame from "../../../locales/fr/game.json"
import itGame from "../../../locales/it/game.json"
import zhGame from "../../../locales/zh/game.json"
import TeamLeaderboard from "./TeamLeaderboard"
import { ConfidenceSelector } from "./answers/ConfidenceSelector"
import { WordCloudDisplay } from "./answers/WordCloudDisplay"

vi.mock("@razzoozle/web/features/characters/useCharacters", () => ({ useCharacters: () => "off" }))

const catalogs = {
  de: deGame,
  en: enGame,
  es: esGame,
  fr: frGame,
  it: itGame,
  zh: zhGame,
}

type Lng = keyof typeof catalogs

const fill = (template: string, vars: Record<string, string>) =>
  template.replace(/\{\{(\w+)\}\}/g, (_, name: string) => vars[name] ?? "")

async function renderGame(lng: Lng, node: ReactNode) {
  const i18n = createInstance()
  await i18n.init({
    lng,
    fallbackLng: false,
    ns: ["game"],
    resources: {
      de: { game: deGame },
      en: { game: enGame },
      es: { game: esGame },
      fr: { game: frGame },
      it: { game: itGame },
      zh: { game: zhGame },
    },
    interpolation: { escapeValue: false },
    react: { useSuspense: false },
  })
  return renderToStaticMarkup(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>)
}

const standing = (playerCount: number) => [
  { teamId: "red", points: 10, playerCount },
]

describe("Spieltexte aus den Locale-Dateien", () => {
  it("zeigt den Team-Titel und die Pluralform der Spielerzahl", async () => {
    const html = await renderGame(
      "de",
      <TeamLeaderboard standings={standing(4)} />,
    )
    expect(html).toContain(deGame.teams.teamLeaderboard)
    expect(html).not.toContain("returned an object")
    expect(html).toContain(fill(deGame.teamLeaderboard.players_other, { count: "4" }))

    const one = await renderGame(
      "en",
      <TeamLeaderboard standings={standing(1)} />,
    )
    const many = await renderGame(
      "en",
      <TeamLeaderboard standings={standing(4)} />,
    )
    expect(one).toContain(fill(enGame.teamLeaderboard.players_one, { count: "1" }))
    expect(one).not.toContain(fill(enGame.teamLeaderboard.players_other, { count: "1" }))
    expect(many).toContain(fill(enGame.teamLeaderboard.players_other, { count: "4" }))

    for (const lng of ["es", "fr", "it", "zh"] as const) {
      const rendered = await renderGame(
        lng,
        <TeamLeaderboard standings={standing(4)} />,
      )
      expect(rendered).toContain(
        fill(catalogs[lng].teamLeaderboard.players_other, { count: "4" }),
      )
    }
  })

  it("zeigt die Einschätzung auf der Bühne in sechs Sprachen", async () => {
    for (const lng of ["de", "en", "es", "fr", "it", "zh"] as const) {
      const confidence = await renderGame(
        lng,
        <ConfidenceSelector />,
      )
      expect(confidence).toContain(catalogs[lng].confidence.high)
      expect(confidence).toContain(catalogs[lng].confidence.low)
    }
  })

  // Gespeichert wird nur die Stufe: Handy, Beamer und Auswertung müssen sie gleich nennen.
  it.each(["de", "en", "es", "fr", "it", "zh"] as const)("nennt die Stufen der Einschätzung überall gleich (%s)", (lng) => {
    const { high, medium, low } = catalogs[lng].phone.question.confidence
    expect(catalogs[lng].confidence).toMatchObject({ high, medium, low })
  })

  it("zeigt kindgerechte Ergebnis-, Umfrage- und Lektionstexte in allen sechs Sprachen", async () => {
    for (const lng of ["de", "en", "es", "fr", "it", "zh"] as const) {
      expect(catalogs[lng].pollNoVote).toBeTruthy()
      expect(catalogs[lng].microLesson.done).toBeTruthy()
      expect(catalogs[lng].microLesson.notCompleted).toBeTruthy()
      expect(catalogs[lng].finalResults.newGame).toBeTruthy()
    }

    expect(`${deGame.resultTop}${deGame.rank["1"]}`).toBe("Du bist auf dem 1. Platz")
  })

  it("beugt wordCloud.wordAria nach Anzahl in allen sechs Sprachen", async () => {
    const words = [
      { text: "Schnee", count: 1 },
      { text: "Eis", count: 3 },
    ]
    for (const lng of ["de", "en", "es", "fr", "it", "zh"] as const) {
      const html = await renderGame(lng, <WordCloudDisplay words={words} />)
      const catalog = catalogs[lng].wordCloud
      const oneTemplate = "wordAria_one" in catalog ? catalog.wordAria_one : catalog.wordAria_other
      expect(html).toContain(
        `aria-label="${fill(oneTemplate, { text: "Schnee", count: "1" })}"`,
      )
      expect(html).toContain(
        `aria-label="${fill(catalog.wordAria_other, { text: "Eis", count: "3" })}"`,
      )
    }
    const deHtml = await renderGame("de", <WordCloudDisplay words={words} />)
    expect(deHtml).toContain('aria-label="Schnee (1 Nennung)"')
    expect(deHtml).not.toContain("1 Nennungen")
  })
})
