// A beamer that joins by PIN after a Classic finale: the server sends the
// FINISHED status and the terminal game:experience envelope (payloads as asserted
// in rust/server/src/socket/display.rs). The page must end on the podium.
import { DISPLAY_HEARTBEAT_INTERVAL_MS, EVENTS } from "@razzoozle/common/constants"
import { act, createElement, useEffect } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const { store, handlers, socket, search, navigate } = vi.hoisted(() => {
  const state: Record<string, unknown> = {
    token: null as string | null,
    status: null,
    experienceTransition: null,
    setGameId: () => {},
    setGamePaused: (gameId: string, paused: boolean) => {
      state.pausedGameId = paused ? gameId : null
    },
    setPlayers: () => {},
    setTotalPlayers: () => {},
    setAwaitingSync: () => {},
    resetStatus: () => {
      state.status = null
    },
    setStatus: (name: string, data: unknown) => {
      state.status = { name, data }
    },
    setExperienceTransition: (transition: unknown) => {
      state.experienceTransition = transition
    },
    setFlowerBattleWinnerTeamIds: vi.fn(),
  }

  return {
    store: state,
    handlers: new Map<string, Set<(_payload: unknown) => void>>(),
    socket: { connected: false, emit: vi.fn() },
    search: { gameId: "game-a" as string | undefined },
    navigate: vi.fn(),
  }
})

vi.mock("@razzoozle/web/components/AnimatedErrorPage", () => ({ default: () => null }))
vi.mock("@razzoozle/web/features/game/stores/manager", () => ({
  useManagerStore: Object.assign(
    (selector?: (_s: typeof store) => unknown) => selector ? selector(store) : store,
    { setState: (state: Partial<typeof store>) => Object.assign(store, state) },
  ),
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  socketClient: socket,
  useSocket: () => ({
    isConnected: socket.connected,
    socket,
  }),
  useEvent: (event: string, handler: (_payload: unknown) => void) => {
    const set = handlers.get(event) ?? new Set()
    set.add(handler)
    handlers.set(event, set)
    useEffect(
      () => () => {
        set.delete(handler)
      },
      [event, handler],
    )
  },
}))

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: unknown) => opts,
  useNavigate: () => navigate,
  useSearch: () => search,
  Outlet: () => <RegisterPage />,
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: { defaultValue?: string }) =>
      options?.defaultValue ?? key,
  }),
}))

vi.mock("use-sound", () => ({
  default: () => [vi.fn(), { stop: vi.fn() }],
}))

vi.mock("@razzoozle/web/features/game/components/GameWrapper", () => ({
  default: ({ children }: { children?: React.ReactNode }) => (
    <main>{children}</main>
  ),
}))

import { useSoundStore } from "@razzoozle/web/features/game/stores/sound"
import { Route as RegisterRoute } from "../index"
import { Route as LayoutRoute } from "../layout"
import { Route } from "../play"

const Page = (Route as unknown as { component: () => React.ReactElement })
  .component
const RegisterPage = (RegisterRoute as unknown as { component: typeof Page }).component
const Layout = (LayoutRoute as unknown as { component: typeof Page }).component

const receive = (event: string, payload?: unknown) => {
  const set = handlers.get(event)

  if (!set || set.size === 0) {
    throw new Error(`display/play does not listen to ${event}`)
  }

  const fire = () => {
    for (const handler of [...set]) {
      handler(payload)
    }
  }

  if (
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean })
      .IS_REACT_ACT_ENVIRONMENT
  ) {
    act(fire)
    return
  }

  fire()
}

const sent = (event: string) =>
  socket.emit.mock.calls.filter((call) => call[0] === event)

const player = (username: string, points: number) => ({
  id: "",
  clientId: "",
  connected: true,
  username,
  points,
  streak: 0,
})

// Three players keep the reveal on step 0, so the client render does not fire
// the game-win cue. One player skips straight to the last step.
const finished = {
  name: "FINISHED",
  data: {
    subject: "Quiz Night",
    top: [player("Alice", 300), player("Bob", 200), player("Cara", 100)],
  },
}

type FakeNode = { children: FakeNode[]; textContent?: string } & Record<
  string,
  unknown
