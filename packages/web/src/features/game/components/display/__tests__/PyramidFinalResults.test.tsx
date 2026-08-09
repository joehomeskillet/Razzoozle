import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import type { FinalResultsProjection } from "../../../../../../../../rust/protocol/bindings/FinalResultsProjection"
import { PyramidFinalResults } from "../PyramidFinalResults"

const renderResults = (projection: FinalResultsProjection) =>
  renderToStaticMarkup(
    <PyramidFinalResults projection={projection} heading="Pyramid Finale" />,
  )

const teamFallbackCases: Array<{
  label: string
  teamStandings: FinalResultsProjection["teamStandings"]
}> = [
  { label: "missing", teamStandings: undefined },
  { label: "empty", teamStandings: [] },
]

describe("PyramidFinalResults", () => {
  it("prefers team standings and orders tied teams deterministically", () => {
    const markup = renderResults({
      displayResults: [{ username: "Hidden player", points: 500, rank: 1 }],
      teamStandings: [
        { teamId: "Sun", points: 400, playerCount: 2 },
        { teamId: "Moon", points: 400, playerCount: 3 },
        { teamId: "Jade", points: 600, playerCount: 2 },
      ],
    })

    expect(markup.indexOf("Jade")).toBeLessThan(markup.indexOf("Moon"))
    expect(markup.indexOf("Moon")).toBeLessThan(markup.indexOf("Sun"))
    expect(markup).not.toContain("Hidden player")
  })

  it.each(teamFallbackCases)(
    "uses ranked players when team standings are $label",
    ({ teamStandings }) => {
      const markup = renderResults({
        displayResults: [
          { username: "Zed", points: 300, rank: 2 },
          { username: "Ada", points: 300, rank: 2 },
          { username: "Winner", points: 500, rank: 1 },
        ],
        teamStandings,
      })

      expect(markup.indexOf("Winner")).toBeLessThan(markup.indexOf("Ada"))
      expect(markup.indexOf("Ada")).toBeLessThan(markup.indexOf("Zed"))
    },
  )

  it("renders an empty semantic ordered list without inventing contestants", () => {
    const markup = renderResults({ displayResults: [], teamStandings: [] })

    expect(markup).toContain("Pyramid Finale")
    expect(markup).toMatch(/<section[^>]*aria-labelledby=/)
    expect(markup).toMatch(/<ol[^>]*aria-live="polite"/)
    expect(markup.match(/aria-live="polite"/g)).toHaveLength(1)
    expect(markup).not.toContain("aria-label=")
    expect(markup.match(/<li/g) ?? []).toHaveLength(0)
  })
})
