import { afterEach, expect, it } from "vitest"
import { answerState, usePhoneGame } from "../phoneGame"

afterEach(() => usePhoneGame.getState().reset())

it.each([
  [false, false, false, "open"],
  [false, false, true, "pending"],
  [false, true, false, "saved"],
  [false, true, true, "saved"],
  [true, false, false, "skipped"],
  [true, false, true, "pending"],
  [true, true, false, "saved"],
  [true, true, true, "saved"],
] as const)("answer_state_table %s %s %s", (alreadyAnswered, answerSaved, pending, expected) => {
  expect(answerState({ alreadyAnswered, answerSaved, pending })).toBe(expected)
})

it("answered_is_absolute", () => {
  const game = usePhoneGame.getState()
  game.setAnswered(1, 2)
  game.setAnswered(1, 7)
  expect(usePhoneGame.getState().answered).toEqual({ question: 1, count: 7 })
  game.setAnswered(2)
  expect(usePhoneGame.getState().answered).toBeNull()
  game.setAnswered(2, 0)
  expect(usePhoneGame.getState().answered).toEqual({ question: 2, count: 0 })
  game.setAnswered(2) // Reconnect into WAIT without a count
  expect(usePhoneGame.getState().answered).toBeNull()
})

it("reset_forgets_the_previous_game_and_locks_until_sync", () => {
  usePhoneGame.setState({
    synced: true, answered: { question: 1, count: 2 },
    own: { question: 1, data: { question: "One?" }, value: 0 },
    ranOut: 2, late: 3, previousRank: 4, playerCount: 5, seenTrophies: ["first"],
  })
  usePhoneGame.getState().reset()
  expect(usePhoneGame.getState()).toMatchObject({
    synced: false, answered: null, own: null, ranOut: null, late: null,
    previousRank: null, playerCount: null, seenTrophies: [],
  })
})
