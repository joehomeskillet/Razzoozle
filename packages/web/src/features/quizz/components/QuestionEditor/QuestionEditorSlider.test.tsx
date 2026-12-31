import type { Question } from "@razzoozle/common/types/game"
import { questionValidator } from "@razzoozle/common/validators/quizz"
import {
  button,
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
import { resolveInvalidTarget } from "@razzoozle/web/features/submission/SubmitPage/submitValidation"
import englishQuizz from "@razzoozle/web/locales/en/quizz.json"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import QuestionEditorSlider from "./QuestionEditorSlider"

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

const field = (name: string) => find((p) => p.name === name)
const type = (name: string, value: string) =>
  perform(() => field(name).onChange({ target: { value } }))

beforeEach(setupDom)
afterEach(cleanup)

describe("slider number fields", () => {
  it.each([
    ["iPhone", { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X)", platform: "iPhone", maxTouchPoints: 5 }, "text"],
    ["iPad", { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)", platform: "MacIntel", maxTouchPoints: 5 }, "text"],
    ["Android", { userAgent: "Mozilla/5.0 (Linux; Android 13)", platform: "Linux armv8l", maxTouchPoints: 5 }, "decimal"],
  ])("offers the correct keyboard on %s", (_device, navigator, inputMode) => {
    vi.stubGlobal("navigator", navigator)
    mountEditor(<QuestionEditorSlider />, [slider])

    for (const name of ["correct", "min", "max"]) expect(field(name).inputMode, name).toBe(inputMode)
    expect(field("step").inputMode).toBe("decimal")
  })

  it("exact_shows_one_number and roughly clears stored precision", () => {
    mountEditor(<QuestionEditorSlider />, [{ ...slider, min: 0, max: 100, correct: 26, step: 1 }])
    expect(editor.isDirty).toBe(false)
    click(button("quizz:slider.exact"))
    expect(editor.currentQuestion.precision).toBe("exact")
    expect(hasText("quizz:slider.acceptedExact 26")).toBe(true)
    click(button("quizz:slider.rough"))
    expect(hasText("quizz:slider.acceptedRange 16 36")).toBe(true)
    click(button("quizz:slider.about"))
    expect(editor.currentQuestion).not.toHaveProperty("precision")
    expect(hasText("quizz:slider.acceptedRange 21 31")).toBe(true)
  })

  it("shows range problems at their fields before saving", () => {
    mountEditor(<QuestionEditorSlider />, [slider])
    type("min", "100")
    expect(find((p) => p.name === "min")["aria-invalid"]).toBe(true)
    expect(hasText("errors:quizz.sliderRange")).toBe(true)
    type("min", "60")
    expect(find((p) => p.name === "min")["aria-invalid"]).toBeUndefined()
    expect(find((p) => p.name === "correct")["aria-invalid"]).toBe(true)
    expect(hasText("errors:quizz.sliderCorrect")).toBe(true)
    type("correct", "70")
    type("step", "50")
    expect(find((p) => p.name === "step")["aria-invalid"]).toBe(true)
    expect(hasText("errors:quizz.sliderStepRange")).toBe(true)
  })

  it("explains the accepted numeric interval under the target", () => {
    mountEditor(<QuestionEditorSlider />, [{ ...slider, min: 0, max: 60, correct: 31, step: 1 }])

    const describedHint = () => {
      const target = find((props) => props.name === "correct")
      const ids = String(target["aria-describedby"] ?? "").split(" ").filter(Boolean)
      return findAll((props) => ids.includes(props.id)).map((props) => props.children)
    }
    expect(describedHint()).toContain("quizz:slider.acceptedRange 28 34")

    type("step", "4")
    expect(describedHint()).toContain("quizz:slider.acceptedRange 27 35")
    type("step", "")
    expect(describedHint()).toContain("quizz:slider.acceptedRange 28 34")
    type("correct", "1")
    expect(describedHint()).toContain("quizz:slider.acceptedRange 0 4")
  })

  it("shows the accepted decimal interval without floating-point noise", () => {
    mountEditor(<QuestionEditorSlider />, [{ ...slider, min: 0, max: 1, correct: 0.3, step: 0.1 }])

    expect(hasText("quizz:slider.acceptedRange 0.2 0.4")).toBe(true)
  })

  it("keeps unfinished decimals visible and prevents saving them", () => {
    mountEditor(<QuestionEditorSlider />, [{ ...slider, min: -11.5 }])
    expect(field("min").value).toBe("-11,5")

    for (const raw of ["", "-", "-12,", "-1x"]) {
      type("correct", raw)
      expect(field("correct").value).toBe(raw)
      expect(editor.currentQuestion.correct).toBeUndefined()
      expect(questionValidator.safeParse(editor.currentQuestion).success).toBe(false)
    }
    expect(field("correct")["aria-invalid"]).toBe(true)
    expect(hasText("errors:quizz.sliderMissing")).toBe(true)

    type("min", "-12,6")
    type("correct", "-12,5")
    type("max", "99.5")
    type("step", "0,")
    expect(field("step").value).toBe("0,")
    expect(questionValidator.safeParse(editor.currentQuestion).success).toBe(false)
    expect(hasText("errors:quizz.sliderStepPositive")).toBe(true)

    type("step", "0,1")
    expect(questionValidator.parse(editor.currentQuestion)).toMatchObject({
      min: -12.6, correct: -12.5, max: 99.5, step: 0.1,
    })
    type("step", "")
    expect(questionValidator.parse(editor.currentQuestion).step).toBeUndefined()
  })

  it("points out a value the answer protocol cannot keep exact", () => {
    mountEditor(<QuestionEditorSlider />, [slider])

    type("max", "2147483650")
    expect(hasText("errors:quizz.sliderBounds")).toBe(false)

    type("max", "9007199254740993")
    const max = field("max")
    expect(max.value).toBe("9007199254740993")
    expect(find((props) => props.id === max["aria-describedby"]).children).toBe(
      "errors:quizz.sliderBounds",
    )
  })

  it("suggests the nearest selectable value for an answer beside the step grid", () => {
    mountEditor(<QuestionEditorSlider />, [{ ...slider, min: 0, max: 10, correct: 5, step: 3 }])

    const correct = () => find((props) => props.name === "correct")
    const hint = find((props) => props.role === "status")
    expect(hint.children).toBe("quizz:slider.offGridHint 6")
    expect(correct()["aria-describedby"].split(" ")).toContain(hint.id)
    expect(correct()["aria-invalid"]).toBeUndefined()

    type("correct", "6")
    expect(findAll((props) => props.role === "status")).toEqual([])
    expect(correct()["aria-describedby"].split(" ")).not.toContain(hint.id)

    type("correct", "")
    expect(findAll((props) => props.role === "status")).toEqual([])
  })

  it("warns that neither selectable value hits the target and allows saving", () => {
    mountEditor(<QuestionEditorSlider />, [{ ...slider, min: 0, max: 10, correct: 5, step: 10 }])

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

  it.each(["min", "max", "correct", "step", "unit"])(
    "shows a validation error of %s at that field only",
    (field) => {
      expect(resolveInvalidTarget(["question", field], "errors:some")).toBe("answers")
      mountEditor(
        <QuestionEditorSlider issue={{ field, message: "errors:some" }} />,
        [slider],
      )

      expect(findAll((props) => props["aria-invalid"] === true).map((props) => props.name)).toEqual([field])
      const [message, ...others] = findAll((props) => props.children === "errors:some")
      expect(others).toEqual([])
      expect(find((props) => props.name === field)["aria-describedby"].split(" ")).toContain(message.id)
    },
  )

  it("ties a zero step to the step field and leaves the other numbers valid", () => {
    mountEditor(<QuestionEditorSlider />, [slider])

    type("step", "0")

    const step = field("step")
    expect(step["aria-invalid"]).toBe(true)
    const described = find((props) => props.id === step["aria-describedby"])
    expect(String(described.children)).toContain("errors:quizz.sliderStepPositive")

    for (const field of findAll((props) => props.role === "spinbutton" && props.name !== "step")) {
      expect(field["aria-invalid"]).not.toBe(true)
    }
  })
})
