/**
 * Drives the real QuizzEditorProvider: every operation is called through
 * useQuizzEditor() and asserted on the state of the next render.
 */
import type { Question } from "@razzoozle/common/types/game"
import { createDomDocument } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import i18n from "i18next"
import { act, type ComponentProps } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, assert, beforeEach, describe, expect, it, vi } from "vitest"

import { planVokabelReplacement } from "../components/QuestionEditor/QuestionEditorVokabel"
import { QuizzEditorProvider, useQuizzEditor } from "./quizz-editor-context"

type InitialData = ComponentProps<typeof QuizzEditorProvider>["initialData"]

const choice = (question: string): Question => ({
  question,
  answers: ["a", "b"],
  solutions: [0],
  cooldown: 5,
  time: 20,
})

const typeAnswer = (question: string): Question => ({
  type: "type-answer",
  question,
  acceptedAnswers: ["x"],
  cooldown: 3,
  time: 10,
})

const quizz = (...titles: string[]): InitialData => ({
  id: "quiz-1",
  subject: "Tiere",
  questions: titles.map(choice),
})

let root: Root
let editor: ReturnType<typeof useQuizzEditor>

const Probe = () => {
  editor = useQuizzEditor()

  return null
}

const mount = (initialData?: InitialData) => {
  act(() => {
    root.render(
      <QuizzEditorProvider initialData={initialData}>
        <Probe />
      </QuizzEditorProvider>,
    )
  })
}

const titles = () => editor.questions.map((q) => q.question)
const ids = () => editor.questions.map((q) => q.id)

beforeEach(() => {
  const doc = createDomDocument()
  vi.stubGlobal("document", doc)
  vi.stubGlobal("window", doc.defaultView)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  root = createRoot(doc.createElement("div") as unknown as HTMLElement)
})

afterEach(() => {
  act(() => root.unmount())
  vi.unstubAllGlobals()
})

it("starts a new quiz with a blank title and tracks title edits", () => {
  mount()

  expect(editor.subject).toBe("")
  expect(editor.isDirty).toBe(false)

  act(() => editor.setSubject("Tiere"))
  expect(editor.isDirty).toBe(true)

  act(() => editor.setSubject(""))
  expect(editor.isDirty).toBe(false)
})

it("tracks cover edits through undo, reset and a late save acknowledgement", () => {
  mount({ ...quizz("A")!, cover: "rz:animals" })
  act(() => editor.setCover("rz:books"))
  expect(editor.isDirty).toBe(true)
  expect(editor.undoKind).toBe("cover")
  act(() => editor.undo())
  expect(editor.cover).toBe("rz:animals")
  expect(editor.isDirty).toBe(false)
  act(() => editor.setCover("/media/questions/map.png"))
  const sent = editor.createSnapshot()
  expect(JSON.parse(sent).cover).toBe("/media/questions/map.png")
  act(() => editor.setCover(null))
  act(() => editor.markSaved({ snapshot: sent }))
  expect(editor.isDirty).toBe(true)
  expect(JSON.parse(editor.createSnapshot())).not.toHaveProperty("cover")
  act(() => editor.undo("list"))
  expect(editor.isDirty).toBe(false)
})

