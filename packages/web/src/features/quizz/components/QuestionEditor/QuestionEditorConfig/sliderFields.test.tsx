import type { Question } from "@razzoozle/common/types/game"
import {
  cleanup,
  editor,
  find,
  hasText,
  mountEditor,
  perform,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import QuestionEditorConfig from "./index"

vi.mock(
  "react-i18next",
  async () =>
    (
      await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")
    ).i18nMock,
)
vi.mock("@razzoozle/web/features/quizz/components/QuestionEditorAIAssist", () => ({
  default: () => null,
}))
vi.mock("@razzoozle/web/features/quizz/components/QuestionTypeSelector", () => ({
  QuestionTypeSelector: () => null,
}))
vi.mock("@razzoozle/web/components/AlertDialog", () => ({ default: () => null }))

const slider: Question = {
  type: "slider",
  question: "Wie viel?",
  min: 11,
  max: 99,
  correct: 55,
  step: 7,
  cooldown: 5,
  time: 20,
}

const type = (current: number | string, text: string) =>
  perform(() =>
    find((p) => p.type === "number" && p.value === current).onChange({
      target: { value: text },
    }),
  )

beforeEach(setupDom)
afterEach(cleanup)

describe("slider number fields", () => {
  it("accepts a decimal typed digit by digit and an empty field", () => {
    mountEditor(<QuestionEditorConfig />, [slider])

    type(7, "0")
    expect(editor.currentQuestion.step).toBe(0)
    expect(hasText("errors:quizz.sliderStepPositive")).toBe(true)

    type(0, "0.5")
    expect(editor.currentQuestion.step).toBe(0.5)
    expect(hasText("errors:quizz.sliderStepPositive")).toBe(false)

    type(55, "")
    expect(editor.currentQuestion.correct).toBeUndefined()
  })

  it("points out a value the answer protocol cannot keep exact", () => {
    mountEditor(<QuestionEditorConfig />, [slider])

    type(99, "2147483650")
    expect(hasText("errors:quizz.sliderBounds")).toBe(false)

    type(2147483650, "9007199254740993")
    expect(hasText("errors:quizz.sliderBounds")).toBe(true)
  })
})
