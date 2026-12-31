import { createInstance } from "i18next"
import { describe, expect, it } from "vitest"
import { catalogAnswers, parseTags, prepareCatalogQuestion } from "./utils"

it("marks solutions by type, including all accepted answers and no poll options", () => {
  const { t } = createInstance()
  const question = { question: "Planet?", answers: ["Mars", "Sonne", "Erde"], solutions: [0, 2], time: 20, cooldown: 5 }
  expect(catalogAnswers({ ...question, type: "multiple-select" }, t).map(a => a.correct)).toEqual([true, false, true])
  expect(catalogAnswers({ ...question, type: "poll" }, t).some(a => a.correct)).toBe(false)
  const slots = [{ options: ["Mars", "Erde"], correctIndex: 1 }]
  const blank = { ...question, type: "fill-blank" as const, slots }
  expect(catalogAnswers(blank, t)).toEqual([{ text: "Erde", correct: true }])
  expect(catalogAnswers({ ...blank, segments: ["Die ", "."] }, t)).toEqual([{ text: "Die Erde.", correct: true }])
  expect(catalogAnswers({ ...question, type: "slider", correct: 7, unit: "km" }, t)).toEqual([{ text: "7 km", correct: true }])
  expect(catalogAnswers({ ...question, type: "type-answer", acceptedAnswers: ["Mars", "Erde"] }, t)).toEqual([
    { text: "Mars", correct: true }, { text: "Erde", correct: true },
  ])
})

it("keeps the first occurrence of each trimmed, case-sensitive tag", () => {
  expect(parseTags(" Winter, Schnee, Winter ,, winter, Schnee ")).toEqual([
    "Winter", "Schnee", "winter",
  ])
})

it.each([
  { segments: ["Die Bundesstadt heisst", "."], text: "Die Bundesstadt heisst Bern." },
  { segments: ["Die Bundesstadt (", ")."], text: "Die Bundesstadt (Bern)." },
  { segments: ["Die Bundesstadt heisst ", " und liegt an der Aare."], text: "Die Bundesstadt heisst Bern und liegt an der Aare." },
])("joins the catalog solution as $text", ({ segments, text }) => {
  const { t } = createInstance()
  expect(catalogAnswers({
    question: "Bundesstadt?", type: "fill-blank", time: 20, cooldown: 5,
    segments, slots: [{ options: ["Zürich", "Bern"], correctIndex: 1 }],
  }, t)).toEqual([{ text, correct: true }])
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