>

const createFakeDocument = () => {
  const noop = () => {}
  const createElementNode = (tag: string): FakeNode => {
    const attrs: Record<string, string> = {}
    const node: FakeNode = {
      nodeType: 1,
      nodeName: tag.toUpperCase(),
      tagName: tag.toUpperCase(),
      namespaceURI: "http://www.w3.org/1999/xhtml",
      ownerDocument: doc,
      style: { setProperty: noop },
      children: [],
      appendChild: (child: FakeNode) => {
        node.children.push(child)
        return child
      },
      insertBefore: (child: FakeNode) => {
        node.children.unshift(child)
        return child
      },
      removeChild: (child: FakeNode) => {
        node.children = node.children.filter((other) => other !== child)
        return child
      },
      replaceChildren: (...children: FakeNode[]) => {
        node.children = children
      },
      attrs,
      focus: noop,
      addEventListener: noop,
      removeEventListener: noop,
      setAttribute: (name: string, value: unknown) => {
        attrs[name] = String(value)
      },
      getAttribute: (name: string) => attrs[name] ?? null,
      removeAttribute: (name: string) => {
        delete attrs[name]
      },
    }

    return node
  }
  const doc = {
    nodeType: 9,
    createElement: createElementNode,
    createElementNS: (_namespace: string, tag: string) => createElementNode(tag),
    createTextNode: (text: string) => ({
      nodeType: 3,
      textContent: text,
      children: [],
    }),
    getElementById: () => null,
    addEventListener: noop,
    removeEventListener: noop,
  }
  const documentElement = createElementNode("html")
  const body = createElementNode("body")

  return { ...doc, documentElement, body }
}

const allText = (node: FakeNode): string =>
  [node.textContent ?? "", ...node.children.map(allText)].join(" ")

const markup = (node: FakeNode): string => {
  const parts: string[] = []
  const walk = (current: FakeNode) => {
    if (current.textContent) {
      parts.push(current.textContent)
    }

    const attrs = current.attrs as Record<string, string> | undefined

    if (attrs) {
      for (const [key, value] of Object.entries(attrs)) {
        parts.push(`${key}="${value}"`)
      }
    }

    if (typeof current.href === "string") {
      parts.push(`href="${current.href}"`)
    }

    for (const child of current.children) {
      walk(child)
    }
  }

  walk(node)
  return parts.join(" ")
}

const memoryStorage = () => {
  const values = new Map<string, string>()

  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value)
    },
    removeItem: (key: string) => {
      values.delete(key)
    },
  }
}

describe("display/play after a Classic finale", () => {
  beforeEach(() => {
    store.token = null
    store.status = null
    store.experienceTransition = null
    handlers.clear()
    socket.connected = false
    socket.emit.mockClear()
    search.gameId = "game-a"
  })

  it("shows the podium to a display that joins late", () => {
    expect(renderToStaticMarkup(<Page />)).toContain("Waiting for the game")

    receive(EVENTS.GAME.STATUS, {
      name: "FINISHED",
      data: {
        subject: "Quiz Night",
        top: [
          {
            id: "",
            clientId: "",
            connected: true,
            username: "Alice",
            points: 300,
            streak: 0,
          },
        ],
      },
    })
    receive(EVENTS.EXPERIENCE.TRANSITION, {
      mode: "classic",
      phase: "game_complete",
      terminalView: "final_results",
      resultsProjection: {
        displayResults: [{ username: "Alice", points: 300, rank: 1 }],
      },
    })

    const html = renderToStaticMarkup(<Page />)
    expect(html).toContain('data-testid="podium"')
    expect(html).toContain("Quiz Night")
    expect(html).toContain("Alice")
  })

  it("does not mount the podium when the finale status has no rows", () => {
    store.status = { name: "FINISHED", data: { subject: "Quiz Night" } }
    store.experienceTransition = {
      mode: "classic",
      phase: "game_complete",
      terminalView: "final_results",
      resultsProjection: {},
    }

    expect(renderToStaticMarkup(<Page />)).toContain("Waiting for the game")
  })
})

