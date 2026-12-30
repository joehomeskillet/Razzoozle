import { act, createElement, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { EVENTS } from "@razzoozle/common/constants"
import {
  STATUS,
  type StatusDataMap,
} from "@razzoozle/common/types/game/status"
import type { Status } from "@razzoozle/web/features/game/utils/createStatus"

const emit = vi.hoisted(() => vi.fn())
const socket = vi.hoisted(() => ({
  emit,
  connected: true,
  sendBuffer: [],
  timeout: (): unknown => socket,
}))

const labels: Record<string, string> = {
  "game:controls.revealAnswer": "Auflösen",
  "game:controls.subtractTime": "10\u00a0Sekunden wegnehmen",
  "game:controls.addTime": "10\u00a0Sekunden dazugeben",
  "game:controls.skipQuestion": "Frage überspringen",
  "common:skip": "Überspringen",
}

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => labels[key] ?? key,
  }),
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useSocket: () => ({ socket, isConnected: true }),
}))

import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { MANAGER_SKIP_BTN } from "@razzoozle/web/features/game/utils/constants"
import { MANAGER_SKIP_EVENTS } from "@razzoozle/web/features/game/utils/presenterStates"
import GameControlPanel from "./GameControlPanel"

// Client render: zustand 5's server snapshot is getInitialState(), so
// renderToStaticMarkup never sees setState. Same DOM shim as PyramidItemButtons.
type DomElement = {
  nodeType: number
  nodeName: string
  tagName: string
  parentNode: DomElement | null
  ownerDocument: DomDocument
  children: DomElement[]
  textContent: string
  style: { setProperty: () => void; getPropertyValue: () => string }
  addEventListener: (_event: string, _listener: (_e: unknown) => void) => void
  removeEventListener: (
    _event: string,
    _listener: (_e: unknown) => void,
  ) => void
  appendChild: (_child: unknown) => unknown
  insertBefore: (_child: unknown, _before: unknown) => unknown
  removeChild: (_child: unknown) => unknown
  setAttribute: (_name: string, _value: string) => void
  removeAttribute: (_name: string) => void
  getAttribute: (_name: string) => string | null
  remove: () => void
}

type DomDocument = {
  body: DomElement
  defaultView: object
  createElement: (_tag: string) => DomElement
  createTextNode: (_text: string) => DomElement
}

function createDomElement(
  tag: string,
  ownerDocument: DomDocument,
  text = "",
): DomElement {
  const children: DomElement[] = []
  const attributes = new Map<string, string>()
  const element: DomElement = {
    nodeType: tag === "#text" ? 3 : 1,
    nodeName: tag === "#text" ? "#text" : tag.toUpperCase(),
    tagName: tag === "#text" ? "#text" : tag.toUpperCase(),
    parentNode: null,
    ownerDocument,
    children,
    textContent: text,
    style: { setProperty: () => {}, getPropertyValue: () => "" },
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    appendChild(child) {
      const node = child as DomElement
      node.parentNode = element
      children.push(node)
      return child
    },
    insertBefore(child, before) {
      const node = child as DomElement
      node.parentNode = element
      const idx = before ? children.indexOf(before as DomElement) : -1
      if (idx < 0) children.push(node)
      else children.splice(idx, 0, node)
      return child
    },
    removeChild(child) {
      const idx = children.indexOf(child as DomElement)
      if (idx >= 0) children.splice(idx, 1)
      return child
    },
    setAttribute(name, value) {
      attributes.set(name, value)
    },
    removeAttribute(name) {
      attributes.delete(name)
    },
    getAttribute(name) {
      return attributes.get(name) ?? null
    },
    remove() {
      element.parentNode?.removeChild(element)
    },
  }
  return element
}

function installDom() {
  const doc = {
    nodeType: 9,
    body: null as unknown as DomElement,
    defaultView: {},
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    createElement: (tag: string) => createDomElement(tag, doc),
    createElementNS: (_ns: string, tag: string) => createDomElement(tag, doc),
    createTextNode: (text: string) => createDomElement("#text", doc, text),
  } as DomDocument
  doc.body = createDomElement("body", doc)
  const win = { document: doc, HTMLIFrameElement: function HTMLIFrameElement() {} }
  doc.defaultView = win
  vi.stubGlobal("window", win)
  vi.stubGlobal("document", doc)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  return doc
}

function walk(node: DomElement, acc: DomElement[]) {
  acc.push(node)
  for (const child of node.children) walk(child, acc)
  return acc
}

