import { describe, expect, it } from "vitest"
import { nextDefaultSubject, planSeedTitle } from "./index"

const pristine = JSON.stringify({
  subject: "Untitled Quizz",
  themeId: "",
  questions: [
    {
      question: "",
      answers: ["", "", "", ""],
      solutions: [0],
      cooldown: 5,
      time: 20,
    },
  ],
})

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

describe("planSeedTitle", () => {
  it("localizes a pristine English seed and rebases only that snapshot", () => {
    const plan = planSeedTitle(pristine, null, "Unbenanntes Quiz")
    expect(plan.action).toBe("localize")
    if (plan.action !== "localize") return
    const saved = JSON.parse(plan.snapshot) as { subject: string; questions: unknown[] }
    expect(saved.subject).toBe("Unbenanntes Quiz")
    expect(saved.questions).toEqual(JSON.parse(pristine).questions)
  })

  it("seals a draft that already has teacher content instead of marking it saved", () => {
    const dirty = JSON.parse(pristine) as {
      questions: Array<{ question: string }>
    }
    dirty.questions[0].question = "Was ist 2+2?"
    const plan = planSeedTitle(JSON.stringify(dirty), null, "Unbenanntes Quiz")
    expect(plan).toEqual({ action: "seal" })
  })

  it("waits while the translation is not ready", () => {
    expect(planSeedTitle(pristine, null, "defaultTitle")).toEqual({ action: "wait" })
  })
})
