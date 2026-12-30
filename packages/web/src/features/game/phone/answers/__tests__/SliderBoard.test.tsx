import { cleanup, click, find, findAll, hasText, perform, render, setupDom } from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { useState } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { PhoneQuestionBoard } from "../../PhoneQuestionBoard"
import { SliderBoard } from "../SliderBoard"
import type { DraftValue, PhoneQuestion } from "../types"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "de" } }),
}))
// Font measurement is covered by the browser test at 200% text size.
vi.mock("../../FitText", () => ({ FitText: ({ text }: { text: string }) => <p>{text}</p> }))

beforeEach(setupDom)
afterEach(cleanup)

it("untouched_slider_cannot_be_sent", () => {
  const submit = vi.fn()
  const question: PhoneQuestion = { question: "Wie hoch ist die Dufourspitze?", type: "slider", min: 0, max: 5000, step: 100, unit: "m" }
  const View = () => {
    const [value, onChange] = useState<DraftValue>(null)
    return <PhoneQuestionBoard question={question} clock={null}>
      <SliderBoard question={question} value={value} onChange={onChange} onSubmit={submit} locked={false} prefix="" />
    </PhoneQuestionBoard>
  }

  render(<View />)
  const byId = (id: string) => find(props => props["data-testid"] === id)
  expect(findAll(props => props["data-testid"] === "question-text")).toHaveLength(1)
  expect(hasText("game:phone.typing.moveSlider")).toBe(true)
  expect(hasText("game:phone.typing.sliderUntouched")).toBe(true)
  expect(byId("slider-submit").disabled).toBe(true)
  expect(submit).not.toHaveBeenCalled()
  // The value has an empty place, and what can be moved has a colour.
  const places = () => findAll(props => "data-place" in props).map(props => props["data-place"])
  expect(places()).toEqual(["empty"])
  expect(byId("slider-input").style).toBeUndefined()
  for (const label of ["sliderDecrease", "sliderIncrease"]) {
    expect(find(props => props["aria-label"] === `game:phone.typing.${label}`).className).toContain("bg-answer-1")
  }

  perform(() => byId("slider-input").onChange({ target: { value: "4600" } }))
  expect(hasText("4600 m")).toBe(true)
  expect(hasText("5000 m")).toBe(true)
  expect(places()).toEqual([])
  expect(findAll(props => "data-hint" in props).map(props => props.children)).toEqual(["game:phone.typing.moveSlider"])
  expect(byId("slider-input")).toMatchObject({ value: 4600, "aria-valuetext": "4600 m" })
  expect(byId("slider-submit").disabled).toBe(false)
  click(byId("slider-submit"))
  expect(submit).toHaveBeenCalledExactlyOnceWith(4600)
})

it("slider_without_step_renders_without_window", () => {
  const browserWindow = window
  vi.stubGlobal("window", undefined)
  try {
    const markup = renderToStaticMarkup(<SliderBoard
      question={{ question: "Wie viele?", type: "slider", min: 0, max: 0.5 }}
      value={null} onChange={vi.fn()} onSubmit={vi.fn()} locked={false} prefix="" />)

    expect(markup).toContain('step="0.01"')
    expect(markup).toContain('value="0.25"')
  } finally {
    vi.stubGlobal("window", browserWindow)
  }
})

it("slider_buttons_follow_the_step_grid_without_native_methods", () => {
  const onChange = vi.fn()
  const View = () => {
    const [value, setValue] = useState<DraftValue>(0.4)
    return <SliderBoard question={{ question: "Wie viele?", type: "slider", min: 0.1, max: 0.5, step: 0.3 }}
      value={value} onChange={next => {
        onChange(next)
        setValue(next)
      }} onSubmit={vi.fn()} locked={false} prefix="" />
  }
  render(<View />)

  click(find(props => props["aria-label"] === "game:phone.typing.sliderIncrease"))
  click(find(props => props["aria-label"] === "game:phone.typing.sliderDecrease"))
  click(find(props => props["aria-label"] === "game:phone.typing.sliderDecrease"))
  expect(onChange.mock.calls).toEqual([[0.4], [0.1], [0.1]])
})

it.each([null, 5])("locked_slider_uses_the_disabled_track (%s)", value => {
  render(<SliderBoard question={{ question: "Wie viele?", type: "slider", min: 0, max: 10, step: 1 }}
    value={value} onChange={vi.fn()} onSubmit={vi.fn()} locked prefix="" />)

  const range = find(props => props["data-testid"] === "slider-input")
  expect(range.disabled).toBe(true)
  expect(range.style).toBeUndefined()
})

it("arrow_right_counts_at_the_upper_bound", () => {
  const onChange = vi.fn()
  render(<SliderBoard question={{ question: "Wie viele?", type: "slider", min: 0, max: 1, step: 1 }}
    value={null} onChange={onChange} onSubmit={vi.fn()} locked={false} prefix="" />)

  const range = find(props => props["data-testid"] === "slider-input")
  expect(range.value).toBe(1)
  perform(() => range.onKeyUp?.({ key: "ArrowRight", currentTarget: { valueAsNumber: 1 } }))
  expect(onChange).toHaveBeenCalledExactlyOnceWith(1)
})
