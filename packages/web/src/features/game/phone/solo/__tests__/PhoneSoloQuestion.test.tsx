import { QUESTION_TYPES, type QuestionType } from "@razzoozle/common/constants"
import type { SoloQuestion } from "@razzoozle/common/types/game"
import { cleanup, find, findAll, perform } from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import game from "../../../../../locales/de/game.json"
import SoloFooterControls from "../../../components/solo/SoloFooterControls"
import { useSoloStore, type SoloQuestionResult } from "../../../stores/solo"
import { answerOrder } from "../../../utils/answers"
import { hapticError, hapticSuccess, hapticTap } from "../../../utils/haptics"
import { loadAnswerField } from "../../answers/PhoneAnswers"
import { PhoneSoloQuestion, PhoneSoloReading } from "../PhoneSoloQuestion"
import { allById, ask, byId, cities, labelled, open, replies, setupSolo, settle, showQuestion as show, tap, text } from "./soloHarness"

vi.mock("../../FitText", () => ({ FitText: ({ text }: { text: string }) => <span>{text}</span> }))
vi.mock("../../../utils/haptics", async original => ({
  ...(await original<typeof import("../../../utils/haptics")>()),
  hapticTap: vi.fn(), hapticSuccess: vi.fn(), hapticError: vi.fn(),
}))

vi.mock("../../../utils/answers", async original => {
  const real = await original<typeof import("../../../utils/answers")>()
  return { ...real, answerOrder: vi.fn(real.answerOrder) }
})

type Mode = "ranked" | "practice" | "assignment"
/** The question as the pages show it, with their last row. */
function Page({ question }: { question: SoloQuestion }) {
  const { phase, mode, autoAdvance, toggleAutoAdvance, nextQuestion, currentIndex, questions } = useSoloStore()
  return (
    <PhoneSoloQuestion
      quizzId="quiz"
      question={question}
      footer={(
        <SoloFooterControls
          visible={phase === "result"} questions={questions} assignment={mode === "assignment"}
          {...{ autoAdvance, toggleAutoAdvance, nextQuestion, currentIndex }}
          onEnd={mode === "practice" ? () => {} : undefined}
        />
      )}
    />
  )
}
const mount = async (question: SoloQuestion, state: Parameters<typeof open>[1] = {}) => {
  await loadAnswerField(question.type)
  show(null)
  open(question, state)
  await settle(() => show(<Page question={question} />))
}
/** Opens the result the way a reload does: only the store knows the answer. */
const result = (question: SoloQuestion, answer: Partial<SoloQuestionResult>, mode: Mode = "ranked") => {
  const stored = { questionIndex: 0, correct: false, points: 0, achievements: [], ...answer }
  return mount(question, { mode, phase: "result", answers: [stored], lastResult: stored })
}
const marks = (id: RegExp) => allById(id).map(p => p["data-mark"])
const timers = () => findAll(p => p.role === "timer").length
const tile = /^solo-choice-tile-/
const ticks = () => findAll(p => typeof p.className === "string" && p.className.includes("lucide-check")).length
/** How much of the board is filled tells the verdict without a colour. */
const fill = () => ["phone-board-above", "phone-board-below"].map(name => findAll(p => p.className === name)[0].style["--field-bg"])

beforeEach(setupSolo)
afterEach(() => {
  cleanup()
  useSoloStore.getState().reset()
  vi.useRealTimers()
})

