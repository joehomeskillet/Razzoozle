import { act, useEffect } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { EVENTS } from "@razzoozle/common/constants"
import { GameAudienceContext } from "../../audience"
import { useAnswerStore } from "../../stores/answer"
import { useLowLatencyStore } from "../../stores/lowLatency"
import { usePlayerStore } from "../../stores/player"
import { useQuestionStore } from "../../stores/question"
import ReactMarkdown from "react-markdown"
import ChoiceGrid from "../answers/ChoiceGrid"
import { QuestionStage } from "../stage/QuestionStage"
import Answers from "./Answers"

type Handler = (_payload: unknown) => void

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  socketClient: { emit: vi.fn() },
  useClockSync: () => {},
  useEvent: (event: string, handler: Handler) => {
    useEffect(() => {
      const listeners = handlers.get(event) ?? new Set()
      listeners.add(handler)
      handlers.set(event, listeners)
      return () => void listeners.delete(handler)
    }, [event, handler])
  },
  useSocket: () => ({ socket: connection.socket, isConnected: connection.isConnected }),
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "de" } }),
}))

// The real components, wrapped to count how often React renders them.
vi.mock("react-markdown", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-markdown")>()
  return { ...actual, default: vi.fn(actual.default) }
})

vi.mock("../stage/QuestionStage", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../stage/QuestionStage")>()
  return { ...actual, QuestionStage: vi.fn(actual.QuestionStage) }
})

vi.mock("../answers/ChoiceGrid", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../answers/ChoiceGrid")>()
  return { ...actual, default: vi.fn(actual.default) }
})

const socketEmit = vi.hoisted(() => vi.fn())
const connection = vi.hoisted(() => ({
  isConnected: true,
  socket: { emit: socketEmit, connected: true, id: "socket-1" },
}))
const handlers = vi.hoisted(() => new Map<string, Set<(_payload: unknown) => void>>())

type ListenerEntry = { fn: (ev: DomEvent) => void; capture: boolean }

type DomEvent = {
  type: string
  bubbles: boolean
  cancelable: boolean
  defaultPrevented: boolean
  propagationStopped: boolean
  immediateStopped: boolean
  target: DomNode
  currentTarget: unknown
  preventDefault: () => void
  stopPropagation: () => void
  stopImmediatePropagation: () => void
}

type DomNode = {
  nodeType: number
  nodeName: string
  tagName: string
  parentNode: DomNode | null
  ownerDocument: DomDoc | null
  children: DomNode[]
  childNodes: DomNode[]
  className: string
  value: string
  disabled: boolean
  textContent: string
  nodeValue: string | null
  style: { setProperty: () => void; getPropertyValue: () => string; removeProperty: () => void }
  listenersMap: Map<string, ListenerEntry[]>
  isConnected: boolean
  firstChild: DomNode | null
  lastChild: DomNode | null
  nextSibling: DomNode | null
  previousSibling: DomNode | null
  appendChild: (child: DomNode) => DomNode
  insertBefore: (child: DomNode, ref: DomNode | null) => DomNode
  removeChild: (child: DomNode) => DomNode
  setAttribute: (name: string, value: string) => void
  getAttribute: (name: string) => string | null
  removeAttribute: (name: string) => void
  hasAttribute: (name: string) => boolean
  addEventListener: (type: string, fn: (ev: DomEvent) => void, opts?: boolean | { capture?: boolean }) => void
  removeEventListener: (type: string, fn: (ev: DomEvent) => void, opts?: boolean | { capture?: boolean }) => void
  contains: (target: DomNode) => boolean
  dispatchEvent: (raw: { type: string; bubbles?: boolean; cancelable?: boolean }) => boolean
  click: () => void
  querySelectorAll: (selector: string) => DomNode[]
  remove: () => void
  focus: () => void
  getBoundingClientRect: () => Pick<DOMRect, "width" | "height" | "top" | "bottom" | "left">
}

