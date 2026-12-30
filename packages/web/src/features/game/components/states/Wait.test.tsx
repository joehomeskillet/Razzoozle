import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}))

import Wait from "./Wait"

describe("Wait", () => {
  it("moves nothing but the CSS spinner", () => {
    const html = renderToStaticMarkup(
      <Wait data={{ text: "game:waitingForAnswers" }} />,
    )

    expect(html).toContain("animate-loader")
    // SMIL repaints every frame and ignores prefers-reduced-motion.
    expect(html).not.toContain("<animate")
    expect(html).not.toContain("will-change")
  })

  it("shows no done row between questions", () => {
    const html = renderToStaticMarkup(
      <Wait data={{ text: "game:waitingForAnswers" }} />,
    )

    expect(html).not.toContain('data-testid="answer-actions"')
  })
})