describe("saving", () => {
  it("keeps edits made during the request unsaved", () => {
    mount(quizz("A", "B"))
    act(() => editor.updateQuestion(0, { question: "A2" }))
    const sent = editor.createSnapshot()

    act(() => editor.updateQuestion(1, { question: "B2" }))
    act(() => editor.markSaved({ updatedAt: "v2", snapshot: sent }))

    expect(editor.isDirty).toBe(true)
    expect(titles()).toEqual(["A2", "B2"])
    expect(editor.updatedAt).toBe("v2")

    // Undoing the late edit leads back to exactly the state the server has.
    act(() => editor.updateQuestion(1, { question: "B" }))
    expect(editor.isDirty).toBe(false)
  })

  it("is clean when nothing changed during the request", () => {
    mount(quizz("A"))
    act(() => editor.setSubject("Pflanzen"))
    const sent = editor.createSnapshot()

    act(() => editor.markSaved({ snapshot: sent }))

    expect(editor.isDirty).toBe(false)
  })

  it("adopts the server id and version of a new quiz", () => {
    mount()
    expect(editor.quizzId).toBeNull()
    expect(editor.updatedAt).toBeNull()

    act(() => editor.markSaved({ id: "new-id", updatedAt: "v1" }))

    expect(editor.quizzId).toBe("new-id")
    expect(editor.updatedAt).toBe("v1")
  })

  it("without an argument baselines the current state and keeps id and version", () => {
    mount({ ...quizz("A")!, updatedAt: "v1" })
    act(() => editor.updateQuestion(0, { question: "A2" }))
    expect(editor.isDirty).toBe(true)

    act(() => editor.markSaved())

    expect(editor.isDirty).toBe(false)
    expect(editor.quizzId).toBe("quiz-1")
    expect(editor.updatedAt).toBe("v1")
  })
})

describe("switching the loaded quiz", () => {
  it("starts over with the other quiz when initialData changes its id", () => {
    mount({ ...quizz("A", "B")!, updatedAt: "v1" })
    act(() => {
      editor.updateQuestion(0, { question: "A2" })
      editor.setCurrentIndex(1)
    })

    mount({ ...quizz("X")!, id: "quiz-2", subject: "Pflanzen" })

    expect(editor.quizzId).toBe("quiz-2")
    expect(editor.updatedAt).toBeNull()
    expect(editor.subject).toBe("Pflanzen")
    expect(titles()).toEqual(["X"])
    expect(editor.currentIndex).toBe(0)
    expect(editor.isDirty).toBe(false)
  })

  it("keeps the draft when the same quiz is delivered again", () => {
    mount(quizz("A"))
    act(() => editor.updateQuestion(0, { question: "A2" }))

    mount(quizz("A"))

    expect(titles()).toEqual(["A2"])
    expect(editor.isDirty).toBe(true)
  })

  it("keeps the draft when a new quiz adopts its server id", () => {
    mount()
    act(() => editor.updateQuestion(0, { question: "A" }))
    const sent = editor.createSnapshot()
    const [id] = ids()
    act(() => editor.updateQuestion(0, { question: "A2" }))

    act(() => editor.markSaved({ id: "new-id", snapshot: sent }))
    mount()

    expect(editor.quizzId).toBe("new-id")
    expect(ids()).toEqual([id])
    expect(titles()).toEqual(["A2"])
    expect(editor.isDirty).toBe(true)
  })

  it("keeps the draft when the saved new quiz is delivered as initialData", () => {
    mount()
    act(() => editor.insertQuestions(1, [choice("B")]))
    const sent = editor.createSnapshot()
    const before = ids()
    act(() => editor.updateQuestion(1, { question: "B2" }))
    act(() =>
      editor.markSaved({ id: "new-id", updatedAt: "v1", snapshot: sent }),
    )

    mount({ ...quizz("", "B")!, id: "new-id", updatedAt: "v1" })

    expect(editor.quizzId).toBe("new-id")
    expect(editor.updatedAt).toBe("v1")
    expect(ids()).toEqual(before)
    expect(titles()).toEqual(["", "B2"])
    expect(editor.currentIndex).toBe(1)
    expect(editor.isDirty).toBe(true)

    // The adopted id must not shield the draft from a real switch, nor back.
    mount({ ...quizz("X")!, id: "quiz-2" })
    expect(titles()).toEqual(["X"])

    mount({ ...quizz("", "B")!, id: "new-id" })
    expect(titles()).toEqual(["", "B"])
    expect(editor.isDirty).toBe(false)
  })

  it("ignores a late confirmation from the draft that was left", () => {
    mount()
    const { markSaved } = editor
    mount({ ...quizz("X")!, id: "quiz-2" })

    act(() => markSaved({ id: "new-id" }))
    mount({ ...quizz("A")!, id: "new-id" })

    expect(editor.quizzId).toBe("new-id")
    expect(titles()).toEqual(["A"])
  })
})

