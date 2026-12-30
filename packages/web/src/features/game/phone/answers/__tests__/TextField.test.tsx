import { TYPE_ANSWER_MAX_CHARS } from "@razzoozle/common/constants"
import { cleanup, click, find, findAll, perform, render, setupDom } from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { useState } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { PhoneQuestionBoard } from "../../PhoneQuestionBoard"
import { toPayload } from "../../useAnswerDraft"
import { NumberField } from "../NumberField"
import { TextField } from "../TextField"
import type { DraftValue, PhoneAnswerProps, PhoneQuestion } from "../types"

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

beforeEach(setupDom)
afterEach(cleanup)

const byId = (id: string) => find(props => props["data-testid"] === id)
const type = (id: string, value: string) => perform(() => byId(id).onChange({ target: { value } }))

function mount(question: PhoneQuestion, locked = false) {
  const send = vi.fn()
  const Field = question.type === "mathematik" ? NumberField : TextField
  const View = () => {
    const [value, onChange] = useState<DraftValue>("")
    const onSubmit: PhoneAnswerProps["onSubmit"] = draft => send(toPayload(question, draft))
    return <PhoneQuestionBoard question={question} clock={null}>
      <Field question={question} value={value} onChange={onChange} onSubmit={onSubmit} locked={locked} prefix="solo-" />
    </PhoneQuestionBoard>
  }
  render(<View />)
  return send
}

it("number_accepts_comma_and_sign", () => {
  const send = mount({ question: "Wie lang ist die Aare?", type: "mathematik", unit: "km" })
  expect(findAll(props => props["data-testid"] === "question-text")).toHaveLength(1)
  const input = "mathematik-input"
  const submit = "mathematik-submit"
  expect(byId(input).inputMode).toBe("decimal")
  expect(byId("mathematik-unit").children).toBe("km")

  click(byId("mathematik-sign"))
  expect(byId(input).value).toBe("-")
  expect(byId(submit).disabled).toBe(true)
  type(input, " -2,5 ")
  click(byId("mathematik-sign"))
  expect(byId(input).value).toBe("2,5")
  type(input, " +2,5 ")
  click(byId("mathematik-sign"))
  expect(byId(input).value).toBe("-2,5")
  click(byId(submit))
  expect(send).toHaveBeenCalledExactlyOnceWith({ answerKey: -1, answerText: "-2.5" })
})

it.each([
  { kind: "type-answer", maxLength: TYPE_ANSWER_MAX_CHARS * 2 },
  { kind: "word-cloud", maxLength: undefined },
  { kind: "brainstorm", maxLength: undefined },
] as const)("text_field_used_by_three_types ($kind)", ({ kind, maxLength }) => {
  const send = mount({ question: "Dein Beitrag?", type: kind })
  const testId = kind === "type-answer" ? `solo-${kind}` : kind
  const input = `${testId}-input`
  const submit = `${testId}-submit`
  expect(findAll(props => props["data-testid"] === "question-text")).toHaveLength(1)
  expect(byId(input).maxLength).toBe(maxLength)
  expect(byId(submit).disabled).toBe(true)
  type(input, "😀".repeat(kind === "type-answer" ? 201 : 101))
  expect(byId(submit).disabled).toBe(true)
  type(input, "  Zürich  ")

  perform(() => byId(input).onKeyDown({ key: "Enter", nativeEvent: { isComposing: true } }))
  expect(send).not.toHaveBeenCalled()
  perform(() => byId(input).onKeyDown({ key: "Enter", preventDefault() {} }))
  expect(send).toHaveBeenCalledExactlyOnceWith({ answerKey: -1, answerText: "Zürich" })
})
