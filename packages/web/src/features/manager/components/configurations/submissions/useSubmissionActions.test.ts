import { EVENTS } from "@razzoozle/common/constants"
import type { SubmissionDecisionAck } from "@razzoozle/common/types/submission"
import { act } from "react"
import { afterEach, expect, it, vi } from "vitest"
import { acknowledge, mountHook, reply, resetHarness, sent, setConnected } from "../testHarness"
import { useSubmissionActions } from "./useSubmissionActions"

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () =>
  (await import("../testHarness")).socketContext,
)

const manager = EVENTS.MANAGER
const payload = { id: "proposal", version: 4 }
afterEach(resetHarness)

it.each([
  ["edit", manager.EDIT_SUBMISSION],
  ["approve", manager.APPROVE_SUBMISSION],
  ["reject", manager.REJECT_SUBMISSION],
  ["reopen", manager.REOPEN_SUBMISSION],
  ["remove", manager.DELETE_SUBMISSION],
] as const)("%s resolves only its own versioned acknowledgement", async (action, event) => {
  const actions = await mountHook(useSubmissionActions)
  const settled = vi.fn()
  await act(async () => {
    void actions()[action](payload).then(settled)
  })
  expect(actions().busy).toBe(true)
  expect(sent(event)).toEqual([payload])
  await reply(manager.CONFIG, { submissions: [{ ...payload, version: 99 }] })
  await reply(manager.SUBMISSION_ERROR, "errors:submission.saveFailed")
  expect(settled).not.toHaveBeenCalled()
  await acknowledge(event, { ok: true, version: 5 })
  expect(settled).toHaveBeenCalledExactlyOnceWith({ ok: true, version: 5 })
  expect(actions().busy).toBe(false)
})

it("refuses an offline write without emitting", async () => {
  const actions = await mountHook(useSubmissionActions)
  await setConnected(false)
  let result: SubmissionDecisionAck | undefined
  await act(async () => {
    result = await actions().remove(payload)
  })
  expect(result).toEqual({ error: "errors:connection.offline" })
  expect(sent(manager.DELETE_SUBMISSION)).toEqual([])
})
