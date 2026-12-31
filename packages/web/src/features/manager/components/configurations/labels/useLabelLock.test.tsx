import { EVENTS } from "@razzoozle/common/constants"
import { act, useState } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { mountHook, reply, resetHarness, setConnected, toast } from "../testHarness"
import { useLabelLock } from "./useLabelLock"

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => (await import("../testHarness")).socketContext)
vi.mock("react-i18next", async () => (await import("../testHarness")).i18n)
vi.mock("react-hot-toast", async () => ({ default: (await import("../testHarness")).toast }))

const before = [{ id: 1, labelIds: [1, 2] }, { id: 2, labelIds: [1, 2] }]
const answer = { entityType: "class", entityId: "1", labelIds: [2, 3] }

let hook: () => ReturnType<typeof useLabelLock> & { show: (_list: typeof before) => void }
const start = (id: number) => {
  let started: boolean | undefined
  act(() => { started = hook().start(id) })
  return started
}
const show = (list: typeof before) => act(() => hook().show(list))

beforeEach(async () => {
  vi.useFakeTimers()
  hook = await mountHook(() => {
    const [list, setList] = useState(before)
    return { ...useLabelLock("class", list), show: setList }
  })
})
afterEach(resetHarness)

it("waits for the answer and then for the list that shows it", async () => {
  expect(start(1)).toBe(true)
  expect(hook().busy).toBe(true)
  expect([start(1), start(2)]).toEqual([false, false])

  await reply(EVENTS.LABEL.ASSIGNED, { ...answer, entityId: "2" })
  await reply(EVENTS.LABEL.ASSIGNED, { ...answer, entityType: "quizz" })
  await reply(EVENTS.LABEL.ASSIGNED, answer)
  // A list from before the change, for example after another edit.
  show([...before])
  expect(hook().busy).toBe(true)

  // The database returns the labels in any order.
  show([{ id: 1, labelIds: [3, 2] }, before[1]!])
  expect(hook().busy).toBe(false)
  show(before)
  expect(hook().busy).toBe(false)
  expect(start(2)).toBe(true)
  expect(toast.error).not.toHaveBeenCalled()
})

it("does not wait for an entry that left the list", async () => {
  start(1)
  show([before[1]!])
  expect(hook().busy).toBe(true)
  await reply(EVENTS.LABEL.ASSIGNED, answer)
  expect(hook().busy).toBe(false)
})

it("ends with a refusal, a lost connection or no answer in time", async () => {
  start(1)
  await reply(EVENTS.LABEL.ERROR, { message: "errors:label.assignFailed" })
  expect(hook().busy).toBe(false)

  start(1)
  await setConnected(false)
  expect(hook().busy).toBe(false)
  expect(start(1)).toBe(false)
  expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:connection.offline")

  await setConnected(true)
  toast.error.mockClear()
  start(1)
  act(() => { vi.advanceTimersByTime(7999) })
  expect(hook().busy).toBe(true)
  act(() => { vi.advanceTimersByTime(1) })
  expect(hook().busy).toBe(false)
  expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:connection.timeout")
})
