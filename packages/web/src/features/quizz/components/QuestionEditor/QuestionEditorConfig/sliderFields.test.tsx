import type { Question } from "@razzoozle/common/types/game"
import { questionValidator } from "@razzoozle/common/validators/quizz"
import {
  cleanup,
  editor,
  find,
  findAll,
  hasText,
  mountEditor,
  perform,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { resolveInvalidTarget } from "@razzoozle/web/features/submission/SubmitPage/submitValidation"
import englishQuizz from "@razzoozle/web/locales/en/quizz.json"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import QuestionEditorConfig from "./index"

vi.mock(
  "react-i18next",
  async () => {
    const { i18nMock } = await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")
    return {
      useTranslation: () => {
        const translation = i18nMock.useTranslation()
        return {
          ...translation,
          t: (key: string, options?: { min?: number; max?: number; value?: number }) =>
            key === "quizz:slider.acceptedRange"
              ? `${key} ${options?.min} ${options?.max}`
              : translation.t(key, options),
        }
      },
    }
  },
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
  it("explains the accepted numeric interval under the target", () => {
    mountEditor(<QuestionEditorConfig />, [{ ...slider, min: 0, max: 60, correct: 31, step: 1 }])

    const describedHint = () => {
      const target = find((props) => props.name === "correct")
      const ids = String(target["aria-describedby"] ?? "").split(" ").filter(Boolean)
      return findAll((props) => ids.includes(props.id)).map((props) => props.children)
    }
    expect(describedHint()).toContain("quizz:slider.acceptedRange 28 34")

    type(1, "4")
    expect(describedHint()).toContain("quizz:slider.acceptedRange 27 35")
    type(4, "")
    expect(describedHint()).toContain("quizz:slider.acceptedRange 28 34")
    type(31, "1")
    expect(describedHint()).toContain("quizz:slider.acceptedRange 0 4")
  })

  it("shows the accepted decimal interval without floating-point noise", () => {
    mountEditor(<QuestionEditorConfig />, [{ ...slider, min: 0, max: 1, correct: 0.3, step: 0.1 }])

    expect(hasText("quizz:slider.acceptedRange 0.2 0.4")).toBe(true)
  })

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
    const max = find((props) => props.type === "number" && props["aria-invalid"] === true)
    expect(max.value).toBe(Number.MAX_SAFE_INTEGER + 1)
    expect(find((props) => props.id === max["aria-describedby"]).children).toBe(
      "errors:quizz.sliderBounds",
    )
  })

  it("suggests the nearest selectable value for an answer beside the step grid", () => {
    mountEditor(<QuestionEditorConfig />, [{ ...slider, min: 0, max: 10, correct: 5, step: 3 }])

    const correct = () => find((props) => props.name === "correct")
    const hint = find((props) => props.role === "status")
    expect(hint.children).toBe("quizz:slider.offGridHint 6")
    expect(correct()["aria-describedby"].split(" ")).toContain(hint.id)
    expect(correct()["aria-invalid"]).toBeUndefined()

    type(5, "6")
    expect(findAll((props) => props.role === "status")).toEqual([])
    expect(correct()["aria-describedby"].split(" ")).not.toContain(hint.id)

    type(6, "")
    expect(findAll((props) => props.role === "status")).toEqual([])
  })

  it("warns that neither selectable value hits the target and allows saving", () => {
    mountEditor(<QuestionEditorConfig />, [{ ...slider, min: 0, max: 10, correct: 5, step: 10 }])

    const target = find((props) => props.name === "correct")
    const hint = find((props) => props.role === "status")
    expect(target["aria-describedby"].split(" ")).toContain(hint.id)
    expect(hint.role).toBe("status")
    const [key, value] = String(hint.children).split(" ")
    expect(key).toBe("quizz:slider.offGridHint")
    expect(englishQuizz.slider.offGridHint.replace("{{value}}", value)).toBe(
      "No selectable answer matches the target exactly. 10 is as close as you can get.",
    )
    expect(target["aria-invalid"]).toBeUndefined()
    expect(questionValidator.safeParse(editor.currentQuestion).success).toBe(true)
  })

  it.each(["min", "max", "correct", "step", "unit", "cooldown", "time"])(
    "shows a validation error of %s at that field only",
    (field) => {
      expect(resolveInvalidTarget(["question", field], "errors:some")).toBe("settings")
      mountEditor(
        <QuestionEditorConfig section="details" issue={{ field, message: "errors:some" }} />,
        [slider],
      )

      expect(findAll((props) => props["aria-invalid"] === true).map((props) => props.name)).toEqual([field])
      const [message, ...others] = findAll((props) => props.children === "errors:some")
      expect(others).toEqual([])
      expect(find((props) => props.name === field)["aria-describedby"].split(" ")).toContain(message.id)
    },
  )

  it("ties a zero step to the step field and leaves the other numbers valid", () => {
    mountEditor(<QuestionEditorConfig />, [slider])

    type(7, "0")

    const step = find((props) => props.type === "number" && props.value === 0)
    expect(step["aria-invalid"]).toBe(true)
    const described = find((props) => props.id === step["aria-describedby"])
    expect(String(described.children)).toContain("errors:quizz.sliderStepPositive")

    for (const field of findAll((props) => props.type === "number" && props.value !== 0)) {
      expect(field["aria-invalid"]).not.toBe(true)
    }
  })
})
