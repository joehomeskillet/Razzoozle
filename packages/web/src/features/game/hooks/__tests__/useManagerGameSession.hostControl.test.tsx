// A reload of the host tab must name the connection the server still holds.
// A duplicated tab copies that id and must not take the controls with it.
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
const sessionStorage = {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => storage.set(key, value),
  removeItem: (key: string) => storage.delete(key),
}
const held = new Set<string>()

const stubLocks = () => {
  vi.stubGlobal("navigator", {
    locks: {
      request: (name: string, _options: unknown, callback: (lock: object | null) => unknown) => {
        if (held.has(name)) {
          callback(null)
          return Promise.resolve()
        }
        held.add(name)
        const result = callback({ name })
        void Promise.resolve(result).finally(() => held.delete(name))
        return Promise.resolve()
      },
    },
  })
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

const reply = (hasControl: boolean) =>
  act(async () => {
    for (const handler of [...(h.handlers.get(EVENTS.MANAGER.SUCCESS_RECONNECT) ?? [])]) {
      handler({
        gameId: "game-a",
        hasControl,
        status: { name: STATUS.SELECT_ANSWER, data: { question: "Q" } },
        players: [],
        currentQuestion: { current: 1, total: 2 },
      })
    }
  })

beforeEach(() => {
  vi.useFakeTimers()
  storage.clear()
  held.clear()
  h.handlers.clear()
  h.socket.emit.mockClear()
  h.socket.id = "socket-new"
  h.socket.connected = true
  stubLocks()
  vi.stubGlobal("window", { sessionStorage })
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

it("sends the confirmed connection again after the host tab reloads", async () => {
  storage.set("razzoozle:host-socket:game-a", "socket-old")

  await renderHost()

  expect(sent()).toEqual([
    [EVENTS.MANAGER.RECONNECT, { gameId: "game-a", previousSocketId: "socket-old" }],
  ])
})

it("keeps naming that connection on the retry after a lost reply", async () => {
  storage.set("razzoozle:host-socket:game-a", "socket-old")
  await renderHost()
  h.socket.emit.mockClear()

  await reply(false)
  await act(async () => vi.advanceTimersByTimeAsync(5_000))

  expect(sent()).toEqual([
    [EVENTS.MANAGER.RECONNECT, { gameId: "game-a", previousSocketId: "socket-old" }],
  ])
})

it("does not let a duplicated tab take the controls with the copied connection", async () => {
  await renderHost()
  await reply(true)
  expect(sessionStorage.getItem("razzoozle:host-socket:game-a")).toBe("socket-new")

  const copy = createRoot(doc.createElement("div") as unknown as HTMLElement)
  h.socket.id = "socket-copy"
  h.socket.emit.mockClear()
  await act(async () => copy.render(<Host />))

  expect(sent()).toEqual([[EVENTS.MANAGER.RECONNECT, { gameId: "game-a" }]])
  await act(async () => copy.unmount())
})
