import gameDe from "@razzoozle/web/locales/de/game.json"
import { describe, expect, it, vi } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import { ConfidenceSelector } from "./ConfidenceSelector"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: { defaultValue?: string }) =>
      gameDe.confidence[key.replace("game:confidence.", "") as keyof typeof gameDe.confidence] ??
      options?.defaultValue ?? key,
  }),
}))

describe("ConfidenceSelector Component (Issue #469 / SDD #469)", () => {
  it("renders three choices without phone controls", () => {
    const html = renderToStaticMarkup(
      <ConfidenceSelector />
    )

    expect(html).not.toContain("<button")
    expect(html).toContain("100\u00a0% sicher")
    expect(html).toContain("Unsicher")
    expect(html).toContain("Geraten")
  })

  it("exports ConfidenceSelector function component", () => {
    expect(typeof ConfidenceSelector).toBe("function")
  })
})
