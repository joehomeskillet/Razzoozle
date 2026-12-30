import { EVENTS } from "@razzoozle/common/constants"
import { STATUS } from "@razzoozle/common/types/game/status"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { afterEach, expect, it } from "vitest"

const player = usePlayerStore.getState
afterEach(() => player().reset())

it("w0_old_and_new_phone_pass_same_round", () => {
  expect(EVENTS.GAME.TEAM_STANDING).toBe("game:teamStanding")
  expect(Object.values(STATUS)).not.toContain("TEAM_STANDING")
  player().join("game")
  player().setStatus("SHOW_START", { time: 3, subject: "wintertiere", questionCount: 1 })
  expect(player().status?.data).toMatchObject({ questionCount: 1 })
  player().setStatus("SHOW_QUESTION", { question: "Q", cooldown: 5, bonus: true, practice: false })
  expect(player().status?.data).toMatchObject({ bonus: true, practice: false })
  const result = { correct: false, message: "game:wrong", points: 0, myPoints: 0, rank: 2, aheadOfMe: "Ada" }
  player().setStatus("SHOW_RESULT", result)
  expect(player().status?.data).toEqual(result)
  player().setStatus("SHOW_RESULT", { ...result, correctIndices: [], responses: [0, 1, 0] })
  expect(player().status?.data).toMatchObject({ correctIndices: [], responses: [0, 1, 0] })
  const finished = { subject: "wintertiere", top: [], rank: 2, playerCount: 2, studyAllowed: false }
  player().setStatus("FINISHED", finished)
  expect(player().status?.data).toEqual(finished)
})

it("w0_team_standing_is_personal", () => {
  player().join("game")
  player().setStatus("WAIT", { text: "game:waitingToContinue" })
  const status = player().status
  const standing = { rank: 2, points: 500, teamAhead: "red" } as const
  for (const invalid of [null, { rank: 0 }, { points: 1.2 }, { teamAhead: "pink" }]) {
    player().receiveTeamStanding(invalid && { ...standing, ...invalid })
    expect(player().teamStanding).toBeNull()
  }
  player().receiveTeamStanding(standing)
  expect(player().teamStanding).toEqual(standing)
  expect(player().status).toBe(status)
  for (const clear of [
    () => player().setStatus("SHOW_PREPARED", { questionNumber: 2, totalAnswers: 2 }),
    () => player().setGameId("other"),
    () => player().join("third"),
    () => player().reset(),
  ]) {
    player().receiveTeamStanding(standing)
    expect(player().teamStanding).toEqual(standing)
    clear()
    expect(player().teamStanding).toBeNull()
  }
})
