// The projector page must apply roster snapshots and player totals in the order
// they arrive, also when both land before the lobby is mounted. Real page, session
// hook, store and lobby; the socket and the presentation shell are stubbed.
import { EVENTS } from "@razzoozle/common/constants"
import cat from "@razzoozle/web/assets/rz/avatar/rz-avatar-raz-cat.svg?raw"
import { STATUS } from "@razzoozle/common/types/game/status"
import type { Player } from "@razzoozle/common/types/game"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import {
  cleanup,
  findAll,
  fire,
  hasText,
  perform,
  render,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { act, type CSSProperties, type ReactNode, useEffect } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { Route } from "@razzoozle/web/pages/satellite/$gameId"

const SatelliteManagerPage = Route.options.component!

vi.mock("@razzoozle/web/components/AnimatedErrorPage", () => ({ default: () => null }))
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  useParams: () => ({ gameId: "game-1" }),
  useNavigate: () => vi.fn(),
  useRouterState: ({ select }: { select: (_state: object) => unknown }) => select({ location: { pathname: "/satellite/game-1" } }),
}))

vi.mock("@razzoozle/web/features/game/components/GameWrapper", () => ({
  default: ({ children }: { children?: ReactNode }) => children,
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => {
  const { socketContextMock } = await import(
    "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
  )

  return socketContextMock
})

vi.mock("react-i18next", async () => {
  const { i18nMock } = await import(
    "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
  )

  return i18nMock
})

/** Cards that appeared or went. AnimatePresence animates exactly these. */
const cardChanges = vi.hoisted(() => [] as string[])

vi.mock("motion/react", () => ({
  AnimatePresence: ({ children }: { children?: ReactNode }) => children,
  motion: {
    div: ({ children, style, initial }: { children?: ReactNode; style?: CSSProperties; initial?: object }) => {
      useEffect(() => {
        cardChanges.push(`in ${JSON.stringify(initial)}`)
        return () => { cardChanges.push("out") }
        // oxlint-disable-next-line react-hooks/exhaustive-deps -- mount and unmount only
      }, [])
      return <div style={style}>{children}</div>
    },
  },
}))

vi.mock("@razzoozle/web/features/theme/store", () => ({
  useThemeStore: () => ({ theme: {} }),
}))

const tween = vi.hoisted(() => vi.fn(() => ({})))
vi.mock("@razzoozle/web/features/game/animation/presets", () => ({
  useReveal: () => ({ tween }),
}))

vi.mock("@razzoozle/web/features/game/utils/joinUrl", () => ({
  buildJoinUrl: () => "https://example.invalid",
  resolveJoinBase: () => "https://example.invalid",
}))

vi.mock("@razzoozle/web/components/QRCode", () => ({ default: () => null }))

const WAITING = "game:waitingForPlayers"

const player = (index: number): Player => ({
  id: `player-${index}`,
  clientId: `client-${index}`,
  username: `Kid ${index}`,
  points: 0,
  streak: 0,
  connected: true,
})

const snapshot = (...players: Player[]) =>
  fire(EVENTS.MANAGER.SUCCESS_RECONNECT, {
    gameId: "game-1",
    status: {
      name: STATUS.SHOW_ROOM,
      data: { text: WAITING, inviteCode: "123456" },
    },
    players,
    currentQuestion: { current: 1, total: 3 },
  })

const cards = () =>
  findAll((p) => String(p["data-testid"]).startsWith("roster-card-")).length

beforeEach(() => {
  setupDom()
  Object.assign(document, { documentElement: document.createElement("html") })
  vi.stubGlobal("location", { hash: "" })
  Object.assign(window, { location })
  useManagerStore.getState().reset()
  render(<SatelliteManagerPage />)
})

afterEach(() => {
  cleanup()
  useManagerStore.getState().reset()
})

/** Lobby position per player name. */
const places = (): Record<string, string> =>
  Object.fromEntries(
    findAll((p) => Boolean(p.style?.top && p.style?.left)).map((p) => {
      return [p.children.props["data-username"], `${p.style.top} ${p.style.left}`]
    }),
  )

/** Side-column grid cell per player name. */
const sidePlaces = (): Record<string, string> =>
  Object.fromEntries(
    findAll((p) => Boolean(p.style?.gridColumnStart && p.style?.gridRowStart)).flatMap((p) => {
      const card = p.children?.props
      if (!card?.["data-username"]) return []
      return [[
        card["data-username"],
        `${card["data-side"]}:${p.style.gridRowStart}:${p.style.gridColumnStart}`,
      ]]
    }),
  )

describe("lobby places", () => {
  it("restores the variant from the projector snapshot and keeps it across a reconnect", async () => {
    vi.stubGlobal("fetch", async () => new Response(cat))
    const avatar = "dicebear:raz:cat.b3.l2.c1.m"
    snapshot({ ...player(1), avatar })
    await act(() => vi.dynamicImportSettled())
    const portrait = () => findAll(p => p.src?.startsWith("data:image/svg+xml"))[0]?.src
    const src = portrait()
    expect(decodeURIComponent(src)).toContain('data-rz-figure="raz"')
    fire(EVENTS.MANAGER.PLAYER_RECONNECTED, { id: "phone", oldId: "player-1" })
    await act(() => vi.dynamicImportSettled())
    expect(portrait()).toBe(src)
  })

  it.each([3, 17, 21, 37])("builds each card once when a player joins a group of %i", (count) => {
    snapshot(...Array.from({ length: count }, (_, i) => player(i + 1)))
    tween.mockClear()
    fire(EVENTS.MANAGER.NEW_PLAYER, player(count + 1))
    expect(cards()).toBe(count + 1)
    expect(tween).toHaveBeenCalledTimes(count + 1)
  })

  it("keeps every avatar in its place when someone leaves, and reuses the free one", () => {
    snapshot(player(1), player(2), player(3))
    const before = places()

    fire(EVENTS.MANAGER.REMOVE_PLAYER, "player-1")
    expect(places()).toEqual({ "Kid 2": before["Kid 2"], "Kid 3": before["Kid 3"] })

    fire(EVENTS.MANAGER.NEW_PLAYER, player(4))
    expect(places()["Kid 4"]).toEqual(before["Kid 1"])
  })

  it("keeps the place of a player who reconnects under a new id", () => {
    snapshot(player(1), player(2), player(3))
    const before = places()

    perform(() => {
      fire(EVENTS.MANAGER.REMOVE_PLAYER, "player-1")
      fire(EVENTS.MANAGER.PLAYER_RECONNECTED, { id: "player-9", oldId: "player-3" })
    })
    expect(places()["Kid 3"]).toEqual(before["Kid 3"])
  })

  it.each([3, 24])("keeps the card of a player who changes the device among %d players", (count) => {
    const appears = 'in {"opacity":0,"scale":0.6}'
    snapshot(...Array.from({ length: count }, (_, i) => player(i + 1)))
    const onDevice = (id: string) => findAll((p) => p["data-testid"] === `roster-card-${id}`)
    cardChanges.length = 0

    // Twice in a row, then a new team for the same player, then the host's own reconnect.
    fire(EVENTS.MANAGER.PLAYER_RECONNECTED, { id: "phone", oldId: "player-3", username: "Kid 3" })
    fire(EVENTS.MANAGER.PLAYER_RECONNECTED, { id: "laptop", oldId: "phone", username: "Kid 3" })
    fire(EVENTS.MANAGER.NEW_PLAYER, { ...player(3), id: "laptop", teamId: "red" })
    snapshot(...Array.from({ length: count }, (_, i) => i === 2 ? { ...player(3), id: "laptop" } : player(i + 1)))
    expect(onDevice("laptop")).toHaveLength(1)
    expect(onDevice("player-3")).toHaveLength(0)
    expect(cardChanges).toEqual([])

    fire(EVENTS.MANAGER.NEW_PLAYER, player(count + 1))
    expect(cardChanges).toEqual([appears])
    fire(EVENTS.MANAGER.REMOVE_PLAYER, "laptop")
    expect(cardChanges).toEqual([appears, "out"])
  })

  it("switches to side columns at 21 players and stays latched when dropping back to 20", () => {
    snapshot(...Array.from({ length: 20 }, (_, i) => player(i + 1)))
    expect(Object.keys(places())).toHaveLength(20)
    expect(Object.keys(sidePlaces())).toHaveLength(0)

    fire(EVENTS.MANAGER.NEW_PLAYER, player(21))
    expect(Object.keys(places())).toHaveLength(0)
    expect(Object.keys(sidePlaces())).toHaveLength(21)

    fire(EVENTS.MANAGER.REMOVE_PLAYER, "player-21")
    expect(Object.keys(places())).toHaveLength(0)
    expect(Object.keys(sidePlaces())).toHaveLength(20)
  })

  it("keeps side-column players in their cells when someone leaves and reuses the freed cell", () => {
    snapshot(...Array.from({ length: 24 }, (_, i) => player(i + 1)))
    const before = sidePlaces()
    expect(Object.keys(before)).toHaveLength(24)

    fire(EVENTS.MANAGER.REMOVE_PLAYER, "player-5")
    const { "Kid 5": free, ...others } = before
    expect(sidePlaces()).toEqual(others)

    fire(EVENTS.MANAGER.NEW_PLAYER, player(25))
    expect(sidePlaces()["Kid 25"]).toEqual(free)
  })

  it("shows everyone up to 42 players in a seventh row", () => {
    snapshot(...Array.from({ length: 42 }, (_, i) => player(i + 1)))
    expect(Object.keys(sidePlaces())).toHaveLength(42)
    expect(hasText("+ ")).toBe(false)
  })

  it("shows + n from 43 players and moves an overflow player into a freed visible slot", () => {
    snapshot(...Array.from({ length: 44 }, (_, i) => player(i + 1)))
    const before = sidePlaces()
    expect(Object.keys(before)).toHaveLength(41)
    expect(hasText("+ 3")).toBe(true)

    fire(EVENTS.MANAGER.REMOVE_PLAYER, "player-5")
    const { "Kid 5": free, ...rest } = before
    expect(sidePlaces()).toEqual({ ...rest, "Kid 42": free })
    expect(hasText("+ 2")).toBe(true)
  })
})

describe("lobby while the projector is still opening", () => {
  it("opens empty when the room emptied before the lobby was mounted", () => {
    perform(() => {
      snapshot(player(1))
      fire(EVENTS.GAME.TOTAL_PLAYERS, 0)
      expect(hasText("game:playersJoined")).toBe(false)
    })

    expect(hasText("game:playersJoined0")).toBe(true)
    expect(hasText(WAITING)).toBe(true)
    expect(cards()).toBe(0)
  })

  it("opens with a total that is newer than the snapshot", () => {
    perform(() => {
      snapshot(player(1))
      fire(EVENTS.GAME.TOTAL_PLAYERS, 2)
    })

    expect(hasText("game:playersJoined2")).toBe(true)
    expect(hasText(WAITING)).toBe(false)
  })
})

describe("lobby on an already open projector", () => {
  beforeEach(() => {
    snapshot()
  })

  it("stays empty when the room empties right after the reconnect snapshot", () => {
    perform(() => {
      snapshot(player(1))
      fire(EVENTS.GAME.TOTAL_PLAYERS, 0)
    })

    expect(hasText("game:playersJoined0")).toBe(true)
    expect(hasText(WAITING)).toBe(true)
    expect(cards()).toBe(0)
  })

  it("lets a later snapshot replace an earlier total", () => {
    fire(EVENTS.GAME.TOTAL_PLAYERS, 0)
    snapshot(player(1), player(2))

    expect(hasText("game:playersJoined2")).toBe(true)
    expect(hasText(WAITING)).toBe(false)
    expect(cards()).toBe(2)
  })

  it("keeps a newer total than the snapshot", () => {
    perform(() => {
      snapshot(player(1), player(2))
      fire(EVENTS.GAME.TOTAL_PLAYERS, 3)
    })

    expect(hasText("game:playersJoined3")).toBe(true)
    expect(cards()).toBe(2)
  })
})
