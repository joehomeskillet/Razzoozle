import { describe, expect, it } from "vitest"
import { prepareCatalogQuestion } from "./utils"

describe("prepareCatalogQuestion", () => {
  it("drops a blank micro-lesson line and fields of other types", () => {
    const { question, error } = prepareCatalogQuestion({
      id: "abc",
      type: "micro-lesson",
      question: "Lektion",
      answers: ["Ein Satz", ""],
      solutions: [0],
      chunks: ["", ""],
      cooldown: 5,
      time: 20,
    })
    expect(error).toBeUndefined()
    expect(question?.answers).toEqual(["Ein Satz"])
    expect(question).not.toHaveProperty("id")
    expect(question).not.toHaveProperty("chunks")
  })
})
