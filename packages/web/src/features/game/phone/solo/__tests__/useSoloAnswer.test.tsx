import type { SoloQuestion } from "@razzoozle/common/types/game"
import { cleanup, perform } from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { useSoloStore, type CheckAnswerOutcome } from "../../../stores/solo"
import type { DraftValue } from "../../answers/types"
import { useSoloAnswer } from "../useSoloAnswer"
import { ask, cities, open, replies, settle, setupSolo, show, visibility } from "./soloHarness"

const original = useSoloStore.getState().submitAnswer
let answer: ReturnType<typeof useSoloAnswer>
function Probe({ question }: { question: SoloQuestion }) {
  answer = useSoloAnswer("quiz", question)
  return null
}

const mount = (question: SoloQuestion, state: Parameters<typeof open>[1] = {}) => {
  open(question, state)
  show(<Probe question={question} />)
}
/** Stands in for the server of an assignment: one outcome after the other. */
const outcomes = (...list: CheckAnswerOutcome[]) => {
  const submitAnswer = vi.fn(async () => list.shift() ?? "ignored")
  useSoloStore.setState({ submitAnswer })
  return () => (submitAnswer.mock.calls as unknown as [string, object][]).map(([, payload]) => payload)
}
const enter = (value: DraftValue) => perform(() => answer.setValue(value))
const pass = (ms: number) => settle(() => vi.advanceTimersByTimeAsync(ms))

beforeEach(setupSolo)
afterEach(() => {
  cleanup()
  useSoloStore.getState().reset()
  useSoloStore.setState({ submitAnswer: original })
  vi.useRealTimers()
})

const typed = ask("type-answer")

it.each(["ranked", "practice", "assignment"] as const)("answer_retry_keeps_payload (%s)", async mode => {
  const sent = outcomes("retryable", "retryable")
  mount(typed, { mode })
  enter("Bern ")
  await settle(() => answer.submit("Bern "))
  expect(answer).toMatchObject({ state: "retry", value: "Bern ", locked: mode === "assignment" })
  await settle(() => answer.retry())
  expect(sent()).toEqual([{ answerText: "Bern" }, { answerText: "Bern" }])
})

it("the server may hold the first answer of an assignment, so another one cannot replace it", async () => {
  const sent = outcomes("failed")
  mount(typed, { mode: "assignment" })
  enter("Bern")
  await settle(() => answer.submit("Bern"))
  enter("Basel")
  await settle(() => answer.submit("Basel"))
  expect(answer.value).toBe("Bern")
  await settle(() => answer.retry())
  expect(sent()).toEqual([{ answerText: "Bern" }, { answerText: "Bern" }])
})

it("alone, the answer can be changed before it is sent again", async () => {
  const sent = replies(500, { correct: true, points: 900 })
  mount(cities)
  await settle(() => { answer.setValue(0); answer.submit(0) })
  expect(answer).toMatchObject({ state: "retry", locked: false })
  await settle(() => { answer.setValue(1); answer.submit(1) })
  expect(sent().map(({ answerId }) => answerId)).toEqual([0, 1])
  expect(answer).toMatchObject({ state: "result", value: 1, clock: null, locked: true, result: { points: 900 } })
})

it("refused_answer_can_be_corrected (assignment)", async () => {
  const sent = outcomes("refused", "scored")
  mount(typed, { mode: "assignment" })
  enter("Bern\0")
  await settle(() => answer.submit("Bern\0"))
  expect(answer).toMatchObject({ state: "refused", value: "Bern\0", locked: false })
  enter("Bern")
  await settle(() => answer.retry())
  expect(sent()).toEqual([{ answerText: "Bern\0" }, { answerText: "Bern" }])
})

it("refused_answer_can_be_corrected (solo)", async () => {
  const sent = replies(400, { correct: true, points: 1000 })
  mount(typed)
  enter("Bern\0")
  await settle(() => answer.submit("Bern\0"))
  expect(answer).toMatchObject({ state: "refused", value: "Bern\0", locked: false })
  enter("Bern")
  await settle(() => answer.submit("Bern"))
  expect(sent().map(({ answerText }) => answerText)).toEqual(["Bern\0", "Bern"])
  expect(answer.state).toBe("result")
})

