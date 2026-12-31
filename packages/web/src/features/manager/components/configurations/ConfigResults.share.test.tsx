import { readFileSync } from "node:fs"

import { EVENTS } from "@razzoozle/common/constants"
import Button from "@razzoozle/web/components/Button"
import type { ReactNode } from "react"
import { act } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import ConfigResults from "./ConfigResults"
import type { WorkspaceRowProps } from "../console/workspace"
import { mount, reply, resetHarness, sent, setConnected, toast } from "./testHarness"

// Radix portals into document.body and restores focus on a timer. The shared
// test document has neither events nor focus, so this file supplies them.
const { createDomDocument } = vi.hoisted(() => {
  type Listener = {
    fn: EventListener
    capture: boolean
    once: boolean
  }
  type DomNode = {
    nodeType: number
    nodeName: string
    nodeValue: string | null
    textContent: string | null
    parentNode: DomNode | null
    parentElement: DomNode | null
    childNodes: DomNode[]
    children: DomNode[]
    firstChild: DomNode | null
    lastChild: DomNode | null
    nextSibling: DomNode | null
    previousSibling: DomNode | null
    firstElementChild: DomNode | null
    lastElementChild: DomNode | null
    ownerDocument: DomDoc | null
    namespaceURI: string | null
    tagName?: string
    className: string
    classList: {
      add: (...names: string[]) => void
      remove: (...names: string[]) => void
      contains: (name: string) => boolean
      toggle: (name: string) => boolean
    }
    style: Record<string, string> & {
      setProperty: (name: string, value: string) => void
      getPropertyValue: (name: string) => string
    }
    disabled: boolean
    hidden: boolean
    tabIndex: number
    value?: string
    type?: string
    focus: (options?: { preventScroll?: boolean }) => void
    blur: () => void
    click: () => void
    dispatchEvent: (event: Event | DomEvent) => boolean
    addEventListener: (
      type: string,
      fn: EventListener,
      options?: boolean | AddEventListenerOptions,
    ) => void
    removeEventListener: (type: string, fn: EventListener) => void
    setAttribute: (name: string, value: string) => void
    getAttribute: (name: string) => string | null
    removeAttribute: (name: string) => void
    hasAttribute: (name: string) => boolean
    appendChild: (child: DomNode) => DomNode
    insertBefore: (child: DomNode, before: DomNode | null) => DomNode
    removeChild: (child: DomNode) => DomNode
    insertAdjacentElement: (position: string, child: DomNode) => DomNode
    remove: () => void
    contains: (node: DomNode | null) => boolean
    getBoundingClientRect: () => DOMRect
    querySelectorAll: (selector: string) => DomNode[]
    querySelector: (selector: string) => DomNode | null
    [key: string]: unknown
  }
  type DomDoc = DomNode & {
    body: DomNode
    head: DomNode
    documentElement: DomNode
    defaultView: DomWindow
    activeElement: DomNode | null
    visibilityState: string
    hidden: boolean
    createElement: (tag: string) => DomNode
    createElementNS: (namespace: string, tag: string) => DomNode
    createTextNode: (text: string) => DomNode
    createComment: (text: string) => DomNode
    createTreeWalker: (root: DomNode) => TreeWalker
    getElementsByTagName: (tag: string) => DomNode[]
  }
  type DomWindow = {
    document: DomDoc
    setTimeout: typeof setTimeout
    clearTimeout: typeof clearTimeout
    getComputedStyle: (node: DomNode) => CSSStyleDeclaration
    getSelection: () => { anchorNode: null }
    MutationObserver: typeof MutationObserver
    NodeFilter: typeof NodeFilter
    CSS: { escape: (value: string) => string }
    HTMLElement: new () => object
    HTMLInputElement: new () => object
    Element: new () => object
    Node: new () => object
    HTMLIFrameElement: new () => object
    ShadowRoot: new () => object
    addEventListener: () => void
    removeEventListener: () => void
    requestAnimationFrame: (callback: (time: number) => void) => number
    cancelAnimationFrame: (id: number) => void
    location: { origin: string }
  }
  type DomEvent = {
    type: string
    target: DomNode | null
    currentTarget: DomNode | null
    bubbles?: boolean
    cancelable: boolean
    defaultPrevented: boolean
    cancelBubble: boolean
    button: number
    preventDefault: () => void
    stopPropagation: () => void
    stopImmediatePropagation: () => void
  }

  const rect = () =>
    ({
      x: 0,
      y: 0,
      width: 0,
      height: 0,
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      toJSON: () => ({}),
    }) as DOMRect

  const relink = (parent: DomNode) => {
    let previous: DomNode | null = null
    const elements: DomNode[] = []
    for (const child of parent.childNodes) {
      child.parentNode = parent
      child.previousSibling = previous
      child.nextSibling = null
      if (previous) previous.nextSibling = child
      previous = child
      if (child.nodeType === 1) elements.push(child)
    }
    parent.firstChild = parent.childNodes[0] ?? null
    parent.lastChild = previous
    parent.children = elements
    parent.firstElementChild = elements[0] ?? null
    parent.lastElementChild = elements[elements.length - 1] ?? null
  }

  const listenersOf = (node: DomNode) => {
    const key = "__listeners"
    const existing = node[key] as Map<string, Listener[]> | undefined
    if (existing) return existing
    const created = new Map<string, Listener[]>()
    node[key] = created
    return created
  }

  const bindEvents = (node: DomNode) => {
    node.addEventListener = (type, fn, options) => {
      const capture = options === true || (typeof options === "object" && Boolean(options.capture))
      const once = typeof options === "object" && Boolean(options.once)
      const list = listenersOf(node).get(type) ?? []
      list.push({ fn, capture, once })
      listenersOf(node).set(type, list)
    }
    node.removeEventListener = (type, fn) => {
      const list = listenersOf(node).get(type) ?? []
      const index = list.findIndex((entry) => entry.fn === fn)
      if (index >= 0) list.splice(index, 1)
    }
    node.dispatchEvent = (event) => {
      const host = event as DomEvent
      const assign = (key: "target" | "currentTarget", value: DomNode | null) => {
        try {
          host[key] = value
        } catch {
          // Native Event exposes these as getters. An own property still wins.
          Object.defineProperty(host, key, { configurable: true, value })
        }
      }
      if (!host.target) assign("target", node)
      const path: DomNode[] = []
      let current: DomNode | null = node
      while (current) {
        path.push(current)
        current = current.parentNode
      }
      const fire = (target: DomNode, capture: boolean) => {
        assign("currentTarget", target)
        for (const entry of [...(listenersOf(target).get(host.type) ?? [])]) {
          if (entry.capture !== capture) continue
          entry.fn.call(target, host as unknown as Event)
          if (entry.once) target.removeEventListener(host.type, entry.fn)
          if (host.cancelBubble) return true
        }
        return false
      }
      for (const target of [...path].reverse()) {
        if (fire(target, true)) return !host.defaultPrevented
      }
      for (const target of host.bubbles === false ? [node] : path) {
        if (fire(target, false)) return !host.defaultPrevented
      }
      return !host.defaultPrevented
    }
  }

  const createEvent = (type: string, target: DomNode): DomEvent => {
    const event: DomEvent = {
      type,
      target,
      currentTarget: target,
      bubbles: true,
      cancelable: true,
      defaultPrevented: false,
      cancelBubble: false,
      button: 0,
      preventDefault() {
        if (this.cancelable) this.defaultPrevented = true
      },
      stopPropagation() {
        this.cancelBubble = true
      },
      stopImmediatePropagation() {
        this.cancelBubble = true
      },
    }
    return event
  }

  const createElement = (tag: string, doc: DomDoc): DomNode => {
    const attributes = new Map<string, string>()
    const classes = new Set<string>()
    const element = {
      nodeType: 1,
      nodeName: tag.toUpperCase(),
      tagName: tag.toUpperCase(),
      nodeValue: null,
      parentNode: null,
      childNodes: [] as DomNode[],
      children: [] as DomNode[],
      firstChild: null,
      lastChild: null,
      nextSibling: null,
      previousSibling: null,
      firstElementChild: null,
      lastElementChild: null,
      ownerDocument: doc,
      namespaceURI: "http://www.w3.org/1999/xhtml",
      className: "",
      disabled: false,
      hidden: false,
      tabIndex: ["BUTTON", "INPUT", "SELECT", "TEXTAREA", "A"].includes(tag.toUpperCase()) ? 0 : -1,
      style: {
        setProperty(name: string, value: string) {
          this[name] = value
        },
        getPropertyValue(name: string) {
          return this[name] ?? ""
        },
      },
    } as DomNode
    Object.defineProperty(element, "parentElement", {
      get: () => (element.parentNode?.nodeType === 1 ? element.parentNode : null),
    })
    Object.defineProperty(element, "textContent", {
      get: () =>
        element.childNodes
          .map((child) => child.textContent ?? child.nodeValue ?? "")
          .join(""),
      set: (value: string) => {
        element.childNodes = []
        if (value != null && value !== "") {
          element.appendChild(element.ownerDocument!.createTextNode(String(value)))
        } else {
          relink(element)
        }
      },
    })
    element.classList = {
      add: (...names) => {
        names.forEach((name) => name && classes.add(name))
        element.className = [...classes].join(" ")
      },
      remove: (...names) => {
        names.forEach((name) => classes.delete(name))
        element.className = [...classes].join(" ")
      },
      contains: (name) => classes.has(name),
      toggle: (name) => {
        if (classes.has(name)) classes.delete(name)
        else classes.add(name)
        element.className = [...classes].join(" ")
        return classes.has(name)
      },
    }
    element.setAttribute = (name, value) => {
      attributes.set(name, String(value))
    }
    element.getAttribute = (name) => attributes.get(name) ?? null
    element.removeAttribute = (name) => {
      attributes.delete(name)
    }
    element.hasAttribute = (name) => attributes.has(name)
    element.appendChild = (child) => {
      child.parentNode?.removeChild(child)
      element.childNodes.push(child)
      relink(element)
      return child
    }
    element.insertBefore = (child, before) => {
      child.parentNode?.removeChild(child)
      const index = before ? element.childNodes.indexOf(before) : element.childNodes.length
      element.childNodes.splice(index < 0 ? element.childNodes.length : index, 0, child)
      relink(element)
      return child
    }
    element.removeChild = (child) => {
      const index = element.childNodes.indexOf(child)
      if (index >= 0) element.childNodes.splice(index, 1)
      child.parentNode = null
      relink(element)
      return child
    }
    element.insertAdjacentElement = (position, child) => {
      if (position === "afterbegin") element.insertBefore(child, element.firstChild)
      else element.appendChild(child)
      return child
    }
    element.remove = () => {
      element.parentNode?.removeChild(element)
    }
    element.contains = (other) => {
      let current = other
      while (current) {
        if (current === element) return true
        current = current.parentNode
      }
      return false
    }
    element.focus = () => {
      doc.activeElement = element
    }
    element.blur = () => {
      if (doc.activeElement === element) doc.activeElement = doc.body
    }
    element.click = () => {
      element.dispatchEvent(createEvent("click", element) as unknown as Event)
    }
    element.getBoundingClientRect = rect
    const matchesSelector = (node: DomNode, selector: string) => {
      const part = selector.trim()
      if (!part || node.nodeType !== 1) return false
      if (part.startsWith("[") && part.endsWith("]")) {
        const body = part.slice(1, -1)
        const eq = body.indexOf("=")
        if (eq < 0) return node.hasAttribute(body)
        return node.getAttribute(body.slice(0, eq)) === body.slice(eq + 1).replace(/^['"]|['"]$/g, "")
      }
      const tag = part.split(/[#.[]/)[0]
      return tag === "" || tag === "*" || node.tagName === tag.toUpperCase()
    }
    element.querySelectorAll = (selector: string) => {
      const parts = selector.split(",")
      const found: DomNode[] = []
      const visit = (node: DomNode) => {
        for (const child of node.childNodes) {
          if (child.nodeType !== 1) continue
          if (parts.some((part) => matchesSelector(child, part))) found.push(child)
          visit(child)
        }
      }
      visit(element)
      return found
    }
    element.querySelector = (selector: string) => element.querySelectorAll(selector)[0] ?? null
    bindEvents(element)
    return element
  }

  const createDomDocument = (): DomDoc => {
    const doc = {
      nodeType: 9,
      nodeName: "#document",
      nodeValue: null,
      childNodes: [] as DomNode[],
      children: [] as DomNode[],
      visibilityState: "visible",
      hidden: false,
      activeElement: null,
    } as DomDoc
    const computed = () =>
      ({
        visibility: "visible",
        display: "block",
        animationName: "none",
        overflow: "visible",
        overflowX: "visible",
        overflowY: "visible",
        getPropertyValue: (name: string) =>
          name === "visibility" || name === "display" ? "visible" : "",
      }) as CSSStyleDeclaration
    const win = {
      document: doc,
      setTimeout,
      clearTimeout,
      getComputedStyle: computed,
      getSelection: () => ({ anchorNode: null }),
      MutationObserver: class {
        observe() {}
        disconnect() {}
        takeRecords() {
          return []
        }
      },
      NodeFilter: {
        SHOW_ELEMENT: 1,
        FILTER_ACCEPT: 1,
        FILTER_REJECT: 2,
        FILTER_SKIP: 3,
      },
      CSS: { escape: (value: string) => value },
      HTMLElement: function HTMLElement() {},
      HTMLInputElement: function HTMLInputElement() {},
      Element: function Element() {},
      Node: function Node() {},
      HTMLIFrameElement: function HTMLIFrameElement() {},
      ShadowRoot: function ShadowRoot() {},
      addEventListener() {},
      removeEventListener() {},
      requestAnimationFrame: (callback: (time: number) => void) => setTimeout(() => callback(0), 0),
      cancelAnimationFrame: clearTimeout,
      location: { origin: "https://quiz.example" },
    } as unknown as DomWindow
    doc.defaultView = win
    doc.documentElement = createElement("html", doc)
    doc.head = createElement("head", doc)
    doc.body = createElement("body", doc)
    doc.documentElement.appendChild(doc.head)
    doc.documentElement.appendChild(doc.body)
    doc.activeElement = doc.body
    doc.createElement = (tag) => createElement(tag, doc)
    doc.createElementNS = (_namespace, tag) => {
      const element = createElement(tag, doc)
      element.namespaceURI = _namespace
      return element
    }
    doc.createTextNode = (text) =>
      ({
        nodeType: 3,
        nodeName: "#text",
        nodeValue: text,
        textContent: text,
        parentNode: null,
        childNodes: [],
        ownerDocument: doc,
      }) as unknown as DomNode
    doc.createComment = (text) =>
      ({
        nodeType: 8,
        nodeName: "#comment",
        nodeValue: text,
        textContent: text,
        parentNode: null,
        childNodes: [],
        ownerDocument: doc,
      }) as unknown as DomNode
    doc.createTreeWalker = (root) => {
      const nodes: DomNode[] = []
      const visit = (node: DomNode) => {
        for (const child of node.childNodes) {
          if (child.nodeType !== 1) continue
          const hiddenInput = child.tagName === "INPUT" && child.type === "hidden"
          const accept =
            !child.disabled && !child.hidden && !hiddenInput && child.tabIndex >= 0
          if (accept) nodes.push(child)
          visit(child)
        }
      }
      visit(root)
      let index = -1
      return {
        currentNode: null as unknown as Node,
        nextNode() {
          index += 1
          const next = nodes[index] ?? null
          this.currentNode = next as unknown as Node
          return next as unknown as Node
        },
      } as TreeWalker
    }
    doc.querySelectorAll = (selector: string) => doc.documentElement.querySelectorAll(selector)
    doc.querySelector = (selector: string) => doc.documentElement.querySelector(selector) ?? null
    doc.getElementsByTagName = (tag) => {
      const found: DomNode[] = []
      const visit = (node: DomNode) => {
        if (node.tagName === tag.toUpperCase()) found.push(node)
        node.childNodes?.forEach(visit)
      }
      visit(doc.documentElement)
      return found
    }
    doc.focus = () => {
      doc.activeElement = doc.body
    }
    bindEvents(doc)
    // Radix decides useLayoutEffect vs a no-op from document at import time.
    // The same document is what later mounts and portals use.
    globalThis.document = doc as unknown as Document
    globalThis.window = win as unknown as Window & typeof globalThis
    globalThis.MutationObserver = win.MutationObserver as unknown as typeof MutationObserver
    globalThis.NodeFilter = win.NodeFilter as unknown as typeof NodeFilter
    globalThis.getComputedStyle = computed
    globalThis.CSS = win.CSS as unknown as typeof CSS
    globalThis.HTMLElement = win.HTMLElement as unknown as typeof HTMLElement
    globalThis.ShadowRoot = win.ShadowRoot as unknown as typeof ShadowRoot
    return doc
  }

  createDomDocument()
  return { createDomDocument }
})

vi.mock("@razzoozle/web/experiences/shared/test-utils/dom-shim", () => ({
  createDomDocument,
}))

type DomNode = {
  nodeType?: number
  tagName?: string
  textContent?: string | null
  childNodes?: DomNode[]
  getAttribute?: (name: string) => string | null
  focus?: () => void
  click?: () => void
}

const results = vi.hoisted(() => [
  {
    id: "result-1",
    subject: "Brüche",
    date: "2026-12-24T10:00:00Z",
    playerCount: 2,
  },
  {
    id: "result-2",
    subject: "Dezimalzahlen",
    date: "2026-12-24T11:00:00Z",
    playerCount: 3,
  },
])

const writeText = vi.fn(() => Promise.resolve())
const detailDialog = vi.hoisted(() => ({ real: false }))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => (await import("./testHarness")).socketContext)
vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  ...(await import("./testHarness")).router,
}))
vi.mock("react-i18next", async () => (await import("./testHarness")).i18n)
vi.mock("react-hot-toast", async () => ({ default: (await import("./testHarness")).toast }))
vi.mock("@razzoozle/web/features/manager/contexts/config-context", () => ({
  useConfig: () => ({ results, quizz: [] }),
}))
vi.mock("@razzoozle/web/components/manager/SelectionBar", () => ({ SelectionBar: () => null }))
vi.mock("@razzoozle/web/components/DateInput", () => ({ default: () => null }))
vi.mock("@razzoozle/web/components/manager/PageHeader", () => ({ default: () => null }))
vi.mock("@razzoozle/web/features/manager/components/console/workspace", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@razzoozle/web/features/manager/components/console/workspace")>()),
  WorkspaceList: ({ children }: { children: ReactNode }) => children,
  WorkspaceSplit: ({ children, detail }: { children: (open: () => void) => ReactNode; detail: ReactNode }) =>
    <>{children(() => {})}{detail}</>,
  WorkspaceRow: ({ ariaLabel, onSelect, actions }: WorkspaceRowProps) => (
    <>
      <Button type="button" aria-label={ariaLabel} onClick={event => onSelect(event.currentTarget)} />
      {actions?.map(action => (
        <Button key={action.key} type="button" aria-label={action.title} onClick={action.onClick} />
      ))}
    </>
  ),
}))
vi.mock("@razzoozle/web/features/manager/components/ResultModal", async (importOriginal) => {
  const { default: ResultModal } = await importOriginal<
    typeof import("@razzoozle/web/features/manager/components/ResultModal")
  >()
  return {
    default: (props: Parameters<typeof ResultModal>[0]) =>
      detailDialog.real ? <ResultModal {...props} /> : (
        <div data-testid="result-modal">{props.result.id}</div>
      ),
  }
})
vi.mock("@razzoozle/web/features/manager/contexts/select-console-tab", () => ({
  useSelectConsoleTab: () => vi.fn(),
}))
vi.mock("@razzoozle/web/features/manager/components/console", async () => {
  const actual = await vi.importActual<
    typeof import("@razzoozle/web/features/manager/components/console")
  >("@razzoozle/web/features/manager/components/console")
  return {
    ...actual,
    EmptyState: () => null,
    SearchField: () => null,
  }
})
vi.mock("motion/react", () => ({
  motion: { div: ({ children }: { children: ReactNode }) => children },
  useReducedMotion: () => true,
}))

