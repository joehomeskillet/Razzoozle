import { EVENTS } from "@razzoozle/common/constants"
import { STATUS, type Status } from "@razzoozle/common/types/game/status"
import {
  cleanup, connection, find, findAll, fire, perform, render, setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import toast from "react-hot-toast"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { useQuestionStore } from "../../stores/question"
import { LostNotice } from "../ConnectionNotice"
import { usePhoneGame } from "../phoneGame"
import { PhoneFrame } from "../PhoneFrame"
import { PHONE_STATE_COMPONENTS, phoneScene } from "../phoneStates"

const { wakeLock, preload } = vi.hoisted(() => ({ wakeLock: vi.fn(), preload: vi.fn() }))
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
const hasHead = () => findAll((p) => String(p.children).includes("game:hud.questionOf") || p.children === "game:phone.sound.title").length > 0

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

it("shows_the_head_with_the_question_only", () => {
  show(STATUS.SHOW_RESULT)
  expect(hasHead()).toBe(false)
  fire(EVENTS.GAME.UPDATE_QUESTION, { current: 6, total: 12 })
  show(STATUS.SELECT_ANSWER)
  expect(hasHead()).toBe(true)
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
