import type { CommonStatusDataMap } from "@razzoozle/common/types/game/status"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"
import Result from "./Result"

const answerState: {
  submittedText?: string
  submittedNumber?: number
  submittedSlotIndices?: number[]
  submittedChunks?: string[]
} = {}

const playerStore = {
  flowerBattlePlayerStatus: null,
  updatePoints: vi.fn(),
}

vi.mock("@razzoozle/web/features/game/stores/player", () => ({
  usePlayerStore: () => playerStore,
}))

vi.mock("@razzoozle/web/features/game/stores/answer", () => ({
  useAnswerStore: (
    selector: (state: {
      submittedText?: string
      submittedNumber?: number
      submittedSlotIndices?: number[]
      submittedChunks?: string[]
    }) => unknown,
  ) => selector(answerState),
}))

vi.mock("@razzoozle/web/features/game/stores/sound", () => ({
  useSoundStore: (selector: (state: { muted: boolean }) => unknown) =>
    selector({ muted: true }),
}))

vi.mock("@razzoozle/web/features/game/animation/presets", () => ({
  useReveal: () => ({
    pop: () => ({}),
    reduced: true,
    snap: {},
  }),
}))

vi.mock("@razzoozle/web/features/game/utils/sfx", () => ({
  useSoundUrl: () => "/sounds/mock.mp3",
}))

vi.mock("@razzoozle/web/features/game/utils/firstCorrectSound", () => ({
  playFirstCorrectSound: vi.fn(),
}))

vi.mock("@razzoozle/web/features/game/utils/haptics", () => ({
  hapticTap: vi.fn(),
  hapticCountdown: vi.fn(),
  hapticAchievement: vi.fn(),
  hapticError: vi.fn(),
  hapticSuccess: vi.fn(),
  hapticWin: vi.fn(),
}))

vi.mock("@razzoozle/web/features/game/utils/achievementsStore", () => ({
  persistAchievements: vi.fn(),
}))

vi.mock("@razzoozle/web/features/game/utils/confetti", () => ({
  fireTierConfetti: vi.fn(),
}))

vi.mock("@razzoozle/web/features/game/components/icons/CricleCheck", () => ({
  default: () => null,
}))

vi.mock("@razzoozle/web/features/game/components/icons/CricleXmark", () => ({
  default: () => null,
}))

vi.mock("@razzoozle/web/features/game/components/RewardStack", () => ({
  default: () => null,
}))

vi.mock("@razzoozle/web/features/game/recap/RoundRecapStrip", () => ({
  default: () => null,
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) =>
      key === "game:matching.correctMatches" ? "Richtige Zuordnungen" : key,
  }),
}))

type ShowResult = CommonStatusDataMap["SHOW_RESULT"]

const PAIRS = "Hund → Welpe · Pferd → Fohlen · Huhn → Küken"
const TARGETS = ["Welpe", "Fohlen", "Küken"]

const baseResult: ShowResult = {
  correct: false,
  message: "game:wrong",
  points: 0,
  myPoints: 0,
  rank: 1,
  aheadOfMe: null,
  playerCount: 1,
  correctAnswer: PAIRS,
  correctMatches: TARGETS,
}

function renderResult(overrides: Partial<ShowResult> = {}): string {
  return renderToStaticMarkup(
    <Result audience="player" data={{ ...baseResult, ...overrides }} />,
  )
}

describe("Result matching reveal", () => {
  beforeEach(() => {
    answerState.submittedText = undefined
    answerState.submittedNumber = undefined
    answerState.submittedSlotIndices = undefined
    answerState.submittedChunks = undefined
    playerStore.updatePoints.mockClear()
  })

  it("shows one card per pair under Richtige Zuordnungen", () => {
    const html = renderResult()

    expect(html).toContain("Richtige Zuordnungen")
    expect(html).toContain("Hund → Welpe")
    expect(html).toContain("Pferd → Fohlen")
    expect(html).toContain("Huhn → Küken")
    expect(html).not.toContain(">Welpe<")
    expect(html).not.toContain(">Fohlen<")
    expect(html).not.toContain(">Küken<")
  })

  it("keeps a long unbreakable label inside the reveal chip", () => {
    const pair = `${"Donaudampfschifffahrt".repeat(6)} → Schiff`
    const html = renderResult({
      correctMatches: ["Schiff"],
      correctAnswer: pair,
    })
    const end = html.indexOf(pair)
    const chip = html.slice(html.lastIndexOf("<div", end), end)

    expect(chip).toContain("max-w-full")
    expect(chip).toContain("wrap-anywhere")
  })

  it("grades the player's targets against correctMatches, not the pair text", () => {
    answerState.submittedChunks = ["Fohlen", "Welpe", "Küken"]

    const html = renderResult()

    expect(html).toContain('bg-state-wrong text-state-wrong-text">Fohlen')
    expect(html).toContain('bg-state-wrong text-state-wrong-text">Welpe')
    expect(html).toContain('bg-state-correct text-state-correct-text">Küken')
    expect(html).toContain("Hund → Welpe")
    expect(html).toContain("Pferd → Fohlen")
    expect(html).not.toContain('bg-state-wrong text-state-wrong-text">Hund → Welpe')
  })

  it("keeps a fully correct target list green while the reveal shows pairs", () => {
    answerState.submittedChunks = ["Welpe", "Fohlen", "Küken"]

    const html = renderResult({ correct: true, message: "game:correct" })

    expect(html).toContain('bg-state-correct text-state-correct-text">Welpe')
    expect(html).toContain('bg-state-correct text-state-correct-text">Fohlen')
    expect(html).toContain('bg-state-correct text-state-correct-text">Küken')
    expect(html).not.toContain("bg-state-wrong")
    expect(html).toContain("Hund → Welpe")
  })

  it("falls back to correctMatches when the pair count does not match", () => {
    answerState.submittedChunks = ["Welpe · klein", "Fohlen"]

    const html = renderResult({
      correctMatches: ["Welpe · klein", "Fohlen"],
      correctAnswer: "Hund → Welpe · klein · Pferd → Fohlen",
    })

    expect(html).toContain("Richtige Zuordnungen")
    expect(html).toContain(">Welpe · klein<")
    expect(html).toContain(">Fohlen<")
    expect(html).not.toContain("Hund → Welpe")
    expect(html).not.toContain("Pferd → Fohlen")
    expect(html).toContain('bg-state-correct text-state-correct-text">Welpe · klein')
    expect(html).toContain('bg-state-correct text-state-correct-text">Fohlen')
  })

  it("shows structured matches with middle dots and grades the target labels", () => {
    answerState.submittedChunks = ["Schweiz", "Italien · Europa"]
    const html = renderResult({
      correctMatches: ["Schweiz", "Italien · Europa"],
      correctAnswer: "Genf · Schweiz → Schweiz · Rom → Italien · Europa",
      correctMatchPairs: [
        ["Genf · Schweiz", "Schweiz"],
        ["Rom", "Italien · Europa"],
      ],
    })

    expect(html).toContain("Genf · Schweiz → Schweiz")
    expect(html).toContain("Rom → Italien · Europa")
    expect(html).toContain('bg-state-correct text-state-correct-text">Schweiz')
    expect(html).toContain('bg-state-correct text-state-correct-text">Italien · Europa')
  })
})