const fields: Record<QuestionType, [string, Partial<SoloQuestion>]> = {
  choice: ["solo-choice-tile-0", { answers: ["A", "B"] }],
  boolean: ["solo-choice-tile-0", { answers: ["Ja", "Nein"] }],
  poll: ["solo-choice-tile-0", { answers: ["A", "B"] }],
  "multiple-select": ["solo-multiple-select-tile-0", { answers: ["A", "B"] }],
  slider: ["solo-slider-input", { min: 0, max: 10 }],
  "type-answer": ["solo-type-answer-input", {}],
  mathematik: ["mathematik-input", {}],
  "word-cloud": ["word-cloud-input", {}],
  brainstorm: ["brainstorm-input", {}],
  "sentence-builder": ["solo-sentence-builder-bank-0", { shuffledChunks: ["A", "B"] }],
  sequencing: ["solo-sequencing-bank-a", { shuffledItems: [{ id: "a", label: "A" }] }],
  matching: ["solo-slot-option-0-0", { leftItems: [{ label: "A", options: ["x"], correctIndex: 0 }] }],
  "fill-blank": ["solo-slot-option-0-0", { slots: [{ options: ["x"], correctIndex: 0 }], segments: ["", ""] }],
  wortarten: ["solo-wortarten-pos-0-Nomen", { tokens: ["Hund"], posSet: ["Nomen"] }],
  "drop-pin": ["solo-hotspot-image", { media: { type: "image", url: "/map.png" } }],
  confidence: ["confidence-option-high", {}],
  "micro-lesson": ["solo-microlesson-next", { answers: ["Erstens"] }],
}
it.each(QUESTION_TYPES)("every_type_has_a_field (%s)", async type => {
  const [id, extra] = fields[type]
  await mount(ask(type, extra))
  expect(byId(id)).toBeDefined()
  expect(text()).toContain("Wie heisst die Bundesstadt?")
})

it.each(["ranked", "practice", "assignment"] as const)("every section of a lesson can be read after its display time (%s)", async mode => {
  await mount(ask("micro-lesson", { answers: ["Erstens", "Zweitens", "Drittens"], time: 5 }), { mode })
  await settle(() => vi.advanceTimersByTimeAsync(60_000))
  for (const section of ["Erstens", "Zweitens", "Drittens"]) {
    expect(text()).toContain(section)
    if (section !== "Drittens") await tap("solo-microlesson-next")
  }
  expect(text()).not.toContain("Keine Antwort")
})

it("solo_result_on_the_question_board: right", async () => {
  const sent = replies({ correct: true, points: 1850 })
  await mount(cities)
  expect(timers()).toBe(1)
  await tap("solo-choice-tile-1")
  expect(sent()).toEqual([{ questionIndex: 0, answerId: 1 }])
  expect(timers()).toBe(0)
  expect(text()).toContain("Richtig")
  expect(text()).toContain("+1’850")
  expect(marks(tile)).toEqual([undefined, "right", undefined, undefined])
  expect(fill()).toEqual(["var(--board-right)", "var(--board-right)"])
  expect(text()).toMatch(/Auto-Weiter aus/)
  expect(text()).toContain("Weiter")
  expect(hapticSuccess).toHaveBeenCalledOnce()
  perform(() => useSoloStore.setState({ currentIndex: 1, questions: [cities, cities] }))
  expect(text()).toContain("Zum Ergebnis")
})

it("solo_result_on_the_question_board: wrong, the solution has one tile", async () => {
  replies({ correct: false, points: 0, correctAnswer: "Bern" })
  await mount(cities)
  await tap("solo-choice-tile-0")
  expect(marks(tile)).toEqual(["wrong", "right", undefined, undefined])
  expect(text()).toContain("Leider falsch")
  expect(allById("solo-solution")).toEqual([])
  expect(text()).not.toContain("+")
  expect(hapticError).toHaveBeenCalledOnce()
})

it.each([
  ["two tiles with that text", cities.type, ["Zürich", "Bern", "Bern"], "Bern", "Die Lösung ist Bern"],
  ["several solutions", "multiple-select", ["Aare", "Reuss", "Tessin"], "Reuss, Tessin", "Die Lösungen sind Reuss, Tessin"],
] as const)("solo_result_on_the_question_board: %s give a sentence", async (_what, type, answers, correctAnswer, sentence) => {
  await result(ask(type, { answers: [...answers] }), { answerId: 0, answerIds: [0], correctAnswer })
  expect(marks(/-tile-/)).not.toContain("right")
  expect(text()).toContain(sentence)
})

it("solo_result_on_the_question_board: without a release only the verdict", async () => {
  await result(cities, { answerId: 0 })
  expect(text()).toContain("Leider falsch")
  expect(marks(tile)).toEqual(["wrong", undefined, undefined, undefined])
  expect(text()).not.toContain("Lösung")
})

