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

/** The new status is the only screen and fully visible, now and later on. */
const expectOnly = async (statusName: Status) => {
  for (let frame = 0; frame < 40; frame += 1) {
    expect(shown()).toEqual([[statusName, 1]])
    await wait(16)
  }
}

const resumeFrames = () =>
  act(async () => {
    frames.stopped = false
    frames.held.splice(0).forEach((callback) => callback(performance.now()))
  })

it("shows a new status at once while no frame runs and keeps it when frames return", async () => {
  await show(STATUS.SHOW_PREPARED)
  await wait(500)
  frames.stopped = true
  await show(STATUS.SHOW_RESULT)
  await expectOnly(STATUS.SHOW_RESULT)

  await resumeFrames()
  await expectOnly(STATUS.SHOW_RESULT)
})

it("keeps a status visible when the frames stop during its entrance", async () => {
  await show(STATUS.SHOW_PREPARED)
  await wait(500)
  await show(STATUS.SHOW_RESULT)
  await wait(48)
  frames.stopped = true
  const entering = screens()[0]
  await expectOnly(STATUS.SHOW_RESULT)

  await resumeFrames()
  await expectOnly(STATUS.SHOW_RESULT)
  // The mounted screen keeps its state.
  expect(screens()[0]).toBe(entering)
})

it("fades each new status in without moving the frame", async () => {
  await show(STATUS.SHOW_QUESTION)
  await wait(500)
  const [question] = screens()
  await show(STATUS.SELECT_ANSWER)
  const [answers] = screens()
  // A new element restarts the CSS animation.
  expect(answers).not.toBe(question)
  expect(answers.getAttribute("class")?.split(" ")).toContain("animate-screen-in")
  for (let frame = 0; frame < 30; frame += 1) {
    expect((answers.style as unknown as { transform?: string }).transform).toBeUndefined()
    await wait(16)
  }

  // An update of the same status does not fade again.
  await show(STATUS.SELECT_ANSWER)
  expect(screens()[0]).toBe(answers)
})

it("follows status changes in quick succession", async () => {
  await show(STATUS.SHOW_RESULT)
  await wait(100)
  await show(STATUS.SHOW_PREPARED)
  await wait(32)
  await show(STATUS.SELECT_ANSWER)
  await expectOnly(STATUS.SELECT_ANSWER)
})
