import { describe, expect, it } from "vitest"

import { withExpectedUpdatedAt } from "./expectedUpdatedAt"

describe("withExpectedUpdatedAt", () => {
  it("omits the token when the server did not send updatedAt", () => {
    expect(withExpectedUpdatedAt({ id: "q1" }, undefined)).toEqual({ id: "q1" })
  })

  it("sends the token the loaded quiz carried", () => {
    expect(withExpectedUpdatedAt({ id: "q1" }, "2026-12-24T10:00:00Z")).toEqual({
      id: "q1",
      expectedUpdatedAt: "2026-12-24T10:00:00Z",
    })
  })
})
