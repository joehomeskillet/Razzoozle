import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import type { FinalResultsProjection } from "../../../../../../../../rust/protocol/bindings/FinalResultsProjection"
import { FlowerBattleFinalResults } from "../FlowerBattleFinalResults"

const renderResults = (projection: FinalResultsProjection) =>
  renderToStaticMarkup(
    <FlowerBattleFinalResults
      projection={projection}
      heading="Flower Battle Finale"
    />,
  )

const teamFallbackCases: Array<{
  label: string
  teamStandings: FinalResultsProjection["teamStandings"]
}> = [
  { label: "missing", teamStandings: undefined },
  { label: "empty", teamStandings: [] },
]

describe("FlowerBattleFinalResults", () => {
  it("sorts teams by points descending and team id for deterministic ties", () => {
    const markup = renderResults({
      displayResults: [{ username: "Player fallback", points: 999, rank: 1 }],
      teamStandings: [
        { teamId: "Zinnia", points: 80, playerCount: 2 },
        { teamId: "Aster", points: 80, playerCount: 2 },
        { teamId: "Bloom", points: 120, playerCount: 3 },
      ],
    })

    expect(markup.indexOf("Bloom")).toBeLessThan(markup.indexOf("Aster"))
    expect(markup.indexOf("Aster")).toBeLessThan(markup.indexOf("Zinnia"))
    expect(markup).not.toContain("Player fallback")
  })

  it.each(teamFallbackCases)(
    "falls back to ranked players when team standings are $label",
    ({ teamStandings }) => {
      const markup = renderResults({
        displayResults: [
          { username: "Second", points: 70, rank: 2 },
          { username: "First", points: 90, rank: 1 },
        ],
        teamStandings,
      })

      expect(markup.indexOf("First")).toBeLessThan(markup.indexOf("Second"))
    },
  )

  it("keeps one labelled polite ordered-list region when results are empty", () => {
    const markup = renderResults({ displayResults: [] })
    const headingId = markup.match(/<h2 id="([^"]+)"/)?.[1]

    expect(headingId).toBeDefined()
    expect(markup).toContain(`<section aria-labelledby="${headingId}"`)
    expect(markup).toMatch(/<ol[^>]*aria-live="polite"/)
    expect(markup.match(/aria-live="polite"/g)).toHaveLength(1)
    expect(markup).not.toContain("aria-label=")
    expect(markup.match(/<li/g) ?? []).toHaveLength(0)
  })
})
