import { quizzValidator } from "@razzoozle/common/validators/quizz"
import { describe, expect, it } from "vitest"

import { prepareCsvImport } from "./importQuizzFile"

const HEADER = "question,answer1,answer2,correctIndex,timeLimit,type"

describe("prepareCsvImport", () => {
  it("builds a quiz the shared validator accepts", () => {
    const preview = prepareCsvImport("Mathe", `${HEADER}\n"What, is 2+2?",3,4,1,,`)

    expect(preview.errors).toEqual([])
    expect(preview.quizz?.questions[0]).toMatchObject({
      question: "What, is 2+2?",
      solutions: [1],
      time: 30,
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
      { line: 3, message: "manager:quizz.csv.invalidField", field: "timeLimit" },
      { line: 5, message: "manager:quizz.csv.invalidField", field: "type" },
      { line: 6, message: "errors:quizz.solutionsMin2", field: "solutions" },
    ])
  })

  it("offers nothing to import when no row is valid", () => {
    expect(prepareCsvImport("Leer", "").quizz).toBeNull()
  })
})
