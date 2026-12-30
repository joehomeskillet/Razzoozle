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
vi.mock("@razzoozle/web/features/quizz/preview/PhonePreview", () => ({
  PhonePreview: (props: object) => <div data-testid="preview" {...props} />,
}))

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
  const createElement = document.createElement.bind(document)
  document.createElement = (tag: string) => {
    const node = createElement(tag)
    const id = () => node.getAttribute("data-issue-path") ?? ""
    return Object.assign(node, {
      querySelectorAll: () => descendants(node).filter(el => el.getAttribute("data-issue-path")),
      querySelector: () => descendants(node).find(el => el.getAttribute("aria-invalid") === "true"),
      matches: () => false,
      getClientRects: () => [1],
      focus: () => focused.push(id()),
      scrollIntoView: () => scrolled.push(id()),
    })
  }
  Object.assign(window, { getComputedStyle: () => ({ visibility: "visible" }) })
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
  expect(focused.at(-1)).toBe("question")

  const name = find((props) => props.id === "submit-submitted-by")
  perform(() => name.onChange({ target: { value: "Ada" } }))
  clickSubmit()
  expect(findAll((props) => props.role === "alert").length).toBeGreaterThan(0)

  const question = find((props) => props["aria-label"] === "quizz:question.inputLabel")
  perform(() => question.onChange({ target: { value: "Was lebt im Wald?" } }))
  expect(findAll(props => props.id === "error-question")).toHaveLength(0)
  expect(findAll(props => props.id === "error-answers.0")).toHaveLength(1)
  const answer = find(props => props["data-testid"] === "answer-input-0")
  perform(() => answer.onChange({ target: { value: "Fuchs" } }))
  expect(findAll(props => props.id === "error-answers.0")).toHaveLength(0)
})

const pickType = (type: string) => {
  click(find(props => props["data-testid"] === `question-type-option-${type}`))
}

it("shows, focuses and scrolls to a slider error at its own field", () => {
  renderForm()
  const type = (match: (props: Record<string, unknown>) => boolean, value: string) => {
    const field = find(match)
    perform(() => field.onChange({ target: { value } }))
  }
  type((props) => props.id === "submit-submitted-by", "Ada")
  type((props) => props["aria-label"] === "quizz:question.inputLabel", "Wie viele Beine hat eine Spinne?")
  pickType("slider")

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

  type((props) => props.name === "correct", "8")
  type((props) => props.name === "max", "")
  expectErrorAt("max", "errors:quizz.sliderMissing")
  type((props) => props.name === "max", "100")

  type((props) => props.name === "correct", "")
  expectErrorAt("correct", "errors:quizz.sliderMissing")
  type((props) => props.name === "correct", "8")
  expect(invalidNames()).toEqual([])

  type((props) => props.name === "min", "200")
  expectErrorAt("min", "errors:quizz.sliderRange")
})

it("generates chunks while typing a sentence and submits only those chunks", () => {
  renderForm()
  const type = (match: (props: Record<string, unknown>) => boolean, value: string) => {
    const field = find(match)
    perform(() => field.onChange({ target: { value } }))
  }
  type((props) => props.id === "submit-submitted-by", "Ada")
  type((props) => props["aria-label"] === "quizz:question.inputLabel", "Bilde den Satz")
  pickType("sentence-builder")

  type((props) => props["data-testid"] === "sentence-builder-sentence", "Hund")
  clickSubmit()
  expect(emitted(EVENTS.MANAGER.SUBMIT_QUESTION)).toEqual([])
  expect(focused.at(-1)).toBe("sentenceDraft")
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
    (props) => props["data-testid"] === "question-type-option-choice" || props.id === "submit-section-question",
  )
  expect(marks.map((props) => props["data-testid"] ?? props.id)).toEqual([
    "question-type-option-choice",
    "submit-section-question",
  ])
})

it("laptop_shows_every_error_at_once", () => {
  renderForm()
  clickSubmit()
  for (const message of ["errors:quizz.questionEmpty", "errors:quizz.tooFewAnswers", "errors:quizz.noSolution", "game:usernameRequired"]) {
    expect(findAll(props => props.role === "alert" && directText(props.children) === message), message).toHaveLength(1)
  }
  expect(toast.error).not.toHaveBeenCalled()
})

it("answers_are_mixed_once", () => {
  vi.useFakeTimers()
  Object.assign(window, { innerWidth: 390, setTimeout, clearTimeout })
  try {
    renderForm()
    const tap = (id: string) => click(find(props => props["data-testid"] === id))
    const fill = (path: string, value: string) => perform(() =>
      find(props => props["data-issue-path"] === path).onChange({ target: { value } }),
    )
    const preview = () => find(props => props["data-testid"] === "preview").payload
    tap("question-type-option-choice")
    fill("question", "Animal?")
    tap("submit-next")
    fill("answers.0", "Fox")
    tap("submit-next")
    fill("answers.1", "Cat")
    vi.spyOn(Math, "random").mockReturnValue(0)
    tap("submit-next")
    const first = preview()
    expect(first.playable).toBe(false)
    expect(first.select.answers).toEqual(["Cat", "Fox"])
    expect(first.right).toEqual([1])
    tap("submit-edit")
    tap("edit-wrong")
    fill("answers.0", "Dog")
    tap("submit-next")
    expect(preview().select.answers).toEqual(["Dog", "Fox"])
    expect(preview().right).toEqual(first.right)
    tap("submit-next")
    fill("submittedBy", "Ada")
    tap("submit-send")
    perform(() => vi.advanceTimersByTime(10_000))
    tap("submit-send")
    const bodies = emitted(EVENTS.MANAGER.SUBMIT_QUESTION)
    expect(bodies).toHaveLength(2)
    expect(bodies[0]).toEqual(bodies[1])
    expect(bodies[0].id).toBeTruthy()
    expect(bodies[0].question.answers[bodies[0].question.solutions[0]]).toBe("Fox")
  } finally {
    vi.restoreAllMocks()
    vi.useRealTimers()
  }
})
