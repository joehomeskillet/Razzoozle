import { describe, expect, it, vi } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import { MatchingDisplay } from "../MatchingDisplay"

// Mock translations and animation hooks
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => {
      const translations: Record<string, string> = {
        "game:matching.correctMatches": "Correct Matches",
      }
      return translations[key] || key
    },
  }),
}))

vi.mock("@razzoozle/web/features/game/animation/presets", () => ({
  useReveal: () => ({
    item: () => ({}),
    container: () => ({}),
    spring: {},
    reduced: false,
  }),
}))

describe("MatchingDisplay", () => {
  it("renders nothing when correctMatches is empty", () => {
    const html = renderToStaticMarkup(<MatchingDisplay correctMatches={[]} />)
    expect(html).toBe("")
  })

  it("renders nothing when correctMatches is undefined", () => {
    const html = renderToStaticMarkup(<MatchingDisplay correctMatches={undefined} />)
    expect(html).toBe("")
  })

  it("renders correct matches as chips", () => {
    const matches = ["Paris", "London", "Berlin"]
    const html = renderToStaticMarkup(
      <MatchingDisplay correctMatches={matches} />
    )

    expect(html).toContain("Correct Matches")
    expect(html).toContain("Paris")
    expect(html).toContain("London")
    expect(html).toContain("Berlin")
    expect(html).toContain("bg-[var(--state-correct)]")
  })

  it("includes proper CSS classes for styling", () => {
    const html = renderToStaticMarkup(
      <MatchingDisplay correctMatches={["Match1"]} />
    )

    expect(html).toContain("text-center")
    expect(html).toContain("shadow-[var(--shadow-flat)]")
    expect(html).toContain("rounded-[var(--radius-theme)]")
    expect(html).toContain("min-h-11")
  })

  it("renders left → right pairs from correctAnswer when the count matches", () => {
    const html = renderToStaticMarkup(
      <MatchingDisplay
        correctMatches={["Welpe", "Fohlen", "Küken"]}
        correctAnswer="Hund → Welpe · Pferd → Fohlen · Huhn → Küken"
      />,
    )

    expect(html).toContain("Correct Matches")
    expect(html).toContain("Hund → Welpe")
    expect(html).toContain("Pferd → Fohlen")
    expect(html).toContain("Huhn → Küken")
    expect(html).not.toContain(">Welpe<")
    expect(html).not.toContain(">Fohlen<")
    expect(html).not.toContain(">Küken<")
  })

  it("keeps a long unbreakable label inside the chip", () => {
    const pair = `${"Donaudampfschifffahrt".repeat(6)} → Schiff`
    const html = renderToStaticMarkup(
      <MatchingDisplay correctMatches={["Schiff"]} correctAnswer={pair} />,
    )
    const chip = html.slice(html.lastIndexOf("<span"), html.indexOf(pair))

    expect(chip).toContain("max-w-full")
    expect(chip).toContain("wrap-anywhere")
  })

  it("renders both pairs when a label contains the legacy pair separator", () => {
    const html = renderToStaticMarkup(
      <MatchingDisplay
        correctMatches={["Schweiz", "Italien · Europa"]}
        correctAnswer="Genf · Schweiz → Schweiz · Rom → Italien · Europa"
        correctMatchPairs={[
          ["Genf · Schweiz", "Schweiz"],
          ["Rom", "Italien · Europa"],
        ]}
      />,
    )

    expect(html).toContain(">Genf · Schweiz → Schweiz<")
    expect(html).toContain(">Rom → Italien · Europa<")
  })

  it("falls back to correctMatches for ambiguous legacy payloads", () => {
    const html = renderToStaticMarkup(
      <MatchingDisplay
        correctMatches={["Welpe · klein", "Fohlen"]}
        correctAnswer="Hund → Welpe · klein · Pferd → Fohlen"
      />,
    )

    expect(html).toContain("Welpe · klein")
    expect(html).toContain(">Fohlen<")
    expect(html).not.toContain("Hund → Welpe")
    expect(html).not.toContain("Pferd → Fohlen")
    expect(html).not.toContain(">klein<")
  })
})
