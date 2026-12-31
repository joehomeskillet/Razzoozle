import { createInstance } from "i18next"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { describe, expect, it } from "vitest"

import type { FinalResultsProjection } from "../../../../../../../../rust/protocol/bindings/FinalResultsProjection"
import gameDe from "../../../../../locales/de/game.json"
import { FlowerBattleFinalResults } from "../FlowerBattleFinalResults"

const growthRule = "Die Wachstumsstufe entscheidet, danach die Quizpunkte. Bei Gleichstand teilen sich die Teams den Sieg."

const renderResults = async (projection: FinalResultsProjection) => {
  const i18n = createInstance()
  await i18n.init({
    lng: "de",
    fallbackLng: false,
    ns: ["game"],
    resources: { de: { game: gameDe } },
  })

  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <FlowerBattleFinalResults
        projection={projection}
        heading="Flower Battle Finale"
      />
    </I18nextProvider>,
  )
}

const teamFallbackCases: Array<{
  label: string
  teamStandings: FinalResultsProjection["teamStandings"]
}> = [
  { label: "missing", teamStandings: undefined },
  { label: "empty", teamStandings: [] },
]

describe("FlowerBattleFinalResults", () => {
  it("shows the server's growth ranking and shared winners below stage ten", async () => {
    const teamStandings = [
      { teamId: "blue", points: 80, playerCount: 1, growthStage: 8, rank: 1 },
      { teamId: "red", points: 80, playerCount: 1, growthStage: 8, rank: 1 },
      { teamId: "yellow", points: 300, playerCount: 1, growthStage: 7, rank: 3 },
      { teamId: "green", points: 900, playerCount: 1, growthStage: 5, rank: 4 },
    ]
    const markup = await renderResults({ displayResults: [], teamStandings, winnerTeamIds: ["blue", "red"] })
    const rows = markup.split("<li ").slice(1)
    expect(rows[0]).toContain("Adler")
    expect(rows[1]).toContain("Platz 1")
    expect(rows[2]).toContain("Biber")
    expect(rows[3]).toContain("Wolf")
    expect(markup).toContain(growthRule)
  })
  it("explains why the winner on stage 10 can have fewer points than another team", async () => {
    const markup = await renderResults({
      displayResults: [],
      winnerTeamIds: ["red"],
      teamStandings: [
        { teamId: "green", points: 15000, playerCount: 4 },
        { teamId: "red", points: 14502, playerCount: 4 },
        { teamId: "yellow", points: 12500, playerCount: 3 },
      ],
    })
    expect(markup.indexOf(">Fuchs<")).toBeLessThan(markup.indexOf(">Wolf<"))
    expect(markup).toContain("Zum Schluss gewinnt die höchste Blüte. Bei gleicher Stufe zählen die Quizpunkte.")
    expect(markup).toContain(">14’502<")
  })

  it("explains growth ranking when a legacy result contains no winners", async () => {
    const teamStandings = [
      { teamId: "red", points: 14976, playerCount: 8 },
      { teamId: "green", points: 12707, playerCount: 7 },
    ]
    expect(await renderResults({ displayResults: [], teamStandings })).toContain(growthRule)
    expect(await renderResults({ displayResults: [], teamStandings, winnerTeamIds: [] })).toContain(growthRule)
    expect(await renderResults({ displayResults: [], teamStandings, winnerTeamIds: ["green"] })).not.toContain(growthRule)
    expect(await renderResults({ displayResults: [{ username: "Ada", points: 90, rank: 1 }] })).not.toContain(growthRule)
  })

  it("localizes team names while sorting tied teams by raw team id", async () => {
    const markup = await renderResults({
      displayResults: [{ username: "Player fallback", points: 999, rank: 1 }],
      teamStandings: [
        { teamId: "yellow", points: 80, playerCount: 2 },
        { teamId: "green", points: 80, playerCount: 2 },
        { teamId: "red", points: 120, playerCount: 3 },
      ],
    })

    expect(markup).toContain("Fuchs")
    expect(markup.indexOf("Fuchs")).toBeLessThan(markup.indexOf("Wolf"))
    expect(markup.indexOf("Wolf")).toBeLessThan(markup.indexOf("Biber"))
    const rows = markup.split("<li ").slice(1)
    expect(rows[0]).toContain("bg-team-red")
    expect(rows[0].split(">")[0]).toContain("bg-team-red")
    expect(rows[0]).toContain('alt=""')
    expect(rows[1]).toContain("bg-team-green")
    expect(rows[2]).toContain("bg-team-yellow")
    expect(rows[2]).toContain("Platz 2")
    expect(markup).toContain('<span class="sr-only">Platz 1</span>')
    expect(markup).toContain('<span class="sr-only">Punkte: 120</span>')
    expect(markup).not.toContain("Player fallback")
  })

  it.each(teamFallbackCases)(
    "falls back to ranked players when team standings are $label",
    async ({ teamStandings }) => {
      const markup = await renderResults({
        displayResults: [
          { username: "Second", points: 70, rank: 2 },
          { username: "First", points: 90, rank: 1 },
        ],
        teamStandings,
      })

      expect(markup.indexOf("First")).toBeLessThan(markup.indexOf("Second"))
    },
  )

  it("keeps one labelled polite ordered-list region when results are empty", async () => {
    const markup = await renderResults({ displayResults: [] })
    const headingId = (/<h2 id="([^"]+)"/.exec(markup))?.[1]

    expect(headingId).toBeDefined()
    expect(markup).toMatch(
      new RegExp(`<section[^>]*aria-labelledby="${headingId}"`),
    )
    expect(markup).toMatch(/<ol[^>]*aria-live="polite"/)
    expect(markup.match(/aria-live="polite"/g)).toHaveLength(1)
    expect(markup.match(/<li/g) ?? []).toHaveLength(0)
  })
})
