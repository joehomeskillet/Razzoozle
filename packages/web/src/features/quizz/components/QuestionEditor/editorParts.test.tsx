// Removing entries, taking that back, and what a failed save says at the field.
import type { Question } from "@razzoozle/common/types/game"
import { EditorFeedbackContext, type EditorFieldIssue } from "@razzoozle/web/features/quizz/components/QuizzEditorHeader"
import {
  button,
  byLabel,
  choice,
  cleanup,
  click,
  editor,
  find,
  findAll,
  hasText,
  mountEditor,
  perform,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { useContext, useState, type ComponentProps, type ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import QuestionEditorAcceptedAnswers from "./QuestionEditorAcceptedAnswers"
import QuestionEditorAnswers from "./QuestionEditorAnswers"
import QuestionEditorDropPin from "./QuestionEditorDropPin"
import QuestionEditorFillBlank from "./QuestionEditorFillBlank"
import QuestionEditorMatching from "./QuestionEditorMatching"
import QuestionEditorMathe from "./QuestionEditorMathe"
import QuestionEditorSentence from "./QuestionEditorSentence"
import QuestionEditorSequencing from "./QuestionEditorSequencing"
import QuestionEditorVokabel from "./QuestionEditorVokabel"
import { AddButton } from "./editorParts"

vi.mock(
  "react-i18next",
  async () =>
    (
      await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")
    ).i18nMock,
)
vi.mock(
  "@razzoozle/web/features/game/contexts/socket-context",
  async () =>
    (
      await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")
    ).socketContextMock,
)
vi.mock("@razzoozle/web/components/AlertDialog", () => ({ default: () => null }))
// The DOM shim has no layout.
vi.mock(
  "@razzoozle/web/features/game/components/answers/imageContain",
  async (importOriginal) => ({
    ...(await importOriginal<object>()),
    useObjectContainBox: () => ({
      content: { x: 0, y: 0, width: 1000, height: 500 },
      frame: { width: 1000, height: 500 },
      ready: true,
      measure: () => {},
    }),
  }),
)
vi.mock("@razzoozle/web/components/Markdown", () => ({ default: () => null }))

const UNDO = "quizz:editor.undo"
const REMOVE = "quizz:typeAnswer.removeAcceptedAnswer"
const change = (match: (_props: Record<string, unknown>) => boolean, value: string) =>
  perform(() => find(match).onChange({ target: { value } }))
const stored = (type: Question["type"], extra: Partial<Question>) => choice("Q", undefined, {
  answers: undefined, solutions: undefined, type, ...extra,
})

beforeEach(setupDom)
afterEach(cleanup)

describe("answer tiles", () => {
  const four = ["Basel", "Bern", "Genf", "Chur"]

  it("remove exactly the tile that was clicked and bring it back with its mark", () => {
    mountEditor(<QuestionEditorAnswers />, [choice("Q", four, { solutions: [1] })])

    click(byLabel(`${REMOVE} B`))
    expect(editor.currentQuestion).toMatchObject({ answers: ["Basel", "Genf", "Chur"], solutions: [] })

    // What was typed since then stays.
    change((p) => p.value === "Chur", "Davos")
    click(button(UNDO))
    expect(editor.currentQuestion).toMatchObject({ answers: ["Basel", "Bern", "Genf", "Davos"], solutions: [1] })
    expect(hasText(UNDO)).toBe(false)
  })

  it("keep the marks on their answers when an earlier tile goes", () => {
    mountEditor(<QuestionEditorAnswers />, [choice("Q", four, { type: "multiple-select", solutions: [1, 3] })])
    click(byLabel(`${REMOVE} A`))
    expect(editor.currentQuestion.solutions).toEqual([0, 2])
    click(button(UNDO))
    expect(editor.currentQuestion).toMatchObject({ answers: four, solutions: [1, 3] })
  })

  it("never end up with two right answers after a new one was marked", () => {
    mountEditor(<QuestionEditorAnswers />, [choice("Q", four, { solutions: [3] })])
    click(byLabel(`${REMOVE} D`))
    click(byLabel("quizz:markAnswerCorrectLabel"))
    click(button(UNDO))
    expect(editor.currentQuestion).toMatchObject({ answers: four, solutions: [0] })
  })

  it("offer no way back for a blank tile or once another one was added", () => {
    mountEditor(<QuestionEditorAnswers />, [choice("Q", ["Basel", "Bern", "Genf", ""])])
    click(byLabel(`${REMOVE} D`))
    expect(hasText(UNDO)).toBe(false)
    click(byLabel(`${REMOVE} C`))
    expect(hasText(UNDO)).toBe(true)
    // Two answers are the least.
    expect(findAll((p) => String(p["aria-label"]).startsWith(REMOVE))).toEqual([])
    click(button("quizz:addAnswerCountLabel"))
    expect(hasText(UNDO)).toBe(false)
  })
})

const ZONES = [{ x: 0.1, y: 0.1, w: 0.2, h: 0.2 }, { x: 0.6, y: 0.5, w: 0.2, h: 0.2 }]
const slot = (...options: string[]) => ({ options, correctIndex: 1 })
const Vokabel = () => <QuestionEditorVokabel onReplaced={() => {}} />
const forms: [string, () => ReactNode, Partial<Question> & Record<string, unknown>, string][] = [
  ["type-answer", QuestionEditorAcceptedAnswers, { acceptedAnswers: ["Bern", "Berne"] }, `${REMOVE} 1`],
  ["sentence-builder", QuestionEditorSentence, { chunks: ["a", "b", "c"] }, "quizz:sentenceBuilder.removeChunk 1"],
  ["fill-blank", QuestionEditorFillBlank, {
    segments: ["Die", "ist", "hier"], slots: [slot("a", "b"), slot("c", "d")],
  }, "quizz:fillBlank.removeSlot"],
  ["matching", QuestionEditorMatching, {
    leftItems: [{ label: "Hund", ...slot("a", "b") }, { label: "Kuh", ...slot("c", "d") }],
  }, "quizz:matching.removeItem"],
  ["drop-pin", QuestionEditorDropPin, {
    media: { type: "image", url: "/media/a.webp" }, hotspotSpace: "image", hotspots: ZONES,
  }, "dropPin.removeZone"],
  ["vokabelliste", Vokabel, {
    vokabel: { direction: "word-to-translation", rows: [{ word: "Hund", translation: "dog" }, { word: "", translation: "" }] },
  }, "quizz:vokabel.removeRow"],
]

it.each(forms)("the %s form gives back what was removed", (type, Form, fields, label) => {
  mountEditor(<Form />, [stored(type as Question["type"], fields)])
  const before = editor.currentQuestion

  click(byLabel(label))
  expect(editor.currentQuestion).not.toMatchObject(fields)
  click(button(UNDO))

  expect(editor.currentQuestion).toMatchObject(before)
})

it("brings a sequencing item back to its place in the order", () => {
  const items = ["a", "b", "c"].map((id) => ({ id, label: id.toUpperCase() }))
  mountEditor(<QuestionEditorSequencing />, [stored("sequencing", { items, correctOrder: ["b", "a", "c"] })])
  click(findAll((p) => p["aria-label"] === "quizz:sequencing.removeItem")[1])
  expect(editor.currentQuestion.correctOrder).toEqual(["b", "c"])
  click(button(UNDO))
  expect(editor.currentQuestion.correctOrder).toEqual(["b", "a", "c"])
  expect(editor.currentQuestion.items?.map(({ id }) => id).sort()).toEqual(["a", "b", "c"])
})

it("an option goes back to its own blank only", () => {
  const slots = [slot("a", "b"), slot("c", "d", "e")]
  mountEditor(<QuestionEditorFillBlank />, [stored("fill-blank", { segments: ["", "", ""], slots })])
  click(byLabel("quizz:fillBlank.removeOption 2"))
  expect(editor.currentQuestion.slots?.[1]).toEqual({ options: ["c", "e"], correctIndex: 0 })
  click(button(UNDO))
  expect(editor.currentQuestion.slots).toEqual(slots)

  click(byLabel("quizz:fillBlank.removeOption 2"))
  click(byLabel("quizz:fillBlank.removeSlot"))
  // Only the blank itself can come back: its option must not land in the one that moved up.
  expect(findAll((p) => p.children === UNDO)).toHaveLength(1)
})

it("keeps a right option that was chosen after the removal", () => {
  mountEditor(<QuestionEditorFillBlank />, [stored("fill-blank", { segments: ["", ""], slots: [slot("a", "b", "c")] })])
  const choose = (index: number) => perform(() => findAll((p) => p.type === "radio")[index].onChange())
  click(byLabel("quizz:fillBlank.removeOption 2"))
  choose(1)
  choose(0)
  click(button(UNDO))
  expect(editor.currentQuestion.slots?.[0]).toEqual({ options: ["a", "b", "c"], correctIndex: 0 })
})

it("keeps a sentence typed after a chunk was removed", () => {
  mountEditor(<QuestionEditorSentence />, [stored("sentence-builder", { chunks: ["a", "b", "c"] })])
  click(byLabel("quizz:sentenceBuilder.removeChunk 1"))
  change((p) => p["data-testid"] === "sentence-builder-sentence", "Der Hund bellt")
  click(button(UNDO))
  expect(editor.currentQuestion).toMatchObject({ chunks: ["a", "b", "c"], sentenceDraft: "Der Hund bellt" })
})

it("shows the sentence preview only for chunks with text", () => {
  mountEditor(<QuestionEditorSentence />, [stored("sentence-builder", { chunks: ["", ""] })])
  expect(hasText("quizz:sentenceBuilder.preview")).toBe(false)
  change((p) => p.placeholder === "quizz:sentenceBuilder.chunkPlaceholder", "Der Hund")
  expect(hasText("quizz:sentenceBuilder.preview")).toBe(true)
  expect(hasText("—")).toBe(false)
})

it("a new pair takes over the options, not the right one", () => {
  mountEditor(<QuestionEditorMatching />, [stored("matching", { leftItems: [{ label: "Hund", ...slot("wau", "miau") }] })])
  const addPair = () => click(find((p) => p["data-testid"] === "matching-add-item"))
  addPair()
  expect(editor.currentQuestion.leftItems?.[1]).toEqual({ label: "", options: ["wau", "miau"], correctIndex: -1 })
  expect(find((p) => p["data-testid"] === "matching-item-1-correct-0").checked).toBe(false)

  perform(() => editor.updateQuestion(0, { leftItems: [{ label: "", options: ["", ""], correctIndex: 0 }] }))
  addPair()
  expect(editor.currentQuestion.leftItems?.[1]).toEqual({ label: "", options: ["", ""], correctIndex: 0 })
})

it.each([["correct", "0,75", 0.75], ["tolerance", "0,5", 0.5]] as const)("reads a comma in the maths field %s", (field, typed, value) => {
  mountEditor(<QuestionEditorMathe />, [stored("mathematik", { correct: 4, tolerance: 0 })])
  const input = () => find((p) => p["data-testid"] === `mathe-${field}`)
  // A number field hands over an empty value or drops the comma, depending on the browser.
  expect(input()).toMatchObject({ type: "text", inputMode: "decimal" })
  perform(() => input().onChange({ target: { value: typed } }))
  expect(editor.currentQuestion[field]).toBe(value)
  expect(input().value).toBe(String(value))
})

it("shows a tiny stored tolerance as the decimal number the field accepts", () => {
  mountEditor(<QuestionEditorMathe />, [stored("mathematik", { correct: -0.75, tolerance: 1e-7 })])
  expect(find((p) => p["data-testid"] === "mathe-correct")).toMatchObject({ value: "-0.75", "aria-invalid": false })
  expect(find((p) => p["data-testid"] === "mathe-tolerance")).toMatchObject({ value: "0.0000001", "aria-invalid": false })
})

it.each([
  ["the field that was not there before", ["a"], ["a", "b", "c"], "b"],
  ["the entry field, which is used again", ["entry"], ["a", "entry"], "entry"],
  ["nothing without a new field", ["a"], ["a"], undefined],
])("after adding, the cursor goes to %s", (_case, before, after, expected) => {
  const moved: string[] = []
  const list = { querySelectorAll: vi.fn() }
  const fields = new Map(after.concat(before).map((name) => [name, {
    closest: () => list, focus: () => moved.push(name), matches: () => name === "entry",
  }]))
  list.querySelectorAll
    .mockReturnValueOnce(before.map((name) => fields.get(name)))
    .mockReturnValueOnce(after.map((name) => fields.get(name)))
  vi.stubGlobal("window", { ...window, requestAnimationFrame: (run: () => void) => run() })
  AddButton({ label: "Add" }).props.onClickCapture({ currentTarget: { closest: () => list } })
  expect(moved).toEqual(expected ? [expected] : [])
})

it("draws zones on images only", () => {
  mountEditor(<QuestionEditorDropPin />, [
    stored("drop-pin", { media: { type: "video", url: "/media/a.mp4" }, hotspotSpace: "image", hotspots: ZONES }),
  ])
  expect(findAll((p) => p["data-testid"] === "drop-pin-canvas")).toEqual([])
  expect(hasText("noAnswers.dropPin")).toBe(true)

  perform(() => editor.updateQuestion(0, { media: { type: "image", url: "/media/a.webp" } }))
  expect(findAll((p) => p["data-testid"] === "drop-pin-canvas")).toHaveLength(1)
})

describe("after a failed save", () => {
  let feedback: ComponentProps<typeof EditorFeedbackContext.Provider>["value"]
  const Feedback = ({ children }: { children: ReactNode }) => {
    const [issue, setIssue] = useState<EditorFieldIssue | null>(null)
    feedback = { ...useContext(EditorFeedbackContext), issue, setIssue }
    return <EditorFeedbackContext.Provider value={feedback}>{children}</EditorFeedbackContext.Provider>
  }
  const fail = (question: Question, ...path: PropertyKey[]) => {
    mountEditor(<Feedback><QuestionEditorAnswers /></Feedback>, [question])
    perform(() => feedback.setIssue({ questionId: editor.currentQuestion.id, path, message: "missing" }))
  }

  it.each([
    ["choice", [3]],
    ["multiple-select", [0, 3]],
  ] as const)("the blank marked answer of a %s question is named at its own field", (type, solutions) => {
    fail(choice("Q", ["Basel", "Bern", "Genf", ""], { type, solutions: [...solutions] }), "solutions")

    const message = "quizz:editor.emptyMarkedAnswer"
    expect(feedback.issue).toMatchObject({ path: ["answers", 3], message })
    const field = find((p) => p["data-testid"] === "answer-input-3")
    expect(findAll((p) => p.children === message).map((p) => p.id)).toEqual([field["data-field-message"]])
    expect(findAll((p) => p.role === "alert")).toEqual([])
  })

  it("a question without any mark keeps the general rule, now as an alarm", () => {
    const rule = () => find((p) => p.children === "errors:quizz.noSolution")
    mountEditor(<QuestionEditorAnswers />, [choice("Q", ["Basel", "Bern"], { solutions: [] })])
    expect(rule().role).toBe("status")
    cleanup()
    setupDom()

    fail(choice("Q", ["Basel", "Bern"], { solutions: [] }), "solutions")
    expect(feedback.issue).toMatchObject({ path: ["solutions"], message: "missing" })
    expect(rule().role).toBe("alert")
    expect(byLabel("quizz:markAnswerCorrectLabel")["data-field-message"]).toBe(rule().id)
  })

  it("only the field with the mistake shows the message", () => {
    fail(choice("Q", ["Basel", "Basel", "Genf"]), "answers", 1)
    const field = find((p) => p["data-testid"] === "answer-input-1")
    expect(findAll((p) => p.children === "missing").map((p) => p.id)).toEqual([field["data-field-message"]])
  })
})
