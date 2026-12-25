import { EVENTS } from "@razzoozle/common/constants"
import { act } from "react"
import { afterEach, expect, it, vi } from "vitest"

import { useQuizzManager } from "../quizzes/useQuizzManager"
import { mount, reply, resetHarness, sent, setConnected, toast } from "../testHarness"
import ConfigAI from "./ConfigAI"

const navigate = vi.hoisted(() => vi.fn())
vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => (await import("../testHarness")).socketContext)
vi.mock("react-i18next", async () => (await import("../testHarness")).i18n)
vi.mock("react-hot-toast", async () => ({ default: (await import("../testHarness")).toast }))
vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...await importOriginal<typeof import("@tanstack/react-router")>(),
  useNavigate: () => navigate,
}))
vi.mock("@razzoozle/web/features/manager/contexts/config-context", () => ({
  useConfig: () => ({ quizz: [] }),
}))
vi.mock("@razzoozle/web/features/manager/components/console", () => ({ EmptyState: () => null }))
vi.mock("@razzoozle/web/features/quizz/components/QuizzEditorSidebar", () => ({ default: () => null }))
vi.mock("@razzoozle/web/features/quizz/components/QuestionEditor", () => ({ default: () => null }))

afterEach(resetHarness)

const question = { type: "choice", question: "Which one?", answers: ["A", "B"], solutions: [0], time: 20, cooldown: 5 }
const generated = { quizz: { subject: "KI", questions: [question] } }

it("opens a draft and skips the save when a generated answer is unmarked", async () => {
  await mount(<ConfigAI />)
  const unmarked = { ...question, solutions: [] }
  const setItem = vi.fn()
  vi.stubGlobal("localStorage", { setItem })
  await import("@razzoozle/web/features/quizz/components/QuizzEditorShell")
  await reply(EVENTS.AI.QUIZ_GENERATED, {
    quizz: { subject: "Generated quiz", questions: [unmarked] },
  })

  await vi.waitFor(() => expect(navigate).toHaveBeenCalledTimes(1))
  expect(sent(EVENTS.QUIZZ.SAVE)).toEqual([])
  const [key, raw] = setItem.mock.calls[0]
  expect(JSON.parse(raw)).toMatchObject({ subject: "Generated quiz", questions: [unmarked] })
  expect(navigate).toHaveBeenCalledWith({ to: "/manager/quizz", state: { aiQuizDraftKey: key } })
})

it("saves a generated quiz after the running quiz action and waits for its own reply", async () => {
  let manager: ReturnType<typeof useQuizzManager> | undefined
  const QuizTab = () => {
    manager = useQuizzManager()
    return null
  }
  await mount(
    <>
      <QuizTab />
      <ConfigAI />
    </>,
  )
  await act(async () => manager?.handleBulkDelete(["a"]))
  await reply(EVENTS.AI.QUIZ_GENERATED, generated)
  expect(sent(EVENTS.QUIZZ.SAVE)).toEqual([])

  // The refusal belongs to the delete.
  await reply(EVENTS.QUIZZ.ERROR, "errors:quizz.notFound")
  expect(sent(EVENTS.QUIZZ.SAVE)).toHaveLength(1)
  expect(toast.success).not.toHaveBeenCalled()

  await reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "ki" })
  expect(toast.success).toHaveBeenCalledExactlyOnceWith("manager:ai.generate.quizCreated")
  expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:quizz.notFound")
})

it("opens a draft when the server finds a mistake in the generated quiz", async () => {
  await mount(<ConfigAI />)
  const setItem = vi.fn()
  vi.stubGlobal("localStorage", { setItem })
  await reply(EVENTS.AI.QUIZ_GENERATED, generated)
  await reply(EVENTS.QUIZZ.ERROR, "errors:quizz.answerEmpty")

  await vi.waitFor(() => expect(navigate).toHaveBeenCalledTimes(1))
  const [key, raw] = setItem.mock.calls[0]
  expect(JSON.parse(raw)).toMatchObject(generated.quizz)
  expect(navigate).toHaveBeenCalledWith({ to: "/manager/quizz", state: { aiQuizDraftKey: key } })
  expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:quizz.answerEmpty")
  expect(toast.success).not.toHaveBeenCalled()
  expect(sent(EVENTS.QUIZZ.SAVE)).toHaveLength(1)
})

it.each([
  ["the storage failed", () => reply(EVENTS.QUIZZ.ERROR, "errors:quizz.storageFailed")],
  ["the connection is lost", () => setConnected(false)],
  ["no reply comes", () => act(async () => vi.advanceTimersByTime(8000))],
])("opens no draft of a quiz that may be saved: %s", async (_name, end) => {
  await mount(<ConfigAI />)
  const setItem = vi.fn()
  vi.stubGlobal("localStorage", { setItem })
  await import("@razzoozle/web/features/quizz/components/QuizzEditorShell")
  vi.useFakeTimers()
  await reply(EVENTS.AI.QUIZ_GENERATED, generated)
  await end()
  vi.useRealTimers()

  expect(toast.error).toHaveBeenCalledTimes(1)
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(setItem).not.toHaveBeenCalled()
  expect(navigate).not.toHaveBeenCalled()
})

it("reports a generated quiz the server does not save", async () => {
  await mount(<ConfigAI />)
  await reply(EVENTS.AI.QUIZ_GENERATED, generated)
  await reply(EVENTS.QUIZZ.ERROR, "errors:quizz.failedToSave")
  expect(toast.success).not.toHaveBeenCalled()
  expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:quizz.failedToSave")
})

it("saves a generated quiz without an ID and ignores replies that name another request", async () => {
  await mount(<ConfigAI />)
  await reply(EVENTS.AI.QUIZ_GENERATED, generated)
  expect(sent(EVENTS.QUIZZ.SAVE)).toEqual([generated.quizz])

  await reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "x", requestId: "foreign-id" })
  await reply(EVENTS.QUIZZ.ERROR, "errors:quizz.conflict", "foreign-id")
  expect(toast.success).not.toHaveBeenCalled()
  expect(toast.error).not.toHaveBeenCalled()

  await reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "ki" })
  expect(toast.success).toHaveBeenCalledExactlyOnceWith("manager:ai.generate.quizCreated")
})
