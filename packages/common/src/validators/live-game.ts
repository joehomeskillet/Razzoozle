import { z } from "zod"
import { TEAMS } from "../constants"

export const joinBlockedValidator = z.enum(["full", "locked"])

export const selectedModeOptionsValidator = z.object({
  leaderboard: z.enum(["top5", "all"]).optional(),
  timeLimit: z.boolean().optional(),
  teamCount: z.literal([2, 3, 4]).optional(),
})

export const playerTeamStandingValidator = z.object({
  rank: z.int32().positive(),
  points: z.int32(),
  teamAhead: z.enum(TEAMS).optional(),
})

export const liveStatusFieldsValidators = {
  SHOW_START: z.looseObject({ questionCount: z.uint32().optional() }),
  SHOW_QUESTION: z.looseObject({
    bonus: z.boolean().optional(),
    practice: z.boolean().optional(),
  }),
  SHOW_RESULT: z.looseObject({
    correctIndices: z.array(z.uint32()).optional(),
    responses: z.array(z.uint32()).optional(),
  }),
  FINISHED: z.looseObject({
    playerCount: z.uint32().optional(),
    quizId: z.string().optional(),
    studyAllowed: z.boolean().optional(),
  }),
}
