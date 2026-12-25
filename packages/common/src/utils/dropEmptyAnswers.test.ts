import { describe, expect, it } from "vitest"
import { questionValidator } from "../validators/quizz"
import { dropEmptyAnswers } from "./dropEmptyAnswers"

const base = { question: "Wetter", cooldown: 5, time: 20 }

describe("dropEmptyAnswers", () => {
  it("keeps a micro-lesson with a single filled line valid", () => {
    const question = dropEmptyAnswers({
      ...base,
      type: "micro-lesson",
      answers: ["Eine Lernzeile", ""],
      solutions: [],
    })

    expect(question.answers).toEqual(["Eine Lernzeile"])
    expect(questionValidator.safeParse(question).success).toBe(true)
  })

  it("leaves a choice with a single filled answer for the validator to reject", () => {
    const question = {
      ...base,
      type: "choice",
      answers: ["A", " \t\ufeff"],
      solutions: [0],
    }

    const prepared = dropEmptyAnswers(question)
    expect(prepared).toBe(question)
    expect(questionValidator.safeParse(prepared).error?.issues[0]).toMatchObject({
      message: "errors:quizz.answerEmpty",
      path: ["answers", 1],
    })
  })

  it("drops blank slots and reindexes the solutions", () => {
    const question = dropEmptyAnswers({
      ...base,
      type: "choice",
      answers: ["A", "", "C", " "],
      solutions: [2],
    })

    expect(question.answers).toEqual(["A", "C"])
    expect(question.solutions).toEqual([1])
  })
})
