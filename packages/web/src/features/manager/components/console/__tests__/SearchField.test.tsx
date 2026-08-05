// SearchField — the ONE manager search input (leading glyph + shared Input).
//
// LIMITATION: @testing-library/react is NOT a dep and packages/web's vitest
// env is `node` (no jsdom) — pinned via renderToStaticMarkup like
// ActionFooter.primitives.test.tsx / RowSelectionControl.test.tsx.

import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { SearchField } from "../SearchField"

const render = (node: React.ReactNode) => renderToStaticMarkup(node)

describe("SearchField (Console)", () => {
  it("renders a labelled input wired to the given id", () => {
    const html = render(
      <SearchField
        id="test-search"
        value=""
        onChange={() => {}}
        placeholder="Nach Thema suchen …"
      />,
    )
    expect(html).toContain('id="test-search"')
    expect(html).toContain('for="test-search"')
    // sr-only label falls back to the placeholder text
    expect(html.match(/Nach Thema suchen …/g)?.length).toBe(2)
  })

  it("prefers an explicit label and keeps the leading search glyph decorative", () => {
    const html = render(
      <SearchField
        id="labelled-search"
        value=""
        onChange={() => {}}
        placeholder="Suchen …"
        label="Quiz suchen"
      />,
    )
    expect(html).toContain("Quiz suchen")
    expect(html).toContain('aria-hidden="true"')
    // icon clearance so text never overlaps the glyph
    expect(html).toContain("pl-10")
  })
})
