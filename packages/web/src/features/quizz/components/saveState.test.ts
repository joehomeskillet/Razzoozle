import { describe, expect, it } from "vitest"
import { saveState } from "./saveState"

type Input = Parameters<typeof saveState>[0]

const clean: Input = { dirty: false, connected: true, status: "idle", conflict: false, draft: "pending" }
const edited: Input = { ...clean, dirty: true, draft: "stored" }

describe("saveState", () => {
  it.each<[ReturnType<typeof saveState>, Input]>([
    ["saved", clean],
    ["draft", edited],
    ["saving", { ...edited, status: "saving" }],
    ["unconfirmed", { ...edited, status: "unconfirmed" }],
    ["reconciling", { ...edited, status: "reconciling" }],
    ["offline", { ...edited, connected: false }],
    ["conflict", { ...edited, conflict: true }],
    ["draftFailed", { ...edited, draft: "failed" }],
  ])("reports %s", (state, input) => {
    expect(saveState(input)).toBe(state)
  })

  it("lets the more urgent state win", () => {
    const all: Input = { dirty: true, connected: false, status: "saving", conflict: true, draft: "failed" }
    expect(saveState(all)).toBe("saving")
    expect(saveState({ ...all, status: "reconciling" })).toBe("reconciling")
    expect(saveState({ ...all, status: "unconfirmed" })).toBe("unconfirmed")
    expect(saveState({ ...all, status: "idle" })).toBe("conflict")
    expect(saveState({ ...all, status: "idle", conflict: false })).toBe("draftFailed")
    expect(saveState({ ...all, status: "idle", conflict: false, draft: "stored" })).toBe("offline")
    expect(saveState({ ...all, status: "idle", conflict: false, draft: "stored", connected: true })).toBe("draft")
  })

  it("keeps a saved quiz saved without a connection or a draft", () => {
    expect(saveState({ ...clean, connected: false, draft: "failed" })).toBe("saved")
  })

  it("reports an unsaved edit before the browser writes", () => {
    expect(saveState({ ...edited, draft: "pending" })).toBe("unsaved")
  })
})
