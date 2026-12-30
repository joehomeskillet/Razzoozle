import { once } from "node:events"
import { createServer } from "node:http"
import { createRequire } from "node:module"
import type { AddressInfo } from "node:net"
import { act, type ComponentType, type ReactNode, useEffect, useLayoutEffect } from "react"
import { createRoot, type Root } from "react-dom/client"
import { io, type Socket } from "socket.io-client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { EVENTS } from "@razzoozle/common/constants"
import { GameAudienceContext } from "../../audience"
import { useAnswerStore } from "../../stores/answer"
import { useLowLatencyStore } from "../../stores/lowLatency"
import { usePlayerStore } from "../../stores/player"
import { useQuestionStore } from "../../stores/question"
import ReactMarkdown from "react-markdown"
import ChoiceGrid from "../answers/ChoiceGrid"
import { GameHud } from "../stage/GameHud"
import { QuestionStage } from "../stage/QuestionStage"
import { Route } from "@razzoozle/web/pages/party/$gameId"
import Answers from "./Answers"
import Result from "./Result"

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
  useSocket: () => ({ socket: connection.live ?? connection.socket, isConnected: connection.isConnected }),
}))

// The player page around the answer screen: only its shell is replaced.
vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  createFileRoute: () => (options: object) => options,
  useNavigate: () => vi.fn(),
  useParams: () => ({ gameId: "game-1" }),
  useBlocker: () => ({ status: "idle" }),
}))
vi.mock("../GameWrapper", () => ({
  default: ({ children }: { children?: ReactNode }) => children,
}))
vi.mock("../PluginRenderSlot", () => ({ default: () => null }))
vi.mock("./Ended", () => ({
  default: ({ onResume }: { onResume?: () => void }) => (
    <button type="button" data-testid="play-here" onClick={onResume} />
  ),
}))
vi.mock("@razzoozle/web/components/AlertDialog", () => ({ default: () => null }))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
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

vi.mock("react-hot-toast", () => ({ default: { error: toastError } }))