const deManager = JSON.parse(
  readFileSync(new URL("../../../../locales/de/manager.json", import.meta.url), "utf8"),
) as { resultView: Record<string, string> }

const walk = (node: DomNode | null | undefined, visit: (node: DomNode) => void) => {
  if (!node) return
  visit(node)
  node.childNodes?.forEach((child) => walk(child, visit))
}

const findAll = (root: DomNode | null | undefined, match: (node: DomNode) => boolean) => {
  const found: DomNode[] = []
  walk(root, (node) => {
    if (node.nodeType === 1 && match(node)) found.push(node)
  })
  return found
}

const attribute = (node: DomNode, name: string) => node.getAttribute?.(name) ?? null

let view: DomNode

const body = () => document.body as unknown as DomNode

const shareButton = (index = 0) => {
  const button = findAll(
    view,
    (node) => attribute(node, "aria-label")?.startsWith("manager:result.share.action · ") ?? false,
  )[index]
  if (!button) throw new Error(`share button missing at index ${index}`)
  return button
}

const openRowButton = (index = 0) => {
  const button = findAll(
    view,
    (node) => attribute(node, "aria-label") === "manager:result.open",
  )[index]
  if (!button) throw new Error(`row open button missing at index ${index}`)
  return button
}

const dialogs = () => findAll(body(), (node) => attribute(node, "role") === "alertdialog")

