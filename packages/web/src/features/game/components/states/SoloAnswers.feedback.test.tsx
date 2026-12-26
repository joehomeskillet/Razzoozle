import type { SoloQuestion } from "@razzoozle/common/types/game"
import ScoreToast from "@razzoozle/web/features/game/components/ScoreToast"
import { useSoloStore, type SoloQuestionResult } from "@razzoozle/web/features/game/stores/solo"
import {
  cleanup,
  findAll,
  hasText,
  render,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { act, type ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import SoloAnswers from "./SoloAnswers"

const { hapticError, play } = vi.hoisted(() => ({ hapticError: vi.fn(), play: vi.fn() }))

vi.mock("react-dom", async (original) => ({
  ...(await original<typeof import("react-dom")>()),
  createPortal: (children: ReactNode) => children,
}))
vi.mock("react-i18next", async (original) => ({
  ...(await original<typeof import("react-i18next")>()),
  ...(await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")).i18nMock,
}))
vi.mock("use-sound", () => ({ default: () => [play, { stop: vi.fn() }] }))
vi.mock("@razzoozle/web/components/QuestionMedia", () => ({ default: () => null }))
vi.mock("@razzoozle/web/features/game/utils/confetti", () => ({ fireCenterSalvo: vi.fn() }))
vi.mock("@razzoozle/web/features/game/utils/haptics", () => ({
  hapticError, hapticSuccess: vi.fn(), hapticTap: vi.fn(),
}))
vi.mock("@razzoozle/web/features/game/components/AnimatedPoints", () => ({
  default: ({ to }: { to: number }) => <span>{to}</span>,
}))

const ask = (type: SoloQuestion["type"], fields: Partial<SoloQuestion>): SoloQuestion =>
  ({ question: "Q", type, time: 30, cooldown: 0, answers: [], ...fields })

/** Opens the result screen the way a reload does: only the store knows the answer. */
const showResult = (
  question: SoloQuestion,
  answer: Partial<SoloQuestionResult>,
  mode: "ranked" | "practice" = "ranked",
) => {
  const result = { questionIndex: 0, correct: false, points: 0, achievements: [], ...answer }
  useSoloStore.setState({
    quizzId: "quiz", mode, questions: [question], currentIndex: 0,
    phase: "result", answers: [result], lastResult: result,
  })
  render(<SoloAnswers quizzId="quiz" question={question} />)
}

const byTestId = (id: string) => findAll((p) => p["data-testid"] === id)[0]
const classes = () => findAll((p) => typeof p.className === "string").map((p) => p.className as string).join(" ")

beforeEach(() => {
  setupDom()
  Object.assign(window, {
    matchMedia: () => ({
      matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
    }),
  })
})
afterEach(() => {
  cleanup()
  useSoloStore.getState().reset()
})

const matching = ask("matching", {
  leftItems: ["A", "B", "C"].map((label) => ({ label, options: ["x", "y"], correctIndex: 0 })),
})
const wortarten = ask("wortarten", {
  tokens: ["Der", "Hund", "bellt"], posSet: ["Artikel", "Nomen", "Verb"], disabledTokens: [0],
})

describe("partly right answers", () => {
  it.each([
    ["matching", matching, "[0,0,1]"],
    ["wortarten", wortarten, '["","Nomen","Nomen"]'],
  ])("keeps the %s fields neutral and plays no error", (_type, question, answerText) => {
    showResult(question, { points: 667, answerText })
    expect(classes()).not.toContain("state-wrong")
    expect(hapticError).not.toHaveBeenCalled()
  })

  it("still marks an answer without points as wrong", () => {
    showResult(matching, { points: 0, answerText: "[1,1,1]" })
    expect(classes()).toContain("border-state-wrong")
    expect(hapticError).toHaveBeenCalledOnce()
  })

  it("names the partial points in the toast", () => {
    render(<ScoreToast correct={false} points={667} visible />)
    expect(findAll((p) => p.role === "status")[0]?.children).toBe("game:partlyCorrect +667")
    expect(hasText("game:wrong")).toBe(false)
    render(<ScoreToast correct={false} points={0} visible />)
    expect(findAll((p) => p.role === "status")[0]?.children).toBe("game:wrong")
  })

  it("names them on the practice page, which has no toast", () => {
    showResult(matching, { points: 667, answerText: "[0,0,1]" }, "practice")
    expect(byTestId("solo-note")?.children).toBe("game:partlyCorrect +667")
  })

  it.each([
    ["mathematik", ask("mathematik", {}), { answerText: "42" }],
    ["choice", ask("choice", { answers: ["Bern", "Basel"] }), { answerId: 1 }],
    ["matching", matching, { answerText: "[1,1,1]" }],
  ])("says right or wrong in words on the practice page (%s)", (_type, question, answer) => {
    showResult(question, { ...answer, correct: true, points: 1000 }, "practice")
    expect(byTestId("solo-note")).toMatchObject({ role: "status", children: "game:correct" })
    render(null)
    showResult(question, { ...answer, points: 0 }, "practice")
    expect(byTestId("solo-note")?.children).toBe("game:wrong")
  })

  it("gives no verdict on a poll", () => {
    showResult(ask("poll", { answers: ["A", "B"] }), { poll: true, answerId: 0 }, "practice")
    expect(byTestId("solo-note")?.children).toBeFalsy()
  })

  it("calls partly right word classes submitted instead of sending them forever", () => {
    showResult(wortarten, { points: 667, answerText: '["","Nomen","Nomen"]' })
    expect(byTestId("solo-wortarten-submit")?.children).toBe("game:slider.submitted")
  })

  it("leaves them to the toast elsewhere", () => {
    showResult(matching, { points: 667, answerText: "[0,0,1]" })
    expect(byTestId("solo-note")).toBeUndefined()
  })
})

describe("the player's own word or idea", () => {
  it("replaces the examples in the word cloud and says thanks", () => {
    const question = ask("word-cloud", { answers: ["Schnee", "Kalt"] })
    showResult(question, { poll: true, answerText: "Skifahren" })
    expect(byTestId("word-cloud-item-Skifahren")).toBeDefined()
    expect(byTestId("word-cloud-item-Schnee")).toBeUndefined()
    expect(byTestId("solo-note")).toMatchObject({ role: "status", children: "game:wordCloud.thanks" })

    render(null)
    showResult(question, { poll: true, answerText: "Schnee" })
    expect(findAll((p) => p["data-testid"] === "word-cloud-item-Schnee")).toHaveLength(1)
    expect(byTestId("word-cloud-item-Schnee")?.["aria-label"]).toBe("game:wordCloud.wordAria 1")
    expect(byTestId("word-cloud-item-Kalt")).toBeUndefined()
  })

  it("replaces the example ideas and says thanks", () => {
    showResult(ask("brainstorm", { answers: ["Baden"] }), { poll: true, answerText: "Schlitteln" })
    expect(hasText("Schlitteln")).toBe(true)
    expect(hasText("Baden")).toBe(false)
    expect(byTestId("solo-note")).toMatchObject({ role: "status", children: "game:brainstorm.thanks" })
  })

  it("does not say thanks for nothing", () => {
    showResult(ask("brainstorm", { answers: ["Baden"] }), { poll: true })
    expect(byTestId("solo-note")).toBeUndefined()
    expect(hasText("game:examples")).toBe(true)
    expect(hasText("Baden")).toBe(true)
  })
})

it.each([
  [true, "--state-correct"],
  [false, "--state-wrong"],
])("rings the number field after the verdict (%s)", (correct, colour) => {
  showResult(ask("mathematik", {}), { correct, answerText: "42" }, "practice")
  expect(byTestId("mathematik-input")?.className).toContain(`ring-[var(${colour})]`)
})

it("names the exact value beside an accepted slider value", () => {
  const slider = ask("slider", { min: 0, max: 50, unit: "Kantone" })
  showResult(slider, { correct: true, points: 980, answerId: 27, correctAnswer: "26 Kantone" })
  expect(byTestId("solo-solution")).toBeDefined()
  expect(hasText("26 Kantone")).toBe(true)
  render(null)
  showResult(slider, { correct: true, points: 1000, answerId: 26 })
  expect(byTestId("solo-solution")).toBeUndefined()
})

it.each([
  ["image", 1],
  ["audio", 0],
  ["video", 0],
] as const)("plays the answer music with %s media %i times", (type, times) => {
  const question = ask("choice", { answers: ["Bern", "Basel"], media: { type, url: "/clip" } })
  useSoloStore.setState({ quizzId: "quiz", questions: [question], phase: "answering", answers: [] })
  render(<SoloAnswers quizzId="quiz" question={question} />)
  expect(play).toHaveBeenCalledTimes(times)
})

it("shows a lesson line by line, as in the live game", () => {
  const question = ask("micro-lesson", { answers: ["Erstens", "Zweitens", "Drittens"] })
  useSoloStore.setState({ quizzId: "quiz", questions: [question], phase: "answering", answers: [] })
  render(<SoloAnswers quizzId="quiz" question={question} />)
  expect(hasText("Erstens")).toBe(true)
  expect(hasText("Zweitens")).toBe(false)

  act(() => byTestId("microlesson-next").onClick({ timeStamp: 50 }))
  expect(hasText("Zweitens")).toBe(true)
  act(() => byTestId("microlesson-next").onClick({ timeStamp: 200 }))
  expect(hasText("Zweitens")).toBe(true)
  act(() => byTestId("microlesson-next").onClick({ timeStamp: 500 }))
  expect(hasText("Drittens")).toBe(true)
})

describe("after a reload on the result screen", () => {
  const tiles = () => findAll((p) => p.type === "button" && p.disabled !== undefined)
  const pressed = () => tiles().flatMap((p) => p["aria-pressed"] ?? [])

  it("marks the chosen tile and hides the clock", () => {
    showResult(ask("choice", { answers: ["Bern", "Basel"] }), { correct: true, points: 1000, answerId: 1 })
    expect(tiles().map((p) => p.className.includes("bg-state-correct"))).toEqual([false, true])
    expect(hasText("game:hud.time")).toBe(false)
  })

  it("marks every chosen tile", () => {
    showResult(ask("multiple-select", { answers: ["2", "3", "4"] }), { correct: true, points: 1000, answerIds: [0, 2] })
    expect(pressed()).toEqual([true, false, true])
  })

  it("shows the entered number, text and formula", () => {
    showResult(ask("slider", { min: 0, max: 10 }), { answerId: 7 })
    expect(byTestId("solo-slider-input")?.value).toBe(7)
    render(null)
    showResult(ask("type-answer", {}), { answerText: "Bern" })
    expect(findAll((p) => p.value === "Bern")).not.toHaveLength(0)
    render(null)
    showResult(ask("mathematik", {}), { answerText: "42" })
    expect(findAll((p) => p.value === "42")).not.toHaveLength(0)
  })

  it("shows the chosen fields", () => {
    showResult(matching, { answerText: "[1,0,null]" })
    expect([0, 1, 2].map((i) => byTestId(`solo-slot-select-${i}`)?.value)).toEqual([1, 0, ""])
  })

  it("shows the built sentence and order instead of «no answer»", () => {
    showResult(ask("sentence-builder", { shuffledChunks: ["schläft", "Der Hund"] }), { answerText: "Der Hund schläft" })
    expect(hasText("Der Hund schläft")).toBe(true)
    expect(hasText("game:reveal.noAnswer")).toBe(false)
    render(null)
    showResult(
      ask("sequencing", { shuffledItems: [{ id: "a", label: "Ende" }, { id: "b", label: "Anfang" }] }),
      { answerText: '["b","a"]' },
    )
    expect(byTestId("solo-sequencing-placed-b")).toBeDefined()
    expect(byTestId("solo-sequencing-bank-b")).toBeUndefined()
  })

  it("keeps the clock and an empty entry for an open question", () => {
    const question = ask("choice", { answers: ["Bern", "Basel"] })
    useSoloStore.setState({ quizzId: "quiz", questions: [question], phase: "answering", answers: [] })
    render(<SoloAnswers quizzId="quiz" question={question} />)
    expect(tiles().map((p) => p.className.includes("--ring-selected"))).toEqual([false, false])
    expect(hasText("game:hud.time")).toBe(true)
  })

  it("survives a saved answer it cannot read", () => {
    showResult(matching, { answerText: "{" })
    expect(byTestId("solo-slot-select-0")?.value).toBe("")
  })
})
