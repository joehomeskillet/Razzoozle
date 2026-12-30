import { expect, it, vi } from "vitest"
import { prepareSubmission } from "./submitAttempt"
import { splitAnswers, stepOfIssue, submitSteps, suggestScale } from "./submitSteps"
import { clearSubmitDraft, readSubmitDraft, writeSubmitDraft } from "./submitDraft"

const base = { question: "Q", time: 20, cooldown: 5 }

it.each([
  ["choice", "question right wrong"],
  ["multiple-select", "question right wrong"],
  ["boolean", "question right"],
  ["type-answer", "question right"],
  ["slider", "question right scale"],
  ["sentence-builder", "content"],
  ["poll", "question content"],
  ["micro-lesson", "question content"],
  ["word-cloud", "question"],
  ["brainstorm", "question"],
  ["confidence", "question"],
] as const)("submitSteps %s", (type, middle) => {
  expect(submitSteps(type)).toEqual(["type", ...middle.split(" "), "preview", "name"])
})

it.each([
  [26, 0, 50, 1], [4634, 0, 5000, 1], [100, 0, 200, 1],
  [1.65, 0, 2, 0.01], [0, 0, 1, 1], [-5, -10, 10, 1],
])("suggestScale %s", (correct, min, max, step) => {
  expect(suggestScale(correct)).toEqual({ min, max, step })
})

it.each([2, 4])("accepts %i right answers without a wrong one", (count) => {
  const answers = ["one", "two", "three", "four"].slice(0, count)
  const question = { ...base, type: "multiple-select", answers, solutions: [0, 1, 2, 3].slice(0, count) }
  expect(splitAnswers(question)).toEqual({ right: answers, wrong: [] })
  expect(prepareSubmission({ submittedBy: "Ada", question }).ok).toBe(true)
  if (count === 4) {
    expect(prepareSubmission({ submittedBy: "Ada", question: { ...question, answers: [...answers, "five"] } }).ok).toBe(false)
  }
})

it("first_step_finds_empty_text_even_without_a_number", () => {
  const question = { ...base, type: "slider" as const, question: " ", correct: NaN, min: 0, max: 10 }
  const result = prepareSubmission({ question, submittedBy: "" })
  expect(result.ok).toBe(false)
  if (result.ok) return
  expect(result.issues.map(issue => stepOfIssue(issue, question))).toContain("question")
  expect(result.issues.map(issue => stepOfIssue(issue, question))).toContain("right")
})

it("draft_never_holds_a_name", () => {
  let stored = ""
  vi.stubGlobal("localStorage", {
    setItem: (_key: string, value: string) => { stored = value },
    getItem: () => stored,
    removeItem: () => { stored = "" },
  })
  try {
    const draft = { question: { ...base, submittedBy: "Ann", token: "link", answers: [""] }, category: "history", submittedBy: "Ada", token: "link" }
    writeSubmitDraft(draft)
    expect(JSON.parse(stored)).toEqual({ question: { ...base, answers: [""] }, category: "history" })
    expect(readSubmitDraft()).toEqual(JSON.parse(stored))
    clearSubmitDraft()
    expect(readSubmitDraft()).toBeNull()
    stored = '{"question":{"question":42}}'
    expect(readSubmitDraft()).toBeNull()
    vi.stubGlobal("localStorage", undefined)
    expect(() => writeSubmitDraft(draft)).not.toThrow()
    expect(readSubmitDraft()).toBeNull()
  } finally {
    vi.unstubAllGlobals()
  }
})