const dialogButton = (label: string) => {
  const button = findAll(
    body(),
    (node) => node.tagName === "BUTTON" && node.textContent === label,
  )[0]
  if (!button) throw new Error(`dialog button missing: ${label}`)
  return button
}

const resultModal = () =>
  findAll(view, (node) => attribute(node, "data-testid") === "result-modal")[0] ?? null
const analysisButton = () => findAll(view, (node) => node.tagName === "BUTTON" &&
  node.textContent === "manager:result.openAnalysis")[0] ?? null
const replyResult = (id: string) => reply(EVENTS.RESULTS.DATA, {
  ...results.find((result) => result.id === id), id, players: [], questions: [],
})

const click = async (node: DomNode) => {
  await act(async () => {
    node.click?.()
  })
}

const settle = async () => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

const openShare = async (index = 0) => {
  document.body.focus()
  const button = shareButton(index)
  await click(button)
  if (!dialogs()[0]) throw new Error("share dialog did not open")
  return button
}

beforeEach(async () => {
  writeText.mockClear()
  view = (await mount(<ConfigResults />)) as unknown as DomNode
  vi.stubGlobal("navigator", { clipboard: { writeText } })
})

afterEach(async () => {
  await resetHarness()
  detailDialog.real = false
})

it("keeps the public-result warning in German", () => {
  expect(deManager.resultView).toMatchObject({
    shareTitle: "Ergebnis mit Namen teilen?",
    shareText: "Wer den Link hat, sieht alle Namen und Punkte, ohne Anmeldung.",
    shareAction: "Link mit Namen kopieren",
  })
})

