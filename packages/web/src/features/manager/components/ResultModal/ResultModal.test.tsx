import * as RadixDialog from "@radix-ui/react-dialog"
import type { GameResult } from "@razzoozle/common/types/game"
import ResultModalAnswers from "@razzoozle/web/features/manager/components/ResultModal/ResultModalAnswers"
import ResultModalHeader from "@razzoozle/web/features/manager/components/ResultModal/ResultModalHeader"
import ResultModalStats from "@razzoozle/web/features/manager/components/ResultModal/ResultModalStats"
import { ResultModalProvider } from "@razzoozle/web/features/manager/contexts/result-modal-context"
import type { ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

// `answered` of `players` picked option A, everyone else stayed silent.
const makeResult = (players: number, answered: number): GameResult => {
  const names = Array.from({ length: Math.max(players, answered) }, (_, i) => `P${i}`)

  return {
    id: "r1",
    subject: "Quiz",
    date: "2026-12-24",
    players: names
      .slice(0, players)
      .map((username, i) => ({ username, points: 0, rank: i + 1 })),
    questions: [
      {
        question: "Q",
        type: "choice",
        cooldown: 3,
        time: 20,
        answers: ["Option A", "Option B"],
        solutions: [0],
        playerAnswers: names.map((playerName, i) => ({
          playerName,
          answerId: i < answered ? 0 : null,
        })),
      },
    ],
  }
}

const makeFreeTextResult = (): GameResult => {
  const result = makeResult(2, 2)

  return {
    ...result,
    questions: [
      {
        ...result.questions[0],
        type: "type-answer",
        acceptedAnswers: ["Bern"],
        playerAnswers: ["Bern", "Basel"].map((answerText, i) => ({
          playerName: `P${i}`,
          answerId: 0,
          answerText,
        })),
      },
    ],
  }
}

const render = (result: GameResult, children: ReactNode) =>
  renderToStaticMarkup(
    <RadixDialog.Root open>
      <ResultModalProvider result={result} onClose={() => {}}>
        {children}
      </ResultModalProvider>
    </RadixDialog.Root>,
  )

const barOffsets = (html: string) =>
  [...html.matchAll(/style="transform:translateX\(([^)]+)\)"/g)].map((match) => match[1])

describe("ResultModalAnswers distribution", () => {
  it("scales every bar against the no-answer row when that is the longest", () => {
    const html = render(makeResult(10, 2), <ResultModalAnswers />)

    expect(barOffsets(html)).toEqual(["-75%", "-100%", "0%"])
  })

  it("keeps the most picked option as the reference otherwise", () => {
    const html = render(makeResult(10, 8), <ResultModalAnswers />)

    expect(barOffsets(html)).toEqual(["0%", "-100%", "-75%"])
  })

  it("never renders a negative no-answer bar when a player left the roster", () => {
    const html = render(makeResult(1, 2), <ResultModalAnswers />)

    expect(barOffsets(html)).toEqual(["0%", "-100%", "-100%"])
  })

  it("pairs every check and cross with its status fill", () => {
    const choice = render(makeResult(10, 2), <ResultModalAnswers />)
    const freeText = render(makeFreeTextResult(), <ResultModalAnswers />)

    for (const html of [choice, freeText]) {
      const icons = [...html.matchAll(/<svg[^>]*class="([^"]+)"/g)]
        .map((match) => match[1])
        .filter((classes) => classes.includes("text-status-"))

      expect(icons.some((c) => c.includes("text-status-online-text"))).toBe(true)
      expect(icons.some((c) => c.includes("text-status-offline-text"))).toBe(true)

      for (const classes of icons) {
        const tone = /text-status-(online|offline)-text/.exec(classes)?.[1]

        expect(classes.split(" ")).toContain(`bg-status-${tone}-bg`)
      }
    }
  })

  it("renders no game-stage answer or state colors", () => {
    const html = render(makeResult(10, 2), <ResultModalAnswers />)

    expect(html).not.toMatch(/answer-[1-4]|answer-text|text-white|state-(correct|wrong)/) // token-ok: checks forbidden classes are absent
  })
})

describe("ResultModalHeader", () => {
  // Layout and focus order are checked in the browser: e2e/result-modal.spec.ts.
  it("offers close first, then each toolbar action as its own button", () => {
    const html = render(makeResult(2, 1), <ResultModalHeader />)
    const labels = [...html.matchAll(/<button[^>]*aria-label="([^"]+)"/g)].map(
      (match) => match[1],
    )

    expect(labels).toEqual([
      "manager:result.aria.close",
      "manager:result.export.csv",
      "manager:aria.exportQuestionsCsv",
      "manager:result.export.json",
      "manager:result.aria.prevQuestion",
      "manager:result.aria.nextQuestion",
    ])
  })
})

describe("ResultModalStats", () => {
  it("shows correct answers percentage for scored questions", () => {
    const html = render(makeResult(2, 1), <ResultModalStats />)
    expect(html).toContain("manager:result.stats.correctAnswers")
    expect(html).toContain("50%")
    expect(html).toContain("1/2")
  })

  it.each([
    "poll",
    "word-cloud",
    "brainstorm",
    "confidence",
    "micro-lesson",
  ] as const)("hides correct answers percentage for unscored type %s", (type) => {
    const base = makeResult(2, 1)
    const unscored: GameResult = {
      ...base,
      questions: [{ ...base.questions[0], type, solutions: [] }],
    }
    const html = render(unscored, <ResultModalStats />)
    expect(html).not.toContain("manager:result.stats.correctAnswers")
    expect(html).not.toContain("0%")
    expect(html).toContain("manager:result.stats.playersAnswered")
    expect(html).toContain("1/2")
  })
})
