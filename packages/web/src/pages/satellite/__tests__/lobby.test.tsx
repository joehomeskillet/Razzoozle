// The shared lobby on the satellite: the server answers a display that joins
// before the start with SHOW_ROOM (Game::display_join_status). Real page, session
// hook, component map, Room and store; socket, router and shell are stubbed.
import { EVENTS } from "@razzoozle/common/constants"
import {
  createDomDocument,
  flushAct,
} from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import Room from "@razzoozle/web/features/game/components/states/Room"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { useSoundStore } from "@razzoozle/web/features/game/stores/sound"
import type { ReactElement, ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

type Handler = (data: unknown) => void

const h = vi.hoisted(() => ({
  handlers: new Map<string, Set<(data: unknown) => void>>(),
  socket: { connected: true, emit: vi.fn() },
  qr: vi.fn(),
}))

vi.mock("@razzoozle/web/components/AnimatedErrorPage", () => ({ default: () => null }))
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  useNavigate: () => vi.fn(),
  useParams: () => ({ gameId: "game-a" }),
  useSearch: () => ({ gameId: "game-a" }),
  useRouterState: ({ select }: { select: (_state: object) => unknown }) => select({ location: { pathname: "/satellite/game-a" } }),
}))
vi.mock("react-i18next", () => {
  const t = (key: string) => key

  return { useTranslation: () => ({ t }) }
})
vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => {
  const { useEffect } = await import("react")

  return {
    useSocket: () => ({ socket: h.socket, isConnected: true }),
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
  }
})
vi.mock("@razzoozle/web/features/game/components/GameWrapper", () => ({
  default: ({ children }: { children?: ReactNode }) => children,
}))
// The DOM shim cannot create SVG elements or run animations.
vi.mock("@razzoozle/web/components/QRCode", () => ({
  default: ({ value }: { value: string }) => {
    h.qr(value)
    return null
  },
}))
vi.mock("@razzoozle/web/features/game/components/display/ExperienceDisplay", () => ({
  ExperienceDisplay: ({ data }: { data: { mode: string } }) => <div>{data.mode}</div>,
}))
vi.mock("@razzoozle/web/components/Avatar", () => ({ default: () => null }))
vi.mock("@razzoozle/web/components/Loader", () => ({ default: () => null }))
vi.mock("lucide-react", async (original) => ({
  ...(await original<object>()),
  Maximize2: () => null,
  Scale: () => null,
}))
vi.mock("motion/react", async (original) => ({
  ...(await original<object>()),
  AnimatePresence: ({ children }: { children?: ReactNode }) => children,
  motion: {
    div: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  },
}))

import { Route as SatelliteRoute } from "../$gameId"
import { Route as DisplayPlayRoute } from "../../display/play"
const SatelliteManagerPage = SatelliteRoute.options.component!
const DisplayPlayPage = DisplayPlayRoute.options.component!

type FakeNode = {
  tagName?: string
  textContent?: string
  children?: FakeNode[]
  getAttribute?: (name: string) => string | null
}

const textOf = (node: FakeNode): string =>
  [node.textContent ?? "", ...(node.children ?? []).map(textOf)].join(" ")
const rawTextOf = (node: FakeNode): string =>
  (node.textContent ?? "") + (node.children ?? []).map(rawTextOf).join("")
const countHostButtons = (node: FakeNode): number =>
  (node.children ?? []).reduce(
    (sum, child) => sum + countHostButtons(child),
    node.tagName === "BUTTON" && node.getAttribute?.("aria-label") !== "game:enlargeQr"
      ? 1
      : 0,
  )

const LOBBY = {
  text: "game:waitingForPlayers",
  inviteCode: "123456",
  teamMode: true,
}
const PLAYERS = [
  { id: "p1", username: "Ada", teamId: "red" },
  { id: "p2", username: "Bo", teamId: "red" },
  { id: "p3", username: "Cy", teamId: "red" },
]

