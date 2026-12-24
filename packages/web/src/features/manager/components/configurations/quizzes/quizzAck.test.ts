import { describe, expect, it } from "vitest"

import {
  ackDeleteError,
  ackDeleteSuccess,
  ackDeleteTimeout,
  ackDuplicate,
  beginDeletes,
} from "./quizzAck"

describe("quiz delete and duplicate acks", () => {
  it("does not treat a delete as done until every id is confirmed", () => {
    const started = beginDeletes(["a", "b"])
    const first = ackDeleteSuccess(started, "a")

    expect(first.done).toBe(false)
    expect(first.ledger.ok).toBe(1)

    const second = ackDeleteError(first.ledger, "errors:quizz.notFound")

    expect(second.done).toBe(true)
    expect(second.ledger.ok).toBe(1)
    expect(second.ledger.failed).toBe(1)
    expect(second.ledger.lastError).toBe("errors:quizz.notFound")
  })

  it("counts a missing ack as a failure", () => {
    const settled = ackDeleteTimeout(beginDeletes(["a", "b", "c"]))

    expect(settled.pending).toHaveLength(0)
    expect(settled.failed).toBe(3)
    expect(settled.ok).toBe(0)
  })

  it("ignores a duplicate ack for a different source", () => {
    expect(
      ackDuplicate("quiz-a", { type: "success", sourceId: "quiz-b" }),
    ).toBe("ignore")
    expect(
      ackDuplicate("quiz-a", { type: "success", sourceId: "quiz-a" }),
    ).toBe("ok")
    expect(ackDuplicate("quiz-a", { type: "error" })).toBe("fail")
    expect(ackDuplicate(null, { type: "timeout" })).toBe("ignore")
  })
})
