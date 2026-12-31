import { EVENTS } from "@razzoozle/common/constants"
import frQuizz from "@razzoozle/web/locales/fr/quizz.json"
import { act, type ComponentProps } from "react"
import { afterEach, expect, it, vi } from "vitest"

import { useQuizzManager } from "../quizzes/useQuizzManager"
import { acknowledge, io, mount, reply, resetHarness, sent, setConnected, toast, unmount } from "../testHarness"
import ConfigAI from "./ConfigAI"
import type QuizGenSection from "./QuizGenSection"
import type TextProviderSection from "./TextProviderSection"

const navigate = vi.hoisted(() => vi.fn())
const removeToast = vi.hoisted(() => vi.fn())
const language = vi.hoisted(() => ({ language: "fr-CH", resolvedLanguage: "fr" as string | undefined }))
vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => (await import("../testHarness")).socketContext)
vi.mock("react-i18next", async () => {
  const { t } = (await import("../testHarness")).i18n.useTranslation()
  return {
    useTranslation: () => ({
      i18n: language,
      t: (key: string, options?: Parameters<typeof t>[1]) => {
        if (key === "quizz:boolean.true") return frQuizz.boolean.true
        if (key === "quizz:boolean.false") return frQuizz.boolean.false
        return t(key, options)
      },
    }),
  }
})
vi.mock("react-hot-toast", async () => ({ default: { ...(await import("../testHarness")).toast, remove: removeToast } }))
vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...await importOriginal<typeof import("@tanstack/react-router")>(),
  useNavigate: () => navigate,
  useBlocker: () => ({ status: "idle" }),
}))
vi.mock("@razzoozle/web/features/manager/contexts/config-context", () => ({
  useConfig: () => ({ quizz: [] }),
}))
vi.mock("@razzoozle/web/features/manager/components/console", () => ({ EmptyState: () => null }))
vi.mock("@razzoozle/web/features/quizz/components/QuizzEditorSidebar", () => ({ default: () => null }))
vi.mock("@razzoozle/web/features/quizz/components/QuestionEditor", () => ({ default: () => null }))
let controls: ComponentProps<typeof QuizGenSection>
let keys: ComponentProps<typeof TextProviderSection>
vi.mock("./TextProviderSection", () => ({
  default: (props: ComponentProps<typeof TextProviderSection>) => {
    keys = props
    return null
  },
}))
vi.mock("./ImageSection", () => ({ default: () => null }))
let saveForm = () => {}
let saveDisabled = false
vi.mock("@razzoozle/web/components/ui", () => ({
  ActionFooterCompact: ({ actions }: { actions: { onClick: () => void; disabled: boolean }[] }) => {
    saveForm = actions[0].onClick
    saveDisabled = actions[0].disabled
    return null
  },
}))
vi.mock("./QuizGenSection", () => ({
  default: (props: ComponentProps<typeof QuizGenSection>) => {
    controls = props
    return null
  },
}))

afterEach(async () => {
  language.resolvedLanguage = "fr"
  await resetHarness()
})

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

it.each([["fr", "fr"], [undefined, "fr-CH"]])("generates a quiz in the interface language (%s)", async (resolved, expected) => {
  language.resolvedLanguage = resolved
  await mount(quizDialog)
  await generate()
  expect(sent(EVENTS.AI.GENERATE_QUIZ)).toEqual([expect.objectContaining({ language: expected })])
})

it("saves localized boolean labels and preserves the generated solution", async () => {
  await mount(quizDialog)
  const boolean = { ...question, type: "boolean", answers: ["True", "False"], solutions: [1] }
  await receiveQuiz({ quizz: { subject: "KI", questions: [question, boolean] } })

  expect(sent(EVENTS.QUIZZ.SAVE)).toEqual([{
    subject: "KI",
    questions: [question, { ...boolean, answers: [frQuizz.boolean.true, frQuizz.boolean.false] }],
  }])
})

/** What the server has stored: A is active, only the providers in `withKey` have a key. */
const served = (withKey: string[] = [], model = "") => ({
  text: {
    activeProvider: "a",
    providers: ["a", "b"].map((id) => ({ id, label: id, kind: "openai", model, keyConfigured: withKey.includes(id) })),
  },
  image: { activeProvider: "off", providers: [] },
})
const typeKey = async (key = "sk-typed") => {
  await mount(<ConfigAI />)
  await reply(EVENTS.AI.SETTINGS, served())
  await act(async () => keys.setKeyInput(key))
}
const loseAnswer = () =>
  act(async () => io.emit.mock.calls.filter(([event]) => event === EVENTS.AI.SET_KEY).at(-1)?.[2](new Error("no answer")))

it("keeps the typed key and says nothing until the server has stored it", async () => {
  await typeKey()
  await act(async () => keys.saveKey("a"))
  expect(sent(EVENTS.AI.SET_KEY)).toEqual([{ providerId: "a", key: "sk-typed" }])
  expect(keys.keyInput).toBe("sk-typed")
  expect(keys.savingKey).toBe(true)
  expect(toast.success).not.toHaveBeenCalled()

  await acknowledge(EVENTS.AI.SET_KEY, true)
  expect(keys.keyInput).toBe("")
  expect(keys.savingKey).toBe(false)
  expect(toast.success).toHaveBeenCalledExactlyOnceWith("manager:ai.keySaved")
})

