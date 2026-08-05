import { describe, expect, it } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import CreamBackdrop from "./CreamBackdrop"

describe("CreamBackdrop", () => {
  it("defaults to academy motif (icons + blobs, no brand testid)", () => {
    const html = renderToStaticMarkup(<CreamBackdrop />)
    expect(html).toContain("cb-blob")
    expect(html).not.toContain('data-testid="cream-backdrop-brand"')
  })

  it('motif="brand" renders brand bubbles/sparkles without academy icons/blobs', () => {
    const html = renderToStaticMarkup(<CreamBackdrop motif="brand" />)
    expect(html).toContain('data-testid="cream-backdrop-brand"')
    expect(html).toContain("cb-brand-bubble")
    expect(html).toContain("cb-brand-sparkle")
    expect(html).not.toContain("cb-ico")
    expect(html).not.toContain("cb-blob")
  })
})
