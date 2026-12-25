import type { FlowerBattlePlayerStatus } from "@razzoozle/common/types/game/socket"
import type { CommonStatusDataMap } from "@razzoozle/common/types/game/status"
import { StrictMode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { mount, resetHarness, unmount } from "@razzoozle/web/features/manager/components/configurations/testHarness"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireTierConfetti } from "@razzoozle/web/features/game/utils/confetti"
import { hapticError, hapticSuccess } from "@razzoozle/web/features/game/utils/haptics"
import Result from "./Result"

const playerStore: {
  gameId?: string
  flowerBattlePlayerStatus: FlowerBattlePlayerStatus | null
  updatePoints: ReturnType<typeof vi.fn>
} = {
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
  ) => selector({}),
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
  useSoundUrl: (slot: string) => slot,
}))

const audio = vi.hoisted(() => ({ play: vi.fn(), stop: vi.fn() }))
vi.mock("@razzoozle/web/features/game/utils/useSfx", () => ({
  useSfx: (url: string) => () => {
    audio.play(url)
    return audio.stop
  },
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

vi.mock("lucide-react", () => ({ CirclePlus: () => null, CircleMinus: () => null }))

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
    t: (key: string, options?: { rank?: number }) =>
      key.startsWith("game:rank.") ? `rank:${options?.rank}` : key,
  }),
}))

type ShowResult = CommonStatusDataMap["SHOW_RESULT"]
type Audience = "player" | "manager" | undefined

const baseResult: ShowResult = {
  correct: true,
  message: "Correct",
  points: 100,
  myPoints: 100,
  rank: 2,
  aheadOfMe: null,
  playerCount: 3,
}

function makeFlowerStatus(victoryResolved: boolean): FlowerBattlePlayerStatus {
  return {
    gameId: "game-a",
    revision: "1",
    questionIndex: 2,
    teamId: "blue",
    growthStage: 3,
    maxGrowthStage: 10,
    sunPoints: 1,
    activeEffects: [],
    victoryResolved,
    winnerTeamIds: victoryResolved ? ["blue"] : [],
    isWinner: victoryResolved,
  }
}

function render(audience: Audience): string {
  return renderToStaticMarkup(<Result audience={audience} data={baseResult} />)
}

it.each([
  { correct: true, firstCorrect: false, poll: false, sounds: ["results", "tierDiamant"], bursts: 1 },
  { correct: false, firstCorrect: false, poll: false, points: 0, sounds: ["boump", "tierDiamant"], bursts: 0 },
  { correct: false, firstCorrect: false, poll: false, points: 50, sounds: ["tierDiamant"], bursts: 0 },
  { correct: false, firstCorrect: false, poll: false, points: 0, message: "game:reveal.noAnswer", sounds: ["tierDiamant"], bursts: 0 },
  { correct: true, firstCorrect: true, poll: false, sounds: ["podiumFirst", "tierDiamant"], bursts: 1 },
  { correct: false, firstCorrect: false, poll: true, sounds: ["tierDiamant"], bursts: 1 },
])("plays $sounds and fires $bursts confetti bursts", async ({ correct, firstCorrect, poll, points = 100, message = "game:wrong", sounds, bursts }) => {
  try {
    vi.clearAllMocks()
    const data = { ...baseResult, correct, firstCorrect, poll, points, message, achievements: ["first_correct", "perfect_game"] }
    await mount(<StrictMode><Result audience="player" data={data} /></StrictMode>)
    expect(audio.play.mock.calls.flat()).toEqual(sounds)
    expect(hapticError).toHaveBeenCalledTimes(sounds.includes("boump") ? 1 : 0)
    expect(audio.stop).not.toHaveBeenCalled()
    expect(fireTierConfetti).toHaveBeenCalledTimes(bursts)
    const confetti = vi.mocked(fireTierConfetti).mock.lastCall?.[2]
    if (bursts) expect(confetti?.aborted).toBe(false)
    await unmount()
    expect(audio.stop).toHaveBeenCalledTimes(sounds.length)
    if (bursts) expect(confetti?.aborted).toBe(true)
  } finally {
    await resetHarness()
  }
})

it("celebrates a round once, also when a pause or a reconnect mounts its result again", async () => {
  vi.clearAllMocks()
  playerStore.gameId = "game-a"
  const show = async (questionNumber: number) => {
    await mount(
      <Result audience="player" questionNumber={questionNumber} data={{ ...baseResult, achievements: ["perfect_game"] }} />,
    )
    await unmount()
  }
  try {
    await show(1)
    await show(1)
    expect(audio.play.mock.calls.flat()).toEqual(["results", "tierDiamant"])
    expect(hapticSuccess).toHaveBeenCalledOnce()
    expect(fireTierConfetti).toHaveBeenCalledOnce()

    await show(2)
    playerStore.gameId = "game-b"
    await show(2)
    expect(hapticSuccess).toHaveBeenCalledTimes(3)
  } finally {
    playerStore.gameId = undefined
    await resetHarness()
  }
})

describe("Result Flower Battle rank visibility", () => {
  beforeEach(() => {
    playerStore.flowerBattlePlayerStatus = null
    playerStore.updatePoints.mockClear()
  })

  it.each([
    {
      label: "hides a mid-game Flower Battle rank from the player",
      audiences: ["player"] satisfies Audience[],
      flowerStatus: makeFlowerStatus(false),
      showsRank: false,
    },
    {
      label: "keeps the classic player rank when Flower Battle status is null",
      audiences: ["player"] satisfies Audience[],
      flowerStatus: null,
      showsRank: true,
    },
    {
      label: "shows the terminal Flower Battle rank after victory resolves",
      audiences: ["player"] satisfies Audience[],
      flowerStatus: makeFlowerStatus(true),
      showsRank: true,
    },
    {
      label: "leaves manager and presenter rank visibility unchanged",
      audiences: ["manager", undefined] satisfies Audience[],
      flowerStatus: makeFlowerStatus(false),
      showsRank: true,
    },
  ])("$label", ({ audiences, flowerStatus, showsRank }) => {
    playerStore.flowerBattlePlayerStatus = flowerStatus

    for (const audience of audiences) {
      expect(render(audience).includes("rank:2")).toBe(showsRank)
    }
  })
})
