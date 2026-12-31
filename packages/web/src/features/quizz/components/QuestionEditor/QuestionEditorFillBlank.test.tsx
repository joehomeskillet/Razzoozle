import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { slotValidator } from "@razzoozle/common/validators/quizz"
import { button, byLabel, choice, cleanup, click, editor, find, findAll, mountEditor, perform, setupDom } from "../__tests__/editorHarness"
import QuestionEditorFillBlank from "./QuestionEditorFillBlank"

vi.mock("react-i18next", async () => (await import("../__tests__/editorHarness")).i18nMock)
vi.mock("@razzoozle/web/components/Markdown", async (importOriginal) => ({
  ...await importOriginal<typeof import("@razzoozle/web/components/Markdown")>(),
  default: () => null,
}))

beforeEach(setupDom)
afterEach(cleanup)

it("keeps a saved distractor matching another gap's solution when the text is edited", () => {
  const slots = [
    { options: ["Bern", "Basel"], correctIndex: 0 },
    { options: ["Basel"], correctIndex: 0 },
  ]
  mountEditor(<QuestionEditorFillBlank />, [choice("Q", [], { type: "fill-blank", segments: ["", " und ", ""], slots })])
  expect(find(p => p["data-testid"] === "fillblank-slot-0-opt-1").defaultValue).toBe("Basel")
  perform(() => byLabel("quizz:fillBlank.sentence").onChange({ target: { value: "[Bern] und [Basel]." } }))
  expect(editor.currentQuestion.slots?.[0]).toEqual(slots[0])
  expect(editor.currentQuestion.segments).toEqual(["", " und ", "."])
})

it.each([
  ["Kater", ["Maus", "Kater"]],
  ["Maus", ["Maus", "Katze"]],
])("saves and displays distinct choices after renaming a stored solution to %s", (solution, otherChoices) => {
  const slots = [
    { options: ["Maus", "Katze", "Hund"], correctIndex: 1 },
    { options: ["Maus", "Katze"], correctIndex: 0 },
  ]
  const create = vi.spyOn(document, "createElement")
  mountEditor(<QuestionEditorFillBlank />, [choice("Q", [], { type: "fill-blank", segments: ["Die ", " jagt die ", "."], slots })])
  const field = create.mock.results.map(result => result.value).find(node => node.tagName === "TEXTAREA") as HTMLTextAreaElement
  create.mockRestore()
  perform(() => {
    const caret = "Die [".length + solution.length
    Object.assign(field, { value: `Die [${solution}] jagt die [Maus].`, selectionStart: caret, selectionEnd: caret })
    const listener = vi.mocked(field, { deep: true }).addEventListener.mock.calls.find(([type]) => type === "input")?.[1] as EventListener
    listener(new Event("input"))
  })
  const edited = editor.currentQuestion.slots!
  expect(edited.map(slot => slotValidator.safeParse(slot).success)).toEqual([true, true])
  expect(edited[0].options[edited[0].correctIndex]).toBe(solution)
  expect(edited[0].options).toContain("Hund")
  expect(edited[1].options).toEqual(otherChoices)
  expect(find(p => p["data-testid"] === "fillblank-slot-1-opt-1").defaultValue).toBe(otherChoices[1])
})

it("keeps a cleared solution's previous wording across distractor edits and undo", () => {
  const slots = [
    { options: ["Hund", "Katze"], correctIndex: 1 },
    { options: ["Maus", "Katze", "Fuchs"], correctIndex: 0 },
  ]
  const original = "Die [Katze] jagt die [Maus]."
  const cleared = "Die [] jagt die [Maus]."
  const create = vi.spyOn(document, "createElement")
  mountEditor(<QuestionEditorFillBlank />, [choice("Q", [], { type: "fill-blank", segments: ["Die ", " jagt die ", "."], slots })])
  const fields = create.mock.results.map(result => result.value)
  const sentence = fields.find(node => node.tagName === "TEXTAREA") as HTMLTextAreaElement
  const distractor = fields.find(node => node.getAttribute("data-testid") === "fillblank-slot-1-opt-2") as HTMLInputElement
  create.mockRestore()

  const input = (field: HTMLInputElement | HTMLTextAreaElement, value: string, caret: number, inputType = "insertText") => {
    field.setSelectionRange ??= vi.fn()
    const listener = vi.mocked(field.addEventListener).mock.calls.find(([type]) => type === "input")?.[1] as EventListener
    perform(() => {
      Object.assign(field, { value, selectionStart: caret, selectionEnd: caret })
      listener(Object.assign(new Event("input"), { inputType }))
    })
  }

  input(sentence, cleared, "Die [".length)
  input(distractor, "Wolf", 4)
  expect(editor.currentQuestion.slots).toEqual([
    { options: ["Hund", ""], correctIndex: 1 },
    { options: ["Maus", "Katze", "Wolf"], correctIndex: 0 },
  ])
  input(sentence, "Die [Kater] jagt die [Maus].", "Die [Kater".length)
  expect(editor.currentQuestion.slots).toEqual([
    { options: ["Hund", "Kater"], correctIndex: 1 },
    { options: ["Maus", "Kater", "Wolf"], correctIndex: 0 },
  ])
  expect(find(p => p["data-testid"] === "fillblank-slot-1-opt-1").value).toBe("Kater")

  input(sentence, cleared, "Die [".length, "historyUndo")
  expect(editor.currentQuestion.slots?.[1].options).toEqual(["Maus", "Katze", "Wolf"])
  input(distractor, "Fuchs", 5, "historyUndo")
  expect(editor.currentQuestion.slots?.[1]).toEqual(slots[1])
  input(sentence, original, "Die [Katze".length, "historyUndo")
  expect(editor.currentQuestion.slots).toEqual(slots)
  expect(editor.isDirty).toBe(false)
})

it("the remove button carries the number of its field", () => {
  const slots = [{ options: ["die", "der", "das"], correctIndex: 1 }]
  mountEditor(<QuestionEditorFillBlank />, [choice("Q", [], { type: "fill-blank", segments: ["", " Hund"], slots })])
  expect(byLabel("quizz:matching.distractor 2").defaultValue).toBe("das")
  click(byLabel("quizz:fillBlank.removeOption 2"))
  expect(editor.currentQuestion.slots).toEqual([{ options: ["die", "der"], correctIndex: 1 }])
})

it("QuestionEditorFillBlank keeps the solution index on removal and undo in the second gap", () => {
  const slots = [
    { options: ["der", "die"], correctIndex: 0 },
    { options: ["1,5", "\\(f(x, y)\\)", "der"], correctIndex: 2 },
  ]
  const segments = ["[1] ", " und ", "."]
  mountEditor(<QuestionEditorFillBlank />, [choice("Q", [], { type: "fill-blank", segments, slots })])
  expect(editor.isDirty).toBe(false)
  expect(byLabel("quizz:fillBlank.sentence").defaultValue).toBe("[1] [der] und [der].")
  expect(find(p => p["data-testid"] === "fillblank-slot-1-opt-1").defaultValue).toBe("f(x, y)")
  // Every gap counts its options from 1.
  click(findAll(p => p["aria-label"] === "quizz:fillBlank.removeOption 1")[1])
  expect(editor.currentQuestion.slots).toEqual([slots[0], { options: ["\\(f(x, y)\\)", "der"], correctIndex: 1 }])
  click(button("quizz:editor.undo"))
  expect(editor.currentQuestion).toMatchObject({ slots, segments })
})
