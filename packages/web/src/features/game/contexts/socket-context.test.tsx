/**
 * Socket context: its exports, useEvent's listener lifetime and what each tab
 * sends in the handshake. Node env + the same minimal DOM shim as useSceneAmbient.test.tsx
 * (packages/web vitest has no jsdom). The hook under test is the real one.
 */
import { createHash } from "node:crypto"
import { once } from "node:events"
import { createServer, type IncomingMessage } from "node:http"
import { createRequire } from "node:module"
import type { AddressInfo, Socket } from "node:net"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, describe, expect, it, vi } from "vitest"
import toast from "react-hot-toast"
import { EVENTS } from "@razzoozle/common/constants"
import type { ServerToClientEvents } from "@razzoozle/common/types/game/socket"

import { useLowLatencyStore } from "@razzoozle/web/features/game/stores/lowLatency"

import {
  SocketContext,
  SocketProvider,
  socketClient,
  type SocketContextValue,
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
    loading: vi.fn(),
    success: vi.fn(),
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
    HTMLElement: class HTMLElement { readonly tagName = "DIV" },
    HTMLIFrameElement: class HTMLIFrameElement { readonly tagName = "IFRAME" },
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

it.each(["phone", "console", "stage"])("phone_surface_shows_no_connection_toast (%s)", (surface) => {
  const doc = installDom()
  Object.assign(doc.documentElement, { dataset: { surface } })
  const root = createRoot(doc.createElement("div") as unknown as HTMLElement)
  vi.mocked(toast.loading).mockClear()
  vi.mocked(toast.success).mockClear()
  try {
    act(() => root.render(<SocketProvider>{null}</SocketProvider>))
    const [attempt] = socketClient.io.listeners("reconnect_attempt")
    act(() => {
      attempt(1)
      attempt(2)
    })
    expect(toast.loading).not.toHaveBeenCalled()
    act(() => attempt(3))
    const expectedCalls = surface === "phone" ? 0 : 1
    expect(toast.loading).toHaveBeenCalledTimes(expectedCalls)
    act(() => {
      for (const connect of socketClient.listeners("connect")) connect()
    })
    expect(toast.success).toHaveBeenCalledTimes(expectedCalls)
  } finally {
    act(() => root.unmount())
    vi.unstubAllGlobals()
  }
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

it.each([
  ["a player", "/party/game-1", "", 1],
  ["the host", "/party/manager/game-1", "", 1],
  ["a display paired by PIN", "/display/play", "", 1],
  ["a display paired by code", "/display/play", "?gameId=game-1", 0],
])("probes on wake and online, and handles a missing pong for %s", (_, pathname, search, reconnects) => {
  const doc = installDom()
  const visibility = new EventTarget()
  const network = new EventTarget()
  Object.assign(doc, {
    visibilityState: "hidden",
    addEventListener: visibility.addEventListener.bind(visibility),
    removeEventListener: visibility.removeEventListener.bind(visibility),
  })
  Object.assign(doc.defaultView, {
    location: { pathname, search },
    addEventListener: network.addEventListener.bind(network),
    removeEventListener: network.removeEventListener.bind(network),
  })
  vi.useFakeTimers()
  socketClient.connected = true
  const emit = vi.spyOn(socketClient, "emit").mockReturnValue(socketClient)
  const disconnect = vi.spyOn(socketClient, "disconnect").mockReturnValue(socketClient)
  const connect = vi.spyOn(socketClient, "connect").mockReturnValue(socketClient)
  const root = createRoot(doc.createElement("div") as unknown as HTMLElement)

  try {
    act(() => root.render(<SocketProvider>{null}</SocketProvider>))
    visibility.dispatchEvent(new Event("visibilitychange"))
    expect(emit).not.toHaveBeenCalled()

    Object.assign(doc, { visibilityState: "visible" })
    visibility.dispatchEvent(new Event("visibilitychange"))
    network.dispatchEvent(new Event("online"))
    expect(emit).toHaveBeenCalledExactlyOnceWith(EVENTS.CLOCK.PING, {
      clientSendMonoMs: expect.any(Number),
    })
    const [{ clientSendMonoMs }] = emit.mock.calls[0].slice(1) as [{ clientSendMonoMs: number }]
    for (const pong of socketClient.listeners(EVENTS.CLOCK.PONG)) {
      pong({ clientSendMonoMs, serverNowMs: 1000 })
    }
    vi.advanceTimersByTime(2_000)
    expect(disconnect).not.toHaveBeenCalled()

    network.dispatchEvent(new Event("online"))
    expect(emit).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(1_999)
    expect(disconnect).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    vi.advanceTimersByTime(10_000)
    expect(disconnect).toHaveBeenCalledTimes(reconnects)
    expect(connect).toHaveBeenCalledTimes(reconnects)

    // A display that kept its socket still reconnects once the socket is really gone.
    socketClient.connected = false
    network.dispatchEvent(new Event("online"))
    expect(connect).toHaveBeenCalledTimes(reconnects + 1)
    expect(disconnect).toHaveBeenCalledTimes(reconnects + 1)
    expect(disconnect.mock.invocationCallOrder.at(-1)!).toBeLessThan(connect.mock.invocationCallOrder.at(-1)!)

    network.dispatchEvent(new Event("pageshow"))
    expect(disconnect).toHaveBeenCalledTimes(reconnects + 2)
    expect(connect).toHaveBeenCalledTimes(reconnects + 2)
    expect(disconnect.mock.invocationCallOrder.at(-1)!).toBeLessThan(connect.mock.invocationCallOrder.at(-1)!)
  } finally {
    act(() => root.unmount())
    socketClient.connected = false
    vi.restoreAllMocks()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  }
})

describe("useClockSync", () => {
  function ClockProbe({ host }: { host: boolean }) {
    useClockSync(host)
    return null
  }

  it.each([true, false])("resyncs after a short sleep that leaves the socket connected (host %s)", (host) => {
    const doc = installDom()
    const visibility = new EventTarget()
    Object.assign(doc, {
      visibilityState: "visible",
      addEventListener: visibility.addEventListener.bind(visibility),
      removeEventListener: visibility.removeEventListener.bind(visibility),
    })
    const listeners = new Map<string, Set<(data: unknown) => void>>()
    const pings: number[] = []
    const socket = {
      on(event: string, cb: (data: unknown) => void) {
        const set = listeners.get(event) ?? new Set<(data: unknown) => void>()
        set.add(cb)
        listeners.set(event, set)
        return socket
      },
      off(event: string, cb: (data: unknown) => void) {
        listeners.get(event)?.delete(cb)
        return socket
      },
      emit(event: string, payload?: { clientSendMonoMs?: number }) {
        if (event !== EVENTS.CLOCK.PING || typeof payload?.clientSendMonoMs !== "number") {
          return socket
        }
        pings.push(payload.clientSendMonoMs)
        for (const cb of [...(listeners.get(EVENTS.CLOCK.PONG) ?? [])]) {
          cb({ clientSendMonoMs: payload.clientSendMonoMs, serverNowMs: Date.now() })
        }
        return socket
      },
    }
    let mono = 5_000
    let wall = 1_700_000_000_000
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"],
    })
    vi.spyOn(performance, "now").mockImplementation(() => mono)
    vi.spyOn(Date, "now").mockImplementation(() => wall)
    useLowLatencyStore.setState({ active: !host, offsetMs: 0, rttMs: 0, synced: false })
    const root = createRoot(doc.createElement("div") as unknown as HTMLElement)

    const step = () => {
      mono += 250
      wall += 250
      act(() => {
        vi.advanceTimersByTime(250)
      })
    }

    try {
      act(() => {
        root.render(
          <SocketContext.Provider
            value={{
              socket: socket as unknown as SocketContextValue["socket"],
              isConnected: true,
              clientId: "client-1",
              connect: () => {},
              disconnect: () => {},
              reconnect: () => {},
            }}
          >
            <ClockProbe host={host} />
          </SocketContext.Provider>,
        )
      })
      for (let i = 0; i < 4; i += 1) step()
      expect(pings).toHaveLength(5)
      const offsetBefore = useLowLatencyStore.getState().offsetMs

      const showPage = () => act(() => {
        visibility.dispatchEvent(new Event("visibilitychange"))
      })
      showPage()
      expect(pings).toHaveLength(5)

      wall += 8_000
      showPage()
      showPage()
      expect(pings).toHaveLength(6)
      for (let i = 0; i < 4; i += 1) step()

      expect(pings).toHaveLength(10)
      expect(useLowLatencyStore.getState().offsetMs).toBe(offsetBefore + 8_000)
      showPage()
      expect(pings).toHaveLength(10)
    } finally {
      act(() => root.unmount())
      useLowLatencyStore.getState().reset()
      vi.restoreAllMocks()
      vi.useRealTimers()
      vi.unstubAllGlobals()
    }
  })
})

describe("socket handshake", () => {
  const url = {
    host: { pathname: "/party/manager/g1", search: "", hash: "" },
    satellite: { pathname: "/satellite/g1", search: "", hash: "#pin=123456" },
    satelliteWithoutPin: { pathname: "/satellite/g1", search: "", hash: "" },
    kiosk: {
      pathname: "/satellite/g1",
      search: "?satellite=true&token=kiosk-token",
      hash: "",
    },
  }

  // The satellite role is decided once at boot, so load a fresh module per URL.
  async function boot(location: (typeof url)[keyof typeof url]) {
    const replaceState = vi.fn()
    const postMessage = vi.fn()
    vi.resetModules()
    vi.stubGlobal("window", {
      location: { hostname: "localhost", ...location },
      history: { replaceState },
      localStorage: { removeItem: () => {} },
      sessionStorage: {
        getItem: () => JSON.stringify({ token: "manager-token" }),
        setItem: () => {},
      },
    })
    vi.stubGlobal(
      "BroadcastChannel",
      class {
        postMessage = postMessage
        addEventListener() {}
        removeEventListener() {}
        close() {}
      },
    )
    const { socketClient } = await import("./socket-context")
    const cb = vi.fn()
    await (socketClient.auth as (cb: (data: object) => void) => unknown)(cb)

    return { payload: cb.mock.calls[0]?.[0], postMessage, replaceState }
  }

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  it("sends the manager session from the host's own tab", async () => {
    const { payload } = await boot(url.host)

    expect(payload).toMatchObject({ sessionToken: "manager-token" })
    expect(payload).not.toHaveProperty("satelliteToken")
  })

  // Also in a kiosk build: the kiosk token would let the PIN tab steer the game.
  it.each(["", "env-token"])("sends no credential from a PIN tab (env token %j)", async (envToken) => {
    vi.stubEnv("VITE_SATELLITE_TOKEN", envToken)
    const { payload, postMessage } = await boot(url.satellite)

    expect(Object.keys(payload)).toEqual(["clientId"])
    expect(postMessage).not.toHaveBeenCalled()
  })

  it("keeps the kiosk URL token and strips it from the address bar", async () => {
    const { payload, replaceState } = await boot(url.kiosk)

    expect(payload).toMatchObject({ satelliteToken: "kiosk-token" })
    expect(payload).not.toHaveProperty("sessionToken")
    expect(replaceState).toHaveBeenCalledWith(
      {},
      "",
      "/satellite/g1?satellite=true",
    )
  })

  it("keeps the build-time kiosk token", async () => {
    vi.stubEnv("VITE_SATELLITE_TOKEN", "env-token")
    const { payload } = await boot(url.satelliteWithoutPin)

    expect(payload).toMatchObject({ satelliteToken: "env-token" })
  })
})

describe("socket transport", () => {
  it.each(["allowed", "rejected", "silent", "retry"])("recovers with the available transport (%s)", async (upgrade) => {
    // The common workspace already has Socket.IO's server as a test dependency.
    const requireCommon = createRequire(new URL("../../../../../common/package.json", import.meta.url))
    const { Server } = requireCommon("socket.io")
    const http = createServer()
    const attempts: (string | null)[] = []
    let acceptPolling = upgrade !== "retry"
    let acceptWebSocket = upgrade === "allowed"
    const server = new Server(http, {
      path: "/_rust/socket.io/",
      allowUpgrades: false,
      allowRequest(request: IncomingMessage, callback: (message: string | null, allowed: boolean) => void) {
        const transport = new URL(request.url ?? "", "http://localhost").searchParams.get("transport")
        attempts.push(transport)
        // After the simulated network change, polling requests never get a response.
        if (upgrade === "silent" && transport === "polling" && !acceptPolling) return
        callback(null, acceptPolling || transport === "websocket")
      },
    })
    server.on("connection", (socket: { on: (event: string, handler: (ack: (ok: boolean) => void) => void) => void }) => {
      socket.on(EVENTS.MANAGER.LOGOUT, (ack) => ack(true))
    })
    const stalled = new Set<Socket>()
    if (upgrade !== "allowed") {
      const [handleUpgrade] = http.listeners("upgrade")
      http.removeAllListeners("upgrade")
      http.on("upgrade", (request, socket: Socket, head) => {
        if (acceptWebSocket) {
          handleUpgrade.call(http, request, socket, head)
          return
        }
        attempts.push("websocket")
        if (upgrade === "rejected") socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n")
        else stalled.add(socket)
      })
    }
    let client: typeof import("./socket-context").socketClient | undefined

    try {
      http.listen(0, "127.0.0.1")
      await once(http, "listening")
      const { port } = http.address() as AddressInfo
      vi.resetModules()
      vi.stubGlobal("location", new URL(`http://127.0.0.1:${port}`))
      const { socketClient, revokeSession } = await import("./socket-context")
      client = socketClient
      const retry = vi.fn()
      socketClient.io.reconnectionDelay(10).reconnectionDelayMax(10).on("reconnect_attempt", retry)

      if (upgrade === "silent") {
        const { useManagerStore } = await import("@razzoozle/web/features/game/stores/manager")
        useManagerStore.setState({ token: "test-session" })
        expect(await revokeSession("test-session")).toBe(true)
        expect(retry).not.toHaveBeenCalled()
      } else if (upgrade === "retry") {
        socketClient.io.timeout(1_500)
        socketClient.connect()
        await vi.waitFor(() => expect(retry).toHaveBeenCalledTimes(3), 7_000)
        expect(socketClient.io.listeners("open")).toHaveLength(1)
        acceptPolling = true
      } else {
        socketClient.connect()
      }

      await vi.waitFor(() => expect(socketClient.connected).toBe(true), 4_000)
      const expected = upgrade === "allowed" ? ["websocket"] : ["websocket", "polling"]
      expect(attempts.slice(0, expected.length)).toEqual(expected)
      expect(socketClient.io.engine.transport.name).toBe(upgrade === "allowed" ? "websocket" : "polling")
      if (upgrade === "silent") {
        socketClient.disconnect()
        attempts.length = 0
        acceptWebSocket = true
        acceptPolling = false
        socketClient.connect()
        await vi.waitFor(() => expect(socketClient.connected).toBe(true), 3_000)
        expect(attempts).toEqual(["websocket"])
        expect(socketClient.io.engine.transport.name).toBe("websocket")
      }
    } finally {
      client?.disconnect()
      vi.unstubAllGlobals()
      vi.resetModules()
      for (const socket of stalled) socket.destroy()
      http.closeAllConnections()
      await server.close()
    }
  })

  // The network accepts the WebSocket and closes it at one of three stages.
  it.each([
    ["at once", ["websocket", "polling"]],
    ["after the handshake", ["websocket", "polling"]],
    ["after connecting", ["websocket", "websocket", "polling"]],
  ])("stays on polling when the WebSocket closes %s", async (stage, expected) => {
    const requireCommon = createRequire(new URL("../../../../../common/package.json", import.meta.url))
    const { Server } = requireCommon("socket.io")
    const http = createServer()
    const attempts: (string | null)[] = []
    let blocked = true
    const server = new Server(http, {
      path: "/_rust/socket.io/",
      // A browser would try to upgrade again as soon as polling is connected.
      allowUpgrades: true,
      allowRequest(request: IncomingMessage, callback: (message: string | null, allowed: boolean) => void) {
        attempts.push(new URL(request.url ?? "", "http://localhost").searchParams.get("transport"))
        callback(null, true)
      },
    })
    type Connection = { transport: { name: string }; close: (discard?: boolean) => void }
    const closes = (connection: Connection) => blocked && connection.transport.name === "websocket"
    server.engine.on("connection", (connection: Connection) => {
      if (stage === "after the handshake" && closes(connection)) connection.close(true)
    })
    server.on("connection", ({ conn }: { conn: Connection }) => {
      if (stage === "after connecting" && closes(conn)) conn.close()
    })
    const [handleUpgrade] = http.listeners("upgrade")
    http.removeAllListeners("upgrade")
    http.on("upgrade", (request: IncomingMessage, socket: Socket, head) => {
      if (stage !== "at once" || !blocked) {
        handleUpgrade.call(http, request, socket, head)
        return
      }
      attempts.push("websocket")
      const accept = createHash("sha1")
        .update(`${request.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
        .digest("base64")
      socket.write(
        `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
      )
      socket.resume().end(Buffer.from([0x88, 0x00]))
    })
    let client: typeof import("./socket-context").socketClient | undefined

    try {
      http.listen(0, "127.0.0.1")
      await once(http, "listening")
      const { port } = http.address() as AddressInfo
      vi.resetModules()
      vi.stubGlobal("location", new URL(`http://127.0.0.1:${port}`))
      const { socketClient } = await import("./socket-context")
      client = socketClient
      socketClient.io.reconnectionDelay(10).reconnectionDelayMax(10)
      const transport = () => socketClient.connected && socketClient.io.engine.transport.name

      socketClient.connect()
      await vi.waitFor(() => expect(transport()).toBe("polling"), 3_000)
      const dropped = vi.fn()
      socketClient.on("disconnect", dropped)
      await new Promise((resolve) => setTimeout(resolve, 300))
      expect(dropped).not.toHaveBeenCalled()
      expect(transport()).toBe("polling")
      expect(attempts).toEqual(expected)

      // Another network cuts the polling connection and lets WebSockets through.
      blocked = false
      attempts.length = 0
      http.closeAllConnections()
      await vi.waitFor(() => expect(transport()).toBe("websocket"), 3_000)
      expect(attempts).toEqual(["websocket"])
    } finally {
      client?.disconnect()
      vi.unstubAllGlobals()
      vi.resetModules()
      http.closeAllConnections()
      await server.close()
    }
  })
})
