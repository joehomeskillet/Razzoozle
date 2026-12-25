import { submissionFormValidator } from "@razzoozle/common/validators/submission"
import { describe, expect, it } from "vitest"

import {
  prepareSubmission,
  SUBMISSION_ACK_MS,
  submitStillAwaiting,
} from "./submitAttempt"

const question = {
  question: "What is 2+2?",
  type: "choice",
  answers: ["3", "4"],
  solutions: [1],
  cooldown: 5,
  time: 20,
}

const safeId = /^[A-Za-z0-9_-]{1,100}$/

describe("prepareSubmission", () => {
  it("reuses the id when the same form is sent again and mints a new one when the category changes", () => {
    const first = prepareSubmission({
      submittedBy: "Anna",
      question,
      category: "science",
      previous: null,
    })
    expect(first.ok).toBe(true)
    if (!first.ok) return

    const retry = prepareSubmission({
      submittedBy: "Anna",
      question,
      category: "science",
      previous: first.attempt,
    })
    expect(retry.ok).toBe(true)
    if (!retry.ok) return

    expect(retry.body.id).toBe(first.body.id)
    expect(retry.body.id).toMatch(safeId)
    expect(retry.body.category).toBe("science")

    const corrected = prepareSubmission({
      submittedBy: "Anna",
      question,
      category: "history",
      previous: first.attempt,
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
  })

  it("frees the send button when the socket answer never arrives and retries the same id", () => {
    const first = prepareSubmission({
      submittedBy: "Anna",
      question,
      category: "science",
      previous: null,
    })
    expect(first.ok).toBe(true)
    if (!first.ok) return

    expect(submitStillAwaiting(SUBMISSION_ACK_MS - 1)).toBe(true)
    expect(submitStillAwaiting(SUBMISSION_ACK_MS)).toBe(false)

    const retry = prepareSubmission({
      submittedBy: "Anna",
      question,
      category: "science",
      previous: first.attempt,
    })
    expect(retry.ok).toBe(true)
    if (!retry.ok) return
    expect(retry.body.id).toBe(first.body.id)
  })

  it("does not mint an id for a form the validator rejects", () => {
    const rejected = prepareSubmission({
      submittedBy: "",
      question,
      previous: null,
    })

    expect(rejected.ok).toBe(false)
    if (rejected.ok) return
    expect(rejected.path[0]).toBe("submittedBy")
  })
})