it("copies nothing when sharing is cancelled and returns focus to the row action", async () => {
  const button = await openShare()

  expect(writeText).not.toHaveBeenCalled()
  expect(dialogs()[0]?.textContent).toContain("manager:resultView.shareTitle")
  expect(dialogs()[0]?.textContent).toContain("manager:resultView.shareText")

  await click(dialogButton("common:cancel"))
  await settle()

  expect(dialogs()).toHaveLength(0)
  expect(writeText).not.toHaveBeenCalled()
  expect(toast.success).not.toHaveBeenCalled()
  expect(document.activeElement).toBe(button)
})

it("copies the public link once after confirmation and returns focus", async () => {
  const button = await openShare()

  await click(dialogButton("manager:resultView.shareAction"))
  await settle()

  expect(dialogs()).toHaveLength(0)
  expect(writeText).toHaveBeenCalledExactlyOnceWith("https://quiz.example/r/result-1")
  expect(toast.success).toHaveBeenCalledExactlyOnceWith("manager:result.share.copied")
  expect(document.activeElement).toBe(button)
})

it("opens a finished result while nothing is being shared and ignores unsolicited replies", async () => {
  await replyResult("result-1")
  expect(analysisButton()).toBeNull()

  await click(openRowButton(0))
  expect(sent(EVENTS.RESULTS.GET)).toEqual(["result-1"])
  await replyResult("result-1")
  await click(analysisButton()!)

  expect(dialogs()).toHaveLength(0)
  expect(resultModal()?.textContent).toBe("result-1")
})