const toastError = vi.hoisted(() => vi.fn())
const socketEmit = vi.hoisted(() => vi.fn())
const connection = vi.hoisted(() => ({
  live: undefined as Socket | undefined,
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

const SEQUENCING_ITEMS = [
  { id: "item-1", label: "Aufstehen" },
  { id: "item-2", label: "Mittagessen" },
  { id: "item-3", label: "Schlafen" },
]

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

function submitSequencing(container: DomNode, placedLabels: string[]) {
  const player = usePlayerStore.getState()
  player.setGameId("game-1")
  player.setPlayer({ username: "Ada" })
  useAnswerStore.getState().setSubmittedChunks(undefined)
  socketEmit.mockClear()

  act(() => {
    activeRoot?.render(
      <Answers
        data={{
          question: "Tagesablauf",
          answers: [],
          time: 20,
          totalPlayer: 2,
          type: "sequencing",
          shuffledItems: SEQUENCING_ITEMS,
        }}
      />,
    )
  })

  for (const label of placedLabels) {
    const chip = container.querySelectorAll("button").find((button) => button.textContent === label)
    if (!chip) throw new Error(`missing sequencing chip ${label}`)
    act(() => {
      chip.click()
    })
  }

  const submit = container.querySelectorAll("[data-testid=\"sequencing-submit\"]")[0]
  if (!submit || submit.disabled) throw new Error("sequencing submit stayed disabled")
  act(() => {
    submit.click()
  })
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
  toastError.mockClear()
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

// The editor leaves out the type of a plain choice question.
it.each([undefined, "choice", "confidence", "micro-lesson"] as const)(
  "sends a %s answer once, also without low latency",
  (type) => {
    const container = renderChoice({ type })
    const buttons = () => container.querySelectorAll("button")

    const clock = vi.spyOn(Date, "now")
    const start = Date.now()
    try {
      for (let tap = 0; tap < 4; tap += 1) {
        // Leave time to read the next slide before tapping again.
        if (type === "micro-lesson") clock.mockReturnValue(start + tap * 500)
        act(() => buttons().at(-1)?.click())
      }
    } finally {
      clock.mockRestore()
    }

    expect(socketEmit.mock.calls.filter(([event]) => event === EVENTS.PLAYER.SELECTED_ANSWER)).toHaveLength(1)
  },
)

it.each([undefined, []])("lets players complete an old lesson without lines (%s)", (answers) => {
  const container = renderChoice({ type: "micro-lesson", answers })
  act(() => byTestId(container, "microlesson-next").click())
  expect(socketEmit.mock.calls.filter(([event]) => event === EVENTS.PLAYER.SELECTED_ANSWER)).toHaveLength(1)
})

const setConnected = (isConnected: boolean, page = <Answers data={choiceQuestion} />) => {
  connection.isConnected = isConnected
  if (isConnected) connection.socket.id = "socket-2"
  act(() => activeRoot?.render(page))
}
const stateReply = (
  alreadyAnswered: boolean,
  {
    gameId = "game-1", name = "SELECT_ANSWER", current = 3,
    skipped = undefined as true | undefined,
    data = undefined as Parameters<typeof Answers>[0]["data"] | undefined,
  } = {},
): [string, unknown] => [
  EVENTS.PLAYER.SUCCESS_RECONNECT,
  {
    gameId,
    alreadyAnswered,
    skipped,
    status: { name, data: data ?? (name === "SELECT_ANSWER" ? choiceQuestion : { text: "game:waitingForAnswers" }) },
    player: { username: "Ada", points: 0 },
    currentQuestion: { current, total: 5 },
  },
]
const answerStatus = (container: DomNode) =>
  container.querySelectorAll('[role="status"]').at(-1)!.textContent
const sentMessages = () =>
  socketEmit.mock.calls
    .filter(([event]) => event === EVENTS.PLAYER.SELECTED_ANSWER)
    .map(([, message]) => (message as { data: { clientMessageId: string } }).data)
const sentAnswers = () =>
  sentMessages().map(({ clientMessageId, ...answer }) => {
    expect(clientMessageId).toEqual(expect.any(String))
    return answer
  })

const PlayerPage = (Route as unknown as { component: ComponentType }).component
const status = (name: string, data: unknown = choiceQuestion): [string, unknown] => [
  EVENTS.GAME.STATUS,
  { name, data },
]
const waiting = status("WAIT", { text: "game:waitingForAnswers" })
const verdict = (reason: "ok" | "too_late", tap = 0): [string, unknown] => [
  EVENTS.PLAYER.ANSWER_ACK,
  {
    accepted: reason === "ok",
    reason,
    serverReceivedAtMs: 1,
    clientMessageId: sentMessages()[tap]!.clientMessageId,
  },
]
const saved = (container: DomNode) =>
  container.querySelectorAll('[data-testid="answer-submitted"]').map((pill) => pill.textContent)

/** The real player page with question 3 of 5 open. */
const renderPage = (data: Partial<Parameters<typeof Answers>[0]["data"]> = {}) => {
  const container = installAnswerDom()
  usePlayerStore.getState().setGameId("game-1")
  usePlayerStore.getState().setPlayer({ username: "Ada" })
  usePlayerStore.getState().setStatus("SELECT_ANSWER", { ...choiceQuestion, ...data })
  useQuestionStore.getState().setQuestionStates({ current: 3, total: 5 })
  socketEmit.mockClear()
  toastError.mockClear()
  act(() => activeRoot?.render(<PlayerPage />))
  return container
}
const tapLosingConnection = () => {
  const container = renderPage()
  act(() => byTestId(container, "answer-btn-1").click())
  setConnected(false, <PlayerPage />)
  setConnected(true, <PlayerPage />)
  return container
}
const openNextQuestion = () => {
  act(() => useQuestionStore.getState().setQuestionStates({ current: 4, total: 5 }))
  receive(...status("SHOW_QUESTION", { question: "Welcher Fluss?" }))
  receive(...status("SELECT_ANSWER"))
}
const lostAnswer = { answerKey: 1, questionIndex: 2 }

it("counts a replayed result once across page mounts and counts the next round", () => {
  installAnswerDom()
  const stored = new Map<string, string>()
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
  })
  const result = {
    correct: true, message: "game:correct", points: 100, myPoints: 100,
    rank: 1, aheadOfMe: null, achievements: ["speed_demon"],
  }
  const count = () => JSON.parse(stored.get("rahoot_achievements") ?? "{}").speed_demon
  const replay = (current: number) => receive(EVENTS.PLAYER.SUCCESS_RECONNECT, {
    gameId: "game-1",
    alreadyAnswered: true,
    status: { name: "SHOW_RESULT", data: result },
    player: { username: "Ada", points: 100 },
    currentQuestion: { current, total: 5 },
  })

  act(() => activeRoot?.render(<PlayerPage />))
  replay(3)
  expect(count()).toBe(1)

  act(() => activeRoot?.render(null))
  usePlayerStore.getState().reset()
  useQuestionStore.getState().setQuestionStates(null)
  useAnswerStore.getState().reset()
  act(() => activeRoot?.render(<PlayerPage />))
  replay(3)
  expect(count()).toBe(1)

  act(() => useQuestionStore.getState().setQuestionStates({ current: 4, total: 5 }))
  expect(count()).toBe(1)
  replay(4)
  expect(count()).toBe(2)
})

it("counts a child who joined during the question also when the total arrives before the HUD", () => {
  const container = installAnswerDom()
  act(() => activeRoot?.render(<PlayerPage />))
  const open = { ...choiceQuestion, totalPlayer: 4, answeredCount: 4 }
  // The server sends the state of the open question, then the current total.
  receiveAll(stateReply(false, { data: open }), [EVENTS.GAME.TOTAL_PLAYERS, 5])
  expect(container.textContent).toContain("4/5")
  expect(container.textContent).not.toContain("4/4")

  receive(EVENTS.GAME.TOTAL_PLAYERS, 6)
  expect(container.textContent).toContain("4/6")

  // The next game must not start with this number.
  const { onLeave } = Route as unknown as { onLeave: (match: object) => void }
  act(() => onLeave({ params: { gameId: "game-1" } }))
  expect(usePlayerStore.getState().totalPlayers).toBeNull()
})

it("shows an answer as sending until the server confirms it, never as saved", () => {
  const container = renderPage()
  expect(answerStatus(container)).toBe("")
  act(() => byTestId(container, "answer-btn-1").click())
  expect(answerStatus(container)).toBe("game:sending")
  expect(saved(container)).toEqual([])

  receive(...verdict("ok"))
  expect(answerStatus(container)).toBe("game:hud.answerSaved")

  // A late rejection of a copy does not take back a confirmed answer.
  receive(EVENTS.GAME.ERROR_MESSAGE, "errors:game.invalidAnswer")
  receive(...verdict("too_late"))
  expect(byTestId(container, "answer-btn-1").disabled).toBe(true)
  expect(answerStatus(container)).toBe("game:hud.answerSaved")
  expect(toastError).not.toHaveBeenCalled()
})

// The order of rust/server/src/socket/player/answer.rs in every mode.
it("confirms the saved answer on the waiting screen that replaces the question", () => {
  const container = renderPage()
  act(() => byTestId(container, "answer-btn-1").click())
  receive(...waiting)
  expect(container.querySelectorAll('[data-testid="answer-btn-1"]')).toEqual([])
  expect(saved(container)).toEqual([])
  expect(container.querySelectorAll('[role="status"]')[0]!.textContent).toBe(
    "game:sending. game:waitingForAnswers",
  )
  expect(container.querySelectorAll("p").map((p) => p.textContent)).toContain("game:sending")

  receive(...verdict("ok"))
  expect(saved(container)).toEqual(["game:hud.answerSaved"])
  expect(container.querySelectorAll('[role="status"]')[0]!.textContent).toBe(
    "game:hud.answerSaved. game:waitingForAnswers",
  )

  openNextQuestion()
  expect(saved(container)).toEqual([])
  receive(...waiting)
  expect(saved(container)).toEqual([])
  expect(container.textContent).not.toContain("game:sending")
})

it("keeps the next question open when a positive ACK arrives after the change", () => {
  const container = renderPage()
  act(() => byTestId(container, "answer-btn-1").click())
  receive(...waiting)
  openNextQuestion()
  receive(...verdict("ok"))

  expect(saved(container)).toEqual([])
  expect(byTestId(container, "answer-btn-0").disabled).toBe(false)
  act(() => byTestId(container, "answer-btn-0").click())
  expect(sentAnswers()).toEqual([lostAnswer, { answerKey: 0, questionIndex: 3 }])
  receive(...verdict("ok", 1))
  expect(answerStatus(container)).toBe("game:hud.answerSaved")
})

it.each(["closed", "expired"])("sends one answer over Socket.IO when the transport has %s at tap time", async (loss) => {
  const requireCommon = createRequire(new URL("../../../../../../common/package.json", import.meta.url))
  const { Server } = requireCommon("socket.io")
  const http = createServer()
  const server = new Server(http)
  const answers: unknown[] = []
  server.on("connection", (peer: { on: (event: string, handler: (value: unknown) => void) => void }) => {
    peer.on(EVENTS.PLAYER.SELECTED_ANSWER, (message) => answers.push(message))
    peer.on("test:done", (ack) => (ack as () => void)())
  })
  http.listen(0, "127.0.0.1")
  await once(http, "listening")
  const { port } = http.address() as AddressInfo
  const client = io(`http://127.0.0.1:${port}`, { transports: ["websocket"], reconnection: false })
  try {
    await vi.waitFor(() => expect(client.connected).toBe(true), 4000)
    connection.live = client
    const container = renderPage()
    // React still shows enabled tiles. Socket.IO would buffer the tap.
    const tap = () => act(() => byTestId(container, "answer-btn-1").click())
    if (loss === "closed") {
      client.io.engine.transport.close()
      expect(client.connected).toBe(false)
      tap()
    } else {
      // After sleep the ping deadline has passed but the timer has not fired.
      const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 60_000)
      try {
        tap()
      } finally {
        clock.mockRestore()
      }
      await vi.waitFor(() => expect(client.connected).toBe(false), 4000)
    }
    expect(client.sendBuffer).toHaveLength(0)
    client.connect()
    await vi.waitFor(() => expect(client.connected).toBe(true), 4000)
    receive(...stateReply(false))
    await client.timeout(3000).emitWithAck("test:done")
    expect(answers).toEqual([expect.objectContaining({ data: expect.objectContaining(lostAnswer) })])
  } finally {
    connection.live = undefined
    client.disconnect()
    await server.close()
  }
})

it("sends an answer lost with the connection again, once, while the question is open", () => {
  const container = tapLosingConnection()
  expect(sentAnswers()).toEqual([lostAnswer])

  receive(...stateReply(false, { gameId: "other-game" }))
  expect(sentAnswers()).toHaveLength(1)
  // Two replies before React renders, then a third one.
  receiveAll(stateReply(false), stateReply(false))
  receive(...stateReply(false))
  expect(sentAnswers()).toEqual([lostAnswer, lostAnswer])
  expect(sentMessages()[1]).toEqual(sentMessages()[0])
  expect(byTestId(container, "answer-btn-1").disabled).toBe(true)
  expect(answerStatus(container)).toBe("game:sending")
  expect(toastError).not.toHaveBeenCalled()

  receive(...verdict("ok"))
  expect(answerStatus(container)).toBe("game:hud.answerSaved")
})

it("reports a repeated answer that reaches the server after the next question opened", () => {
  const container = tapLosingConnection()
  receive(...stateReply(false))
  expect(sentAnswers()).toHaveLength(2)

  openNextQuestion()
  expect(toastError).not.toHaveBeenCalled()
  receiveAll(verdict("too_late"), verdict("too_late"))
  expect(toastError).toHaveBeenCalledExactlyOnceWith("errors:game.answerTooLate")

  // It is the verdict on question 3: question 4 can still be answered.
  expect(answerStatus(container)).toBe("")
  act(() => byTestId(container, "answer-btn-0").click())
  expect(sentAnswers()).toEqual([lostAnswer, lostAnswer, { answerKey: 0, questionIndex: 3 }])
  receive(...verdict("ok", 2))
  expect(answerStatus(container)).toBe("game:hud.answerSaved")
})

it("does not send an answer again that arrived before the connection was lost", () => {
  const container = tapLosingConnection()
  receive(...stateReply(true))

  expect(sentAnswers()).toHaveLength(1)
  expect(answerStatus(container)).toBe("game:hud.answerSaved")
  expect(toastError).not.toHaveBeenCalled()
})

it("does not call a skipped question saved after a reload", () => {
  const container = renderPage()
  setConnected(false, <PlayerPage />)
  setConnected(true, <PlayerPage />)
  receive(...stateReply(true, { skipped: true }))

  expect(byTestId(container, "answer-btn-1").disabled).toBe(true)
  expect(answerStatus(container)).toBe("")
})

it("tells the player that the lost answer is too late when the question is closed", () => {
  const container = tapLosingConnection()
  const state = { name: "WAIT" }
  receiveAll(stateReply(false, state), stateReply(false, state))

  expect(sentAnswers()).toHaveLength(1)
  expect(toastError).toHaveBeenCalledExactlyOnceWith("errors:game.answerTooLate")
  expect(saved(container)).toEqual([])
  expect(container.textContent).not.toContain("game:sending")
})

it("gets the verdict on the previous question after reconnect without locking the new one", () => {
  const container = tapLosingConnection()
  const next = stateReply(false, { current: 4 })
  const [tap] = sentMessages()
  receiveAll(next, next)
  expect(sentMessages()).toEqual([tap, tap])
  receive(...verdict("ok"))
  expect(toastError).not.toHaveBeenCalled()
  expect(answerStatus(container)).toBe("")
  expect(byTestId(container, "answer-btn-1").disabled).toBe(false)
})

it("stays quiet when the lost connection hid the result of a counted answer", () => {
  tapLosingConnection()
  receive(...stateReply(true, { name: "WAIT" }))

  expect(sentAnswers()).toHaveLength(1)
  expect(toastError).not.toHaveBeenCalled()
})

it("keeps the tiles locked when the server says the answer came too late", () => {
  const container = renderPage()
  act(() => byTestId(container, "answer-btn-1").click())
  receive(...verdict("too_late"))

  expect(toastError).toHaveBeenCalledExactlyOnceWith("errors:game.answerTooLate")
  expect(byTestId(container, "answer-btn-1").disabled).toBe(true)
  expect(answerStatus(container)).toBe("")
})

it("reconciles an unconfirmed answer when taking the game back on the same socket", () => {
  const container = renderPage()
  act(() => byTestId(container, "answer-btn-1").click())
  receive(EVENTS.GAME.RESET, "errors:game.openedInOtherTab")
  act(() => byTestId(container, "play-here").click())
  expect(socketEmit).toHaveBeenCalledWith(EVENTS.PLAYER.RECONNECT, expect.objectContaining({ automatic: false }))
  receive(...stateReply(false))

  expect(sentAnswers()).toEqual([lostAnswer, lostAnswer])
  receive(...verdict("ok"))
  expect(answerStatus(container)).toBe("game:hud.answerSaved")
})

it("sends the last confirmed socket on a fresh page mount", () => {
  const container = renderPage()
  receive(...stateReply(false))
  act(() => activeRoot?.unmount())
  usePlayerStore.getState().reset()
  connection.socket.id = "socket-2"

  activeRoot = createRoot(container as unknown as HTMLElement)
  act(() => activeRoot?.render(<PlayerPage />))
  expect(socketEmit).toHaveBeenLastCalledWith(
    EVENTS.PLAYER.RECONNECT,
    expect.objectContaining({ automatic: true, previousSocketId: "socket-1" }),
  )
  receive(...stateReply(false))
  expect(byTestId(container, "answer-btn-1").disabled).toBe(false)
})

it("includes an unconfirmed reconnect socket after a second drop", () => {
  renderPage()
  receive(...stateReply(false))
  connection.socket.id = "socket-2"
  receive("connect", undefined)
  connection.socket.id = "socket-3"
  receive("connect", undefined)

  expect(socketEmit).toHaveBeenLastCalledWith(
    EVENTS.PLAYER.RECONNECT,
    expect.objectContaining({
      automatic: true, previousSocketId: "socket-1", reconnectSocketIds: ["socket-2"],
    }),
  )
})

it("resumes after RESET followed by a successful reconnect in the same tab", () => {
  const container = renderPage()
  receive("connect", undefined)
  expect(socketEmit).toHaveBeenCalledWith(EVENTS.PLAYER.RECONNECT, expect.objectContaining({ automatic: true }))
  receive(EVENTS.GAME.RESET, "errors:game.openedInOtherTab")
  receive(...stateReply(false))
  expect(container.querySelectorAll('[data-testid="play-here"]')).toEqual([])
  expect(byTestId(container, "answer-btn-1").disabled).toBe(false)
})

it("identifies a reconnect from the same tab and resends its pending answer", () => {
  const container = renderPage()
  receive(...stateReply(false))
  act(() => byTestId(container, "answer-btn-1").click())
  setConnected(false, <PlayerPage />)
  setConnected(true, <PlayerPage />)
  receive("connect", undefined)

  expect(socketEmit).toHaveBeenLastCalledWith(
    EVENTS.PLAYER.RECONNECT,
    expect.objectContaining({ automatic: true, previousSocketId: "socket-1" }),
  )
  receive(...stateReply(false))
  expect(sentAnswers()).toEqual([lostAnswer, lostAnswer])
  receive(...verdict("ok"))
  expect(answerStatus(container)).toBe("game:hud.answerSaved")

  connection.socket.id = "socket-3"
  receive("connect", undefined)
  expect(socketEmit).toHaveBeenLastCalledWith(
    EVENTS.PLAYER.RECONNECT,
    expect.objectContaining({ automatic: true, previousSocketId: "socket-2" }),
  )
})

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

it("keeps the answer locked when a state reply from before the answer arrives late", () => {
  const container = renderChoice()
  const tile = () => container.querySelectorAll('[data-testid="answer-btn-1"]')[0]!
  receive(...stateReply(false))
  act(() => tile().click())

  receive(...stateReply(false))
  expect(tile().disabled).toBe(true)
  receive(...stateReply(true))
  receive(...stateReply(false))
  expect(tile().disabled).toBe(true)
})

it("sends no answer between a connection loss and the server's current state", () => {
  useQuestionStore.getState().setQuestionStates({ current: 3, total: 5 })
  const container = renderChoice()
  const tap = () =>
    act(() => container.querySelectorAll('[data-testid="answer-btn-1"]')[0]!.click())

  setConnected(false)
  tap()
  setConnected(true)
  tap()
  expect(sentAnswers()).toEqual([])

  receive(...stateReply(false))
  tap()
  expect(sentAnswers()).toEqual([{ answerKey: 1, questionIndex: 2 }])
})

it("calls a slider answer submitted only once the server has it", () => {
  const slider: Parameters<typeof Answers>[0]["data"] = {
    ...choiceQuestion, type: "slider", min: 0, max: 10,
  }
  const container = renderPage(slider)
  // The slider is on screen.
  Object.assign(document, { elementFromPoint: () => byTestId(container, "slider-input") })
  const label = () => byTestId(container, "slider-submit").textContent
  expect(label()).toBe("game:slider.submit")

  setConnected(false, <PlayerPage />)
  expect(byTestId(container, "slider-submit").disabled).toBe(true)
  expect(label()).toBe("common:reconnecting")

  setConnected(true, <PlayerPage />)
  receive(...stateReply(false, { data: slider }))
  act(() => byTestId(container, "slider-submit").click())
  expect(label()).toBe("game:sending")

  // The connection drops before the server gets the answer.
  setConnected(false, <PlayerPage />)
  expect(label()).toBe("game:sending")
  setConnected(true, <PlayerPage />)
  connection.socket.id = "socket-3"
  receive(...stateReply(false, { data: slider }))
  expect(label()).toBe("game:sending")
  const [answer] = sentMessages()
  expect(sentMessages()).toEqual([answer, answer])

  receive(...verdict("ok"))
  expect(label()).toBe("game:slider.submitted")
})

it("reports an answer as saved only after the server has accepted it", () => {
  const container = renderPage({ serverSeq: 1, answerDeadlineAtServerMs: Date.now() + 20_000 })
  act(() => container.querySelectorAll('[data-testid="answer-btn-1"]')[0]!.click())
  expect(saved(container)).toHaveLength(0)

  // A receipt without the tap's id cannot confirm this answer.
  receive(EVENTS.PLAYER.ANSWER_ACK, { accepted: true })
  expect(saved(container)).toHaveLength(0)
  receive(...verdict("ok"))
  expect(saved(container)).toHaveLength(1)
})

it("orders the tiles as the question says, for players only", () => {
  const order = (container: DomNode) =>
    container.querySelectorAll("button").map((tile) => tile.getAttribute("data-testid"))
  const container = renderChoice({ displayOrder: [2, 0, 1] })
  expect(order(container)).toEqual(["answer-btn-2", "answer-btn-0", "answer-btn-1"])

  act(() =>
    activeRoot?.render(
      <GameAudienceContext.Provider value="presenter">
        <Answers data={{ ...choiceQuestion, displayOrder: [2, 0, 1] }} />
      </GameAudienceContext.Provider>,
    ),
  )
  expect(order(container)).toEqual(["answer-btn-0", "answer-btn-1", "answer-btn-2"])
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

  expect(container.querySelectorAll('[role="timer"]')[0]!.textContent).toBe("10")
  expect(container.textContent).toContain("10/30")
  expect(renders.map(({ mock }) => mock.calls.length)).toEqual([0, 0, 0])
})

it("does not parse the question and tile texts again when a tile is tapped", () => {
  const container = renderChoice({ question: "**Welche Stadt?**", answers: ["Basel", "*Bern*", "Genf"] })
  expect(ReactMarkdown).toHaveBeenCalled()
  vi.mocked(ReactMarkdown).mockClear()
  act(() => byTestId(container, "answer-btn-1").click())

  expect(byTestId(container, "answer-btn-1").disabled).toBe(true)
  expect(ReactMarkdown).not.toHaveBeenCalled()
})

const startedAt = 1_700_000_000_000

const byTestId = (container: DomNode, id: string) =>
  container.querySelectorAll(`[data-testid="${id}"]`)[0]!

it.each(["fill-blank", "matching"] as const)(
  "shuffles %s for each player and keeps the original selection after reconnect",
  (type) => {
    const options = ["Bern", "Basel", "Genf", "Luzern"]
    const data = {
      ...choiceQuestion,
      type,
      slotOptions: type === "fill-blank" ? [options] : undefined,
      matchItems: type === "matching" ? [{ label: "Stadt", options }] : undefined,
      questionStartAtServerMs: startedAt,
    }
    const container = renderPage(data)
    const select = () => byTestId(container, "slot-select-0")
    const visible = () => select().children.slice(1).map((option) => option.textContent)
    const order = visible()

    const orders = [order]
    for (const username of ["Ben", "Lea", "Noah", "Mia", "Lina"]) {
      act(() => usePlayerStore.getState().setPlayer({ username }))
      orders.push(visible())
    }
    expect(new Set(orders.map((order) => order.join(","))).size).toBeGreaterThan(1)
    expect(orders.some((order) => order.join(",") !== options.join(","))).toBe(true)

    act(() => usePlayerStore.getState().setPlayer({ username: "Ada" }))
    expect(visible()).toEqual(order)
    const position = order.findIndex((label, index) => label !== options[index])
    expect(position).toBeGreaterThanOrEqual(0)
    const originalIndex = options.indexOf(order[position]!)
    act(() => {
      select().value = select().children[position + 1]!.value
      select().dispatchEvent({ type: "change", bubbles: true })
    })

    setConnected(false, <PlayerPage />)
    setConnected(true, <PlayerPage />)
    receive(...stateReply(false, { data: structuredClone(data) }))
    expect(visible()).toEqual(order)
    expect(byTestId(container, "slot-submit").disabled).toBe(false)
    act(() => byTestId(container, "slot-submit").click())
    expect(sentAnswers()).toEqual([
      { answerKey: -1, answerText: JSON.stringify([originalIndex]), questionIndex: 2 },
    ])
    expect(useAnswerStore.getState().submittedChunks).toEqual([order[position]])

    act(() => activeRoot?.render(
      <GameAudienceContext.Provider value="display">
        <Answers data={data} />
      </GameAudienceContext.Provider>,
    ))
    const board = byTestId(container, "slot-board")
    expect(board.querySelectorAll("select")).toEqual([])
    const choices = type === "matching"
      ? board.querySelectorAll("li").slice(1)
      : board.querySelectorAll("li")[0]!.children.slice(1)
    expect(choices.map((choice) => choice.textContent)).toEqual(options)
  },
)

it("keeps the submitted sentence chunks intact for the reveal", () => {
  const container = renderChoice({
    ...choiceQuestion,
    type: "sentence-builder",
    shuffledChunks: ["Der Hund", "spielt"],
  })

  act(() => byTestId(container, "sentence-chunk-0").click())
  act(() => byTestId(container, "sentence-chunk-1").click())
  act(() => byTestId(container, "sentence-submit").click())

  expect(useAnswerStore.getState().submittedChunks).toEqual(["Der Hund", "spielt"])
  expect(socketEmit).toHaveBeenCalledWith(EVENTS.PLAYER.SELECTED_ANSWER, expect.objectContaining({
    data: expect.objectContaining({ answerText: "Der Hund spielt" }),
  }))
})

it.each([
  {
    type: "sentence-builder",
    shuffledChunks: ["Heute"],
    input: "sentence-chunk-0",
    submit: "sentence-submit",
  },
  {
    type: "sequencing",
    shuffledItems: SEQUENCING_ITEMS.slice(0, 1),
    input: "sequencing-item-0",
    submit: "sequencing-submit",
  },
  {
    type: "wortarten",
    tokens: ["Heute"],
    posSet: ["Adverb"],
    input: "wortarten-token-0",
    pick: "wortarten-pos-0-Adverb",
    submit: "wortarten-submit",
  },
  {
    type: "fill-blank",
    slotOptions: [["Heute", "Morgen"]],
    input: "slot-select-0",
    submit: "slot-submit",
  },
] satisfies Array<Partial<Parameters<typeof Answers>[0]["data"]> & {
  input: string
  pick?: string
  submit: string
}>)("preserves the $type draft on a replay of the same question", (scenario) => {
  const { input, submit, ...question } = scenario
  useQuestionStore.getState().setQuestionStates({ current: 1, total: 2 })
  const data = { ...choiceQuestion, ...question, questionStartAtServerMs: startedAt }
  const container = renderChoice(data)
  const submitButton = () => byTestId(container, submit)

  expect(submitButton().disabled).toBe(true)
  act(() => {
    const control = byTestId(container, input)
    if (data.type === "fill-blank") {
      control.value = "1"
      control.dispatchEvent({ type: "change", bubbles: true })
    } else {
      control.click()
    }
  })
  const pick = "pick" in scenario ? scenario.pick : undefined
  if (pick) act(() => byTestId(container.ownerDocument!.body, pick).click())

  expect(submitButton().disabled).toBe(false)
  expect(sentAnswers()).toEqual([])
  act(() => activeRoot?.render(<Answers data={structuredClone(data)} />))
  expect(submitButton().disabled).toBe(false)

  act(() => activeRoot?.render(
    <Answers data={{ ...data, questionStartAtServerMs: startedAt + 30_000 }} />,
  ))
  expect(submitButton().disabled).toBe(true)
})

it.each([
  ["sentence-builder", { shuffledChunks: ["Heute"] }, "sentence-submit"],
  ["sequencing", { shuffledItems: SEQUENCING_ITEMS.slice(0, 1) }, "sequencing-submit"],
  ["wortarten", { tokens: ["Heute"], posSet: ["Adverb"] }, "wortarten-submit"],
] satisfies Array<[Parameters<typeof Answers>[0]["data"]["type"], Partial<Parameters<typeof Answers>[0]["data"]>, string]>)("uses the themed text color for the %s submit button", (type, fields, submit) => {
  const container = renderChoice({ ...choiceQuestion, ...fields, type })
  expect(byTestId(container, submit).className.split(" ")).toContain("text-primary-contrast-text")
})

it("hides the previous child's text after a locked rejoin on the same device", () => {
  useQuestionStore.getState().setQuestionStates({ current: 1, total: 2 })
  const data = { ...choiceQuestion, type: "type-answer" as const, questionStartAtServerMs: startedAt }
  const container = renderChoice(data)
  const input = byTestId(container, "type-answer-input")
  const inputPropsKey = Object.keys(input).find((key) => key.startsWith("__reactProps"))!
  const inputProps = Reflect.get(input, inputPropsKey)
  act(() => inputProps.onChange({ target: { value: "Antwort von Ada" } }))
  act(() => byTestId(container, "type-answer-submit").click())
  expect(sentAnswers()).toEqual([
    { answerKey: -1, answerText: "Antwort von Ada", questionIndex: 0 },
  ])
  expect(useAnswerStore.getState().submittedText).toBe("Antwort von Ada")

  act(() => {
    usePlayerStore.getState().setPlayer({ username: "Ben" })
    useAnswerStore.getState().setAlreadyAnswered("game-1", true)
    activeRoot?.render(<Answers data={{ ...data }} />)
  })
  expect(byTestId(container, "type-answer-submit").disabled).toBe(true)

  act(() => activeRoot?.render(
    <Result
      audience="player"
      data={{
        correct: true,
        message: "game:result",
        points: 100,
        myPoints: 100,
        rank: 1,
        aheadOfMe: null,
        playerCount: 2,
      }}
    />,
  ))
  expect(container.textContent).not.toContain("Antwort von Ada")
  expect(useAnswerStore.getState().submittedText).toBeUndefined()
})

it("updates the timer on a mounted question replay before COOLDOWN", () => {
  const anchors = {
    questionStartAtServerMs: startedAt,
    serverNowMs: startedAt,
    answerDeadlineAtServerMs: startedAt + 20_000,
  }
  const container = renderChoice(anchors)
  const timer = () => container.querySelectorAll('[role="timer"]')[0]!.textContent

  expect(timer()).toBe("20")
  act(() => activeRoot?.render(
    <Answers data={{ ...choiceQuestion, ...anchors, serverNowMs: startedAt + 12_500 }} />,
  ))
  expect(timer()).toBe("8")
})

it("keeps the normal-mode timer moving offline using the ring deadline", () => {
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
    expect(timer()).toBe("19")
    act(() => vi.advanceTimersByTime(2000))
    expect(timer()).toBe("17")
    act(() => vi.advanceTimersByTime(25_000))
    expect(timer()).toBe("0")

    setConnected(true, <Answers data={question} />)
    receive(EVENTS.GAME.COOLDOWN, 12)
    expect(timer()).toBe("12")
  } finally {
    vi.useRealTimers()
  }
})

