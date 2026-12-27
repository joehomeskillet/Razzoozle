// A reload of the host tab must name the connection the server still holds.
// A duplicated tab must never find the running tab's ID in sessionStorage.
import { createRoot, type Root } from "react-dom/client"
import { EVENTS } from "@razzoozle/common/constants"
import { STATUS } from "@razzoozle/common/types/game/status"
import { useManagerGameSession } from "@razzoozle/web/features/game/hooks/useManagerGameSession"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { createDomDocument } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { act } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

type Handler = (...args: unknown[]) => void

const h = vi.hoisted(() => ({
  handlers: new Map<string, Set<Handler>>(),
  socket: {
    id: "socket-new",
    connected: true,
    emit: vi.fn(),
  },
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => {
  const { useEffect } = await import("react")

  return {
    useSocket: () => ({ socket: h.socket, isConnected: h.socket.connected }),
    useEvent: (event: string, callback: Handler) => {
      useEffect(() => {
        const set = h.handlers.get(event) ?? new Set()
        h.handlers.set(event, set)
        set.add(callback)
        return () => {
          set.delete(callback)
        }
      }, [event, callback])
    },
  }
})

const storage = new Map<string, string>()
const sharedStorage = new Map<string, string>()
const sessionStorage = {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => storage.set(key, value),
  removeItem: (key: string) => storage.delete(key),
}
const page = Object.assign(new EventTarget(), {
  sessionStorage,
  localStorage: {
    getItem: (key: string) => sharedStorage.get(key) ?? null,
    setItem: (key: string, value: string) => sharedStorage.set(key, value),
  },
})
const key = (gameId = "game-a") => `razzoozle:host-socket:${gameId}`
const tabChannels = new Set<TestChannel>()

class TestChannel extends EventTarget {
  private readonly name: string

  constructor(name: string) {
    super()
    this.name = name
    tabChannels.add(this)
  }

  postMessage(data: unknown) {
    for (const channel of tabChannels) {
      if (channel !== this && channel.name === this.name) {
        queueMicrotask(() => channel.dispatchEvent(new MessageEvent("message", { data })))
      }
    }
  }

  close() {
    tabChannels.delete(this)
  }
}

let root: Root
let doc: ReturnType<typeof createDomDocument>

const Host = ({ gameId = "game-a" }: { gameId?: string }) => {
  useManagerGameSession(gameId, { requestControl: true, reconnectIfConnected: true })
  return null
}

const renderHost = (gameId?: string) =>
  act(async () => root.render(<Host gameId={gameId} />))

const sent = () => h.socket.emit.mock.calls.filter(([event]) => event === EVENTS.MANAGER.RECONNECT)

const receive = (event: string, ...args: unknown[]) => act(async () => {
  for (const handler of [...(h.handlers.get(event) ?? [])]) handler(...args)
})

const reply = (hasControl: boolean, gameId = "game-a") =>
  receive(EVENTS.MANAGER.SUCCESS_RECONNECT, {
    gameId,
    hasControl,
    status: { name: STATUS.SELECT_ANSWER, data: { question: "Q" } },
    players: [],
    currentQuestion: { current: 1, total: 2 },
  })

const reload = async (newSocketId: string, pageHide = true) => {
  if (pageHide) page.dispatchEvent(new Event("pagehide"))
  await act(async () => root.unmount())
  root = createRoot(doc.createElement("div") as unknown as HTMLElement)
  h.socket.id = newSocketId
  h.socket.emit.mockClear()
  await renderHost()
}

beforeEach(() => {
  vi.useFakeTimers()
  storage.clear()
  sharedStorage.clear()
  tabChannels.clear()
  h.handlers.clear()
  h.socket.emit.mockClear()
  h.socket.id = "socket-new"
  h.socket.connected = true
  vi.stubGlobal("window", page)
  vi.stubGlobal("BroadcastChannel", TestChannel)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  useManagerStore.getState().reset()
  doc = createDomDocument()
  vi.stubGlobal("document", doc)
  root = createRoot(doc.createElement("div") as unknown as HTMLElement)
})

afterEach(() => {
  act(() => root.unmount())
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

it("hands off on pagehide and consumes the confirmed connection on reload", async () => {
  await renderHost()
  await reply(true)
  expect(storage.has(key())).toBe(false)
  await reload("socket-reload")

  expect(sent()).toEqual([
    [EVENTS.MANAGER.RECONNECT, { gameId: "game-a", previousSocketId: "socket-new" }],
  ])
  expect(storage.has(key())).toBe(false)
})

it("keeps naming that connection on the retry after a lost reply", async () => {
  storage.set(key(), "socket-old")
  await renderHost()
  h.socket.emit.mockClear()

  await reply(false)
  await act(async () => vi.advanceTimersByTimeAsync(5_000))

  expect(sent()).toEqual([
    [EVENTS.MANAGER.RECONNECT, { gameId: "game-a", previousSocketId: "socket-old" }],
  ])
})

it("recovers after a crash without pagehide once the old connection goes away", async () => {
  await renderHost()
  await reply(true)
  await reload("socket-recovered", false)

  expect(storage.has(key())).toBe(false)
  await reply(false)
  expect(useManagerStore.getState().awaitingSync).toBe(true)
  h.socket.emit.mockClear()

  await act(async () => vi.advanceTimersByTimeAsync(5_000))
  expect(sent()).toEqual([[EVENTS.MANAGER.RECONNECT, { gameId: "game-a" }]])
  await reply(true)
  expect(useManagerStore.getState().awaitingSync).toBe(false)
  await act(async () => vi.advanceTimersByTimeAsync(5_000))
  expect(sent()).toHaveLength(1)
})

it("lets a new tab take over once the crashed host's connection is gone", async () => {
  // Another browser or a fresh tab: nothing in sessionStorage, no living host.
  await renderHost()
  expect(sent()).toEqual([[EVENTS.MANAGER.RECONNECT, { gameId: "game-a" }]])
  await reply(false)
  h.socket.emit.mockClear()

  await act(async () => vi.advanceTimersByTimeAsync(5_000))
  expect(sent()).toEqual([[EVENTS.MANAGER.RECONNECT, { gameId: "game-a" }]])
  await reply(true)
  expect(useManagerStore.getState().awaitingSync).toBe(false)
})

it("keeps a new tab read-only while the host runs in the same browser", async () => {
  await renderHost()
  await reply(true)
  storage.clear()
  const originalRoot = root
  root = createRoot(doc.createElement("div") as unknown as HTMLElement)
  h.socket.id = "socket-second"
  h.socket.emit.mockClear()
  await renderHost()
  await act(async () => originalRoot.unmount())
  await reply(false)
  await act(async () => vi.advanceTimersByTimeAsync(10_000))
  expect(sent()).toHaveLength(1)
})

it("keeps a duplicate read-only while the original reloads", async () => {
  await renderHost()
  await reply(true)
  const copiedStorage = new Map(storage)
  await reload("socket-reload")
  await act(async () => root.unmount())
  root = createRoot(doc.createElement("div") as unknown as HTMLElement)
  storage.clear()
  for (const [name, value] of copiedStorage) storage.set(name, value)

  h.socket.id = "socket-copy"
  h.socket.emit.mockClear()
  await renderHost()
  expect(sent()).toEqual([[EVENTS.MANAGER.RECONNECT, { gameId: "game-a", preserveHost: true }]])
  await reply(false)
  // The original connection can disappear during this interval.
  await act(async () => vi.advanceTimersByTimeAsync(10_000))
  expect(sent()).toHaveLength(1)
  await receive("connect")
  expect(sent().at(-1)).toEqual([
    EVENTS.MANAGER.RECONNECT, { gameId: "game-a", displayOnly: true },
  ])
})

it("recognises a duplicate while the original document is still running", async () => {
  await renderHost()
  await reply(true)
  const originalRoot = root
  root = createRoot(doc.createElement("div") as unknown as HTMLElement)
  h.socket.id = "socket-copy"
  h.socket.emit.mockClear()
  await renderHost()
  await act(async () => originalRoot.unmount())
  expect(sent()).toEqual([[EVENTS.MANAGER.RECONNECT, { gameId: "game-a", preserveHost: true }]])
  await reply(false)
  await act(async () => vi.advanceTimersByTimeAsync(10_000))
  expect(sent()).toHaveLength(1)
})

it("saves the newest confirmed socket after leaving the route and returning", async () => {
  await renderHost()
  await reply(true)
  await act(async () => root.render(null))
  await renderHost()
  await reply(true)
  h.socket.id = "socket-changed"
  await receive("connect")
  await reply(true)
  await reload("socket-reload")

  expect(sent()).toEqual([
    [EVENTS.MANAGER.RECONNECT, { gameId: "game-a", previousSocketId: "socket-changed" }],
  ])
})

it("uses the previous socket for the requested game and ignores a delayed reply from another", async () => {
  await renderHost()
  await reply(true)
  storage.set(key("game-b"), "socket-b")
  h.socket.emit.mockClear()
  await renderHost("game-b")
  await reply(true, "game-a")

  expect(sent()).toEqual([
    [EVENTS.MANAGER.RECONNECT, { gameId: "game-b", previousSocketId: "socket-b" }],
  ])
  expect(useManagerStore.getState().gameId).toBe("game-a")
  expect(useManagerStore.getState().awaitingSync).toBe(true)
  expect(storage.has(key("game-b"))).toBe(false)
  await reply(true, "game-b")
  expect(useManagerStore.getState().gameId).toBe("game-b")
})
