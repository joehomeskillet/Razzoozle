import { describe, expect, it } from "vitest"

import { quizzValidator } from "@razzoozle/common/validators/quizz"

import { prepareCsvImport } from "./importQuizzFile"

describe("prepareCsvImport", () => {
  it("parses quoted commas and validates the questions with quizzValidator", () => {
    const csv = `question,answer1,answer2,correctIndex
"What, is 2+2?",3,4,1`

    const preview = prepareCsvImport("Mathe", csv)

    expect(preview.errors).toHaveLength(0)
    expect(preview.validCount).toBe(1)
    expect(preview.quizz?.questions[0]?.question).toBe("What, is 2+2?")
    expect(quizzValidator.safeParse(preview.quizz).success).toBe(true)
  })

  it("keeps the original line number for a bad row and still offers the valid ones", () => {
    const csv = `question;answer1;answer2;correctIndex
Hauptstadt?;Bern;Zürich;0

;Ja;Nein;0`

    const preview = prepareCsvImport("Geo", csv)

    expect(preview.validCount).toBe(1)
    expect(preview.errors).toEqual([
      expect.objectContaining({ line: 4, message: "Empty question text" }),
    ])
    expect(preview.quizz?.questions).toHaveLength(1)
  })
})
