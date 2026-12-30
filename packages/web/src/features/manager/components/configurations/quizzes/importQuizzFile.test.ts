import { quizzValidator } from "@razzoozle/common/validators/quizz"
import { describe, expect, it } from "vitest"

import { prepareCsvImport, prepareJsonImport } from "./importQuizzFile"

const HEADER = "question,answer1,answer2,correctIndex,timeLimit,type"

it("rejects unknown slider precision in a JSON import", () => {
  const preview = prepareJsonImport("Quiz", JSON.stringify({
    questions: [{
      question: "Guess", type: "slider", min: 0, max: 100, correct: 26, step: 1,
      cooldown: 5, time: 20, precision: "medium",
    }],
  }))

  expect(preview.quizz).toBeNull()
  expect(preview.errors).toEqual([
    { line: 1, message: "errors:quizz.invalidPayload", field: "questions" },
  ])
})

describe("prepareCsvImport", () => {
  it("builds a quiz the shared validator accepts", () => {
    const preview = prepareCsvImport("Mathe", `${HEADER}\n"What, is 2+2?",3,4,1,,`)

    expect(preview.errors).toEqual([])
    expect(preview.quizz?.questions[0]).toMatchObject({
      question: "What, is 2+2?",
      solutions: [1],
      time: 20,
    })
    expect(quizzValidator.safeParse(preview.quizz).success).toBe(true)
  })

  it("reports what the validators reject with line and column, and keeps the rest", () => {
    const preview = prepareCsvImport(
      "Geo",
      [
        HEADER,
        "Hauptstadt?,Bern,Basel,0,20,choice",
        "Zu lang?,Ja,Nein,0,500,choice",
        "",
        "Typ?,Ja,Nein,0,20,quatsch",
        "Mehrere?,Ja,Nein,0,20,multiple-select",
      ].join("\r\n"),
    )

    expect(preview.quizz?.questions).toHaveLength(1)
    expect(preview.errors).toEqual([
      { line: 3, message: "errors:quizz.timeRange", field: "timeLimit" },
      { line: 5, message: "errors:quizz.invalidQuestionType", field: "type" },
      { line: 6, message: "errors:quizz.solutionsMin2", field: "solutions" },
    ])
  })

  it("offers nothing to import when no row is valid", () => {
    expect(prepareCsvImport("Leer", "").quizz).toBeNull()
  })
})
