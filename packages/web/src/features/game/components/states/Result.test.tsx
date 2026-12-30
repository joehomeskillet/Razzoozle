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

const answerStore: { submittedChunks?: string[]; submittedNumber?: number; submittedText?: string } = {}

vi.mock("@razzoozle/web/features/game/stores/answer", () => ({
  useAnswerStore: (
    selector: (state: {
      submittedText?: string
      submittedNumber?: number
      submittedSlotIndices?: number[]
      submittedChunks?: string[]
    }) => unknown,
  ) => selector(answerStore),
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
  default: () => <span>wrong-icon</span>,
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
    ns: ["game", "quizz"],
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

  i18n.addResourceBundle(lng, "quizz", (await import(`../../../../locales/${lng}/quizz.json`)).default)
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
    answerStore.submittedChunks = undefined
    answerStore.submittedNumber = undefined
    answerStore.submittedText = undefined
  })

  it("gives partial credit on older live payloads and keeps missed answers neutral", async () => {
    const data = {
      correct: false, message: "game:wrong", points: 536, myPoints: 536, rank: 1, aheadOfMe: null,
    }
    const html = await renderResult("de", data)
    expect(html).toContain(deGame.partlyCorrect)
    expect(html).toContain("+536")
    expect(html).not.toContain("wrong-icon")
    expect(await renderResult("de", { ...data, points: 0, message: "game:reveal.noAnswer" })).not.toContain("wrong-icon")
    expect(await renderResult("de", { ...data, points: 0, practice: true })).toContain("wrong-icon")
  })

  it("names a partly right practice answer without points", async () => {
    const html = await renderResult("de", {
      correct: false, message: "game:wrong", points: 0, myPoints: 0, rank: 1, aheadOfMe: null,
      practice: true, partial: true,
    })
    expect(html).toContain(deGame.partlyCorrect)
    expect(html).not.toContain("wrong-icon")
    expect(html).not.toContain("+0")
  })

  it.each([
    ["blanks", ["Rom", "Bern"], { correctOptions: ["Rom", "Paris"] }],
    ["sentence", ["Rom", "Bern"], { correctChunks: ["Rom", "Paris"] }],
    ["order", ["a", "c"], {
      correctOrder: ["a", "b"],
      items: [{ id: "a", label: "Rom" }, { id: "b", label: "Paris" }, { id: "c", label: "Bern" }],
    }],
  ])("marks right and wrong parts without relying on colour (%s)", async (_type, chunks, solution) => {
    answerStore.submittedChunks = chunks
    const html = await renderResult("de", {
      correct: false, message: "game:wrong", points: 500, myPoints: 500, rank: 1, aheadOfMe: null, partial: true,
      ...solution,
    })
    const chip = (text: string) =>
      new RegExp(`<svg[^>]*lucide-(check|x)[^>]*aria-hidden="true"(?:(?!<svg).)*[> ]${text}</span><span class="sr-only">(.*?)</span>`).exec(html)?.slice(1)
    expect(chip("Rom")).toEqual(["check", deGame.reveal.partCorrect])
    expect(chip("Bern")).toEqual(["x", deGame.reveal.partWrong])
  })

  it("includes the full unit with the submitted value", async () => {
    answerStore.submittedNumber = 24000
    const html = await renderResult("de", {
      correct: false, message: "game:wrong", points: 0, myPoints: 0,
      rank: 1, aheadOfMe: null, correctAnswer: "30000 km pro Stunde",
    })
    expect(html).toContain("Dein Wert: 24’000 km pro Stunde")
    expect(html).toContain("30’000 km pro Stunde")
  })

  it("shows the exact slider target next to a correct but approximate answer", async () => {
    answerStore.submittedNumber = 28
    const data = {
      correct: true, message: "game:correct", points: 100, myPoints: 100,
      rank: 1, aheadOfMe: null, correctAnswer: "31",
    }
    const html = await renderResult("de", data)
    expect(html).toContain("Dein Wert: 28")
    expect(html).toContain(">31<")

    answerStore.submittedNumber = 31
    expect(await renderResult("de", data)).not.toContain(">31<")
  })

  it("labels the submitted text with punctuation", async () => {
    answerStore.submittedText = "Pariss"
    expect(await renderResult("de", {
      correct: false, message: "game:wrong", points: 0, myPoints: 0,
      rank: 1, aheadOfMe: null, correctAnswer: "Paris",
    })).toContain("Deine Antwort: Pariss")
  })

  it("shows the correctly assembled sentence only once", async () => {
    answerStore.submittedChunks = ["Der Hund", "spielt"]
    const html = await renderResult("de", {
      correct: true, message: "game:correct", points: 100, myPoints: 100,
      rank: 1, aheadOfMe: null, correctChunks: ["Der Hund", "spielt"],
    })
    expect(html.match(/>Der Hund</g)).toHaveLength(1)
  })

  it("names the parts of speech in the player's language, as the picker did", async () => {
    answerStore.submittedChunks = ["Nomen", "", "Adjektiv"]
    const html = await renderResult("en", {
      correct: false, message: "game:wrong", points: 0, myPoints: 0, rank: 1, aheadOfMe: null,
      correctChunks: ["Verb", "", "Adjektiv"],
      correctTokenPos: [{ token: "run", pos: "Verb" }, { token: "fast", pos: "Adjektiv" }, { token: "x", pos: "Eigenes" }],
    })
    expect(html).toContain("Noun")
    expect(html).not.toContain("bg-surface-3")
    expect(html.match(/>Adjective</g)).toHaveLength(2)
    expect(html).not.toMatch(/Nomen|Adjektiv|wortarten/)
    // A label of the author's own set has no translation.
    expect(html).toContain("Eigenes")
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

  it.each([
    ["de", "Du bist auf dem 2. Platz, hinter Anna"],
    ["en", "You’re in 2nd place, behind Anna"],
    ["es", "Estás en 2do puesto, detrás de Anna"],
    ["fr", "Tu es à la 2ème place, derrière Anna"],
    ["it", "Sei al 2° posto, dietro Anna"],
    ["zh", "当前排名：第 2 名，落后于 Anna"],
  ] as const)("renders the runner-up and the leader in %s", async (lng, sentence) => {
    const html = await renderResult(lng, {
      correct: true, message: "game:correct", points: 100, myPoints: 100,
      rank: 2, aheadOfMe: "Anna", playerCount: 3,
    })
    expect(html.replaceAll("&#x27;", "'")).toContain(sentence)
  })

  it.each(["de", "en", "es", "fr", "it", "zh"] as const)(
    "localizes the zone count with and without drop-pin geometry in %s", async (lng) => {
      const data = {
        correct: false, message: "game:wrong", points: 0, myPoints: 0,
        rank: 1, aheadOfMe: null, correctHotspotIndex: 0, correctAnswer: "1 zone(s)",
      }
      const legacy = await renderResult(lng, data)
      const current = await renderResult(lng, {
        ...data,
        dropPin: {
          imageUrl: "/pin.png", hotspotSpace: "image",
          hotspots: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.4 }], playerPin: { x: 0.15, y: 0.3 },
        },
      })
      expect(current).toContain(catalogs[lng].dropPin.markedOnScreen)
      for (const html of [legacy, current]) {
        expect(html).not.toContain("zone(s)")
        expect(html).not.toContain("preview.zoneCount")
        expect(html).toContain({ de: "1 Trefferbereich", en: "1 target area", es: "1 zona de acierto", fr: "1 zone cible", it: "1 zona bersaglio", zh: "1 个命中区域" }[lng])
      }
    },
  )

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
