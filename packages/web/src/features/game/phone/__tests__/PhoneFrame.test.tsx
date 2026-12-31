import { EVENTS } from "@razzoozle/common/constants"
import { STATUS, type Status } from "@razzoozle/common/types/game/status"
import {
  cleanup, connection, find, findAll, fire, perform, render, setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { storyOfflineLight } from "@razzoozle/web/features/characters/art/story"
import { createStatus } from "@razzoozle/web/features/game/utils/createStatus"
import { act } from "react"
import toast from "react-hot-toast"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { usePlayerStore } from "../../stores/player"
import { useQuestionStore } from "../../stores/question"
import { LostNotice } from "../ConnectionNotice"
import { usePhoneGame } from "../phoneGame"
import { PhoneFrame } from "../PhoneFrame"
import { PHONE_STATE_COMPONENTS, phoneScene } from "../phoneStates"

const { wakeLock, preload } = vi.hoisted(() => ({ wakeLock: vi.fn(), preload: vi.fn() }))
// A window without room for the landscape, where the drawing has its place.
vi.mock("@razzoozle/web/components/landscapeFit", async (original) => ({
  ...(await original<typeof import("@razzoozle/web/components/landscapeFit")>()),
  useLandscapeHeight: () => 0,
}))
vi.mock("../../hooks/useWakeLock", () => ({ useWakeLock: wakeLock }))
vi.mock("../../hooks/useAudioUnlock", () => ({ useAudioUnlock: () => {} }))
vi.mock("../../utils/firstCorrectSound", () => ({ preloadFirstCorrectSound: preload }))
vi.mock("../../contexts/socket-context", async () =>
  (await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")).socketContextMock,
)
vi.mock("react-i18next", async () => (await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")).i18nMock)
vi.mock("react-hot-toast", () => ({ default: { error: vi.fn() } }))

const show = (statusName?: Status, announcement = "") =>
  render(<PhoneFrame statusName={statusName} announcement={announcement}><LostNotice /></PhoneFrame>)
const html = () => document.documentElement
const statuses = () => findAll((p) => p.role === "status")

beforeEach(() => {
  vi.useFakeTimers()
  setupDom()
  vi.stubGlobal("matchMedia", () => ({ matches: true }))
  usePhoneGame.setState({ synced: true })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  usePhoneGame.getState().reset()
  useQuestionStore.getState().setQuestionStates(null)
})

it("has a view for every status the stage sends to phones", () => {
  expect(Object.keys(PHONE_STATE_COMPONENTS).sort()).toEqual([
    STATUS.SHOW_START, STATUS.SHOW_PREPARED, STATUS.SHOW_QUESTION, STATUS.SELECT_ANSWER, STATUS.SHOW_RESULT,
    STATUS.FINISHED, STATUS.WAIT, STATUS.PAUSED,
  ].sort())
})

it("sets_the_scene_of_the_phone", () => {
  for (const [status, scene] of [
    [STATUS.WAIT, "lobby"], [STATUS.PAUSED, "lobby"], [STATUS.SHOW_QUESTION, "question"], [STATUS.SELECT_ANSWER, "question"],
    [STATUS.SHOW_RESULT, "reveal"], [STATUS.FINISHED, "podium"], [undefined, "work"],
  ] as const) {
    show(status)
    expect(phoneScene(status)).toBe(scene)
    expect(html().getAttribute("data-scene")).toBe(scene)
    expect(html().getAttribute("data-surface")).toBe("phone")
  }
})

it("keeps_the_screen_on_until_the_end_and_loads_the_sting_with_the_answers", () => {
  show(STATUS.WAIT)
  expect(wakeLock).toHaveBeenLastCalledWith(true)
  expect(preload).not.toHaveBeenCalled()
  show(STATUS.SELECT_ANSWER)
  expect(preload).toHaveBeenCalledOnce()
  show(STATUS.FINISHED)
  expect(wakeLock).toHaveBeenLastCalledWith(false)
})

it("stores_question_progress_for_the_active_view", () => {
  show(STATUS.SHOW_RESULT)
  fire(EVENTS.GAME.UPDATE_QUESTION, { current: 6, total: 12 })
  show(STATUS.SELECT_ANSWER)
  expect(useQuestionStore.getState().questionStates).toEqual({ current: 6, total: 12 })
})

it("keeps_one_live_region_and_the_place_for_the_focus", () => {
  show(STATUS.WAIT, "Antwort abgegeben.")
  expect(find((p) => p["aria-live"] === "polite").children).toBe("Antwort abgegeben.")
  expect(find((p) => p["data-audience"] === "player")).toMatchObject({ tabIndex: -1, className: expect.stringContaining("h-dvh") })
  fire(EVENTS.GAME.ERROR_MESSAGE, "errors:game.invalidAnswer")
  expect(toast.error).not.toHaveBeenCalled()
  expect(find(p => p.role === "alert").children).toBe("errors:game.invalidAnswer")
  perform(() => vi.advanceTimersByTime(4000))
  expect(findAll(p => p.role === "alert")).toHaveLength(0)
})

it("leaves_the_word_about_a_joker_to_its_row_while_the_answers_are_open", () => {
  const said = () => findAll((p) => p.children === "Zurückwerfen eingesetzt!").length
  show(STATUS.SELECT_ANSWER)
  perform(() => usePhoneGame.setState({ feedback: { text: "Zurückwerfen eingesetzt!", inItems: true } }))
  expect(said()).toBe(0)
  // The row is gone with the question, and there is no answer left to move.
  show(STATUS.WAIT)
  expect(said()).toBe(1)
  perform(() => vi.advanceTimersByTime(3000))
  expect(said()).toBe(0)
  expect(usePhoneGame.getState().feedback).toBeNull()
})

it("draws_the_lost_connection_only_while_no_question_is_open", () => {
  const drawn = (status: Status, text?: string) => {
    act(() => usePlayerStore.setState({ status: createStatus(status, { text } as never) }))
    show(status)
    connection.isConnected = false
    show(status)
    perform(() => vi.advanceTimersByTime(1000))
    const count = findAll((p) => p.alt === "" && p.src === storyOfflineLight).length
    cleanup()
    setupDom()
    connection.isConnected = true
    return count
  }
  expect(drawn(STATUS.WAIT, "game:waitingForPlayers")).toBe(1)
  expect(drawn(STATUS.PAUSED)).toBe(1)
  expect(drawn(STATUS.SHOW_START)).toBe(1)
  // The answer is given, the question still runs in front.
  expect(drawn(STATUS.WAIT, "game:waitingForAnswers")).toBe(0)
  expect(drawn(STATUS.SELECT_ANSWER)).toBe(0)
  expect(drawn(STATUS.SHOW_RESULT)).toBe(0)
})

it("tells_of_a_lost_connection_during_play_and_never_after_the_end", () => {
  show(STATUS.SELECT_ANSWER)
  connection.isConnected = false
  show(STATUS.SELECT_ANSWER)
  perform(() => vi.advanceTimersByTime(1000))
  expect(statuses()).toHaveLength(2)
  show(STATUS.FINISHED)
  perform(() => vi.advanceTimersByTime(3000))
  expect(statuses()).toHaveLength(1)
})
