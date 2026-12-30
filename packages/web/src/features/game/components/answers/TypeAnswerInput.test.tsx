import {
  cleanup,
  dispatchAt,
  find,
  perform,
  render,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { BrainstormBoard } from "./BrainstormBoard"
import MathematikInput from "./MathematikInput"
import TypeAnswerInput from "./TypeAnswerInput"
import { WordCloudDisplay } from "./WordCloudDisplay"

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

beforeEach(setupDom)
afterEach(cleanup)

const input = (p: Record<string, unknown>) => p["data-testid"] === "type-answer-input"

it("only submits after the input method has finished composing", () => {
  const onSubmit = vi.fn()
  render(<TypeAnswerInput value="中文" onChange={() => {}} onSubmit={onSubmit} disabled={false} />)
  dispatchAt(input, "keydown", { key: "Enter", nativeEvent: { isComposing: true } })
  dispatchAt(input, "keydown", { key: "Enter", keyCode: 229 })
  expect(onSubmit).not.toHaveBeenCalled()
  dispatchAt(input, "keydown", { key: "Enter" })
  expect(onSubmit).toHaveBeenCalledOnce()
})

it.each(["type-answer", "mathematik", "word-cloud", "brainstorm"])("keeps the field of %s usable while only the submission is blocked", (type) => {
  const onSubmit = vi.fn()
  const show = (submitLocked: boolean) => {
    const field = { value: "42", onChange: vi.fn() }
    const state = { disabled: false, submitLocked }
    render(
      type === "type-answer" ? <TypeAnswerInput {...field} {...state} onSubmit={onSubmit} />
      : type === "mathematik" ? <MathematikInput {...field} {...state} onSubmit={onSubmit} />
      : type === "word-cloud" ? <WordCloudDisplay words={[]} {...state} onSubmitWord={onSubmit} textField={field} />
      : <BrainstormBoard ideas={[]} {...state} onAddIdea={onSubmit} textField={field} />,
    )
  }
  const send = () => type === "word-cloud" || type === "brainstorm"
    ? perform(() => (find((p) => p["data-testid"] === `${type}-form`).onSubmit as (event: object) => void)({ preventDefault: () => {} }))
    : dispatchAt((p) => p["data-testid"] === `${type}-input`, "keydown", { key: "Enter" })
  const submit = () => find((p) => p["data-testid"] === `${type}-submit`)

  show(true)
  expect(find((p) => p["data-testid"] === `${type}-input`).disabled).toBe(false)
  expect(submit().disabled).toBe(true)
  send()
  expect(onSubmit).not.toHaveBeenCalled()

  show(false)
  expect(submit().disabled).toBe(false)
  send()
  expect(onSubmit).toHaveBeenCalledOnce()
})

it("accepts 200 Unicode scalars and blocks an oversized answer", () => {
  const onSubmit = vi.fn()
  const field = (value: string) => (
    <TypeAnswerInput value={value} onChange={() => {}} onSubmit={onSubmit} disabled={false} />
  )
  render(field("🎄".repeat(200)))
  dispatchAt(input, "keydown", { key: "Enter" })
  expect(onSubmit).toHaveBeenCalledOnce()
  render(field("字".repeat(201)))
  dispatchAt(input, "keydown", { key: "Enter" })
  expect(onSubmit).toHaveBeenCalledOnce()
  expect(find((p) => p["data-testid"] === "type-answer-submit").disabled).toBe(true)
})