describe("display/play reconnect", () => {
  let root: Root
  let container: FakeNode
  let session: ReturnType<typeof memoryStorage>
  const location = {
    search: "",
    pathname: "/display/play",
    hash: "",
    origin: "http://fixture.test",
  }

  const mount = () => {
    act(() => {
      root.render(createElement(Page))
    })
  }

  const paint = () => {
    act(() => {
      root.render(createElement(Page))
    })
  }

  beforeEach(() => {
    store.token = null
    store.status = null
    store.pausedGameId = null
    store.experienceTransition = null
    handlers.clear()
    socket.connected = false
    socket.emit.mockClear()
    navigate.mockClear()
    search.gameId = "game-a"
    location.search = ""
    location.pathname = "/display/play"
    session = memoryStorage()
    const doc = createFakeDocument()
    vi.stubGlobal("document", doc)
    vi.stubGlobal("window", {
      document: doc,
      sessionStorage: session,
      location,
      addEventListener: () => {},
      removeEventListener: () => {},
      matchMedia: () => ({
        matches: false,
        media: "",
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
      }),
      requestAnimationFrame: () => 0,
      cancelAnimationFrame: () => {},
      getComputedStyle: () => ({ getPropertyValue: () => "" }),
      HTMLIFrameElement: function HTMLIFrameElement() {},
      setInterval,
      clearInterval,
    })
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
    container = doc.createElement("div")
    root = createRoot(container as unknown as HTMLElement)
  })

  afterEach(() => {
    act(() => root.unmount())
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  const rememberPin = () => {
    search.gameId = undefined
    session.setItem("display.pin", "123456")
  }

  const connect = () => {
    socket.connected = true
    receive("connect")
    paint()
  }

  const disconnect = () => {
    socket.connected = false
    paint()
  }

  it("labels the coupled display from its visible phase and pause without a classic status", () => {
    mount()
    const scene = () => document.documentElement.getAttribute("data-scene")
    expect(document.documentElement.getAttribute("data-surface")).toBe("stage")
    expect(scene()).toBe("lobby")

    const transition = (phase: string) => {
      receive(EVENTS.EXPERIENCE.TRANSITION, { mode: "deepSeaEscape", phase })
      paint()
    }
    transition("question")
    expect(scene()).toBe("question")
    receive(EVENTS.DISPLAY.PAUSED, { gameId: "game-a", paused: true })
    paint()
    expect(scene()).toBe("lobby")
    receive(EVENTS.DISPLAY.PAUSED, { gameId: "game-a", paused: false })
    transition("resolution")
    expect(scene()).toBe("reveal")
    transition("world_transition")
    expect(scene()).toBe("ranking")

    receive(EVENTS.EXPERIENCE.TRANSITION, {
      mode: "deepSeaEscape",
      phase: "game_complete",
      terminalView: "recap_leaderboard",
      resultsProjection: { displayResults: [] },
    })
    paint()
    expect(scene()).toBe("podium")
  })

  it("rejoins only by the PIN and confirmed game on a new socket", () => {
    store.token = "session"
    rememberPin()
    session.setItem("display.token", "older-code-pairing")
    mount()
    connect()
    receive(EVENTS.DISPLAY.PAIR_SUCCESS, { gameId: "game-a" })
    expect(session.getItem("display.token")).toBeNull()
    disconnect()
    connect()

    expect(sent(EVENTS.DISPLAY.PIN_JOIN)).toEqual([
      [EVENTS.DISPLAY.PIN_JOIN, { pin: "123456" }],
      [EVENTS.DISPLAY.PIN_JOIN, { pin: "123456", gameId: "game-a" }],
    ])
    expect(sent(EVENTS.MANAGER.RECONNECT)).toEqual([])
  })

  it("takes the Flower Battle winners only from the PIN's confirmed game", () => {
    rememberPin()
    mount()
    connect()
    receive(EVENTS.DISPLAY.PAIR_SUCCESS, { gameId: "game-b" })

    receive(EVENTS.FLOWER_BATTLE.GAME_COMPLETED, { gameId: "game-a", winnerTeamIds: ["red"] })
    expect(store.setFlowerBattleWinnerTeamIds).not.toHaveBeenCalled()
    receive(EVENTS.FLOWER_BATTLE.GAME_COMPLETED, { gameId: "game-b", winnerTeamIds: ["blue"] })
    expect(store.setFlowerBattleWinnerTeamIds).toHaveBeenCalledExactlyOnceWith(["blue"])
  })

  it("retains the PIN's confirmed game after the page remounts", () => {
    rememberPin()
    mount()
    connect()
    receive(EVENTS.DISPLAY.PAIR_SUCCESS, { gameId: "game-a" })

    act(() => root.unmount())
    root = createRoot(container as unknown as HTMLElement)
    socket.emit.mockClear()
    mount()

    expect(sent(EVENTS.DISPLAY.PIN_JOIN)).toEqual([
      [EVENTS.DISPLAY.PIN_JOIN, { pin: "123456", gameId: "game-a" }],
    ])
  })

  it("uses the code-paired game when the session still has an old PIN", () => {
    rememberPin()
    search.gameId = "game-b"
    socket.connected = true
    mount()

    expect(sent(EVENTS.DISPLAY.PIN_JOIN)).toEqual([])
    expect(sent(EVENTS.MANAGER.RECONNECT)).toEqual([
      [EVENTS.MANAGER.RECONNECT, { gameId: "game-b", displayOnly: true }],
    ])
  })

  it("comes back with the token of its code pairing after an outage and a reload", () => {
    act(() => root.render(createElement(RegisterPage)))
    receive(EVENTS.DISPLAY.PAIR_SUCCESS, { gameId: "game-a", displayToken: "secret" })
    const returned = [EVENTS.DISPLAY.RECONNECT, { gameId: "game-a", token: "secret" }]

    mount()
    connect()
    expect(sent(EVENTS.DISPLAY.RECONNECT).at(-1)).toEqual(returned)
    receive(EVENTS.DISPLAY.PAIR_SUCCESS, { gameId: "game-a" })

    disconnect()
    socket.emit.mockClear()
    connect()
    expect(sent(EVENTS.DISPLAY.RECONNECT)).toEqual([returned])
    receive(EVENTS.GAME.STATUS, finished)
    receive(EVENTS.DISPLAY.PAIR_SUCCESS, { gameId: "game-a" })
    paint()
    expect(allText(container)).toContain("Alice")

    act(() => root.unmount())
    root = createRoot(container as unknown as HTMLElement)
    socket.emit.mockClear()
    mount()
    expect(sent(EVENTS.DISPLAY.RECONNECT)).toEqual([returned])
    // The host's channel stays closed to it.
    expect(sent(EVENTS.MANAGER.RECONNECT)).toEqual([])
  })

  it("drops a refused token and asks for a new pairing", () => {
    session.setItem("display.token", "expired")
    mount()
    connect()
    receive(EVENTS.DISPLAY.PAIR_ERROR, "errors:display.invalidCode")
    expect(session.getItem("display.token")).toBeNull()
    expect(sent(EVENTS.MANAGER.RECONNECT)).toEqual([
      [EVENTS.MANAGER.RECONNECT, { gameId: "game-a", displayOnly: true }],
    ])

    receive(EVENTS.MANAGER.UNAUTHORIZED)
    paint()
    expect(allText(container)).toContain("display:pairingLost")
  })

  it.each(["before", "after"])("keeps the token on RESET and enters the next game (%s the pairing page mounts)", (arrival) => {
    act(() => root.render(createElement(RegisterPage)))
    receive(EVENTS.DISPLAY.PAIR_SUCCESS, { gameId: "game-a", displayToken: "beamer-token" })
    navigate.mockClear()
    socket.connected = true
    mount()
    receive(EVENTS.GAME.RESET, "errors:game.expired")
    expect(navigate).toHaveBeenCalledExactlyOnceWith({ to: "/display", replace: true })
    expect(session.getItem("display.token")).toBe("beamer-token")

    const paired = { gameId: "game-b" }
    if (arrival === "before") {
      receive(EVENTS.DISPLAY.PAIR_SUCCESS, paired)
      receive(EVENTS.DISPLAY.PAIR_ERROR, "errors:display.invalidCode")
      expect(sent(EVENTS.DISPLAY.RECONNECT).map(([, data]) => data.gameId)).toEqual(["game-a"])
    }
    act(() => root.render(createElement(RegisterPage)))
    expect(sent(EVENTS.DISPLAY.REGISTER)).toEqual([
      [EVENTS.DISPLAY.REGISTER, { name: "Beamer", displayToken: "beamer-token" }],
    ])

    if (arrival === "after") {
      receive(EVENTS.DISPLAY.REGISTERED, { code: "ABC123", kept: true })
      expect(allText(container)).toContain("display:kept")
      expect(allText(container)).toContain("ABC123")
      expect(allText(container)).not.toContain("Waiting for manager to pair")
    }
    receive(EVENTS.DISPLAY.PAIR_SUCCESS, paired)
    expect(navigate).toHaveBeenLastCalledWith({ to: "/display/play", search: { gameId: "game-b" } })
    expect(session.getItem("display.token")).toBe("beamer-token")
  })

  it.each(["reload", "missed RESET"])("uses REGISTER with the same token from the ended game's URL (%s)", (scenario) => {
    session.setItem("display.token", "beamer-token")
    socket.connected = true
    mount()
    if (scenario === "reload") {
      receive(EVENTS.DISPLAY.PAIR_ERROR, "errors:game.notFound")
    } else {
      receive(EVENTS.DISPLAY.PAIR_SUCCESS, { gameId: "game-b" })
    }
    expect(navigate).toHaveBeenCalledExactlyOnceWith({ to: "/display", replace: true })
    act(() => root.render(createElement(RegisterPage)))
    expect(sent(EVENTS.DISPLAY.REGISTER)).toEqual([
      [EVENTS.DISPLAY.REGISTER, { name: "Beamer", displayToken: "beamer-token" }],
    ])
    receive(EVENTS.DISPLAY.PAIR_SUCCESS, { gameId: "game-b" })
    expect(navigate).toHaveBeenLastCalledWith({ to: "/display/play", search: { gameId: "game-b" } })
  })

  it("replaces the pairing code before the server lets it expire", () => {
    vi.useFakeTimers()
    const listeners = new Map<string, () => void>()
    Object.assign(document, {
      visibilityState: "visible",
      addEventListener: (event: string, listener: () => void) => listeners.set(event, listener),
      removeEventListener: (event: string) => listeners.delete(event),
    })
    socket.connected = true
    act(() => root.render(createElement(RegisterPage)))
    expect(sent(EVENTS.DISPLAY.REGISTER)).toHaveLength(1)

    act(() => void vi.advanceTimersByTime(5 * 60_000))
    act(() => listeners.get("visibilitychange")?.())
    // The code on the screen is still good. The host may be typing it.
    expect(sent(EVENTS.DISPLAY.REGISTER)).toHaveLength(1)

    act(() => void vi.advanceTimersByTime(4 * 60_000))
    expect(sent(EVENTS.DISPLAY.REGISTER)).toHaveLength(2)

    // A sleeping screen runs no timers: check as soon as it is back.
    vi.setSystemTime(Date.now() + 18 * 60_000)
    act(() => listeners.get("visibilitychange")?.())
    expect(sent(EVENTS.DISPLAY.REGISTER)).toHaveLength(3)

    act(() => root.unmount())
    root = createRoot(container as unknown as HTMLElement)
    vi.advanceTimersByTime(30 * 60_000)
    expect(sent(EVENTS.DISPLAY.REGISTER)).toHaveLength(3)
  })

  it("follows the host's sound switch without changing this browser's own setting", () => {
    const stored = vi.fn()
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: stored })
    mount()

    receive(EVENTS.DISPLAY.MUTED, { gameId: "game-a", muted: true })
    expect(useSoundStore.getState().muted).toBe(true)
    receive(EVENTS.DISPLAY.MUTED, { gameId: "old-game", muted: false })
    expect(useSoundStore.getState().muted).toBe(true)
    receive(EVENTS.DISPLAY.MUTED, { gameId: "game-a", muted: false })
    expect(useSoundStore.getState().muted).toBe(false)
    expect(stored).not.toHaveBeenCalled()

    receive(EVENTS.DISPLAY.MUTED, { gameId: "game-a", muted: true })
    act(() => root.unmount())
    root = createRoot(container as unknown as HTMLElement)
    expect(useSoundStore.getState().muted).toBe(false)
  })

  it("scales the type with the screen on display pages only", () => {
    const { style } = document.documentElement
    act(() => root.render(createElement(Layout)))
    expect(style.fontSize).toContain("vh")

    act(() => root.unmount())
    root = createRoot(container as unknown as HTMLElement)
    expect(style.fontSize ?? "").toBe("")
  })

  it("drops the previous game stage before opening a new code pairing", () => {
    socket.connected = true
    mount()
    receive(EVENTS.GAME.STATUS, finished)
    receive(EVENTS.EXPERIENCE.TRANSITION, {
      mode: "classic",
      phase: "game_complete",
      terminalView: "final_results",
      resultsProjection: {
        displayResults: [{ username: "Alice", points: 300, rank: 1 }],
      },
    })
    paint()
    expect(allText(container)).toContain("Alice")

    act(() => root.render(createElement(RegisterPage)))
    expect(sent(EVENTS.DISPLAY.REGISTER)).toHaveLength(1)
    receive(EVENTS.DISPLAY.PAIR_SUCCESS, { gameId: "game-b" })
    expect(navigate).toHaveBeenLastCalledWith({
      to: "/display/play",
      search: { gameId: "game-b" },
    })
    search.gameId = "game-b"
    mount()
    expect(allText(container)).toContain("Waiting for the game")

    receive(EVENTS.GAME.STATUS, {
      name: "SHOW_QUESTION",
      data: { question: "Question from game B", cooldown: 0 },
    })
    paint()
    expect(allText(container)).toContain("Question from game B")
    expect(allText(container)).not.toContain("Alice")
  })

  it("lets a display join a new game after its repeat join is rejected", () => {
    rememberPin()
    mount()
    connect()
    receive(EVENTS.GAME.STATUS, finished)
    receive(EVENTS.EXPERIENCE.TRANSITION, {
      mode: "classic",
      phase: "game_complete",
      terminalView: "final_results",
      resultsProjection: {
        displayResults: finished.data.top.map(({ username, points }, index) => ({
          username,
          points,
          rank: index + 1,
        })),
      },
    })
    receive(EVENTS.DISPLAY.PAIR_SUCCESS, { gameId: "game-a" })
    expect(allText(container)).toContain("Alice")

    store.gameId = "game-a"
    disconnect()
    connect()
    receive(EVENTS.DISPLAY.PAIR_ERROR, "errors:game.notFound")

    const html = markup(container)
    expect(html).toContain("errors:game.notFound")
    expect(html).toContain('data-testid="display-pin-input"')
    expect(html).not.toContain("display:pairingLost")
    expect(session.getItem("display.pin")).toBeNull()
    expect(session.getItem("display.pinGameId")).toBeNull()
    expect(store.status).toBeNull()
    expect(store.gameId).toBeNull()

    const form = container.children.find((node) => node.nodeName === "FORM")!
    const pinInput = form.children.find(
      (node) =>
        (node.attrs as Record<string, string>)?.["data-testid"] === "display-pin-input",
    )!
    const fire = (
      node: FakeNode,
      event: "onPaste" | "onSubmit",
      clipboardData?: Pick<DataTransfer, "getData">,
    ) => {
      const key = Object.keys(node).find((name) => name.startsWith("__reactProps$"))
      const props = key ? (node[key] as Record<string, unknown>) : undefined
      const handler = props?.[event]
      if (typeof handler !== "function") throw new Error(`Missing ${event}`)
      act(() => {
        handler({ preventDefault: () => {}, clipboardData })
      })
    }
    fire(pinInput.children[0], "onPaste", { getData: () => "654321" })
    fire(form, "onSubmit")
    expect(sent(EVENTS.DISPLAY.PIN_JOIN).at(-1)).toEqual([
      EVENTS.DISPLAY.PIN_JOIN,
      { pin: "654321" },
    ])
    receive(EVENTS.GAME.STATUS, {
      name: "SHOW_QUESTION",
      data: { question: "Question from game B", cooldown: 0 },
    })
    receive(EVENTS.DISPLAY.PAIR_SUCCESS, { gameId: "game-b" })
    expect(allText(container)).toContain("Question from game B")
    expect(allText(container)).not.toContain("Alice")
  })

  it("tells a code-paired display to pair again when the session is gone", () => {
    mount()
    receive("connect")
    receive(EVENTS.MANAGER.UNAUTHORIZED)

    const find = (match: (_node: FakeNode) => boolean) => {
      const walk = (node: FakeNode): FakeNode[] =>
        [...(match(node) ? [node] : []), ...node.children.flatMap(walk)]
      return walk(container)
    }
    const [link, ...otherLinks] = find((node) => node.nodeName === "A")
    expect(otherLinks).toEqual([])
    expect(markup(link!)).toContain('href="/display"')
    expect(allText(link!).trim()).toBe("display:pairAgain")
    const [alert] = find(
      (node) => (node.attrs as Record<string, string> | undefined)?.role === "alert",
    )
    expect(allText(alert!).trim()).toBe("display:pairingLost")
  })

  it("requests a read-only reconnect even with a manager session", () => {
    store.token = "fixture-session"
    socket.connected = true
    mount()
    receive("connect")

    expect(sent(EVENTS.MANAGER.RECONNECT)).toEqual([
      [EVENTS.MANAGER.RECONNECT, { gameId: "game-a", displayOnly: true }],
      [EVENTS.MANAGER.RECONNECT, { gameId: "game-a", displayOnly: true }],
    ])
  })

  it("hides the cursor on the game stage while keeping it for kiosk controls", () => {
    act(() => root.render(createElement(Layout)))
    expect(markup(container)).toContain('aria-label="Vollbild"')
    expect(document.body.style.cursor).not.toBe("none")

    search.gameId = undefined
    mount()
    expect(markup(container)).toContain('data-testid="display-pin-input"')
    expect(markup(container)).not.toContain("cursor-none")

    session.setItem("display.pin", "123456")
    act(() => root.render(createElement(Layout)))
    mount()
    receive(EVENTS.DISPLAY.PAIR_SUCCESS, { gameId: "game-a" })
    receive(EVENTS.GAME.STATUS, finished)
    paint()
    expect(markup(container)).toContain("cursor-none")
  })

  it("ignores unauthorized that arrives before the PIN join succeeds", () => {
    rememberPin()
    mount()
    receive("connect")
    receive(EVENTS.MANAGER.UNAUTHORIZED)

    expect(allText(container)).not.toContain("display:pairingLost")
    expect(allText(container)).toContain("Waiting for the game")
  })

  it("leaves a signed-in browser and a satellite token on the game", () => {
    store.token = "session"
    mount()
    receive(EVENTS.MANAGER.UNAUTHORIZED)
    expect(allText(container)).not.toContain("display:pairingLost")

    act(() => root.unmount())
    store.token = null
    location.search = "?satellite=true&token=kiosk"
    container = (
      document as unknown as { createElement: (tag: string) => FakeNode }
    ).createElement("div")
    root = createRoot(container as unknown as HTMLElement)
    mount()
    receive(EVENTS.MANAGER.UNAUTHORIZED)

    expect(allText(container)).not.toContain("display:pairingLost")
  })

  it("shows the new snapshot and resumes the heartbeat after the PIN join", () => {
    vi.useFakeTimers()
    rememberPin()
    mount()
    connect()
    receive(EVENTS.GAME.STATUS, {
      name: "SHOW_QUESTION",
      data: { question: "First snapshot", cooldown: 0 },
    })
    receive(EVENTS.DISPLAY.PAIR_SUCCESS, { gameId: "game-a" })
    expect(allText(container)).toContain("First snapshot")
    act(() => {
      vi.advanceTimersByTime(DISPLAY_HEARTBEAT_INTERVAL_MS)
    })
    expect(sent(EVENTS.DISPLAY.PING)).toHaveLength(1)

    disconnect()
    act(() => {
      vi.advanceTimersByTime(DISPLAY_HEARTBEAT_INTERVAL_MS)
    })
    expect(sent(EVENTS.DISPLAY.PING)).toHaveLength(1)
    connect()
    expect(sent(EVENTS.DISPLAY.PIN_JOIN)).toHaveLength(2)
    act(() => {
      vi.advanceTimersByTime(DISPLAY_HEARTBEAT_INTERVAL_MS)
    })
    expect(sent(EVENTS.DISPLAY.PING)).toHaveLength(1)

    receive(EVENTS.GAME.STATUS, {
      name: "SHOW_QUESTION",
      data: { question: "Reconnected snapshot", cooldown: 0 },
    })
    receive(EVENTS.DISPLAY.PAIR_SUCCESS, { gameId: "game-a" })
    paint()
    expect(allText(container)).toContain("Reconnected snapshot")
    expect(allText(container)).not.toContain("First snapshot")
    act(() => {
      vi.advanceTimersByTime(DISPLAY_HEARTBEAT_INTERVAL_MS)
    })
    expect(sent(EVENTS.DISPLAY.PING)).toHaveLength(2)
    expect(sent(EVENTS.DISPLAY.PING)[1]?.[1]).toMatchObject({
      gameId: "game-a",
    })
  })

  it("keeps the podium when a later finale status arrives without data", () => {
    mount()
    receive(EVENTS.GAME.STATUS, finished)
    paint()
    expect(allText(container)).toContain("Alice")

    receive(EVENTS.MANAGER.SUCCESS_RECONNECT, {
      gameId: "game-a",
      status: { name: "FINISHED" },
      players: [],
      currentQuestion: { current: 1, total: 1 },
    })
    receive(EVENTS.EXPERIENCE.TRANSITION, {
      mode: "classic",
      phase: "game_complete",
      terminalView: "final_results",
      resultsProjection: {},
    })
    paint()

    expect(allText(container)).toContain("Alice")
    expect(allText(container)).toContain("Quiz Night")
  })

  it("returns to pairing and registers for a new code after the host ends the game", () => {
    socket.connected = true
    session.setItem("display.pin", "123456")
    session.setItem("display.pinGameId", "game-a")
    mount()
    receive(EVENTS.GAME.STATUS, finished)
    paint()
    expect(allText(container)).toContain("Alice")

    receive(EVENTS.GAME.RESET, "errors:game.expired")
    expect(navigate).toHaveBeenCalledExactlyOnceWith({ to: "/display", replace: true })
    expect(session.getItem("display.pin")).toBeNull()
    expect(session.getItem("display.pinGameId")).toBeNull()

    act(() => root.render(createElement(RegisterPage)))
    expect(sent(EVENTS.DISPLAY.REGISTER)).toHaveLength(1)
    receive(EVENTS.DISPLAY.REGISTERED, { code: "ABC123" })
    expect(allText(container)).toContain("ABC123")
    expect(allText(container)).not.toContain("Alice")
  })

  it("hides the invalidated pairing code and registers once per connection", () => {
    vi.useFakeTimers()
    const paintPairing = () => act(() => root.render(createElement(RegisterPage)))
    paintPairing()
    socket.connected = true
    receive("connect")
    paintPairing()
    expect(sent(EVENTS.DISPLAY.REGISTER)).toHaveLength(1)
    receive(EVENTS.DISPLAY.REGISTERED, { code: "ABC123" })
    expect(allText(container)).toContain("ABC123")
    socket.connected = false
    if (handlers.get("disconnect")?.size) receive("disconnect")
    paintPairing()
    expect(allText(container)).not.toContain("ABC123")
    socket.connected = true
    receive("connect")
    paintPairing()
    expect(allText(container)).not.toContain("ABC123")
    expect(sent(EVENTS.DISPLAY.REGISTER)).toHaveLength(2)
    act(() => vi.advanceTimersByTime(9 * 60_000))
    expect(sent(EVENTS.DISPLAY.REGISTER)).toHaveLength(3)
  })

  it("does not use the previous phase for an incomplete status", () => {
    mount()
    receive(EVENTS.GAME.STATUS, finished)
    paint()
    expect(allText(container)).toContain("Alice")

    receive(EVENTS.GAME.STATUS, { name: "SHOW_QUESTION" })
    paint()
    expect(allText(container)).toContain("Waiting for the game")
    expect(allText(container)).not.toContain("Alice")
  })
})
