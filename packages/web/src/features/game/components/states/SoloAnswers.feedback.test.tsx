import type { SoloQuestion } from "@razzoozle/common/types/game"
import ScoreToast from "@razzoozle/web/features/game/components/ScoreToast"
import { cleanup, findAll, hasText, render } from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { loadAnswerField } from "../../phone/answers/PhoneAnswers"
import { PhoneSoloQuestion } from "../../phone/solo/PhoneSoloQuestion"
import { allById, ask, byId, cities, labelled, open, settle, setupSolo, show, tap, text } from "../../phone/solo/__tests__/soloHarness"
import { useSoloStore, type SoloQuestionResult } from "../../stores/solo"

const music = vi.hoisted(() => vi.fn())
vi.mock("../../hooks/useAnswersMusic", () => ({ useAnswersMusic: music }))
vi.mock("../../phone/FitText", () => ({ FitText: ({ text }: { text: string }) => <span>{text}</span> }))
vi.mock("react-dom", async original => ({
  ...(await original<typeof import("react-dom")>()),
  createPortal: (children: ReactNode) => children,
}))
vi.mock("@razzoozle/web/components/QuestionMedia", () => ({ default: () => null }))
vi.mock("@razzoozle/web/features/game/components/AnimatedPoints", () => ({ default: ({ to }: { to: number }) => <span>{to}</span> }))

beforeEach(setupSolo)
afterEach(() => {
  cleanup()
  useSoloStore.getState().reset()
  vi.useRealTimers()
})

const mount = async (question: SoloQuestion, state: Parameters<typeof open>[1] = {}) => {
  await loadAnswerField(question.type)
  show(null)
  open(question, state)
  await settle(() => show(<PhoneSoloQuestion quizzId="quiz" question={question} footer={null} />))
}
/** Opens the result the way a reload does: only the store knows the answer. */
const result = (question: SoloQuestion, answer: Partial<SoloQuestionResult>, mode: "ranked" | "practice" = "ranked") => {
  const stored = { questionIndex: 0, correct: false, points: 0, achievements: [], ...answer }
  return mount(question, { mode, phase: "result", answers: [stored], lastResult: stored })
}
const matching = ask("matching", { leftItems: ["A", "B", "C"].map(label => ({ label, options: ["x", "y"], correctIndex: 0 })) })

it("names partial points in the toast of the live game", () => {
  Object.assign(window, { matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) })
  render(<ScoreToast correct={false} points={667} visible />)
  expect(findAll(p => p.role === "status")).toHaveLength(1)
  expect(hasText("667")).toBe(true)
})

it.each([
  ["mathematik", ask("mathematik"), { answerText: "42" }],
  ["choice", cities, { answerId: 1 }],
  ["matching", matching, { answerText: "[1,1,1]" }],
] as const)("says right, partly right or wrong in words on the practice page (%s)", async (_type, question, answer) => {
  await result(question, { ...answer, correct: true, points: 1000 }, "practice")
  expect(text()).toContain("Richtig")
  await result(question, { ...answer, points: 667 }, "practice")
  expect(text()).toContain("Teilweise richtig")
  expect(text()).not.toContain("667")
  await result(question, answer, "practice")
  expect(text()).toContain("Leider falsch")
})

it("keeps the player's own word or idea on screen", async () => {
  await result(ask("word-cloud", { answers: ["Schnee"] }), { poll: true, answerText: "Skifahren" })
  expect(byId("word-cloud-input").value).toBe("Skifahren")
  expect(text()).toContain("Antwort abgegeben")
  await result(ask("brainstorm", { answers: ["Baden"] }), { poll: true, answerText: "Schlitteln" })
  expect(byId("brainstorm-input").value).toBe("Schlitteln")
})

it.each([
  ["image", true],
  ["audio", false],
  ["video", false],
] as const)("plays the answer music beside %s media: %s", async (type, playing) => {
  await mount({ ...cities, media: { type, url: "/clip" } })
  expect(music).toHaveBeenLastCalledWith(playing)
})

it("shows a lesson part by part, as in the live game", async () => {
  await mount(ask("micro-lesson", { answers: ["Erstens", "Zweitens", "Drittens"] }))
  expect(text()).toContain("Erstens")
  expect(text()).not.toContain("Zweitens")
  expect(findAll(p => p.role === "timer")).toEqual([])
  await settle(() => byId("solo-microlesson-next").onClick({ timeStamp: 500 }))
  expect(text()).toContain("Zweitens")
  await settle(() => byId("solo-microlesson-next").onClick({ timeStamp: 650 }))
  expect(text()).toContain("Zweitens")
  await settle(() => byId("solo-microlesson-next").onClick({ timeStamp: 1000 }))
  expect(text()).toContain("Drittens")
  expect(labelled("Fertig")).toHaveLength(1)
})

describe("after a reload on the result screen", () => {
  it("marks every chosen tile", async () => {
    await result(ask("multiple-select", { answers: ["2", "3", "4"] }), { correct: true, points: 1000, answerIds: [0, 2] })
    expect(allById(/-tile-/).map(p => p["aria-pressed"])).toEqual([true, false, true])
  })

  it("shows the entered number, text and formula", async () => {
    await result(ask("slider", { min: 0, max: 10 }), { answerId: 7 })
    expect(byId("solo-slider-input").value).toBe(7)
    await result(ask("type-answer"), { answerText: "Bern" })
    expect(byId("solo-type-answer-input").value).toBe("Bern")
    await result(ask("mathematik"), { answerText: "42" })
    expect(byId("mathematik-input").value).toBe("42")
  })

  it("shows the chosen steps, also those left open", async () => {
    await result(matching, { answerText: "[1,0,null]" })
    expect(text()).toMatch(/A y .*B x .*C Keine Antwort abgegeben/)
  })

  it("shows the built sentence and order", async () => {
    await result(ask("sentence-builder", { shuffledChunks: ["schläft", "Der Hund"] }), { answerText: "Der Hund schläft" })
    expect(text()).toContain("Der Hund schläft")
    await result(
      ask("sequencing", { shuffledItems: [{ id: "a", label: "Ende" }, { id: "b", label: "Anfang" }] }),
      { answerText: '["b","a"]' },
    )
    expect(text()).toMatch(/2 Ende .*1 Anfang/)
  })

  it("survives a saved answer it cannot read", async () => {
    await result(matching, { answerText: "{" })
    expect(allById(/^solo-slot-row-/)).toHaveLength(3)
  })
})

it("sends an open question with the clock and without an entry", async () => {
  await mount(cities)
  expect(allById(/^solo-choice-tile-/).map(p => p["aria-pressed"])).toEqual([false, false, false, false])
  expect(findAll(p => p.role === "timer")).toHaveLength(1)
  await tap("solo-choice-tile-0")
  expect(byId("solo-choice-tile-0")["aria-pressed"]).toBe(true)
})