describe("updateQuestionById", () => {
  it("patches the same question after a reorder and ignores unknown ids", () => {
    mount(quizz("A", "B", "C"))
    const [idA] = ids()

    act(() => {
      editor.reorderQuestions(0, 2)
      editor.updateQuestionById(idA, { question: "A2" })
      editor.updateQuestionById("gone", { question: "X" })
    })

    expect(titles()).toEqual(["B", "C", "A2"])
    expect(ids()[2]).toBe(idA)
  })
})

describe("insertQuestions", () => {
  it("inserts complete questions unmixed with fresh ids and selects the first", () => {
    mount(quizz("A", "B"))
    const source = { ...typeAnswer("X"), id: "catalog-id" }

    act(() => editor.insertQuestions(1, [source, typeAnswer("Y")]))

    expect(titles()).toEqual(["A", "X", "Y", "B"])
    expect(editor.currentIndex).toBe(1)
    const { id, ...inserted } = editor.currentQuestion
    expect(inserted).toEqual(typeAnswer("X"))
    expect(id).not.toBe("catalog-id")
    expect(new Set(ids()).size).toBe(4)
  })

  it.each([
    [1.5, ["A", "X", "B"], 1],
    [-1, ["X", "A", "B"], 0],
    [Number.NaN, ["X", "A", "B"], 0],
    [Number.POSITIVE_INFINITY, ["A", "B", "X"], 2],
  ])("selects the inserted question for index %s", (index, expected, at) => {
    mount(quizz("A", "B"))

    act(() => editor.insertQuestions(index, [typeAnswer("X")]))

    expect(titles()).toEqual(expected)
    expect(editor.currentIndex).toBe(at)
    expect(editor.currentQuestion.question).toBe("X")
  })

  it("clamps the index and ignores an empty list", () => {
    mount(quizz("A"))

    act(() => editor.insertQuestions(99, [typeAnswer("X")]))
    expect(titles()).toEqual(["A", "X"])
    expect(editor.currentIndex).toBe(1)

    act(() => editor.insertQuestions(0, []))
    expect(titles()).toEqual(["A", "X"])
    expect(editor.currentIndex).toBe(1)
  })
})

describe("replaceQuestionWithMany", () => {
  it("replaces the only question", () => {
    mount(quizz("Liste"))

    act(() =>
      editor.replaceQuestionWithMany(ids()[0], [
        typeAnswer("X"),
        typeAnswer("Y"),
      ]),
    )

    expect(titles()).toEqual(["X", "Y"])
    expect(editor.currentIndex).toBe(0)
    const { id: _id, ...first } = editor.currentQuestion
    expect(first).toEqual(typeAnswer("X"))
  })

  it("leaves the neighbours behind it untouched", () => {
    mount(quizz("A", "Liste", "B", "C"))
    const before = editor.questions
    act(() => editor.setCurrentIndex(1))

    act(() =>
      editor.replaceQuestionWithMany(before[1].id, [
        typeAnswer("X"),
        typeAnswer("Y"),
      ]),
    )

    expect(titles()).toEqual(["A", "X", "Y", "B", "C"])
    expect(editor.questions[0]).toBe(before[0])
    expect(editor.questions[3]).toBe(before[2])
    expect(editor.questions[4]).toBe(before[3])
    expect(editor.currentQuestion.question).toBe("X")
  })

  it("keeps another selected question selected", () => {
    mount(quizz("Liste", "B", "C"))
    act(() => editor.setCurrentIndex(2))

    act(() =>
      editor.replaceQuestionWithMany(ids()[0], [
        typeAnswer("X"),
        typeAnswer("Y"),
      ]),
    )

    expect(editor.currentQuestion.question).toBe("C")
  })

  it("replaces a vocabulary list without overwriting the next question", () => {
    mount(quizz("A", "Liste", "B"))
    const before = editor.questions
    const plan = planVokabelReplacement(
      before[1]!.id,
      [
        { word: "Hund", translation: "chien" },
        { word: "Katze", translation: "chat" },
      ],
      "word-to-translation",
      { cooldown: 5, time: 20 },
    )
    assert(plan && "questions" in plan, "Expected a vocabulary replacement plan")
    act(() => editor.replaceQuestionWithMany(plan.id, plan.questions))
    expect(titles()).toEqual(["A", "Hund", "Katze", "B"])
    expect(editor.questions[0]!.id).toBe(before[0]!.id)
    expect(editor.questions[3]!.id).toBe(before[2]!.id)
    expect(editor.questions[1]!.type).toBe("type-answer")
    expect(editor.questions[2]!.acceptedAnswers).toEqual(["chat"])
  })

  it("ignores an empty list and unknown ids", () => {
    mount(quizz("A"))

    act(() => {
      editor.replaceQuestionWithMany(ids()[0], [])
      editor.replaceQuestionWithMany("gone", [typeAnswer("X")])
    })

    expect(titles()).toEqual(["A"])
  })
})