type DomDoc = {
  nodeType: number
  visibilityState: string
  activeElement: DomNode | null
  defaultView: DomWin
  body: DomNode
  documentElement: DomNode
  head: DomNode
  createElement: (tag: string) => DomNode
  createElementNS: (ns: string, tag: string) => DomNode
  createTextNode: (text: string) => DomNode
  createComment: (text: string) => DomNode
  addEventListener: DomNode["addEventListener"]
  removeEventListener: DomNode["removeEventListener"]
}

type DomWin = {
  document: DomDoc
  innerWidth: number
  innerHeight: number
  HTMLElement: new () => object
  HTMLIFrameElement: new () => object
  requestAnimationFrame: (cb: () => void) => number
  cancelAnimationFrame: () => void
  getComputedStyle: () => { getPropertyValue: () => string }
  matchMedia: (query: string) => {
    matches: boolean
    media: string
    addEventListener: () => void
    removeEventListener: () => void
    addListener: () => void
    removeListener: () => void
  }
  addEventListener: DomNode["addEventListener"]
  removeEventListener: DomNode["removeEventListener"]
}

let activeRoot: Root | null = null


function captureFlag(opts?: boolean | { capture?: boolean }): boolean {
  return typeof opts === "boolean" ? opts : Boolean(opts?.capture)
}

