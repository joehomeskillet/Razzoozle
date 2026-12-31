import { EVENTS } from "@razzoozle/common/constants"
import type { Question } from "@razzoozle/common/types/game"
import { QuizzEditorProvider } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { adoptPendingEntry } from "@razzoozle/web/features/quizz/pendingEntry"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import QuestionEditorAIAssist from "../QuestionEditorAIAssist"
import {
  button,
  choice,
  cleanup,
  click,
  editor,
  emitted,
  find,
  findAll,
  fire,
  hasText,
  mountEditor,
  perform,
  render,
  setupDom,
} from "./editorHarness"

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
const managerStore = vi.hoisted(() => ({ config: { textAiConfigured: undefined as boolean | undefined } }))

vi.mock("react-hot-toast", () => ({ default: toast }))
vi.mock("@razzoozle/web/features/game/stores/manager", () => ({
  useManagerStore: (select: (state: typeof managerStore) => unknown) => select(managerStore),
}))
vi.mock("react-i18next", async () => (await import("./editorHarness")).i18nMock)
vi.mock(
  "@razzoozle/web/features/game/contexts/socket-context",
  async () => (await import("./editorHarness")).socketContextMock,
)
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => vi.fn() }))
vi.mock("@razzoozle/web/components/manager/DialogPanel", () => ({
  default: ({ open, children }: { open: boolean; children: ReactNode }) =>
    open ? <div>{children}</div> : null,
}))

const { AI } = EVENTS
const FROM_TOPIC = "manager:ai.generate.requestQuestion"
const DISTRACTORS = "manager:ai.generate.requestDistractors"
const APPLY = "manager:ai.generate.preview.replaceQuestion"

const generate = () => {
  click(button("manager:ai.generate.title"))
  perform(() =>
    find(
      (p) => p.placeholder === "manager:ai.generate.topicPlaceholder",
    ).onChange({ target: { value: "Tiere" } }),
  )
  click(button(FROM_TOPIC))
}

beforeEach(() => {
  vi.clearAllMocks()
  managerStore.config.textAiConfigured = true
  setupDom()
})
afterEach(cleanup)