describe("duplicateQuestion", () => {
  it("preserves the answer marking when duplicating both marked and unmarked slides", () => {
    mount()
    act(() => editor.duplicateQuestion(editor.currentQuestion.id))
    expect(editor.currentQuestion.solutions).toEqual([])
    act(() => editor.updateQuestion(editor.currentIndex, { solutions: [1] }))
    act(() => editor.duplicateQuestion(editor.currentQuestion.id))
    expect(editor.currentQuestion.solutions).toEqual([1])
  })

  it("copies directly behind the source and selects the copy", () => {
    mount(quizz("A", "B", "C"))
    const [, idB] = ids()

    act(() => editor.duplicateQuestion(idB))

    expect(titles()).toEqual(["A", "B", "B", "C"])
    expect(editor.currentIndex).toBe(2)
    expect(editor.currentQuestion.id).not.toBe(idB)

    act(() =>
      editor.updateQuestionById(editor.currentQuestion.id, { question: "B2" }),
    )
    expect(titles()).toEqual(["A", "B", "B2", "C"])
  })
})

it("adding_inherits_time_and_points", () => {
  mount(quizz("A", "B"))
  act(() => {
    editor.updateQuestion(0, { cooldown: 9, time: 30, bonus: true })
    editor.addQuestion()
    editor.addQuestion("poll")
  })
  expect(titles()).toEqual(["A", "", "", "B"])
  expect(editor.questions[1]).toMatchObject({ cooldown: 9, time: 30, bonus: true, solutions: [] })
  expect(editor.currentQuestion).toMatchObject({ type: "poll", cooldown: 9, time: 30, solutions: [] })
  expect(editor.currentQuestion.bonus).toBeUndefined()
  expect(editor.currentQuestion.practice).toBeUndefined()
})

it("adding_matching_replaces_only_the_untouched_start_question", () => {
  mount()
  expect(editor.isDirty).toBe(false)
  act(() => editor.addQuestion("matching"))
  expect(editor.questions).toHaveLength(1)
  expect(editor.currentQuestion).toMatchObject({
    type: "matching",
    leftItems: [{ label: "", options: ["", ""], correctIndex: 0 }],
  })
  expect(editor.currentQuestion.answers).toBeUndefined()

  act(() => {
    editor.updateQuestion(0, { question: "Match the animals", practice: true })
    editor.addQuestion("matching")
  })
  expect(titles()).toEqual(["Match the animals", ""])
  expect(editor.currentIndex).toBe(1)
  expect(editor.currentQuestion).toMatchObject({ type: "matching", practice: true })
})

