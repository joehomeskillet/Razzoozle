import type { CommonStatusDataMap } from "@razzoozle/common/types/game/status"
import { createInstance } from "i18next"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { beforeEach, describe, expect, it, vi } from "vitest"
import deGame from "@razzoozle/web/locales/de/game.json"
import enGame from "@razzoozle/web/locales/en/game.json"
import esGame from "@razzoozle/web/locales/es/game.json"
import frGame from "@razzoozle/web/locales/fr/game.json"
import itGame from "@razzoozle/web/locales/it/game.json"
import zhGame from "@razzoozle/web/locales/zh/game.json"
import Result from "./Result"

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
  ) => selector({}),
}))

vi.mock("@razzoozle/web/features/game/stores/sound", () => ({
  useSoundStore: (selector: (state: { muted: boolean }) => unknown) =>
    selector({ muted: true }),
}))

vi.mock("@razzoozle/web/features/game/animation/presets", () => ({
  useReveal: () => ({
    container: () => ({}),
    item: () => ({}),
    pop: () => ({}),
    reduced: true,
    snap: {},
    spring: {},
  }),
}))

vi.mock("@razzoozle/web/features/game/utils/sfx", () => ({
  useSoundUrl: () => "/sounds/mock.mp3",
}))

vi.mock("@razzoozle/web/features/game/utils/firstCorrectSound", () => ({
  playFirstCorrectSound: vi.fn(),
}))

vi.mock("@razzoozle/web/features/game/utils/haptics", () => ({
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

const catalogs = {
  de: deGame,
  en: enGame,
  es: esGame,
  fr: frGame,
  it: itGame,
  zh: zhGame,
} as const

async function renderResult(lng: keyof typeof catalogs, data: CommonStatusDataMap["SHOW_RESULT"]) {
  const i18n = createInstance()
  await i18n.init({
    lng,
    fallbackLng: false,
    ns: ["game"],
    resources: {
      de: { game: deGame },
      en: { game: enGame },
      es: { game: esGame },
      fr: { game: frGame },
      it: { game: itGame },
      zh: { game: zhGame },
    },
    interpolation: { escapeValue: false },
    react: { useSuspense: false },
  })

  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <Result audience="player" data={data} />
    </I18nextProvider>,
  )
}

describe("Result localized messages", () => {
  beforeEach(() => {
    playerStore.flowerBattlePlayerStatus = null
    playerStore.updatePoints.mockClear()
  })

  it("renders natural German rank placement instead of 'Du hast 1. Platz'", async () => {
    const html = await renderResult("de", {
      correct: true,
      message: "game:correct",
      points: 800,
      myPoints: 800,
      rank: 1,
      aheadOfMe: null,
      playerCount: 3,
    })

    expect(html).not.toContain("Du hast 1. Platz")
    expect(html).toContain("Du bist auf dem 1. Platz")
  })

  it.each(["de", "en", "es", "fr", "it", "zh"] as const)(
    "renders pollNoVote and microLesson messages cleanly in %s",
    async (lng) => {
      const noVoteHtml = await renderResult(lng, {
        correct: false,
        message: "game:pollNoVote",
        points: 0,
        myPoints: 0,
        rank: 1,
        aheadOfMe: null,
        poll: true,
        playerCount: 2,
      })
      expect(noVoteHtml).not.toContain("game:pollNoVote")
      expect(noVoteHtml).not.toContain(catalogs[lng].pollThanks)

      const lessonDoneHtml = await renderResult(lng, {
        correct: false,
        message: "game:microLesson.done",
        points: 0,
        myPoints: 0,
        rank: 1,
        aheadOfMe: null,
        poll: true,
        playerCount: 2,
      })
      expect(lessonDoneHtml).not.toContain("game:microLesson.done")
      expect(lessonDoneHtml).not.toContain(catalogs[lng].pollThanks)
    },
  )
})
