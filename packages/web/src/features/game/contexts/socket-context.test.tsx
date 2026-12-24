/**
 * Socket context: the exports SEC-WP 964 deleted, and useEvent's listener
 * lifetime. Node env + the same minimal DOM shim as useSceneAmbient.test.tsx
 * (packages/web vitest has no jsdom). The hook under test is the real one.
 */
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { ServerToClientEvents } from "@razzoozle/common/types/game/socket"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"

import {
  consumeSatelliteTokenRequest,
  createSatelliteHandoffTicket,
  SocketContext,
  SocketProvider,
  type SocketContextValue,
  tokenFromSatelliteReply,
  useClockSync,
  useEvent,
} from "./socket-context"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { defaultValue?: string }) =>
      opts?.defaultValue ?? key,
  }),
}))

vi.mock("react-hot-toast", () => ({
  default: {
    loading: () => {},
    success: () => {},
    error: () => {},
    dismiss: () => {},
  },
}))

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

const HANDOFF_CHANNEL = "razzoozle-satellite-auth"
const KNOWN_NONCE = "ab".repeat(16)

class TestChannel {
  static instances: TestChannel[] = []
  listeners = new Set<(event: { data: unknown }) => void>()

  name: string

  constructor(name: string) {
    this.name = name
    TestChannel.instances.push(this)
  }

  addEventListener(_type: string, fn: (event: { data: unknown }) => void) {
    this.listeners.add(fn)
  }

  removeEventListener(_type: string, fn: (event: { data: unknown }) => void) {
    this.listeners.delete(fn)
  }

  postMessage(data: unknown) {
    for (const other of TestChannel.instances) {
      if (other === this || other.name !== this.name) continue
      for (const fn of other.listeners) fn({ data })
    }
  }

  close() {
    this.listeners.clear()
  }
}

describe("satellite nonce handoff", () => {
  const createdAt = 1_000_000
  const nonce = "nonce-1"

  it("replies to the matching nonce with that nonce and the current token", () => {
    const ticket = createSatelliteHandoffTicket(nonce, createdAt)
    const reply = consumeSatelliteTokenRequest(
      ticket,
      nonce,
      createdAt + 1_000,
      "live-token",
    )
    expect(reply).toEqual({
      type: "satellite-token-response",
      nonce,
      token: "live-token",
    })
    expect(tokenFromSatelliteReply(reply, nonce)).toBe("live-token")
    expect(tokenFromSatelliteReply(reply, "other-nonce")).toBeNull()
  })

  it("ignores a wrong nonce without consuming the ticket", () => {
    const ticket = createSatelliteHandoffTicket(nonce, createdAt)
    expect(
      consumeSatelliteTokenRequest(ticket, "wrong", createdAt, "live-token"),
    ).toBeNull()
    expect(ticket.used).toBe(false)
    expect(
      consumeSatelliteTokenRequest(ticket, nonce, createdAt, "live-token")
        ?.token,
    ).toBe("live-token")
  })

  it("rejects the nonce 60s after it was created", () => {
    const ticket = createSatelliteHandoffTicket(nonce, createdAt)
    expect(
      consumeSatelliteTokenRequest(
        ticket,
        nonce,
        createdAt + 60_000,
        "live-token",
      ),
    ).toBeNull()
    expect(ticket.used).toBe(false)
    const stillValid = createSatelliteHandoffTicket(nonce, createdAt)
    expect(
      consumeSatelliteTokenRequest(
        stillValid,
        nonce,
        createdAt + 59_999,
        "live-token",
      ),
    ).not.toBeNull()
  })

  it("rejects a nonce that was already used", () => {
    const ticket = createSatelliteHandoffTicket(nonce, createdAt)
    expect(
      consumeSatelliteTokenRequest(ticket, nonce, createdAt, "first"),
    ).toMatchObject({ token: "first" })
    expect(
      consumeSatelliteTokenRequest(ticket, nonce, createdAt, "second"),
    ).toBeNull()
  })

  describe("SocketProvider", () => {
    let now = 5_000_000
    let root: ReturnType<typeof createRoot> | null = null

    afterEach(() => {
      act(() => {
        root?.unmount()
      })
      root = null
      TestChannel.instances = []
      vi.restoreAllMocks()
      vi.unstubAllGlobals()
    })

    function mountManager() {
      now = 5_000_000
      vi.spyOn(Date, "now").mockImplementation(() => now)
      vi.stubGlobal("BroadcastChannel", TestChannel)
      vi.stubGlobal("crypto", {
        getRandomValues: (arr: Uint8Array) => {
          arr.fill(0xab)
          return arr
        },
      })
      TestChannel.instances = []
      useManagerStore.setState({ token: null })
      const doc = installDom()
      const container = doc.createElement("div")
      doc.body.appendChild(container)
      root = createRoot(container as unknown as HTMLElement)
      act(() => {
        root?.render(<SocketProvider>{null}</SocketProvider>)
      })
    }

    function ask(requestNonce: string): unknown[] {
      const received: unknown[] = []
      const satellite = new TestChannel(HANDOFF_CHANNEL)
      satellite.addEventListener("message", (event) => {
        received.push(event.data)
      })
      satellite.postMessage({ type: "get-satellite-token", nonce: requestNonce })
      return received
    }

    it("reads the token after mount and echoes the requesting nonce", () => {
      mountManager()
      useManagerStore.setState({ token: "live-token" })
      expect(ask(KNOWN_NONCE)).toEqual([
        {
          type: "satellite-token-response",
          nonce: KNOWN_NONCE,
          token: "live-token",
        },
      ])
    })

    it("stays silent for a wrong nonce", () => {
      mountManager()
      useManagerStore.setState({ token: "live-token" })
      expect(ask("wrong-nonce")).toEqual([])
    })

    it("stays silent once 60s have passed since the nonce was created", () => {
      mountManager()
      useManagerStore.setState({ token: "live-token" })
      now = 5_000_000 + 60_000
      expect(ask(KNOWN_NONCE)).toEqual([])
    })

    it("answers once and ignores the second use of the same nonce", () => {
      mountManager()
      useManagerStore.setState({ token: "live-token" })
      expect(ask(KNOWN_NONCE)).toHaveLength(1)
      expect(ask(KNOWN_NONCE)).toEqual([])
    })
  })
})
