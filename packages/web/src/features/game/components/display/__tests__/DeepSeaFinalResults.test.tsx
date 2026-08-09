import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import type { FinalResultsProjection } from "../../../../../../../../rust/protocol/bindings/FinalResultsProjection"
import { DeepSeaFinalResults } from "../DeepSeaFinalResults"

const renderResults = (projection: FinalResultsProjection) =>
  renderToStaticMarkup(
    <DeepSeaFinalResults projection={projection} heading="Deep Sea Finale" />,
  )

describe("DeepSeaFinalResults", () => {
  it("sorts players by rank and name while ignoring team standings", () => {
    const markup = renderResults({
      displayResults: [
        { username: "Zeta", points: 90, rank: 1 },
        { username: "Beta", points: 80, rank: 2 },
        { username: "Alpha", points: 90, rank: 1 },
      ],
      teamStandings: [{ teamId: "Wrong team", points: 999, playerCount: 9 }],
    })

    expect(markup.indexOf("Alpha")).toBeLessThan(markup.indexOf("Zeta"))
    expect(markup.indexOf("Zeta")).toBeLessThan(markup.indexOf("Beta"))
    expect(markup).not.toContain("Wrong team")
  })

  it("keeps the full contestant name in the accessible row name", () => {
    const fullName = "A Very Long Contestant Name That Must Stay Accessible"
    const markup = renderResults({
      displayResults: [{ username: fullName, points: 75, rank: 1 }],
    })

    const nameTagStart = markup.indexOf(`<span title="${fullName}"`)
    const nameTag = markup.slice(
      nameTagStart,
      markup.indexOf(">", nameTagStart) + 1,
    )

    expect(nameTagStart).toBeGreaterThanOrEqual(0)
    expect(nameTag).not.toContain("aria-hidden")
    expect(markup).not.toContain("aria-label=")
    expect(markup).toMatch(/<ol[^>]*aria-live="polite"/)
    expect(markup.match(/aria-live="polite"/g)).toHaveLength(1)
    expect(markup.match(/<li/g)).toHaveLength(1)
  })

  it("renders a stable empty ordered list", () => {
    const markup = renderResults({ displayResults: [] })

    expect(markup).toMatch(/<section[^>]*aria-labelledby=/)
    expect(markup).toMatch(/<ol[^>]*aria-live="polite"/)
    expect(markup.match(/<li/g) ?? []).toHaveLength(0)
  })
})
