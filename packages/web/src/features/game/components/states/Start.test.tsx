import { EVENTS } from "@razzoozle/common/constants"
import { createDomDocument, flushAct, type DomElement } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { createRoot } from "react-dom/client"
import { expect, it, vi } from "vitest"
import Start from "./Start"

let startCountdown: () => void
vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useEvent: (event: string, handler: () => void) => {
    if (event === EVENTS.GAME.START_COOLDOWN) startCountdown = handler
  },
}))
vi.mock("@razzoozle/web/features/game/utils/sfx", () => ({ useSoundUrl: () => "" }))
vi.mock("@razzoozle/web/features/game/utils/useSfx", () => ({ useSfx: () => vi.fn() }))

it("reveals the contrast digit and its rotating tile together", async () => {
  const doc = createDomDocument()
  vi.stubGlobal("document", doc)
  vi.stubGlobal("window", doc.defaultView)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  const root = createRoot(doc.body as unknown as HTMLElement)
  try {
    await flushAct(() => root.render(<Start data={{ time: 5, subject: "Quiz" }} />))
    await flushAct(startCountdown)
    const [stage] = doc.body.children as DomElement[]
    const [frame] = stage.children as DomElement[]
    expect(frame.getAttribute("class")).toContain("anim-show")
    const [tile, digit] = frame.children as DomElement[]
    expect(tile).toBeDefined()
    expect(digit).toBeDefined()
    expect(tile?.getAttribute("class")).toContain("bg-brand-primary")
    expect(digit?.getAttribute("class")).toContain("text-primary-contrast-text")
    expect(digit).toHaveProperty("textContent", "5")
  } finally {
    await flushAct(() => root.unmount())
    vi.unstubAllGlobals()
  }
})