it("uses the extended deadline for both the seconds and the timer ring", () => {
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
  const ring = timer.querySelectorAll("[stroke-dashoffset]")[0]!
  expect(timer.textContent).toBe("30")
  expect(Number(ring.getAttribute("stroke-dashoffset"))).toBeCloseTo(
    Number(ring.getAttribute("stroke-dasharray")) / 4,
  )
})

it.each([
  ["reports no ack latency in normal mode, even after a low-latency game", undefined, 0],
  ["reports the ack latency in low-latency mode", 1, 1],
])("%s", (_title, serverSeq, reports) => {
  const container = renderPage()
  useLowLatencyStore.getState().setActive(true)
  receive(...status("SELECT_ANSWER", {
    ...choiceQuestion,
    serverSeq,
    serverNowMs: 1_700_000_000_000,
    answerDeadlineAtServerMs: 1_700_000_020_000,
  }))
  act(() => byTestId(container, "answer-btn-1").click())
  receiveAll(waiting, verdict("ok"))

  expect(
    socketEmit.mock.calls.filter(([event]) => event === EVENTS.METRICS.REPORT),
  ).toHaveLength(reports)
})

it.each([
  ["keeps the given answer for the reveal when the locked question mounts again", true, "game-1", 2, ["item-2"]],
  ["drops the previous question's answer when a new question mounts", false, "game-1", 1, undefined],
  ["drops the previous question's answer when a new locked question mounts", true, "game-1", 1, undefined],
  ["drops the previous game's answer when a locked question mounts", true, "old-game", 2, undefined],
])("%s", (_title, answered, gameId, questionNumber, kept) => {
  useQuestionStore.getState().setQuestionStates({ current: 2, total: 2 })
  useAnswerStore.getState().setAlreadyAnswered("game-1", answered)
  useAnswerStore.getState().setSubmissionScope(
    { gameId, username: "Ada", questionNumber },
    false,
  )
  useAnswerStore.getState().setSubmittedChunks(["item-2"])
  renderChoice({ type: "sequencing", shuffledItems: SEQUENCING_ITEMS })

  expect(useAnswerStore.getState().submittedChunks).toEqual(kept)
})