function click(el: DomElement) {
  const propsKey = Object.keys(el).find(
    (key) => key.startsWith("__reactProps$") || key === "__reactProps",
  )
  const props = propsKey
    ? (el as unknown as Record<string, { onClick?: (_e: unknown) => void }>)[
        propsKey
      ]
    : undefined
  if (!props?.onClick) {
    throw new Error(`no onClick on ${el.tagName}`)
  }
  act(() => {
    props.onClick?.({ type: "click", target: el })
  })
}

let doc: DomDocument
let root: Root | null = null
let container: DomElement | null = null

function mount(node: ReactNode) {
  container = doc.createElement("div")
  doc.body.appendChild(container)
  root = createRoot(container as unknown as HTMLElement)
  act(() => {
    root?.render(createElement("div", null, node))
  })
  return container
}

function setPhase(name: Status<StatusDataMap>["name"], data: object = {}) {
  useManagerStore.setState({
    gameId: "gk04-game",
    status: { name, data } as Status<StatusDataMap>,
  })
}

describe("GameControlPanel", () => {
  beforeEach(() => {
    emit.mockClear()
    useManagerStore.getState().reset()
    doc = installDom()
  })

  afterEach(() => {
    act(() => {
      root?.unmount()
    })
    root = null
    container = null
    vi.unstubAllGlobals()
  })

  it("renders two time buttons in SELECT_ANSWER; the main action is Auflösen via manager:abortQuiz", () => {
    setPhase(STATUS.SELECT_ANSWER)
    const host = mount(<GameControlPanel />)
    const nodes = walk(host, [])
    const panel = nodes.find(
      (node) => node.getAttribute("data-testid") === "game-control-panel",
    )
    expect(panel).toBeTruthy()
    const buttons = nodes.filter((node) => node.tagName === "BUTTON")
    expect(buttons).toHaveLength(2)
    const aria = buttons.map((button) => button.getAttribute("aria-label"))
    expect(aria).toEqual([
      "10\u00a0Sekunden wegnehmen",
      "10\u00a0Sekunden dazugeben",
    ])
    expect(aria.join(" ")).not.toContain("Frage überspringen")
    expect(aria.join(" ")).not.toContain("Auflösen")
    expect(aria.join(" ")).not.toContain("Überspringen")

    click(buttons[0]!)
    click(buttons[1]!)
    expect(emit).toHaveBeenNthCalledWith(1, EVENTS.MANAGER.ADJUST_TIMER, {
      gameId: "gk04-game",
      deltaSeconds: -10,
      screen: STATUS.SELECT_ANSWER,
    }, expect.any(Function))
    expect(emit).toHaveBeenNthCalledWith(2, EVENTS.MANAGER.ADJUST_TIMER, {
      gameId: "gk04-game",
      deltaSeconds: 10,
      screen: STATUS.SELECT_ANSWER,
    }, expect.any(Function))
    expect(emit).not.toHaveBeenCalledWith(
      EVENTS.MANAGER.SKIP_QUESTION,
      expect.anything(),
      expect.anything(),
    )
    expect(emit).not.toHaveBeenCalledWith(
      EVENTS.MANAGER.REVEAL_ANSWER,
      expect.anything(),
      expect.anything(),
    )

    const mainKey = MANAGER_SKIP_BTN[STATUS.SELECT_ANSWER]
    expect(mainKey).toBe("game:controls.revealAnswer")
    expect(labels[mainKey ?? ""]).toBe("Auflösen")
    expect(MANAGER_SKIP_EVENTS[STATUS.SELECT_ANSWER]).toBe(
      "manager:abortQuiz",
    )
    expect(EVENTS.MANAGER.ABORT_QUIZ).toBe("manager:abortQuiz")
    expect(EVENTS.MANAGER.SKIP_QUESTION).toBe("manager:skipQuestion")
    expect(EVENTS.MANAGER.REVEAL_ANSWER).toBe("manager:revealAnswer")
  })

  it("ohne Zeitlimit keine ±10 Sekunden", () => {
    const buttons = () => walk(container!, []).filter((node) => node.tagName === "BUTTON")
    setPhase(STATUS.SELECT_ANSWER, { time: 3600, timeLimit: false })
    mount(<GameControlPanel />)
    expect(buttons()).toHaveLength(0)
    act(() => setPhase(STATUS.SELECT_ANSWER, { time: 20 }))
    expect(buttons()).toHaveLength(2)
  })

  it.each([
    STATUS.SHOW_ROOM,
    STATUS.SHOW_RESPONSES,
    STATUS.SHOW_LEADERBOARD,
  ])("renders nothing in %s", (name) => {
    setPhase(name)
    const host = mount(<GameControlPanel />)
    const nodes = walk(host, [])
    expect(
      nodes.some(
        (node) => node.getAttribute("data-testid") === "game-control-panel",
      ),
    ).toBe(false)
    expect(nodes.filter((node) => node.tagName === "BUTTON")).toHaveLength(0)
  })
})
