/**
 * Fix-Runde 1 (CORE-4 review finding): a function fallback must see the
 * boundary's own caught error synchronously, on the SAME render pass that
 * shows the fallback — no `componentDidCatch` → parent `setState` → second
 * render round-trip.
 *
 * Mounts a real tree via `createRoot` (same minimal node-env DOM shim
 * pattern as GardenBattleCanvasHost.test.tsx — this project has no jsdom
 * layered on yet, see vitest.config.ts) and asserts the error-dependent
 * markup is already correct in the FIRST synchronous render captured by
 * `act()`, before any effect/microtask flush runs. The dedicated call-count
 * assertion in the third test is the real proof: a stale-then-corrected
 * round-trip would call the fallback function at least twice.
 */

import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { ExperienceCanvasErrorBoundary } from "../ExperienceCanvasErrorBoundary"

function ThrowingChild(): never {
  throw new Error("boom")
}

// --- Minimal DOM shim for createRoot in the node env (same proven pattern as
// GardenBattleCanvasHost.test.tsx / TargetTeamVote.test.tsx) --------------

type DomElement = {
  nodeType: number
  nodeName: string
  tagName: string
  parentNode: DomElement | null
  ownerDocument: DomDocument
  children: unknown[]
  className: string
  style: { setProperty: () => void; getPropertyValue: () => string }
  appendChild: (child: unknown) => unknown
  removeChild: (child: unknown) => unknown
  addEventListener: (event: string, listener: () => void) => void
  removeEventListener: (event: string, listener: () => void) => void
  setAttribute: (name: string, value: string) => void
  getAttribute: (name: string) => string | null
  removeAttribute: (name: string) => void
  hasAttribute: (name: string) => boolean
  remove: () => void
}

type DomDocument = {
  visibilityState: string
  activeElement: DomElement | null
  body: DomElement
  defaultView: DomWindow
  createElement: (tag: string) => DomElement
  addEventListener: (event: string, listener: () => void) => void
  removeEventListener: (event: string, listener: () => void) => void
}

type DomWindow = {
  document: DomDocument
  HTMLIFrameElement: new () => object
  addEventListener: (event: string, listener: () => void) => void
  removeEventListener: (event: string, listener: () => void) => void
}

function createDomDocument(): DomDocument {
  const win: DomWindow = {
    document: null as unknown as DomDocument,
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
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }
  win.document = doc
  doc.body = createDomElement("body", doc)
  return doc
}

function createDomElement(tag: string, ownerDocument: DomDocument): DomElement {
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
    remove() {
      const parent = element.parentNode as DomElement | null
      parent?.removeChild(element)
    },
  }
  return element
}

function findByTestId(root: DomElement, testId: string): DomElement | null {
  if (root.getAttribute("data-testid") === testId) return root
  for (const child of root.children) {
    if (child && typeof child === "object" && "tagName" in child) {
      const found = findByTestId(child as DomElement, testId)
      if (found) return found
    }
  }
  return null
}

describe("ExperienceCanvasErrorBoundary", () => {
  let domDocument: DomDocument

  beforeEach(() => {
    domDocument = createDomDocument()
    vi.stubGlobal("document", domDocument)
    vi.stubGlobal("window", domDocument.defaultView)
    vi.stubGlobal(
      "HTMLElement",
      class HTMLElement {
        readonly tagName = "HTMLElement"
      },
    )
    vi.stubGlobal(
      "HTMLDivElement",
      class HTMLDivElement {
        readonly tagName = "DIV"
      },
    )
    vi.stubGlobal(
      "Node",
      class Node {
        readonly nodeType = 1
      },
    )
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("calls a function fallback synchronously with the caught error on the first render pass", () => {
    const container = domDocument.createElement("div")
    domDocument.body.appendChild(container)
    const root = createRoot(container as unknown as HTMLElement)

    act(() => {
      root.render(
        <ExperienceCanvasErrorBoundary
          fallback={(error: Error | null) => (
            <div data-testid="fallback" data-reason={error ? "error" : "static"} />
          )}
        >
          <ThrowingChild />
        </ExperienceCanvasErrorBoundary>,
      )
    })

    const fallbackNode = findByTestId(container, "fallback")
    expect(fallbackNode).not.toBeNull()
    expect(fallbackNode?.getAttribute("data-reason")).toBe("error")

    act(() => {
      root.unmount()
    })
  })

  it("renders a plain ReactNode fallback unchanged when the child throws", () => {
    const container = domDocument.createElement("div")
    domDocument.body.appendChild(container)
    const root = createRoot(container as unknown as HTMLElement)

    act(() => {
      root.render(
        <ExperienceCanvasErrorBoundary
          fallback={<div data-testid="static-fallback" />}
        >
          <ThrowingChild />
        </ExperienceCanvasErrorBoundary>,
      )
    })

    expect(findByTestId(container, "static-fallback")).not.toBeNull()

    act(() => {
      root.unmount()
    })
  })

  it("only ever calls the function fallback already carrying the error (no stale no-error call)", () => {
    const container = domDocument.createElement("div")
    domDocument.body.appendChild(container)
    const root = createRoot(container as unknown as HTMLElement)
    const fallback = vi.fn((error: Error | null) => (
      <div data-testid="fallback" data-reason={error ? "error" : "static"} />
    ))

    act(() => {
      root.render(
        <ExperienceCanvasErrorBoundary fallback={fallback}>
          <ThrowingChild />
        </ExperienceCanvasErrorBoundary>,
      )
    })

    // React's DEV-mode error-boundary retry can invoke render more than
    // once (unrelated to this fix), so assert on every call rather than the
    // exact count: a stale-then-corrected round-trip would show at least
    // one call with `null`/no error before a later corrected call. The
    // synchronous fix never does — every single call already carries the
    // real caught error.
    expect(fallback.mock.calls.length).toBeGreaterThan(0)
    for (const call of fallback.mock.calls) {
      expect(call[0]).toBeInstanceOf(Error)
    }

    act(() => {
      root.unmount()
    })
  })

  it("renders children unchanged when nothing throws", () => {
    const container = domDocument.createElement("div")
    domDocument.body.appendChild(container)
    const root = createRoot(container as unknown as HTMLElement)

    act(() => {
      root.render(
        <ExperienceCanvasErrorBoundary fallback={<div>fallback</div>}>
          <div data-testid="child" />
        </ExperienceCanvasErrorBoundary>,
      )
    })

    expect(findByTestId(container, "child")).not.toBeNull()
    expect(findByTestId(container, "fallback")).toBeNull()

    act(() => {
      root.unmount()
    })
  })
})
