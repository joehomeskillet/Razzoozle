import { describe, expect, it } from "vitest"

import { settleConfigToggle } from "./configToggleAck"

describe("settleConfigToggle", () => {
  const pending = { next: true, previous: false }

  it("waits until the config echo matches the value that was sent", () => {
    expect(
      settleConfigToggle(pending, { type: "config", value: false }),
    ).toBe("wait")
    expect(
      settleConfigToggle(pending, { type: "config", value: true }),
    ).toBe("saved")
  })

  it("reverts on an error or when the echo never arrives", () => {
    expect(settleConfigToggle(pending, { type: "error" })).toBe("revert")
    expect(settleConfigToggle(pending, { type: "timeout" })).toBe("revert")
    expect(settleConfigToggle(null, { type: "error" })).toBe("wait")
  })
})