it("keeps the HUD live region mounted and announces only the saved answer", () => {
  const container = installAnswerDom()

  act(() => activeRoot?.render(<GameHud timer={20} answered={1} total={4} />))
  const [status] = container.querySelectorAll('[role="status"]')
  expect(status.textContent).toBe("")
  expect(container.textContent).toContain("1/4")

  act(() => activeRoot?.render(<GameHud timer={19} answered={2} total={4} />))
  expect(status.textContent).toBe("")

  act(() => activeRoot?.render(<GameHud timer={19} answered={2} total={4} submitted />))
  expect(container.querySelectorAll('[role="status"]')[0]).toBe(status)
  expect(status.textContent).toBe("game:hud.answerSaved")
})

it.each([
  {
    title: "shows a single solution when the submitted sequencing order matches",
    placed: ["Aufstehen", "Mittagessen", "Schlafen"],
    states: ["correct", "correct", "correct"],
  },
  {
    title: "marks each sequencing card correct or wrong when the order is only partly right",
    placed: ["Aufstehen", "Schlafen", "Mittagessen"],
    states: ["correct", "wrong", "wrong"],
  },
])("$title", ({ placed, states }) => {
  const container = installAnswerDom()
  submitSequencing(container, placed)

  const ids = placed.map((label) => {
    const item = SEQUENCING_ITEMS.find((entry) => entry.label === label)
    if (!item) throw new Error(label)
    return item.id
  })
  expect(useAnswerStore.getState().submittedChunks).toEqual(ids)

  const sent = socketEmit.mock.calls.at(-1)?.[1] as { data?: { answerText?: string } } | undefined
  expect(sent?.data?.answerText).toBe(JSON.stringify(ids))

  const correct = states.every((state) => state === "correct")
  act(() => activeRoot?.render(
    <Result
      audience="player"
      data={{
        correct,
        message: "game:result",
        points: 100,
        myPoints: 100,
        rank: 1,
        aheadOfMe: null,
        playerCount: 2,
        correctOrder: ["item-1", "item-2", "item-3"],
        items: SEQUENCING_ITEMS,
      }}
    />,
  ))
  const [order] = container.querySelectorAll('[aria-label="game:sequencing.yourOrder"]')
  if (correct) {
    expect(order).toBeUndefined()
    const chips = container.querySelectorAll("[class]").filter((card) =>
      card.tagName === "DIV" && card.className.split(" ").includes("bg-state-correct"),
    )
    expect(chips.map((card) => card.textContent)).toEqual(placed)
    return
  }
  const cards = order.children[0].children
  expect(cards.map((card) => card.textContent)).toEqual(placed.map(
    (label, i) => `${i + 1}. ${label}game:reveal.${states[i] === "correct" ? "partCorrect" : "partWrong"}`,
  ))
  for (const [index, card] of cards.entries()) {
    const opposite = states[index] === "correct" ? "wrong" : "correct"
    expect(card.className.split(" ")).toContain(`bg-state-${states[index]}`)
    expect(card.className.split(" ")).not.toContain(`bg-state-${opposite}`)
  }
})

