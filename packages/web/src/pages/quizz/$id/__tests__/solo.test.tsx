import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { SoloPhase, SubmitError } from "@razzoozle/web/features/game/stores/solo"

interface MockSoloStoreState {
  quizzId: string | null
  phase: SoloPhase
  questions: unknown[]
  currentIndex: number
  subject: string
  playerName: string
  totalPoints: number
  leaderboard: unknown[]
  lastResult: null
  lastAchievements: string[]
  answers: unknown[]
  error: string | null
  submitError: SubmitError | null
  isSubmittingScore: boolean
  autoAdvance: boolean
  loadQuiz: ReturnType<typeof vi.fn>
  setPlayerName: ReturnType<typeof vi.fn>
  startGame: ReturnType<typeof vi.fn>
  nextQuestion: ReturnType<typeof vi.fn>
  toggleAutoAdvance: ReturnType<typeof vi.fn>
  finishGame: ReturnType<typeof vi.fn>
  reset: ReturnType<typeof vi.fn>
}

const mockStore: MockSoloStoreState = {
  quizzId: "quiz-a",
  phase: "finished",
  questions: [],
  currentIndex: 0,
  subject: "Demo Quiz",
  playerName: "Alex",
  totalPoints: 250,
  leaderboard: [],
  lastResult: null,
  lastAchievements: [],
  answers: [],
  error: null,
  submitError: null,
  isSubmittingScore: false,
  autoAdvance: false,
  loadQuiz: vi.fn(),
  setPlayerName: vi.fn(),
  startGame: vi.fn(),
  nextQuestion: vi.fn(),
  toggleAutoAdvance: vi.fn(),
  finishGame: vi.fn(),
  reset: vi.fn(),
}

vi.mock("@razzoozle/web/features/game/stores/solo", () => ({
  useSoloStore: () => mockStore,
}))

vi.mock("@razzoozle/web/features/game/stores/player", () => ({
  usePlayerStore: () => ({ updatePoints: vi.fn() }),
}))

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: { component: React.ComponentType }) => opts,
  useNavigate: () => vi.fn(),
  useParams: () => ({ id: "quiz-a" }),
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}))

vi.mock("@razzoozle/web/features/game/components/solo/SoloFinishedScreen", () => ({
  default: ({ subject, totalPoints }: { subject: string; totalPoints: number }) => (
    <div data-testid="finished-screen" data-subject={subject} data-points={totalPoints} />
  ),
}))

import {
  Route,
  getSoloSubmitErrorContent,
  shouldAutoSubmitSoloScore,
} from "../solo"

const SoloPlayPage = (Route as unknown as { component: React.ComponentType }).component

beforeEach(() => {
  mockStore.quizzId = "quiz-a"
  mockStore.phase = "finished"
  mockStore.submitError = null
  mockStore.isSubmittingScore = false
})

describe("shouldAutoSubmitSoloScore", () => {
  it("submits once per quiz run and allows submitting again after switching quiz id", () => {
    expect(
      shouldAutoSubmitSoloScore({
        phase: "finished",
        quizzId: "quiz-a",
        routeId: "quiz-a",
        alreadyTriggered: false,
      }),
    ).toBe(true)

    expect(
      shouldAutoSubmitSoloScore({
        phase: "finished",
        quizzId: "quiz-a",
        routeId: "quiz-a",
        alreadyTriggered: true,
      }),
    ).toBe(false)

    // After switching route to quiz-b, finishedRef is reset to false and quizzId matches quiz-b.
    expect(
      shouldAutoSubmitSoloScore({
        phase: "finished",
        quizzId: "quiz-b",
        routeId: "quiz-b",
        alreadyTriggered: false,
      }),
    ).toBe(true)
  })

  it("refuses to submit when store quizzId does not match the active route id", () => {
    expect(
      shouldAutoSubmitSoloScore({
        phase: "finished",
        quizzId: "quiz-a",
        routeId: "quiz-b",
        alreadyTriggered: false,
      }),
    ).toBe(false)

    expect(
      shouldAutoSubmitSoloScore({
        phase: "finished",
        quizzId: null,
        routeId: "quiz-b",
        alreadyTriggered: false,
      }),
    ).toBe(false)
  })
})

describe("getSoloSubmitErrorContent & SoloPlayPage error banner", () => {
  it("renders a clear error alert with retry button on network error", () => {
    mockStore.submitError = { kind: "network" }
    const html = renderToStaticMarkup(<SoloPlayPage />)

    expect(html).toContain('data-testid="solo-score-submit-error"')
    expect(html).toContain('role="alert"')
    expect(html).toContain("errors:game.submitNetworkTitle")
    expect(html).toContain("errors:game.submitNetworkMessage")
    expect(html).toContain('data-testid="solo-score-retry"')
    expect(html).toContain("errors:game.submitRetry")
    expect(html).toContain('data-testid="finished-screen"')
  })

  it("renders a retryable alert on generic server rejection and non-retryable on deadline", () => {
    expect(getSoloSubmitErrorContent({ kind: "rejected", reason: "other" })).toEqual({
      titleKey: "errors:game.submitRejectedTitle",
      messageKey: "errors:game.submitRejectedOther",
      canRetry: true,
    })

    mockStore.submitError = { kind: "rejected", reason: "deadline" }
    const html = renderToStaticMarkup(<SoloPlayPage />)

    expect(html).toContain("errors:game.submitRejectedTitle")
    expect(html).toContain("errors:game.submitDeadlinePassed")
    expect(html).not.toContain('data-testid="solo-score-retry"')
  })

  it("renders FinishedScreen without error banner when submitError is null", () => {
    mockStore.submitError = null
    const html = renderToStaticMarkup(<SoloPlayPage />)

    expect(html).not.toContain('data-testid="solo-score-submit-error"')
    expect(html).toContain('data-testid="finished-screen"')
  })
})
