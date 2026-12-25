import { submissionFormValidator } from "@razzoozle/common/validators/submission"
import { describe, expect, it } from "vitest"

import { prepareSubmission } from "./submitAttempt"

const question = {
  question: "What is 2+2?",
  type: "choice",
  answers: ["3", "4"],
  solutions: [1],
  cooldown: 5,
  time: 20,
}

const safeId = /^[A-Za-z0-9_-]{1,74}$/

describe("prepareSubmission", () => {
  it("mints a new id for each fresh submission and keeps the chosen category", () => {
    const first = prepareSubmission({
      submittedBy: "Anna",
      question,
      category: "science",
    })
    expect(first.ok).toBe(true)
    if (!first.ok) return

    const second = prepareSubmission({
      submittedBy: "Anna",
      question,
      category: "science",
    })
    expect(second.ok).toBe(true)
    if (!second.ok) return

    expect(second.body.id).not.toBe(first.body.id)
    expect(second.body.id).toMatch(safeId)
    expect(second.body.category).toBe("science")

    const corrected = prepareSubmission({
      submittedBy: "Anna",
      question,
      category: "history",
    })
    expect(corrected.ok).toBe(true)
    if (!corrected.ok) return

    expect(corrected.body.id).not.toBe(first.body.id)
    expect(corrected.body.id).toMatch(safeId)
    expect(corrected.body.category).toBe("history")
    expect(
      submissionFormValidator.safeParse({ ...corrected.body }).success,
    ).toBe(true)
    expect(
      submissionFormValidator.safeParse({ ...corrected.body, id: "bad id" })
        .success,
    ).toBe(false)
    expect(
      submissionFormValidator.safeParse({ ...corrected.body, id: "a".repeat(75) })
        .success,
    ).toBe(false)
  })

  it("does not mint an id for a form the validator rejects", () => {
    const rejected = prepareSubmission({
      submittedBy: "",
      question,
    })

    expect(rejected.ok).toBe(false)
    if (rejected.ok) return
    expect(rejected.path[0]).toBe("submittedBy")
  })
})