it("returns focus to the analysis trigger on Escape, even when the click does not focus it", async () => {
  detailDialog.real = true
  vi.stubGlobal("HTMLInputElement", window.HTMLInputElement)
  await click(openRowButton(1))
  expect(sent(EVENTS.RESULTS.GET)).toEqual(["result-2"])
  await reply(EVENTS.RESULTS.DATA, {
    ...results[1],
    players: [],
    questions: [],
  })
  const button = analysisButton()!
  await click(button)
  await settle()
  const details = () => findAll(body(), (node) => attribute(node, "role") === "dialog")
  expect(details()).toHaveLength(1)

  await act(async () => {
    const escape = new Event("keydown", { bubbles: true, cancelable: true })
    Object.defineProperty(escape, "key", { value: "Escape" })
    document.dispatchEvent(escape)
  })
  await settle()

  expect(details()).toHaveLength(0)
  expect(document.activeElement === (button as unknown)).toBe(true)
})

it("shares the open result from its dialog, which stays open and gets the focus back", async () => {
  detailDialog.real = true
  vi.stubGlobal("HTMLInputElement", window.HTMLInputElement)
  await click(openRowButton(1))
  await replyResult("result-2")
  await click(analysisButton()!)
  await settle()

  const button = dialogButton("manager:resultView.share")
  await click(button)
  expect(dialogs()).toHaveLength(1)
  await click(dialogButton("manager:resultView.shareAction"))
  await settle()

  expect(writeText).toHaveBeenCalledExactlyOnceWith("https://quiz.example/r/result-2")
  expect(dialogs()).toHaveLength(0)
  expect(findAll(body(), (node) => attribute(node, "role") === "dialog")).toHaveLength(1)
  expect(document.activeElement === (button as unknown)).toBe(true)
})