it.each([
  ["type-answer", {}, { answerText: "Basel", correctAnswer: "Bern" }, "Die Lösung ist Bern"],
  ["slider", { min: 0, max: 5000, unit: "m" }, { answerId: 4600, correct: true, points: 907, correctAnswer: "4634 m" }, "4634 m ist genau richtig."],
  ["wortarten", { tokens: ["Hund"], posSet: ["Nomen", "Verb"] }, { answerText: '["Verb"]', correctAnswer: "Nomen" }, "Die Lösung ist Nomen"],
] as const)("the send button of a %s question goes with the ring", async (type, extra, answer, sentence) => {
  await result(ask(type, extra as Partial<SoloQuestion>), answer)
  expect(text()).toContain(sentence)
  expect(allById(/-submit$/)).toEqual([])
  expect(timers()).toBe(0)
})

it("says when there was no answer", async () => {
  await result(cities, { missed: true, correctAnswer: "Bern" })
  expect(text()).toContain("Keine Antwort")
  expect(marks(tile)).toEqual([undefined, "right", undefined, undefined])
  await result(ask("slider", { min: 0, max: 10 }), { missed: true, correctAnswer: "7" })
  expect(text()).not.toContain("Schieb den Regler")
})

it("names a partly right answer and marks each step", async () => {
  const pairs = ask("matching", { leftItems: ["Uri", "Jura"].map(label => ({ label, options: ["Altdorf", "Delsberg"], correctIndex: 0 })) })
  await result(pairs, { points: 500, answerText: "[0,0]", correctAnswer: "Uri → Altdorf · Jura → Delsberg" })
  expect(text()).toContain("Teilweise richtig")
  expect(text()).toContain("+500")
  expect(marks(/^solo-slot-row-/)).toEqual(["right", "wrong"])
  expect(fill()).toEqual(["var(--scene-bg)", "var(--board-right)"])
  expect(hapticError).not.toHaveBeenCalled()
  // Without the solution nobody knows which step was wrong.
  await result(pairs, { points: 500, answerText: "[0,0]" })
  expect(marks(/^solo-slot-row-/)).toEqual([undefined, undefined])
})

it("names a partly right answer to a question without points", async () => {
  const pairs = ask("matching", { leftItems: ["Uri", "Jura"].map(label => ({ label, options: ["Altdorf", "Delsberg"], correctIndex: 0 })) })
  const answer = { answerText: "[0,0]", correctAnswer: "Uri → Altdorf · Jura → Delsberg", practice: true }
  await result(pairs, { ...answer, partial: true })
  expect(text()).toContain("Teilweise richtig")
  expect(text()).not.toMatch(/falsch|\+/)
  expect(marks(/^solo-slot-row-/)).toEqual(["right", "wrong"])
  expect(hapticError).not.toHaveBeenCalled()
  // Older servers do not tell.
  await result(pairs, answer)
  expect(text()).toContain("Leider falsch")
})

it.each([
  ["fill-blank", { slots: [{ options: ["Bern", "Chur"], correctIndex: 0 }, { options: ["Uri", "Zug"], correctIndex: 0 }], segments: ["", "", ""] },
    { answerText: "[0,1]", correctAnswer: "Bern · Uri" }, /^solo-slot-row-/, ["right", "wrong"]],
  ["wortarten", { tokens: ["Der", "Hund", "bellt"], posSet: ["Artikel", "Nomen", "Verb"], disabledTokens: [0] },
    { answerText: '["","Nomen","Nomen"]', correctAnswer: "Nomen, Verb" }, /^solo-wortarten-row-/, ["right", "wrong"]],
  ["sequencing", { shuffledItems: [{ id: "a", label: "Bern" }, { id: "b", label: "Chur" }, { id: "c", label: "Genf" }] },
    { answerText: '["c","b","a"]', correctAnswer: "Genf → Bern → Chur" }, /^solo-sequencing-bank-/, ["wrong", "wrong", "right"]],
  ["sequencing", { shuffledItems: [{ id: "a", label: "Bern" }, { id: "b", label: "Chur" }] },
    { answerText: '["a","b"]', correct: true, points: 1000 }, /^solo-sequencing-bank-/, ["right", "right"]],
  // «Der Hund laut bellt»: the last two words changed places.
  ["sentence-builder", { shuffledChunks: ["laut", "Hund", "bellt", "Der"] },
    { answerText: "Der Hund laut bellt", correctAnswer: "Der Hund bellt laut" }, /^solo-sentence-builder-bank-/, ["wrong", "right", "wrong", "right"]],
  // A word that comes twice is right in both places, whichever of the two tiles was taken.
  ["sentence-builder", { shuffledChunks: ["der", "sieht", "Hund", "der", "Katze"] },
    { answerText: "der Katze sieht der Hund", correctAnswer: "der Hund sieht der Katze" }, /^solo-sentence-builder-bank-/, ["right", "right", "wrong", "right", "wrong"]],
  // The time ran out: only what stands in the sentence has a mark.
  ["sentence-builder", { shuffledChunks: ["laut", "Hund", "bellt", "Der"] },
    { answerText: "Der bellt", correctAnswer: "Der Hund bellt laut" }, /^solo-sentence-builder-bank-/, [undefined, undefined, "wrong", "right"]],
  ["sentence-builder", { shuffledChunks: ["Hund", "Der"] },
    { answerText: "Der Hund", correct: true, points: 1000 }, /^solo-sentence-builder-bank-/, ["right", "right"]],
] as const)("marks the steps of a %s question", async (type, extra, answer, id, expected) => {
  await result(ask(type, extra as unknown as Partial<SoloQuestion>), answer)
  expect(marks(id)).toEqual(expected)
})