describe("countdown ring after joining in the middle of a question", () => {
  // 4.1 of 20 seconds are left: the number shows 5.
  const midway = {
    questionStartAtServerMs: 1_000_000,
    serverNowMs: 1_015_900,
    answerDeadlineAtServerMs: 1_020_000,
  }
  const animate = vi.fn((_frames: { strokeDashoffset: number }[], _options: { duration: number }) => ({ cancel: vi.fn(), pause: vi.fn() }))
  const runs = () => animate.mock.calls.map(([, { duration }]) => Math.round(duration))

  let beforePaint: number[] = []
  const Joined = ({ data }: { data: object }) => {
    useLayoutEffect(() => {
      beforePaint = runs()
    }, [])
    return <Answers data={{ ...choiceQuestion, ...midway, ...data }} />
  }

  const join = (data: object) => {
    installAnswerDom()
    const create = document.createElementNS.bind(document) as (ns: string, tag: string) => Element
    Object.assign(document, {
      createElementNS: (ns: string, tag: string) => Object.assign(create(ns, tag), { animate }),
    })
    act(() => activeRoot?.render(<Joined data={data} />))
  }

  beforeEach(() => {
    vi.useFakeTimers()
    animate.mockClear()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it("runs once to the deadline across the server's ticks and follows an extension", () => {
    join({})
    expect(beforePaint).toEqual([4100])
    const [[start, end]] = animate.mock.calls[0]
    expect(1 - start.strokeDashoffset / end.strokeDashoffset).toBeCloseTo(4.1 / 20)

    act(() => void vi.advanceTimersByTime(100))
    receive(EVENTS.GAME.COOLDOWN, 4)
    act(() => void vi.advanceTimersByTime(1000))
    receive(EVENTS.GAME.COOLDOWN, 3)
    expect(runs()).toEqual([4100])

    receive(EVENTS.GAME.COOLDOWN, 13)
    expect(runs()).toEqual([4100, 13_000])
  })

  it("runs once to the deadline on the synced clock", () => {
    useLowLatencyStore.getState().setOffset(midway.serverNowMs - performance.now(), 10)
    join({ serverSeq: 1 })
    act(() => void vi.advanceTimersByTime(2000))
    expect(runs()).toEqual([4100])
  })
})