describe("QuestionEditorAIAssist", () => {
  it.each([false, undefined])("hides AI unless a text provider is configured (%s)", (configured) => {
    managerStore.config.textAiConfigured = configured
    mountEditor(<QuestionEditorAIAssist />, [choice("A")])

    expect(findAll((p) => p["aria-haspopup"] === "dialog")).toEqual([])
    expect(findAll((p) => p.children === FROM_TOPIC)).toEqual([])
    expect(emitted(AI.GENERATE_QUESTION)).toEqual([])
  })

  it("caps a request at the fillable slots and skips stale suggestions when all slots are filled", () => {
    mountEditor(<QuestionEditorAIAssist />, [choice("A", ["a", "b", "", "d"])])
    click(button("manager:ai.generate.title"))
    click(button(DISTRACTORS))
    expect(emitted(AI.GENERATE_DISTRACTORS)).toEqual([
      { question: "A", correct: "a", count: 1, language: "fr" },
    ])

    perform(() => editor.updateQuestion(0, { answers: ["a", "b", "c", "d"] }))
    fire(AI.DISTRACTORS_GENERATED, { distractors: ["KI"] })

    expect(hasText("manager:ai.generate.preview.noChanges")).toBe(true)
    expect(editor.currentQuestion.answers).toEqual(["a", "b", "c", "d"])
    expect(toast.success).not.toHaveBeenCalled()
    click(button("manager:ai.generate.preview.discard"))
    expect(button(DISTRACTORS).disabled).toBe(true)
  })

  it("does not apply a whole question identical to the current content", () => {
    const question = choice("A")
    mountEditor(<QuestionEditorAIAssist />, [question])
    generate()
    fire(AI.QUESTION_GENERATED, { question: { ...question, type: "choice", time: 5 } })

    expect(hasText("manager:ai.generate.preview.noChanges")).toBe(true)
    expect(findAll((p) => p.children === APPLY)).toEqual([])
    expect(editor.currentQuestion.time).toBe(20)
    expect(toast.success).not.toHaveBeenCalled()
  })

  it("adds distractors only to empty unmarked tiles and keeps the solutions", () => {
    mountEditor(<QuestionEditorAIAssist />, [choice("A", ["a", "", "c", ""], {
      type: "multiple-select", solutions: [0, 2],
    })])
    click(button("manager:ai.generate.title"))
    click(button(DISTRACTORS))
    fire(AI.DISTRACTORS_GENERATED, { distractors: [" c ", "b"] })
    click(button("manager:ai.generate.preview.fillAnswers"))

    expect(editor.currentQuestion.answers).toEqual(["a", "b", "c", ""])
    expect(editor.currentQuestion.solutions).toEqual([0, 2])
    expect(toast.success).toHaveBeenCalledExactlyOnceWith("manager:ai.generate.applied")
  })
  it("shows and applies a suggestion only for its own question", () => {
    mountEditor(<QuestionEditorAIAssist />, [choice("A"), choice("B")])
    generate()

    perform(() => editor.setCurrentIndex(1))
    fire(AI.QUESTION_GENERATED, { question: choice("KI", ["x", "y"], { solutions: [1] }) })
    expect(hasText("KI")).toBe(false)

    perform(() => editor.setCurrentIndex(0))
    click(button(APPLY))
    expect(editor.questions.map((q) => q.question)).toEqual(["KI", "B"])
    expect(editor.currentQuestion.solutions).toEqual([1])
  })

  it("requires a marked answer before asking AI for distractors", () => {
    mountEditor(<QuestionEditorAIAssist />, [choice("A", ["a", "b"], { solutions: [] })])
    click(button("manager:ai.generate.title"))
    expect(button(DISTRACTORS).disabled).toBe(true)
    expect(emitted(AI.GENERATE_DISTRACTORS)).toEqual([])
  })

  it("does not apply a suggestion after the type changed", () => {
    mountEditor(<QuestionEditorAIAssist />, [choice("A")])
    generate()
    fire(AI.QUESTION_GENERATED, { question: choice("KI") })

    perform(() => editor.updateQuestion(0, { type: "poll" }))

    expect(hasText("manager:ai.generate.preview.typeChanged")).toBe(true)
    expect(findAll((p) => p.children === APPLY)).toEqual([])
  })

  it.each([
    { currentSpace: "image", suggestedSpace: undefined, expectedSpace: "image" },
    { currentSpace: "frame", suggestedSpace: undefined, expectedSpace: "frame" },
    { currentSpace: "frame", suggestedSpace: "image", expectedSpace: "image" },
  ] as const)("keeps the selected drop-pin image and uses $expectedSpace coordinates", ({
    currentSpace,
    suggestedSpace,
    expectedSpace,
  }) => {
    const media = { type: "image", url: "/media/questions/map.webp" } as const
    const hotspots = [{ x: 0.1, y: 0.2, w: 0.3, h: 0.4 }]
    mountEditor(<QuestionEditorAIAssist />, [{
      question: "Select a city",
      type: "drop-pin",
      media,
      hotspotSpace: currentSpace,
      time: 20,
      cooldown: 5,
    }])
    generate()
    fire(AI.QUESTION_GENERATED, {
      question: {
        question: "Select Zurich",
        type: "drop-pin",
        media: { type: "image", url: "/media/placeholder-map.webp" },
        hotspotSpace: suggestedSpace,
        hotspots,
      },
    })
    click(button(APPLY))

    expect(editor.currentQuestion).toMatchObject({
      question: "Select Zurich",
      media,
      hotspots,
      hotspotSpace: expectedSpace,
    })
  })

  const applyTo = (current: Partial<Question>, suggestion: Partial<Question>) => {
    mountEditor(<QuestionEditorAIAssist />, [{ question: "Q", time: 20, cooldown: 5, ...current }])
    return () => {
      generate()
      fire(AI.QUESTION_GENERATED, { question: { question: "KI", type: current.type, ...suggestion } })
      click(button(APPLY))
    }
  }

  it("uses the editor's boolean translations when applying a suggestion", () => {
    const answers = ["quizz:boolean.true", "quizz:boolean.false"]
    mountEditor(<QuestionEditorAIAssist />, [choice("Q", answers, { type: "boolean", solutions: [0] })])
    generate()
    fire(AI.QUESTION_GENERATED, { question: choice("KI", ["True", "False"], { type: "boolean", solutions: [1] }) })

    expect(answers.every(hasText)).toBe(true)
    click(button(APPLY))
    expect(editor.currentQuestion).toMatchObject({ question: "KI", answers, solutions: [1] })
  })

  it("replaces the sentence and what was typed for it", () => {
    const chunks = ["Der", "Hund", "bellt"]
    const apply = applyTo({ type: "sentence-builder", chunks: ["Ich", "bin", "da"] }, { chunks })
    perform(() => editor.updateQuestion(0, { sentenceDraft: "Ich gehe heim" }))
    apply()
    expect(editor.currentQuestion).toMatchObject({ question: "KI", chunks, sentenceDraft: undefined })
  })

  it.each([
    ["sentenceDraft", { type: "sentence-builder", chunks: ["Der", "Hund"] }],
    ["sequencingDraft", { type: "sequencing", items: [{ id: "1", label: "Frühling" }], correctOrder: ["1"] }],
  ] as const)("replaces an open entry even with the content the question already has (%s)", (draft, content) => {
    const same = { question: "Q", ...content } as unknown as Partial<Question>
    const apply = applyTo(same, same)
    perform(() => editor.updateQuestion(0, { [draft]: "Puppe" }))
    apply()
    expect(editor.currentQuestion).toMatchObject({ ...content, [draft]: undefined })
  })

  it("does not add an item typed before to the suggested order", () => {
    const items = [{ id: "1", label: "Frühling" }, { id: "2", label: "Sommer" }]
    const apply = applyTo({ type: "sequencing", items: [], correctOrder: [] }, { items, correctOrder: ["1", "2"] })
    perform(() => editor.updateQuestion(0, { sequencingDraft: "Puppe" }))
    apply()
    expect(adoptPendingEntry(editor.currentQuestion).question.items).toEqual(items)
  })

  it("keeps step and unit of a slider unless the suggestion names them", () => {
    const slider = { type: "slider", min: 0, max: 10, correct: 5, step: 1, unit: "Stück" } as const
    applyTo(slider, { min: 0, max: 20, correct: 8 })()
    expect(editor.currentQuestion).toMatchObject({ max: 20, correct: 8, step: 1, unit: "Stück" })
    cleanup()
    setupDom()
    applyTo(slider, { min: 0, max: 20, correct: 8, step: 2, unit: "kg" })()
    expect(editor.currentQuestion).toMatchObject({ step: 2, unit: "kg" })
  })

  it("keeps how strictly answers are compared", () => {
    applyTo({ type: "type-answer", acceptedAnswers: ["Bern"], matchMode: "exact" }, {
      acceptedAnswers: ["Genf"], matchMode: "normalized",
    })()
    expect(editor.currentQuestion).toMatchObject({ acceptedAnswers: ["Genf"], matchMode: "exact" })
  })

  it("does not offer AI assistance on the public submission editor", () => {
    render(
      <QuizzEditorProvider isManager={false}>
        <QuestionEditorAIAssist />
      </QuizzEditorProvider>,
    )

    expect(findAll((p) => p["aria-haspopup"] === "dialog")).toEqual([])
  })

  it("releases the request lock when the server rejects the manager session", () => {
    mountEditor(<QuestionEditorAIAssist />, [choice("A")])
    generate()
    expect(button("manager:ai.generate.generating").disabled).toBe(true)

    fire(EVENTS.MANAGER.UNAUTHORIZED)

    expect(button(FROM_TOPIC).disabled).toBe(false)
    click(button(FROM_TOPIC))
    expect(emitted(AI.GENERATE_QUESTION)).toHaveLength(2)
  })

  it("sends the interface language with both requests", () => {
    mountEditor(<QuestionEditorAIAssist />, [choice("A")])
    generate()
    expect(emitted(AI.GENERATE_QUESTION)).toEqual([
      { topic: "Tiere", type: "choice", language: "fr" },
    ])

    fire(AI.ERROR, "errors:ai.generationFailed")
    click(button(DISTRACTORS))
    expect(emitted(AI.GENERATE_DISTRACTORS)).toEqual([
      { question: "A", correct: "a", count: 2, language: "fr" },
    ])
  })

  it("uses the question-specific message when text AI is unavailable", () => {
    mountEditor(<QuestionEditorAIAssist />, [choice("A")])
    generate()

    fire(AI.ERROR, "errors:ai.notConfigured")

    expect(hasText("manager:ai.generate.notConfigured")).toBe(true)
    expect(emitted(AI.GENERATE_QUESTION)).toHaveLength(1)
  })

  it.each(["word-cloud", "brainstorm", "confidence", "micro-lesson"] as const)(
    "is hidden for %s, which the server cannot generate",
    (type) => {
      mountEditor(<QuestionEditorAIAssist />, [
        choice("A", ["a", "b"], { type }),
      ])

      expect(findAll((p) => p["aria-haspopup"] === "dialog")).toEqual([])
    },
  )

  it("previews types without answer tiles and offers no distractors", () => {
    const matching: Question = {
      type: "matching",
      question: "Ordne zu",
      leftItems: [{ label: "Hund", options: ["miau", "wau"], correctIndex: 1 }],
      cooldown: 5,
      time: 20,
    }
    mountEditor(<QuestionEditorAIAssist />, [matching])
    generate()
    fire(AI.QUESTION_GENERATED, {
      question: { ...matching, leftItems: [{ correctIndex: 1, options: ["miau", "wau"], label: "Hund" }] },
    })

    expect(hasText("Hund → wau")).toBe(true)
    expect(hasText("manager:ai.generate.preview.noChanges")).toBe(true)
    expect(findAll((p) => p.children === DISTRACTORS)).toEqual([])
  })

  it("keeps the existing slide time and cooldown when applying a generated question", () => {
    mountEditor(<QuestionEditorAIAssist />, [
      choice("A", ["a", "b"], { time: 45, cooldown: 12 }),
    ])
    generate()
    fire(AI.QUESTION_GENERATED, {
      question: {
        type: "choice",
        question: "KI",
        answers: ["x", "y"],
        solutions: [1],
        time: 20,
        cooldown: 5,
      },
    })
    click(button(APPLY))

    expect(editor.currentQuestion).toMatchObject({
      question: "KI",
      answers: ["x", "y"],
      solutions: [1],
      time: 45,
      cooldown: 12,
    })
  })
})
