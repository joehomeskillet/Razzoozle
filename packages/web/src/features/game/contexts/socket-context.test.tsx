/**
 * Socket context: the exports SEC-WP 964 deleted, and useEvent's listener
 * lifetime. Node env + the same minimal DOM shim as useSceneAmbient.test.tsx
 * (packages/web vitest has no jsdom). The hook under test is the real one.
 */
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { ServerToClientEvents } from "@razzoozle/common/types/game/socket"

import {
  SocketContext,
  type SocketContextValue,
  useClockSync,
  useEvent,
} from "./socket-context"

type Listen = {
  on: (event: string, cb: (...args: unknown[]) => void) => Listen
  off: (event: string, cb: (...args: unknown[]) => void) => Listen
  emit: (event: string, ...args: unknown[]) => void
  listenerCount: (event: string) => number
}

function createFakeSocket(): Listen {
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>()
  const socket: Listen = {
    on(event, cb) {
      const set = listeners.get(event) ?? new Set()
      set.add(cb)
      listeners.set(event, set)
      return socket
    },
    off(event, cb) {
      listeners.get(event)?.delete(cb)
      return socket
    },
    emit(event, ...args) {
      for (const cb of listeners.get(event) ?? []) cb(...args)
    },
    listenerCount(event) {
      return listeners.get(event)?.size ?? 0
    },
  }
  return socket
}

type DomElement = {
  nodeType: number
  nodeName: string
  tagName: string
  parentNode: DomElement | null
  ownerDocument: DomDocument
  children: unknown[]
  style: Record<string, string>
  appendChild: (child: unknown) => unknown
  removeChild: (child: unknown) => unknown
  addEventListener: () => void
  removeEventListener: () => void
  setAttribute: () => void
  removeAttribute: () => void
  insertBefore: (child: unknown, _before: unknown) => unknown
}

type DomDocument = {
  activeElement: null
  body: DomElement
  documentElement: DomElement
  defaultView: DomWindow
  createElement: (tag: string) => DomElement
  addEventListener: () => void
  removeEventListener: () => void
}

type DomWindow = {
  document: DomDocument
  addEventListener: () => void
  removeEventListener: () => void
  HTMLElement: new () => object
  HTMLIFrameElement: new () => object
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
    style: {},
    appendChild(child) {
      if (child && typeof child === "object" && "parentNode" in child) {
        ;(child as DomElement).parentNode = element
      }
      children.push(child)
      return child
    },
    removeChild(child) {
      const index = children.indexOf(child)
      if (index >= 0) children.splice(index, 1)
      if (child && typeof child === "object" && "parentNode" in child) {
        ;(child as DomElement).parentNode = null
      }
      return child
    },
    insertBefore(child) {
      return element.appendChild(child)
    },
    addEventListener() {},
    removeEventListener() {},
    setAttribute() {},
    removeAttribute() {},
  }
  return element
}

function installDom() {
  const win = {
    document: null as unknown as DomDocument,
    addEventListener() {},
    removeEventListener() {},
    HTMLElement: class HTMLElement {},
    HTMLIFrameElement: class HTMLIFrameElement {},
  } as DomWindow
  const doc: DomDocument = {
    activeElement: null,
    body: null as unknown as DomElement,
    documentElement: null as unknown as DomElement,
    defaultView: win,
    createElement: (tag) => createDomElement(tag, doc),
    addEventListener() {},
    removeEventListener() {},
  }
  win.document = doc
  doc.body = createDomElement("body", doc)
  doc.documentElement = createDomElement("html", doc)
  vi.stubGlobal("window", win)
  vi.stubGlobal("document", doc)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  return doc
}

function Listener({
  event,
  callback,
}: {
  event: keyof ServerToClientEvents
  callback: ServerToClientEvents["connect"]
}) {
  useEvent(event, callback)
  return null
}

describe("socket context exports", () => {
  it("exposes SocketContext, useEvent and useClockSync", () => {
    expect(SocketContext).toBeTruthy()
    expect(SocketContext.Provider).toBeTruthy()
    expect(typeof useEvent).toBe("function")
    expect(typeof useClockSync).toBe("function")
  })
})

describe("useEvent", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("binds the listener on mount and removes it on unmount", () => {
    const doc = installDom()
    const socket = createFakeSocket()
    const callback = vi.fn()
    const value: SocketContextValue = {
      socket: socket as unknown as SocketContextValue["socket"],
      isConnected: true,
      clientId: "client-1",
      connect: () => {},
      disconnect: () => {},
      reconnect: () => {},
    }
    const container = doc.createElement("div")
    doc.body.appendChild(container)
    const root = createRoot(container as unknown as HTMLElement)

    act(() => {
      root.render(
        <SocketContext.Provider value={value}>
          <Listener event="connect" callback={callback} />
        </SocketContext.Provider>,
      )
    })

    expect(socket.listenerCount("connect")).toBe(1)
    socket.emit("connect")
    expect(callback).toHaveBeenCalledTimes(1)

    act(() => {
      root.unmount()
    })

    socket.emit("connect")
    expect(callback).toHaveBeenCalledTimes(1)
    expect(socket.listenerCount("connect")).toBe(0)
  })
})
