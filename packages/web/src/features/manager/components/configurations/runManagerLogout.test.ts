import { describe, expect, it, vi } from "vitest"

import { runManagerLogout } from "./runManagerLogout"

describe("runManagerLogout", () => {
  it("emits logout, clears the session, disconnects, then leaves the console", () => {
    const order: string[] = []
    const track = (name: string) => () => {
      order.push(name)
    }

    runManagerLogout({
      emitLogout: track("emit"),
      clearSession: track("clear"),
      disconnect: track("disconnect"),
      goToLogin: track("navigate"),
    })

    expect(order).toEqual(["emit", "clear", "disconnect", "navigate"])
  })
})