function createTestDom(): { doc: DomDoc; container: DomNode } {
  const winListeners = new Map<string, ListenerEntry[]>()
  const docListeners = new Map<string, ListenerEntry[]>()

  const makeNode = (nodeType: number, tag: string): DomNode => {
    const children: DomNode[] = []
    const attrs = new Map<string, string>()
    const listeners = new Map<string, ListenerEntry[]>()
    let ownText = ""

    const node: DomNode = {
      nodeType,
      nodeName: tag.toUpperCase(),
      tagName: tag.toUpperCase(),
      parentNode: null,
      ownerDocument: null,
      children,
      childNodes: children,
      className: "",
      getBoundingClientRect: () => ({ width: 0, height: 0, top: 0, bottom: 0, left: 0 }),
      value: "",
      disabled: false,
      nodeValue: nodeType === 3 ? "" : null,
      style: {
        setProperty: () => {},
        getPropertyValue: () => "",
        removeProperty: () => {},
      },
      listenersMap: listeners,
      get textContent(): string {
        if (nodeType === 3) return node.nodeValue ?? ""
        return children.length > 0 ? children.map((child) => child.textContent).join("") : ownText
      },
      set textContent(value: string) {
        ownText = value
        children.splice(0)
      },
      get isConnected(): boolean {
        let current: DomNode | null = node
        while (current) {
          if (current === doc.body || current === doc.documentElement || current === doc.head) return true
          current = current.parentNode
        }
        return false
      },
      get firstChild(): DomNode | null {
        return children[0] ?? null
      },
      get lastChild(): DomNode | null {
        return children[children.length - 1] ?? null
      },
      get nextSibling(): DomNode | null {
        const siblings = node.parentNode?.children
        if (!siblings) return null
        const index = siblings.indexOf(node)
        return index >= 0 ? (siblings[index + 1] ?? null) : null
      },
      get previousSibling(): DomNode | null {
        const siblings = node.parentNode?.children
        if (!siblings) return null
        const index = siblings.indexOf(node)
        return index > 0 ? (siblings[index - 1] ?? null) : null
      },
      appendChild(child: DomNode) {
        child.parentNode?.removeChild(child)
        child.parentNode = node
        children.push(child)
        return child
      },
      insertBefore(child: DomNode, ref: DomNode | null) {
        child.parentNode?.removeChild(child)
        child.parentNode = node
        const index = ref ? children.indexOf(ref) : -1
        if (index >= 0) children.splice(index, 0, child)
        else children.push(child)
        return child
      },
      removeChild(child: DomNode) {
        const index = children.indexOf(child)
        if (index >= 0) {
          children.splice(index, 1)
          child.parentNode = null
        }
        return child
      },
      setAttribute(name: string, value: string) {
        attrs.set(name, String(value))
        if (name === "disabled") node.disabled = true
        if (name === "value") node.value = String(value)
        if (name === "class") node.className = String(value)
      },
      getAttribute(name: string) {
        if (name === "disabled") return node.disabled ? "" : null
        if (name === "class") return node.className || null
        return attrs.get(name) ?? null
      },
      removeAttribute(name: string) {
        attrs.delete(name)
        if (name === "disabled") node.disabled = false
      },
      hasAttribute(name: string) {
        if (name === "disabled") return node.disabled
        return attrs.has(name)
      },
      addEventListener(type: string, fn: (ev: DomEvent) => void, opts?: boolean | { capture?: boolean }) {
        const capture = captureFlag(opts)
        const list = listeners.get(type) ?? []
        list.push({ fn, capture })
        listeners.set(type, list)
      },
      removeEventListener(type: string, fn: (ev: DomEvent) => void, opts?: boolean | { capture?: boolean }) {
        const capture = captureFlag(opts)
        const list = listeners.get(type) ?? []
        listeners.set(type, list.filter((entry) => entry.fn !== fn || entry.capture !== capture))
      },
      contains(target: DomNode): boolean {
        if (target === node) return true
        return children.some((child) => child.contains(target))
      },
      focus() {
        doc.activeElement = node
      },
      click() {
        if (node.disabled) return
        node.dispatchEvent({ type: "click", bubbles: true, cancelable: true })
      },
      querySelectorAll(selector: string) {
        const results: DomNode[] = []
        const visit = (current: DomNode) => {
          for (const child of current.children) {
            if (matchesSelector(child, selector)) results.push(child)
            visit(child)
          }
        }
        visit(node)
        return results
      },
      dispatchEvent(raw: { type: string; bubbles?: boolean; cancelable?: boolean }) {
        const ev: DomEvent = {
          bubbles: raw.bubbles ?? true,
          cancelable: raw.cancelable ?? true,
          defaultPrevented: false,
          propagationStopped: false,
          immediateStopped: false,
          target: node,
          currentTarget: node,
          type: raw.type,
          preventDefault() {
            ev.defaultPrevented = true
          },
          stopPropagation() {
            ev.propagationStopped = true
          },
          stopImmediatePropagation() {
            ev.immediateStopped = true
            ev.propagationStopped = true
          },
        }
        const path: DomNode[] = []
        let current: DomNode | null = node
        while (current) {
          path.push(current)
          current = current.parentNode
        }
        const invoke = (list: ListenerEntry[] | undefined, targetObj: unknown, capture: boolean) => {
          if (!list) return
          for (const entry of [...list]) {
            if (entry.capture === capture && !ev.immediateStopped) {
              ev.currentTarget = targetObj
              entry.fn(ev)
            }
          }
        }
        invoke(winListeners.get(ev.type), win, true)
        if (!ev.propagationStopped) invoke(docListeners.get(ev.type), doc, true)
        for (let index = path.length - 1; index >= 0 && !ev.propagationStopped; index -= 1) {
          invoke(path[index]?.listenersMap.get(ev.type), path[index], true)
        }
        for (let index = 0; index < path.length && !ev.propagationStopped; index += 1) {
          invoke(path[index]?.listenersMap.get(ev.type), path[index], false)
        }
        if (ev.bubbles && !ev.propagationStopped) invoke(docListeners.get(ev.type), doc, false)
        if (ev.bubbles && !ev.propagationStopped) invoke(winListeners.get(ev.type), win, false)
        return !ev.defaultPrevented
      },
      remove() {
        node.parentNode?.removeChild(node)
      },
    }
    return node
  }

  function matchesSelector(element: DomNode, selector: string): boolean {
    if (element.nodeType !== 1) return false
    if (/^[a-z]+$/i.test(selector)) return element.tagName === selector.toUpperCase()
    if (selector.startsWith("[") && selector.endsWith("]")) {
      const inner = selector.slice(1, -1)
      const eq = inner.indexOf("=")
      if (eq === -1) return element.hasAttribute(inner)
      const attr = inner.slice(0, eq)
      const value = inner.slice(eq + 1).replace(/^["']|["']$/g, "")
      return element.getAttribute(attr) === value
    }
    return false
  }

  const win = {
    innerWidth: 1024,
    innerHeight: 844,
    document: null as unknown as DomDoc,
    HTMLElement: class HTMLElement { readonly tagName = "DIV" },
    HTMLIFrameElement: class HTMLIFrameElement { readonly tagName = "IFRAME" },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    getComputedStyle: () => ({ getPropertyValue: () => "" }),
    matchMedia: (query: string) => ({
      matches: query === "(min-width: 768px)",
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
    }),
    addEventListener(type: string, fn: (ev: DomEvent) => void, opts?: boolean | { capture?: boolean }) {
      const list = winListeners.get(type) ?? []
      list.push({ fn, capture: captureFlag(opts) })
      winListeners.set(type, list)
    },
    removeEventListener(type: string, fn: (ev: DomEvent) => void, opts?: boolean | { capture?: boolean }) {
      const capture = captureFlag(opts)
      winListeners.set(
        type,
        (winListeners.get(type) ?? []).filter((entry) => entry.fn !== fn || entry.capture !== capture),
      )
    },
  } satisfies Omit<DomWin, "document"> & { document: DomDoc | null }

  const doc = {
    nodeType: 9,
    visibilityState: "visible",
    activeElement: null as DomNode | null,
    defaultView: win as unknown as DomWin,
    body: null as unknown as DomNode,
    documentElement: null as unknown as DomNode,
    head: null as unknown as DomNode,
    createElement(tag: string) {
      const element = makeNode(1, tag)
      element.ownerDocument = doc as unknown as DomDoc
      if (tag === "select") Object.defineProperty(element, "options", { get: () => element.children })
      return element
    },
    createElementNS(_ns: string, tag: string) {
      return doc.createElement(tag)
    },
    createTextNode(text: string) {
      const textNode = makeNode(3, "#text")
      textNode.textContent = text
      textNode.nodeValue = text
      textNode.ownerDocument = doc as unknown as DomDoc
      return textNode
    },
    createComment(text: string) {
      const comment = makeNode(8, "#comment")
      comment.textContent = text
      comment.ownerDocument = doc as unknown as DomDoc
      return comment
    },
    addEventListener(type: string, fn: (ev: DomEvent) => void, opts?: boolean | { capture?: boolean }) {
      const list = docListeners.get(type) ?? []
      list.push({ fn, capture: captureFlag(opts) })
      docListeners.set(type, list)
    },
    removeEventListener(type: string, fn: (ev: DomEvent) => void, opts?: boolean | { capture?: boolean }) {
      const capture = captureFlag(opts)
      docListeners.set(
        type,
        (docListeners.get(type) ?? []).filter((entry) => entry.fn !== fn || entry.capture !== capture),
      )
    },
  }

  const typedDoc = doc as unknown as DomDoc
  win.document = typedDoc
  typedDoc.documentElement = makeNode(1, "html")
  typedDoc.documentElement.ownerDocument = typedDoc
  typedDoc.head = makeNode(1, "head")
  typedDoc.head.ownerDocument = typedDoc
  typedDoc.body = makeNode(1, "body")
  typedDoc.body.ownerDocument = typedDoc
  typedDoc.documentElement.appendChild(typedDoc.head)
  typedDoc.documentElement.appendChild(typedDoc.body)

  return { doc: typedDoc, container: typedDoc.body }
}

function installAnswerDom(): DomNode {
  const { doc } = createTestDom()
  vi.stubGlobal("document", doc)
  vi.stubGlobal("window", doc.defaultView)
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} })
  const session = new Map<string, string>()
  Object.assign(doc.defaultView, {
    sessionStorage: {
      getItem: (key: string) => session.get(key) ?? null,
      setItem: (key: string, value: string) => session.set(key, value),
    },
  })
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  const container = doc.createElement("div")
  doc.body.appendChild(container)
  activeRoot = createRoot(container as unknown as HTMLElement)
  return container
}

