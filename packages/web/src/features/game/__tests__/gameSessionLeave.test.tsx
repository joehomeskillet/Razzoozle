// Leave/return behaviour of the live-game routes (host, player, beamer, satellite):
// what is sent to the server when a route is left or re-entered, and what the
// user sees while waiting. Real routes, stores and session hooks; the socket,
// router and presentation shell are stubbed. Node env + minimal DOM shim, same
// approach as contexts/socket-context.test.tsx (no jsdom in this package).
import { EVENTS } from "@razzoozle/common/constants"
import { STATUS } from "@razzoozle/common/types/game/status"
import { useAnswerStore } from "@razzoozle/web/features/game/stores/answer"
import { useLowLatencyStore } from "@razzoozle/web/features/game/stores/lowLatency"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import {
  act,
  type ComponentType,
  createElement,
  type ReactNode,
  useEffect,
} from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

type Handler = (...args: unknown[]) => void
type BlockerOptions = {
  shouldBlockFn: (args: { action: string }) => boolean
  disabled: boolean
}

const h = vi.hoisted(() => {
  const handlers = new Map<string, Set<(...args: unknown[]) => void>>()

  return {
    handlers,
    socket: {
      connected: true,
      id: "socket-1",
      emit: vi.fn(),
      sendBuffer: [],
      timeout: () => h.socket,
    } as {
      connected: boolean
      id: string
      emit: ReturnType<typeof vi.fn>
      sendBuffer: unknown[]
      timeout: () => unknown
    },
    navigate: vi.fn(),
    gameId: "game-a",
    replaceLocation: vi.fn(),
    toastError: vi.fn(),
    blockerOptions: null as unknown,
    blocker: { status: "idle" } as {
      status: string
      proceed?: () => void
      reset?: () => void
    },
    playerDialog: null as null | { open?: boolean; onConfirm: () => void },
    hostDialog: null as null | {
      open: boolean
      onOpenChange: (open: boolean) => void
    },
    hostConfirm: null as null | (() => void),
    resumeHere: undefined as undefined | (() => void),
    hostNext: null as null | (() => Promise<boolean> | undefined),
    pinInput: null as null | { onChange: (value: string) => void },
    answerMounts: 0,
  }
})

vi.mock("@razzoozle/web/components/AnimatedErrorPage", () => ({ default: () => null }))
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: object) => options,
  useNavigate: () => h.navigate,
  useParams: () => ({ gameId: h.gameId }),
  useSearch: () => ({}),
  useBlocker: (options: unknown) => {
    h.blockerOptions = options

    return h.blocker
  },
  useRouterState: ({ select }: { select: (_state: object) => unknown }) => select({ location: { pathname: "/party/game" } }),
}))

vi.mock("react-i18next", () => {
  const t = (key: string) => key

  return { useTranslation: () => ({ t }) }
})

vi.mock("react-hot-toast", () => ({ default: { error: h.toastError } }))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  socketClient: h.socket,
  useSocket: () => ({ socket: h.socket, isConnected: h.socket.connected }),
  useClockSync: () => {},
  useEvent: (event: string, callback: Handler) => {
    useEffect(() => {
      const set = h.handlers.get(event) ?? new Set()
      set.add(callback)
      h.handlers.set(event, set)

      return () => {
        set.delete(callback)
      }
    }, [event, callback])
  },
}))

vi.mock("@razzoozle/web/features/game/phone/PhoneFrame", () => ({
  PhoneFrame: ({ children }: { children?: ReactNode }) => children,
}))
vi.mock("@razzoozle/web/features/game/phone/phoneStates", () => ({
  PHONE_STATE_COMPONENTS: {
    WAIT: () => null,
    FINISHED: () => "finished",
    SHOW_QUESTION: () => null,
    SELECT_ANSWER: () => {
      useEffect(() => {
        h.answerMounts += 1
      }, [])

      return null
    },
  },
}))

vi.mock("@razzoozle/web/features/game/utils/presenterStates", async (original) => ({
  ...(await original<object>()),
  GAME_STATE_COMPONENTS_MANAGER: {
    SHOW_ROOM: () => null,
    // Keyed: the DOM shim does not see in-place text updates.
    SHOW_QUESTION: ({ data }: { data: { question: string } }) => (
      <p key={data.question}>{data.question}</p>
    ),
    SHOW_ROUND_RECAP: (await import(
      "@razzoozle/web/features/game/components/states/RoundRecap"
    )).default,
    WAIT: () => "player-lobby",
    FINISHED: () => null,
  },
}))

vi.mock("@razzoozle/web/features/game/components/GameWrapper", () => ({
  default: (props: { children?: ReactNode; onNext?: () => Promise<boolean> | undefined }) => {
    h.hostNext = props.onNext ?? null

    return props.children
  },
}))
vi.mock("@razzoozle/web/features/game/components/PluginRenderSlot", () => ({
  default: () => null,
}))
vi.mock(
  "@razzoozle/web/features/manager/components/configurations/ExperienceStartWarning",
  () => ({ default: () => null }),
)
vi.mock("@razzoozle/web/features/game/phone/PhoneNotice", () => ({
  PhoneNotice: ({ id, onAction }: { id: string; onAction?: () => void }) => {
    h.resumeHere = id === "otherTab" ? onAction : undefined

    return <p>ended</p>
  },
}))
vi.mock(
  "@razzoozle/web/features/game/components/player/PyramidConfidenceSelector",
  () => ({ default: () => <p>wager</p> }),
)
vi.mock("@razzoozle/web/components/Loader", () => ({
  default: () => <i data-testid="loader" />,
}))
vi.mock("@razzoozle/web/features/game/phone/leave", () => ({
  LeaveBoard: ({ open, onLeave }: { open: boolean; onLeave: () => void }) => {
    h.playerDialog = { open, onConfirm: onLeave }

    return null
  },
}))
vi.mock("@razzoozle/web/components/PinInput", () => ({
  default: (props: { onChange: (value: string) => void }) => {
    h.pinInput = props

    return null
  },
}))
vi.mock("@radix-ui/react-alert-dialog", () => {
  const Pass = ({ children }: { children?: ReactNode }) => children

  return {
    Root: ({
      children,
      ...props
    }: {
      children?: ReactNode
      open: boolean
      onOpenChange: (open: boolean) => void
    }) => {
      h.hostDialog = props

      return children
    },
    Portal: Pass,
    Overlay: () => null,
    Content: Pass,
    Title: Pass,
    Description: Pass,
    Cancel: Pass,
    Action: ({ onClick }: { onClick: () => void }) => {
      h.hostConfirm = onClick

      return null
    },
  }
})

