import { describe, expect, it } from "vitest"
import { formatDate, parseTags, prepareCatalogQuestion } from "./utils"

it("formats catalog dates and times in the selected language", () => {
  const localDate = "2026-12-26T17:30:00"
  expect(formatDate(localDate, "en-US")).toBe("Dec 26, 2026 - 05:30 PM")
  expect(formatDate(localDate, "fr")).toBe("26 déc. 2026 - 17:30")
})

it("keeps the first occurrence of each trimmed, case-sensitive tag", () => {
  expect(parseTags(" Winter, Schnee, Winter ,, winter, Schnee ")).toEqual([
    "Winter", "Schnee", "winter",
  ])
})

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