it("keeps the typed key when the server refuses it, and gives the reason once", async () => {
  await typeKey()
  await act(async () => keys.saveKey("a"))
  await reply(EVENTS.AI.ERROR, "errors:ai.saveFailed")
  await acknowledge(EVENTS.AI.SET_KEY, false)
  expect(keys.keyInput).toBe("sk-typed")
  expect(keys.savingKey).toBe(false)
  expect(toast.success).not.toHaveBeenCalled()
  expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:ai.saveFailed")
})

it("keeps the typed key without an answer and without a connection", async () => {
  await typeKey()
  await act(async () => keys.saveKey("a"))
  await loseAnswer()
  expect(toast.error).toHaveBeenLastCalledWith("errors:connection.timeout")

  await act(async () => keys.saveKey("a"))
  await setConnected(false)
  await loseAnswer()
  expect(toast.error).toHaveBeenLastCalledWith("errors:connection.interrupted")

  await act(async () => keys.saveKey("a"))
  expect(toast.error).toHaveBeenLastCalledWith("errors:connection.offline")
  expect(sent(EVENTS.AI.SET_KEY)).toHaveLength(2)
  expect(keys.keyInput).toBe("sk-typed")
  expect(keys.savingKey).toBe(false)
  expect(toast.success).not.toHaveBeenCalled()
})

it("does not clear the field of another provider with a late confirmation", async () => {
  await typeKey()
  await act(async () => keys.saveKey("a"))
  await act(async () => keys.setActiveProvider("b"))
  expect(keys.savingKey).toBe(false)
  await act(async () => keys.setKeyInput("sk-of-b"))
  // The server sends its settings along, where A is still the active provider.
  await reply(EVENTS.AI.SETTINGS, served(["a"]))
  await acknowledge(EVENTS.AI.SET_KEY, true)
  expect(keys.keyInput).toBe("sk-of-b")
  expect(keys.selectedProvider?.id).toBe("b")
  expect(keys.settings.text.providers.map(({ keyConfigured }) => keyConfigured)).toEqual([true, false])
})

it("does not clear a newer key of the same provider with the confirmation of the earlier one", async () => {
  await typeKey()
  await act(async () => keys.saveKey("a"))
  await act(async () => keys.setActiveProvider("b"))
  await act(async () => keys.setKeyInput("sk-of-b"))
  await act(async () => keys.saveKey("b"))
  await act(async () => keys.setActiveProvider("a"))
  await act(async () => keys.setKeyInput("sk-newer"))
  const [toA] = io.emit.mock.calls.filter(([event]) => event === EVENTS.AI.SET_KEY)
  await act(async () => toA[2](null, true))
  expect(keys.keyInput).toBe("sk-newer")
})

it("takes over what the server made of saved settings", async () => {
  await typeKey("")
  await act(async () => keys.updateTextProvider("a", { model: "trimmed " }))
  await act(async () => saveForm())
  await acknowledge(EVENTS.AI.SET_SETTINGS, served([], "trimmed"))
  expect(keys.selectedProvider?.model).toBe("trimmed")
  expect(saveDisabled).toBe(true)
})

it("keeps provider and key when the answer to an earlier saved form arrives late", async () => {
  await typeKey("")
  await act(async () => keys.updateTextProvider("a", { model: "confirmed-model" }))
  await act(async () => saveForm())
  await act(async () => keys.setActiveProvider("b"))
  await act(async () => keys.setKeyInput("sk-of-b"))
  await act(async () => keys.saveKey("b"))
  await reply(EVENTS.AI.SETTINGS, served(["b"]))
  expect(saveDisabled).toBe(true)
  await acknowledge(EVENTS.AI.SET_SETTINGS, served(["b"], "confirmed-model"))
  expect(keys.selectedProvider?.id).toBe("b")
  expect(keys.keyInput).toBe("sk-of-b")
})

it("sends only one settings write and keeps a model edit made while it is pending", async () => {
  await typeKey("")
  await act(async () => keys.updateTextProvider("a", { model: "confirmed-model" }))
  await act(async () => saveForm())
  await act(async () => keys.updateTextProvider("a", { model: "" }))
  expect(saveDisabled).toBe(true)
  await act(async () => saveForm())
  await acknowledge(EVENTS.AI.SET_SETTINGS, served([], "confirmed-model"))
  expect(keys.selectedProvider?.model).toBe("")
  expect(sent(EVENTS.AI.SET_SETTINGS)).toHaveLength(1)
  expect(saveDisabled).toBe(false)
})

