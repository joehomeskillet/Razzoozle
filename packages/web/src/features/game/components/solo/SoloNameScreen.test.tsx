import { createInstance, type i18n as I18nInstance } from "i18next"
import { act, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { I18nextProvider } from "react-i18next"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { EVENTS } from "@razzoozle/common/constants"
import { soloScoreSubmitValidator } from "@razzoozle/common/validators/solo"
import { socketClient } from "@razzoozle/web/features/game/contexts/socket-context"
import { useSoloStore } from "@razzoozle/web/features/game/stores/solo"
import errorsDe from "../../../../locales/de/errors.json"
import gameDe from "../../../../locales/de/game.json"
import joinDe from "../../../../locales/de/join.json"

const REQUIRED = joinDe.usernameRequired
const TOO_SHORT = joinDe.auth.usernameTooShort

import NameScreen from "./SoloNameScreen"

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
    getBoundingClientRect: () => ({ bottom: 0 }),
    querySelector: () => null,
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
const onStart = vi.fn()

beforeAll(async () => {
  i18n = createInstance()
  await i18n.init({
    lng: "de",
    fallbackLng: false,
    ns: ["game", "errors"],
    defaultNS: "game",
    fallbackNS: "join",
    resources: { de: { game: gameDe, errors: errorsDe, join: joinDe } },
  })
})

beforeEach(() => {
  onStart.mockReset()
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

afterEach(() => {
  if (root) {
    act(() => {
      root?.unmount()
    })
  }
  root = null
  container = null
  vi.unstubAllGlobals()
  useSoloStore.getState().reset()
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

function inputNode(): DomNode {
  const found = findNode(container!, (node) => node.tagName === "INPUT")
  if (!found) throw new Error("name input missing")
  return found
}

function errorNode(): DomNode | null {
  return findNode(container!, (node) => node.getAttribute("id") === "name-error")
}

function typeName(value: string) {
  act(() => {
    reactHandler(inputNode(), "onChange")({ target: { value } })
  })
}

function submit() {
  const form = findNode(container!, (node) => node.tagName === "FORM")
  if (!form) throw new Error("name form missing")
  // Browsers fire no submit event while a typed value is below minLength. The
  // real Enter key is covered by __tests__/e2e/native-input.spec.ts.
  const { length } = inputNode().value
  const minLength = Number(inputNode().getAttribute("minLength"))
  if (!form.hasAttribute("noValidate") && length > 0 && length < minLength) {
    return
  }
  act(() => {
    reactHandler(form, "onSubmit")({ preventDefault() {} })
  })
}

function expectFieldError(message: string) {
  const error = errorNode()
  expect(error?.textContent).toBe(message)
  const input = inputNode()
  expect(input.getAttribute("aria-invalid")).toBe("true")
  expect(input.getAttribute("aria-describedby")).toBe("name-error")
  expect(error?.getAttribute("id")).toBe("name-error")
}

describe("SoloNameScreen", () => {
  it("shows usernameRequired when the field is empty", () => {
    mount(<NameScreen subject="Mathe" onStart={onStart} />)
    submit()
    expectFieldError(REQUIRED)
    expect(onStart).not.toHaveBeenCalled()
  })

  it("shows usernameTooShort for one character and keeps length 2 valid", () => {
    mount(<NameScreen subject="Mathe" onStart={onStart} />)
    typeName("M")
    submit()
    expectFieldError(TOO_SHORT)
    expect(errorNode()?.textContent).not.toBe(REQUIRED)
    expect(onStart).not.toHaveBeenCalled()

    typeName("Mi")
    submit()
    expect(errorNode()).toBeNull()
    expect(inputNode().getAttribute("aria-describedby")).toBeNull()
    expect(onStart).toHaveBeenCalledWith("Mi")
  })

  it("counts one emoji as one character, then saves a two-scalar name", async () => {
    const quizId = "quiz-emoji"
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ correct: true, points: 3 }))
      .mockResolvedValueOnce(Response.json({ leaderboard: [{ playerName: "👍a", score: 3 }] }))
    vi.stubGlobal("fetch", fetchMock)
    useSoloStore.setState({
      quizzId: quizId,
      mode: "ranked",
      phase: "name",
      questions: [{ question: "Pick one", type: "choice", answers: ["A", "B"], time: 20, cooldown: 3 }],
    })
    onStart.mockImplementation((name: string) => {
      useSoloStore.getState().setPlayerName(name)
      useSoloStore.getState().startGame()
    })
    mount(<NameScreen subject="Mathe" onStart={onStart} />)
    typeName(" \u0085😀 ")
    submit()
    expectFieldError(TOO_SHORT)
    expect(onStart).not.toHaveBeenCalled()
    expect(useSoloStore.getState().phase).toBe("name")

    typeName(" \u0085👍a ")
    submit()
    expect(errorNode()).toBeNull()
    expect(onStart).toHaveBeenCalledWith("👍a")
    expect(useSoloStore.getState().phase).toBe("question")

    await useSoloStore.getState().submitAnswer(quizId, { answerId: 0 })
    useSoloStore.getState().nextQuestion()
    expect(useSoloStore.getState().phase).toBe("finished")
    await useSoloStore.getState().finishGame(quizId)

    expect(fetchMock).toHaveBeenCalledTimes(2)
    const [url, request] = fetchMock.mock.calls[1] as [string, RequestInit]
    expect(url).toBe("/api/quizz/quiz-emoji/solo-score")
    const body = JSON.parse(request.body as string)
    expect(soloScoreSubmitValidator.parse(body)).toMatchObject({
      playerName: "👍a",
      score: 3,
    })
    expect(body.answers).toMatchObject([{ questionIndex: 0, answerId: 0 }])
    expect(useSoloStore.getState().submitError).toBeNull()
  })

  it("applies the server's name rule before the quiz starts", () => {
    mount(<NameScreen subject="Mathe" onStart={onStart} />)
    // Rust trims NEL, String.prototype.trim does not.
    typeName("\u0085".repeat(4))
    submit()
    expectFieldError(REQUIRED)
    typeName("\u0085M\u0085")
    submit()
    expectFieldError(TOO_SHORT)
    typeName("An\u0000na")
    submit()
    expectFieldError(errorsDe.auth.nameInvalidCharacter)
    expect(onStart).not.toHaveBeenCalled()

    typeName(" \u0085Anna\u0085 ")
    submit()
    expect(errorNode()).toBeNull()
    expect(onStart).toHaveBeenCalledWith("Anna")

    // String.prototype.trim drops a BOM, Rust keeps it.
    typeName(" \uFEFFAnna ")
    submit()
    expect(onStart).toHaveBeenLastCalledWith("\uFEFFAnna")
  })

  it("updates a visible error while typing, from empty to too short to valid", () => {
    mount(<NameScreen subject="Mathe" onStart={onStart} />)
    typeName("M")
    expect(errorNode()).toBeNull()

    typeName("")
    submit()
    expectFieldError(REQUIRED)

    typeName("M")
    expectFieldError(TOO_SHORT)

    typeName("Mi")
    expect(errorNode()).toBeNull()
    expect(inputNode().getAttribute("aria-invalid")).toBe("false")
  })

  it("validates locally and ignores multiplayer errors on the socket", () => {
    // Solo, practice and assignment never log in through the socket.
    mount(<NameScreen subject="Mathe" onStart={onStart} />)
    expect(socketClient.listeners(EVENTS.GAME.ERROR_MESSAGE)).toHaveLength(0)
    typeName("Mias")
    submit()
    expect(errorNode()).toBeNull()
    expect(onStart).toHaveBeenCalledTimes(1)
    expect(onStart).toHaveBeenCalledWith("Mias")
  })
})
