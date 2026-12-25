import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, expect, it, vi } from "vitest"
import { useAnswerStore } from "../../stores/answer"
import { usePlayerStore } from "../../stores/player"
import Answers from "./Answers"

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useEvent: vi.fn(),
  useSocket: () => ({ socket: { emit: vi.fn() } }),
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

vi.mock("../../stores/player", async (importOriginal) => {
  const { usePlayerStore: store } = await importOriginal<typeof import("../../stores/player")>()
  return {
    usePlayerStore: Object.assign((select = (state: ReturnType<typeof store.getState>) => state) => select(store.getState()), store),
  }
})

vi.mock("../../stores/answer", async (importOriginal) => {
  const { useAnswerStore: store } = await importOriginal<typeof import("../../stores/answer")>()
  return {
    useAnswerStore: Object.assign((select: (state: ReturnType<typeof store.getState>) => unknown) => select(store.getState()), store),
  }
})

afterEach(() => {
  vi.unstubAllGlobals()
  usePlayerStore.getState().reset()
  useAnswerStore.getState().setAlreadyAnswered(null, false)
})

it("shows the Pyramid confidence wager for a player who reconnects after answering", () => {
  vi.stubGlobal("localStorage", { getItem: () => "test-token" })
  const player = usePlayerStore.getState()
  player.setGameId("game-1")
  player.setPlayer({ username: "Ada" })
  player.receivePyramidExperienceTransition({
    mode: "pyramidClimb",
    phase: "question",
    revision: 1,
    payload: {
      mode: "pyramid",
      data: {
        stepCount: 9,
        background: { seed: "1", recipeVersion: 1 },
        teamSteps: [
          { teamId: "blue", name: "Blue", rank: 1, score: 10, step: 1, delta: 1, answeredCount: 1, memberCount: 1 },
        ],
      },
    },
  })
  useAnswerStore.getState().setAlreadyAnswered("game-1", true)

  const markup = renderToStaticMarkup(
    <Answers data={{ question: "Which answer?", answers: ["A", "B"], time: 20, totalPlayer: 1 }} />,
  )
  expect(markup).toContain('data-testid="pyramid-confidence-selector"')
})
