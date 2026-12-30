import { EVENTS } from "@razzoozle/common/constants"
import {
  cleanup, connection, emit, emitted, fire, perform, render, setupDom, socketContextMock,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { useAnswerStore } from "../../stores/answer"
import { usePlayerStore } from "../../stores/player"
import { useQuestionStore } from "../../stores/question"
import { answerOrder } from "../../utils/answers"
import type { PhoneQuestion } from "../answers/types"
import { usePhoneGame } from "../phoneGame"
import { useAnswerDraft } from "../useAnswerDraft"
import { useLiveAnswer, type LiveAnswer } from "../useLiveAnswer"

vi.mock("../../contexts/socket-context", async () =>
  (await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")).socketContextMock,
)

const event = EVENTS.PLAYER.SELECTED_ANSWER
const choice: PhoneQuestion = { question: "Pick", type: "choice", answers: ["A", "B", "C"], displayOrder: [2, 0, 1] }
let live: LiveAnswer
let draft: ReturnType<typeof useAnswerDraft>

function Probe({ q = choice, id = "first" }: { q?: PhoneQuestion; id?: string }) {
  draft = useAnswerDraft(q, id)
  live = useLiveAnswer(q, id)
  return null
}

beforeEach(() => {
  setupDom()
  vi.stubGlobal("localStorage", { getItem: (key: string) => key === "player_token:game" ? "fixture" : null })
  usePlayerStore.setState({ gameId: "game", player: { username: "Ada" } })
  useQuestionStore.getState().setQuestionStates({ current: 2, total: 4 })
  usePhoneGame.setState({ synced: true })
})

afterEach(() => {
  cleanup()
  useAnswerStore.getState().reset()
  usePlayerStore.getState().reset()
  useQuestionStore.getState().setQuestionStates(null)
  usePhoneGame.getState().reset()
})

it.each([
  [choice, answerOrder(3, choice.displayOrder)[1], 0],
  [{ question: "Sure?", type: "confidence" }, 2, 2],
  [{ question: "Done?", type: "micro-lesson" }, 0, 0],
] as const)("first_tap_is_sent $0.type", (q, tapped, answerKey) => {
  render(<Probe q={q} />)
  perform(() => {
    draft.setValue(tapped)
    expect(live.send(tapped)).toBe(true)
  })
  expect(emitted(event)).toEqual([{
    gameId: "game", data: { answerKey, questionIndex: 1, playerToken: "fixture", clientMessageId: expect.any(String) },
  }])
  expect(usePhoneGame.getState().own).toEqual({ question: 2, data: q, value: tapped })
})

it("lock_before_emit", () => {
  render(<Probe />)
  emit.mockImplementationOnce((name, message) => {
    expect(name).toBe(event)
    expect(useAnswerStore.getState().pendingAnswers[0].message).toBe(message)
    expect(live.send(2)).toBe(false)
  })
  perform(() => {
    expect(live.send(1)).toBe(true)
    expect(live.send(0)).toBe(false)
  })
  expect(emitted(event)).toHaveLength(1)
  expect(live).toMatchObject({ state: "pending", locked: true })
})

it("legacy_snapshot_sends_without_type_or_token_and_ignores_another_game", () => {
  vi.stubGlobal("localStorage", { getItem: () => null })
  useAnswerStore.getState().setAnswerSaved("previous")
  render(<Probe q={{ question: "Old?", answers: ["Yes", "No"] }} />)
  perform(() => { expect(live.send(0)).toBe(true) })
  expect(emitted(event)).toEqual([{
    gameId: "game", data: { answerKey: 0, questionIndex: 1, clientMessageId: expect.any(String) },
  }])
})

it("repeated_question_keeps_draft_and_lock", () => {
  const q: PhoneQuestion = { question: "Lake?", type: "type-answer", answerDeadlineAtServerMs: 20_000 }
  render(<Probe q={q} />)
  perform(() => draft.setValue("Zürichsee"))
  perform(() => { live.send(draft.value) })
  render(<Probe q={{ ...q, answerDeadlineAtServerMs: 30_000 }} />)
  expect(draft.value).toBe("Zürichsee")
  expect(live).toMatchObject({ state: "pending", locked: true })
  perform(() => usePhoneGame.setState({ synced: false }))
  expect(live.state).toBe("pending")
  perform(() => {
    useAnswerStore.getState().setAlreadyAnswered("game", true) // WAIT
    usePhoneGame.setState({ synced: true })
  })
  expect(live.state).toBe("pending")
  expect(emitted(event)).toHaveLength(1)
  const oldAnswer = live
  perform(() => {
    useQuestionStore.getState().setQuestionStates({ current: 3, total: 4 })
    useAnswerStore.getState().setAlreadyAnswered("game", false)
  })
  render(<Probe q={q} id="second" />)
  expect(draft.value).toBe("")
  expect(live).toMatchObject({ state: "open", locked: false })
  expect(oldAnswer.send("late")).toBe(false)
  expect(useAnswerStore.getState().pendingAnswers).toHaveLength(1)
})

it("connected_is_not_synced", () => {
  render(<Probe />)
  expect(connection.isConnected).toBe(true)
  perform(() => {
    usePhoneGame.setState({ synced: false })
    expect(live.send(0)).toBe(false)
  })
  expect(live).toMatchObject({ state: "open", synced: false, locked: true })
  expect(emitted(event)).toEqual([])
  expect(useAnswerStore.getState().pendingAnswers).toEqual([])
})

it.each([[150, "界"], [200, "🙂"]] as const)("type-answer sends %i copies of %s", (count, char) => {
  const text = char.repeat(count)
  render(<Probe q={{ question: "Word?", type: "type-answer" }} />)
  perform(() => { expect(live.send(text)).toBe(true) })
  expect(emitted(event)).toMatchObject([{ data: { answerText: text } }])
  expect(useAnswerStore.getState().pendingAnswers[0].message).toBe(emitted(event)[0])
})

it("type-answer rejects 201 characters before locking", () => {
  render(<Probe q={{ question: "Word?", type: "type-answer" }} />)
  perform(() => { expect(live.send("a".repeat(201))).toBe(false) })
  expect(live).toMatchObject({ locked: false, error: "errors:game.answerTextTooLong" })
  expect(emitted(event)).toEqual([])
  expect(useAnswerStore.getState().pendingAnswers).toEqual([])
})

it.each(["brainstorm", "word-cloud", "mathematik"] as const)("%s blocks over 400 UTF-8 bytes before locking", (type) => {
  render(<Probe q={{ question: "Idea?", type }} />)
  const limit = type === "mathematik" ? "0".repeat(400) : "界".repeat(133) + "a"
  perform(() => { expect(live.send(limit + "1")).toBe(false) })
  expect(live).toMatchObject({ locked: false, error: "errors:game.answerTextTooLong" })
  expect(emitted(event)).toEqual([])
  expect(useAnswerStore.getState().pendingAnswers).toEqual([])
  perform(() => { expect(live.send(limit)).toBe(true) })
  expect(live.error).toBeUndefined()
  expect(emitted(event)).toHaveLength(1)
})

it("invalidAnswer reopens only the pending answer and keeps the draft", () => {
  render(<Probe q={{ question: "Word?", type: "word-cloud" }} />)
  perform(() => {
    draft.setValue("See")
    live.send("See")
  })
  fire(EVENTS.GAME.ERROR_MESSAGE, "errors:game.notFound")
  expect(live.state).toBe("pending")
  fire(EVENTS.GAME.ERROR_MESSAGE, "errors:game.invalidAnswer")
  expect(draft.value).toBe("See")
  expect(live).toMatchObject({ state: "open", error: "errors:game.invalidAnswer", locked: false })
  expect(usePhoneGame.getState().own).toMatchObject({ question: 2, value: null })
  perform(() => { live.send("Meer") })
  const [first, second] = emitted(event)
  expect(second.data.clientMessageId).not.toBe(first.data.clientMessageId)
  expect(live.error).toBeUndefined()
  perform(() => useAnswerStore.getState().setAnswerSaved("game"))
  fire(EVENTS.GAME.ERROR_MESSAGE, "errors:game.invalidAnswer")
  expect(live.state).toBe("saved")
  expect(live.send("Fluss")).toBe(false)
})

it("invalidAnswer drops an unsaved answer so the next question can be sent", () => {
  const q: PhoneQuestion = { question: "Word?", type: "word-cloud" }
  render(<Probe q={q} />)
  perform(() => { live.send("See") })
  // WAIT marks the question answered before the server has saved anything.
  perform(() => useAnswerStore.getState().setAlreadyAnswered("game", true))
  fire(EVENTS.GAME.ERROR_MESSAGE, "errors:game.invalidAnswer")
  expect(useAnswerStore.getState().pendingAnswers).toEqual([])

  // The question is open again, then the next one starts before the rejection.
  perform(() => useAnswerStore.getState().setAlreadyAnswered("game", false))
  perform(() => { expect(live.send("Meer")).toBe(true) })
  perform(() => {
    useQuestionStore.getState().setQuestionStates({ current: 3, total: 4 })
    useAnswerStore.getState().setAlreadyAnswered("game", false)
  })
  render(<Probe q={{ ...q, question: "Next?" }} id="second" />)
  fire(EVENTS.GAME.ERROR_MESSAGE, "errors:game.invalidAnswer")
  expect(useAnswerStore.getState().pendingAnswers).toEqual([])
  expect(live).toMatchObject({ state: "open", error: undefined, locked: false })
  perform(() => { expect(live.send("Fluss")).toBe(true) })
  expect(useAnswerStore.getState().pendingAnswers.map(({ message }) => message.data.questionIndex)).toEqual([2])
})

it("leaves_retries_to_the_page_when_socket_io_buffers_during_emit", () => {
  const { socket } = socketContextMock.useSocket()
  const buffer: unknown[] = socket.sendBuffer
  emit.mockImplementationOnce((name, message) => buffer.push({ data: [name, message] }))
  render(<Probe />)
  perform(() => { live.send(1) })
  expect(buffer).toHaveLength(0)
  expect(live.state).toBe("pending")
  expect(emitted(event)).toHaveLength(1)
})
