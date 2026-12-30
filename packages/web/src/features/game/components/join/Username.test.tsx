import { createInstance, type i18n as I18nInstance } from "i18next"
import { act, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { I18nextProvider } from "react-i18next"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { EVENTS } from "@razzoozle/common/constants"
import errorsDe from "../../../../locales/de/errors.json"
import errorsFr from "../../../../locales/fr/errors.json"
import errorsIt from "../../../../locales/it/errors.json"
import gameDe from "../../../../locales/de/game.json"
import gameIt from "../../../../locales/it/game.json"
import commonDe from "../../../../locales/de/common.json"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { fetchWithAuth } from "@razzoozle/web/lib/api"

const REQUIRED = gameDe.usernameRequired
const TOO_SHORT = errorsDe.auth.usernameTooShort
const DUPLICATE = errorsDe.game.duplicateName
const GENERAL = gameDe.joinTimeout
const CLASS_GENERIC = gameDe.classJoin.error
const CLASS_NAME = "Anna"
const PIN = "🐱🐶🐭🐹"
const PIN_SYMBOLS = ["🐱", "🐶", "🐭", "🐹"]

const socketHarness = vi.hoisted(() => {
  const handlers = new Map<string, Set<(message: unknown, params?: unknown) => void>>()
  const listeners = new Set<() => void>()
  return {
    connected: true,
    emit: vi.fn(),
    sendBuffer: [] as { data: unknown[] }[],
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    setConnected(connected: boolean) {
      this.connected = connected
      for (const listener of listeners) listener()
    },
    fire(event: string, message: unknown, params?: unknown) {
      for (const cb of handlers.get(event) ?? []) cb(message, params)
    },
    reset() {
      handlers.clear()
      this.sendBuffer.length = 0
      this.connected = true
      this.emit.mockReset()
    },
    listen(event: string, cb: (message: unknown, params?: unknown) => void) {
      const set = handlers.get(event) ?? new Set<(message: unknown, params?: unknown) => void>()
      set.add(cb)
      handlers.set(event, set)
      return () => {
        set.delete(cb)
      }
    },
  }
})

const fetchFile = vi.fn(async (_url: string, _options?: RequestInit) => new Response("file"))
const search: { pin?: string } = {}

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  useNavigate: () => () => undefined,
  useSearch: () => search,
}))