it("adding_boolean_uses_the_editor_language", async () => {
  await i18n.init({ lng: "fr", resources: { fr: { quizz: { boolean: { true: "Vrai", false: "Faux" } } } } })
  mount()
  act(() => editor.addQuestion("boolean"))
  expect(editor.currentQuestion.answers).toEqual(["Vrai", "Faux"])
})

it("apply_to_all_and_undo", () => {
  const initial = quizz("A", "B", "C", "D", "E", "F")!
  const types = ["choice", "poll", "word-cloud", "brainstorm", "confidence", "micro-lesson"] as const
  initial.questions = initial.questions.map((question, index) => ({ ...question, type: types[index], time: 20 + index }))
  mount(initial)

  act(() => editor.applyToQuestions("all", { time: 45, cooldown: 9, bonus: true, practice: false }))
  expect(editor.questions.map(({ time }) => time)).toEqual([45, 45, 45, 45, 45, 45])
  expect(editor.questions.map(({ cooldown }) => cooldown)).toEqual([9, 9, 9, 9, 9, 9])
  expect(editor.questions[0]).toMatchObject({ bonus: true, practice: false })
  for (const question of editor.questions.slice(1)) {
    expect(question.bonus).toBeUndefined()
    expect(question.practice).toBeUndefined()
  }
  expect(editor.undoKind).toBe("settings")
  act(() => editor.updateQuestion(0, { answers: ["Edited answer", "b"] }))
  act(() => editor.undo())
  expect(editor.questions.map(({ time }) => time)).toEqual([20, 21, 22, 23, 24, 25])
  expect(editor.questions.map(({ cooldown }) => cooldown)).toEqual([5, 5, 5, 5, 5, 5])
  expect(editor.questions[0]).toMatchObject({ answers: ["Edited answer", "b"] })
  expect(editor.questions[0].bonus).toBeUndefined()
  expect(editor.questions[0].practice).toBeUndefined()
  expect(editor.undoKind).toBeUndefined()
})

it("apply_to_selected_ids_and_undo_keeps_later_changes", () => {
  mount(quizz("A", "B", "C"))
  const [, second, third] = ids()
  act(() => editor.applyToQuestions([second, "missing", third, second], { time: 45, cooldown: 8 }))
  expect(editor.questions.map(({ time }) => time)).toEqual([20, 45, 45])
  act(() => editor.applyToQuestions([second], { time: 45 }))
  act(() => editor.updateQuestionById(second, { time: 60 }))
  act(() => editor.undo())
  expect(editor.questions.map(({ time }) => time)).toEqual([20, 60, 20])
  expect(editor.questions.map(({ cooldown }) => cooldown)).toEqual([5, 5, 5])
})

it("undoes the batch time while keeping a later individual scoring change", () => {
  const initial = quizz("A", "B")!
  initial.questions = initial.questions.map(question => ({ ...question, bonus: true }))
  mount(initial)
  act(() => editor.applyToQuestions("all", { time: 45, bonus: false, practice: true }))
  act(() => editor.updateQuestion(0, { bonus: false, practice: false }))
  act(() => editor.undo())
  expect(editor.questions[0]).toMatchObject({ time: 20, bonus: false, practice: false })
  expect(editor.questions[1]).toMatchObject({ time: 20, bonus: true })
})

it("restores disjoint deletions in place without rolling back edits to survivors", () => {
  mount(quizz("A", "B", "C", "D"))
  const original = ids()
  act(() => editor.removeQuestions([3, 1]))
  expect(editor.undoKind).toBe("deleteMany")
  act(() => editor.updateQuestion(1, { question: "C2" }))
  act(() => editor.undo())
  expect(titles()).toEqual(["A", "B", "C2", "D"])
  expect(ids()).toEqual(original)
  expect(editor.undoKind).toBeUndefined()
  expect(editor.isDirty).toBe(true)
})

