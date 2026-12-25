import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { FinalStandings } from "../FinalStandings"

const rows = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    username: `Kind ${index + 1}`,
    points: 100 - index,
    rank: index + 1,
  }))

describe("FinalStandings (Display/Kiosk)", () => {
  it("renders every row, also for a whole class", () => {
    const html = renderToStaticMarkup(<FinalStandings rows={rows(25)} />)
    expect(html.match(/<li/g)).toHaveLength(25)
    expect(html).toContain("Kind 25")
  })

  it("switches to two columns once one column no longer fits", () => {
    expect(
      renderToStaticMarkup(<FinalStandings rows={rows(10)} />),
    ).not.toContain("md:grid-cols-2")
    expect(renderToStaticMarkup(<FinalStandings rows={rows(11)} />)).toContain(
      "md:grid-cols-2",
    )
  })
})
