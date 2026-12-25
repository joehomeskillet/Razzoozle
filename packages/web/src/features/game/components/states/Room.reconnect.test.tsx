// The projector page must apply roster snapshots and player totals in the order
// they arrive, also when both land before the lobby is mounted. Real page, session
// hook, store and lobby; the socket and the presentation shell are stubbed.
import { EVENTS } from "@razzoozle/common/constants"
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
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { Route } from "@razzoozle/web/pages/satellite/$gameId"

const SatelliteManagerPage = Route.options.component!

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  useParams: () => ({ gameId: "game-1" }),
  useNavigate: () => vi.fn(),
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

vi.mock("motion/react", () => ({
  AnimatePresence: ({ children }: { children?: ReactNode }) => children,
  motion: {
    div: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  },
}))

vi.mock("@razzoozle/web/features/theme/store", () => ({
  useThemeStore: () => ({ theme: {} }),
}))

vi.mock("@razzoozle/web/features/game/animation/presets", () => ({
  useReveal: () => ({ tween: () => ({}) }),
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
  Object.assign(document, { documentElement: {} })
  vi.stubGlobal("location", { hash: "" })
  Object.assign(window, { location })
  useManagerStore.getState().reset()
  render(<SatelliteManagerPage />)
})

afterEach(() => {
  cleanup()
  useManagerStore.getState().reset()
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
