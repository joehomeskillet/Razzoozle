import type { SoloQuestion } from "@razzoozle/common/types/game"
import { cleanup, findAll } from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { loadAnswerField } from "../../phone/answers/PhoneAnswers"
import { PhoneSoloQuestion } from "../../phone/solo/PhoneSoloQuestion"
import { allById, ask, byId, cities, open, settle, setupSolo, showQuestion as show, tap, text } from "../../phone/solo/__tests__/soloHarness"
import { useSoloStore, type CheckAnswerOutcome } from "../../stores/solo"
import errors from "../../../../locales/de/errors.json"

const music = vi.hoisted(() => vi.fn())
vi.mock("../../hooks/useAnswersMusic", () => ({ useAnswersMusic: music }))
vi.mock("../../phone/FitText", () => ({ FitText: ({ text }: { text: string }) => <span>{text}</span> }))
vi.mock("../answers/imageContain", async original => ({
  ...(await original<typeof import("../answers/imageContain")>()),
  useObjectContainBox: () => ({
    content: { x: 0, y: 0, width: 200, height: 100 }, frame: { width: 200, height: 100 }, ready: true, measure: () => {},
  }),
}))

const original = useSoloStore.getState().submitAnswer
const submitAnswer = vi.fn<(...args: unknown[]) => Promise<CheckAnswerOutcome>>()
const sent = () => submitAnswer.mock.calls.map(([, payload]) => payload)

beforeEach(() => {
  setupSolo()
  submitAnswer.mockReset()
})
afterEach(() => {
  cleanup()
  useSoloStore.getState().reset()
  useSoloStore.setState({ submitAnswer: original })
  vi.useRealTimers()
})

const mount = async (question: SoloQuestion, state: Parameters<typeof open>[1] = {}) => {
  await loadAnswerField(question.type)
  show(null)
  open(question, { submitAnswer: submitAnswer as typeof original, ...state })
  await settle(() => show(<PhoneSoloQuestion quizzId="quiz" question={question} footer={null} />))
}
const type = (value: string) => settle(() => byId("solo-type-answer-input").onChange({ target: { value } }))
const pin = ask("drop-pin", { time: 5, media: { type: "image", url: "/map.png" } })
const gap = ask("fill-blank", { time: 5, segments: ["The sky is ", "."], slots: [{ options: ["blue", "green"], correctIndex: 0 }] })

it.each([
  ["multiple-select", { answers: ["A", "B"] }, "solo-multiple-select-tile-0", "solo-multiple-select-submit"],
  ["wortarten", { tokens: ["Heute"], posSet: ["Adverb"] }, "solo-wortarten-pos-0-Adverb", "solo-wortarten-submit"],
] as const)("locks a %s answer while its request is open", async (kind, fields, choice, submit) => {
  let fail = (_outcome: CheckAnswerOutcome) => {}
  submitAnswer.mockReturnValue(new Promise(resolve => { fail = resolve }))
  await mount(ask(kind, fields as unknown as Partial<SoloQuestion>))
  await tap(choice)
  await tap(submit)
  await tap(submit)
  expect(submitAnswer).toHaveBeenCalledOnce()
  expect(byId(submit).disabled).toBe(true)
  // No network: the request fails and the child can send again.
  await settle(() => fail("retryable"))
  expect(byId(submit).disabled).toBe(false)
})

it.each([
  ["retryable", errors.assignments.answerNotSent, true],
  ["failed", errors.assignments.internal, true],
  ["refused", errors.assignments.internal, false],
] as const)("sends an assignment answer again after %s", async (outcome, message, frozen) => {
  submitAnswer.mockResolvedValue(outcome)
  await mount(cities, { mode: "assignment" })
  await tap("solo-choice-tile-0")
  expect(text()).toContain(message)
  // The server may have stored the first answer. Another one would show a verdict it did not get.
  expect(allById(/^solo-choice-tile-/).map(p => p.disabled)).toEqual(Array(4).fill(frozen))
  await tap("solo-check-retry")
  expect(sent()).toEqual([{ answerId: 0 }, { answerId: 0 }])
})

