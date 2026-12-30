// Hint lifecycle of IconBarDock: one hint at a time, and every way to close it.
// Events are dispatched on the DOM nodes and travel through React's own event
// system. packages/web has no jsdom, so this uses a minimal DOM shim (same
// pattern as ConfigField.test.tsx). Layout and real touch input are covered by
// P47 in e2e/console-regressions.spec.ts.

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { CompactIconBarAction } from "../ActionFooter.compact.types"
import { IconBarDock } from "../ActionFooter.primitives"

type Listener = { fn: (event: any) => void; capture: boolean }

const isCapture = (options: any) =>
  typeof options === "boolean" ? options : Boolean(options?.capture)

function createTarget() {
  const listeners = new Map<string, Listener[]>()
  return {
    addEventListener(type: string, fn: Listener["fn"], options?: any) {
      const entry = { fn, capture: isCapture(options) }
      listeners.set(type, [...(listeners.get(type) ?? []), entry])
    },
    removeEventListener(type: string, fn: Listener["fn"], options?: any) {
      listeners.set(
        type,
        (listeners.get(type) ?? []).filter(
          (l) => l.fn !== fn || l.capture !== isCapture(options),
        ),
      )
    },
    invoke(event: any, capture: boolean) {
      for (const l of listeners.get(event.type) ?? []) {
        if (l.capture === capture) l.fn(event)
      }
    },
  }
}

function createDom() {
  const doc: any = { ...createTarget(), nodeType: 9, nodeName: "#document" }

  const createNode = (nodeType: number, name: string): any => {
    const children: any[] = []
    const attributes = new Map<string, string>()
    const node: any = {
      ...createTarget(),
      nodeType,
      nodeName: name.toUpperCase(),
      tagName: name.toUpperCase(),
      namespaceURI: "http://www.w3.org/1999/xhtml",
      ownerDocument: doc,
      parentNode: null,
      children,
      childNodes: children,
      textContent: "",
      style: { setProperty() {} },
      get firstChild() {
        return children[0] ?? null
      },
      get lastChild() {
        return children.at(-1) ?? null
      },
      appendChild(child: any) {
        child.parentNode = node
        children.push(child)
        return child
      },
      insertBefore(child: any, before: any) {
        child.parentNode = node
        children.splice(children.indexOf(before), 0, child)
        return child
      },
      removeChild(child: any) {
        children.splice(children.indexOf(child), 1)
        child.parentNode = null
        return child
      },
      setAttribute: (key: string, value: string) =>
        attributes.set(key, String(value)),
      getAttribute: (key: string) => attributes.get(key) ?? null,
      removeAttribute: (key: string) => attributes.delete(key),
      contains(other: any) {
        for (let cur = other; cur; cur = cur.parentNode) {
          if (cur === node) return true
        }
        return false
      },
      // The only selector the dock asks for; keyboard focus sets the flag.
      matches: (selector: string) =>
        selector === ":focus-visible" && node.focusVisible === true,
    }
    return node
  }

  const win: any = { ...createTarget(), document: doc }
  win.HTMLIFrameElement = function HTMLIFrameElement() {}
  doc.defaultView = win
  doc.documentElement = createNode(1, "html")
  doc.body = createNode(1, "body")
  doc.documentElement.parentNode = doc
  doc.documentElement.appendChild(doc.body)
  doc.activeElement = doc.body
  doc.createElement = (tag: string) => createNode(1, tag)
  doc.createElementNS = (_ns: string, tag: string) => createNode(1, tag)
  doc.createTextNode = (text: string) =>
    Object.assign(createNode(3, "#text"), { nodeValue: text })
  return { doc, win }
}

/** Dispatch with capture and bubble phases, as a browser does. */
function fire(target: any, type: string, init: Record<string, unknown> = {}) {
  const event = {
    type,
    target,
    bubbles: true,
    cancelable: true,
    preventDefault() {},
    stopPropagation() {},
    ...init,
  }
  const path: any[] = []
  for (let cur = target; cur; cur = cur.parentNode) path.push(cur)
  act(() => {
    for (const node of [...path].reverse()) node.invoke(event, true)
    for (const node of path) node.invoke(event, false)
  })
}

function find(node: any, match: (node: any) => boolean): any {
  if (match(node)) return node
  for (const child of node.children) {
    const hit = find(child, match)
    if (hit) return hit
  }
  return null
}

const REASON = "Bitte wähle ein Quiz aus"
const onClick = vi.fn()
const actions: CompactIconBarAction[] = [
  {
    key: "copy",
    iconName: "Copy",
    label: "Link kopieren",
    disabled: true,
    disabledReason: REASON,
    onClick,
  },
  { key: "options", iconName: "SlidersHorizontal", label: "Optionen", onClick },
  {
    key: "start",
    iconName: "Play",
    label: "Zum Warteraum",
    disabled: true,
    disabledReason: REASON,
    onClick,
  },
]

let root: Root
let doc: any

const button = (key: string) =>
  find(doc.body, (n) => n.getAttribute("data-action-key") === key)

