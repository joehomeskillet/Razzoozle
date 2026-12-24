import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, expect, it, vi } from "vitest"
import { useAnswerStore } from "../../stores/answer"
import { usePlayerStore } from "../../stores/player"
import Answers from "./Answers"
import Result from "./Result"

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useEvent: vi.fn(),
  useSocket: () => ({ socket: { emit: socketEmit } }),
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

vi.mock("use-sound", () => ({
  default: () => [vi.fn(), { stop: vi.fn() }],
}))

vi.mock("../../stores/player", async (importOriginal) => {
  const { usePlayerStore: store } = await importOriginal<typeof import("../../stores/player")>()
  return {
    usePlayerStore: Object.assign((select = (state: ReturnType<typeof store.getState>) => state) => select(store.getState()), store),
  }
})

vi.mock("../../stores/answer", async (importOriginal) => {
  const { useAnswerStore: store } = await importOriginal<typeof import("../../stores/answer")>()
  return {
    useAnswerStore: Object.assign((select: (state: ReturnType<typeof store.getState>) => unknown) => select(store.getState()), store),
  }
})

const socketEmit = vi.hoisted(() => vi.fn())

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
    if (selector === "button") return element.tagName === "BUTTON"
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
    innerWidth: 390,
    innerHeight: 844,
    document: null as unknown as DomDoc,
    HTMLElement: class HTMLElement {},
    HTMLIFrameElement: class HTMLIFrameElement {},
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    getComputedStyle: () => ({ getPropertyValue: () => "" }),
    matchMedia: (query: string) => ({
      matches: false,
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
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  const container = doc.createElement("div")
  doc.body.appendChild(container)
  activeRoot = createRoot(container as unknown as HTMLElement)
  return container
}

function sequencingCards(html: string): Array<{ position: number; label: string; state: "correct" | "wrong" }> {
  const marker = 'class="tabular-nums opacity-70">'
  const cards: Array<{ position: number; label: string; state: "correct" | "wrong" }> = []
  let from = 0
  while (from < html.length) {
    const at = html.indexOf(marker, from)
    if (at < 0) break
    const innerOpen = html.lastIndexOf("<span", at)
    const outerOpen = innerOpen > 0 ? html.lastIndexOf("<span", innerOpen - 1) : -1
    const outerTagEnd = outerOpen >= 0 ? html.indexOf(">", outerOpen) : -1
    if (innerOpen < 0 || outerOpen < 0 || outerTagEnd < 0 || outerTagEnd >= innerOpen) {
      throw new Error("sequencing card is missing its own wrapper")
    }
    const outerTag = html.slice(outerOpen, outerTagEnd)
    const correct = outerTag.includes("bg-[var(--state-correct)]")
    const wrong = outerTag.includes("bg-[var(--state-wrong)]")
    if (correct === wrong) {
      throw new Error("sequencing card is missing its own state class")
    }
    const after = html.slice(at + marker.length)
    const numberEnd = after.indexOf("</span>")
    const labelEnd = after.indexOf("<", numberEnd + "</span>".length)
    const position = Number(after.slice(0, numberEnd).replace(".", ""))
    const label = after.slice(numberEnd + "</span>".length, labelEnd)
    cards.push({
      position,
      label,
      state: correct ? "correct" : "wrong",
    })
    from = at + marker.length
  }
  return cards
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
  useAnswerStore.getState().setAlreadyAnswered(null, false)
  useAnswerStore.getState().setSubmittedChunks(undefined)
})

it("shows the Pyramid confidence wager for a player who reconnects after answering", () => {
  vi.stubGlobal("localStorage", { getItem: () => "test-token" })
  const player = usePlayerStore.getState()
  player.setGameId("game-1")
  player.setPlayer({ username: "Ada" })
  player.receivePyramidExperienceTransition({
    mode: "pyramidClimb",
    phase: "question",
    revision: 1,
    payload: {
      mode: "pyramid",
      data: {
        stepCount: 9,
        background: { seed: "1", recipeVersion: 1 },
        teamSteps: [
          { teamId: "blue", name: "Blue", rank: 1, score: 10, step: 1, delta: 1, answeredCount: 1, memberCount: 1 },
        ],
      },
    },
  })
  useAnswerStore.getState().setAlreadyAnswered("game-1", true)

  const markup = renderToStaticMarkup(
    <Answers data={{ question: "Which answer?", answers: ["A", "B"], time: 20, totalPlayer: 1 }} />,
  )
  expect(markup).toContain('data-testid="pyramid-confidence-selector"')
})

it.each([
  {
    title: "marks every sequencing card correct when the submitted order matches",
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

  act(() => activeRoot?.unmount())
  activeRoot = null
  vi.unstubAllGlobals()

  const html = renderToStaticMarkup(
    <Result
      audience="player"
      data={{
        correct: states.every((state) => state === "correct"),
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
  )
  const cards = sequencingCards(html)
  expect(cards.map((card) => card.label)).toEqual(placed)
  expect(cards.map((card) => card.state)).toEqual(states)
})
