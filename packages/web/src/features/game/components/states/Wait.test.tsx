// The lobby's "done" row (GK-09). Its position on the name bar is measured in a
// real browser: src/__tests__/e2e/stageBounds.spec.ts.
import deGame from "@razzoozle/web/locales/de/game.json"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => (key === "game:avatar.done" ? deGame.avatar.done : key),
  }),
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useSocket: () => ({ socket: { emit: vi.fn() }, clientId: "client-0" }),
  useEvent: vi.fn(),
}))

import Wait from "./Wait"

describe("Wait", () => {
  it("ends the lobby with the sticky done row", () => {
    const html = renderToStaticMarkup(
      <Wait data={{ text: "game:waitingForPlayers", teamMode: true }} />,
    )

    const row = html.indexOf('data-testid="answer-actions"')
    expect(row).toBeGreaterThan(html.indexOf("game:waitingForPlayers"))
    expect(row).toBeGreaterThan(html.indexOf("game:teams.pick"))
    expect(html.slice(row)).toContain(deGame.avatar.done)
  })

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
