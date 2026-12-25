import { createInstance } from "i18next"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { describe, expect, it } from "vitest"

import type { FinalResultsProjection } from "../../../../../../../../rust/protocol/bindings/FinalResultsProjection"
import gameDe from "../../../../../locales/de/game.json"
import { DeepSeaFinalResults } from "../DeepSeaFinalResults"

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
      <DeepSeaFinalResults projection={projection} heading="Deep Sea Finale" />
    </I18nextProvider>,
  )
}

describe("DeepSeaFinalResults", () => {
  it("sorts players by rank and name without a points tiebreaker", async () => {
    const markup = await renderResults({
      displayResults: [
        { username: "Zeta", points: 900, rank: 1 },
        { username: "Beta", points: 80, rank: 2 },
        { username: "Alpha", points: 10, rank: 1 },
      ],
      teamStandings: [{ teamId: "Wrong team", points: 999, playerCount: 9 }],
    })

    expect(markup.indexOf("Alpha")).toBeLessThan(markup.indexOf("Zeta"))
    expect(markup.indexOf("Zeta")).toBeLessThan(markup.indexOf("Beta"))
    expect(markup).not.toContain("Wrong team")
  })

  it("exposes localized rank and points semantics with the full name", async () => {
    const fullName = "A Very Long Contestant Name That Must Stay Accessible"
    const markup = await renderResults({
      displayResults: [{ username: fullName, points: 75, rank: 1 }],
    })

    const nameTagStart = markup.indexOf(`<span title="${fullName}"`)
    const nameTag = markup.slice(
      nameTagStart,
      markup.indexOf(">", nameTagStart) + 1,
    )

    expect(nameTagStart).toBeGreaterThanOrEqual(0)
    expect(nameTag).not.toContain("aria-hidden")
    expect(markup).toContain('<span class="sr-only">Platz 1</span>')
    expect(markup).toContain('<span class="sr-only">Punkte: 75</span>')
    expect(markup).toMatch(/<ol[^>]*aria-live="polite"/)
    expect(markup.match(/aria-live="polite"/g)).toHaveLength(1)
    expect(markup.match(/<li/g)).toHaveLength(1)
  })

  it("renders a stable empty ordered list", async () => {
    const markup = await renderResults({ displayResults: [] })

    expect(markup).toMatch(/<section[^>]*aria-labelledby=/)
    expect(markup).toMatch(/<ol[^>]*aria-live="polite"/)
    expect(markup.match(/<li/g) ?? []).toHaveLength(0)
  })

  it("flows column-first for 4+ players and highlights top 3 with tier borders", async () => {
    const markup = await renderResults({
      displayResults: [
        { username: "One", points: 400, rank: 1 },
        { username: "Two", points: 300, rank: 2 },
        { username: "Three", points: 200, rank: 3 },
        { username: "Four", points: 100, rank: 4 },
      ],
    })

    expect(markup).toContain("lg:grid-flow-col")
    expect(markup).toContain("grid-template-rows:repeat(2, auto)")
    const rows = markup.split("<li ").slice(1)
    expect(rows[0]).toContain("border-l-8 border-l-tier-gold")
    expect(rows[1]).toContain("border-l-8 border-l-tier-silver")
    expect(rows[2]).toContain("border-l-8 border-l-tier-bronze")
    expect(rows[3]).not.toContain("border-l-8")
  })
})
