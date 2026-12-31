// The waiting room while the host balances the teams: real page, real board and
// real player store; the server is a fake socket.
import { EVENTS } from "@razzoozle/common/constants"
import { STATUS } from "@razzoozle/common/types/game/status"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import {
  cleanup,
  find,
  fire,
  render,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import enGame from "@razzoozle/web/locales/en/game.json"
import { createInstance } from "i18next"
import { act } from "react"
import { afterEach, expect, it, vi } from "vitest"

const i18n = createInstance()
void i18n.init({
  lng: "en",
  initAsync: false,
  resources: { en: { game: enGame } },
})

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: i18n.t }),
}))
vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => {
  const { socketContextMock } = await import(
    "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
  )
  const context = socketContextMock.useSocket()
  Object.assign(context.socket, { id: "ada" })

  return {
    ...socketContextMock,
    useSocket: () => context,
    useClockSync: () => undefined,
    socketClient: context.socket,
  }
})
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  useNavigate: () => vi.fn(),
  useParams: () => ({ gameId: "game-a" }),
  useBlocker: () => ({ status: "idle" }),
  useRouterState: ({ select }: { select: (_state: object) => unknown }) => select({ location: { pathname: "/party/game-a" } }),
}))
vi.mock("@razzoozle/web/features/game/components/PluginRenderSlot", () => ({
  default: () => null,
}))
vi.mock("@razzoozle/web/features/game/components/join/AvatarPicker", () => ({
  default: () => null,
}))

import { Route } from "../$gameId"

const PlayerGamePage = Route.options.component!

const liveRegion = () =>
  String(find((p) => p["aria-live"] === "polite" && p.className === "sr-only").children)

afterEach(async () => {
  // The large words fit again once the fonts are ready: let React finish before the DOM goes.
  await act(async () => { await new Promise((resolve) => setTimeout(resolve)) })
  cleanup()
  usePlayerStore.getState().reset()
})

it("announces a rebalanced team in the waiting-room live region", async () => {
  setupDom()
  vi.stubGlobal("localStorage", {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
  })
  // The boards measure their large words. The DOM shim has no layout.
  vi.stubGlobal("getComputedStyle", () => ({ width: "300", fontSize: "16", paddingLeft: "0", paddingRight: "0" }))
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} })
  Object.assign(document, { fonts: { ready: Promise.resolve() } })
  usePlayerStore.getState().setPlayer({ username: "Ada" })
  render(<PlayerGamePage />)

  fire(EVENTS.GAME.STATUS, {
    name: STATUS.WAIT,
    data: {
      text: "game:waitingForPlayers",
      teamMode: false,
      teamAssignment: "auto",
      teamId: "red",
    },
  })
  expect(liveRegion()).toContain("You are on Team Fox")

  fire(EVENTS.PLAYER.UPDATE_LEADERBOARD, {
    leaderboard: [
      { id: "ada", username: "Ada", connected: true, points: 0, streak: 0, teamId: "blue" },
    ],
  })
  expect(liveRegion()).toContain("You are on Team Eagle")
  expect(liveRegion()).not.toContain("You are on Team Fox")

  // Let the board finish measuring before cleanup removes the DOM shim.
  await act(async () => { await document.fonts.ready })
})
