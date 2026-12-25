// A child joins a Pyramid game without ever reconnecting: the real player route,
// stores and item buttons, fed only with the events the server sends to a
// player socket (no game:experience, that one is for the display).

import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, expect, it, vi } from "vitest"

import { EVENTS } from "@razzoozle/common/constants"
import type { PyramidPlayerStatus } from "@razzoozle/common/types/game/socket"
import { STATUS } from "@razzoozle/common/types/game/status"
import { useItemRegistryStore } from "@razzoozle/web/features/game/items/itemRegistryStore"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { Route } from "@razzoozle/web/pages/party/$gameId"

const PlayerGamePage = Route.options.component!

const { handlers, liveStore } = vi.hoisted(() => ({
  handlers: new Map<string, ((_payload: unknown) => void)[]>(),
  // Zustand renders its initial state in static markup; read the live one.
  liveStore: <S extends { getState: () => unknown }>(store: S) =>
    Object.assign(
      (select?: (_state: unknown) => unknown) =>
        select ? select(store.getState()) : store.getState(),
      store,
    ),
}))

vi.mock("@razzoozle/web/features/game/stores/player", async (original) => ({
  usePlayerStore: liveStore(
    (await original<{ usePlayerStore: typeof usePlayerStore }>()).usePlayerStore,
  ),
}))

vi.mock("@razzoozle/web/features/game/items/itemRegistryStore", async (original) => ({
  useItemRegistryStore: liveStore(
    (await original<{ useItemRegistryStore: typeof useItemRegistryStore }>())
      .useItemRegistryStore,
  ),
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  socketClient: { emit: vi.fn() },
  useSocket: () => ({
    clientId: "client-1",
    isConnected: true,
    socket: { connected: true, emit: vi.fn(), on: vi.fn(), off: vi.fn() },
  }),
  useEvent: (event: string, handler: (_payload: unknown) => void) => {
    handlers.set(event, [...(handlers.get(event) ?? []), handler])
  },
  useClockSync: vi.fn(),
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  useNavigate: () => vi.fn(),
  useParams: () => ({ gameId: "game-a" }),
  useBlocker: () => ({ status: "idle" }),
}))

vi.mock("@razzoozle/web/features/game/components/GameWrapper", () => ({
  default: ({ children }: { children?: React.ReactNode }) => <main>{children}</main>,
}))

vi.mock("@razzoozle/web/features/game/components/PluginRenderSlot", () => ({
  default: () => null,
}))

vi.mock("@razzoozle/web/features/game/utils/constants", async (original) => ({
  ...(await original<object>()),
  GAME_STATE_COMPONENTS: { SELECT_ANSWER: () => <p>answers</p> },
}))

const render = () => {
  handlers.clear()
  return renderToStaticMarkup(<PlayerGamePage />)
}

const receive = (event: string, payload: unknown) => {
  for (const handler of handlers.get(event) ?? []) {
    handler(payload)
  }
}

const status: PyramidPlayerStatus = {
  gameId: "game-a",
  teamId: "blue",
  stepCount: 9,
  rank: 1,
  score: 0,
  step: 0,
  delta: 0,
  answeredCount: 0,
  memberCount: 1,
  itemCounts: { skip: 2, pushDown: 0 },
  targetTeamIds: ["red"],
}

afterEach(() => {
  usePlayerStore.getState().reset()
  useItemRegistryStore.setState({ inventories: new Map() })
})

it("shows usable item buttons at SELECT_ANSWER after a plain join", async () => {
  usePlayerStore.getState().join("game-a")
  render()

  receive(EVENTS.PLAYER.PYRAMID_STATUS, status)
  receive(EVENTS.GAME.STATUS, { name: STATUS.SELECT_ANSWER, data: {} })

  await vi.waitFor(() => {
    const html = render()
    expect(html).toMatch(/pyramid-item-btn-skip"[^>]*data-count="2" data-enabled="true"/)
    expect(html).toMatch(/pyramid-item-btn-push-down"[^>]*data-count="0" data-enabled="false"/)
  })
})

it("notifies nobody when another team's answer leaves the own status unchanged", () => {
  usePlayerStore.getState().join("game-a")
  render()
  receive(EVENTS.PLAYER.PYRAMID_STATUS, status)
  const listener = vi.fn()
  const unsubscribe = usePlayerStore.subscribe(listener)

  receive(EVENTS.PLAYER.PYRAMID_STATUS, structuredClone(status))
  expect(listener).not.toHaveBeenCalled()

  receive(EVENTS.PLAYER.PYRAMID_STATUS, { ...status, targetTeamIds: ["red", "green"] })
  receive(EVENTS.PLAYER.PYRAMID_STATUS, { ...status, itemCounts: { skip: 1, pushDown: 0 } })
  expect(listener).toHaveBeenCalledTimes(2)
  unsubscribe()
})

it("ignores the status of another game", () => {
  usePlayerStore.getState().join("game-a")
  render()

  receive(EVENTS.PLAYER.PYRAMID_STATUS, status)
  receive(EVENTS.PLAYER.PYRAMID_STATUS, { ...status, gameId: "game-b", teamId: "red" })

  expect(usePlayerStore.getState().pyramidPlayerStatus).toEqual(status)
})
