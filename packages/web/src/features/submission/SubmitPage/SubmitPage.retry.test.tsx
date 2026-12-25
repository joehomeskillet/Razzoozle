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
vi.mock("@razzoozle/web/features/quizz/contexts/quizz-editor-context", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@razzoozle/web/features/quizz/contexts/quizz-editor-context")>()
  return {
    ...actual,
    QuizzEditorProvider: ({ children }: { children: ReactNode }) => (
      <actual.QuizzEditorProvider initialData={{
        id: "draft", subject: "Math", questions: [{
          question: "What is 2+2?", type: "choice", answers: ["3", "4"],
          solutions: [1], cooldown: 5, time: 20,
        }],
      }}>
        {children}
      </actual.QuizzEditorProvider>
    ),
  }
})
vi.mock("./RevealSection", () => ({
  default: ({ index, children }: { index: number; children: ReactNode }) =>
    index === 0 || index === 2 ? children : null,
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

async function openForm() {
  vi.useFakeTimers()
  const root = await mount(<SubmitPage />)
  Object.assign(window, { setTimeout, clearTimeout })
  const allButtons = () => [...elements(root)].filter((node) => node.tagName === "BUTTON")
  const submit = () => props(allButtons()[0])
  const sentBodies = () => sent(EVENTS.MANAGER.SUBMIT_QUESTION) as { id: string }[]
  const expire = () => act(async () => { vi.advanceTimersByTime(SUBMISSION_ACK_MS) })
  const field = (tag: string) => [...elements(root)].find((node) => node.tagName === tag)
  const type = (tag: string, value: string) => act(async () =>
    props(field(tag)!).onChange({ target: { value } }),
  )

  await type("INPUT", "Anna")
  return { allButtons, submit, sentBodies, expire, field, type }
}

it("unlocks the rendered form, retries the same submission and ignores older replies", async () => {
  const { allButtons, submit, sentBodies, expire, field, type } = await openForm()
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
  await type("TEXTAREA", "What is 3+3?")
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
  expect(field("INPUT")).toBeUndefined()
})

it("does not offer to resend the old version once the form was changed", async () => {
  const { allButtons, submit, expire, type } = await openForm()
  await act(async () => submit().onClick())
  await expire()
  expect(allButtons()).toHaveLength(2)

  await type("INPUT", "Anna B.")
  expect(allButtons()).toHaveLength(1)
  await act(async () => submit().onClick())
  expect(sent(EVENTS.MANAGER.SUBMIT_QUESTION).at(-1)).toMatchObject({ submittedBy: "Anna B." })
})

it("keeps the edited draft open when a previous version is confirmed after timeout", async () => {
  const { submit, sentBodies, expire, field, type } = await openForm()
  await act(async () => submit().onClick())
  const [first] = sentBodies()
  await expire()
  await type("TEXTAREA", "What is 3+3?")

  await reply(EVENTS.MANAGER.SUBMIT_SUCCESS, { id: first.id })
  expect(field("TEXTAREA")).toBeDefined()
  expect(props(field("TEXTAREA")!).value).toBe("What is 3+3?")
  expect(toast.success).toHaveBeenCalledExactlyOnceWith("submit:success.body")

  await act(async () => submit().onClick())
  expect(sentBodies()[1].id).not.toBe(first.id)
})

it("restores retry after undoing a question edit and reuses the id on normal submit", async () => {
  const { allButtons, submit, sentBodies, expire, type } = await openForm()
  await act(async () => submit().onClick())
  const [first] = sentBodies()
  await expire()
  await type("TEXTAREA", "What is 3+3?")
  expect(allButtons()).toHaveLength(1)

  await type("TEXTAREA", "What is 2+2?")
  await type("INPUT", " Anna ")
  expect(allButtons()).toHaveLength(2)
  await act(async () => submit().onClick())
  expect(sentBodies()).toEqual([first, first])
})

it("does not resend a confirmed version when the user restores and submits it", async () => {
  const { submit, sentBodies, expire, field, type } = await openForm()
  await act(async () => submit().onClick())
  const [first] = sentBodies()
  await expire()
  await type("TEXTAREA", "What is 3+3?")
  await reply(EVENTS.MANAGER.SUBMIT_SUCCESS, { id: first.id })

  await type("TEXTAREA", "What is 2+2?")
  await act(async () => submit().onClick())
  expect(sentBodies()).toEqual([first])
  expect(field("TEXTAREA")).toBeUndefined()
})
