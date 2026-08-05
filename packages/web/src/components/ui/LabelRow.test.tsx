import { renderToStaticMarkup } from "react-dom/server"
import { Gauge } from "lucide-react"
import { describe, expect, it, vi } from "vitest"

import LabelRow from "./LabelRow"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

describe("LabelRow — optional icon (star-brand.md Dialog-Muster)", () => {
  it("renders the icon before the label text when given", () => {
    const html = renderToStaticMarkup(
      <LabelRow label="Wertung" icon={Gauge}>
        <input />
      </LabelRow>,
    )

    expect(html).toContain("lucide-gauge")
    const iconIndex = html.indexOf("lucide-gauge")
    const labelIndex = html.indexOf("Wertung")
    expect(iconIndex).toBeGreaterThan(-1)
    expect(labelIndex).toBeGreaterThan(iconIndex)
  })

  it("renders no icon markup when omitted", () => {
    const html = renderToStaticMarkup(
      <LabelRow label="Wertung">
        <input />
      </LabelRow>,
    )

    expect(html).not.toContain("lucide-gauge")
  })
})
