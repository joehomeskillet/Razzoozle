import { describe, expect, it } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import ChoiceGrid from "./ChoiceGrid"
describe("ChoiceGrid on the stage", () => {
  it("passes colorIndex and renders each tile's ShapeIcon SVG on the stage", () => {
    const html = renderToStaticMarkup(
      <ChoiceGrid
        answers={["Alpha", "Beta", "Gamma", "Delta"]}
      />,
    )

    expect(html.match(/<svg\b/g)?.length).toBe(4)
    expect(html).toContain('<polygon points="12,3 22,21 2,21"')
    expect(html).toContain('<polygon points="12,2 22,12 12,22 2,12"')
    expect(html).toContain('<circle cx="12" cy="12" r="10"')
    expect(html).toContain('<rect x="3" y="3" width="18" height="18" rx="1.5"')
    expect(html).toContain("bg-answer-1 text-answer-text")
    expect(html).toContain("bg-answer-2 text-answer-text")
    expect(html).toContain("bg-answer-3 text-answer-text")
    expect(html).toContain("bg-answer-4 text-answer-text")
    expect(html).toContain("border-ink")
  })
})
