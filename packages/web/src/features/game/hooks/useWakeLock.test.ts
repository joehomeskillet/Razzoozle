/**
 * useWakeLock — screen wake lock for play and the display kiosk.
 *
 * Proves the hook asks navigator.wakeLock for "screen", asks again when the
 * page becomes visible, releases on leave, ignores denial and a missing API,
 * and releases a grant that arrives only after leave.
 */
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { useWakeLock } from "./useWakeLock"

type Listener = () => void

type Sentinel = {
  release: ReturnType<typeof vi.fn>
}

type DomElement = {
  nodeType: number
  nodeName: string
  tagName: string
  parentNode: DomElement | null
  ownerDocument: DomDocument
  children: unknown[]
  appendChild: (child: unknown) => unknown
  insertBefore: (child: unknown, before: unknown) => unknown
  removeChild: (child: unknown) => unknown
  addEventListener: (event: string, listener: Listener) => void
  removeEventListener: (event: string, listener: Listener) => void
}

type DomWindow = {
  document: DomDocument
  event: undefined
  HTMLIFrameElement: new () => object
  addEventListener: (event: string, listener: Listener) => void
  removeEventListener: (event: string, listener: Listener) => void
}

type DomDocument = {
  visibilityState: DocumentVisibilityState
  activeElement: DomElement | null
  body: DomElement
  defaultView: DomWindow
  createElement: (tag: string) => DomElement
  addEventListener: (event: string, listener: Listener) => void
  removeEventListener: (event: string, listener: Listener) => void
}

type Mode = "resolve" | "reject" | "defer"

const listeners = new Map<string, Set<Listener>>()
const sentinels: Sentinel[] = []

let mode: Mode = "resolve"
let request: ReturnType<typeof vi.fn>
let deferredResolve: ((sentinel: Sentinel) => void) | null = null
let doc: DomDocument
let root: Root
let mounted = false

function makeSentinel(): Sentinel {
  const sentinel: Sentinel = {
    release: vi.fn(() => Promise.resolve()),
  }
  sentinels.push(sentinel)
  return sentinel
}