it("an unusable reply keeps the draft and can be sent again", async () => {
  const sent = replies({}, { correct: true, points: 900 })
  mount(typed)
  enter("Bern")
  await settle(() => answer.submit("Bern"))
  expect(answer).toMatchObject({ state: "retry", value: "Bern", result: null })
  await settle(() => answer.retry())
  expect(sent().map(({ answerText }) => answerText)).toEqual(["Bern", "Bern"])
  expect(answer.state).toBe("result")
})

it("goes on without an answer that is refused after the time is up (assignment)", async () => {
  const sent = outcomes("refused", "scored")
  mount(typed, { mode: "assignment" })
  enter("Bern\0")
  await pass(20_000)
  // Nobody can correct it any more, so nobody has to tap either.
  expect(sent()).toEqual([{ answerText: "Bern\0" }, { missed: true }])
})

it("goes on without an answer that is refused after the time is up (solo)", async () => {
  const sent = replies(400, { correct: false, points: 0 })
  mount(typed)
  enter("Bern\0")
  await pass(20_000)
  expect(sent()).toEqual([{ questionIndex: 0, answerText: "Bern\0" }, { questionIndex: 0 }])
  expect(answer).toMatchObject({ state: "result", entry: { missed: true } })
})

it.each(["ranked", "practice", "assignment"] as const)("a text to read stays open after its display time (%s)", async mode => {
  const sent = outcomes("retryable", "refused", "scored")
  // After a reload the stored end can lie in the past.
  mount(ask("micro-lesson", { answers: ["Eins", "Zwei"], time: 5 }), { mode, answerEndsAt: Date.now() - 1000 })
  await pass(130_000)
  perform(() => visibility.forEach(run => run()))
  expect(sent()).toEqual([])
  expect(answer).toMatchObject({ state: "open", locked: false })
  await settle(() => answer.submit(0))
  await settle(() => answer.retry())
  await pass(130_000)
  await settle(() => answer.retry())
  expect(sent()).toEqual([{ answerId: 0 }, { answerId: 0 }, { answerId: 0 }])
})

it("asks for a tap when even the empty answer is refused", async () => {
  const sent = outcomes("refused", "refused", "scored")
  mount(typed, { mode: "assignment" })
  enter("Bern\0")
  await pass(20_000)
  await pass(40_000)
  expect(sent()).toHaveLength(2)
  expect(answer).toMatchObject({ state: "refused", locked: true })
  await settle(() => answer.retry())
  expect(sent()[2]).toEqual({ missed: true })
})

it("hands in a refused answer as missed once the time is up", async () => {
  const sent = outcomes("refused", "scored")
  mount(typed, { mode: "assignment" })
  enter("Bern\0")
  await settle(() => answer.submit("Bern\0"))
  await pass(21_000)
  expect(sent()).toEqual([{ answerText: "Bern\0" }, { missed: true }])
})

it.each([
  ["a tapped tile that was never sent", cities, 1, { answerId: 1 }],
  ["two of three tiles", ask("multiple-select", { answers: ["1", "2", "3"] }), [2, 0], { answerIds: [2, 0] }],
  ["half a word", typed, "Ber", { answerText: "Ber" }],
  ["one of two pairs", ask("matching", { leftItems: ["A", "B"].map(label => ({ label, options: ["x", "y"], correctIndex: 0 })) }), [1, null], { answerText: "[1,null]" }],
  ["the start of an order", ask("sequencing", { shuffledItems: [{ id: "a", label: "A" }, { id: "b", label: "B" }] }), [1], { answerText: '["b"]' }],
  ["the start of a sentence", ask("sentence-builder", { shuffledChunks: ["schläft.", "Der Hund"] }), [1], { answerText: "Der Hund" }],
  ["a decimal comma", ask("mathematik"), "2,5", { answerText: "2.5" }],
  ["one word class", ask("wortarten", { tokens: ["Der", "Hund"], posSet: ["Artikel", "Nomen"] }), [0, null], { answerText: '["Artikel",""]' }],
  ["no word", ask("word-cloud"), "Schn", {}],
  ["no idea", ask("brainstorm"), "Schl", {}],
  ["an untouched slider", ask("slider", { min: 0, max: 10 }), null, { missed: true }],
  ["no pin", ask("drop-pin", { media: { type: "image", url: "/map.png" } }), null, { answerText: "null", missed: true }],
] as const)("expired_solo_question sends %s", async (_what, question, value, payload) => {
  const sent = outcomes("scored")
  mount(question as SoloQuestion)
  if (value !== null) enter(value as DraftValue)
  await pass(21_000)
  expect(sent()).toEqual([payload])
  expect(answer.locked).toBe(true)
})