import { Route as DisplayRoute } from "@razzoozle/web/pages/display/play"
import { Route as PlayerRoute } from "@razzoozle/web/pages/party/$gameId"
import { Route as HostRoute } from "@razzoozle/web/pages/party/manager/$gameId"
import { Route as SatelliteRoute } from "@razzoozle/web/pages/satellite/$gameId"

type TestRoute = {
  component: ComponentType
  onLeave?: (match: { params: object; search: object }) => void
}
const hostRoute = HostRoute as unknown as TestRoute
const playerRoute = PlayerRoute as unknown as TestRoute
const displayRoute = DisplayRoute as unknown as TestRoute
const satelliteRoute = SatelliteRoute as unknown as TestRoute

type FakeNode = { children: FakeNode[]; textContent?: string } & Record<
  string,
  unknown
>

const createFakeDocument = () => {
  const noop = () => {}
  const createElementNode = (tag: string): FakeNode => {
    const attributes = new Map<string, string>()
    const node: FakeNode = {
      nodeType: 1,
      nodeName: tag.toUpperCase(),
      tagName: tag.toUpperCase(),
      namespaceURI: "http://www.w3.org/1999/xhtml",
      ownerDocument: doc,
      style: {},
      children: [],
      appendChild: (child: FakeNode) => node.children.push(child),
      insertBefore: (child: FakeNode) => node.children.unshift(child),
      removeChild: (child: FakeNode) => {
        node.children = node.children.filter((other) => other !== child)
      },
      addEventListener: noop,
      removeEventListener: noop,
      getAttribute: (name: string) => attributes.get(name) ?? null,
      setAttribute: (name: string, value: string) => attributes.set(name, value),
      removeAttribute: (name: string) => attributes.delete(name),
    }

    return node
  }
  const doc: Record<string, unknown> = {
    nodeType: 9,
    activeElement: null,
    createElement: createElementNode,
    createElementNS: (_namespace: string, tag: string) => createElementNode(tag),
    createTextNode: (text: string) => ({ nodeType: 3, textContent: text, children: [] }),
    addEventListener: noop,
    removeEventListener: noop,
  }
  doc.documentElement = createElementNode("html")
  doc.body = createElementNode("body")

  return doc as { createElement: typeof createElementNode }
}

const findNode = (node: FakeNode, tag: string): FakeNode | undefined =>
  node.tagName === tag
    ? node
    : node.children.map((child) => findNode(child, tag)).find(Boolean)

const allText = (node: FakeNode): string =>
  [node.textContent ?? "", ...node.children.map(allText)].join(" ")

const storage = () => {
  const values = new Map<string, string>()

  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  }
}

let root: Root
let container: FakeNode
let sessionStorage: ReturnType<typeof storage>

const mount = (route: TestRoute) => {
  act(() => {
    root.render(createElement(route.component))
  })
}
const receive = (event: string, ...args: unknown[]) => {
  act(() => {
    for (const handler of [...(h.handlers.get(event) ?? [])]) {
      handler(...args)
    }
  })
}
const sent = (event: string) =>
  h.socket.emit.mock.calls.filter(([name]) => name === event)
/** The server's answer to the last command, or the error if it got lost. */
const answer = (error: Error | null, reply?: boolean | string | null) =>
  act(async () => h.socket.emit.mock.calls.at(-1)?.[2](error, reply))
const leave = (route: TestRoute) =>
  route.onLeave?.({
    params: { gameId: "game-a" },
    search: { gameId: "game-a" },
  })
const blockerOptions = () => h.blockerOptions as BlockerOptions

beforeEach(() => {
  vi.useFakeTimers()
  const doc = createFakeDocument()
  sessionStorage = storage()
  vi.stubGlobal("document", doc)
  vi.stubGlobal("window", {
    document: doc,
    sessionStorage,
    location: { hash: "", replace: h.replaceLocation },
    addEventListener: (type: string, listener: () => void) => {
      // Simulate the forward step when a blocked Back is reset.
      if (type === "popstate") listener()
    },
    removeEventListener: () => {},
    HTMLIFrameElement: function HTMLIFrameElement() {},
    setInterval,
    clearInterval,
  })
  vi.stubGlobal("localStorage", storage())
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  h.handlers.clear()
  h.socket.connected = true
  h.socket.id = "socket-1"
  h.gameId = "game-a"
  h.blocker = { status: "idle" }
  h.playerDialog = null
  h.hostDialog = null
  usePlayerStore.getState().reset()
  useAnswerStore.getState().reset()
  useLowLatencyStore.getState().reset()
  useManagerStore.setState({
    status: null,
    awaitingSync: false,
    gameId: null,
    config: null,
    experienceTransition: null,
  })
  container = doc.createElement("div")
  root = createRoot(container as unknown as HTMLElement)
})

