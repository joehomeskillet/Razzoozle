import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { button, byLabel, choice, cleanup, click, editor, find, findAll, mountEditor, setupDom } from "../__tests__/editorHarness"
import { validateEditorQuiz } from "../QuizzEditorHeader"
import QuestionEditorMatching from "./QuestionEditorMatching"

vi.mock("react-i18next", async () => (await import("../__tests__/editorHarness")).i18nMock)
vi.mock("@razzoozle/web/components/Markdown", async (importOriginal) => ({
  ...await importOriginal<typeof import("@razzoozle/web/components/Markdown")>(),
  default: () => null,
}))

beforeEach(setupDom)
afterEach(cleanup)

it("a repeated shared choice points to the term that uses it", () => {
  const leftItems = ["Bern", "Uri"].map((label, correctIndex) => ({ label, options: ["Bern", "Bern"], correctIndex }))
  const question = choice("Q", [], { type: "matching", leftItems })
  const { errors } = validateEditorQuiz({ subject: "Kantone", themeId: "", questions: [question] })
  expect(errors.get(0)).toEqual({ path: ["leftItems", 1, "correctIndex"], message: "errors:quizz.duplicateAnswer" })
})

it("QuestionEditorMatching opens old lists without dirtying them and copies the last list", () => {
  const leftItems = ["Tessin", "Bern"].map((label, i) => ({
    label, options: Array.from({ length: 12 }, (_, j) => String(i * 12 + j)), correctIndex: i + 2,
  }))
  mountEditor(<QuestionEditorMatching />, [choice("Q", [], { type: "matching", leftItems })])
  expect(editor.isDirty).toBe(false)
  expect(find(p => p["data-testid"] === "matching-match-1").defaultValue).toBe("15")
  expect(findAll(p => p.type === "radio")).toHaveLength(0)
  click(button("quizz:matching.addItem"))
  expect(editor.currentQuestion.leftItems).toEqual([...leftItems, { label: "", options: leftItems[1].options, correctIndex: -1 }])
})

it("the remove button carries the number of its field", () => {
  const leftItems = [{ label: "Bern", options: ["Bär", "Stier", "Löwe"], correctIndex: 0 }]
  mountEditor(<QuestionEditorMatching />, [choice("Q", [], { type: "matching", leftItems })])
  expect(byLabel("quizz:matching.distractor 1").defaultValue).toBe("Stier")
  click(byLabel("quizz:matching.removeOption 1"))
  expect(editor.currentQuestion.leftItems?.[0].options).toEqual(["Bär", "Löwe"])
})

it("QuestionEditorMatching restores removed shared answers and their indices", () => {
  const leftItems = ["Bern", "Uri"].map((label, i) => ({ label, options: ["A", "B", "C"], correctIndex: 2 - i }))
  mountEditor(<QuestionEditorMatching />, [choice("Q", [], { type: "matching", leftItems })])
  click(byLabel("quizz:matching.removeOption 1"))
  expect(editor.currentQuestion.leftItems?.map(item => item.correctIndex)).toEqual([1, 0])
  click(button("quizz:editor.undo"))
  expect(editor.currentQuestion.leftItems).toEqual(leftItems)
  click(byLabel("quizz:matching.removeItem"))
  expect(editor.currentQuestion.leftItems).toEqual([{ label: "Uri", options: ["A", "B"], correctIndex: 1 }])
  click(button("quizz:editor.undo"))
  expect(editor.currentQuestion.leftItems).toEqual(leftItems)
})
