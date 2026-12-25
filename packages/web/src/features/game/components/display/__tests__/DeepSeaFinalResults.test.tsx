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

  it("reads from the top left and keeps an overflowing list scrollable", async () => {
    const markup = await renderResults({
      displayResults: [{ username: "Ada", points: 75, rank: 1 }],
    })
    const list = /<ol[^>]*class="([^"]*)"/.exec(markup)![1]!.split(" ")

    expect(list.filter((name) => name.includes("reverse"))).toEqual([])
    // Plain centring cuts off the first row as soon as the list overflows.
    expect(list).toContain("content-center-safe")
    expect(list).not.toContain("content-center")
  })

  it("switches to smaller cards and more columns for a whole class", async () => {
    const classesFor = async (count: number) => {
      const markup = await renderResults({
        displayResults: Array.from({ length: count }, (_, index) => ({
          username: `Kind ${index + 1}`,
          points: 1000 - index,
          rank: index + 1,
        })),
      })
      expect(markup.match(/<li/g)).toHaveLength(count)
      return {
        list: /<ol[^>]*class="([^"]*)"/.exec(markup)![1]!.split(" "),
        card: /<li[^>]*class="([^"]*)"/.exec(markup)![1]!.split(" "),
      }
    }
    const small = await classesFor(20)
    const large = await classesFor(30)

    expect(small.list).toContain("max-w-5xl")
    expect(small.card).toContain("py-3")
    expect(large.list).toContain("max-w-7xl")
    expect(large.card).toContain("py-2")
  })

  it("renders a stable empty ordered list", async () => {
    const markup = await renderResults({ displayResults: [] })

    expect(markup).toMatch(/<section[^>]*aria-labelledby=/)
    expect(markup).toMatch(/<ol[^>]*aria-live="polite"/)
    expect(markup.match(/<li/g) ?? []).toHaveLength(0)
  })
})
