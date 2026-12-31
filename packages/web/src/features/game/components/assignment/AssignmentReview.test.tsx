import type { AssignmentReview as Review } from "@razzoozle/common/validators/assignment"
import game from "@razzoozle/web/locales/de/game.json"
import quizz from "@razzoozle/web/locales/de/quizz.json"
import { createInstance } from "i18next"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { beforeAll, expect, it, vi } from "vitest"
import AssignmentReview from "./AssignmentReview"

type Question = Partial<Review["questions"][number]>
type Answer = Review["answers"][number]
const i18n = createInstance()

beforeAll(() => i18n.init({
  lng: "de", resources: { de: { game, quizz } }, interpolation: { escapeValue: false },
}))

function review(question: Question, answer?: Partial<Answer>) {
  const html = renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <AssignmentReview
        review={{
          questions: [{ question: "Frage?", time: 20, cooldown: 5, ...question }],
          answers: answer ? [{ questionIndex: 0, correct: false, points: 0, answer: {}, ...answer }] : [],
        }}
        onBack={vi.fn()}
      />
    </I18nextProvider>,
  )
  return { html, text: html.replace(/<[^>]+>/g, "").replace(/\s+/g, " ") }
}

const NONE = game.reveal.noAnswer
const order = { items: [{ id: "b", label: "Ende" }, { id: "a", label: "Anfang" }], correctOrder: ["a", "b"] }
const pairs = { leftItems: [
  { label: "Frankreich", options: ["Rom", "Paris"], correctIndex: 1 },
  { label: "Italien", options: ["Rom", "Paris"], correctIndex: 0 },
] }

it.each<[Question, Answer["answer"], string, string | null]>([
  [{ type: "choice", answers: ["¾", "⅔"], solutions: [0] }, { answerId: 1 }, "⅔", "¾"],
  [{ answers: ["¾", "⅔"], solutions: [0] }, { answerId: 1 }, "⅔", "¾"],
  [{ type: "boolean", answers: ["Ja", "Nein"], solutions: [1] }, { answerId: 0 }, "Ja", "Nein"],
  [{ type: "multiple-select", answers: ["1", "2", "3"], solutions: [1, 2] }, { answerIds: [0, 1] }, "1, 2", "2, 3"],
  [{ type: "slider", min: 0, max: 20, correct: 0, unit: "m" }, { answerId: 12.5 }, "12,5 m", "0 m"],
  // The solution is the value the slider offers, as in the live reveal.
  [{ type: "slider", min: 0, max: 10, step: 3, correct: 10, precision: "exact", unit: "cm" }, { answerId: 9 }, "9 cm", "9 cm"],
  [{ type: "slider", min: 0, max: 10, step: 3, correct: 10, precision: "rough", unit: "cm" }, { answerId: 9 }, "9 cm", "10 cm"],
  [{ type: "slider", min: 0, max: 10, step: 3, correct: 10 }, { answerId: 9 }, "9", "10"],
  [{ type: "mathematik", correct: 3.14, unit: "m" }, { answerText: "1,3" }, "1,3 m", "3,14 m"],
  [{ type: "mathematik", correct: 12345.5 }, { answerText: "1291" }, "1291", "12’345,5"],
  [{ type: "mathematik", correct: 12, unit: "kg" }, { answerText: "11" }, "11 kg", "12 kg"],
  [{ type: "type-answer", acceptedAnswers: ["Bern", "Berne"] }, { answerText: "*Basel*" }, "*Basel*", "Bern / Berne"],
  [{ type: "sentence-builder", chunks: ["Der Ball", "rollt."] }, { answerText: "rollt. Der Ball" }, "rollt. Der Ball", "Der Ball rollt."],
  [{ type: "sequencing", ...order }, { answerText: '["b","a"]' }, "Ende, Anfang", "Anfang, Ende"],
  [{ type: "matching", ...pairs }, { answerText: "[0,null]" }, "Frankreich → Rom, Italien → –", "Frankreich → Paris, Italien → Rom"],
  [{ type: "fill-blank", slots: [{ options: ["grün", "blau"], correctIndex: 1 }] }, { answerText: "[0]" }, "grün", "blau"],
  [{ type: "wortarten", tokens: ["Der", "Ball", "rollt"], posSet: ["Artikel", "Nomen", "Verb"], disabledTokens: [0], solutions: [0, 1, 2] },
    { answerText: '["","Verb","Verb"]' }, "Ball: Verb, rollt: Verb", "Ball: Nomen, rollt: Verb"],
  [{ type: "poll", answers: ["Sicher", "Unsicher"] }, { answerId: 1 }, "Unsicher", null],
  [{ type: "confidence" }, { answerId: 2 }, game.confidence.low, null],
  [{ type: "word-cloud", answers: ["Beispiel"] }, { answerText: "Schnee" }, "Schnee", null],
  [{ type: "brainstorm" }, { answerText: "Iglu" }, "Iglu", null],
])("names the own answer and the solution of %o", (question, answer, own, solution) => {
  const { text } = review(question, { answer })
  expect(text).toContain(`Deine Antwort: ${own}${solution ? `Richtig ist: ${solution}` : "Zurück"}`)
  if (!solution) expect(text).not.toContain("Richtig ist")
})

it.each<[string, Partial<Answer>, string | null]>([
  ["right", { correct: true, points: 600 }, game.assignments.correct],
  ["partly right", { correct: false, points: 500 }, game.assignments.partial],
  ["wrong", { correct: false, points: 0 }, game.assignments.wrong],
  ["not scored", { correct: null, points: null }, null],
])("marks an answer that is %s", (_name, answer, mark) => {
  const { html } = review({ type: "choice", answers: ["A"], solutions: [0] }, { answer: { answerId: 0 }, ...answer })
  const marks = Object.entries(game.assignments)
    .filter(([key]) => ["correct", "partial", "wrong"].includes(key))
    .map(([, label]) => label)
    .filter((label) => html.includes(`>${label}</p>`))
  expect(marks).toEqual(mark ? [mark] : [])
})

it.each([
  ["an answer", undefined],
  ["an entry", { answer: {} }],
])("says so when %s is missing", (_name, answer) => {
  const { text } = review({ type: "choice", answers: ["A", "B"], solutions: [0] }, answer)
  expect(text).toContain(`Deine Antwort: ${NONE}Richtig ist: A`)
})

it("shows the own pin beside the right zone", () => {
  const picture: Question = {
    type: "drop-pin", media: { type: "image", url: "/map.png" }, hotspots: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.4 }],
  }
  const { html, text } = review(picture, { answer: { answerText: '{"x":0.9,"y":0.5}' } })
  expect(html.match(/<img/g)).toHaveLength(1)
  expect(html).toContain("drop-pin-reveal")
  expect(text).toContain("90 % von links")
  expect(text).not.toContain(NONE)
  expect(review(picture, { answer: {} }).text).toContain(NONE)
})

it("asks for no answer in a lesson", () => {
  expect(review({ type: "micro-lesson", answers: ["Lies das."] }, { correct: null, points: null, answer: { answerId: 0 } }).text)
    .not.toContain("Deine Antwort")
})

it("does not start the sound of every question at once", () => {
  expect(review({ media: { type: "audio", url: "/a.mp3" } }).html).not.toContain("autoPlay")
  expect(review({ media: { type: "audio", url: "/a.mp3" } }).html).toContain("<audio")
})
