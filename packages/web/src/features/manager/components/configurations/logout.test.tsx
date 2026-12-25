import { EVENTS } from "@razzoozle/common/constants"
import type { ManagerConfig } from "@razzoozle/common/types/manager"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { createServer, type Server, type ServerResponse } from "node:http"
import type { AddressInfo } from "node:net"
import { act, Children, isValidElement, type ReactElement, type ReactNode } from "react"
import toast from "react-hot-toast"
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest"

import { mount, resetHarness } from "./testHarness"

// The real socket context and socket.io client against an HTTP server.

const ui = vi.hoisted(() => ({
  headerActions: null as unknown,
  navigate: vi.fn(),
}))

vi.mock("react-i18next", async () => (await import("./testHarness")).i18n)
vi.mock("react-hot-toast", () => ({
  default: { loading: vi.fn(), success: vi.fn(), error: vi.fn(), dismiss: vi.fn() },
}))
vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  useNavigate: () => ui.navigate,
  useParams: () => ({ tab: "play" }),
}))
vi.mock("@razzoozle/web/features/manager/components/console/ConsoleShell", () => ({
  default: (props: { headerActions: unknown }) => {
    ui.headerActions = props.headerActions
    return null
  },
}))

/**
 * The part of the server a logout needs, over Socket.IO's polling transport.
 * As in rust/server/src/socket/manager/auth.rs, a logout revokes the token of
 * its own connection and closes it.
 */
const startServer = async (sessions: Set<string>, port = 0) => {
  interface Connection {
    token?: string
    queue: string[]
    poll?: ServerResponse
  }
  const connections = new Map<string, Connection>()
  let pendingLogout: (() => void) | undefined
  const push = (connection: Connection, packet: string) => {
    connection.queue.push(packet)
    if (!connection.poll) return
    connection.poll.end(connection.queue.splice(0).join("\u001e"))
    connection.poll = undefined
  }
  const receive = (connection: Connection, packet: string) => {
    if (packet.startsWith("40")) {
      connection.token = JSON.parse(packet.slice(2)).sessionToken
      push(connection, '40{"sid":"socket"}')
    } else if (packet.startsWith("42")) {
      const eventStart = packet.indexOf("[")
      const ackId = packet.slice(2, eventStart)
      const [event] = JSON.parse(packet.slice(eventStart))
      const known = connection.token !== undefined && sessions.has(connection.token)
      if (event === EVENTS.MANAGER.LOGOUT && known && ackId) {
        const token = connection.token!
        pendingLogout = () => {
          sessions.delete(token)
          push(connection, `43${ackId}[true]`)
          push(connection, "41")
        }
      } else if (event === EVENTS.MANAGER.GET_CONFIG) {
        push(connection, `42${JSON.stringify([known ? EVENTS.MANAGER.CONFIG : EVENTS.MANAGER.UNAUTHORIZED, {}])}`)
      }
    }
  }
  const server: Server = createServer((request, response) => {
    const sid = new URL(request.url ?? "", "http://localhost").searchParams.get("sid")
    if (!sid) {
      const id = String(connections.size + 1)
      connections.set(id, { queue: [] })
      response.end(`0${JSON.stringify({ sid: id, upgrades: [], pingInterval: 25_000, pingTimeout: 20_000, maxPayload: 1e6 })}`)
      return
    }
    const connection = connections.get(sid)
    if (!connection) {
      response.writeHead(400).end()
    } else if (request.method === "GET") {
      connection.poll = response
      if (connection.queue.length > 0) push(connection, connection.queue.pop()!)
    } else {
      let body = ""
      request.on("data", (chunk) => (body += chunk))
      request.on("end", () => {
        response.end("ok")
        for (const packet of body.split("\u001e")) receive(connection, packet)
      })
    }
  })
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve))
  return {
    port: (server.address() as AddressInfo).port,
    connectedWith: (token: string) =>
      [...connections.values()].filter((connection) => connection.token === token).length,
    hasPendingLogout: () => pendingLogout !== undefined,
    confirmLogout: () => {
      pendingLogout?.()
      pendingLogout = undefined
    },
    resetLogout: () => { pendingLogout = undefined },
    stop: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve())
        server.closeAllConnections()
      }),
  }
}

