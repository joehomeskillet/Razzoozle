import { EVENTS } from "@razzoozle/common/constants"
import type { DomElement } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import {
  mount, reply, resetHarness, sent, toast,
} from "@razzoozle/web/features/manager/components/configurations/testHarness"
import { act, type ReactNode } from "react"
import { afterEach, expect, it, vi } from "vitest"

import SubmitPage from "./SubmitPage"
import { SUBMISSION_ACK_MS } from "./submitAttempt"

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () =>
  (await import("@razzoozle/web/features/manager/components/configurations/testHarness")).socketContext,
)
vi.mock("react-i18next", async () =>
  (await import("@razzoozle/web/features/manager/components/configurations/testHarness")).i18n,
)
vi.mock("react-hot-toast", async () => ({
  default: (await import("@razzoozle/web/features/manager/components/configurations/testHarness")).toast,
}))
vi.mock("motion/react", () => ({
  motion: { section: ({ children }: { children: ReactNode }) => children },
  useReducedMotion: () => true,
}))
vi.mock("@razzoozle/web/features/theme/store", () => ({ useThemeStore: () => ({ theme: {} }) }))
vi.mock("@razzoozle/web/components/LanguageSwitcher", () => ({ default: () => null }))
vi.mock("@razzoozle/web/components/Loader", () => ({ default: () => null }))
vi.mock("@razzoozle/web/features/submission/QuestionMarksField", () => ({ default: () => null }))
const editor = vi.hoisted(() => ({
  currentQuestion: {
    id: "draft", question: "What is 2+2?", type: "choice",
    answers: ["3", "4"], solutions: [1], cooldown: 5, time: 20,
  },
}))
vi.mock("@razzoozle/web/features/quizz/contexts/quizz-editor-context", () => ({
  QuizzEditorProvider: ({ children }: { children: ReactNode }) => children,
  useQuizzEditor: () => editor,
}))
vi.mock("./RevealSection", () => ({
  default: ({ index, children }: { index: number; children: ReactNode }) =>
    index === 0 ? children : null,
}))
vi.mock("./SubmitSuccessCard", () => ({ default: () => <h2>Success</h2> }))

function* elements(root: DomElement): Generator<DomElement> {
  yield root
  for (const child of root.children as DomElement[]) {
    if (child.nodeType === 1) yield* elements(child)
  }
}

function props(element: DomElement) {
  const key = Object.keys(element).find((name) => name.startsWith("__reactProps$"))!
  return Reflect.get(element, key)
}

afterEach(resetHarness)

it("unlocks the rendered form, retries the same submission and ignores older replies", async () => {
  vi.useFakeTimers()
  const root = await mount(<SubmitPage />)
  Object.assign(window, { setTimeout, clearTimeout })
  const allButtons = () => [...elements(root)].filter((node) => node.tagName === "BUTTON")
  const submit = () => props(allButtons()[0])
  const sentBodies = () => sent(EVENTS.MANAGER.SUBMIT_QUESTION) as { id: string }[]
  const expire = () => act(async () => { vi.advanceTimersByTime(SUBMISSION_ACK_MS) })

  const name = [...elements(root)].find((node) => node.tagName === "INPUT")!
  await act(async () => props(name).onChange({ target: { value: "Anna" } }))
  await act(async () => submit().onClick())
  const [first] = sentBodies()
  expect(first.id).toBeTruthy()
  expect(submit().disabled).toBe(true)

  await expire()
  expect(submit().disabled).toBe(false)
  expect(allButtons()).toHaveLength(2)
  const retry = props(allButtons()[1])
  expect(retry.children.props.children).toBe("submit:form.retryButton")
  await act(async () => retry.onClick())
  expect(sentBodies()).toEqual([first, first])

  await expire()
  await act(async () => submit().onClick())
  const fresh = sentBodies()[2]
  expect(fresh.id).not.toBe(first.id)

  await reply(EVENTS.MANAGER.SUBMIT_SUCCESS, { id: first.id })
  await reply(EVENTS.MANAGER.SUBMISSION_ERROR, "errors:submission.invalid", first.id)
  expect(submit().disabled).toBe(true)
  expect(toast.error).not.toHaveBeenCalled()

  await reply(EVENTS.MANAGER.SUBMISSION_ERROR, "errors:submission.saveFailed", fresh.id)
  expect(submit().disabled).toBe(false)
  expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:submission.saveFailed")
  await reply(EVENTS.MANAGER.SUBMIT_SUCCESS, { id: fresh.id })
  expect(sentBodies()).toHaveLength(3)
  expect([...elements(root)].some((node) => node.tagName === "INPUT")).toBe(false)
})

it("does not offer to resend the old version once the form was changed", async () => {
  vi.useFakeTimers()
  const root = await mount(<SubmitPage />)
  Object.assign(window, { setTimeout, clearTimeout })
  const allButtons = () => [...elements(root)].filter((node) => node.tagName === "BUTTON")
  const type = (value: string) => act(async () =>
    props([...elements(root)].find((node) => node.tagName === "INPUT")!).onChange({ target: { value } }),
  )

  await type("Anna")
  await act(async () => props(allButtons()[0]).onClick())
  await act(async () => { vi.advanceTimersByTime(SUBMISSION_ACK_MS) })
  expect(allButtons()).toHaveLength(2)

  await type("Anna B.")
  expect(allButtons()).toHaveLength(1)
  await act(async () => props(allButtons()[0]).onClick())
  expect(sent(EVENTS.MANAGER.SUBMIT_QUESTION).at(-1)).toMatchObject({ submittedBy: "Anna B." })
})