it("discards an in-flight detail reply when opening share on another row and returns focus", async () => {
  await click(openRowButton(0))
  expect(sent(EVENTS.RESULTS.GET)).toEqual(["result-1"])

  const shareB = await openShare(1)
  await replyResult("result-1")

  expect(dialogs()).toHaveLength(1)
  expect(analysisButton()).toBeNull()

  await click(dialogButton("common:cancel"))
  await settle()

  expect(dialogs()).toHaveLength(0)
  expect(analysisButton()).toBeNull()
  expect(document.activeElement).toBe(shareB)
  expect(writeText).not.toHaveBeenCalled()
})

it("keeps loaded details when sharing another row is cancelled", async () => {
  await click(openRowButton(0))
  await replyResult("result-1")
  const originalAnalysis = analysisButton()
  expect(originalAnalysis).not.toBeNull()

  const shareB = await openShare(1)
  await click(dialogButton("common:cancel"))
  await settle()

  expect(analysisButton()).toBe(originalAnalysis)
  expect(document.activeElement).toBe(shareB)
})

it("ignores a pending detail reply even if it arrives after the share dialog closed, and lets reopening work", async () => {
  await click(openRowButton(0))
  expect(sent(EVENTS.RESULTS.GET)).toEqual(["result-1"])

  const shareB = await openShare(1)
  await click(dialogButton("common:cancel"))
  await settle()

  expect(dialogs()).toHaveLength(0)
  expect(document.activeElement).toBe(shareB)

  await replyResult("result-1")
  expect(analysisButton()).toBeNull()

  await click(openRowButton(0))
  await replyResult("result-1")
  await click(analysisButton()!)
  expect(resultModal()?.textContent).toBe("result-1")
})