it("an edit after the time is up closes the question without waiting for the clock", async () => {
  const sent = outcomes("scored")
  mount(typed)
  enter("Ber")
  vi.setSystemTime(Date.now() + 20_001)
  await settle(() => answer.setValue("Bern"))
  expect(sent()).toEqual([{ answerText: "Ber" }])
  expect(answer.value).toBe("Ber")
})

it("catches up at once when the screen is unlocked", async () => {
  const sent = outcomes("scored")
  mount(cities)
  expect(answer.clock).toMatchObject({ seconds: 20, total: 20 })
  vi.setSystemTime(Date.now() + 9000)
  Object.assign(document, { visibilityState: "visible" })
  await settle(() => visibility.forEach(run => run()))
  expect(answer.clock?.seconds).toBe(11)
  vi.setSystemTime(Date.now() + 60_000)
  await settle(() => visibility.forEach(run => run()))
  expect(sent()).toEqual([{ missed: true }])
})

it("two taps in the same event send once", async () => {
  const sent = replies({ correct: false, points: 0 })
  mount(cities)
  await settle(() => { answer.submit(1); answer.submit(2) })
  expect(sent().map(({ answerId }) => answerId)).toEqual([1])
})

it("never answers the next question", async () => {
  const sent = outcomes("scored")
  mount(cities)
  perform(() => useSoloStore.setState({ currentIndex: 1, phase: "question" }))
  expect(answer.locked).toBe(true)
  await settle(() => answer.submit(1))
  await pass(30_000)
  expect(sent()).toEqual([])
})

it("mixes the choices of a step with the seed of this run", () => {
  mount(ask("matching", { leftItems: [{ label: "A", options: ["x", "y"], correctIndex: 1 }] }))
  expect(answer.question).toMatchObject({
    slotSeed: '["quiz","run-1",0]', matchItems: [{ label: "A", options: ["x", "y"] }],
  })
})

it.each([
  [cities, { answerId: 1 }, 1],
  [ask("multiple-select", { answers: ["1", "2", "3"] }), { answerIds: [0, 2] }, [0, 2]],
  [ask("mathematik"), { answerText: "42" }, "42"],
  [ask("matching", { leftItems: ["A", "B"].map(label => ({ label, options: ["x", "y"], correctIndex: 0 })) }), { answerText: "[1,null]" }, [1, null]],
  [ask("matching", { leftItems: ["A", "B"].map(label => ({ label, options: ["x", "y"], correctIndex: 0 })) }), { answerText: "{" }, [null, null]],
  [ask("wortarten", { tokens: ["Der", "Hund"], posSet: ["Artikel", "Nomen"], disabledTokens: [0] }), { answerText: '["","Nomen"]' }, [null, 1]],
  [ask("sequencing", { shuffledItems: [{ id: "a", label: "A" }, { id: "b", label: "B" }] }), { answerText: '["b","a"]' }, [1, 0]],
  [ask("sentence-builder", { shuffledChunks: ["Hund", "Der", "Der Hund", "bellt"] }), { answerText: "Der Hund Der Hund bellt" }, [1, 0, 2, 3]],
  [ask("drop-pin"), { answerText: '{"x":0.3,"y":0.4}' }, { x: 0.3, y: 0.4 }],
])("shows the stored answer again after a reload (%#)", (question, stored, value) => {
  const result = { questionIndex: 0, correct: false, points: 0, achievements: [], ...stored }
  mount(question, { phase: "result", answers: [result], lastResult: result })
  expect(answer).toMatchObject({ state: "result", clock: null, locked: true })
  expect(answer.value).toEqual(value)
})
