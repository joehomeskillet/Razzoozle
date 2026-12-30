import { describe, expect, it } from "vitest"
import { parseTags, prepareCatalogQuestion } from "./utils"

it("keeps the first occurrence of each trimmed, case-sensitive tag", () => {
  expect(parseTags(" Winter, Schnee, Winter ,, winter, Schnee ")).toEqual([
    "Winter", "Schnee", "winter",
  ])
})

describe("prepareCatalogQuestion", () => {
  it("returns_the_validation_path_for_the_actual_field", () => {
    expect(prepareCatalogQuestion({
      id: "abc",
      question: "Question",
      answers: ["A", "B"],
      solutions: [0],
      cooldown: 5,
      time: 0,
    })).toMatchObject({ path: ["time"] })
  })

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
