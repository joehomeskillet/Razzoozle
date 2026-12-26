import { describe, expect, it, vi } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import { WordCloudDisplay } from "./WordCloudDisplay"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: { defaultValue?: string; text?: string; count?: number }) => {
      let str = options?.defaultValue ?? key
      if (options?.text) str = str.replace("{{text}}", options.text)
      if (options?.count !== undefined) str = str.replace("{{count}}", String(options.count))
      return str
    },
  }),
}))

describe("WordCloudDisplay Component (Issue #467 / SDD #467)", () => {
  const sampleWords = [
    { text: "Antigravity", count: 12 },
    { text: "Razzoozle", count: 8 },
    { text: "Kahoot", count: 5 },
  ]

  it("renders empty state hint when words array is empty", () => {
    const html = renderToStaticMarkup(<WordCloudDisplay words={[]} />)
    expect(html).toContain("Warten auf Antworten der Spieler...")
    expect(html).toContain('data-testid="word-cloud-empty"')
  })

  it("stacks the form on small screens and submits it from the action row", () => {
    const html = renderToStaticMarkup(
      <WordCloudDisplay words={[]} onSubmitWord={vi.fn()} />,
    )

    expect(html).toMatch(/<form[^>]*class="[^"]*\bflex-col\b[^"]*\bsm:flex-row\b/)
    expect(html).toMatch(/<input[^>]*class="[^"]*\bw-full\b/)
    const formId = /<form id="([^"]+)"/.exec(html)?.[1]
    expect(formId).toBeDefined()
    expect(html).toContain(`<button type="submit" form="${formId}"`)
  })

  it("renders all word items with counts", () => {
    const html = renderToStaticMarkup(<WordCloudDisplay words={sampleWords} />)
    expect(html).toContain("Antigravity")
    expect(html).toContain("(12)")
    expect(html).toContain("Razzoozle")
    expect(html).toContain("(8)")
    expect(html).toContain("Kahoot")
    expect(html).toContain("(5)")
  })

  it("applies dynamic font sizes scaling with count ratio", () => {
    const html = renderToStaticMarkup(<WordCloudDisplay words={sampleWords} />)
    // Max count is 12 (ratio 1.0), capped at 2.50rem on large screens.
    expect(html).toContain(", 2.50rem)")
    expect(html).toContain(", 2.00rem)")
  })

  it("supports testIdPrefix prop for solo/display contexts", () => {
    const html = renderToStaticMarkup(
      <WordCloudDisplay words={sampleWords} testIdPrefix="kiosk-" />
    )
    expect(html).toContain('data-testid="kiosk-word-cloud-container"')
    expect(html).toContain('data-testid="kiosk-word-cloud-item-Antigravity"')
  })

  it("limits rendering to maxWords prop ceiling", () => {
    const html = renderToStaticMarkup(
      <WordCloudDisplay words={sampleWords} maxWords={2} />
    )
    expect(html).toContain("Antigravity")
    expect(html).toContain("Razzoozle")
    expect(html).not.toContain("Kahoot")
  })

  it("scales down long words and wraps long ideas without rounded-full clipping", () => {
    const longWord = "Rechtsschutzversicherungsgesellschaften"
    const longIdea =
      "Wir könnten in der Klasse mehr Gruppenarbeit machen und am Ende gemeinsam darüber sprechen!"
    const html = renderToStaticMarkup(
      <WordCloudDisplay
        words={[
          { text: longWord, count: 1 },
          { text: longIdea, count: 1 },
        ]}
      />,
    )

    const longWordItem = new RegExp(
      `<span[^>]*data-testid="word-cloud-item-${longWord}"[^>]*>`,
    ).exec(html)?.[0]
    expect(longWordItem).toBeDefined()
    const sizeMatch = /font-size:clamp\([^;]+, ([\d.]+)rem\)/.exec(longWordItem!)
    expect(sizeMatch).toBeTruthy()
    expect(Number(sizeMatch![1])).toBeLessThanOrEqual(1.25)
    expect(longWordItem).toContain("max-w-full")
    expect(longWordItem).toContain("rounded-theme")
    expect(longWordItem).not.toContain("rounded-full")
    expect(html).toContain("wrap-anywhere")
  })

  it("exports WordCloudDisplay function component", () => {
    expect(typeof WordCloudDisplay).toBe("function")
  })
})
