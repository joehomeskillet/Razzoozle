import { EVENTS } from "@razzoozle/common/constants"
import { act, type ComponentProps } from "react"
import { afterEach, expect, it, vi } from "vitest"

import { useQuizzManager } from "../quizzes/useQuizzManager"
import { mount, reply, resetHarness, sent, setConnected, toast, unmount } from "../testHarness"
import ConfigAI from "./ConfigAI"
import type QuizGenSection from "./QuizGenSection"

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
let controls: ComponentProps<typeof QuizGenSection>
vi.mock("./QuizGenSection", () => ({
  default: (props: ComponentProps<typeof QuizGenSection>) => {
    controls = props
    return null
  },
}))

afterEach(resetHarness)

const question = { type: "choice", question: "Which one?", answers: ["A", "B"], solutions: [0], time: 20, cooldown: 5 }
const generated = { quizz: { subject: "KI", questions: [question] } }
const quizDialog = <ConfigAI onConfigureProfile={() => {}} />
const generate = async () => {
  await reply(EVENTS.AI.SETTINGS, {
    text: { activeProvider: "local", providers: [{ id: "local", kind: "openai-compatible", baseUrl: "http://localhost" }] },
    image: { activeProvider: "off", providers: [] },
  })
  await act(async () => controls.setTopic("Topic"))
  await act(async () => controls.generateQuiz())
  return (sent(EVENTS.AI.GENERATE_QUIZ).at(-1) as { requestId?: string }).requestId
}
const receiveQuiz = async (payload = generated) =>
  reply(EVENTS.AI.QUIZ_GENERATED, { ...payload, requestId: await generate() })

it("unlocks on disconnect and accepts only the current generation after reconnecting", async () => {
  await mount(quizDialog)
  const first = await generate()
  expect(controls.generating).toBe(true)
  await setConnected(false)
  expect(controls.generating).toBe(false)
  await setConnected(true)
  const second = await generate()
  expect(second).toEqual(expect.any(String))
  expect(second).not.toBe(first)
  await reply(EVENTS.AI.ERROR, "errors:ai.invalidOutput", first)
  await reply(EVENTS.AI.QUIZ_GENERATED, { ...generated, requestId: first })
  expect(controls.generating).toBe(true)
  expect(sent(EVENTS.QUIZZ.SAVE)).toEqual([])
  await reply(EVENTS.AI.ERROR, "errors:ai.invalidOutput", second)
  expect(controls.generating).toBe(false)
  expect(toast.error).toHaveBeenLastCalledWith("errors:ai.invalidOutput")
})

it("does not save a reply from a closed quiz dialog", async () => {
  await mount(quizDialog)
  const first = await generate()
  await unmount()
  await mount(quizDialog)
  await reply(EVENTS.AI.QUIZ_GENERATED, { ...generated, requestId: first })
  expect(sent(EVENTS.QUIZZ.SAVE)).toEqual([])
  const second = await generate()
  await reply(EVENTS.AI.QUIZ_GENERATED, { ...generated, requestId: first })
  expect(sent(EVENTS.QUIZZ.SAVE)).toEqual([])
  await reply(EVENTS.AI.QUIZ_GENERATED, { ...generated, requestId: second })
  await reply(EVENTS.AI.QUIZ_GENERATED, { ...generated, requestId: second })
  expect(sent(EVENTS.QUIZZ.SAVE)).toEqual([generated.quizz])
  await reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "ki" })
})

it("opens a draft and skips the save when a generated answer is unmarked", async () => {
  await mount(quizDialog)
  const unmarked = { ...question, solutions: [] }
  const setItem = vi.fn()
  vi.stubGlobal("localStorage", { setItem })
  await import("@razzoozle/web/features/quizz/components/QuizzEditorShell")
  await receiveQuiz({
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
      {quizDialog}
    </>,
  )
  await act(async () => manager?.handleBulkDelete(["a"]))
  await receiveQuiz()
  expect(sent(EVENTS.QUIZZ.SAVE)).toEqual([])

  // The refusal belongs to the delete.
  await reply(EVENTS.QUIZZ.ERROR, "errors:quizz.notFound")
  expect(sent(EVENTS.QUIZZ.SAVE)).toHaveLength(1)
  expect(toast.success).not.toHaveBeenCalled()

  await reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "ki" })
  expect(toast.success).toHaveBeenCalledExactlyOnceWith("manager:ai.generate.quizCreated")
  expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:quizz.notFound")
})

it("drops a queued save when the quiz dialog closes before the save starts", async () => {
  let manager: ReturnType<typeof useQuizzManager> | undefined
  const QuizTab = () => {
    manager = useQuizzManager()
    return null
  }
  await mount(<><QuizTab />{quizDialog}</>)
  await act(async () => manager?.handleBulkDelete(["a"]))
  await receiveQuiz()
  await unmount()
  await reply(EVENTS.QUIZZ.ERROR, "errors:quizz.notFound")
  expect(sent(EVENTS.QUIZZ.SAVE)).toEqual([])
})

it("opens a draft when the server finds a mistake in the generated quiz", async () => {
  await mount(quizDialog)
  const setItem = vi.fn()
  vi.stubGlobal("localStorage", { setItem })
  await receiveQuiz()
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
  await mount(quizDialog)
  const setItem = vi.fn()
  vi.stubGlobal("localStorage", { setItem })
  await import("@razzoozle/web/features/quizz/components/QuizzEditorShell")
  vi.useFakeTimers()
  await receiveQuiz()
  await end()
  vi.useRealTimers()

  expect(toast.error).toHaveBeenCalledTimes(1)
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(setItem).not.toHaveBeenCalled()
  expect(navigate).not.toHaveBeenCalled()
})

it("reports a generated quiz the server does not save", async () => {
  await mount(quizDialog)
  await receiveQuiz()
  await reply(EVENTS.QUIZZ.ERROR, "errors:quizz.failedToSave")
  expect(toast.success).not.toHaveBeenCalled()
  expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:quizz.failedToSave")
})

it("saves a generated quiz without an ID and ignores replies that name another request", async () => {
  await mount(quizDialog)
  await receiveQuiz()
  expect(sent(EVENTS.QUIZZ.SAVE)).toEqual([generated.quizz])

  await reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "x", requestId: "foreign-id" })
  await reply(EVENTS.QUIZZ.ERROR, "errors:quizz.conflict", "foreign-id")
  expect(toast.success).not.toHaveBeenCalled()
  expect(toast.error).not.toHaveBeenCalled()

  await reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "ki" })
  expect(toast.success).toHaveBeenCalledExactlyOnceWith("manager:ai.generate.quizCreated")
})
