import { EVENTS } from "@razzoozle/common/constants"
import { createElement, type ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { PyramidConfidenceSelector } from "../PyramidConfidenceSelector"

const { emitMock } = vi.hoisted(() => ({ emitMock: vi.fn() }))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { level?: string }) =>
      opts?.level ? `${key}:${opts.level}` : key,
  }),
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useSocket: () => ({ socket: { emit: emitMock } }),
}))

vi.mock("@razzoozle/web/features/game/stores/player", () => ({
  usePlayerStore: (sel: (_s: { gameId: string }) => unknown) =>
    sel({ gameId: "game-1" }),
}))

vi.mock("@razzoozle/web/components/Button", () => ({
  default: ({
    children,
    ...props
  }: {
    children?: ReactNode
  } & Record<string, unknown>) => createElement("button", props, children),
}))

describe("PyramidConfidenceSelector (WP conf-1)", () => {
  beforeEach(() => {
    emitMock.mockReset()
  })

  it("renders three confidence levels", () => {
    const html = renderToStaticMarkup(
      createElement(PyramidConfidenceSelector, { gameId: "game-1" }),
    )
    expect(html).toContain('data-testid="pyramid-confidence-selector"')
    expect(html).toContain('data-testid="pyramid-confidence-high"')
    expect(html).toContain('data-testid="pyramid-confidence-medium"')
    expect(html).toContain('data-testid="pyramid-confidence-low"')
    expect(html).toContain('data-testid="pyramid-confidence-submit"')
    // Pin the wire event name still exists for emit paths.
    expect(EVENTS.PLAYER.SELECT_CONFIDENCE).toBe("player:selectConfidence")
  })

  it("does not emit on mount alone (vote requires select+submit+token)", () => {
    renderToStaticMarkup(
      createElement(PyramidConfidenceSelector, { gameId: "game-1" }),
    )
    expect(emitMock).not.toHaveBeenCalled()
  })
})
