import { describe, expect, it } from "vitest"
import { planVokabelReplacement } from "./QuestionEditorVokabel"

describe("planVokabelReplacement", () => {
  it("replaces the list id with complete type-answer questions", () => {
    const plan = planVokabelReplacement(
      "list-1",
      [
        { word: " Hund ", translation: "chien" },
        { word: "", translation: " " },
        { word: "Katze", translation: "chat" },
      ],
      "word-to-translation",
      { cooldown: 7, time: 30 },
    )

    expect(plan).toHaveProperty("id", "list-1")
    expect(plan).toHaveProperty("questions", [
      {
        type: "type-answer",
        question: "Hund",
        acceptedAnswers: ["chien"],
        matchMode: "normalized",
        cooldown: 7,
        time: 30,
      },
      {
        type: "type-answer",
        question: "Katze",
        acceptedAnswers: ["chat"],
        matchMode: "normalized",
        cooldown: 7,
        time: 30,
      },
    ])
    expect(plan).not.toHaveProperty("questions.0.answers")
  })

  it.each(["bonus", "practice"] as const)("keeps the %s flag of the list", (flag) => {
    const plan = planVokabelReplacement(
      "list-1",
      [{ word: "Hund", translation: "chien" }, { word: "Katze", translation: "chat" }],
      "word-to-translation",
      { cooldown: 7, time: 30, [flag]: true },
    )

    expect(plan).toMatchObject({ questions: [{ [flag]: true }, { [flag]: true }] })
  })

  it("returns null when all rows are blank", () => {
    expect(
      planVokabelReplacement("list-1", [{ word: "", translation: " " }], "translation-to-word", {
        cooldown: 5,
        time: 20,
      }),
    ).toBeNull()
  })
})
