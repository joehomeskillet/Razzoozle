import { describe, expect, it } from "vitest"
import { catalogQuestionPayload } from "./CatalogQuestionForm"

describe("catalogQuestionPayload", () => {
  it("drops a blank micro-lesson line before the catalog save", () => {
    const payload = catalogQuestionPayload({
      id: "abc",
      type: "micro-lesson",
      question: "Lektion",
      answers: ["Ein Satz", ""],
      solutions: [0],
      cooldown: 5,
      time: 20,
    })
    expect(payload.answers).toEqual(["Ein Satz"])
    expect(payload).not.toHaveProperty("id")
  })
})
