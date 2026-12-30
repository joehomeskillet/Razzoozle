import { EVENTS } from "@razzoozle/common/constants"
import { STATUS } from "@razzoozle/common/types/game/status"
import {
  cleanup, fire, perform, render, setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { useLowLatencyStore } from "../../stores/lowLatency"
import { useQuestionStore } from "../../stores/question"
import { usePhoneGame } from "../phoneGame"
import { useAnswerClock } from "../useAnswerClock"

vi.mock("../../contexts/socket-context", async () =>
  (await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")).socketContextMock,
)

const data = { question: "One?", time: 20, totalPlayer: 5 }
const anchored = { ...data, questionStartAtServerMs: 1000, serverNowMs: 13_500, answerDeadlineAtServerMs: 21_000 }
const reveal = (message = "game:reveal.noAnswer") => fire(EVENTS.GAME.STATUS, {
  name: STATUS.SHOW_RESULT, data: { message },
})
let clock: ReturnType<typeof useAnswerClock>

function Probe({ receivedAt, ...props }: Parameters<typeof useAnswerClock>[0] & { receivedAt?: number }) {
  clock = useAnswerClock(props, receivedAt)
  return null
}

beforeEach(() => {
  vi.useFakeTimers()
  setupDom()
  useQuestionStore.getState().setQuestionStates({ current: 3, total: 4 })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  usePhoneGame.getState().reset()
  useLowLatencyStore.getState().reset()
  useQuestionStore.getState().setQuestionStates(null)
})

it("clock_without_limit_is_null", () => {
  render(<Probe {...data} time={3600} timeLimit={false} />)
  fire(EVENTS.GAME.COOLDOWN, 0)
  expect(clock).toBeNull()
  expect(usePhoneGame.getState().ranOut).toBeNull()
  render(<Probe {...data} time={3600} />)
  expect(clock).toMatchObject({ seconds: 3600, total: 3600 })
})

it("clock_sets_ran_out_at_zero", () => {
  render(<Probe {...data} />)
  fire(EVENTS.GAME.COOLDOWN, 1)
  expect(clock?.seconds).toBe(1)
  expect(usePhoneGame.getState().ranOut).toBeNull()
  fire(EVENTS.GAME.COOLDOWN, 0)
  expect(clock?.seconds).toBe(0)
  expect(usePhoneGame.getState().ranOut).toBe(3)
  render(<Probe {...anchored} />)
  expect(usePhoneGame.getState().ranOut).toBeNull()
})

it("retains the original deadline when a legacy timestamp is reused for confidence", () => {
  const receivedAt = 1_800_000_000_000
  vi.setSystemTime(receivedAt + 8_000)
  const deadline = receivedAt + 20_000
  render(<Probe {...data} time={deadline / 1000} receivedAt={receivedAt} />)
  expect(clock).toEqual({ seconds: 12, total: 20, endsAt: deadline })
})

it("marks a missed answer when the result beats the local zero", () => {
  render(<Probe {...data} />)
  fire(EVENTS.GAME.COOLDOWN, 1)
  expect(clock?.seconds).toBe(1)
  reveal()
  expect(usePhoneGame.getState().ranOut).toBe(3)
})

it("checks the synced deadline even when the timer has not updated", () => {
  useLowLatencyStore.getState().setOffset(20_900 - performance.now(), 1)
  render(<Probe {...anchored} serverSeq={1} />)
  expect(clock?.seconds).toBe(1)
  reveal()
  expect(usePhoneGame.getState().ranOut).toBeNull()
  // The server clock advances while the UI's next timer callback has not run.
  const now = vi.spyOn(performance, "now").mockReturnValue(performance.now() + 150)
  try {
    reveal()
    expect(usePhoneGame.getState().ranOut).toBe(3)
  } finally {
    now.mockRestore()
  }
})

it("does not mark an early reveal, an untimed question or an answered result", () => {
  render(<Probe {...data} />)
  reveal()
  expect(usePhoneGame.getState().ranOut).toBeNull()
  render(<Probe {...data} timeLimit={false} />)
  reveal()
  expect(usePhoneGame.getState().ranOut).toBeNull()
  render(<Probe {...data} />)
  fire(EVENTS.GAME.COOLDOWN, 1)
  reveal("game:wrong")
  expect(usePhoneGame.getState().ranOut).toBeNull()
  perform(() => usePhoneGame.setState({ own: { question: 3, data, value: 0 } }))
  reveal()
  expect(usePhoneGame.getState().ranOut).toBeNull()
})

it("clock_uses_server_anchor_and_follows_an_extension", () => {
  render(<Probe {...anchored} />)
  expect(clock).toEqual({ seconds: 8, total: 20, endsAt: Date.now() + 7500 })
  render(<Probe {...anchored} answerDeadlineAtServerMs={31_000} />)
  expect(clock).toEqual({ seconds: 18, total: 30, endsAt: Date.now() + 17_500 })
  perform(() => vi.advanceTimersByTime(500))
  expect(clock?.seconds).toBe(17)
  perform(() => vi.advanceTimersByTime(17_000))
  expect(clock?.seconds).toBe(0)
  expect(usePhoneGame.getState().ranOut).toBe(3)
})

it("synced_clock_caps_remaining_time_and_ignores_cooldown", () => {
  vi.advanceTimersByTime(12_000)
  useLowLatencyStore.getState().setOffset(-8_000 - performance.now(), 1)
  render(<Probe {...anchored} serverSeq={1} />)
  expect(clock?.seconds).toBe(20)
  perform(() => useLowLatencyStore.getState().setOffset(15_000 - performance.now(), 1))
  fire(EVENTS.GAME.COOLDOWN, 0)
  expect(clock).toEqual({ seconds: 6, total: 20, endsAt: Date.now() + 6000 })
  expect(usePhoneGame.getState().ranOut).toBeNull()
})
