import examples from "@razzoozle/common/contracts/assignment-examples.json"
import type { AssignmentStudentSession } from "@razzoozle/common/validators/assignment"
import errors from "@razzoozle/web/locales/de/errors.json"
import game from "@razzoozle/web/locales/de/game.json"
import { createInstance } from "i18next"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { beforeAll, expect, it, vi } from "vitest"
import AssignmentOverview, { AssignmentResult } from "./AssignmentOverview"

const text = game.assignments
const [fresh, resumable, closed, exhausted] = examples.login.success.map(({ body }) => body as AssignmentStudentSession)
const [first] = exhausted.outcomes
const i18n = createInstance()
const actions = { error: null, onOpen: vi.fn(), onReview: vi.fn(), onLogout: vi.fn() }

beforeAll(() => i18n.init({
  lng: "de", resources: { de: { game, errors } }, interpolation: { escapeValue: false },
}))

function render(node: React.ReactNode) {
  const html = renderToStaticMarkup(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>)
  return {
    text: html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " "),
    buttons: [...html.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map(([, label]) => label.replace(/<[^>]+>/g, "")),
    primary: html.match(/button-primary/g)?.length ?? 0,
  }
}
const overview = (session: Partial<AssignmentStudentSession>, props = {}) =>
  render(<AssignmentOverview {...actions} {...props} session={{ ...fresh, ...session }} quizSubject="Bruchrechnen 1" questionCount={12} />)

// The rows of the overview table: state, shown, not shown, buttons.
it.each<[string, Partial<AssignmentStudentSession>, string[], string[], string[]]>([
  ["the first attempt", fresh,
    ["Hallo Mia Keller", "12 Fragen Bruchrechnen 1", "Abgabe bis", "Versuch 1 von 2"],
    [text.pastDeadline, "Ergebnis"], [text.start]],
  ["no deadline", { deadline: null }, [text.noDeadline], ["Abgabe bis"], [text.start]],
  ["an attempt without an answer", { canStart: false, open: { ...resumable.open!, answers: [] } },
    ["Versuch 1 von 2"], ["Du bist bei"], [text.start]],
  ["an attempt with answers", resumable, ["Versuch 1 von 2", "Du bist bei Frage 2 von 2."], [], [text.resume]],
  ["an attempt with every answer",
    { ...resumable, open: { ...resumable.open!, answers: [0, 1].map((questionIndex) => ({ questionIndex, correct: true, points: 1000 })) } },
    ["Du bist bei Frage 2 von 2."], [], [text.submit]],
  ["a further attempt", { attempts: { used: 1, max: 2 }, outcomes: [{ ...first, correctCount: 7, scoredCount: 9, maxScore: 9000 }] },
    ["Dein bestes Ergebnis: 7 von 9 richtig", "Versuch 2 von 2"], [], [text.tryAgain]],
  ["unlimited attempts", { attempts: { used: 2, max: null }, outcomes: exhausted.outcomes },
    ["Versuch 3 "], ["Versuch 3 von"], [text.tryAgain]],
  ["an open attempt over a lowered limit", { ...resumable, attempts: { used: 1, max: 1 } },
    ["Versuch 2 "], ["Versuch 2 von"], [text.resume]],
  ["no attempt left", exhausted, [errors.assignments.attempt_limit], ["Versuch 3"], []],
  ["a closed assignment without a result", { ...closed, outcomes: [], review: null },
    [text.pastDeadline], [text.deadlineAnswersCount, "Abgabe bis"], []],
  ["an attempt that ended with the deadline", closed,
    [text.pastDeadline, text.deadlineAnswersCount], ["Versuch 1 von"], [text.showReview]],
  ["no scored question", { attempts: { used: 1, max: 2 }, outcomes: [{ ...first, maxScore: 0, scoredCount: 0, correctCount: 0, score: 0 }] },
    [text.submitted], ["richtig", "%"], [text.tryAgain]],
])("shows %s", (_name, session, shown, absent, buttons) => {
  const page = overview(session)
  for (const part of shown) expect(page.text).toContain(part)
  for (const part of absent) expect(page.text).not.toContain(part)
  expect(page.buttons).toEqual([text.logout, ...buttons])
  expect(page.primary).toBe(buttons.length ? 1 : 0)
})

