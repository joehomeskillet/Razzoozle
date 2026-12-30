// Unit tests for CountdownDisplay (experience kit HUD primitive, WP #908).
//
// Pure TSX — no jsdom (vitest `node` env), renderToStaticMarkup only.
// Critical coverage: 0s renders as "0"; NaN/undefined/negative never leak.

import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import { CountdownDisplay } from "../CountdownDisplay"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: { defaultValue?: string }) =>
      options?.defaultValue ?? key,
  }),
}))

describe("CountdownDisplay (HUD primitive)", () => {
  it.each([10, 5, 1, 0])("%is renders the number as text", (seconds) => {
    const html = renderToStaticMarkup(<CountdownDisplay seconds={seconds} />)
    expect(html).toContain(`>${seconds} s<`)
  })

  it("0s renders literally as 0 (not empty, not NaN)", () => {
    const html = renderToStaticMarkup(<CountdownDisplay seconds={0} />)
    expect(html).toContain(">0 s<")
    expect(html).not.toContain("NaN")
    expect(html).not.toContain("undefined")
  })

  it("NaN clamps to 0", () => {
    const html = renderToStaticMarkup(<CountdownDisplay seconds={Number.NaN} />)
    expect(html).toContain(">0 s<")
    expect(html).not.toContain("NaN")
  })

  it("undefined (runtime) clamps to 0", () => {
    const html = renderToStaticMarkup(
      <CountdownDisplay seconds={undefined as unknown as number} />,
    )
    expect(html).toContain(">0 s<")
    expect(html).not.toContain("undefined")
  })

  it("negative values clamp to 0", () => {
    const html = renderToStaticMarkup(<CountdownDisplay seconds={-7} />)
    expect(html).toContain(">0 s<")
  })

  it("fractional seconds floor to whole seconds", () => {
    const html = renderToStaticMarkup(<CountdownDisplay seconds={4.9} />)
    expect(html).toContain(">4 s<")
  })

  it("exposes role=timer with a localized aria-label", () => {
    const html = renderToStaticMarkup(<CountdownDisplay seconds={10} />)
    expect(html).toContain('role="timer"')
    expect(html).toContain('aria-label="game:timer.remaining"')
  })

  it("prefers an explicit label prop", () => {
    const html = renderToStaticMarkup(
      <CountdownDisplay seconds={10} label="Sek." />,
    )
    expect(html).toContain("Sek.")
  })

  it("uses the shared bar and shows the urgency cue at five seconds", () => {
    const html = renderToStaticMarkup(<CountdownDisplay seconds={5} total={20} />)
    expect(html).toContain('data-testid="time-bar-track"')
    expect(html).toContain("scaleX(0.75)")
    expect(html).toContain("font-extrabold text-timer-urgent")
  })
})
