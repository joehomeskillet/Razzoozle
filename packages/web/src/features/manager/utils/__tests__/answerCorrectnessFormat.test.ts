import type { PlayerAnswerRecord, QuestionResult } from "@razzoozle/common/types/game"
import { gameValueFormat } from "@razzoozle/web/features/game/utils/score"
import { formatResultAnswer, formatResultSolution } from "@razzoozle/web/features/manager/utils/answerCorrectness"
import type { TFunction } from "i18next"
import { expect, it } from "vitest"

const t = ((key: string) => key) as unknown as TFunction
const slider = { type: "slider", unit: "kg" } as QuestionResult
const math = { type: "mathematik", correct: 420000 } as QuestionResult
const answer = (part: Partial<PlayerAnswerRecord>) => ({ playerName: "Ada", answerId: null, ...part }) as PlayerAnswerRecord

it("writes numbers for the screen and leaves them raw for the file", () => {
  const de = gameValueFormat("de")
  const guess = answer({ answerId: 1.5 })
  const typed = answer({ answerText: "120000" })

  expect(formatResultAnswer(slider, guess, t, false, de)).toBe("1,5 kg")
  expect(formatResultAnswer(math, typed, t, false, de)).toBe("120’000")
  expect(formatResultSolution(math, de)).toBe("420’000")
  // The CSV export passes no format: its cells stay machine readable.
  expect(formatResultAnswer(slider, guess, t, false)).toBe("1.5 kg")
  expect(formatResultAnswer(math, typed, t, false)).toBe("120000")
  // A comma typed by the child is already written the German way.
  expect(formatResultAnswer(math, answer({ answerText: "2,5" }), t, false, de)).toBe("2,5")
})
