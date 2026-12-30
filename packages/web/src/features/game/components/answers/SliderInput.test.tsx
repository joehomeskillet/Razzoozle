import { describe, expect, it, vi } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import SliderInput from "./SliderInput"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ i18n: { language: "de" } }),
}))

describe("SliderInput on the stage", () => {
  const defaultProps = {
    min: 0,
    max: 100,
    unit: "kg",
  }

  it("localizes the stage scale without changing its marks", () => {
    const html = renderToStaticMarkup(<SliderInput {...defaultProps} min={10_000.5} max={30_000.5} />)
    expect(html).toContain("10’000,5 kg")
    expect(html).toContain(">20’000,5<")
    expect(html).toContain("30’000,5 kg")
    expect(html).toContain('data-mark="20000.5"')
  })

  it("renders the actual midpoint as its own label", () => {
    const html = renderToStaticMarkup(<SliderInput {...defaultProps} />)
    expect(html).toMatch(/<span\b[^>]*>50<\/span>/)
  })
})
