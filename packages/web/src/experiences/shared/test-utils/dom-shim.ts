/**
 * Minimal DOM shim for React tests in Node environment (vitest).
 *
 * Provides stub implementations of DOM interfaces (Element, Document, Window)
 * required for createRoot() and component mounting without jsdom. Pattern from
 * DeepSeaDisplay.test.tsx, ExperienceCanvasErrorBoundary.test.tsx, and
 * GardenBattleCanvasHost.test.tsx — shared for cross-experience test reuse.
 *
 * Usage:
 *   import { createDomDocument } from '@/experiences/shared/test-utils/dom-shim'
 *   const doc = createDomDocument()
 *   vi.stubGlobal('document', doc)
 *   vi.stubGlobal('window', doc.defaultView)
 */

import { vi } from "vitest"

export type DomElement = {
  nodeType: number
  nodeName: string
  tagName: string
  parentNode: DomElement | null
  ownerDocument: DomDocument
  children: unknown[]
  className: string
  style: { setProperty: () => void; getPropertyValue: () => string }
  appendChild: (child: unknown) => unknown
  insertBefore: (child: unknown, before: unknown) => unknown
  removeChild: (child: unknown) => unknown
  addEventListener: (event: string, listener: () => void) => void
  removeEventListener: (event: string, listener: () => void) => void
  setAttribute: (name: string, value: string) => void
  getAttribute: (name: string) => string | null
  removeAttribute: (name: string) => void
  hasAttribute: (name: string) => boolean
  /** Knows class selectors only. */
  querySelector: (selector: string) => DomElement | null
  closest: (selector: string) => DomElement | null
  remove: () => void
  scrollIntoView: (options?: ScrollIntoViewOptions) => void
}

export type DomDocument = {
  visibilityState: string
  activeElement: DomElement | null
  body: DomElement
  defaultView: DomWindow
  createElement: (tag: string) => DomElement
  createTextNode: (text: string) => { nodeType: number; nodeValue: string }
  addEventListener: (event: string, listener: () => void) => void
  removeEventListener: (event: string, listener: () => void) => void
}

export type DomWindow = {
  document: DomDocument
  history: { state: unknown }
  HTMLIFrameElement: new () => object
  addEventListener: (event: string, listener: () => void) => void
  removeEventListener: (event: string, listener: () => void) => void
}

/**
 * Create a minimal DOM document with stubbed globals (window, document, element classes).
 * Returns the document; caller must via vi.stubGlobal to activate it.
 */
export function createDomDocument(): DomDocument {
  const win: DomWindow = {
    document: null as unknown as DomDocument,
    history: { state: null },
    HTMLIFrameElement: class HTMLIFrameElement {
      readonly tagName = "IFRAME"
    },
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }
  const doc: DomDocument = {
    visibilityState: "visible",
    activeElement: null,
    body: null as unknown as DomElement,
    defaultView: win,
    createElement: (tag: string) => createDomElement(tag, doc),
    createTextNode: (text: string) => ({ nodeType: 3, nodeValue: text }),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }
  win.document = doc
  doc.body = createDomElement("body", doc)
  return doc
}

/**
 * Create a single DOM element with attribute map and parent-child tracking.
 * Part of the createDomDocument() tree; not called directly in tests.
 */
export function createDomElement(tag: string, ownerDocument: DomDocument): DomElement {
  const children: unknown[] = []
  const attributes = new Map<string, string>()
  const element: DomElement = {
    nodeType: 1,
    nodeName: tag.toUpperCase(),
    tagName: tag.toUpperCase(),
    parentNode: null,
    ownerDocument,
    children,
    className: "",
    style: { setProperty: () => {}, getPropertyValue: () => "" },
    appendChild(child: unknown) {
      if (
        child &&
        typeof child === "object" &&
        "parentNode" in child &&
        typeof child.parentNode !== "undefined"
      ) {
        ;(child as DomElement).parentNode = element
      }
      children.push(child)
      return child
    },
    insertBefore(child: unknown, before: unknown) {
      element.appendChild(child)
      children.splice(children.indexOf(before), 0, children.pop())
      return child
    },
    removeChild(child: unknown) {
      const index = children.indexOf(child)
      if (index >= 0) {
        children.splice(index, 1)
        if (child && typeof child === "object" && "parentNode" in child) {
          ;(child as DomElement).parentNode = null
        }
      }
      return child
    },
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    setAttribute(name: string, value: string) {
      attributes.set(name, value)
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
    closest(selector: string) {
      const names = selector.split(".").slice(1)
      let node: DomElement | null = element
      while (node && !names.every((name) => node!.className.split(" ").includes(name))) node = node.parentNode
      return node
    },
    querySelector(selector: string) {
      const names = selector.split(".").slice(1)
      for (const child of children as DomElement[]) {
        if (child.nodeType !== 1) continue
        const classes = child.className.split(" ")
        const match = names.every((name) => classes.includes(name)) ? child : child.querySelector(selector)
        if (match) return match
      }
      return null
    },
    remove() {
      const parent = element.parentNode as DomElement | null
      parent?.removeChild(element)
    },
    scrollIntoView: vi.fn(),
  }
  // Views focus their main button. Outside the type, so that tests can type their own.
  Object.assign(element, { focus: vi.fn() })
  // React reads the option list of a <select> while mounting it.
  if (tag === "select") Object.assign(element, { options: [] })
  return element
}

/**
 * React props of an element, for tests that type through `onChange`. A field
 * that listens for native input events itself has none: there, typing sets the
 * value and reaches that listener, as in the browser.
 */
export function typedProps<P>(
  element: object,
  props: P,
  send = (event: { inputType: string }) => {
    const { calls } = vi.mocked((element as DomElement).addEventListener).mock
    const listener = calls.filter(([type]) => type === "input").at(-1)?.[1] as ((input: typeof event) => void) | undefined
    listener?.(event)
  },
): P {
  if (!props || typeof props !== "object" || !("defaultValue" in props) || "onChange" in props) return props
  const field = element as { value: string }
  return {
    ...props,
    value: field.value,
    onChange: ({ target: { value } }: { target: { value: string } }) => {
      Object.assign(field, { value, selectionStart: value.length, selectionEnd: value.length })
      send({ inputType: "insertText" })
    },
  }
}

/**
 * Flush React's act queue with a secondary empty settle tick.
 * Used in mounted tests (createRoot) to wait for state updates and effects.
 */
export async function flushAct(run?: () => void | Promise<void>): Promise<void> {
  const { act } = await import("react")
  await act(async () => {
    await run?.()
  })
  await act(async () => {
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0)
    })
  })
}
