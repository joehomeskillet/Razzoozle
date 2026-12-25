// Field errors on /submit: one message, no validation toast, and a question
// error leaves once the editor changes that question. The type chooser sits
// once, before the question.
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import {
  button,
  cleanup,
  click,
  find,
  findAll,
  focused,
  perform,
  render,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import SubmitPage from "./SubmitPage"

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), dismiss: vi.fn() }))

vi.mock(
  "react-i18next",
  async () =>
    (await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")).i18nMock,
)
vi.mock(
  "@razzoozle/web/features/game/contexts/socket-context",
  async () =>
    (await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")).socketContextMock,
)
vi.mock("react-hot-toast", () => ({ default: toast }))
vi.mock("@razzoozle/web/features/theme/store", () => ({
  useThemeStore: () => ({ theme: {} }),
}))
vi.mock("@razzoozle/web/components/LanguageSwitcher", () => ({ default: () => null }))
vi.mock("@razzoozle/web/features/submission/QuestionMarksField", () => ({ default: () => null }))
vi.mock(
  "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorMedia",
  () => ({ default: () => null }),
)

const directText = (children: unknown): string => {
  if (typeof children === "string" || typeof children === "number") return String(children)
  if (!Array.isArray(children)) return ""
  return children
    .filter((child) => typeof child === "string" || typeof child === "number")
    .join("")
}

const armDom = () => {
  setupDom()
  const doc = document as unknown as {
    getElementById: (id: string) => {
      focus: () => void
      scrollIntoView: () => void
      querySelector: () => { focus: () => void }
    } | null
  }
  doc.getElementById = (id: string) => {
    if (findAll((props) => props.id === id).length === 0) return null
    return {
      focus: () => focused.push(id),
      scrollIntoView: () => {},
      querySelector: () => ({ focus: () => focused.push(`${id}:field`) }),
    }
  }
}

const clickSubmit = () => click(button("submit:form.submitButton"))

beforeEach(() => {
  toast.error.mockClear()
  armDom()
})
afterEach(cleanup)

it("shows a missing name once and clears a question error after the question changes", () => {
  render(<SubmitPage />)
  clickSubmit()

  expect(findAll((props) => directText(props.children) === "game:usernameRequired")).toHaveLength(1)
  expect(toast.error).not.toHaveBeenCalled()
  expect(focused).toContain("submit-submitted-by")

  const name = find((props) => props.id === "submit-submitted-by")
  perform(() => name.onChange({ target: { value: "Ada" } }))
  clickSubmit()
  expect(findAll((props) => props.role === "alert").length).toBeGreaterThan(0)

  const question = find((props) => props["aria-label"] === "quizz:question.inputLabel")
  perform(() => question.onChange({ target: { value: "Was lebt im Wald?" } }))
  expect(findAll((props) => props.role === "alert")).toHaveLength(0)

  clickSubmit()
  expect(focused.at(-1)).toBe("submit-section-answers:field")
  expect(findAll((props) => props.role === "alert")).toHaveLength(1)

  const answer = find((props) => props["data-testid"] === "answer-input-0")
  perform(() => answer.onChange({ target: { value: "Fuchs" } }))
  expect(findAll((props) => props.role === "alert")).toHaveLength(0)
})

it("places the question type once, before the question section", () => {
  render(<SubmitPage />)

  const marks = findAll(
    (props) => props["data-testid"] === "question-type-trigger" || props.id === "submit-section-question",
  )
  expect(marks.map((props) => props["data-testid"] ?? props.id)).toEqual([
    "question-type-trigger",
    "submit-section-question",
  ])
})
