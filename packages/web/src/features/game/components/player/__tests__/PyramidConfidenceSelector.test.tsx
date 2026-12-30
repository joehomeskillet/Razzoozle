import { EVENTS } from "@razzoozle/common/constants"
import {
  createDomDocument,
  flushAct,
  type DomElement,
} from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { cleanup, click, find, render, setupDom } from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { createElement, type ReactNode } from "react"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { PyramidConfidenceSelector } from "../PyramidConfidenceSelector"

const { emitMock, ackEmit } = vi.hoisted(() => ({ emitMock: vi.fn(), ackEmit: vi.fn() }))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { level?: string }) =>
      opts?.level ? `${key}:${opts.level}` : key,
  }),
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useSocket: () => ({ socket: { connected: true, emit: emitMock, timeout: () => ({ emit: ackEmit }) } }),
}))

vi.mock("@razzoozle/web/features/game/stores/player", () => ({
  usePlayerStore: (sel: (_s: { gameId: string }) => unknown) =>
    sel({ gameId: "game-1" }),
}))

vi.mock("@razzoozle/web/components/Button", () => ({
  default: ({
    children,
    classNameContent: _classNameContent,
    ...props
  }: {
    children?: ReactNode
  } & Record<string, unknown>) => createElement("button", props, children),
}))

vi.mock("../../../phone/FitText", () => ({
  FitText: ({ text }: { text: string }) => createElement("span", null, text),
}))

function findByTestId(element: DomElement, testId: string): DomElement | undefined {
  if (element.getAttribute?.("data-testid") === testId) return element
  for (const child of (element.children ?? []) as DomElement[]) {
    const match = findByTestId(child, testId)
    if (match) return match
  }
  return undefined
}

describe("PyramidConfidenceSelector (WP conf-1)", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  beforeEach(() => {
    emitMock.mockReset()
    ackEmit.mockReset()
  })

  it("renders three confidence levels", () => {
    const html = renderToStaticMarkup(
      createElement(PyramidConfidenceSelector, { gameId: "game-1" }),
    )
    expect(html).toContain('data-testid="pyramid-confidence-selector"')
    // Same order as the sentence above the buttons.
    const order = [...html.matchAll(/role="radio"[^>]*data-testid="pyramid-confidence-(\w+)"/g)]
    expect(order.map(([, level]) => level)).toEqual(["low", "medium", "high"])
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

  it("ignores a tap on the newly opened confidence board for 300 ms", () => {
    vi.useFakeTimers({ toFake: ["performance"] })
    setupDom()
    const create = document.createElement.bind(document)
    const elements = vi.spyOn(document, "createElement").mockImplementation(tag =>
      Object.assign(create(tag), { contains: () => false }),
    )
    vi.stubGlobal("localStorage", { getItem: () => "test-player-token" })
    try {
      render(createElement(PyramidConfidenceSelector, { gameId: "game-1", board: true }))
      const vote = () => click(find(p => p["data-testid"] === "pyramid-confidence-high"))
      vi.advanceTimersByTime(299)
      vote()
      expect(ackEmit).not.toHaveBeenCalled()
      vi.advanceTimersByTime(1)
      vote()
      expect(ackEmit).toHaveBeenCalledExactlyOnceWith(
        EVENTS.PLAYER.SELECT_CONFIDENCE,
        { gameId: "game-1", confidence: "high", playerToken: "test-player-token" },
        expect.any(Function),
      )
    } finally {
      cleanup()
      elements.mockRestore()
      vi.useRealTimers()
    }
  })

  it("marks only the selected level, independent of the themeable accent", async () => {
    const document = createDomDocument()
    Object.assign(document, {
      createElementNS: (_namespace: string, tag: string) => document.createElement(tag),
      createTextNode: (text: string) => ({ nodeType: 3, nodeValue: text, parentNode: null }),
    })
    vi.stubGlobal("document", document)
    vi.stubGlobal("window", document.defaultView)
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
    const container = document.createElement("div")
    const root = createRoot(container as unknown as HTMLElement)
    await flushAct(() =>
      root.render(createElement(PyramidConfidenceSelector, { gameId: "game-1" })),
    )
    expect(findByTestId(container, "pyramid-confidence-medium-check")).toBeUndefined()

    const option = findByTestId(container, "pyramid-confidence-medium")!
    const propsKey = Object.keys(option).find((key) => key.startsWith("__reactProps$"))!
    const { onClick } = (option as unknown as Record<string, { onClick: () => void }>)[propsKey]!
    await flushAct(onClick)

    expect(option.getAttribute("aria-checked")).toBe("true")
    expect(findByTestId(option, "pyramid-confidence-medium-check")).toBeDefined()
    expect(option.getAttribute("class")).toContain("ring-game-fg")
    expect(option.getAttribute("class")).not.toContain("accent")
    expect(findByTestId(container, "pyramid-confidence-high-check")).toBeUndefined()

    const submit = findByTestId(container, "pyramid-confidence-submit")!
    const submitProps = Object.keys(submit).find((key) => key.startsWith("__reactProps$"))!
    const press = () => Reflect.get(submit, submitProps).onClick()
    vi.stubGlobal("localStorage", { getItem: () => null })
    await flushAct(press)
    expect(submit.getAttribute("disabled")).toBeNull()
    expect(ackEmit).not.toHaveBeenCalled()

    vi.stubGlobal("localStorage", { getItem: () => "test-player-token" })
    await flushAct(() => { press(); press() })
    expect(ackEmit).toHaveBeenCalledExactlyOnceWith(
      EVENTS.PLAYER.SELECT_CONFIDENCE,
      { gameId: "game-1", confidence: "medium", playerToken: "test-player-token" },
      expect.any(Function),
    )
    const submitText = () => (submit as unknown as HTMLElement).textContent
    expect(submitText()).toBe("game:sending")
    await flushAct(() => ackEmit.mock.calls[0]?.[2](null, false))
    expect(submit.getAttribute("disabled")).toBeNull()
    expect(submitText()).toBe("game:pyramid.confidence.submit")
    await flushAct(press)
    await flushAct(() => ackEmit.mock.calls[1]?.[2](null, true))
    expect(submitText()).toBe("game:pyramid.confidence.submitted")
    await flushAct(() => root.unmount())
  })
})
