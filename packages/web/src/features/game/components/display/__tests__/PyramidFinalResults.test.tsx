import { createInstance } from "i18next"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { describe, expect, it } from "vitest"

import type { FinalResultsProjection } from "../../../../../../../../rust/protocol/bindings/FinalResultsProjection"
import gameDe from "../../../../../locales/de/game.json"
import { PyramidFinalResults } from "../PyramidFinalResults"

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
      <PyramidFinalResults projection={projection} heading="Pyramid Finale" />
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

describe("PyramidFinalResults", () => {
  it("localizes team names while sorting tied teams by raw team id", async () => {
    const markup = await renderResults({
      displayResults: [{ username: "Hidden player", points: 500, rank: 1 }],
      teamStandings: [
        { teamId: "yellow", points: 400, playerCount: 2 },
        { teamId: "green", points: 400, playerCount: 3 },
        { teamId: "red", points: 600, playerCount: 2 },
      ],
    })

    expect(markup).toContain("Fuchs")
    expect(markup.indexOf("Fuchs")).toBeLessThan(markup.indexOf("Wolf"))
    expect(markup.indexOf("Wolf")).toBeLessThan(markup.indexOf("Biber"))
    const rows = markup.split("<li ").slice(1)
    expect(rows[0]).toContain("bg-team-red")
    expect(rows[0]).toContain("sm:w-9/12")
    expect(rows[0]).toContain("mx-auto")
    expect(rows[0].split(">")[0]).toContain("bg-team-red")
    expect(rows[0]).toContain('alt=""')
    expect(rows[1]).toContain("bg-team-green")
    expect(rows[1]).toContain("sm:w-10/12")
    expect(rows[2]).toContain("bg-team-yellow")
    expect(rows[2]).toContain("sm:w-11/12")
    expect(rows[2]).toContain("Platz 2")
    expect(markup).toContain('<span class="sr-only">Platz 1</span>')
    expect(markup).toContain('<span class="sr-only">Punkte: 600</span>')
    expect(markup).not.toContain("Hidden player")
    expect(markup).toContain(gameDe.finalResults.pyramidRanking)
  })

  it.each(teamFallbackCases)(
    "uses ranked players when team standings are $label",
    async ({ teamStandings }) => {
      const markup = await renderResults({
        displayResults: [
          { username: "Zed", points: 300, rank: 2 },
          { username: "Ada", points: 300, rank: 2 },
          { username: "Winner", points: 500, rank: 1 },
        ],
        teamStandings,
      })

      expect(markup.indexOf("Winner")).toBeLessThan(markup.indexOf("Ada"))
      expect(markup.indexOf("Ada")).toBeLessThan(markup.indexOf("Zed"))
      expect(markup).not.toContain(gameDe.finalResults.pyramidRanking)
    },
  )

  it("renders an empty semantic ordered list without inventing contestants", async () => {
    const markup = await renderResults({
      displayResults: [],
      teamStandings: [],
    })

    expect(markup).toContain("Pyramid Finale")
    expect(markup).toMatch(/<section[^>]*aria-labelledby=/)
    expect(markup).toMatch(/<ol[^>]*aria-live="polite"/)
    expect(markup.match(/aria-live="polite"/g)).toHaveLength(1)
    expect(markup.match(/<li/g) ?? []).toHaveLength(0)
  })
})