it("shows where the pin belongs", async () => {
  const dropPin = { imageUrl: "/map.png", hotspots: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.4 }] }
  const map = ask("drop-pin", { media: { type: "image", url: "/map.png" } })
  await result(map, { answerText: '{"x":0.9,"y":0.9}', dropPin })
  expect(byId("drop-pin-reveal")).toBeDefined()
  expect(text()).toContain("Die Lösung liegt im markierten Bereich")
  expect(text()).toContain("Der Pin ist deine Antwort.")
  perform(() => find(p => p.src === dropPin.imageUrl).onError?.())
  expect(text()).toContain(game.dropPin.imageFailed)
  expect(text()).not.toContain(game.phone.result.pinArea)
  expect(text()).not.toContain(game.phone.result.spokenPin)
  expect(text()).not.toContain(game.phone.result.yourPin)
  await result(map, { answerText: '{"x":0.9,"y":0.9}' })
  expect(allById("drop-pin-reveal")).toEqual([])
})

it("practice_shows_no_number", async () => {
  replies({ correct: true, points: 850 })
  await mount(cities, { mode: "practice", phase: "question" })
  await tap("solo-choice-tile-1")
  expect(text()).toContain("Richtig")
  expect(text()).not.toMatch(/850|Auto-Weiter/)
  expect(text()).toContain("Beenden")
  expect(timers()).toBe(0)
})

it("assignment_still_hides_the_solution", async () => {
  const secret = { answerId: 1, correctAnswer: "Bern", points: 850, achievements: ["streak_3"] }
  await result(cities, { ...secret, correct: true }, "assignment")
  expect(text()).toContain("Richtig")
  expect(marks(tile)).toEqual([undefined, undefined, undefined, undefined])
  expect(text()).not.toMatch(/850|Lösung|Folge|Trophäe/)
  await result(cities, { ...secret, answerId: 0, points: 0 }, "assignment")
  expect(text()).toContain("Leider falsch")
  expect(marks(tile)).toEqual(["wrong", undefined, undefined, undefined])
  expect(allById("solo-solution")).toEqual([])
  const pairs = ask("matching", { leftItems: ["Uri", "Jura"].map(label => ({ label, options: ["Altdorf", "Delsberg"], correctIndex: 0 })) })
  await result(pairs, { points: 500, answerText: "[0,0]", correctAnswer: "Uri → Altdorf · Jura → Delsberg" }, "assignment")
  expect(marks(/^solo-slot-row-/)).toEqual([undefined, undefined])
  const words = ask("sentence-builder", { shuffledChunks: ["Hund", "Der"] })
  await result(words, { answerText: "Hund Der", correctAnswer: "Der Hund" }, "assignment")
  expect(marks(/^solo-sentence-builder-bank-/)).toEqual([undefined, undefined])
  await result(ask("drop-pin", { media: { type: "image", url: "/map.png" } }), {
    answerText: '{"x":0.9,"y":0.9}', dropPin: { imageUrl: "/map.png", hotspots: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.4 }] },
  }, "assignment")
  expect(allById("drop-pin-reveal")).toEqual([])
  // The chosen row keeps its colour, but nothing on it looks like a verdict.
  const sure = ask("confidence")
  await result(sure, { poll: true, answerId: 1 }, "assignment")
  expect(byId("confidence-option-medium")["aria-pressed"]).toBe(true)
  expect(ticks()).toBe(0)
  await result(ask("multiple-select", { answers: ["A", "B"] }), { poll: true, answerIds: [0] }, "assignment")
  expect(ticks()).toBe(0)
  await result(sure, { poll: true, answerId: 1 })
  expect(ticks()).toBe(1)
})