const toastError = vi.hoisted(() => vi.fn())
vi.mock("react-hot-toast", () => ({ default: { error: toastError } }))
vi.mock("@razzoozle/web/lib/api", () => ({
  // PIN entry by paste does not need the emoji catalog.
  fetchWithAuth: vi.fn(() => new Promise(() => {})),
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => {
  const React = await import("react")
  return {
    useSocket: () => ({
      socket: { emit: socketHarness.emit, sendBuffer: socketHarness.sendBuffer },
      isConnected: React.useSyncExternalStore(
        socketHarness.subscribe,
        () => socketHarness.connected,
      ),
      connect: () => undefined,
    }),
    useEvent: (event: string, callback: (message: unknown) => void) => {
      React.useEffect(
        () => socketHarness.listen(event, callback),
        [event, callback],
      )
    },
  }
})

import { Route } from "@razzoozle/web/pages/(auth)/index"
import Username from "./Username"

const PlayerAuthPage = Route.options.component!

type DomNode = {
  nodeType: number
  nodeName: string
  tagName: string
  parentNode: DomNode | null
  ownerDocument: DomDocument
  children: DomNode[]
  value: string
  className: string
  style: { setProperty: () => void; getPropertyValue: () => string }
  focus: () => void
  contains?: (other: DomNode | null) => boolean
  appendChild: (child: DomNode) => DomNode
  insertBefore: (child: DomNode, before: DomNode | null) => DomNode
  removeChild: (child: DomNode) => DomNode
  setAttribute: (name: string, value: string) => void
  getAttribute: (name: string) => string | null
  removeAttribute: (name: string) => void
  hasAttribute: (name: string) => boolean
  setAttributeNS: (ns: string, name: string, value: string) => void
  addEventListener: () => void
  removeEventListener: () => void
  remove: () => void
  textContent: string
  defaultValue?: string
  type?: string
  name?: string
  checked?: boolean
  defaultChecked?: boolean
}

type DomDocument = {
  nodeType: number
  visibilityState: string
  activeElement: DomNode | null
  body: DomNode
  documentElement: DomNode
  defaultView: DomWindow
  getElementById: (id: string) => DomNode | null
  createElement: (tag: string) => DomNode
  createElementNS: (ns: string, tag: string) => DomNode
  createTextNode: (text: string) => DomNode
  createComment: (text: string) => DomNode
  addEventListener: () => void
  removeEventListener: () => void
}

type DomWindow = {
  document: DomDocument
  HTMLElement: new () => object
  Element: new () => object
  Node: new () => object
  HTMLIFrameElement: new () => object
  matchMedia: (query: string) => {
    matches: boolean
    media: string
    addEventListener: () => void
    removeEventListener: () => void
    addListener: () => void
    removeListener: () => void
  }
  getComputedStyle: () => { getPropertyValue: () => string }
  requestAnimationFrame: (cb: (time: number) => void) => number
  cancelAnimationFrame: (id: number) => void
  addEventListener: () => void
  removeEventListener: () => void
}

function createTextNode(text: string, owner: DomDocument, nodeType: number): DomNode {
  let value = text
  const node = {
    nodeType,
    nodeName: nodeType === 3 ? "#text" : "#comment",
    tagName: nodeType === 3 ? "#text" : "#comment",
    parentNode: null,
    ownerDocument: owner,
    children: [],
    value: "",
    className: "",
    style: { setProperty() {}, getPropertyValue: () => "" },
    focus() {},
    appendChild(child: DomNode) {
      return child
    },
    insertBefore(child: DomNode) {
      return child
    },
    removeChild(child: DomNode) {
      return child
    },
    setAttribute() {},
    getAttribute: () => null,
    removeAttribute() {},
    hasAttribute: () => false,
    setAttributeNS() {},
    addEventListener() {},
    removeEventListener() {},
    remove() {},
    get textContent() {
      return value
    },
    set textContent(next: string) {
      value = next ?? ""
    },
  } as DomNode
  Object.defineProperty(node, "nodeValue", {
    get: () => value,
    set: (next: string) => {
      value = next
    },
  })
  return node
}

function createElement(tag: string, owner: DomDocument): DomNode {
  const children: DomNode[] = []
  const attributes = new Map<string, string>()
  let storedText = ""
  const node = {
    nodeType: 1,
    nodeName: tag.toUpperCase(),
    tagName: tag.toUpperCase(),
    parentNode: null,
    ownerDocument: owner,
    children,
    value: "",
    defaultValue: "",
    className: "",
    type: tag === "input" ? "text" : "",
    name: "",
    checked: false,
    defaultChecked: false,
    style: { setProperty() {}, getPropertyValue: () => "" },
    focus() {
      owner.activeElement = node
    },
    contains(other: DomNode | null) {
      for (let ancestor = other; ancestor; ancestor = ancestor.parentNode) {
        if (ancestor === node) return true
      }
      return false
    },
    appendChild(child: DomNode) {
      child.parentNode = node
      children.push(child)
      return child
    },
    insertBefore(child: DomNode, before: DomNode | null) {
      child.parentNode = node
      const index = before ? children.indexOf(before) : -1
      if (index < 0) children.push(child)
      else children.splice(index, 0, child)
      return child
    },
    removeChild(child: DomNode) {
      const index = children.indexOf(child)
      if (index >= 0) children.splice(index, 1)
      child.parentNode = null
      return child
    },
    setAttribute(name: string, value: string) {
      attributes.set(name, String(value))
    },
    getAttribute(name: string) {
      return attributes.get(name) ?? null
    },
    removeAttribute(name: string) {
      attributes.delete(name)
    },
    hasAttribute(name: string) {
      return attributes.has(name)
    },
    setAttributeNS(_ns: string, name: string, value: string) {
      attributes.set(name, String(value))
    },
    addEventListener() {},
    removeEventListener() {},
    remove() {
      node.parentNode?.removeChild(node)
    },
    get textContent() {
      if (children.length === 0) return storedText
      return children.map((child) => child.textContent ?? "").join("")
    },
    set textContent(next: string) {
      storedText = next ?? ""
      children.splice(0, children.length)
    },
  } as DomNode
  Object.defineProperty(node, "firstChild", {
    get: () => children[0] ?? null,
  })
  Object.defineProperty(node, "lastChild", {
    get: () => children[children.length - 1] ?? null,
  })
  return node
}

function createDocument(): DomDocument {
  const win = {
    document: null!,
    HTMLElement: class HTMLElement { readonly tagName = "DIV" },
    Element: class Element { readonly tagName = "DIV" },
    Node: class Node { readonly nodeType = 1 },
    HTMLIFrameElement: class HTMLIFrameElement { readonly tagName = "IFRAME" },
    matchMedia: () => ({
      matches: false,
      media: "",
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
    }),
    getComputedStyle: () => ({ getPropertyValue: () => "" }),
    requestAnimationFrame: (cb: (time: number) => void) => setTimeout(() => cb(0), 0) as unknown as number,
    cancelAnimationFrame: (id: number) => clearTimeout(id),
    addEventListener() {},
    removeEventListener() {},
  } as DomWindow
  const doc = {
    nodeType: 9,
    visibilityState: "visible",
    activeElement: null,
    defaultView: win,
    body: null!,
    documentElement: null!,
    getElementById: (id: string) => findNode(doc.documentElement, (node) => node.getAttribute("id") === id),
    createElement: (_tag: string): DomNode => null!,
    createElementNS: (_ns: string, _tag: string): DomNode => null!,
    createTextNode: (_text: string): DomNode => null!,
    createComment: (_text: string): DomNode => null!,
    addEventListener() {},
    removeEventListener() {},
  } as DomDocument
  win.document = doc
  doc.body = createElement("body", doc)
  doc.documentElement = createElement("html", doc)
  doc.createElement = (tag: string) => createElement(tag, doc)
  doc.createElementNS = (_ns: string, tag: string) => createElement(tag, doc)
  doc.createTextNode = (text: string) => createTextNode(text, doc, 3)
  doc.createComment = (text: string) => createTextNode(text, doc, 8)
  doc.documentElement.appendChild(doc.body)
  return doc
}

function walk(node: DomNode, visit: (node: DomNode) => void) {
  visit(node)
  for (const child of node.children) walk(child, visit)
}

function findNode(root: DomNode, pred: (node: DomNode) => boolean): DomNode | null {
  let found: DomNode | null = null
  walk(root, (node) => {
    if (!found && pred(node)) found = node
  })
  return found
}

function reactHandler(node: DomNode, name: string): (event: unknown) => void {
  const propsKey = Object.keys(node).find((key) => key.startsWith("__reactProps"))
  const props = propsKey
    ? (node as unknown as Record<string, Record<string, unknown>>)[propsKey]
    : undefined
  const handler = props?.[name]
  if (typeof handler !== "function") {
    throw new Error(`missing ${name} on ${node.tagName}`)
  }
  return handler as (event: unknown) => void
}

let i18n: I18nInstance
let root: Root | null = null
let container: DomNode | null = null

beforeAll(async () => {
  i18n = createInstance()
  await i18n.init({
    lng: "de",
    fallbackLng: false,
    ns: ["game", "errors", "common"],
    defaultNS: "game",
    resources: {
      de: { game: gameDe, errors: errorsDe, common: commonDe },
      fr: { errors: errorsFr },
      it: { game: gameIt, errors: errorsIt },
    },
  })
})

beforeEach(() => {
  delete search.pin
  socketHarness.reset()
  toastError.mockReset()
  usePlayerStore.getState().reset()
  usePlayerStore.getState().setGameId("game-1")
  const doc = createDocument()
  vi.stubGlobal("document", doc)
  vi.stubGlobal("window", doc.defaultView)
  vi.stubGlobal("HTMLElement", doc.defaultView.HTMLElement)
  vi.stubGlobal("Element", doc.defaultView.Element)
  vi.stubGlobal("Node", doc.defaultView.Node)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  vi.stubGlobal("requestAnimationFrame", doc.defaultView.requestAnimationFrame)
  vi.stubGlobal("cancelAnimationFrame", doc.defaultView.cancelAnimationFrame)
})

afterEach(async () => {
  if (root) {
    act(() => {
      root?.unmount()
    })
  }
  root = null
  container = null
  usePlayerStore.getState().reset()
  vi.unstubAllGlobals()
  if (i18n.language !== "de") {
    await i18n.changeLanguage("de")
  }
})

function mount(node: ReactNode) {
  const doc = document as unknown as DomDocument
  container = doc.createElement("div")
  doc.body.appendChild(container)
  root = createRoot(container as unknown as HTMLElement)
  act(() => {
    root?.render(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>)
  })
}

it("keeps a linked PIN editable after a rejection and locks repeated submissions", () => {
  search.pin = "012345"
  mount(<PlayerAuthPage />)
  expect(socketHarness.emit).toHaveBeenCalledWith(EVENTS.PLAYER.JOIN, "012345")
  expect(container!.textContent).toContain(gameDe.join.checking)
  act(() => socketHarness.fire(EVENTS.GAME.ERROR_MESSAGE, "errors:game.notFound"))
  const digit = findNode(container!, (node) => node.getAttribute("data-testid") === "pin-input-digit-0")!
  expect(digit.value).toBe("0")
  expect(digit.getAttribute("aria-invalid")).toBe("true")
  expect(container!.textContent).toContain(gameDe.join.unknown)
  act(() => {
    reactHandler(digit, "onPaste")({ preventDefault: vi.fn(), clipboardData: { getData: () => "987 654" } })
  })
  expect(container!.textContent).not.toContain(gameDe.join.unknown)
  const form = findNode(container!, (node) => node.tagName === "FORM")!
  const send = () => reactHandler(form, "onSubmit")({ preventDefault: vi.fn() })
  act(send)
  act(send)
  expect(socketHarness.emit).toHaveBeenCalledTimes(2)
  expect(socketHarness.emit).toHaveBeenLastCalledWith(EVENTS.PLAYER.JOIN, "987654")
  act(() => socketHarness.fire(EVENTS.GAME.ERROR_MESSAGE, "errors:game.locked"))
  expect(container!.textContent).toContain(errorsDe.game.locked)
  expect(digit.getAttribute("aria-invalid")).toBeNull()
})

function inputNode(): DomNode {
  const found = findNode(container!, (node) => node.getAttribute("data-testid") === "username-input")
  if (!found) throw new Error("username input missing")
  return found
}

function errorNode(): DomNode | null {
  return findNode(container!, (node) => node.getAttribute("id") === "username-error")
}

function pressEnter() {
  reactHandler(inputNode(), "onKeyDown")({ key: "Enter" })
}

function typeName(value: string) {
  act(() => {
    reactHandler(inputNode(), "onChange")({ target: { value } })
  })
}

function submit() {
  const button = findNode(
    container!,
    (node) => node.getAttribute("data-testid") === "join-submit",
  )
  if (!button) throw new Error("join submit missing")
  act(() => {
    reactHandler(button, "onClick")({ type: "click" })
  })
}

function expectFieldError(message: string) {
  const error = errorNode()
  expect(error?.textContent).toBe(message)
  const input = inputNode()
  expect(input.getAttribute("aria-invalid")).toBe("true")
  expect(input.getAttribute("aria-describedby")).toBe("username-error")
  expect(error?.getAttribute("id")).toBe("username-error")
}

// A failure that is not about the name: announced and linked, but the name stays valid.
function expectJoinError(message: string) {
  expect(errorNode()?.textContent).toBe(message)
  expect(inputNode().getAttribute("aria-invalid")).not.toBe("true")
  expect(inputNode().getAttribute("aria-describedby")).toBe("username-error")
}

function selectClassName() {
  const option = findNode(container!, (node) => node.getAttribute("role") === "option")
  if (!option) throw new Error("roster option missing")
  act(() => {
    reactHandler(option, "onClick")({})
  })
}

function pasteClassPin(pin = PIN) {
  const group = findNode(container!, (node) => node.getAttribute("role") === "group")
  if (!group) throw new Error("pin group missing")
  act(() => {
    reactHandler(group, "onPaste")({
      preventDefault() {},
      clipboardData: { getData: () => pin },
    })
  })
}

function pinSlots(): DomNode[] {
  const slots: DomNode[] = []
  walk(container!, (node) => {
    const id = node.getAttribute("id")
    if (id?.startsWith("emoji-pin-") && id !== "emoji-pin-error") slots.push(node)
  })
  return slots
}

function classErrorNode(): DomNode | null {
  return findNode(container!, (node) => node.getAttribute("id") === "emoji-pin-error")
}

function mountClassJoin(displayName = CLASS_NAME) {
  usePlayerStore.getState().join("game-1", {
    klassen: true,
    roster: [{ studentId: 1, displayName, alreadyJoined: false }],
  })
  mount(<PlayerAuthPage />)
  selectClassName()
  pasteClassPin()
}

// The chosen name stands in its own line; the button only says "join" and is described by that line.
function expectSelectedName() {
  const line = findNode(container!, (node) => node.getAttribute("id") === "class-selected-name")
  expect(line?.textContent).toBe(CLASS_NAME)
  const button = findNode(
    container!,
    (node) => node.getAttribute("data-testid") === "class-join-submit",
  )
  expect(button?.textContent).toBe(gameDe.classJoin.submit)
  expect(button?.getAttribute("aria-describedby")).toBe("class-selected-name")
  expect(studentSearchNode()?.getAttribute("placeholder")).toBe(gameDe.nameSelect.searchPlaceholder)
}

function expectAttemptKept() {
  expect(pinSlots().map((slot) => slot.textContent).join("")).toBe(PIN)
  expectSelectedName()
}

function submitClassJoin() {
  const button = findNode(
    container!,
    (node) => node.getAttribute("data-testid") === "class-join-submit",
  )
  if (!button) throw new Error("class join submit missing")
  act(() => {
    reactHandler(button, "onClick")({ type: "click" })
  })
}

function expectClassLogin(username = CLASS_NAME) {
  expect(socketHarness.emit).toHaveBeenCalledWith(
    EVENTS.PLAYER.LOGIN,
    expect.objectContaining({
      gameId: "game-1",
      data: expect.objectContaining({
        username,
        studentId: 1,
        emojiPin: PIN_SYMBOLS,
      }),
    }),
  )
}

function beginClassAttempt() {
  mountClassJoin()
  submitClassJoin()
  expectClassLogin()
}

function alertNode(): DomNode | null {
  const alerts: DomNode[] = []
  walk(container!, (node) => {
    if (node.getAttribute("role") === "alert") alerts.push(node)
  })
  expect(alerts.length).toBeLessThanOrEqual(1)
  return alerts[0] ?? null
}

function studentSearchNode(): DomNode | null {
  return findNode(container!, (node) => node.getAttribute("id") === "student-search")
}

function expectAlertStyle(alert: DomNode | null) {
  expect(alert?.getAttribute("class")?.split(" ")).toEqual(
    expect.arrayContaining(["bg-state-wrong-soft", "text-field-ink"]),
  )
  expect(alert?.children[0]?.getAttribute("aria-hidden")).toBe("true")
}

function expectLinkedClassError(message: string) {
  const error = alertNode()
  expect(error?.textContent).toBe(message)
  expect(error?.getAttribute("id")).toBe("emoji-pin-error")
  expectAlertStyle(error)
  const slot = pinSlots()[0]
  expect(slot?.getAttribute("aria-describedby")).toBe("emoji-pin-error")
  expect(slot?.getAttribute("aria-invalid")).toBe("true")
  expect(studentSearchNode()?.getAttribute("aria-describedby")).toBeNull()
  expectAttemptKept()
  expect(toastError).not.toHaveBeenCalled()
}

describe("connection loss while joining", () => {
  const drop = () => act(() => socketHarness.setConnected(false))
  const restore = () => act(() => socketHarness.setConnected(true))
  const byTestId = (id: string) => findNode(container!, (node) => node.getAttribute("data-testid") === id)!

  it("keeps the name, holds back the login and allows an unconfirmed one again", () => {
    vi.useFakeTimers()
    try {
      mount(<Username />)
      typeName("Mias")
      act(pressEnter)
      drop()
      act(pressEnter)
      expect(socketHarness.emit).toHaveBeenCalledTimes(1)
      expect(byTestId("join-submit").hasAttribute("disabled")).toBe(true)
      expect(byTestId("join-submit").textContent).toBe(commonDe.reconnecting)
      // The lost attempt must not end in an error of its own.
      act(() => { vi.advanceTimersByTime(8000) })
      expect(errorNode()).toBeNull()

      restore()
      expect(inputNode().value).toBe("Mias")
      submit()
      expect(socketHarness.emit).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it("keeps the class list, the name and the emoji PIN", () => {
    beginClassAttempt()
    drop()
    const button = byTestId("class-join-submit")
    expect(button.hasAttribute("disabled")).toBe(true)
    expect(button.textContent).toBe(commonDe.reconnecting)
    restore()
    expectAttemptKept()
    submitClassJoin()
    expect(socketHarness.emit).toHaveBeenCalledTimes(2)
  })

  it("keeps a typed PIN and joins with a linked one again", () => {
    search.pin = "012345"
    mount(<PlayerAuthPage />)
    drop()
    expect(byTestId("join-submit").textContent).toBe(commonDe.reconnecting)
    restore()
    expect(socketHarness.emit).toHaveBeenCalledTimes(2)
    expect(socketHarness.emit).toHaveBeenLastCalledWith(EVENTS.PLAYER.JOIN, "012345")
    act(() => socketHarness.fire(EVENTS.GAME.ERROR_MESSAGE, "errors:game.notFound"))

    act(() => {
      reactHandler(byTestId("pin-input-digit-0"), "onPaste")({ preventDefault: vi.fn(), clipboardData: { getData: () => "987 654" } })
    })
    drop()
    const form = findNode(container!, (node) => node.tagName === "FORM")!
    act(() => reactHandler(form, "onSubmit")({ preventDefault: vi.fn() }))
    restore()
    expect(socketHarness.emit).toHaveBeenCalledTimes(2)
    expect(byTestId("pin-input-digit-0").value).toBe("9")
  })

  it("sends an unanswered linked PIN once per new connection, also after the timeout", () => {
    vi.useFakeTimers()
    try {
      search.pin = "012345"
      mount(<PlayerAuthPage />)
      const expectSent = (times: number) => {
        expect(socketHarness.emit).toHaveBeenCalledTimes(times)
        expect(socketHarness.emit).toHaveBeenLastCalledWith(EVENTS.PLAYER.JOIN, "012345")
      }
      const timeOut = () => act(() => { vi.advanceTimersByTime(8000) })
      // The line is dead before the socket notices.
      timeOut()
      expect(container!.textContent).toContain(GENERAL)
      drop()
      expectSent(1)
      restore()
      expectSent(2)
      expect(container!.textContent).not.toContain(GENERAL)
      timeOut()
      timeOut()
      expectSent(2)
      drop()
      restore()
      expectSent(3)

      // An answer ends it, also a late one.
      timeOut()
      act(() => socketHarness.fire(EVENTS.GAME.ERROR_MESSAGE, "errors:game.notFound"))
      drop()
      restore()
      expectSent(3)
    } finally {
      vi.useRealTimers()
    }
  })

  it("does not replace a PIN typed after the linked one timed out", () => {
    vi.useFakeTimers()
    try {
      search.pin = "012345"
      mount(<PlayerAuthPage />)
      act(() => { vi.advanceTimersByTime(8000) })
      act(() => {
        reactHandler(byTestId("pin-input-digit-0"), "onPaste")({ preventDefault: vi.fn(), clipboardData: { getData: () => "987 654" } })
      })
      drop()
      restore()
      expect(socketHarness.emit).toHaveBeenCalledTimes(1)
      expect(byTestId("pin-input-digit-0").value).toBe("9")
    } finally {
      vi.useRealTimers()
    }
  })

  const typePin = (value: string) => act(() => {
    reactHandler(byTestId("pin-input-digit-0"), "onPaste")({ preventDefault: vi.fn(), clipboardData: { getData: () => value } })
  })
  const submitPin = () => act(() => {
    const form = findNode(container!, (node) => node.tagName === "FORM")!
    reactHandler(form, "onSubmit")({ preventDefault: vi.fn() })
  })
  const linkedPinTimesOut = () => {
    search.pin = "012345"
    mount(<PlayerAuthPage />)
    act(() => { vi.advanceTimersByTime(8000) })
  }
  const linkedRoom = { gameId: "linked-room", inviteCode: "012345", klassen: true, roster: [{ studentId: 1, displayName: CLASS_NAME, alreadyJoined: false }] }
  const linkedError = () => act(() => socketHarness.fire(EVENTS.GAME.ERROR_MESSAGE, "errors:game.notFound", { inviteCode: "012345" }))

  it.each(["typed", "sent"])("ignores the late answer to a linked PIN after another one was %s", (step) => {
    vi.useFakeTimers()
    try {
      linkedPinTimesOut()
      typePin("987 654")
      if (step === "sent") submitPin()

      linkedError()
      act(() => socketHarness.fire(EVENTS.GAME.SUCCESS_ROOM, linkedRoom))
      expect(usePlayerStore.getState().gameId).not.toBe("linked-room")
      expect(byTestId("pin-input-digit-0").value).toBe("9")
      expect(errorNode()).toBeNull()
      expect(toastError).not.toHaveBeenCalled()

      if (step === "typed") submitPin()
      expect(byTestId("join-submit").getAttribute("aria-busy")).toBe("true")
      expect(socketHarness.emit).toHaveBeenLastCalledWith(EVENTS.PLAYER.JOIN, "987654")
      act(() => socketHarness.fire(EVENTS.GAME.SUCCESS_ROOM, { gameId: "typed-room", inviteCode: "987654" }))
      expect(usePlayerStore.getState().gameId).toBe("typed-room")

      // The name step is open now. It belongs to the typed room.
      expect(inputNode()).not.toBeNull()
      act(() => socketHarness.fire(EVENTS.GAME.SUCCESS_ROOM, linkedRoom))
      linkedError()
      expect(studentSearchNode()).toBeNull()
      expect(errorNode()).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it("still joins with the late answer to the linked PIN while no other one was typed", () => {
    vi.useFakeTimers()
    try {
      linkedPinTimesOut()
      act(() => socketHarness.fire(EVENTS.GAME.SUCCESS_ROOM, { gameId: "linked-room", inviteCode: "012345" }))
      expect(usePlayerStore.getState().gameId).toBe("linked-room")
    } finally {
      vi.useRealTimers()
    }
  })

  it("takes back a PIN that Socket.IO keeps for the next connection", () => {
    // With an overdue heartbeat the socket still says "connected" but buffers.
    socketHarness.emit.mockImplementation((...data: unknown[]) => { socketHarness.sendBuffer.push({ data }) })
    search.pin = "012345"
    mount(<PlayerAuthPage />)
    expect(socketHarness.emit).toHaveBeenCalledTimes(1)
    expect(socketHarness.sendBuffer).toEqual([])
    drop()
    restore()
    expect(socketHarness.emit).toHaveBeenCalledTimes(2)
  })
})

describe("Username", () => {
  it("sends one login on repeated Enter and allows retry after a room response", () => {
    mount(<Username />)
    typeName("Mias")
    act(() => {
      pressEnter()
      pressEnter()
    })
    expect(socketHarness.emit).toHaveBeenCalledTimes(1)

    act(() => socketHarness.fire(EVENTS.GAME.SUCCESS_ROOM, { gameId: "game-1" }))
    act(pressEnter)
    expect(socketHarness.emit).toHaveBeenCalledTimes(2)
  })

  it("announces repeated asynchronous rejections after Enter", () => {
    mount(<Username />)
    typeName("Mias")
    act(pressEnter)
    const reject = () => act(() => socketHarness.fire(EVENTS.GAME.ERROR_MESSAGE, "errors:game.locked"))
    reject()
    const firstAlert = alertNode()
    expect(firstAlert?.textContent).toBe(errorsDe.game.locked)
    expect(document.activeElement).toBe(inputNode())

    act(pressEnter)
    expect(alertNode()).toBeNull()
    reject()
    expect(alertNode()?.textContent).toBe(errorsDe.game.locked)
    expect(alertNode()).not.toBe(firstAlert)
  })

  it("allows retry after eight seconds and leaves status to the server on success", () => {
    vi.useFakeTimers()
    try {
      mount(<Username />)
      typeName("Mias")
      submit()
      act(() => { vi.advanceTimersByTime(8000) })
      expectJoinError(GENERAL)
      submit()
      expect(socketHarness.emit).toHaveBeenCalledTimes(2)
      act(() => socketHarness.fire(EVENTS.GAME.SUCCESS_JOIN, { gameId: "game-1" }))
      expect(usePlayerStore.getState().player?.username).toBe("Mias")
      expect(usePlayerStore.getState().status).toBeNull()
      act(() => { vi.advanceTimersByTime(8000) })
      expect(alertNode()).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it("shows usernameRequired when the field is empty", () => {
    mount(<Username />)
    submit()
    expectFieldError(REQUIRED)
    expect(socketHarness.emit).not.toHaveBeenCalled()
  })

  it("shows usernameTooShort for one character and keeps length 2 valid", () => {
    mount(<Username />)
    typeName("M")
    submit()
    expectFieldError(TOO_SHORT)
    expect(errorNode()?.textContent).not.toBe(REQUIRED)
    expect(socketHarness.emit).not.toHaveBeenCalled()

    typeName("Mi")
    submit()
    expect(errorNode()).toBeNull()
    expect(inputNode().getAttribute("aria-describedby")).toBeNull()
    expect(socketHarness.emit).toHaveBeenCalledWith(
      EVENTS.PLAYER.LOGIN,
      expect.objectContaining({
        gameId: "game-1",
        data: expect.objectContaining({ username: "Mi" }),
      }),
    )
  })

  it("counts one emoji as one character and does not log in", () => {
    mount(<Username />)
    typeName("\u0085😀\u0085")
    submit()
    expectFieldError(TOO_SHORT)
    expect(socketHarness.emit).not.toHaveBeenCalled()

    typeName("👍".repeat(21))
    submit()
    expectFieldError(errorsDe.auth.usernameTooLong)
    expect(socketHarness.emit).not.toHaveBeenCalled()

    const name = "👍".repeat(20)
    typeName(name)
    submit()
    expect(errorNode()).toBeNull()
    expect(socketHarness.emit).toHaveBeenCalledWith(
      EVENTS.PLAYER.LOGIN,
      expect.objectContaining({
        data: expect.objectContaining({ username: name }),
      }),
    )
  })

  it("translates an errors: key from game:errorMessage and falls back otherwise", () => {
    mount(<Username />)
    typeName("Mias")
    submit()
    expect(errorNode()).toBeNull()

    act(() => {
      socketHarness.fire(EVENTS.GAME.ERROR_MESSAGE, "errors:game.duplicateName")
    })
    expectFieldError(DUPLICATE)
    expect(errorNode()?.textContent).not.toBe(REQUIRED)

    typeName("Mina")
    submit()
    act(() => {
      socketHarness.fire(EVENTS.GAME.ERROR_MESSAGE, "plain server text")
    })
    expectJoinError(GENERAL)
    expect(errorNode()?.textContent).not.toBe(REQUIRED)
  })

  it("marks the name invalid only for errors about the name", () => {
    mount(<Username />)
    typeName("Mias")
    submit()
    act(() => socketHarness.fire(EVENTS.GAME.ERROR_MESSAGE, "errors:game.serverBusy"))
    expectJoinError(errorsDe.game.serverBusy)

    submit()
    act(() => socketHarness.fire(EVENTS.GAME.ERROR_MESSAGE, "errors:game.duplicateName"))
    expectFieldError(DUPLICATE)
  })

  it("uses the same join button as the class form", () => {
    mount(<Username />)
    const button = findNode(container!, (node) => node.getAttribute("data-testid") === "join-submit")
    expect(button?.textContent).toBe(gameDe.classJoin.submit)
  })

  it("puts a general error after the identifier and a name error at the name", () => {
    usePlayerStore.getState().join("game-1", { klassen: false, requireIdentifier: true })
    mount(<Username />)
    typeName("Mias")
    const identifier = findNode(container!, (node) => node.getAttribute("id") === "identifier")!
    act(() => reactHandler(identifier, "onChange")({ target: { value: "K-7" } }))
    const order = () => {
      const seen: string[] = []
      walk(container!, (node) => {
        const mark = node.getAttribute("id") ?? node.getAttribute("data-testid")
        if (mark === "identifier" || mark === "username-error" || mark === "join-submit") seen.push(mark)
      })
      return seen
    }

    submit()
    act(() => socketHarness.fire(EVENTS.GAME.ERROR_MESSAGE, "errors:game.serverBusy"))
    expect(order()).toEqual(["identifier", "username-error", "join-submit"])

    submit()
    act(() => socketHarness.fire(EVENTS.GAME.ERROR_MESSAGE, "errors:game.duplicateName"))
    expect(order()).toEqual(["username-error", "identifier", "join-submit"])
  })
})

describe("PlayerAuthPage error messages", () => {
  const fireError = (message: string) =>
    act(() => {
      socketHarness.fire(EVENTS.GAME.ERROR_MESSAGE, message)
    })

  it("collapses the roster on selection and restores it on demand", () => {
    mountClassJoin()
    const roster = findNode(container!, (node) => node.getAttribute("role") === "listbox")
    expect(roster?.tagName).toBeUndefined()
    expectSelectedName()
    act(() => reactHandler(studentSearchNode()!, "onKeyDown")({ key: "ArrowDown", preventDefault() {} }))
    const option = findNode(container!, (node) => node.getAttribute("role") === "option")
    expect(option?.getAttribute("aria-selected")).toBe("true")
  })

  it("moves on to the first empty PIN field after a name and keeps the picker closed", () => {
    mountClassJoin()
    expect(document.activeElement).toBe(pinSlots()[0])
    expect(findNode(container!, (node) => node.getAttribute("role") === "combobox")).toBeNull()

    // Correcting the name keeps the PIN and continues where it is incomplete.
    act(() => reactHandler(pinSlots()[2]!, "onKeyDown")({ key: "Backspace", preventDefault() {} }))
    act(() => reactHandler(studentSearchNode()!, "onClick")({}))
    selectClassName()
    expect(document.activeElement).toBe(pinSlots()[2])
    expect(pinSlots()[0]?.textContent).toBe(PIN_SYMBOLS[0])
  })

  it("starts a new search when typing after selecting a name with the keyboard", () => {
    usePlayerStore.getState().join("game-1", {
      klassen: true,
      roster: [
        { studentId: 1, displayName: CLASS_NAME, alreadyJoined: false },
        { studentId: 2, displayName: "Bruno", alreadyJoined: false },
      ],
    })
    mount(<PlayerAuthPage />)
    const search = studentSearchNode()!
    const roster = findNode(container!, (node) => node.getAttribute("role") === "listbox")!
    search.focus()
    act(() => reactHandler(search, "onKeyDown")({ key: "ArrowDown", preventDefault() {} }))
    act(() => reactHandler(roster, "onKeyDown")({ key: "Enter", preventDefault() {} }))
    expect(search.ownerDocument.activeElement).toBe(pinSlots()[0])

    act(() => reactHandler(search, "onChange")({ target: { value: search.value + "B" } }))

    const options: DomNode[] = []
    walk(container!, (node) => {
      if (node.getAttribute("role") === "option") options.push(node)
    })
    expect(options).toHaveLength(1)
    expect(options[0]?.textContent).toContain("Bruno")
    expect(search.value).toBe("B")
  })

  it.each(["A", "Christopher Zimmermann"])(
    "submits the roster name %s after the prefetch timer runs without a game file list",
    (name) => {
      vi.useFakeTimers()
      try {
        mountClassJoin(name)
        act(() => vi.runOnlyPendingTimers())
      } finally {
        vi.useRealTimers()
      }
      submitClassJoin()
      expectClassLogin(name)
    },
  )

  it("sends one class login per attempt and unlocks on rejection", () => {
    mountClassJoin()
    const button = findNode(container!, (node) => node.getAttribute("data-testid") === "class-join-submit")!
    act(() => {
      const click = reactHandler(button, "onClick")
      click({})
      click({})
    })
    expect(socketHarness.emit).toHaveBeenCalledTimes(1)
    expect(button.getAttribute("aria-busy")).toBe("true")
    expect(button.hasAttribute("disabled")).toBe(true)

    fireError("errors:game.locked")
    expect(button.hasAttribute("disabled")).toBe(false)
    submitClassJoin()
    expect(socketHarness.emit).toHaveBeenCalledTimes(2)
  })

  it("keeps emoji search focused while arrow keys choose an option", async () => {
    vi.mocked(fetchWithAuth).mockResolvedValueOnce(new Response(JSON.stringify([
      { emoji: "🐱", label: "katze" }, { emoji: "🐶", label: "hund" },
    ])))
    mountClassJoin()
    await act(async () => reactHandler(pinSlots()[0]!, "onClick")({}))
    const search = findNode(container!, (node) => node.getAttribute("role") === "combobox")!
    expect(search?.tagName).toBe("INPUT")
    expect(search.getAttribute("aria-label")).toBe(gameDe.emojiPin.pickerLabel)
    expect(search.getAttribute("aria-expanded")).toBe("true")
    const list = findNode(container!, (node) => node.getAttribute("id") === search.getAttribute("aria-controls"))!
    expect(list.getAttribute("role")).toBe("listbox")
    const [cat, dog] = list.children
    expect(dog?.getAttribute("role")).toBe("option")
    expect(dog?.getAttribute("tabindex")).toBe("-1")
    expect(dog?.getAttribute("aria-posinset")).toBe("2")
    expect(dog?.getAttribute("aria-setsize")).toBe("2")

    const press = (key: string) => act(() => reactHandler(search, "onKeyDown")({ key, preventDefault() {} }))
    search.focus()
    press("ArrowDown")
    expect(search.getAttribute("aria-activedescendant")).toBe(cat?.getAttribute("id"))
    press("ArrowDown")
    expect(search.getAttribute("aria-activedescendant")).toBe(dog?.getAttribute("id"))
    expect(document.activeElement).toBe(search)
    act(() => reactHandler(search, "onKeyDown")({
      key: "Enter", nativeEvent: { isComposing: true }, preventDefault() {},
    }))
    expect(pinSlots()[0]?.textContent).not.toBe("🐶")
    press("Enter")
    expect(pinSlots()[0]?.textContent).toBe("🐶")
    expect(document.activeElement).toBe(pinSlots()[0])
  })

  it("retries a malformed emoji response and populates the picker", async () => {
    vi.mocked(fetchWithAuth)
      .mockResolvedValueOnce(new Response(JSON.stringify([null])))
      .mockResolvedValueOnce(new Response(JSON.stringify([{ emoji: "🐱", label: "cat" }])))
    mountClassJoin()
    await act(async () => reactHandler(pinSlots()[0]!, "onClick")({}))
    const error = findNode(container!, (node) => node.getAttribute("role") === "alert")
    expect(error?.textContent).toBe(gameDe.emojiPin.loadFailed)
    expect(container?.textContent).not.toContain(gameDe.emojiPin.noResults)
    const retry = findNode(container!, (node) => node.tagName === "BUTTON" && !!node.parentNode?.children.includes(error!))!
    await act(async () => reactHandler(retry, "onClick")({}))
    const option = findNode(container!, (node) => node.getAttribute("role") === "option")
    expect(option?.textContent).toBe("🐱")
  })

  it("moves through the emoji grid by row and by symbol", async () => {
    const symbols = ["🐱", "🐶", "🐭", "🐹", "🐰", "🦊", "🐻"]
    vi.mocked(fetchWithAuth).mockResolvedValueOnce(
      new Response(JSON.stringify(symbols.map((emoji) => ({ emoji, label: emoji })))),
    )
    mountClassJoin()
    await act(async () => reactHandler(pinSlots()[0]!, "onClick")({}))
    const search = findNode(container!, (node) => node.getAttribute("role") === "combobox")!
    const list = findNode(container!, (node) => node.getAttribute("id") === search.getAttribute("aria-controls"))!
    expect(list.children[0]?.getAttribute("aria-label")).toBe(gameDe.emojiPin.names["🐱"])
    const press = (key: string) => {
      const preventDefault = vi.fn()
      act(() => reactHandler(search, "onKeyDown")({ key, preventDefault }))
      return preventDefault
    }
    const active = () => list.children.findIndex((option) => option.getAttribute("aria-selected") === "true")
    // Without a chosen symbol the key moves the text cursor of the search.
    expect(press("ArrowRight")).not.toHaveBeenCalled()
    const path = ["ArrowDown", "ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"].map((key) => {
      press(key)
      return active()
    })
    expect(path).toEqual([0, 1, 6, 5, 0])
  })

  it("does not open the keyboard when a slot is tapped on a touch screen", async () => {
    vi.stubGlobal("window", Object.assign(window, {
      matchMedia: (query: string) => ({ matches: query === "(pointer: coarse)" }),
    }))
    mountClassJoin()
    const slot = pinSlots()[0]!
    const search = () => findNode(container!, (node) => node.getAttribute("role") === "combobox")
    slot.focus()
    act(() => reactHandler(slot, "onClick")({}))
    expect(search()).not.toBeNull()
    expect(document.activeElement).toBe(slot)

    act(() => reactHandler(slot, "onKeyDown")({ key: "Enter", preventDefault() {} }))
    expect(document.activeElement).toBe(search())
  })

  it("brings the loaded symbols into view while the focus is on the tapped slot", async () => {
    vi.stubGlobal("window", Object.assign(window, {
      matchMedia: (query: string) => ({ matches: query === "(pointer: coarse)" }),
    }))
    let load = (_response: Response) => {}
    vi.mocked(fetchWithAuth).mockReturnValueOnce(new Promise((resolve) => { load = resolve }))
    mountClassJoin()
    const slot = pinSlots()[0]!
    slot.focus()
    act(() => reactHandler(slot, "onClick")({}))
    const search = findNode(container!, (node) => node.getAttribute("role") === "combobox")!
    const picker = findNode(container!, (node) =>
      node !== container && (node.children as unknown[]).some((child) =>
        (child as { children?: unknown[] }).children?.includes(search)))!
    const scrollIntoView = vi.fn()
    Object.assign(picker, { scrollIntoView })
    await act(async () => load(new Response(JSON.stringify([{ emoji: "🐱", label: "cat" }]))))
    expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: "nearest" })
  })

  it("shows an unstructured join error only as the general field message", () => {
    usePlayerStore.getState().join("game-1", { klassen: false })
    mount(<PlayerAuthPage />)
    typeName("Mias")
    submit()

    fireError("plain server text")
    expectJoinError(GENERAL)
    expect(toastError).not.toHaveBeenCalled()
  })

  it("keeps the toast in the PIN step", () => {
    mount(<PlayerAuthPage />)
    fireError("errors:game.duplicateName")
    expect(toastError.mock.calls).toEqual([[DUPLICATE]])
  })

  it("keeps the class attempt and hides credential oracles", () => {
    beginClassAttempt()
    fireError("errors:game.invalidCredentials")
    expectLinkedClassError(CLASS_GENERIC)
    expect(container?.textContent).not.toContain(errorsDe.game.invalidCredentials)

    fireError("errors:game.duplicateName")
    expectLinkedClassError(CLASS_GENERIC)
    expect(container?.textContent).not.toContain(DUPLICATE)
  })

  it("shows and updates the class PIN wait without marking the PIN wrong", () => {
    vi.useFakeTimers()
    try {
      beginClassAttempt()
      act(() => socketHarness.fire(EVENTS.GAME.ERROR_MESSAGE, "errors:game.classPinLocked", { retryAfterSeconds: 121 }))

      const visibleWait = () => {
        const alert = alertNode()!
        return findNode(alert, (node) => node.tagName === "SPAN" && node.getAttribute("aria-hidden") === "true")?.textContent
      }
      expect(visibleWait()).toBe("Zu viele Versuche. Warte noch 3\u00a0Minuten oder frag vorne nach.")
      expectAttemptKept()
      expect(pinSlots()[0]?.getAttribute("aria-invalid")).toBe("false")
      expect(toastError).not.toHaveBeenCalled()
      act(() => vi.advanceTimersByTime(1_000))
      expect(visibleWait()).toBe("Zu viele Versuche. Warte noch 2\u00a0Minuten oder frag vorne nach.")
      act(() => vi.advanceTimersByTime(60_000))
      expect(visibleWait()).toBe("Zu viele Versuche. Warte noch 1\u00a0Minute oder frag vorne nach.")
      act(() => vi.advanceTimersByTime(60_000))
      expect(alertNode()).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it.each([
    ["errors:game.alreadyJoined", errorsDe.game.alreadyJoined],
    ["errors:game.locked", errorsDe.game.locked],
    ["errors:game.gameFull", errorsDe.game.gameFull],
    ["errors:game.gameEnded", errorsDe.game.gameEnded],
    ["errors:game.notFound", errorsDe.game.notFound],
    ["errors:game.expired", errorsDe.game.expired],
    ["errors:game.invalidPayload", errorsDe.game.invalidPayload],
    ["errors:game.serverBusy", errorsDe.game.serverBusy],
  ] as const)("names %s with its own text", (key, copy) => {
    beginClassAttempt()
    fireError(key)
    expectLinkedClassError(copy)
    expect(container?.textContent).not.toContain(CLASS_GENERIC)
  })

  it("distinguishes an expired game from an ended game in Italian", async () => {
    beginClassAttempt()
    await act(async () => {
      await i18n.changeLanguage("it")
    })
    fireError("errors:game.expired")
    expect(alertNode()?.textContent).toBe("Partita scaduta")
    fireError("errors:game.gameEnded")
    expect(alertNode()?.textContent).toBe("La partita è terminata")
  })

  it.each([
    "errors:game.notARealKey",
    "errors:game.invalidAnswer",
    "plain server text",
  ])("uses the general join message for %s", (message) => {
    beginClassAttempt()
    fireError(message)
    expectLinkedClassError(GENERAL)
  })

  it("clears the class alert on resubmit and announces the same rejection again", () => {
    beginClassAttempt()
    fireError("errors:game.locked")
    expectLinkedClassError(errorsDe.game.locked)
    const firstAlert = classErrorNode()

    submitClassJoin()
    expect(alertNode()).toBeNull()
    expectAttemptKept()
    expect(socketHarness.emit).toHaveBeenCalledTimes(2)
    expectClassLogin()

    fireError("errors:game.locked")
    expectLinkedClassError(errorsDe.game.locked)
    expect(classErrorNode()).not.toBe(firstAlert)
  })

  it("clears the class alert when the PIN or the name changes", () => {
    beginClassAttempt()
    fireError("errors:game.invalidCredentials")
    expectLinkedClassError(CLASS_GENERIC)
    pasteClassPin("🐸🐶🐭🐹")
    expect(alertNode()).toBeNull()
    expect(pinSlots()[0]?.getAttribute("aria-invalid")).toBe("false")

    fireError("errors:game.invalidCredentials")
    expect(alertNode()?.textContent).toBe(CLASS_GENERIC)
    act(() => reactHandler(studentSearchNode()!, "onKeyDown")({ key: "ArrowDown", preventDefault() {} }))
    selectClassName()
    expect(alertNode()).toBeNull()
  })

  it("sends the edited class PIN and announces the generic rejection again", () => {
    beginClassAttempt()
    fireError("errors:game.invalidCredentials")
    expectLinkedClassError(CLASS_GENERIC)
    const firstAlert = alertNode()

    pasteClassPin("🐸🐶🐭🐹")
    submitClassJoin()
    expect(alertNode()).toBeNull()
    expect(socketHarness.emit).toHaveBeenCalledTimes(2)
    expect(socketHarness.emit).toHaveBeenLastCalledWith(EVENTS.PLAYER.LOGIN, expect.objectContaining({
      data: expect.objectContaining({ studentId: 1, emojiPin: ["🐸", "🐶", "🐭", "🐹"] }),
    }))

    fireError("errors:game.invalidCredentials")
    const retryAlert = alertNode()
    expect(retryAlert?.textContent).toBe(CLASS_GENERIC)
    expect(retryAlert).not.toBe(firstAlert)
    expect(pinSlots()[0]?.getAttribute("aria-describedby")).toBe("emoji-pin-error")
    expect(toastError).not.toHaveBeenCalled()
  })

  it("retranslates a class rejection when the language changes", async () => {
    beginClassAttempt()
    fireError("errors:game.locked")
    expectLinkedClassError(errorsDe.game.locked)

    await act(async () => {
      await i18n.changeLanguage("fr")
    })
    expect(classErrorNode()?.textContent).toBe(errorsFr.game.locked)
  })

  it("keeps class mode for an empty roster and shows the server reason", () => {
    usePlayerStore.getState().join("game-1", { klassen: true, roster: [] })
    mount(<PlayerAuthPage />)

    expect(
      findNode(container!, (node) => node.getAttribute("data-testid") === "username-input"),
    ).toBeNull()
    // One message and nothing to operate.
    expect(container?.textContent).toBe(gameDe.nameSelect.empty)
    expect(findNode(container!, (node) => node.getAttribute("role") === "status")?.textContent)
      .toBe(gameDe.nameSelect.empty)
    expect(findNode(container!, (node) => ["INPUT", "BUTTON"].includes(node.tagName))).toBeNull()

    fireError("errors:game.invalidCredentials")
    const generic = alertNode()
    expect(generic?.getAttribute("id")).toBe("class-roster-error")
    expect(generic?.textContent).toBe(CLASS_GENERIC)
    expect(container?.textContent).not.toContain(errorsDe.game.invalidCredentials)
    expectAlertStyle(generic)

    fireError("errors:game.notFound")
    expect(alertNode()?.getAttribute("id")).toBe("class-roster-error")
    expect(alertNode()?.textContent).toBe(errorsDe.game.notFound)
    expect(toastError).not.toHaveBeenCalled()
    expect(socketHarness.emit).not.toHaveBeenCalled()
  })

  it("tells a search without a hit apart from an empty class", () => {
    usePlayerStore.getState().join("game-1", {
      klassen: true,
      roster: [{ studentId: 1, displayName: CLASS_NAME, alreadyJoined: false }],
    })
    mount(<PlayerAuthPage />)
    act(() => reactHandler(studentSearchNode()!, "onChange")({ target: { value: "ZZZ" } }))
    const status = findNode(container!, (node) => node.getAttribute("role") === "status")
    expect(status?.textContent).toBe(gameDe.nameSelect.noMatch)
    expect(status?.textContent).not.toBe(gameDe.nameSelect.empty)
  })


  it("shows the cause once before PIN entry when the roster has names", () => {
    usePlayerStore.getState().join("game-1", {
      klassen: true,
      roster: [{ studentId: 1, displayName: CLASS_NAME, alreadyJoined: false }],
    })
    mount(<PlayerAuthPage />)
    fireError("errors:game.notFound")
    expect(findNode(container!, (node) => node.getAttribute("id") === "student-search")).not.toBeNull()
    expect(alertNode()?.textContent).toBe(errorsDe.game.notFound)
    expect(studentSearchNode()?.getAttribute("aria-describedby")).toBe("class-roster-error")
    expect(toastError).not.toHaveBeenCalled()
  })
})

describe("PlayerAuthPage game prefetch", () => {
  const files = ["/assets/game.js", "/assets/answers.js"]
  beforeEach(() => {
    fetchFile.mockClear()
    vi.stubGlobal("fetch", fetchFile)
    const manifest = document.createElement("script")
    manifest.setAttribute("id", "game-files")
    manifest.textContent = JSON.stringify(files)
    document.body.appendChild(manifest)
  })

  it("fetches the game files at idle after the room accepts the code", async () => {
    const requestIdleCallback = vi.fn((_callback: () => void) => 1)
    Object.assign(window, { requestIdleCallback, cancelIdleCallback: vi.fn() })
    mount(<PlayerAuthPage />)
    expect(requestIdleCallback).not.toHaveBeenCalled()

    act(() => socketHarness.fire(EVENTS.GAME.SUCCESS_ROOM, { gameId: "accepted-room" }))
    expect(requestIdleCallback).toHaveBeenCalledTimes(1)
    expect(fetchFile).not.toHaveBeenCalled()

    // A failed request must not surface anywhere: vitest reports unhandled rejections.
    fetchFile.mockRejectedValueOnce(new TypeError("offline"))
    requestIdleCallback.mock.calls[0]![0]()
    expect(fetchFile.mock.calls.map(([url]) => url)).toEqual(files)
    await new Promise((resolve) => setTimeout(resolve))
    expect(inputNode()).not.toBeNull()
  })

  it("fetches the game files with a timer on browsers without requestIdleCallback", () => {
    vi.useFakeTimers()
    try {
      mount(<PlayerAuthPage />)
      act(() => socketHarness.fire(EVENTS.GAME.SUCCESS_ROOM, "accepted-room"))
      expect(fetchFile).not.toHaveBeenCalled()

      act(() => vi.runOnlyPendingTimers())
      expect(fetchFile.mock.calls.map(([url]) => url)).toEqual(files)
    } finally {
      vi.useRealTimers()
    }
  })
})
