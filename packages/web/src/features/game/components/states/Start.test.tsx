import { EVENTS } from "@razzoozle/common/constants"
import { createDomDocument, flushAct, type DomElement } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { createRoot } from "react-dom/client"
import { expect, it, vi } from "vitest"
import Start from "./Start"

let startCountdown: () => void
let tick: (seconds: number) => void
vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useEvent: (event: string, handler: (_seconds?: number) => void) => {
    if (event === EVENTS.GAME.START_COOLDOWN) startCountdown = () => handler()
    if (event === EVENTS.GAME.COOLDOWN) tick = handler
  },
}))
vi.mock("@razzoozle/web/features/game/utils/sfx", () => ({ useSoundUrl: () => "" }))
// The small test DOM has no SVG, and the countdown has no figure anyway.
vi.mock("@razzoozle/web/features/game/components/stage/StageFigure", () => ({ StageFigure: () => null }))
vi.mock("@razzoozle/web/features/game/utils/useSfx", () => ({ useSfx: () => vi.fn() }))

it.each([true, false])("shows just one stage digit with or without the start event (%s)", async (startEvent) => {
  const doc = createDomDocument()
  vi.stubGlobal("document", Object.assign(doc, { fonts: { ready: Promise.resolve() } }))
  vi.stubGlobal("window", Object.assign(doc.defaultView, { innerWidth: 1366 }))
  vi.stubGlobal("getComputedStyle", () => ({ fontSize: "92px", lineHeight: "96px" }))
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    disconnect() {}
  })
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  const root = createRoot(doc.body as unknown as HTMLElement)
  try {
    await flushAct(() => root.render(<Start data={{ time: 5, subject: "Quiz" }} />))
    await flushAct(startEvent ? startCountdown : () => tick(4))
    const [stage] = doc.body.children as DomElement[]
    const [title, digit] = stage.children as DomElement[]
    expect(stage.children).toHaveLength(2)
    expect(title).toHaveProperty("textContent", "Quiz")
    expect(digit.getAttribute("data-testid")).toBe("start-countdown")
    expect(digit.getAttribute("class")).toContain("text-stage-number")
    expect(digit).toHaveProperty("textContent", startEvent ? "5" : "4")
  } finally {
    await flushAct(() => root.unmount())
    vi.unstubAllGlobals()
  }
})
