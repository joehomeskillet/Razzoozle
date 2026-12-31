// Host commands on a real Socket.IO client: its send buffer, acknowledgements and
// disconnect handling are the library's own, only the transport is a stub.
import { EVENTS } from "@razzoozle/common/constants"
import { STATUS } from "@razzoozle/common/types/game/status"
import { AutoModeContext } from "@razzoozle/web/features/game/audience"
import RoundRecap from "@razzoozle/web/features/game/components/states/RoundRecap"
import { useHostCommand } from "@razzoozle/web/features/game/hooks/useHostCommand"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { useQuestionStore } from "@razzoozle/web/features/game/stores/question"
import type { DomElement } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import {
  mount,
  mountHook,
  toast,
  unmount,
} from "@razzoozle/web/features/manager/components/configurations/testHarness"
import { act } from "react"
import { Manager, type Socket } from "socket.io-client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const context = vi.hoisted(() => ({ socket: null as unknown, isConnected: true }))

vi.mock("@tanstack/react-router", () => ({ useRouterState: () => "stage" }))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useSocket: () => ({ ...context }),
}))
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))
vi.mock("react-hot-toast", async () => ({
  default: (await import("@razzoozle/web/features/manager/components/configurations/testHarness")).toast,
}))
vi.mock(
  "@razzoozle/web/features/experience-kit/feedback/experienceFeedbackService",
  () => ({ fireFeedback: vi.fn() }),
)

vi.mock("@razzoozle/web/experiences/shared/test-utils/dom-shim", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@razzoozle/web/experiences/shared/test-utils/dom-shim")>()

  return {
    ...actual,
    // The recap swaps its cards and draws SVG icons.
    createDomDocument: () => {
      const document = actual.createDomDocument()
      const plain = document.createElement
      const createElement = (tag: string) =>
        Object.assign(plain(tag), {
          insertBefore(this: DomElement, child: DomElement, sibling: DomElement) {
            child.parentNode?.removeChild(child)
            child.parentNode = this
            this.children.splice(this.children.indexOf(sibling), 0, child)
          },
        })

      return Object.assign(document, {
        createElement,
        createElementNS: (_namespace: string, tag: string) => createElement(tag),
      })
    },
  }
})

let socket: Socket
let heartbeatOverdue: boolean
/** Events that reached the transport, with their payload. */
let wire: { id?: number; data: [string, unknown] }[]

const internal = (name: string, ...args: unknown[]) =>
  act(async () => Reflect.get(socket, name).apply(socket, args))
const connect = () => internal("onconnect", "sid")
const disconnect = () => internal("onclose", "transport close")
const answer = (value: unknown) => internal("onack", { id: wire.at(-1)?.id, data: [value] })
const confirm = () => answer(true)

beforeEach(async () => {
  vi.useFakeTimers()
  wire = []
  heartbeatOverdue = false
  const manager = new Manager("http://localhost", { autoConnect: false })
  socket = manager.socket("/")
  Object.assign(manager, {
    engine: { transport: { writable: true }, _hasPingExpired: () => heartbeatOverdue },
    _packet: (packet: (typeof wire)[number]) => wire.push(packet),
  })
  context.socket = socket
  useManagerStore.setState({
    gameId: "game-a",
    awaitingSync: false,
    status: { name: STATUS.SHOW_LEADERBOARD, data: {} } as never,
  })
  useQuestionStore.getState().setQuestionStates({ current: 2, total: 5 })
  await connect()
})

