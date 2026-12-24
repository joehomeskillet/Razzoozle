import * as RadixDialog from "@radix-ui/react-dialog"
import type { GameResult } from "@razzoozle/common/types/game"
import ResultModalAnswers from "@razzoozle/web/features/manager/components/ResultModal/ResultModalAnswers"
import ResultModalHeader from "@razzoozle/web/features/manager/components/ResultModal/ResultModalHeader"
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

const render = (result: GameResult, children: ReactNode) =>
  renderToStaticMarkup(
    <RadixDialog.Root open>
      <ResultModalProvider result={result} onClose={() => {}}>
        {children}
      </ResultModalProvider>
    </RadixDialog.Root>,
  )

const barWidths = (html: string) =>
  [...html.matchAll(/style="width:([^"]+)"/g)].map((match) => match[1])

describe("ResultModalAnswers distribution", () => {
  it("scales every bar against the no-answer row when that is the longest", () => {
    const html = render(makeResult(10, 2), <ResultModalAnswers />)

    expect(barWidths(html)).toEqual(["25%", "0%", "100%"])
  })

  it("keeps the most picked option as the reference otherwise", () => {
    const html = render(makeResult(10, 8), <ResultModalAnswers />)

    expect(barWidths(html)).toEqual(["100%", "0%", "25%"])
  })

  it("never renders a negative no-answer bar when a player left the roster", () => {
    const html = render(makeResult(1, 2), <ResultModalAnswers />)

    expect(barWidths(html)).toEqual(["100%", "0%", "0%"])
  })

  it("renders no game-stage answer or state colors", () => {
    const html = render(makeResult(10, 2), <ResultModalAnswers />)

    expect(html).not.toMatch(/answer-[1-4]|answer-text|text-white|state-(correct|wrong)/)
  })
})

describe("ResultModalHeader", () => {
  it("keeps the close button in the title row, outside the wrapping toolbar", () => {
    const html = render(makeResult(2, 1), <ResultModalHeader />)
    const toolbar = html.slice(html.indexOf("</h2>"), html.indexOf("</div><button"))

    expect(toolbar).toContain("manager:result.export.csv")
    expect(toolbar).toContain("manager:aria.exportQuestionsCsv")
    expect(toolbar).toContain("manager:result.export.json")
    expect(toolbar).toContain("manager:result.aria.nextQuestion")
    expect(toolbar).not.toContain("manager:result.aria.close")
    expect(html).toContain("manager:result.aria.close")
  })
})