afterEach(() => {
  if (activeRoot) {
    act(() => activeRoot?.unmount())
    activeRoot = null
  }
  vi.unstubAllGlobals()
  usePlayerStore.getState().reset()
  useAnswerStore.getState().reset()
  useLowLatencyStore.getState().reset()
  useQuestionStore.getState().setQuestionStates(null)
  connection.isConnected = true
  connection.socket.id = "socket-1"
})

const choiceQuestion = {
  question: "Welche Stadt?",
  answers: ["Basel", "Bern", "Genf"],
  time: 20,
  totalPlayer: 2,
  type: "choice" as const,
}

const renderChoice = (data: Partial<Parameters<typeof Answers>[0]["data"]> = {}) => {
  const container = installAnswerDom()
  usePlayerStore.getState().setGameId("game-1")
  usePlayerStore.getState().setPlayer({ username: "Ada" })
  socketEmit.mockClear()
  act(() => activeRoot?.render(<Answers data={{ ...choiceQuestion, ...data }} />))
  return container
}

/** Deliver events in one go: React renders only after the last one. */
const receiveAll = (...events: [event: string, payload: unknown][]) =>
  act(() => {
    for (const [event, payload] of events) {
      const listeners = [...(handlers.get(event) ?? [])]
      if (!listeners.length) throw new Error(`no handler for ${event}`)
      for (const handler of listeners) handler(payload)
    }
  })