it("lets the child correct a text that the server refused", async () => {
  submitAnswer.mockResolvedValue("refused")
  await mount(ask("type-answer"), { mode: "assignment" })
  await type("Bern\0")
  await tap("solo-type-answer-submit")
  expect(byId("solo-type-answer-input")).toMatchObject({ value: "Bern\0", disabled: false })
  await type("Bern")
  await tap("solo-check-retry")
  expect(sent()).toEqual([{ answerText: "Bern\0" }, { answerText: "Bern" }])
})

it("hands the question in without a refused text once the time is up", async () => {
  submitAnswer.mockImplementation(async () => {
    vi.setSystemTime(Date.now() + 61_000)
    return "refused"
  })
  await mount(ask("type-answer"), { mode: "assignment" })
  await type("Bern\0")
  await tap("solo-type-answer-submit")
  await tap("solo-check-retry")
  expect(sent().slice(0, 2)).toEqual([{ answerText: "Bern\0" }, { missed: true }])
})

it.each([
  ["choice", { answers: ["A", "B"] }],
  ["type-answer", {}],
] as const)("gives no verdict on a %s question that the server does not score", async (kind, fields) => {
  const verdict = async (poll?: true) => {
    const result = { questionIndex: 0, correct: false, points: 0, achievements: [], answerId: 0, answerText: "A", poll }
    await mount(ask(kind, fields as unknown as Partial<SoloQuestion>), { mode: "assignment", phase: "result", answers: [result], lastResult: result })
    return text()
  }
  expect(await verdict()).toContain("Leider falsch")
  expect(await verdict(true)).not.toContain("falsch")
})

it.each([
  ["fill-blank", gap, { answerText: "[null]", missed: true }],
  ["drop-pin", pin, { answerText: "null", missed: true }],
  ["slider", ask("slider", { min: 0, max: 10, time: 5 }), { missed: true }],
  ["choice", { ...cities, time: 5 }, { missed: true }],
  ["type-answer", ask("type-answer", { time: 5 }), { answerText: "", missed: true }],
] as const)("marks a %s question without an entry as missed when the time is up", async (_type, question, payload) => {
  await mount(question)
  await settle(() => vi.advanceTimersByTimeAsync(5_000))
  expect(submitAnswer).toHaveBeenCalledExactlyOnceWith("quiz", payload, { submissionId: "run-1", questionIndex: 0 })
})

describe("locks pins and steps", () => {
  it.each([
    ["step", gap, () => tap("solo-slot-option-0-0"), "solo-slot-submit"],
    ["pin", pin, () => settle(() => byId("solo-hotspot-image").onKeyDown({ key: "ArrowUp", preventDefault() {} })), "solo-hotspot-submit"],
  ] as const)("stops the timer, the music and a second %s submit", async (_kind, question, enter, submit) => {
    submitAnswer.mockReturnValue(new Promise(() => {}))
    await mount(question)
    expect(music).toHaveBeenLastCalledWith(true)
    await enter()
    await tap(submit)
    expect(byId(submit).disabled).toBe(true)
    expect(music).toHaveBeenLastCalledWith(false)
    const shown = findAll(p => p.role === "timer")[0]["aria-label"]
    await tap(submit)
    await settle(() => vi.advanceTimersByTimeAsync(5_000))
    expect(submitAnswer).toHaveBeenCalledOnce()
    expect(findAll(p => p.role === "timer")[0]["aria-label"]).toBe(shown)
  })

  it("runs the clock on from the deadline after a failed submit", async () => {
    let fail = (_outcome: CheckAnswerOutcome) => {}
    submitAnswer.mockReturnValue(new Promise(resolve => { fail = resolve }))
    await mount({ ...cities, time: 5 })
    await tap("solo-choice-tile-0")
    await settle(() => vi.advanceTimersByTimeAsync(2_000))
    await settle(() => fail("retryable"))
    expect(findAll(p => p.role === "timer")[0]["aria-label"]).toContain("3")
  })
})
