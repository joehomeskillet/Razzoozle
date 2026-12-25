import { createInstance, type i18n as I18nInstance } from "i18next"
import { act, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { I18nextProvider } from "react-i18next"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import type { RosterEntry } from "@razzoozle/common/types/game/socket"

import PlayerNameSelect from "./PlayerNameSelect"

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
  scrollIntoView: ReturnType<typeof vi.fn>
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

const ROSTER: RosterEntry[] = Array.from({ length: 15 }, (_, index) => ({
  studentId: index + 1,
  displayName: `Kind ${String(index + 1).padStart(2, "0")}`,
  alreadyJoined: index === 7,
}))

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
    scrollIntoView: vi.fn(),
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
    className: "",
    style: { setProperty() {}, getPropertyValue: () => "" },
    focus() {
      owner.activeElement = node
    },
    scrollIntoView: vi.fn(),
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
  return node
}

function createDocument(): DomDocument {
  const win = {
    document: null!,
    HTMLElement: class HTMLElement {},
    Element: class Element {},
    Node: class Node {},
    HTMLIFrameElement: class HTMLIFrameElement {},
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

function findAll(root: DomNode, pred: (node: DomNode) => boolean): DomNode[] {
  const found: DomNode[] = []
  walk(root, (node) => {
    if (pred(node)) found.push(node)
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

function tabStops(root: DomNode): DomNode[] {
  return findAll(root, (node) => {
    if (node.nodeType !== 1 || node.hasAttribute("disabled")) return false
    const tab = node.getAttribute("tabindex")
    if (tab === "-1") return false
    if (tab !== null && Number(tab) >= 0) return true
    return ["INPUT", "BUTTON", "SELECT", "TEXTAREA", "A"].includes(node.tagName)
  })
}

let i18n: I18nInstance
let root: Root | null = null
let container: DomNode | null = null

beforeAll(async () => {
  i18n = createInstance()
  await i18n.init({
    lng: "de",
    fallbackLng: "de",
    ns: ["game"],
    defaultNS: "game",
    resources: { de: { game: {} } },
    interpolation: { escapeValue: false },
  })
})

beforeEach(() => {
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

function listbox(): DomNode {
  const found = findAll(container as DomNode, (node) => node.getAttribute("role") === "listbox")
  expect(found).toHaveLength(1)
  return found[0]
}

function options(): DomNode[] {
  return findAll(container as DomNode, (node) => node.getAttribute("role") === "option")
}

function searchInput(): DomNode {
  const found = findAll(container as DomNode, (node) => node.getAttribute("id") === "student-search")
  expect(found).toHaveLength(1)
  return found[0]
}

function press(node: DomNode, key: string) {
  act(() => {
    reactHandler(node, "onKeyDown")({ key, preventDefault() {} })
  })
}

function focusList() {
  const list = listbox()
  act(() => {
    list.focus()
    reactHandler(list, "onFocus")({})
  })
  return listbox()
}

function typeSearch(value: string) {
  act(() => {
    reactHandler(searchInput(), "onChange")({ target: { value } })
  })
}

describe("PlayerNameSelect", () => {
  it("keeps one tab stop, moves the active option, and scrolls the long roster", () => {
    const onChange = vi.fn()
    mount(<PlayerNameSelect roster={ROSTER} value={null} onChange={onChange} />)

    const list = listbox()
    const rows = options()
    expect(rows).toHaveLength(15)
    expect(tabStops(list)).toEqual([list])
    expect(findAll(list, (node) => node.tagName === "INPUT")).toHaveLength(0)
    expect(new Set(rows.map((row) => row.getAttribute("id"))).size).toBe(15)
    for (const row of rows) {
      expect(row.getAttribute("tabindex")).toBe("-1")
      expect(row.getAttribute("id")).toBeTruthy()
    }
    expect(rows[7]?.getAttribute("aria-disabled")).toBe("true")
    expect(rows[0]?.getAttribute("aria-posinset")).toBe("1")
    expect(rows[0]?.getAttribute("aria-setsize")).toBe("15")

    const focused = focusList()
    const firstId = options()[0]?.getAttribute("id")
    expect(firstId).toBeTruthy()
    expect(focused.getAttribute("aria-activedescendant")).toBe(firstId)
    expect(options()[0]?.scrollIntoView).toHaveBeenCalledWith({ block: "nearest" })

    for (let step = 0; step < 14; step += 1) {
      press(focused, "ArrowDown")
      const visible = options()
      const activeId = focused.getAttribute("aria-activedescendant")
      expect(activeId).toBe(visible[step + 1]?.getAttribute("id"))
      expect(visible[step + 1]?.scrollIntoView).toHaveBeenCalledWith({ block: "nearest" })
      if (step + 1 === 7) {
        expect(visible[7]?.getAttribute("aria-disabled")).toBe("true")
        press(focused, "Enter")
        expect(onChange).not.toHaveBeenCalled()
      }
    }

    press(focused, "Escape")
    expect(document.activeElement).toBe(searchInput())
    expect(onChange).not.toHaveBeenCalled()
    expect(listbox().getAttribute("aria-activedescendant")).toBeNull()

    focusList()
    press(listbox(), "ArrowDown")
    press(listbox(), "ArrowDown")
    const chosen = options()[2]
    expect(listbox().getAttribute("aria-activedescendant")).toBe(chosen?.getAttribute("id"))
    press(listbox(), "Enter")
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith(3)
    expect(document.activeElement).toBe(searchInput())
  })

  it("keeps the active id on the same student when the filter changes", () => {
    const onChange = vi.fn()
    mount(<PlayerNameSelect roster={ROSTER} value={null} onChange={onChange} />)
    focusList()
    for (let step = 0; step < 14; step += 1) press(listbox(), "ArrowDown")

    const full = options()
    const kind15Id = full[14]?.getAttribute("id")
    expect(listbox().getAttribute("aria-activedescendant")).toBe(kind15Id)

    typeSearch("Kind 15")
    const only15 = options()
    expect(only15).toHaveLength(1)
    expect(only15[0]?.textContent).toContain("Kind 15")
    expect(only15[0]?.getAttribute("id")).toBe(kind15Id)
    expect(listbox().getAttribute("aria-activedescendant")).toBe(kind15Id)
    expect(only15[0]?.getAttribute("aria-posinset")).toBe("1")
    expect(only15[0]?.getAttribute("aria-setsize")).toBe("1")

    typeSearch("Kind 1")
    const teens = options()
    expect(teens.map((row) => row.textContent)).toEqual(
      expect.arrayContaining([expect.stringContaining("Kind 15")]),
    )
    expect(listbox().getAttribute("aria-activedescendant")).toBe(kind15Id)
    press(listbox(), "ArrowUp")
    const before15 = options().find((row) => row.textContent?.includes("Kind 14"))
    expect(listbox().getAttribute("aria-activedescendant")).toBe(before15?.getAttribute("id"))
    expect(before15?.scrollIntoView).toHaveBeenCalledWith({ block: "nearest" })

    typeSearch("Kind 01")
    const only01 = options()
    expect(only01).toHaveLength(1)
    expect(listbox().getAttribute("aria-activedescendant")).toBe(only01[0]?.getAttribute("id"))
    expect(listbox().getAttribute("aria-activedescendant")).not.toBe(kind15Id)

    typeSearch("Kind 08")
    const locked = options()
    expect(locked).toHaveLength(1)
    expect(locked[0]?.getAttribute("aria-disabled")).toBe("true")
    expect(listbox().getAttribute("aria-activedescendant")).toBe(locked[0]?.getAttribute("id"))
    press(listbox(), "Enter")
    expect(onChange).not.toHaveBeenCalled()

    typeSearch("kein-treffer")
    expect(findAll(container as DomNode, (node) => node.getAttribute("role") === "listbox")).toHaveLength(0)

    typeSearch("Kind 02")
    focusList()
    press(listbox(), "Enter")
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith(2)
  })
})
