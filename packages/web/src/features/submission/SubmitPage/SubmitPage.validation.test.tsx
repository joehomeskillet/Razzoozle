// Field errors on /submit: one message, no validation toast, and a question
// error leaves once the editor changes that question. The type chooser sits
// once, before the question.
import { EVENTS } from "@razzoozle/common/constants"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import {
  button,
  cleanup,
  click,
  emitted,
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

const scrolled: string[] = []
let formRoot: HTMLDivElement | null = null

const descendants = (node: Element): Element[] =>
  Array.from(node.children)
    .filter((child) => child.nodeType === 1)
    .flatMap((child) => [child, ...descendants(child)])

const renderForm = () => render(
  <div ref={(node) => { formRoot = node }}>
    <SubmitPage />
  </div>,
)

const armDom = () => {
  setupDom()
  const doc: Pick<Document, "getElementById"> & { createElement: (tag: string) => HTMLElement } = document
  const { createElement } = doc
  doc.createElement = (tag) => Object.assign(createElement(tag), { focus: () => {} })
  doc.getElementById = (id) => {
    const section = formRoot && descendants(formRoot).find((el) => el.getAttribute("id") === id)
    if (!section) return null
    return {
      focus: () => focused.push(id),
      scrollIntoView: () => scrolled.push(id),
      querySelector: (selector: string) => {
        const name = /\[name="(.+)"\]/.exec(selector)?.[1]
        const match = descendants(section).find((el) => name
          ? (el as HTMLInputElement).name === name
          : el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.getAttribute("contenteditable") === "true",
        )
        if (!match) return null
        const field = name ?? `${id}:field`
        return { focus: () => focused.push(field), scrollIntoView: () => scrolled.push(field) }
      },
    } as unknown as HTMLElement
  }
}

const clickSubmit = () => click(button("submit:form.submitButton"))

beforeEach(() => {
  toast.error.mockClear()
  scrolled.length = 0
  armDom()
})
afterEach(cleanup)

it("shows a missing name once and clears a question error after the question changes", () => {
  renderForm()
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

/** The type list is a portal, outside the container that `find` searches. */
const clickInBody = (testId: string) => {
  const nodes = [document.body] as unknown as Array<Record<string, any>>
  for (const node of nodes) {
    const props = node[Object.keys(node).find((key) => key.startsWith("__reactProps$")) ?? ""]
    if (props?.["data-testid"] === testId) return click(props)
    nodes.push(...(node.children ?? []))
  }
  throw new Error(`No ${testId}`)
}

it("shows, focuses and scrolls to a slider error at its own field", () => {
  renderForm()
  const type = (match: (props: Record<string, unknown>) => boolean, value: string) => {
    const field = find(match)
    perform(() => field.onChange({ target: { value } }))
  }
  type((props) => props.id === "submit-submitted-by", "Ada")
  type((props) => props["aria-label"] === "quizz:question.inputLabel", "Wie viele Beine hat eine Spinne?")
  click(find((props) => props["data-testid"] === "question-type-trigger"))
  clickInBody("question-type-option-slider")

  const invalidNames = () => findAll((props) => props["aria-invalid"] === true).map((props) => props.name)
  const expectErrorAt = (name: string, message: string) => {
    clickSubmit()
    expect(focused.at(-1)).toBe(name)
    expect(scrolled.at(-1)).toBe(name)
    expect(invalidNames()).toEqual([name])
    const messages = findAll((props) => directText(props.children) === message)
    expect(messages).toHaveLength(1)
    expect(messages[0].id).toBeTruthy()
    expect(find((props) => props.name === name)["aria-describedby"]).toBe(messages[0].id)
    const nodes = descendants(formRoot!)
    const input = nodes.find((el) => (el as HTMLInputElement).name === name)!
    const label = input.parentNode as Element
    const siblings = Array.from(label.parentNode!.children)
    expect(siblings[siblings.indexOf(label) + 1]?.getAttribute("id")).toBe(messages[0].id)
  }

  type((props) => props.name === "max", "")
  expectErrorAt("max", "errors:quizz.sliderMissing")
  type((props) => props.name === "max", "100")

  type((props) => props.name === "correct", "")
  expectErrorAt("correct", "errors:quizz.sliderMissing")
  type((props) => props.name === "correct", "8")
  expect(invalidNames()).toEqual([])

  type((props) => props.name === "step", "0")
  expectErrorAt("step", "errors:quizz.sliderStepPositive")
  type((props) => props.name === "step", "500")
  expectErrorAt("step", "errors:quizz.sliderStepRange")
  type((props) => props.name === "step", "1")

  type((props) => props.name === "min", "200")
  expectErrorAt("min", "errors:quizz.sliderRange")
})

it("submits a typed sentence whose chunks were not generated yet", () => {
  renderForm()
  const type = (match: (props: Record<string, unknown>) => boolean, value: string) => {
    const field = find(match)
    perform(() => field.onChange({ target: { value } }))
  }
  type((props) => props.id === "submit-submitted-by", "Ada")
  type((props) => props["aria-label"] === "quizz:question.inputLabel", "Bilde den Satz")
  click(find((props) => props["data-testid"] === "question-type-trigger"))
  clickInBody("question-type-option-sentence-builder")

  type((props) => props["data-testid"] === "sentence-builder-sentence", "Hund")
  clickSubmit()
  expect(emitted(EVENTS.MANAGER.SUBMIT_QUESTION)).toEqual([])
  expect(focused.at(-1)).toBe("submit-section-answers:field")
  expect(findAll((props) => directText(props.children) === "errors:quizz.tooFewChunks")).toHaveLength(1)

  type((props) => props["data-testid"] === "sentence-builder-sentence", "Der Hund bellt")
  Object.assign(window, { setTimeout, clearTimeout })
  clickSubmit()
  const [{ question }] = emitted(EVENTS.MANAGER.SUBMIT_QUESTION)
  expect(question.chunks).toEqual(["Der", "Hund", "bellt"])
  expect(question).not.toHaveProperty("sentenceDraft")
})

it("places the question type once, before the question section", () => {
  renderForm()

  const marks = findAll(
    (props) => props["data-testid"] === "question-type-trigger" || props.id === "submit-section-question",
  )
  expect(marks.map((props) => props["data-testid"] ?? props.id)).toEqual([
    "question-type-trigger",
    "submit-section-question",
  ])
})
