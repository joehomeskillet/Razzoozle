import { describe, expect, it, vi } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import SliderInput from "./SliderInput"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    i18n: { language: "de" },
    t: (key: string, options?: { defaultValue?: string }) => {
      if (key === "game:slider.submitted") return "Submitted"
      if (key === "game:slider.submit") return "Submit Answer"
      return options?.defaultValue ?? key
    },
  }),
}))

describe("SliderInput Characterization & Parity Tests", () => {
  const defaultProps = {
    value: 50,
    onChange: vi.fn(),
    onSubmit: vi.fn(),
    disabled: false,
    submitted: false,
    sending: false,
    min: 0,
    max: 100,
    step: 1,
    unit: "kg",
  }

  it("renders native range input with value, min, max, and step", () => {
    const html = renderToStaticMarkup(<SliderInput {...defaultProps} />)
    expect(html).toContain('type="range"')
    expect(html).toContain('min="0"')
    expect(html).toContain('max="100"')
    expect(html).toContain('step="1"')
    expect(html).toContain('value="50"')
  })

  it("renders value display with current value and unit label", () => {
    const html = renderToStaticMarkup(<SliderInput {...defaultProps} />)
    expect(html).toContain("50")
    expect(html).toContain("kg")
  })

  it("groups the scale and spoken value without changing the range input", () => {
    const html = renderToStaticMarkup(<SliderInput {...defaultProps} max={1_000_000} value={12840} />)
    expect(html).toContain("1’000’000 kg")
    expect(html).toContain(">500’000<")
    expect(html).toContain('aria-valuetext="12’840 kg"')
    expect(html).toContain('value="12840"')
    expect(html).toContain('max="1000000"')
  })

  it("characterizes RED failure: missing data-testid='slider-value-display'", () => {
    const html = renderToStaticMarkup(<SliderInput {...defaultProps} />)
    expect(html).toContain('data-testid="slider-value-display"')
  })

  it("characterizes RED failure: missing aria-valuemin, aria-valuemax, and aria-valuenow", () => {
    const html = renderToStaticMarkup(<SliderInput {...defaultProps} />)
    expect(html).toContain('aria-valuemin="0"')
    expect(html).toContain('aria-valuemax="100"')
    expect(html).toContain('aria-valuenow="50"')
  })

  it("renders the actual midpoint as its own label", () => {
    const html = renderToStaticMarkup(<SliderInput {...defaultProps} />)
    expect(html).toMatch(/<span\b[^>]*>50<\/span>/)
  })

  it("renders disabled state on input and submit button", () => {
    const html = renderToStaticMarkup(<SliderInput {...defaultProps} disabled={true} />)
    expect(html).toContain("disabled")
  })

  it("omits aria-live from the visual value display so native range input is not duplicated", () => {
    const html = renderToStaticMarkup(<SliderInput {...defaultProps} />)
    expect(html).toContain('data-testid="slider-value-display"')
    expect(html).not.toContain('aria-live="polite"')
  })
})
