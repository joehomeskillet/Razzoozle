import { describe, expect, it } from "vitest"
import { nextDefaultSubject } from "./index"

describe("nextDefaultSubject", () => {
  it("localizes only an unsaved quiz that still has the English seed", () => {
    expect(nextDefaultSubject("Untitled Quizz", null, "Unbenanntes Quiz")).toBe(
      "Unbenanntes Quiz",
    )
  })

  it("leaves a saved quiz and a teacher-written title alone", () => {
    expect(nextDefaultSubject("Untitled Quizz", "quiz-1", "Quiz sans titre")).toBeNull()
    expect(nextDefaultSubject("Tiere", null, "Untitled quiz")).toBeNull()
    expect(nextDefaultSubject("Untitled Quizz", null, "defaultTitle")).toBeNull()
    expect(nextDefaultSubject("Untitled Quizz", null, "Untitled Quizz")).toBeNull()
  })
})