it.each(["ranked", "assignment"] as const)("offers to send again (%s)", async mode => {
  const submitAnswer = vi.fn(async () => "retryable" as const)
  const original = useSoloStore.getState().submitAnswer
  try {
    await mount(cities, { mode, submitAnswer })
    await tap("solo-choice-tile-1")
    expect(byId("solo-check-retry").disabled).toBeFalsy()
    expect(text()).toContain("Nochmals senden")
    expect(allById(tile).map(p => p.disabled)).toEqual(Array(4).fill(mode === "assignment"))
    await tap("solo-check-retry")
    expect(submitAnswer.mock.calls.map(call => (call as unknown[])[1])).toEqual([{ answerId: 1 }, { answerId: 1 }])
  } finally {
    useSoloStore.setState({ submitAnswer: original })
  }
})

it("the button says that a number is on its way until the reply comes", async () => {
  let reply = (_: "retryable") => {}
  const submitAnswer = vi.fn(() => new Promise<"retryable">(resolve => { reply = resolve }))
  const original = useSoloStore.getState().submitAnswer
  try {
    await mount(ask("mathematik"), { submitAnswer })
    perform(() => byId("mathematik-input").onChange({ target: { value: "290" } }))
    expect(labelled("Abgeben")).toHaveLength(1)
    await tap("mathematik-submit")
    expect(labelled("Abgeben")).toHaveLength(0)
    expect(labelled(game.sending).map(p => p.disabled)).toEqual([true])
    await settle(() => reply("retryable"))
    expect(labelled("Abgeben")).toHaveLength(1)
  } finally {
    useSoloStore.setState({ submitAnswer: original })
  }
})

it("gives no verdict where nothing is scored", async () => {
  await result(ask("poll", { answers: ["A", "B"] }), { poll: true, answerId: 0 })
  expect(text()).toContain("Antwort abgegeben")
  expect(text()).not.toMatch(/Richtig|falsch/)
  // The server can leave a question of any type unscored.
  await result(cities, { poll: true, answerId: 0 })
  expect(marks(tile)).toEqual([undefined, undefined, undefined, undefined])
  await result(ask("word-cloud"), { poll: true })
  expect(text()).toContain("Keine Antwort")
  expect(hapticError).not.toHaveBeenCalled()
})

it("the tick of the clock does not redraw the tiles", async () => {
  await mount(cities)
  expect(answerOrder).toHaveBeenCalled()
  vi.mocked(answerOrder).mockClear()
  await settle(() => vi.advanceTimersByTimeAsync(3000))
  expect(findAll(p => p.role === "timer")[0]["aria-label"]).toContain("17")
  expect(answerOrder).not.toHaveBeenCalled()
})

it("a tap sounds and shakes through the settings of the phone", async () => {
  await mount(ask("multiple-select", { answers: ["1", "2"] }))
  await tap("solo-multiple-select-tile-0")
  expect(hapticTap).toHaveBeenCalledOnce()
})

it("the reading time shows the question, its author and no field", async () => {
  await settle(() => show(<PhoneSoloReading question={{ ...cities, submittedBy: "Lena" }} />))
  expect(text()).toContain("Wie heisst die Bundesstadt?")
  expect(text()).toContain("Gleich kannst du antworten.")
  expect(text()).toContain("eingereicht von Lena")
  expect(allById(tile)).toEqual([])
})
