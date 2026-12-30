import { DEFAULT_THEME, type Theme } from "@razzoozle/common/types/theme"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import { DesignPreview } from "./DesignPreview"
import { MAIN_TONES } from "./mainColor"

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const STAGE = 'viewBox="0 0 1366 176"'
const PHONE = 'viewBox="0 0 390 214"'
const render = (draft: Partial<Theme> = {}) =>
  renderToStaticMarkup(<DesignPreview draft={{ ...DEFAULT_THEME, ...draft }} playKey={0} />)

describe("DesignPreview", () => {
  it("shows the waiting room and joining, each with its picture", () => {
    const html = render()
    expect(html).toContain('data-scene="lobby"')
    expect(html).toContain('data-scene="start"')
    expect(html).toContain(STAGE)
    expect(html).toContain(PHONE)
    expect(html).toContain("manager:design.stage")
    expect(html).toContain("manager:design.phone")
  })

  it("shows the logo and the main colour of the draft on both", () => {
    const [, lake] = MAIN_TONES
    const html = render({ logo: "/theme/school.svg", colorPrimary: lake.hex })
    expect(html.match(/src="\/theme\/school\.svg"/g)).toHaveLength(2)
    expect(html).toContain(`--color-primary:${lake.hex}`)
  })

  it.each([
    ["managerGame", STAGE, PHONE],
    ["playerGame", PHONE, STAGE],
  ] as const)("leaves out only the landscape a stored design has switched off (%s)", (slot, hidden, visible) => {
    const { backgrounds } = DEFAULT_THEME
    const html = render({ backgrounds: {
      ...backgrounds,
      animated: { ...backgrounds.animated, [slot]: { ...backgrounds.animated[slot], type: "none" } },
    } })
    expect(html).not.toContain(hidden)
    expect(html).toContain(visible)
  })
})
