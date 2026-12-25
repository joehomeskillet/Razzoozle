import {
  createDomDocument,
  type DomElement,
} from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { STATUS, type Status } from "@razzoozle/common/types/game/status"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

// Real motion/react on a frame loop the test can stop: a stopped loop is an
// animation that never ends.
const frames = vi.hoisted(() => {
  const loop = { stopped: false, held: [] as FrameRequestCallback[] }
  const request = (callback: FrameRequestCallback) => {
    if (loop.stopped) return loop.held.push(callback)
    setTimeout(() => callback(performance.now()), 16)
    return 0
  }
  Object.assign(globalThis, { requestAnimationFrame: request })
  return loop
})

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))
vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useSocket: () => ({ isConnected: true, socket: { emit: vi.fn() } }),
  useEvent: vi.fn(),
}))
vi.mock("@razzoozle/web/features/game/utils/firstCorrectSound", () => ({
  preloadFirstCorrectSound: vi.fn(),
}))
vi.mock("./AvToggles", () => ({ default: () => null }))

import GameWrapper from "./GameWrapper"

let root: Root
let container: DomElement

beforeEach(() => {
  vi.useFakeTimers()
  const doc = createDomDocument()
  const createElement = doc.createElement
  Object.assign(doc, {
    createTextNode: (nodeValue: string) => ({ nodeValue, nodeType: 3, parentNode: null }),
    createElementNS: (_namespace: string, tag: string) => doc.createElement(tag),
    createElement: (tag: string) => Object.assign(createElement(tag), {
      getAnimations: () => [],
      insertBefore(this: DomElement, child: DomElement, sibling: DomElement) {
        child.parentNode?.removeChild(child)
        child.parentNode = this
        this.children.splice(this.children.indexOf(sibling), 0, child)
      },
    }),
  })
  vi.stubGlobal("document", doc)
  vi.stubGlobal("window", doc.defaultView)
  vi.stubGlobal("HTMLElement", doc.defaultView.HTMLIFrameElement)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  container = doc.createElement("div")
  root = createRoot(container as unknown as HTMLElement)
})

afterEach(() => {
  act(() => root.unmount())
  frames.stopped = false
  frames.held.splice(0).forEach((callback) => callback(performance.now()))
  vi.runOnlyPendingTimers()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const show = (statusName: Status) =>
  act(async () =>
    root.render(<GameWrapper statusName={statusName}><p>{statusName}</p></GameWrapper>),
  )

const wait = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms))

function screens(node: DomElement = container): DomElement[] {
  if (node.nodeType !== 1) return []
  return node.getAttribute("data-content-transition-key") !== null
    ? [node]
    : node.children.flatMap((child) => screens(child as DomElement))
}

const shown = () =>
  screens().map((screen) => [
    screen.getAttribute("data-content-transition-key"),
    Number((screen.style as unknown as { opacity?: string }).opacity ?? 1),
  ])

it("shows the new status within 500 ms when the old screen never finishes leaving", async () => {
  await show(STATUS.SHOW_PREPARED)
  frames.stopped = true
  await show(STATUS.SHOW_RESULT)
  await wait(500)

  expect(shown()).toEqual([[STATUS.SHOW_RESULT, 1]])
})

it("does not get stuck when the status changes in the same render as the end of an exit", async () => {
  await show(STATUS.SHOW_RESULT)
  await wait(100)
  await show(STATUS.SHOW_PREPARED)
  await act(async () => {
    await vi.advanceTimersByTimeAsync(300)
    root.render(<GameWrapper statusName={STATUS.SELECT_ANSWER}><p>open</p></GameWrapper>)
  })
  await wait(500)

  expect(shown()).toEqual([[STATUS.SELECT_ANSWER, 1]])
})

it("shows the new status within 500 ms when its entrance never finishes", async () => {
  await show(STATUS.SHOW_PREPARED)
  await wait(100)
  await show(STATUS.SHOW_RESULT)
  let elapsed = 0
  while (screens()[0].getAttribute("data-content-transition-key") !== STATUS.SHOW_RESULT) {
    expect(elapsed).toBeLessThan(400)
    await wait(10)
    elapsed += 10
  }
  frames.stopped = true
  const entering = screens()[0]
  expect(shown()[0][1]).toBeLessThan(1)
  await wait(500 - elapsed)

  expect(shown()).toEqual([[STATUS.SHOW_RESULT, 1]])
  // The screen that already mounted keeps its state.
  expect(screens()[0]).toBe(entering)
})
