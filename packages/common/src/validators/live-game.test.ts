import { describe, expect, it } from "vitest"
import {
  liveStatusFieldsValidators as fields,
  playerTeamStandingValidator,
  selectedModeOptionsValidator,
} from "./live-game"

describe("selectedModeOptionsValidator", () => {
  it("keeps the options optional and preserves explicit false and team counts", () => {
    expect(selectedModeOptionsValidator.parse({})).toEqual({})
    expect(selectedModeOptionsValidator.parse({ leaderboard: "all", timeLimit: false, teamCount: 2 }))
      .toEqual({ leaderboard: "all", timeLimit: false, teamCount: 2 })
    expect(selectedModeOptionsValidator.parse({ leaderboard: "top5", timeLimit: true, teamCount: 3 }))
      .toEqual({ leaderboard: "top5", timeLimit: true, teamCount: 3 })
    expect(selectedModeOptionsValidator.parse({ teamCount: 4 })).toEqual({ teamCount: 4 })
  })

  it.each([{ teamCount: 1 }, { teamCount: 5 }, { teamCount: "3" }, { leaderboard: "top3" }, { timeLimit: "false" }])(
    "rejects %j",
    (options) => expect(selectedModeOptionsValidator.safeParse(options).success).toBe(false),
  )
})

it("w0_old_and_new_phone_pass_same_round", () => {
  const start = { subject: "wintertiere", time: 3 }
  const question = { question: "Q", cooldown: 5 }
  const result = { correct: false, message: "game:wrong", points: 0, myPoints: 0, rank: 2, aheadOfMe: "Ada" }
  const finished = { subject: start.subject, top: [], rank: 2, endScreen: "private" }
  for (const [schema, old, extra] of [
    [fields.SHOW_START, start, { questionCount: 0 }],
    [fields.SHOW_QUESTION, question, { bonus: true, practice: false }],
    [fields.SHOW_RESULT, result, { correctIndices: [], responses: [0, 1, 0] }],
    [fields.FINISHED, finished, { playerCount: 0, quizId: "wintertiere", studyAllowed: false }],
  ] as const) {
    expect(schema.parse(old)).toEqual(old)
    expect(schema.parse({ ...old, ...extra })).toEqual({ ...old, ...extra })
  }
  expect(fields.SHOW_START.safeParse({ questionCount: -1 }).success).toBe(false)
  expect(fields.SHOW_QUESTION.safeParse({ practice: 1 }).success).toBe(false)
  expect(fields.SHOW_RESULT.safeParse({ correctIndices: [-1] }).success).toBe(false)
  expect(fields.SHOW_RESULT.safeParse({ responses: [0.5] }).success).toBe(false)
  expect(fields.FINISHED.safeParse({ studyAllowed: "true" }).success).toBe(false)
})

it("w0_team_standing_is_personal", () => {
  const leader = { rank: 1, points: 800 }
  expect(playerTeamStandingValidator.parse(leader)).toEqual(leader)
  for (const teamAhead of ["red", "blue", "green", "yellow"]) {
    expect(playerTeamStandingValidator.parse({ rank: 2, points: 0, teamAhead }).teamAhead).toBe(teamAhead)
  }
  for (const invalid of [{ rank: 0 }, { rank: 1.5 }, { teamAhead: "pink" }, { points: null }]) {
    expect(playerTeamStandingValidator.safeParse({ ...leader, ...invalid }).success).toBe(false)
  }
})