describe("satellite lobby", () => {
  let root: Root
  let container: FakeNode

  const render = (element: ReactElement) => flushAct(() => root.render(element))
  const receive = (event: string, data: unknown) =>
    flushAct(() => {
      for (const handler of [...(h.handlers.get(event) ?? [])]) {
        handler(data)
      }
    })

  beforeEach(() => {
    const doc = Object.assign(createDomDocument(), {
      createTextNode: (text: string) => ({
        nodeType: 3,
        nodeValue: text,
        get textContent() {
          return this.nodeValue
        },
      }),
    })
    Object.assign(doc, {
      documentElement: doc.createElement("html"),
      createElementNS: (_namespace: string, tag: string) => doc.createElement(tag),
      getElementById: () => null,
    })
    vi.stubGlobal("document", doc)
    vi.stubGlobal(
      "window",
      Object.assign(doc.defaultView, {
        location: { hash: "", origin: "https://quiz.test", replace: vi.fn() },
        sessionStorage: { getItem: () => null },
      }),
    )
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
    useManagerStore.setState({ status: null, gameId: null, players: [], experienceTransition: null, pausedGameId: null })
    const element = doc.createElement("div")
    container = element as unknown as FakeNode
    root = createRoot(element as unknown as HTMLElement)
  })

  afterEach(async () => {
    await flushAct(() => root.unmount())
    h.handlers.clear()
    h.qr.mockClear()
    vi.unstubAllGlobals()
  })

  it("shows PIN and players without any host action", async () => {
    window.location.hash = "#pin=123456"
    await render(<SatelliteManagerPage />)
    await receive(EVENTS.GAME.STATUS, { name: "SHOW_ROOM", data: LOBBY })
    await receive(EVENTS.DISPLAY.PAIR_SUCCESS, { gameId: "game-a" })
    for (const player of PLAYERS) {
      await receive(EVENTS.MANAGER.NEW_PLAYER, player)
    }

    expect(rawTextOf(container)).toContain("123456")
    expect(textOf(container)).toContain("Ada")
    expect(countHostButtons(container)).toBe(0)
  })

  it("follows the host's sound switch", async () => {
    await render(<SatelliteManagerPage />)
    await receive(EVENTS.DISPLAY.MUTED, { gameId: "game-a", muted: true })
    expect(useSoundStore.getState().muted).toBe(true)
    await receive(EVENTS.DISPLAY.MUTED, { gameId: "game-a", muted: false })
    expect(useSoundStore.getState().muted).toBe(false)
  })

  it("shows the paired beamer lobby without team or roster actions", async () => {
    await render(<DisplayPlayPage />)
    await receive(EVENTS.GAME.STATUS, { name: "SHOW_ROOM", data: LOBBY })
    const lobbyPlayers = EVENTS.DISPLAY.LOBBY_PLAYERS
    await receive(lobbyPlayers, { players: [{ id: "opaque", username: "Ada", avatar: null, teamId: "red" }] })

    expect(rawTextOf(container)).toContain("123456")
    expect(textOf(container)).toContain("Ada")
    expect(countHostButtons(container)).toBe(0)

    await receive(lobbyPlayers, { players: [{ id: "opaque", username: "Lena", avatar: null, teamId: "blue" }] })
    expect(textOf(container)).toContain("Lena")
    expect(textOf(container)).not.toContain("Ada")
    await receive(lobbyPlayers, { players: [] })
    expect(textOf(container)).not.toContain("Lena")
  })

  it.each([
    ["satellite", SatelliteManagerPage],
    ["code-paired beamer", DisplayPlayPage],
  ] as const)("shows the lobby on the %s until the live experience starts", async (_name, Page) => {
    const html = document.documentElement
    await render(<Page />)
    await receive(EVENTS.GAME.STATUS, { name: "SHOW_ROOM", data: { ...LOBBY, totalPlayers: 3 } })

    expect(html.getAttribute("data-scene")).toBe("lobby")
    expect(html.getAttribute("data-surface")).toBe("stage")
    expect(rawTextOf(container)).toContain("123456")
    expect(textOf(container)).toMatch(/game:playersJoined\s*3/)
    expect(h.qr).toHaveBeenCalledWith(expect.stringContaining("123456"))

    // Live experience displays get this instead of a raw SHOW_START status.
    await receive(EVENTS.EXPERIENCE.TRANSITION, { mode: "pyramidClimb", phase: "intro" })

    expect(html.getAttribute("data-scene")).toBe("lobby")
    expect(textOf(container)).toContain("pyramidClimb")
    expect(rawTextOf(container)).not.toContain("123456")

    await receive(EVENTS.EXPERIENCE.TRANSITION, { mode: "pyramidClimb", phase: "question" })
    expect(html.getAttribute("data-scene")).toBe("question")
    await receive(EVENTS.DISPLAY.PAUSED, { gameId: "game-a", paused: true })
    expect(html.getAttribute("data-scene")).toBe("lobby")
    await receive(EVENTS.DISPLAY.PAUSED, { gameId: "game-a", paused: false })
    expect(html.getAttribute("data-scene")).toBe("question")
  })

  it("keeps the satellite on the lobby stage during an experience intro", async () => {
    const html = document.documentElement
    await render(<SatelliteManagerPage />)
    await receive(EVENTS.EXPERIENCE.TRANSITION, { mode: "pyramidClimb", phase: "intro" })
    await receive(EVENTS.GAME.STATUS, { name: "SHOW_PREPARED", data: { totalAnswers: 0, questionNumber: 0 } })

    expect(textOf(container)).toContain("pyramidClimb")
    expect(html.getAttribute("data-scene")).toBe("lobby")
    expect(html.getAttribute("data-surface")).toBe("stage")
  })

  it("shows the snapshot count on PIN join and reconnect, then follows live totals", async () => {
    window.location.hash = "#pin=123456"
    await render(<SatelliteManagerPage />)

    const pairInLobby = async (totalPlayers: number) => {
      await receive(EVENTS.GAME.STATUS, {
        name: "SHOW_ROOM",
        data: { ...LOBBY, totalPlayers },
      })
      await receive(EVENTS.DISPLAY.PAIR_SUCCESS, { gameId: "game-a" })
    }

    await pairInLobby(5)
    expect(textOf(container)).toMatch(/game:playersJoined\s*5/)
    expect(textOf(container)).not.toContain(LOBBY.text)

    await receive(EVENTS.GAME.TOTAL_PLAYERS, 6)
    expect(textOf(container)).toMatch(/game:playersJoined\s*6/)

    await receive("connect", undefined)
    await pairInLobby(4)
    expect(textOf(container)).toMatch(/game:playersJoined\s*4/)
    expect(textOf(container)).not.toContain(LOBBY.text)
  })

  it("keeps the host actions in the host's own lobby", async () => {
    await render(<Room data={LOBBY} />)
    for (const player of PLAYERS) {
      await receive(EVENTS.MANAGER.NEW_PLAYER, player)
    }

    // One per player, plus the team balancing.
    expect(countHostButtons(container)).toBe(PLAYERS.length + 1)
  })
})