afterEach(async () => {
  await unmount()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

const next = async () => {
  const hook = await mountHook(useHostCommand)

  return hook().sendCommand(EVENTS.MANAGER.NEXT_QUESTION, { gameId: "game-a" })
}

it("does not leave a click in the buffer when only the heartbeat is overdue", async () => {
  heartbeatOverdue = true
  expect(socket.connected).toBe(true)
  expect(await next()).toBe(false)
  expect(toast.error).toHaveBeenCalledWith("errors:connection.offline", expect.anything())

  await disconnect()
  heartbeatOverdue = false
  await connect()
  await act(async () => vi.advanceTimersByTimeAsync(10_000))
  expect(wire).toEqual([])
  expect(toast.error).toHaveBeenCalledOnce()
})

it("names the screen and question a click belongs to and waits for the answer", async () => {
  const sent = next()
  await vi.waitFor(() => expect(wire).toHaveLength(1))
  expect(wire[0]?.data).toEqual([
    EVENTS.MANAGER.NEXT_QUESTION,
    { gameId: "game-a", screen: STATUS.SHOW_LEADERBOARD, questionIndex: 1 },
  ])
  await confirm()

  expect(await sent).toBe(true)
  expect(toast.error).not.toHaveBeenCalled()
})

it.each([
  ["breaks off", disconnect, "errors:connection.interrupted"],
  [
    "stays silent",
    () => act(async () => vi.advanceTimersByTimeAsync(5_000)),
    "errors:connection.timeout",
  ],
])("tells the host about a click when the connection %s", async (_case, lose, message) => {
  const sent = next()
  await vi.waitFor(() => expect(wire).toHaveLength(1))
  await lose()

  expect(await sent).toBe(false)
  expect(toast.error).toHaveBeenCalledExactlyOnceWith(message, expect.anything())
})

it.each([
  ["is not in control of the game", false, "errors:class.unauthorized"],
  ["clicked on a screen that is gone", "errors:game.commandOutdated", "errors:game.commandOutdated"],
  ["has already been told why", null, undefined],
])("reports a refused command as failed when the host %s", async (_case, value, message) => {
  const sent = next()
  await vi.waitFor(() => expect(wire).toHaveLength(1))
  await answer(value)

  expect(await sent).toBeNull()
  expect(vi.mocked(toast.error).mock.calls.map(([text]) => text)).toEqual(message ? [message] : [])
})

it("does not cut the server countdown short when the round recap reaches its final cue", async () => {
  useManagerStore.setState({
    status: { name: STATUS.SHOW_ROUND_RECAP, data: { round: 2, roundRecap: [] } } as never,
  })
  await mount(
    <AutoModeContext.Provider value>
      <RoundRecap data={{ round: 2, roundRecap: [] }} />
    </AutoModeContext.Provider>,
  )
  await act(async () => vi.advanceTimersByTimeAsync(2_500))
  expect(wire.map(({ data }) => data[0])).toEqual([EVENTS.DISPLAY.SET_RECAP])
})

it("lets the host leave the round recap after the first advance was lost", async () => {
  useManagerStore.setState({
    status: { name: STATUS.SHOW_ROUND_RECAP, data: { roundRecap: [] } } as never,
  })
  await mount(<RoundRecap data={{ roundRecap: [] }} />)
  const finalCue = () => act(async () => vi.advanceTimersByTimeAsync(2_000))
  await finalCue()
  expect(wire.map(({ data }) => data[0])).toEqual([EVENTS.MANAGER.SHOW_LEADERBOARD])

  await disconnect()
  await connect()
  await finalCue()
  expect(wire).toHaveLength(2)

  await confirm()
  await act(async () => vi.advanceTimersByTimeAsync(10_000))
  expect(wire).toHaveLength(2)
})

it("does not send a refused advance from the round recap again", async () => {
  useManagerStore.setState({
    status: { name: STATUS.SHOW_ROUND_RECAP, data: { roundRecap: [] } } as never,
  })
  await mount(<RoundRecap data={{ roundRecap: [] }} />)
  await act(async () => vi.advanceTimersByTimeAsync(2_000))
  expect(wire).toHaveLength(1)

  await answer("errors:game.commandOutdated")
  await act(async () => vi.advanceTimersByTimeAsync(10_000))
  expect(wire).toHaveLength(1)
  expect(toast.error).toHaveBeenCalledOnce()
})