const sessions = new Set<string>()
let server: Awaited<ReturnType<typeof startServer>>
let Configurations: typeof import(".").default
let SocketProvider: typeof import("@razzoozle/web/features/game/contexts/socket-context").SocketProvider
let socketClient: typeof import("@razzoozle/web/features/game/contexts/socket-context").socketClient

const stubLocation = () =>
  vi.stubGlobal("location", {
    protocol: "http:",
    host: `127.0.0.1:${server.port}`,
    hostname: "127.0.0.1",
    port: String(server.port),
  })

beforeAll(async () => {
  server = await startServer(sessions)
  // The client reads its address while the module loads.
  stubLocation()
  ;({ SocketProvider, socketClient } = await import(
    "@razzoozle/web/features/game/contexts/socket-context"
  ))
  ;({ default: Configurations } = await import("."))
}, 180_000)
beforeEach(() => {
  stubLocation()
  server.resetLogout()
  sessions.clear()
  sessions.add("session").add("other-device")
  vi.clearAllMocks()
  vi.spyOn(console, "error").mockImplementation(() => undefined)
})
afterEach(async () => {
  await resetHarness()
  vi.restoreAllMocks()
})
afterAll(() => server.stop())

const openConsole = async () => {
  const config = { quizz: [], results: [], submissions: [] } as unknown as ManagerConfig
  useManagerStore.setState({ token: "session", role: "admin", config })
  await mount(
    <SocketProvider>
      <Configurations data={config} />
    </SocketProvider>,
  )
  await act(async () => void socketClient.connect())
  await vi.waitFor(() => expect(socketClient.connected).toBe(true), 10_000)
}

const logout = async () => {
  const header = ui.headerActions as ReactElement<{ children: ReactNode }>
  const button = Children.toArray(header.props.children).find(
    (child): child is ReactElement<{ title?: string; onClick: () => Promise<void> }> =>
      isValidElement<{ title?: string }>(child) && child.props.title === "manager:logout",
  )
  await act(async () => { void button?.props.onClick() })
}

/** What the server answers to a new connection that presents the token. */
const answerTo = async (token: string) => {
  socketClient.disconnect()
  useManagerStore.setState({ token })
  const answer = new Promise<string>((resolve) => {
    socketClient.once(EVENTS.MANAGER.CONFIG, () => resolve("config"))
    socketClient.once(EVENTS.MANAGER.UNAUTHORIZED, () => resolve("unauthorized"))
  })
  socketClient.connect()
  socketClient.emit(EVENTS.MANAGER.GET_CONFIG)
  return answer
}

const waitForLogoutPacket = () =>
  vi.waitFor(() => expect(server.hasPendingLogout()).toBe(true), 4_000)

const waitForLocalLogout = () =>
  act(async () => vi.waitFor(() => {
    expect(useManagerStore.getState()).toMatchObject({ token: null, role: null, config: null })
    expect(ui.navigate).toHaveBeenCalledWith({ to: "/manager" })
  }, 10_000))

it("revokes the session, empties the console and opens the login", async () => {
  await openConsole()
  const connections = server.connectedWith("session")
  await logout()
  await waitForLogoutPacket()
  expect(server.connectedWith("session")).toBe(connections)
  expect(socketClient.connected).toBe(true)
  expect(useManagerStore.getState().token).toBe("session")
  expect(ui.navigate).not.toHaveBeenCalled()

  server.confirmLogout()
  await waitForLocalLogout()
  expect(await answerTo("session")).toBe("unauthorized")
  expect(await answerTo("other-device")).toBe("config")
  expect(toast.error).not.toHaveBeenCalled()
}, 60_000)

it("revokes the session after a logout without a connection", async () => {
  await openConsole()
  await server.stop()
  await act(async () =>
    vi.waitFor(() => expect(socketClient.connected).toBe(false), 10_000),
  )
  await logout()
  server = await startServer(sessions, server.port)
  await waitForLogoutPacket()
  server.confirmLogout()
  await waitForLocalLogout()
  expect(await answerTo("session")).toBe("unauthorized")
}, 60_000)

it("shows that the revocation was unconfirmed when the ack is missing", async () => {
  await openConsole()
  await logout()
  await waitForLogoutPacket()
  await waitForLocalLogout()
  expect(toast.error).toHaveBeenCalledWith("errors:manager.logoutUnconfirmed")
  expect(await answerTo("session")).toBe("config")
}, 60_000)
