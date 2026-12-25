// The server sends game:flowerBattle:gameCompleted directly after the envelope
// that mounts the lazy garden display, so the winners arrive before it exists.
import { EVENTS } from "@razzoozle/common/constants"
import { ExperienceDisplay } from "@razzoozle/web/features/game/components/display/ExperienceDisplay"
import { useManagerGameSession } from "@razzoozle/web/features/game/hooks/useManagerGameSession"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { mount, reply, resetHarness } from "@razzoozle/web/features/manager/components/configurations/testHarness"
import { act } from "react"
import { afterEach, expect, it, vi } from "vitest"

const garden = vi.hoisted(() => vi.fn())

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () =>
  (await import("@razzoozle/web/features/manager/components/configurations/testHarness")).socketContext)
vi.mock("react-i18next", async () =>
  (await import("@razzoozle/web/features/manager/components/configurations/testHarness")).i18n)
vi.mock("@razzoozle/web/experiences/flower-battle/GardenBattleCanvasHost", () => ({
  GardenBattleCanvasHost: ({ winnerTeamIds }: { winnerTeamIds?: readonly string[] }) => {
    garden(winnerTeamIds)
    return null
  },
}))
vi.mock("@razzoozle/web/experiences/flower-battle/FlowerBattlePresenterHud", () => ({
  FlowerBattlePresenterHud: () => null,
}))

const Screen = () => {
  const { experienceTransition } = useManagerGameSession("game-1")
  return experienceTransition && <ExperienceDisplay data={experienceTransition} />
}

afterEach(async () => {
  await resetHarness()
  useManagerStore.getState().reset()
})

it("shows the winners that arrive before the garden display is mounted", async () => {
  await mount(<Screen />)
  await act(async () => {
    await reply(EVENTS.EXPERIENCE.TRANSITION, { mode: "flowerBattle", phase: "game_complete" })
    await reply(EVENTS.FLOWER_BATTLE.GAME_COMPLETED, { gameId: "game-1", winnerTeamIds: ["blue"] })
    expect(garden).not.toHaveBeenCalled()
  })
  await vi.waitFor(async () => {
    await act(async () => {})
    expect(garden).toHaveBeenLastCalledWith(["blue"])
  }, 15_000)

  // The next game on the same screen starts without the old winners.
  await reply(EVENTS.EXPERIENCE.TRANSITION, { mode: "flowerBattle", phase: "intro" })
  expect(garden).toHaveBeenLastCalledWith(undefined)

  // A display that switched games can still get the end of the previous one.
  await reply(EVENTS.FLOWER_BATTLE.GAME_COMPLETED, { gameId: "game-0", winnerTeamIds: ["red"] })
  expect(garden).toHaveBeenLastCalledWith(undefined)
  await reply(EVENTS.FLOWER_BATTLE.GAME_COMPLETED, { gameId: "game-1", winnerTeamIds: ["green"] })
  expect(garden).toHaveBeenLastCalledWith(["green"])
})
