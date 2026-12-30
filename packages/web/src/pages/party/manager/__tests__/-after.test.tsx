import { EVENTS } from "@razzoozle/common/constants"
import { STATUS } from "@razzoozle/common/types/game/status"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import {
  button, cleanup, click, emit, emitted, findAll, fire, hasText, render, setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { Route } from "@razzoozle/web/pages/party/manager/$gameId"
import { act, type ReactNode } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const navigate = vi.hoisted(() => vi.fn())

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  useNavigate: () => navigate,
  useParams: () => ({ gameId: "game-a" }),
  useBlocker: () => ({ status: "idle" }),
}))
vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => ({
  ...(await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")).socketContextMock,
  useClockSync: vi.fn(),
}))
vi.mock("react-i18next", async (original) => ({
  ...(await original<object>()),
  ...(await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")).i18nMock,
}))
vi.mock("react-hot-toast", () => ({ default: { error: vi.fn() } }))
vi.mock("@razzoozle/web/features/game/components/GameWrapper", () => ({
  default: ({ toolbarAction, onBack }: { toolbarAction?: ReactNode; onBack: () => void }) => (
    <nav>{toolbarAction}<button onClick={() => onBack()}>Door</button></nav>
  ),
}))
vi.mock("@razzoozle/web/features/manager/components/configurations/ExperienceStartWarning",
  () => ({ default: () => null }))

const acknowledge = (event: string, answer: boolean | string | null, error: Error | null = null) =>
  act(async () => {
    const call = emit.mock.calls.filter(([name]) => name === event).at(-1)
    expect(call, event).toBeDefined()
    call?.[2](error, answer)
  })

const finish = (data: { quizId?: string } = { quizId: "quiz-a" }) =>
  fire(EVENTS.GAME.STATUS, { name: STATUS.FINISHED, data: { top: [], ...data } })

beforeEach(() => {
  setupDom()
  Object.assign(document, { documentElement: Object.assign(document.createElement("html"), { dataset: {} }) })
  const store = useManagerStore.getState()
  store.reset()
  store.setGameId("game-a")
  store.setStatus(STATUS.SHOW_ROOM, { text: "x" })
  const Host = Route.options.component!
  render(<Host />)
})
afterEach(cleanup)

it("offers only one filled action and opens the confirmed result after ending", async () => {
  expect(emitted(EVENTS.MANAGER.GET_RESULT_ID)).toEqual([])
  expect(hasText("manager:after.again")).toBe(false)
  finish()
  expect(button("manager:after.again").className).toContain("button-primary")
  expect(hasText("manager:after.result")).toBe(false)
  expect(emitted(EVENTS.MANAGER.GET_RESULT_ID)).toEqual([{ gameId: "game-a" }])
  await acknowledge(EVENTS.MANAGER.GET_RESULT_ID, "result-a")

  const result = button("manager:after.result")
  expect(result.className).toContain("button-stage")
  expect(button("manager:after.allPlaces").className).toContain("button-stage")
  click(result)
  click(result)
  expect(emitted(EVENTS.MANAGER.END_GAME)).toEqual([{ gameId: "game-a" }])
  expect(navigate).not.toHaveBeenCalled()

  await acknowledge(EVENTS.MANAGER.END_GAME, true)
  expect(navigate).toHaveBeenCalledExactlyOnceWith({
    to: "/manager/config/$tab", params: { tab: "results" }, search: { result: "result-a" },
  })
})

it("keeps a restored finale playable without quizId or a result ID", async () => {
  fire(EVENTS.MANAGER.SUCCESS_RECONNECT, {
    gameId: "game-a", hasControl: true,
    status: { name: STATUS.FINISHED, data: { top: [] } },
    currentQuestion: { current: 1, total: 1 }, players: [],
  })
  await acknowledge(EVENTS.MANAGER.GET_RESULT_ID, null)
  expect(hasText("manager:after.again")).toBe(false)
  expect(hasText("manager:after.result")).toBe(false)
  expect(button("manager:after.allPlaces")).toBeDefined()

  click(button("Door"))
  expect(findAll(({ role }) => role === "alertdialog")).toEqual([])
  expect(emitted(EVENTS.MANAGER.END_GAME)).toEqual([{ gameId: "game-a" }])
  expect(navigate).not.toHaveBeenCalled()
  await acknowledge(EVENTS.MANAGER.END_GAME, true)
  expect(navigate).toHaveBeenCalledExactlyOnceWith({ to: "/manager/config" })
})

it("stays in the finale when ending times out and allows a retry", async () => {
  finish()
  click(button("manager:after.again"))
  await acknowledge(EVENTS.MANAGER.END_GAME, null, new Error("operation has timed out"))
  expect(navigate).not.toHaveBeenCalled()
  expect(button("manager:after.again").disabled).toBeFalsy()

  click(button("manager:after.again"))
  expect(emitted(EVENTS.MANAGER.END_GAME)).toHaveLength(2)
  await acknowledge(EVENTS.MANAGER.END_GAME, true)
  expect(navigate).toHaveBeenCalledExactlyOnceWith({
    to: "/manager/config/$tab", params: { tab: "play" }, search: { again: "quiz-a" },
  })
})
