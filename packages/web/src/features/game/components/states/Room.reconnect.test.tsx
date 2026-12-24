// A mounted lobby must apply roster snapshots and player totals in the order they
// arrive, also when both land before React runs its effects.
import { EVENTS } from "@razzoozle/common/constants"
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
import Room from "./Room"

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
  useManagerStore.getState().setPlayers(players)

const cards = () =>
  findAll((p) => String(p["data-testid"]).startsWith("roster-card-")).length

describe("Room on an already open projector", () => {
  beforeEach(() => {
    setupDom()
    useManagerStore.getState().reset()
    render(<Room data={{ text: WAITING, inviteCode: "123456" }} />)
  })

  afterEach(() => {
    cleanup()
    useManagerStore.getState().reset()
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
    perform(() => snapshot(player(1), player(2)))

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
