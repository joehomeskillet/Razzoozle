import { describe, expect, it } from "vitest"
import { dropEmptyAnswers } from "./dropEmptyAnswers"

describe("dropEmptyAnswers", () => {
  it("keeps one filled micro-lesson line and drops the blank", () => {
    expect(
      dropEmptyAnswers({
        type: "micro-lesson",
        answers: ["Ein Satz", ""],
        solutions: [],
      }),
    ).toEqual({
      type: "micro-lesson",
      answers: ["Ein Satz"],
      solutions: [],
    })
  })

  it("leaves a choice with one real answer unchanged", () => {
    const question = { type: "choice", answers: ["Nur eine", ""], solutions: [0] }
    expect(dropEmptyAnswers(question)).toBe(question)
  })
})
