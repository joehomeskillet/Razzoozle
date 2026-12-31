import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { WorldStandings } from "../WorldStandings"

describe("WorldStandings (Display/Kiosk)", () => {
  it("keeps an unknown team readable without guessing an animal", () => {
    const html = renderToStaticMarkup(<WorldStandings title="Standings"
      rows={[{ teamId: "other", name: "Other", points: 42, rank: 1 }]} />)
    expect(html).toContain("Other")
    expect(html).toContain("bg-ink-subtle")
    expect(html).not.toContain("<img")
  })
})
