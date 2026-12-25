// A dirty or status-only ActionFooter must not fill the shell host (AF-14).
// packages/web has no jsdom. This mounts the real components with the same
// DOM shim IconBarDock tests use, so the portal target is a real commit.

import { createInstance } from "i18next"
import { act, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { I18nextProvider } from "react-i18next"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import ActionFooter from "@razzoozle/web/components/ui/ActionFooter"
import {
  ActionFooterHostProvider,
  ActionFooterHostSlot,
} from "@razzoozle/web/features/manager/contexts/action-footer-host-context"
import managerDe from "@razzoozle/web/locales/de/manager.json"

type Listener = { fn: (event: unknown) => void; capture: boolean }

interface DomNode {
  nodeType: number
  nodeName: string
  tagName: string
  namespaceURI: string
  ownerDocument: Record<string, unknown>
  parentNode: DomNode | null
  children: DomNode[]
  childNodes: DomNode[]
  nodeValue: string
  textContent: string
  style: { setProperty: () => void }
  readonly firstChild: DomNode | null
  appendChild: (child: DomNode) => DomNode
  insertBefore: (child: DomNode, before: DomNode | null) => DomNode
  removeChild: (child: DomNode) => DomNode
  setAttribute: (key: string, value: string) => void
  getAttribute: (key: string) => string | null
  removeAttribute: (key: string) => void
  hasAttribute: (key: string) => boolean
  addEventListener: (type: string, fn: Listener["fn"], options?: unknown) => void
  removeEventListener: () => void
}

function createDom() {
  const listeners = new Map<string, Listener[]>()
  const target = {
    addEventListener(type: string, fn: Listener["fn"], options?: unknown) {
      const capture = typeof options === "boolean" ? options : Boolean((options as { capture?: boolean } | undefined)?.capture)
      listeners.set(type, [...(listeners.get(type) ?? []), { fn, capture }])
    },
    removeEventListener() {},
  }
  const doc: Record<string, unknown> = { ...target, nodeType: 9, nodeName: "#document" }

  const createNode = (nodeType: number, name: string): DomNode => {
    const children: DomNode[] = []
    const attributes = new Map<string, string>()
    const node: DomNode = {
      ...target,
      nodeType,
      nodeName: name.toUpperCase(),
      tagName: name.toUpperCase(),
      namespaceURI: "http://www.w3.org/1999/xhtml",
      ownerDocument: doc,
      parentNode: null,
      children,
      childNodes: children,
      nodeValue: "",
      textContent: "",
      style: { setProperty() {} },
      get firstChild() {
        return children[0] ?? null
      },
      appendChild(child: DomNode) {
        child.parentNode = node
        children.push(child)
        return child
      },
      insertBefore(child: DomNode, before: DomNode | null) {
        child.parentNode = node
        const index = before ? children.indexOf(before) : children.length
        children.splice(index < 0 ? children.length : index, 0, child)
        return child
      },
      removeChild(child: DomNode) {
        const index = children.indexOf(child)
        if (index >= 0) children.splice(index, 1)
        child.parentNode = null
        return child
      },
      setAttribute(key: string, value: string) {
        attributes.set(key, String(value))
      },
      getAttribute(key: string) {
        return attributes.get(key) ?? null
      },
      removeAttribute(key: string) {
        attributes.delete(key)
      },
      hasAttribute(key: string) {
        return attributes.has(key)
      },
    }
    return node
  }

  const win = {
    ...target,
    document: doc,
    HTMLIFrameElement: function HTMLIFrameElement() {},
    setTimeout,
    clearTimeout,
  }
  doc.defaultView = win
  doc.documentElement = createNode(1, "html")
  doc.body = createNode(1, "body")
  ;(doc.documentElement as ReturnType<typeof createNode>).appendChild(doc.body as ReturnType<typeof createNode>)
  doc.createElement = (tag: string) => createNode(1, tag)
  doc.createElementNS = (_ns: string, tag: string) => createNode(1, tag)
  doc.createTextNode = (text: string) => Object.assign(createNode(3, "#text"), { nodeValue: text, textContent: text })
  return { doc, win }
}

function find(node: { children?: unknown[]; getAttribute?: (name: string) => string | null }, match: (node: { getAttribute?: (name: string) => string | null; children?: unknown[] }) => boolean): { children: unknown[]; getAttribute: (name: string) => string | null; textContent?: string; nodeType?: number; nodeValue?: string } | null {
  if (match(node)) return node as { children: unknown[]; getAttribute: (name: string) => string | null }
  for (const child of node.children ?? []) {
    const hit = find(child as { children?: unknown[] }, match)
    if (hit) return hit
  }
  return null
}

function textOf(node: { nodeType?: number; nodeValue?: string; textContent?: string; children?: unknown[] } | null): string {
  if (!node) return ""
  if (node.nodeType === 3) return node.nodeValue ?? node.textContent ?? ""
  const children = node.children ?? []
  if (children.length === 0) return node.textContent ?? ""
  return children.map((child) => textOf(child as { nodeType?: number; children?: unknown[] })).join("")
}

let i18n: ReturnType<typeof createInstance>
let root: Root
let doc: ReturnType<typeof createDom>["doc"]

beforeAll(async () => {
  i18n = createInstance()
  await i18n.init({
    lng: "de",
    fallbackLng: false,
    ns: ["manager"],
    resources: { de: { manager: managerDe } },
  })
})

beforeEach(() => {
  const dom = createDom()
  doc = dom.doc
  vi.stubGlobal("document", doc)
  vi.stubGlobal("window", dom.win)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  const container = (doc.createElement as (tag: string) => { appendChild: (child: unknown) => unknown })("div")
  ;(doc.body as { appendChild: (child: unknown) => unknown }).appendChild(container)
  root = createRoot(container as unknown as HTMLElement)
})

afterEach(() => {
  act(() => root.unmount())
  vi.unstubAllGlobals()
})

function mount(node: ReactNode) {
  act(() => {
    root.render(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>)
  })
}

function host() {
  return find(doc.body as { children?: unknown[] }, (node) => node.getAttribute?.("data-testid") === "console-action-footer-host")
}

describe("ActionFooter status in the shell host", () => {
  it.each([
    { dirty: true },
    { status: <span role="status">Saving</span>, primaryAction: false },
  ])("leaves the host empty when the footer only carries status (%j)", (props) => {
    mount(
      <ActionFooterHostProvider activeKey="play" footerPolicy="optional" strict={false}>
        <ActionFooterHostSlot />
        <ActionFooter {...props} />
      </ActionFooterHostProvider>,
    )

    const slot = host()
    expect(slot).not.toBeNull()
    expect(slot?.children).toHaveLength(0)
    expect(textOf(doc.body as { children?: unknown[] })).not.toContain(managerDe.editor.unsavedChanges)
    expect(textOf(doc.body as { children?: unknown[] })).not.toContain("action-footer-dirty")
  })

  it("portals a real action into the same host", () => {
    mount(
      <ActionFooterHostProvider activeKey="play" footerPolicy="optional" strict={false}>
        <ActionFooterHostSlot />
        <ActionFooter primaryAction={<button type="button">Save</button>} />
      </ActionFooterHostProvider>,
    )

    expect(textOf(host())).toContain("Save")
  })
})
