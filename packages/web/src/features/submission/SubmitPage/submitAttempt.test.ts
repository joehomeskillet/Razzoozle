import { submissionFormValidator } from "@razzoozle/common/validators/submission"
import { describe, expect, it } from "vitest"

import { newSubmissionId, prepareSubmission } from "./submitAttempt"

const question = {
  question: "What is 2+2?",
  type: "choice",
  answers: ["3", "4"],
  solutions: [1],
  cooldown: 5,
  time: 20,
}

const safeId = /^[A-Za-z0-9_-]{1,74}$/

it("mints a distinct safe id for a fresh submission", () => {
  const first = newSubmissionId()
  const second = newSubmissionId()
  expect(first).toMatch(safeId)
  expect(second).toMatch(safeId)
  expect(second).not.toBe(first)
})

describe("prepareSubmission", () => {
  it("returns every invalid field", () => {
    const result = prepareSubmission({ submittedBy: "", question: { ...question, question: "", answers: [], solutions: [] } })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.issues.map(issue => issue.path.join("."))).toEqual(expect.arrayContaining([
      "question.question", "question.answers", "question.solutions", "submittedBy",
    ]))
  })

  it("keeps the chosen category and produces a valid submission body", () => {
    const prepared = prepareSubmission({
      submittedBy: "Anna",
      question,
      category: "history",
    })
    expect(prepared.ok).toBe(true)
    if (!prepared.ok) return

    expect(prepared.body.category).toBe("history")
    expect(
      submissionFormValidator.safeParse({ ...prepared.body, id: newSubmissionId() }).success,
    ).toBe(true)
    expect(
      submissionFormValidator.safeParse({ ...prepared.body, id: "bad id" })
        .success,
    ).toBe(false)
    expect(
      submissionFormValidator.safeParse({ ...prepared.body, id: "a".repeat(75) })
        .success,
    ).toBe(false)
  })

  it("reports the invalid field when preparation fails", () => {
    const rejected = prepareSubmission({
      submittedBy: "",
      question,
    })

    expect(rejected.ok).toBe(false)
    if (rejected.ok) return
    expect(rejected.path[0]).toBe("submittedBy")
  })
})
