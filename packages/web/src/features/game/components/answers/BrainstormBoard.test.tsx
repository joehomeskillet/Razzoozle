import { describe, expect, it, vi } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import { BrainstormBoard } from "./BrainstormBoard"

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

describe("BrainstormBoard Component (Issue #468 / SDD #468)", () => {
  const sampleIdeas = [
    { id: "idea-1", text: "Better dark mode themes", authorName: "Alice", upvotes: 5 },
    { id: "idea-2", text: "More sound effects", authorName: "Bob", upvotes: 12 },
    { id: "idea-3", text: "Offline practice mode", authorName: "Charlie", upvotes: 2 },
  ]

  it("renders empty state placeholder when ideas array is empty", () => {
    const html = renderToStaticMarkup(<BrainstormBoard ideas={[]} />)
    expect(html).toContain("Noch keine Ideen eingereicht. Sei der Erste!")
    expect(html).toContain('data-testid="brainstorm-empty"')
  })

  it("renders sorted idea cards without dead upvote buttons", () => {
    const html = renderToStaticMarkup(<BrainstormBoard ideas={sampleIdeas} />)
    expect(html).toContain("More sound effects")
    expect(html).toContain("Better dark mode themes")
    expect(html).toContain("Offline practice mode")
    expect(html.indexOf("More sound effects")).toBeLessThan(
      html.indexOf("Better dark mode themes"),
    )
    expect(html).not.toContain("brainstorm-upvote-")
    expect(html).not.toContain("<button")
  })

  it("supports testIdPrefix prop for custom test isolation", () => {
    const html = renderToStaticMarkup(
      <BrainstormBoard ideas={sampleIdeas} testIdPrefix="kiosk-" />
    )
    expect(html).toContain('data-testid="kiosk-brainstorm-board"')
    expect(html).toContain('data-testid="kiosk-brainstorm-card-idea-1"')
  })

  it("constrains cards and wraps long unbroken ideas cleanly", () => {
    const longIdea = "Donaudampfschifffahrtsgesellschaftskapitaenswitwenversicherungsanstalt"
    const html = renderToStaticMarkup(
      <BrainstormBoard
        ideas={[{ id: "long-1", text: longIdea, upvotes: 1 }]}
      />,
    )
    const card =
      /data-testid="brainstorm-card-long-1"[^>]*>[\s\S]*?<\/p>/.exec(html)?.[0] ?? ""
    expect(html).toContain("min-w-0")
    expect(card).toContain("wrap-anywhere")
  })

  it("exports BrainstormBoard function component", () => {
    expect(typeof BrainstormBoard).toBe("function")
  })
})