it("coalesces double clicks on the same row and keeps share dismissal clean", async () => {
  await click(openRowButton(0))
  await click(openRowButton(0))
  expect(sent(EVENTS.RESULTS.GET)).toEqual(["result-1"])

  const shareB = await openShare(1)
  await replyResult("result-1")

  await click(dialogButton("common:cancel"))
  await settle()

  expect(dialogs()).toHaveLength(0)
  expect(analysisButton()).toBeNull()
  expect(document.activeElement).toBe(shareB)
})

it("shows the open reply when a discarded result is opened again, without a second request", async () => {
  await click(openRowButton(0))
  await openShare(1)
  await click(dialogButton("common:cancel"))
  await settle()

  await click(openRowButton(0))
  expect(sent(EVENTS.RESULTS.GET)).toEqual(["result-1"])

  await replyResult("result-1")
  await click(analysisButton()!)
  expect(resultModal()?.textContent).toBe("result-1")
})

it("shows only the result opened last", async () => {
  await click(openRowButton(0))
  await click(openRowButton(1))
  // One request at a time, so every reply has an owner.
  expect(sent(EVENTS.RESULTS.GET)).toEqual(["result-1"])

  await replyResult("result-1")
  expect(analysisButton()).toBeNull()
  expect(sent(EVENTS.RESULTS.GET)).toEqual(["result-1", "result-2"])
  await replyResult("result-2")
  await click(analysisButton()!)
  expect(resultModal()?.textContent).toBe("result-2")
})

it.each([
  ["a refused request", () => reply(EVENTS.MANAGER.ERROR_MESSAGE, "errors:results.notFound")],
  [
    "a lost connection",
    async () => {
      await setConnected(false)
      await setConnected(true)
    },
  ],
])("requests the same result again after %s", async (_reason, end) => {
  await click(openRowButton(0))
  await end()

  await click(openRowButton(0))
  expect(sent(EVENTS.RESULTS.GET)).toEqual(["result-1", "result-1"])
  await replyResult("result-1")
  await click(analysisButton()!)
  expect(resultModal()?.textContent).toBe("result-1")
})