it("undoes only the last structural change and keeps undo data out of snapshots", () => {
  mount(quizz("A", "B"))
  const original = editor.currentQuestion
  act(() => editor.updateQuestion(0, { ...typeAnswer("A"), answers: undefined, solutions: undefined }))
  expect(editor.undoKind).toBe("type")
  act(() => editor.setCurrentIndex(1))
  act(() => editor.undo())
  expect(editor.currentQuestion).toEqual(original)
  expect(editor.isDirty).toBe(false)
  act(() => editor.removeQuestion(0))
  expect(JSON.parse(editor.createSnapshot()).questions).toEqual([choice("B")])
  act(() => editor.duplicateQuestion(editor.currentQuestion.id))
  expect(editor.undoKind).toBe("duplicate")
  act(() => editor.undo())
  expect(titles()).toEqual(["B"])
  expect(editor.undoKind).toBeUndefined()
})

it("reverses only the move, keeping edits made after it", () => {
  mount(quizz("A", "B", "C"))
  const original = ids()
  act(() => editor.reorderQuestions(0, 2))
  act(() => editor.updateQuestion(2, { answers: ["new", "b"] }))
  expect(editor.undoKind).toBe("move")
  act(() => editor.undo())
  expect(ids()).toEqual(original)
  expect(editor.currentQuestion.answers).toEqual(["new", "b"])
  expect(editor.undoKind).toBeUndefined()
})

it("never discards edits to a copy when undoing duplication", () => {
  mount(quizz("A", "B"))
  act(() => editor.duplicateQuestion(editor.currentQuestion.id))
  act(() => editor.updateQuestion(1, { question: "edited copy" }))
  act(() => editor.undo())
  expect(titles()).toEqual(["A", "edited copy", "B"])
  expect(editor.undoKind).toBeUndefined()
})

it("list undo preserves the explicit type change offer and stops at a restored draft", () => {
  mount(quizz("A", "B"))
  act(() => editor.updateQuestion(0, { type: "poll" }))
  act(() => editor.reorderQuestions(0, 1))
  act(() => editor.undo("list"))
  expect(titles()).toEqual(["A", "B"])
  act(() => editor.undo("list"))
  expect(editor.currentQuestion.type).toBe("poll")
  expect(editor).toMatchObject({ undoKind: "type", undoIndex: 0 })
  act(() => editor.duplicateQuestion(editor.currentQuestion.id))
  act(() => editor.restoreQuestions([choice("Restored")]))
  act(() => editor.undo("list"))
  expect(titles()).toEqual(["Restored"])
  expect(editor.undoKind).toBeUndefined()
})

it("offers to undo a type change only until its question is edited again", () => {
  mount(quizz("A", "B"))
  const toTypeAnswer = () => editor.updateQuestion(0, { ...typeAnswer("A"), answers: undefined, solutions: undefined })
  act(toTypeAnswer)
  act(() => editor.updateQuestion(1, { question: "B2" }))
  expect(editor).toMatchObject({ undoKind: "type", undoIndex: 0 })

  act(() => editor.updateQuestion(0, { question: "A2", time: 60 }))
  expect(editor.undoKind).toBeUndefined()
  act(() => editor.undo())
  expect(editor.questions[0]).toMatchObject({ type: "type-answer", question: "A2", time: 60 })
})

it("keeps the offer while other questions come, go and move", () => {
  mount(quizz("A", "B", "C"))
  const { id } = editor.questions[1]
  const former = editor.questions[1]
  act(() => editor.updateQuestion(1, { type: "poll" }))
  act(() => editor.setCurrentIndex(0))
  act(() => editor.addQuestion())
  act(() => editor.duplicateQuestion(editor.questions[0].id))
  act(() => editor.insertQuestions(0, [choice("X")]))
  act(() => editor.reorderQuestions(4, 0))
  expect(titles()).toEqual(["B", "X", "A", "A", "", "C"])
  expect(editor).toMatchObject({ undoKind: "type", undoIndex: 0 })
  act(() => editor.reorderQuestions(0, 5))
  expect(editor.undoIndex).toBe(5)
  act(() => editor.undo())
  expect(editor.questions[5]).toEqual(former)
  expect(editor.currentIndex).toBe(5)

  act(() => editor.updateQuestion(5, { type: "poll" }))
  act(() => { editor.replaceQuestionWithMany(id, [choice("Y")]) })
  expect(editor.undoKind).toBeUndefined()
})