it.each([false, true])("releases an unanswered settings write (disconnected: %s)", async (disconnect) => {
  await typeKey("")
  await act(async () => keys.updateTextProvider("a", { model: "first-model" }))
  await act(async () => saveForm())
  const first = io.emit.mock.calls.find(([event]) => event === EVENTS.AI.SET_SETTINGS)?.[2]
  if (disconnect) await setConnected(false)
  await act(async () => first(new Error("no answer")))
  expect(saveDisabled).toBe(false)
  expect(toast.error).toHaveBeenLastCalledWith(disconnect ? "errors:connection.interrupted" : "errors:connection.timeout")
  if (disconnect) await setConnected(true)

  await act(async () => keys.updateTextProvider("a", { model: "" }))
  expect(keys.testNeedsSave).toBe(true)
  await act(async () => saveForm())
  await reply(EVENTS.AI.SET_SETTINGS_SUCCESS, "")
  await reply(EVENTS.AI.SETTINGS, served([], "first-model"))
  expect(keys.selectedProvider?.model).toBe("")
  expect(saveDisabled).toBe(true)
  expect(sent(EVENTS.AI.SET_SETTINGS)).toHaveLength(2)
  await acknowledge(EVENTS.AI.SET_SETTINGS, served())
  expect(keys.testNeedsSave).toBe(false)
})

it("releases a refused settings write and leaves edits available to correct", async () => {
  await typeKey("")
  await act(async () => keys.updateTextProvider("a", { model: "test-model" }))
  await act(async () => saveForm())
  await reply(EVENTS.AI.ERROR, "errors:ai.saveFailed")
  await acknowledge(EVENTS.AI.SET_SETTINGS, null)
  expect(keys.selectedProvider?.model).toBe("test-model")
  expect(saveDisabled).toBe(false)
  expect(toast.success).not.toHaveBeenCalled()
  expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:ai.saveFailed")
})

it("does not test the stored provider after selecting another one", async () => {
  await typeKey("")
  await act(async () => keys.setActiveProvider("b"))
  expect(keys.testNeedsSave).toBe(true)
  await act(async () => keys.testProvider())
  expect(sent(EVENTS.AI.TEST_PROVIDER)).toEqual([])
  await act(async () => saveForm())
  await acknowledge(EVENTS.AI.SET_SETTINGS, { ...served(), text: { ...served().text, activeProvider: "b" } })
  expect(keys.testNeedsSave).toBe(false)
  await act(async () => keys.testProvider())
  expect(sent(EVENTS.AI.TEST_PROVIDER)).toEqual([{}])
})

it("clears a successful connection test after editing the model", async () => {
  await typeKey("")
  await act(async () => keys.testProvider())
  toast.success.mockReturnValueOnce("connection-test-toast")
  await reply(EVENTS.AI.TEST_RESULT, { ok: true, message: "manager:ai.testOk" })
  expect(keys.lastTest).toBe("ok")
  await act(async () => keys.updateTextProvider("a", { model: "next-model" }))
  expect(keys.lastTest).toBeNull()
  expect(keys.lastTestMessage).toBeNull()
  expect(removeToast).toHaveBeenCalledWith("connection-test-toast")
})

it("ignores a test result after editing even if the edit is undone before it arrives", async () => {
  await typeKey("")
  await act(async () => keys.testProvider())
  await act(async () => keys.updateTextProvider("a", { model: "other-model" }))
  await act(async () => keys.updateTextProvider("a", { model: "" }))
  await reply(EVENTS.AI.TEST_RESULT, { ok: true, message: "manager:ai.testOk" })
  expect(keys.testing).toBe(false)
  expect(keys.lastTest).toBeNull()
  expect(toast.success).not.toHaveBeenCalled()
})

it("keeps a refused key although another provider was opened meanwhile", async () => {
  await typeKey()
  await act(async () => keys.saveKey("a"))
  await act(async () => keys.setActiveProvider("b"))
  expect(keys.keyInput).toBe("")
  await reply(EVENTS.AI.ERROR, "errors:ai.saveFailed")
  await acknowledge(EVENTS.AI.SET_KEY, false)
  await act(async () => keys.setActiveProvider("a"))
  expect(keys.keyInput).toBe("sk-typed")
})

it("confirms a removed key only after the server", async () => {
  await typeKey("")
  await act(async () => keys.clearKey("a"))
  expect(sent(EVENTS.AI.SET_KEY)).toEqual([{ providerId: "a", key: "" }])
  expect(toast.success).not.toHaveBeenCalled()
  await acknowledge(EVENTS.AI.SET_KEY, true)
  expect(toast.success).toHaveBeenCalledExactlyOnceWith("manager:ai.keyCleared")
})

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
  await import("@razzoozle/web/features/quizz/drafts")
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
  expect(controls.generatedQuizId).toBeNull()

  // The refusal belongs to the delete.
  await reply(EVENTS.QUIZZ.ERROR, "errors:quizz.notFound")
  expect(sent(EVENTS.QUIZZ.SAVE)).toHaveLength(1)
  expect(toast.success).not.toHaveBeenCalled()

  await reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "ki" })
  expect(controls.generatedQuizId).toBe("ki")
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
  await import("@razzoozle/web/features/quizz/drafts")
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