function createDomElement(tag: string, ownerDocument: DomDocument): DomElement {
  const children: unknown[] = []
  const element: DomElement = {
    nodeType: 1,
    nodeName: tag.toUpperCase(),
    tagName: tag.toUpperCase(),
    parentNode: null,
    ownerDocument,
    children,
    appendChild(child: unknown) {
      if (child && typeof child === "object" && "parentNode" in child) {
        ;(child as DomElement).parentNode = element
      }
      children.push(child)
      return child
    },
    insertBefore(child: unknown, before: unknown) {
      if (child && typeof child === "object" && "parentNode" in child) {
        ;(child as DomElement).parentNode = element
      }
      const index = children.indexOf(before)
      if (index >= 0) children.splice(index, 0, child)
      else children.push(child)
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
    addEventListener() {},
    removeEventListener() {},
  }
  return element
}

function installDocument() {
  listeners.clear()
  const win = {
    document: null as unknown as DomDocument,
    event: undefined,
    HTMLIFrameElement: class HTMLIFrameElement { readonly tagName = "IFRAME" },
    addEventListener() {},
    removeEventListener() {},
  }
  doc = {
    visibilityState: "visible",
    activeElement: null,
    body: null as unknown as DomElement,
    defaultView: win,
    createElement: (tag: string) => createDomElement(tag, doc),
    addEventListener(event: string, listener: Listener) {
      const set = listeners.get(event) ?? new Set<Listener>()
      set.add(listener)
      listeners.set(event, set)
    },
    removeEventListener(event: string, listener: Listener) {
      listeners.get(event)?.delete(listener)
    },
  }
  win.document = doc
  doc.body = createDomElement("body", doc)
  vi.stubGlobal("window", win)
  vi.stubGlobal("document", doc)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
}

function installWakeLock() {
  request = vi.fn(() => {
    if (mode === "reject") {
      return Promise.reject(new Error("NotAllowedError"))
    }
    if (mode === "defer") {
      return new Promise<Sentinel>((resolve) => {
        deferredResolve = resolve
      })
    }
    return Promise.resolve(makeSentinel())
  })
  vi.stubGlobal("navigator", { wakeLock: { request } })
}

function emit(event: string) {
  for (const listener of [...(listeners.get(event) ?? [])]) {
    listener()
  }
}

function Harness({ active }: { active: boolean }) {
  useWakeLock(active)
  return null
}

async function renderActive(active: boolean) {
  await act(async () => {
    root.render(createElement(Harness, { active }))
  })
}

describe("useWakeLock", () => {
  beforeEach(() => {
    mode = "resolve"
    deferredResolve = null
    sentinels.length = 0
    installDocument()
    installWakeLock()
    const container = doc.createElement("div")
    doc.body.appendChild(container)
    root = createRoot(container as unknown as HTMLElement)
    mounted = true
  })

  afterEach(async () => {
    if (mounted) {
      await act(async () => {
        root.unmount()
      })
      mounted = false
    }
    vi.unstubAllGlobals()
  })

  it("requests a screen lock only while active", async () => {
    await renderActive(false)
    expect(request).not.toHaveBeenCalled()
    expect(listeners.get("visibilitychange")?.size ?? 0).toBe(0)

    await renderActive(true)
    expect(request).toHaveBeenCalledTimes(1)
    expect(request).toHaveBeenCalledWith("screen")
    expect(sentinels).toHaveLength(1)
    expect(sentinels[0]?.release).not.toHaveBeenCalled()
  })

  it("re-requests the screen lock when the document becomes visible again", async () => {
    await renderActive(true)
    expect(request).toHaveBeenCalledTimes(1)

    doc.visibilityState = "hidden"
    await act(async () => {
      emit("visibilitychange")
    })
    expect(request).toHaveBeenCalledTimes(1)

    doc.visibilityState = "visible"
    await act(async () => {
      emit("visibilitychange")
    })
    expect(request).toHaveBeenCalledTimes(2)
    expect(request).toHaveBeenNthCalledWith(2, "screen")
  })

  it("releases the held lock when play ends and on unmount", async () => {
    await renderActive(true)
    const sentinel = sentinels[0]
    expect(sentinel).toBeDefined()

    await renderActive(false)
    expect(sentinel?.release).toHaveBeenCalledTimes(1)

    await renderActive(true)
    const next = sentinels[1]
    expect(next?.release).not.toHaveBeenCalled()

    mounted = false
    await act(async () => {
      root.unmount()
    })
    expect(next?.release).toHaveBeenCalledTimes(1)
  })

  it("swallows a rejected wake lock request", async () => {
    mode = "reject"
    await renderActive(true)
    expect(request).toHaveBeenCalledWith("screen")
    expect(sentinels).toHaveLength(0)

    doc.visibilityState = "hidden"
    await act(async () => {
      emit("visibilitychange")
    })
    doc.visibilityState = "visible"
    await act(async () => {
      emit("visibilitychange")
    })
    expect(request.mock.calls.length).toBeGreaterThan(1)
    expect(sentinels).toHaveLength(0)
  })

  it("does nothing when the Wake Lock API is missing", async () => {
    vi.stubGlobal("navigator", {})
    await renderActive(true)
    expect(listeners.get("visibilitychange")?.size ?? 0).toBe(0)

    doc.visibilityState = "hidden"
    await act(async () => {
      emit("visibilitychange")
    })
    doc.visibilityState = "visible"
    await act(async () => {
      emit("visibilitychange")
    })
    expect(sentinels).toHaveLength(0)
  })

  it("releases a lock that arrives after active becomes false", async () => {
    mode = "defer"
    await renderActive(true)
    expect(request).toHaveBeenCalledWith("screen")
    expect(deferredResolve).not.toBeNull()

    await renderActive(false)

    const late = makeSentinel()
    await act(async () => {
      deferredResolve?.(late)
      await Promise.resolve()
    })
    expect(late.release).toHaveBeenCalledTimes(1)
  })

  it("releases a lock that arrives after the document is hidden", async () => {
    mode = "defer"
    await renderActive(true)

    doc.visibilityState = "hidden"
    await act(async () => {
      emit("visibilitychange")
    })

    const late = makeSentinel()
    await act(async () => {
      deferredResolve?.(late)
      await Promise.resolve()
    })
    expect(late.release).toHaveBeenCalledTimes(1)
  })
})