it("offers no undo for a type change once that change is saved", () => {
  mount(quizz("A", "B"))
  act(() => editor.updateQuestion(0, { type: "poll" }))
  act(() => editor.markSaved())
  expect(editor.undoKind).toBeUndefined()

  // Other edits made during the request do not keep a saved change open.
  act(() => editor.updateQuestion(0, { type: "choice" }))
  const sent = { snapshot: editor.createSnapshot(), questionIds: ids() }
  act(() => editor.updateQuestion(1, { question: "B2" }))
  act(() => editor.markSaved(sent))
  expect(editor.undoKind).toBeUndefined()

  // Changed during the request, so not saved yet.
  const before = { snapshot: editor.createSnapshot(), questionIds: ids() }
  act(() => editor.updateQuestion(0, { type: "poll" }))
  act(() => editor.markSaved(before))
  expect(editor.undoKind).toBe("type")

  act(() => editor.removeQuestion(1))
  act(() => editor.markSaved())
  expect(editor.undoKind).toBe("delete")
})

it("keeps undo when an identical question was saved but the edited one was not", () => {
  const initial = quizz("Same question", "Same question")!
  initial.questions = initial.questions.map((question) => ({ ...question, type: "poll" }))
  mount(initial)
  act(() => editor.updateQuestion(1, { type: "choice" }))
  const sent = { snapshot: editor.createSnapshot(), questionIds: editor.questions.map(({ id }) => id) }
  act(() => editor.updateQuestion(1, { type: "poll" }))
  expect(editor.undoKind).toBe("type")
  act(() => editor.markSaved(sent))
  expect(editor.undoKind).toBe("type")
  act(() => editor.undo())
  expect(editor.questions[1].type).toBe("choice")
})

it("has nothing to undo after a type change of a blank question, but keeps an open deletion", () => {
  mount(quizz("A", "B", "C"))
  act(() => editor.updateQuestion(0, { type: "poll" }, true))
  expect(editor.undoKind).toBeUndefined()

  act(() => editor.removeQuestion(2))
  act(() => editor.updateQuestion(1, { type: "poll" }, true))
  expect(editor.undoKind).toBe("delete")
})

describe("removing", () => {
  it("never empties the quiz when two removals land in one update", () => {
    mount(quizz("A", "B"))

    act(() => {
      editor.removeQuestion(0)
      editor.removeQuestion(0)
    })

    expect(titles()).toEqual(["B"])
    expect(editor.currentQuestion.question).toBe("B")
  })

  it("sees questions added in the same update", () => {
    mount(quizz("A"))

    act(() => {
      editor.insertQuestions(1, [typeAnswer("X"), typeAnswer("Y")])
      editor.removeQuestions([0, 1])
    })

    expect(titles()).toEqual(["Y"])
    expect(editor.currentIndex).toBe(0)
  })

  it("keeps the lowest slide when all are selected and tracks the current one", () => {
    mount(quizz("A", "B", "C", "D"))
    act(() => editor.setCurrentIndex(3))

    act(() => editor.removeQuestions([0, 1, 1, 99]))
    expect(titles()).toEqual(["C", "D"])
    expect(editor.currentQuestion.question).toBe("D")

    act(() => editor.removeQuestions([0, 1]))
    expect(titles()).toEqual(["C"])
    expect(editor.currentIndex).toBe(0)
  })
})
