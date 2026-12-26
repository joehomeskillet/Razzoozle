import {
  cleanup,
  dispatchAt,
  find,
  render,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import TypeAnswerInput from "./TypeAnswerInput"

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
