import { describe, expect, it } from "vitest"
import { planVokabelReplacement } from "./QuestionEditorVokabel"

describe("planVokabelReplacement", () => {
  it("replaces the list id with complete type-answer questions", () => {
    const plan = planVokabelReplacement(
      "list-1",
      [
        { word: " Hund ", translation: "chien" },
        { word: "", translation: "chat" },
        { word: "Katze", translation: "chat" },
      ],
      "word-to-translation",
      { cooldown: 7, time: 30 },
    )

    expect(plan?.id).toBe("list-1")
    expect(plan?.questions).toEqual([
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
    expect(plan?.questions[0]).not.toHaveProperty("answers")
  })

  it.each(["bonus", "practice"] as const)("keeps the %s flag of the list", (flag) => {
    const plan = planVokabelReplacement(
      "list-1",
      [{ word: "Hund", translation: "chien" }, { word: "Katze", translation: "chat" }],
      "word-to-translation",
      { cooldown: 7, time: 30, [flag]: true },
    )

    expect(plan?.questions.map((question) => question[flag])).toEqual([true, true])
  })

  it("returns null when no pair is complete", () => {
    expect(
      planVokabelReplacement("list-1", [{ word: "Hund", translation: " " }], "translation-to-word", {
        cooldown: 5,
        time: 20,
      }),
    ).toBeNull()
  })
})