it("lists every result and names the best one, the later on a tie", () => {
  const page = overview({
    attempts: { used: 3, max: null },
    outcomes: [
      { ...first, attemptId: 1, number: 1, score: 5000, maxScore: 9000, correctCount: 4, scoredCount: 9 },
      { ...first, attemptId: 2, number: 2, score: 1000, maxScore: 9000, correctCount: 1, scoredCount: 9 },
      { ...first, attemptId: 3, number: 3, score: 5000, maxScore: 9000, correctCount: 5, scoredCount: 9 },
    ],
  })
  expect(page.text).toContain("Dein bestes Ergebnis: 5 von 9 richtig")
  expect(page.text).toContain("Versuch 1 4 von 9 richtig · 56 % Versuch 2 1 von 9 richtig · 11 % Versuch 3 5 von 9 richtig · 56 %")
})

it("says why the last action did not work", () => {
  expect(overview({}, { error: "errors:assignments.answerNotSent" }).text).toContain(errors.assignments.answerNotSent)
})

it("shows positive partial counts in the overview and after submission", () => {
  const partial = { ...first, partialCount: 1, scoredCount: 2, maxScore: 2000, score: 1500 }
  const wrong = { ...partial, attemptId: 42, number: 2, partialCount: 0, score: 1000 }
  const session = { ...fresh, outcomes: [partial, wrong] }
  expect(overview(session).text).toContain("Dein bestes Ergebnis: 1 von 2 richtig · 75 % 1 · Teilweise richtig")
  expect(overview(session).text).toContain("Versuch 1 1 von 2 richtig · 75 % 1 · Teilweise richtig Versuch 2 1 von 2 richtig · 50 %")
  expect(overview({ outcomes: [wrong] }).text).not.toContain(game.partlyCorrect)
  expect(render(<AssignmentResult {...actions} session={session} />).text).not.toContain(game.partlyCorrect)
  expect(render(<AssignmentResult {...actions} session={{ ...session, outcomes: [partial] }} />).text)
    .toContain("1 von 2 richtig 75 % 1 · Teilweise richtig")
})

it.each([
  [fresh.deadline, true, "open", text.reviewAfterDeadline],
  [null, true, "open", text.reviewAfterClose],
  [null, true, "closed", null],
  [fresh.deadline, false, "open", null],
] as const)("shows the solution notice for deadline %s, setting %s and state %s", (deadline, showSolutions, state, expected) => {
  const session = { ...fresh, deadline, showSolutions, state, blockedReason: state === "closed" ? "closed" as const : "attempt_limit" as const }
  const result = render(<AssignmentResult {...actions} session={{ ...session, outcomes: [first] }} />)
  for (const page of [overview(session), result]) {
    for (const notice of [text.reviewAfterDeadline, text.reviewAfterClose]) {
      expect(page.text.includes(notice)).toBe(notice === expected)
    }
  }
})

it.each<[string, Partial<AssignmentStudentSession>, string, string[]]>([
  ["one attempt left", { attempts: { used: 1, max: 2 } }, "Noch 1 Versuch ", [text.tryAgain, text.done]],
  ["two attempts left", { attempts: { used: 1, max: 3 } }, "Noch 2 Versuche", [text.tryAgain, text.done]],
  ["unlimited attempts", { attempts: { used: 1, max: null } }, text.unlimitedAttempts, [text.tryAgain, text.done]],
  ["no attempt left", { attempts: { used: 2, max: 2 }, canStart: false, blockedReason: "attempt_limit" }, errors.assignments.attempt_limit, [text.done]],
  ["the deadline", { ...closed }, text.pastDeadline, [text.showReview, text.done]],
])("shows the result with %s", (_name, session, line, buttons) => {
  const page = render(<AssignmentResult {...actions} session={{ ...fresh, outcomes: [first], ...session }} />)
  expect(page.text).toContain(text.submitted)
  expect(page.text).toContain("1 von 1 richtig 100 %")
  expect(page.text).toContain(line)
  expect(page.buttons).toEqual(buttons)
  expect(page.primary).toBe(1)
})