const hintOf = (key: string) =>
  find(
    button(key),
    (n) => n.nodeName === "SPAN" && n.getAttribute("aria-hidden") === "true",
  )
const isOpen = (key: string) =>
  hintOf(key)?.getAttribute("class").split(/\s+/).includes("visible") ?? false

/** Keys of all actions whose hint is currently shown. */
const openHints = () => actions.map(({ key }) => key).filter(isOpen)

const tap = (target: any) => {
  fire(target, "pointerdown", { pointerType: "touch" })
  fire(target, "pointerup", { pointerType: "touch" })
  fire(target, "click")
}

/** Keyboard focus change as the browser reports it. */
const moveFocus = (from: any, to: any) => {
  if (from) {
    from.focusVisible = false
    fire(from, "focusout", { relatedTarget: to })
  }
  if (to) {
    to.focusVisible = true
    fire(to, "focusin", { relatedTarget: from })
  }
}

describe("IconBarDock hints", () => {
  beforeEach(() => {
    onClick.mockReset()
    const dom = createDom()
    doc = dom.doc
    vi.stubGlobal("document", doc)
    vi.stubGlobal("window", dom.win)
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
    const container = doc.createElement("div")
    doc.body.appendChild(container)
    root = createRoot(container)
    act(() => root.render(<IconBarDock actions={actions} />))
  })

  afterEach(() => {
    act(() => root.unmount())
    vi.unstubAllGlobals()
  })

  it("Hauptknopf zeigt keine Blase mit seinem eigenen Wort, Symbolknopf schon", () => {
    act(() => root.render(
      <IconBarDock
        actions={[
          { key: "options", iconName: "SlidersHorizontal", label: "Optionen", onClick },
          { key: "start", iconName: "Play", intent: "primary", label: "Zum Warteraum", onClick },
        ]}
      />,
    ))

    fire(button("start"), "pointerover", { pointerType: "mouse" })
    expect(hintOf("start") === null).toBe(true)
    fire(button("start"), "pointerout", { pointerType: "mouse" })
    moveFocus(null, button("start"))
    expect(hintOf("start") === null).toBe(true)

    moveFocus(button("start"), button("options"))
    expect(isOpen("options")).toBe(true)
    expect(hintOf("options").textContent).toBe("Optionen")
  })

  it("gesperrter Hauptknopf zeigt den Grund", () => {
    act(() => root.render(
      <IconBarDock
        actions={[{
          key: "start",
          iconName: "Play",
          intent: "primary",
          label: "Zum Warteraum",
          disabled: true,
          disabledReason: REASON,
          onClick,
        }]}
      />,
    ))

    tap(button("start"))
    expect(isOpen("start")).toBe(true)
    expect(hintOf("start").textContent).toBe(REASON)
  })

  it("opens the reason on tap without running the disabled action", () => {
    expect(openHints()).toEqual([])
    tap(button("start"))
    expect(openHints()).toEqual(["start"])
    expect(onClick).not.toHaveBeenCalled()
  })

  it("replaces the open hint when another disabled button is tapped", () => {
    tap(button("start"))
    tap(button("copy"))
    expect(openHints()).toEqual(["copy"])
  })

  it("closes a tapped hint on an outside tap", () => {
    tap(button("start"))
    tap(doc.body)
    expect(openHints()).toEqual([])
  })

  it("closes the hint on Escape", () => {
    tap(button("start"))
    fire(doc.body, "keydown", { key: "Enter" })
    expect(openHints()).toEqual(["start"])
    fire(doc.body, "keydown", { key: "Escape" })
    expect(openHints()).toEqual([])
  })

  it("follows keyboard focus and closes when focus leaves the dock", () => {
    moveFocus(null, button("copy"))
    expect(openHints()).toEqual(["copy"])
    moveFocus(button("copy"), button("options"))
    expect(openHints()).toEqual(["options"])
    moveFocus(button("options"), button("start"))
    expect(openHints()).toEqual(["start"])
    moveFocus(button("start"), null)
    expect(openHints()).toEqual([])
  })

  it("shows only the hovered hint while another button keeps focus", () => {
    moveFocus(null, button("start"))
    fire(button("copy"), "pointerover", { pointerType: "mouse" })
    expect(openHints()).toEqual(["copy"])
    fire(button("copy"), "pointerout", { pointerType: "mouse" })
    expect(openHints()).toEqual(["start"])
  })

  it("keeps the hint of a focused button when the mouse leaves it", () => {
    moveFocus(null, button("start"))
    fire(button("start"), "pointerover", { pointerType: "mouse" })
    fire(button("start"), "pointerout", { pointerType: "mouse" })
    expect(openHints()).toEqual(["start"])
    moveFocus(button("start"), null)
    expect(openHints()).toEqual([])
  })

  it("keeps the hint of a hovered button when focus leaves it", () => {
    fire(button("start"), "pointerover", { pointerType: "mouse" })
    moveFocus(null, button("start"))
    moveFocus(button("start"), null)
    expect(openHints()).toEqual(["start"])
    fire(button("start"), "pointerout", { pointerType: "mouse" })
    expect(openHints()).toEqual([])
  })
})