const receive = (event: string, payload: unknown) => receiveAll([event, payload])

const setConnected = (isConnected: boolean, page = <Answers data={choiceQuestion} />) => {
  connection.isConnected = isConnected
  if (isConnected) connection.socket.id = "socket-2"
  act(() => activeRoot?.render(page))
}
it("starts a replayed question with the answers given so far", () => {
  const container = renderChoice({ totalPlayer: 6, answeredCount: 3 })
  expect(container.textContent).toContain("3/6")
  receive(EVENTS.GAME.PLAYER_ANSWER, 4)
  expect(container.textContent).toContain("4/6")

  act(() => activeRoot?.render(
    <Answers data={{ ...choiceQuestion, totalPlayer: 6, answeredCount: 5 }} />,
  ))
  expect(container.textContent).toContain("5/6")
})

it("keeps authored stage tiles when the payload carries a personal shuffle", () => {
  const container = renderChoice({ displayOrder: [2, 0, 1] })
  const tiles = container.querySelectorAll("button")
  expect(tiles.map(tile => tile.getAttribute("data-testid"))).toEqual(["answer-btn-0", "answer-btn-1", "answer-btn-2"])
  expect(socketEmit).not.toHaveBeenCalled()
})

it("shows an unfinished stage preview without a timer or game wrapper", () => {
  const container = installAnswerDom()
  const data = { ...choiceQuestion, ...JSON.parse('{"answers":null,"timeLimit":false}') }
  socketEmit.mockClear()
  act(() => activeRoot?.render(
    <GameAudienceContext.Provider value="display">
      <Answers data={data} />
    </GameAudienceContext.Provider>,
  ))

  expect(container.textContent).toContain(choiceQuestion.question)
  expect(container.querySelectorAll('[role="timer"]')).toHaveLength(0)
  expect(container.querySelectorAll("button")).toHaveLength(0)
  expect(socketEmit).not.toHaveBeenCalled()
})

it("starts a replayed question with the time that is left, before any clock sync", () => {
  const container = renderChoice({
    serverSeq: 1,
    serverNowMs: 1_700_000_012_500,
    answerDeadlineAtServerMs: 1_700_000_020_000,
  })
  expect(container.textContent).toContain("8")
  expect(container.textContent).not.toContain("20")

  receive(EVENTS.GAME.COOLDOWN, 6)
  expect(container.textContent).toContain("6")
})

it("renders neither question nor tiles again for ten ticks and ten answers", () => {
  const container = renderChoice({ totalPlayer: 30, question: "**Welche Stadt?**" })
  const renders = [QuestionStage, ChoiceGrid, ReactMarkdown].map((component) => vi.mocked(component))
  expect(renders.map(({ mock }) => mock.calls.length > 0)).toEqual([true, true, true])
  renders.forEach((spy) => spy.mockClear())

  for (let step = 1; step <= 10; step += 1) {
    receive(EVENTS.GAME.COOLDOWN, 20 - step)
    receive(EVENTS.GAME.PLAYER_ANSWER, step)
  }

  expect(container.querySelectorAll('[role="timer"]')[0]!.textContent).toBe("10 s")
  expect(container.textContent).toContain("10/30")
  expect(renders.map(({ mock }) => mock.calls.length)).toEqual([0, 0, 0])
})

