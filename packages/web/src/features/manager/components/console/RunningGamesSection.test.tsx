import { EVENTS } from "@razzoozle/common/constants"
import {
  io,
  mount,
  reply,
  resetHarness,
  sent,
  setConnected,
  toast,
} from "@razzoozle/web/features/manager/components/configurations/testHarness"
import { act } from "react"
import { afterEach, expect, it, vi } from "vitest"

const ui = vi.hoisted(() => ({
  end: undefined as undefined | (() => void),
  labelled: [] as string[],
  confirm: undefined as undefined | (() => void),
  empty: vi.fn(),
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () =>
  (await import("@razzoozle/web/features/manager/components/configurations/testHarness")).socketContext,
)
vi.mock("react-i18next", async () =>
  (await import("@razzoozle/web/features/manager/components/configurations/testHarness")).i18n,
)
vi.mock("react-hot-toast", async () => ({
  default: (await import("@razzoozle/web/features/manager/components/configurations/testHarness")).toast,
}))
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => vi.fn() }))
vi.mock("@razzoozle/web/features/manager/contexts/select-console-tab", () => ({
  useSelectConsoleTab: () => vi.fn(),
}))
vi.mock("@razzoozle/web/features/manager/contexts/active-console-tab", () => ({
  useActiveConsoleTab: () => "running",
}))
vi.mock("@razzoozle/web/components/manager/PageHeader", () => ({ default: () => null }))
vi.mock("@razzoozle/web/components/AlertDialog", () => ({
  default: ({ onConfirm }: { onConfirm: () => void }) => {
    ui.confirm = onConfirm

    return null
  },
}))
vi.mock("@razzoozle/web/features/manager/components/console", () => ({
  EmptyState: () => { ui.empty(); return null },
  ListRow: ({ actions }: { actions: { key: string; showLabel?: boolean; onClick: () => void }[] }) => {
    ui.labelled = actions.filter(({ showLabel }) => showLabel).map(({ key }) => key)
    ui.end = actions.find(({ key }) => key === "end")?.onClick

    return null
  },
}))

import RunningGamesSection from "./RunningGamesSection"

afterEach(resetHarness)

const endGame = async () => {
  await act(async () => ui.end?.())
  await act(async () => ui.confirm?.())
}

it("requests the running games once and shows empty only after a reply", async () => {
  ui.empty.mockClear()
  const container = await mount(<RunningGamesSection />)
  expect(sent(EVENTS.MANAGER.LIST_GAMES)).toHaveLength(1)
  expect(ui.empty).not.toHaveBeenCalled()
  expect(container.children).toContainEqual(expect.objectContaining({
    children: expect.arrayContaining([expect.objectContaining({ tagName: "P", textContent: "common:loading" })]),
  }))
  await reply(EVENTS.MANAGER.GAMES_DATA, [])
  expect(ui.empty).toHaveBeenCalledOnce()
})

it("names the way back into the game, not the end action", async () => {
  await mount(<RunningGamesSection />)
  await reply(EVENTS.MANAGER.GAMES_DATA, [{ gameId: "game-a", subject: "Quiz", inviteCode: "1" }])
  expect(ui.labelled).toEqual(["takeover"])
})

it("says a game has ended only once the server has confirmed it", async () => {
  await mount(<RunningGamesSection />)
  await reply(EVENTS.MANAGER.GAMES_DATA, [{ gameId: "game-a", subject: "Quiz", inviteCode: "1" }])

  await setConnected(false)
  await endGame()
  expect(sent(EVENTS.MANAGER.END_GAME)).toEqual([])
  expect(toast.error).toHaveBeenLastCalledWith("errors:connection.offline", expect.anything())

  await setConnected(true)
  await endGame()
  expect(sent(EVENTS.MANAGER.END_GAME)).toEqual([{ gameId: "game-a" }])
  expect(toast.success).not.toHaveBeenCalled()

  const answer = io.emit.mock.calls.find(([event]) => event === EVENTS.MANAGER.END_GAME)?.[2]
  await act(async () => answer(null, true))
  expect(toast.success).toHaveBeenCalledExactlyOnceWith("manager:runningGames.ended")
})
