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

  it("keeps the phone dosage still", () => {
    const html = renderToStaticMarkup(<CreamBackdrop motif="brand" brandDensity="phone" />)
    expect(html.match(/<svg/g)).toHaveLength(4)
    expect(html).not.toContain("cb-brand-")
    expect(html).not.toContain("animation-delay")
  })

  it("fills the presenter stage with two eyes and nothing else", () => {
    const html = renderToStaticMarkup(<CreamBackdrop motif="brand" brandDensity="stage" />)
    expect(html.match(/class="cb-iris"/g)).toHaveLength(2)
    expect(html).not.toContain("cb-brand-")
    expect(html).not.toContain("<svg")
  })

  it("starts every element of the entry pages inside its loop", () => {
    const html = renderToStaticMarkup(<CreamBackdrop motif="brand" />)
    const delays = [...html.matchAll(/animation-delay:([^;"]+)/g)].map((m) => parseFloat(m[1]))
    expect(delays.length).toBeGreaterThan(5)
    expect(Math.max(...delays)).toBeLessThanOrEqual(0)
  })
})