const startedAt = 1_700_000_000_000


it("updates the timer on a mounted question replay before COOLDOWN", () => {
  const anchors = {
    questionStartAtServerMs: startedAt,
    serverNowMs: startedAt,
    answerDeadlineAtServerMs: startedAt + 20_000,
  }
  const container = renderChoice(anchors)
  const timer = () => container.querySelectorAll('[role="timer"]')[0]!.textContent

  expect(timer()).toBe("20 s")
  act(() => activeRoot?.render(
    <Answers data={{ ...choiceQuestion, ...anchors, serverNowMs: startedAt + 12_500 }} />,
  ))
  expect(timer()).toBe("8 s")
})

it("keeps the normal-mode timer moving offline using the bar deadline", () => {
  vi.useFakeTimers()
  try {
    const question = {
      ...choiceQuestion,
      questionStartAtServerMs: startedAt,
      serverNowMs: startedAt,
      answerDeadlineAtServerMs: startedAt + 19_050,
    }
    const container = renderChoice(question)
    const timer = () => container.querySelectorAll('[role="timer"]')[0]!.textContent

    setConnected(false, <Answers data={question} />)
    act(() => vi.advanceTimersByTime(50))
    expect(timer()).toBe("19 s")
    act(() => vi.advanceTimersByTime(2000))
    expect(timer()).toBe("17 s")
    act(() => vi.advanceTimersByTime(25_000))
    expect(timer()).toBe("0 s")

    setConnected(true, <Answers data={question} />)
    receive(EVENTS.GAME.COOLDOWN, 12)
    expect(timer()).toBe("12 s")
  } finally {
    vi.useRealTimers()
  }
})

it("uses the extended deadline for both the seconds and the time bar", () => {
  const anchors = {
    questionStartAtServerMs: startedAt,
    serverNowMs: startedAt,
    answerDeadlineAtServerMs: startedAt + 20_000,
  }
  const container = renderChoice(anchors)

  act(() => activeRoot?.render(
    <Answers data={{
      ...choiceQuestion,
      ...anchors,
      serverNowMs: startedAt + 10_000,
      answerDeadlineAtServerMs: startedAt + 40_000,
    }} />,
  ))

  const timer = container.querySelectorAll('[role="timer"]')[0]!
  const fill = container.querySelectorAll('[data-testid="time-bar-fill"]')[0]!
  expect(timer.textContent).toBe("30 s")
  expect(fill.style).toMatchObject({ transform: "scaleX(0.25)" })
})

describe("time bar after joining in the middle of a question", () => {
  // 4.1 of 20 seconds are left: the number shows 5.
  const midway = {
    questionStartAtServerMs: 1_000_000,
    serverNowMs: 1_015_900,
    answerDeadlineAtServerMs: 1_020_000,
  }
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it("runs once to the deadline across the server's ticks and follows an extension", () => {
    const container = renderChoice(midway)
    const fill = () => container.querySelectorAll('[data-testid="time-bar-fill"]')[0]!
    const start = fill()
    expect(start.style).toMatchObject({ animationDelay: "-15900ms" })

    act(() => void vi.advanceTimersByTime(100))
    receive(EVENTS.GAME.COOLDOWN, 4)
    act(() => void vi.advanceTimersByTime(1000))
    receive(EVENTS.GAME.COOLDOWN, 3)
    expect(fill()).toBe(start)

    receive(EVENTS.GAME.COOLDOWN, 13)
    expect(fill()).not.toBe(start)
    expect(fill().style).toMatchObject({ animationDelay: "-7000ms" })
  })

  it("runs once to the deadline on the synced clock", () => {
    useLowLatencyStore.getState().setOffset(midway.serverNowMs - performance.now(), 10)
    const container = renderChoice({ ...midway, serverSeq: 1 })
    const fill = () => container.querySelectorAll('[data-testid="time-bar-fill"]')[0]!
    const start = fill()
    expect(start.style).toMatchObject({ animationDelay: "-15900ms" })
    act(() => void vi.advanceTimersByTime(2000))
    expect(fill()).toBe(start)
  })
})
