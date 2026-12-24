import { EVENTS } from "@razzoozle/common/constants"
import type { Question } from "@razzoozle/common/types/game"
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
  setupDom,
} from "./editorHarness"

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))

vi.mock("react-hot-toast", () => ({ default: toast }))
vi.mock("react-i18next", async () => (await import("./editorHarness")).i18nMock)
vi.mock(
  "@razzoozle/web/features/game/contexts/socket-context",
  async () => (await import("./editorHarness")).socketContextMock,
)
vi.mock("motion/react", () => ({
  motion: {
    div: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  },
  useReducedMotion: () => true,
}))
vi.mock("@razzoozle/web/components/manager/DialogPanel", () => ({
  default: ({ open, children }: { open: boolean; children: ReactNode }) =>
    open ? <div>{children}</div> : null,
}))

const { AI } = EVENTS
const FROM_TOPIC = "manager:ai.generate.fromTopic"
const DISTRACTORS = "manager:ai.generate.distractors"
const APPLY = "manager:ai.generate.preview.apply"

const generate = () => {
  click(button("manager:ai.generate.title"))
  perform(() =>
    find(
      (p) => p.placeholder === "manager:ai.generate.topicPlaceholder",
    ).onChange({ target: { value: "Tiere" } }),
  )
  click(button(FROM_TOPIC))
}

beforeEach(setupDom)
afterEach(cleanup)

describe("QuestionEditorAIAssist", () => {
  it("shows and applies a suggestion only for its own question", () => {
    mountEditor(<QuestionEditorAIAssist />, [choice("A"), choice("B")])
    generate()

    perform(() => editor.setCurrentIndex(1))
    fire(AI.QUESTION_GENERATED, { question: choice("KI", ["x", "y"]) })
    expect(hasText("KI")).toBe(false)

    perform(() => editor.setCurrentIndex(0))
    click(button(APPLY))
    expect(editor.questions.map((q) => q.question)).toEqual(["KI", "B"])
  })

  it("does not apply a suggestion after the type changed", () => {
    mountEditor(<QuestionEditorAIAssist />, [choice("A")])
    generate()
    fire(AI.QUESTION_GENERATED, { question: choice("KI") })

    perform(() => editor.updateQuestion(0, { type: "poll" }))

    expect(hasText("manager:ai.generate.preview.typeChanged")).toBe(true)
    expect(findAll((p) => p.children === APPLY)).toEqual([])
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
      { question: "A", correct: "a", count: 3, language: "fr" },
    ])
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
    fire(AI.QUESTION_GENERATED, { question: matching })

    expect(hasText("Hund → wau")).toBe(true)
    expect(findAll((p) => p.children === DISTRACTORS)).toEqual([])
  })
})
