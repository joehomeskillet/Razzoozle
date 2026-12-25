import { EVENTS } from "@razzoozle/common/constants"
import { act } from "react"
import { afterEach, expect, it, vi } from "vitest"

import { useQuizzManager } from "../quizzes/useQuizzManager"
import { mount, reply, resetHarness, sent, toast } from "../testHarness"
import ConfigAI from "./ConfigAI"

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => (await import("../testHarness")).socketContext)
vi.mock("react-i18next", async () => (await import("../testHarness")).i18n)
vi.mock("react-hot-toast", async () => ({ default: (await import("../testHarness")).toast }))
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => vi.fn() }))
vi.mock("@razzoozle/web/features/manager/contexts/config-context", () => ({
  useConfig: () => ({ quizz: [] }),
}))
vi.mock("@razzoozle/web/features/manager/components/console", () => ({ EmptyState: () => null }))

afterEach(resetHarness)

const generated = { quizz: { subject: "KI", questions: [] } }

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