afterEach(() => {
  act(() => root.unmount())
  vi.clearAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe("host route", () => {
  const openRunningGame = () => {
    useManagerStore.getState().setGameId("game-a")
    useManagerStore
      .getState()
      .setStatus(STATUS.SHOW_ROOM, { text: "x", inviteCode: "123456" })
    mount(hostRoute)
  }
  const confirmEnd = () => {
    openRunningGame()
    act(() => h.hostDialog?.onOpenChange(true))
    act(() => h.hostConfirm?.())
  }
  const answerSessionCheck = (error: Error | null, signedIn?: boolean) => {
    const answer = sent(EVENTS.MANAGER.GET_CONFIG).at(-1)?.[1] as Handler
    act(() => answer(error, signedIn))
  }
  const loginForThisGame = {
    to: "/manager",
    search: { redirect: "/party/manager/game-a" },
    replace: true,
  }

  it("asks for the running game when entered on a live socket", () => {
    mount(hostRoute)

    expect(sent(EVENTS.MANAGER.RECONNECT)).toEqual([
      [EVENTS.MANAGER.RECONNECT, { gameId: "game-a" }],
    ])
    expect(allText(container)).toContain("common:connecting")
  })

  it("sends no command between a connection loss and the server's current state", async () => {
    openRunningGame()
    const next = () => act(async () => h.hostNext?.())
    const show = (name: string) =>
      receive(EVENTS.MANAGER.SUCCESS_RECONNECT, {
        gameId: "game-a",
        hasControl: true,
        status: { name, data: { question: "Q" } },
        players: [],
        currentQuestion: { current: 1, total: 2 },
      })
    show(STATUS.SHOW_LEADERBOARD)
    h.socket.emit.mockClear()

    h.socket.connected = false
    mount(hostRoute)
    expect(await next()).toBe(false)
    expect(h.toastError).toHaveBeenLastCalledWith(
      "errors:connection.offline",
      expect.anything(),
    )

    // Back online, but still on the old screen until the server has answered.
    h.socket.connected = true
    h.socket.id = "socket-2"
    receive("connect")
    expect(await next()).toBe(false)
    expect(h.socket.emit.mock.calls).toEqual([
      [
        EVENTS.MANAGER.RECONNECT,
        { gameId: "game-a", previousSocketId: "socket-1" },
      ],
    ])

    show(STATUS.SELECT_ANSWER)
    const confirmed = h.hostNext?.()
    await answer(null, true)
    expect(await confirmed).toBe(true)
    expect(sent(EVENTS.MANAGER.NEXT_QUESTION)).toEqual([])
    expect(sent(EVENTS.MANAGER.ABORT_QUIZ)).toEqual([
      [
        EVENTS.MANAGER.ABORT_QUIZ,
        { gameId: "game-a", screen: STATUS.SELECT_ANSWER, questionIndex: 0 },
        expect.any(Function),
      ],
    ])
  })

  it("reclaims control when the first reconnect reply was lost", async () => {
    openRunningGame()
    const snapshot = (hasControl: boolean) =>
      receive(EVENTS.MANAGER.SUCCESS_RECONNECT, {
        gameId: "game-a",
        hasControl,
        status: { name: STATUS.SELECT_ANSWER, data: { question: "Q" } },
        players: [],
        currentQuestion: { current: 1, total: 2 },
      })
    snapshot(true)
    h.socket.id = "socket-2"
    receive("connect")
    // The second connection claimed the game, then dropped before the reply.
    h.socket.id = "socket-3"
    receive("connect")
    snapshot(false)
    h.socket.emit.mockClear()
    expect(useManagerStore.getState().awaitingSync).toBe(true)
    expect(await h.hostNext?.()).toBe(false)
    act(() => vi.advanceTimersByTime(5_000))
    expect(h.socket.emit.mock.calls).toEqual([
      [EVENTS.MANAGER.RECONNECT, { gameId: "game-a", previousSocketId: "socket-1" }],
    ])

    snapshot(true)
    act(() => vi.advanceTimersByTime(10_000))
    expect(sent(EVENTS.MANAGER.RECONNECT)).toHaveLength(1)
    const confirmed = h.hostNext?.()
    await answer(null, true)
    expect(await confirmed).toBe(true)
    expect(sent(EVENTS.MANAGER.ABORT_QUIZ)).toHaveLength(1)
  })

  it("does not tell the server to leave when the route is merely left", () => {
    openRunningGame()
    leave(hostRoute)
    act(() => root.unmount())

    expect(sent(EVENTS.MANAGER.LEAVE)).toEqual([])
  })

  it("holds browser Back but lets in-app navigation through", () => {
    openRunningGame()

    expect(blockerOptions().disabled).toBe(false)
    expect(blockerOptions().shouldBlockFn({ action: "BACK" })).toBe(true)
    expect(blockerOptions().shouldBlockFn({ action: "PUSH" })).toBe(false)
    expect(blockerOptions().shouldBlockFn({ action: "FORWARD" })).toBe(false)
  })

  it("stays in the game when the Back question is dismissed", () => {
    h.blocker = { status: "blocked", proceed: vi.fn(), reset: vi.fn() }
    openRunningGame()

    expect(h.hostDialog?.open).toBe(true)
    act(() => h.hostDialog?.onOpenChange(false))

    expect(h.blocker.reset).toHaveBeenCalledOnce()
    expect(h.blocker.proceed).not.toHaveBeenCalled()
    expect(sent(EVENTS.MANAGER.LEAVE)).toEqual([])
  })

  it("keeps the game when the exit question was already cancelled", () => {
    openRunningGame()
    expect(h.hostDialog?.open).toBe(false)
    // Enter still reaches the focused button while the dialog fades out.
    act(() => h.hostConfirm?.())

    expect(sent(EVENTS.MANAGER.END_GAME)).toEqual([])
    expect(h.navigate).not.toHaveBeenCalled()
  })

  it("leaves for the console only once the server has ended the game", async () => {
    confirmEnd()
    expect(sent(EVENTS.MANAGER.END_GAME)).toEqual([
      [EVENTS.MANAGER.END_GAME, { gameId: "game-a" }, expect.any(Function)],
    ])
    expect(sent(EVENTS.MANAGER.LEAVE)).toEqual([])
    expect(h.navigate).not.toHaveBeenCalled()

    await answer(null, true)
    expect(h.navigate).not.toHaveBeenCalled()
    receive(EVENTS.GAME.RESET, "errors:game.managerDisconnected")
    expect(h.navigate).not.toHaveBeenCalled()
    await answer(null, null)
    expect(h.navigate).toHaveBeenCalledExactlyOnceWith({
      to: "/manager/config/$tab", params: { tab: "play" }, search: { ended: "" },
    })
    expect(h.toastError).not.toHaveBeenCalled()
  })

  it("ignores the end of the game the host left before this one", () => {
    openRunningGame()
    receive(EVENTS.GAME.RESET, "errors:game.managerDisconnected", "game-b")
    expect(h.navigate).not.toHaveBeenCalled()
    expect(h.toastError).not.toHaveBeenCalled()

    receive(EVENTS.GAME.RESET, "errors:game.managerDisconnected", "game-a")
    expect(h.navigate).toHaveBeenCalledExactlyOnceWith({ to: "/manager/config" })
    expect(h.toastError).toHaveBeenCalledExactlyOnceWith("errors:game.managerDisconnected")
  })

  it("uses a reset for this game to confirm the end if the acknowledgement is lost", async () => {
    confirmEnd()
    receive(EVENTS.GAME.RESET, "errors:game.managerDisconnected", "game-a")
    expect(h.navigate).not.toHaveBeenCalled()

    await answer(new Error("operation has timed out"))
    expect(h.navigate).not.toHaveBeenCalled()
    await answer(null, null)
    expect(h.navigate).toHaveBeenCalledExactlyOnceWith({
      to: "/manager/config/$tab", params: { tab: "play" }, search: { ended: "" },
    })
    expect(h.toastError).not.toHaveBeenCalled()
  })

  it("keeps the current game when only another game reset before the timeout", async () => {
    confirmEnd()
    receive(EVENTS.GAME.RESET, "errors:game.managerDisconnected", "game-b")

    await answer(new Error("operation has timed out"))
    expect(h.navigate).not.toHaveBeenCalled()
    expect(h.toastError).toHaveBeenLastCalledWith("errors:connection.timeout", expect.anything())
  })

  it("does not clear a new game when the old page gets a late acknowledgement", async () => {
    confirmEnd()
    act(() => root.render(null))
    useManagerStore.getState().setGameId("game-b")
    await answer(null, true)

    expect(h.navigate).not.toHaveBeenCalled()
    expect(useManagerStore.getState().gameId).toBe("game-b")
  })

  it("opens the login for this game when ending it is refused", async () => {
    confirmEnd()
    const refused = sent(EVENTS.MANAGER.END_GAME)[0]?.[2]
    receive(EVENTS.MANAGER.UNAUTHORIZED, [])
    await act(async () => refused(null, false))
    expect(sent(EVENTS.MANAGER.GET_CONFIG)).toHaveLength(1)
    answerSessionCheck(null, false)

    expect(h.navigate).toHaveBeenCalledExactlyOnceWith(loginForThisGame)
  })

  it("checks the session on a denied acknowledgement even without a separate event", async () => {
    confirmEnd()
    await answer(null, false)
    expect(h.navigate).not.toHaveBeenCalled()
    answerSessionCheck(null, false)
    expect(h.navigate).toHaveBeenCalledExactlyOnceWith(loginForThisGame)
  })

  it("returns to the console once the host is detached without ending the game", async () => {
    openRunningGame()
    act(() => h.hostDialog?.onOpenChange(true))
    const button = findNode(container, "BUTTON") ?? {}
    const props = Object.entries(button).find(([key]) =>
      key.startsWith("__reactProps$"),
    )?.[1] as { className: string; onClick: () => void }
    expect(allText(container)).toContain("manager:after.keepRunning")
    act(() => props.onClick())

    expect(h.navigate).not.toHaveBeenCalled()
    expect(sent(EVENTS.MANAGER.LEAVE)).toEqual([
      [EVENTS.MANAGER.LEAVE, { detachGameId: "game-a" }, expect.any(Function)],
    ])
    await answer(null, true)
    expect(h.navigate).toHaveBeenCalledExactlyOnceWith({ to: "/manager/config" })
    expect(sent(EVENTS.MANAGER.END_GAME)).toEqual([])
    expect(props.className).toContain("button-stage")
    expect(props.className).not.toContain("outline-none")
  })

  it("opens the login for this game once the session is confirmed lost", () => {
    openRunningGame()
    receive(EVENTS.MANAGER.UNAUTHORIZED, [])
    // The refused check itself and other requests of the page.
    receive(EVENTS.MANAGER.UNAUTHORIZED, [])
    receive(EVENTS.MANAGER.UNAUTHORIZED, [])
    expect(sent(EVENTS.MANAGER.GET_CONFIG)).toHaveLength(1)
    expect(h.navigate).not.toHaveBeenCalled()

    answerSessionCheck(null, false)
    expect(h.navigate).toHaveBeenCalledExactlyOnceWith(loginForThisGame)
  })

  it("checks again when the session check got no answer", () => {
    openRunningGame()
    receive(EVENTS.MANAGER.UNAUTHORIZED, [])
    answerSessionCheck(new Error("operation has timed out"))
    expect(h.navigate).not.toHaveBeenCalled()

    receive(EVENTS.MANAGER.UNAUTHORIZED, [])
    expect(sent(EVENTS.MANAGER.GET_CONFIG)).toHaveLength(2)
  })

  it("stays in the game when only another window holds the controls", () => {
    openRunningGame()
    receive(EVENTS.MANAGER.UNAUTHORIZED, [])
    receive(EVENTS.MANAGER.UNAUTHORIZED, [])
    answerSessionCheck(null, true)

    expect(h.toastError).toHaveBeenCalledExactlyOnceWith(
      "errors:game.managerAlreadyConnected",
    )
    expect(h.navigate).not.toHaveBeenCalled()

    // The next refusal is checked again.
    receive(EVENTS.MANAGER.UNAUTHORIZED, [])
    expect(sent(EVENTS.MANAGER.GET_CONFIG)).toHaveLength(2)
    expect(h.navigate).not.toHaveBeenCalled()
  })

  it.each([false, true])("returns to the controlled game after a refusal (store primed: %s)", (primed) => {
    openRunningGame()
    h.gameId = "game-b"
    if (primed) act(() => useManagerStore.getState().setGameId("game-b"))
    mount(hostRoute)
    receive("connect")
    expect(useManagerStore.getState().awaitingSync).toBe(true)

    receive(EVENTS.GAME.RESET, "errors:game.managerAlreadyConnected", "game-b", "game-a")
    receive(EVENTS.GAME.STATUS, {
      name: STATUS.SHOW_ROOM,
      data: { text: "Still in A", inviteCode: "123456" },
    })

    expect(h.toastError).toHaveBeenCalledExactlyOnceWith("errors:game.managerAlreadyConnected")
    expect(h.navigate).toHaveBeenCalledExactlyOnceWith({
      to: "/party/manager/$gameId",
      params: { gameId: "game-a" },
      replace: true,
    })
    expect(useManagerStore.getState().gameId).toBe("game-a")
    expect(useManagerStore.getState().status?.data).toMatchObject({ text: "Still in A" })
    expect(useManagerStore.getState().awaitingSync).toBe(false)
    h.socket.emit.mockClear()
    act(() => vi.advanceTimersByTime(5_000))
    expect(sent(EVENTS.MANAGER.RECONNECT)).toEqual([])
  })

  it("leaves once, after the server's answer, and ignores the reset it caused", async () => {
    h.blocker = { status: "blocked", proceed: vi.fn(), reset: vi.fn() }
    openRunningGame()
    const confirmExit = () => {
      h.hostConfirm?.()
      // Radix closes the dialog with the same click.
      h.hostDialog?.onOpenChange(false)
    }
    await act(async () => {
      confirmExit()
      confirmExit()
    })
    receive(EVENTS.GAME.RESET, "errors:game.managerDisconnected", "game-b")
    expect(h.navigate).not.toHaveBeenCalled()
    receive(EVENTS.GAME.RESET, "errors:game.managerDisconnected", "game-a")

    expect(sent(EVENTS.MANAGER.END_GAME)).toEqual([
      [EVENTS.MANAGER.END_GAME, { gameId: "game-a" }, expect.any(Function)],
    ])
    expect(h.navigate).not.toHaveBeenCalled()
    expect(h.blocker.proceed).not.toHaveBeenCalled()

    await answer(null, true)
    expect(h.navigate).not.toHaveBeenCalled()
    await answer(null, "result-a")
    expect(h.navigate).toHaveBeenCalledExactlyOnceWith({
      to: "/manager/config/$tab", params: { tab: "play" }, search: { ended: "result-a" },
    })
    expect(h.blocker.proceed).not.toHaveBeenCalled()
    expect(h.blocker.reset).toHaveBeenCalledOnce()
    expect(h.toastError).not.toHaveBeenCalled()
  })

  it.each([
    ["while offline", false, "errors:connection.offline"],
    ["when the exit is lost on the way", true, "errors:connection.interrupted"],
  ])("stays in the game %s", async (_case, connected, message) => {
    h.blocker = { status: "blocked", proceed: vi.fn(), reset: vi.fn() }
    openRunningGame()
    h.socket.connected = connected
    await act(async () => h.hostConfirm?.())
    if (connected) {
      h.socket.connected = false
      await answer(new Error("socket has been disconnected"))
    }

    expect(sent(EVENTS.MANAGER.END_GAME)).toHaveLength(connected ? 1 : 0)
    expect(h.navigate).not.toHaveBeenCalled()
    expect(h.toastError).toHaveBeenLastCalledWith(message, expect.anything())
    expect(h.blocker.proceed).not.toHaveBeenCalled()
    expect(h.blocker.reset).toHaveBeenCalledOnce()
    expect(useManagerStore.getState().gameId).toBe("game-a")
  })
})

describe("player route", () => {
  const joinLobby = () => {
    usePlayerStore.getState().setGameId("game-a")
    usePlayerStore.getState().setStatus(STATUS.WAIT, { text: "x" })
    mount(playerRoute)
  }

  // Only the reply opens the answers. The server tells a fresh join by its socket.
  it("asks for the state on every entry, first without an earlier socket", () => {
    joinLobby()

    expect(sent(EVENTS.PLAYER.RECONNECT)).toEqual([
      [EVENTS.PLAYER.RECONNECT, expect.objectContaining({ automatic: true, previousSocketId: undefined })],
    ])
  })

  it("asks before Back leaves the lobby", () => {
    h.blocker = { status: "blocked", proceed: vi.fn(), reset: vi.fn() }
    joinLobby()

    expect(blockerOptions().disabled).toBe(false)
    expect(h.playerDialog?.open).toBe(true)
    h.playerDialog?.onConfirm()
    expect(h.blocker.proceed).toHaveBeenCalledOnce()
  })

  it("asks before Back leaves while the server has not answered yet", () => {
    h.blocker = { status: "blocked", proceed: vi.fn(), reset: vi.fn() }
    mount(playerRoute)

    expect(allText(container)).toContain("common:connecting")
    expect(blockerOptions().disabled).toBe(false)
    expect(h.playerDialog?.open).toBe(true)
    h.playerDialog?.onConfirm()
    expect(h.blocker.proceed).toHaveBeenCalledOnce()
  })

  it("does not hold Back once the host has ended the game", () => {
    joinLobby()
    receive(EVENTS.GAME.RESET, "errors:game.managerDisconnected")

    expect(blockerOptions().disabled).toBe(true)
  })

  it.each([
    [
      "the host ends the game",
      () => receive(EVENTS.GAME.RESET, "errors:game.managerDisconnected"),
    ],
    [
      "the game finishes",
      () =>
        receive(EVENTS.GAME.STATUS, { name: STATUS.FINISHED, data: { rank: 1 } }),
    ],
  ])("ends an unanswered Back question when %s", (_case, endGame) => {
    const blocker = { status: "blocked", proceed: vi.fn(), reset: vi.fn() }
    h.blocker = blocker
    mount(playerRoute)
    expect(blocker.reset).not.toHaveBeenCalled()

    endGame()

    expect(blockerOptions().disabled).toBe(true)
    expect(blocker.reset).toHaveBeenCalledOnce()
    expect(blocker.proceed).not.toHaveBeenCalled()
  })

  it("re-registers instead of showing the old waiting room after leaving", () => {
    joinLobby()
    leave(playerRoute)
    expect(sent(EVENTS.PLAYER.LEAVE)).toHaveLength(1)

    act(() => root.unmount())
    root = createRoot(container as unknown as HTMLElement)
    mount(playerRoute)

    expect(usePlayerStore.getState().status).toBeNull()
    expect(sent(EVENTS.PLAYER.RECONNECT)).toHaveLength(2)
  })

  const reconnectTo = (question: number, alreadyAnswered = false) =>
    receive(EVENTS.PLAYER.SUCCESS_RECONNECT, {
      gameId: "game-a",
      status: {
        name: STATUS.SELECT_ANSWER,
        data: { question: `Q${question}`, serverNowMs: 1, answerDeadlineAtServerMs: 2 },
      },
      player: { username: "Ada", points: 300 },
      currentQuestion: { current: question, total: 3 },
      alreadyAnswered,
    })

  it("restores a running question like a live one", () => {
    usePlayerStore.getState().setAvatar("dicebear:fox:1")
    mount(playerRoute)
    reconnectTo(2)

    expect(usePlayerStore.getState().status?.name).toBe(STATUS.SELECT_ANSWER)
    expect(usePlayerStore.getState().player).toEqual({
      username: "Ada",
      points: 300,
      avatar: "dicebear:fox:1",
    })
  })

  it("takes only a server sequence for low latency, not the time anchors", () => {
    const data = { question: "Q1", serverNowMs: 1, answerDeadlineAtServerMs: 2 }
    mount(playerRoute)
    reconnectTo(1)
    receive(EVENTS.GAME.STATUS, { name: STATUS.SELECT_ANSWER, data })
    expect(useLowLatencyStore.getState().active).toBe(false)

    receive(EVENTS.GAME.STATUS, {
      name: STATUS.SELECT_ANSWER,
      data: { ...data, serverSeq: 1 },
    })
    expect(useLowLatencyStore.getState().active).toBe(true)
  })

  it.each([
    [
      "after the answer was confirmed",
      () => {
        receive(EVENTS.GAME.STATUS, { name: STATUS.SELECT_ANSWER, data: {} })
        receive(EVENTS.GAME.STATUS, {
          name: STATUS.WAIT,
          data: { text: "game:waitingForAnswers" },
        })
      },
    ],
    ["after a reconnect", () => reconnectTo(1, true)],
  ])("keeps the answer locked when the time is extended %s", async (_case, answered) => {
    const locked = () => useAnswerStore.getState().alreadyAnswered
    mount(playerRoute)
    answered()
    await act(async () => {
      usePlayerStore.setState({
        pyramidTeamSteps: [{ teamId: "red", step: 1 }] as never,
      })
      await vi.dynamicImportSettled()
    })

    // The host changes the time: the same question comes again.
    receive(EVENTS.GAME.STATUS, { name: STATUS.SELECT_ANSWER, data: {} })
    expect(locked()).toBe(true)
    expect(allText(container)).toContain("wager")

    receive(EVENTS.GAME.STATUS, { name: STATUS.SHOW_QUESTION, data: {} })
    receive(EVENTS.GAME.STATUS, { name: STATUS.SELECT_ANSWER, data: {} })
    expect(locked()).toBe(false)
    expect(allText(container)).not.toContain("wager")
  })

  it("starts over when the reconnect lands in a later question", () => {
    h.answerMounts = 0
    mount(playerRoute)
    reconnectTo(1)
    // Same question: a typed draft must survive a short network drop.
    reconnectTo(1)
    expect(h.answerMounts).toBe(1)

    reconnectTo(2)
    expect(h.answerMounts).toBe(2)
  })

  it("gives way to a second tab and takes the game back only on request", () => {
    mount(playerRoute)
    reconnectTo(1)
    receive(EVENTS.GAME.RESET, "errors:game.openedInOtherTab")

    expect(allText(container)).toContain("ended")
    expect(h.navigate).not.toHaveBeenCalled()
    expect(h.toastError).not.toHaveBeenCalled()

    // Neither a retry timer nor a new connection may take the game away again.
    const before = sent(EVENTS.PLAYER.RECONNECT).length
    act(() => vi.advanceTimersByTime(20_000))
    receive("connect")
    expect(sent(EVENTS.PLAYER.RECONNECT)).toHaveLength(before)

    act(() => h.resumeHere?.())
    expect(sent(EVENTS.PLAYER.RECONNECT)).toHaveLength(before + 1)
    reconnectTo(2)
    expect(allText(container)).not.toContain("ended")
    expect(usePlayerStore.getState().status?.name).toBe(STATUS.SELECT_ANSWER)
    receive("connect")
    expect(sent(EVENTS.PLAYER.RECONNECT)).toHaveLength(before + 2)
  })

  it("shows the end screen when a previously joined game disappeared while offline", () => {
    joinLobby()
    receive(EVENTS.GAME.RESET, "errors:game.notFound")
    expect(allText(container)).toContain("ended")
    expect(h.navigate).not.toHaveBeenCalled()
    expect(h.toastError).not.toHaveBeenCalled()
  })

  it.each(["errors:game.notFound", "errors:game.managerDisconnected"])(
    "keeps the end screen through later connections (%s)",
    (message) => {
      joinLobby()
      receive(EVENTS.GAME.RESET, message)
      const before = sent(EVENTS.PLAYER.RECONNECT).length

      receive("connect")
      expect(sent(EVENTS.PLAYER.RECONNECT)).toHaveLength(before)
      // The answer to a request that was still on its way.
      receive(EVENTS.GAME.RESET, "errors:game.notFound")
      expect(allText(container)).toContain("ended")
      expect(h.navigate).not.toHaveBeenCalled()
      expect(h.toastError).not.toHaveBeenCalled()
    },
  )

  it("offers no way back into a game the host has ended", () => {
    joinLobby()
    receive(EVENTS.GAME.RESET, "errors:game.managerDisconnected")

    expect(allText(container)).toContain("ended")
    expect(h.resumeHere).toBeUndefined()
  })

  it("keeps the finish screen after the host ends the game and reconnect reports it missing", () => {
    joinLobby()
    const result = { endScreen: [], playerRank: 1 }
    receive(EVENTS.GAME.STATUS, { name: STATUS.FINISHED, data: result })
    receive(EVENTS.GAME.RESET, "errors:game.managerDisconnected")
    receive("connect")
    receive(EVENTS.GAME.RESET, "errors:game.notFound")
    act(() => vi.advanceTimersByTime(8000))

    expect(usePlayerStore.getState().status).toEqual({ name: STATUS.FINISHED, data: result })
    expect(allText(container)).toContain("finished")
    expect(allText(container)).not.toContain("ended")
    expect(h.navigate).not.toHaveBeenCalled()
    expect(h.toastError).not.toHaveBeenCalled()

    receive(EVENTS.GAME.RESET, "errors:game.openedInOtherTab")
    expect(allText(container)).toContain("ended")
  })

  it("shows a loading state until the server answers", () => {
    const html = renderToStaticMarkup(createElement(playerRoute.component))

    expect(html).toContain('data-testid="loader"')
    expect(html).toContain("common:connecting")
  })

  it("asks again on a slow answer instead of reporting the game as gone", () => {
    mount(playerRoute)
    act(() => vi.advanceTimersByTime(8000))

    expect(sent(EVENTS.PLAYER.RECONNECT)).toHaveLength(2)
    expect(h.navigate).not.toHaveBeenCalled()
    expect(h.toastError).not.toHaveBeenCalled()
  })

  it("keeps a single timer across connects and none after unmount", () => {
    mount(playerRoute)
    receive("connect")
    receive("connect")
    expect(vi.getTimerCount()).toBe(1)

    act(() => root.unmount())
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe("display route", () => {
  const submitPin = (pin: string) => {
    act(() => h.pinInput?.onChange(pin))
    const form = findNode(container, "FORM") ?? {}
    const props = Object.entries(form).find(([key]) =>
      key.startsWith("__reactProps$"),
    )?.[1] as
      | { onSubmit: (event: { preventDefault: () => void }) => void }
      | undefined
    act(() => props?.onSubmit({ preventDefault: () => {} }))
  }

  it("shows a rejected PIN and joins with the next one", () => {
    sessionStorage.setItem("display.pin", "111111")
    mount(displayRoute)
    expect(sent(EVENTS.DISPLAY.PIN_JOIN)).toEqual([
      [EVENTS.DISPLAY.PIN_JOIN, { pin: "111111" }],
    ])

    receive(EVENTS.DISPLAY.PAIR_ERROR, "errors:game.notFound")
    expect(allText(container)).toContain("errors:game.notFound")
    expect(sessionStorage.getItem("display.pin")).toBeNull()

    submitPin("222222")
    expect(sent(EVENTS.DISPLAY.PIN_JOIN)).toHaveLength(2)
    expect(sent(EVENTS.DISPLAY.PIN_JOIN)[1]).toEqual([
      EVENTS.DISPLAY.PIN_JOIN,
      { pin: "222222" },
    ])

    receive(EVENTS.DISPLAY.PAIR_SUCCESS, { gameId: "game-a" })
    expect(allText(container)).toContain("display:waitingForGame")
  })

  it("never ends the host's game when the beamer page is left", () => {
    sessionStorage.setItem("display.pin", "123456")
    mount(displayRoute)
    receive(EVENTS.DISPLAY.PAIR_SUCCESS, { gameId: "game-a" })
    receive(EVENTS.GAME.STATUS, {
      name: STATUS.SHOW_QUESTION,
      data: { question: "Q1" },
    })
    expect(allText(container)).toContain("Q1")

    leave(displayRoute)
    act(() => root.unmount())

    expect(sent(EVENTS.MANAGER.LEAVE)).toEqual([])
  })

  it("waits during the player lobby", () => {
    sessionStorage.setItem("display.pin", "123456")
    mount(displayRoute)
    receive(EVENTS.DISPLAY.PAIR_SUCCESS, { gameId: "game-a" })
    receive(EVENTS.GAME.STATUS, {
      name: STATUS.WAIT,
      data: { text: "game:waitingForPlayers" },
    })
    expect(allText(container)).toContain("display:waitingForGame")
    expect(allText(container)).not.toContain("player-lobby")
  })

  it("shows the recap without controls or a host advance", () => {
    sessionStorage.setItem("display.pin", "123456")
    mount(displayRoute)
    receive(EVENTS.DISPLAY.PAIR_SUCCESS, { gameId: "game-a" })
    act(() => useManagerStore.getState().setGameId("game-a"))
    receive(EVENTS.GAME.STATUS, {
      name: STATUS.SHOW_ROUND_RECAP,
      data: { round: 1, roundRecap: [] },
    })
    expect(allText(container)).toContain("game:roundRecap.noAwards")
    expect(Boolean(findNode(container, "BUTTON"))).toBe(false)

    act(() => vi.advanceTimersByTime(1500))
    expect(sent(EVENTS.MANAGER.SHOW_LEADERBOARD)).toEqual([])
  })
})

describe("satellite route", () => {
  const openWithPin = () => {
    window.location.hash = "#pin=123456"
    mount(satelliteRoute)
  }

  it("pairs itself with the PIN and never asks for the host session", () => {
    openWithPin()

    expect(sent(EVENTS.DISPLAY.PIN_JOIN)).toEqual([
      [EVENTS.DISPLAY.PIN_JOIN, { pin: "123456", gameId: "game-a" }],
    ])
    expect(sent(EVENTS.MANAGER.RECONNECT)).toEqual([])
    expect(allText(container)).toContain("display:waitingForGame")
  })

  // Order as sent by the server: state first, then PAIR_SUCCESS.
  const joinSnapshot = (gameId: string, name: string, data: object) => {
    receive(EVENTS.GAME.STATUS, { name, data })
    receive(EVENTS.DISPLAY.PAIR_SUCCESS, { gameId })
  }

  it("shows the running game from the join snapshot, also after a reconnect", () => {
    openWithPin()
    joinSnapshot("game-a", STATUS.SHOW_QUESTION, { question: "Q1" })
    expect(allText(container)).toContain("Q1")

    receive("connect")
    expect(allText(container)).not.toContain("Q1")
    joinSnapshot("game-a", STATUS.SHOW_QUESTION, { question: "Q2" })
    expect(allText(container)).toContain("Q2")
    expect(allText(container)).not.toContain("Q1")
  })

  it("shows the round recap without controls or a host advance", () => {
    openWithPin()
    // Even if a previous route left a game ID in the manager store.
    act(() => useManagerStore.getState().setGameId("game-a"))
    joinSnapshot("game-a", STATUS.SHOW_ROUND_RECAP, { round: 1, roundRecap: [] })

    expect(allText(container)).toContain("game:roundRecap.noAwards")
    expect(Boolean(findNode(container, "BUTTON"))).toBe(false)

    act(() => vi.advanceTimersByTime(1500))
    expect(sent(EVENTS.MANAGER.SHOW_LEADERBOARD)).toEqual([])
  })

  it("waits in the lobby instead of showing the player's lobby controls", () => {
    openWithPin()
    joinSnapshot("game-a", STATUS.WAIT, { text: "game:waitingForPlayers" })

    expect(allText(container)).toContain("display:waitingForGame")
    expect(allText(container)).not.toContain("player-lobby")
  })

  it("never shows another game that got the PIN of an old link", () => {
    openWithPin()
    receive(EVENTS.GAME.STATUS, {
      name: STATUS.SHOW_QUESTION,
      data: { question: "foreign" },
    })
    expect(allText(container)).not.toContain("foreign")

    receive(EVENTS.DISPLAY.PAIR_SUCCESS, { gameId: "game-b" })
    expect(allText(container)).not.toContain("foreign")
    expect(sent(EVENTS.DISPLAY.PING)).toEqual([])
    // A page load, not a route change: the socket must leave the other game.
    expect(h.replaceLocation).toHaveBeenCalledExactlyOnceWith("/display")
  })

  it("hides another game that got the PIN while the screen was offline", () => {
    openWithPin()
    joinSnapshot("game-a", STATUS.SHOW_QUESTION, { question: "Q1" })

    receive("connect")
    receive(EVENTS.GAME.STATUS, {
      name: STATUS.SHOW_QUESTION,
      data: { question: "foreign" },
    })
    expect(allText(container)).not.toContain("foreign")

    receive(EVENTS.DISPLAY.PAIR_SUCCESS, { gameId: "game-b" })
    expect(allText(container)).not.toContain("foreign")
    expect(h.replaceLocation).toHaveBeenCalledExactlyOnceWith("/display")
  })

  it("pairs again after every reconnect", () => {
    openWithPin()
    receive(EVENTS.DISPLAY.PAIR_SUCCESS, { gameId: "game-a" })
    receive("connect")

    expect(sent(EVENTS.DISPLAY.PIN_JOIN)).toHaveLength(2)
    expect(sent(EVENTS.MANAGER.RECONNECT)).toEqual([])
  })

  it("returns to pairing when a game reset arrives", () => {
    openWithPin()
    joinSnapshot("game-a", STATUS.SHOW_QUESTION, { question: "Q1" })

    receive(EVENTS.GAME.RESET, "errors:game.expired")

    expect(h.navigate).toHaveBeenCalledExactlyOnceWith({ to: "/display", replace: true })
  })

  it("reports itself to the host once paired and then every 10s", () => {
    openWithPin()
    expect(sent(EVENTS.DISPLAY.PING)).toEqual([])

    receive(EVENTS.DISPLAY.PAIR_SUCCESS, { gameId: "game-a" })
    expect(sent(EVENTS.DISPLAY.PING)).toHaveLength(1)
    expect(sent(EVENTS.DISPLAY.PING)[0]?.[1]).toMatchObject({
      gameId: "game-a",
    })

    act(() => vi.advanceTimersByTime(10_000))
    expect(sent(EVENTS.DISPLAY.PING)).toHaveLength(2)
  })

  it("keeps the token kiosk on MANAGER.RECONNECT", () => {
    mount(satelliteRoute)
    receive(EVENTS.MANAGER.SUCCESS_RECONNECT, {
      gameId: "game-a",
      hasControl: false,
      status: { name: STATUS.SHOW_ROOM },
      players: [],
      currentQuestion: { current: 1, total: 3 },
    })
    act(() => vi.advanceTimersByTime(10_000))

    expect(sent(EVENTS.MANAGER.RECONNECT)).toEqual([
      [EVENTS.MANAGER.RECONNECT, { gameId: "game-a" }],
    ])
    expect(sent(EVENTS.DISPLAY.PIN_JOIN)).toEqual([])
  })

  it("waits instead of crashing when the server withholds the status data", () => {
    mount(satelliteRoute)
    receive(EVENTS.MANAGER.SUCCESS_RECONNECT, {
      gameId: "game-a",
      status: { name: STATUS.SHOW_ROOM },
      players: [],
      currentQuestion: { current: 1, total: 3 },
    })

    expect(allText(container)).toContain("display:waitingForGame")
  })

  it.each([
    ["the PIN is rejected", EVENTS.DISPLAY.PAIR_ERROR],
    ["the token is rejected", EVENTS.MANAGER.UNAUTHORIZED],
  ])("offers a new pairing code when %s", (_case, event) => {
    mount(satelliteRoute)
    receive(event, "errors:game.notFound")

    expect(h.navigate).toHaveBeenCalledExactlyOnceWith({
      to: "/display",
      replace: true,
    })
  })

  it("never ends the host's game when the satellite page is left", () => {
    openWithPin()
    joinSnapshot("game-a", STATUS.SHOW_QUESTION, { question: "Q1" })
    expect(allText(container)).toContain("Q1")

    leave(satelliteRoute)
    act(() => root.unmount())

    expect(sent(EVENTS.MANAGER.LEAVE)).toEqual([])
  })
})
