import * as RadixDialog from "@radix-ui/react-dialog"
import type { GameResult } from "@razzoozle/common/types/game"
import Button from "@razzoozle/web/components/Button"
import ResultModalAnswers from "@razzoozle/web/features/manager/components/ResultModal/ResultModalAnswers"
import ResultModalHeader from "@razzoozle/web/features/manager/components/ResultModal/ResultModalHeader"
import ResultModalStats from "@razzoozle/web/features/manager/components/ResultModal/ResultModalStats"
import ResultModalTable from "@razzoozle/web/features/manager/components/ResultModal/ResultModalTable"
import { ResultModalProvider, useResultModal } from "@razzoozle/web/features/manager/contexts/result-modal-context"
import { buildQuestionsCsv } from "@razzoozle/web/features/manager/utils/resultExport"
import { byLabel, cleanup, click, render as renderDom, setupDom } from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import type { TFunction } from "i18next"
import german from "@razzoozle/web/locales/de/manager.json"
import type { ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: { value: string }) => key === "manager:result.stats.median"
      ? german.result.stats.median.replace("{{value}}", options!.value)
      : key,
  }),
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

it("shows the sequence solution, selected labels and full credit for a correct answer", () => {
  const result = makeResult(1, 1)
  result.questions[0] = {
    ...result.questions[0],
    type: "sequencing",
    items: [{ id: "id-a", label: "Die Wurzel" }, { id: "id-b", label: "Der Stamm" }],
    correctOrder: ["id-a", "id-b"],
    playerAnswers: [{ playerName: "P0", answerId: -1, answerText: '["id-a","id-b"]' }],
  }
  expect(render(result, <ResultModalAnswers />)).toContain("Die Wurzel → Der Stamm")
  const table = render(result, <ResultModalTable />)
  expect(table).toContain("Die Wurzel → Der Stamm")
  expect(table).toContain("manager:result.table.correct")
  expect(render(result, <ResultModalStats />)).toContain("100%")
})

it("counts legacy sequence answers stored only as answerOrder", () => {
  const result = makeResult(2, 1)
  Object.assign(result.questions[0], {
    type: "sequencing",
    items: [{ id: "a", label: "First" }],
    correctOrder: ["a"],
    playerAnswers: [
      { playerName: "P0", answerId: null, answerOrder: ["a"] },
      { playerName: "P1", answerId: null, answerOrder: [] },
    ],
  })
  expect(render(result, <ResultModalStats />)).toContain("1/2")
  expect(render(result, <ResultModalAnswers />)).toContain("manager:result.noAnswer (1)")
})

it.each(["word-cloud", "brainstorm"] as const)("shows player contributions for %s", (type) => {
  const result = makeFreeTextResult()
  Object.assign(result.questions[0], { type, answers: ["Teacher example"] })
  result.questions[0].playerAnswers.forEach((answer) => { answer.answerId = -1 })

  const html = render(result, <ResultModalAnswers />)
  expect(html).toContain("Bern")
  expect(html).toContain("Basel")
  expect(html).not.toContain("Teacher example")
  expect(html).not.toContain("bg-status-offline-bg")
  expect(html).not.toContain("bg-status-online-bg")
})

const makeLessonResult = () => {
  const result = makeResult(2, 1)
  Object.assign(result.questions[0], { type: "micro-lesson", answers: ["Lesson paragraph"] })
  return result
}

it("shows lesson completions and missing answers in the results", () => {
  const result = makeLessonResult()
  const overview = render(result, <ResultModalAnswers />)
  expect(overview).toContain("game:microLesson.done (1)")
  expect(overview).toContain("manager:result.noAnswer (1)")
  expect(overview).not.toContain("Lesson paragraph")
  const table = render(result, <ResultModalTable />)
  expect(table).toContain("game:microLesson.done")
  expect(table).not.toContain("Lesson paragraph")
})

it("exports lesson completions as a localized label and leaves missing answers empty", () => {
  const csv = buildQuestionsCsv(makeLessonResult(), {
    questionNo: "No.", question: "Question", player: "Player", answer: "Answer",
    correct: "Correct", responseMs: "Time", yes: "Yes", no: "No",
  }, (name) => name, ((key: string) => key) as TFunction)
  expect(csv).toContain('"P0","game:microLesson.done","",""')
  expect(csv).toContain('"P1","","",""')
  expect(csv).not.toContain("Lesson paragraph")
})

const ToggleNames = () => {
  const { toggleShowNames } = useResultModal()

  return <Button aria-label="Toggle names" onClick={toggleShowNames} />
}

it("masks JSON downloads by default and restores the full result when names are shown", async () => {
  const result = makeResult(1, 1)
  const avatars = { avatar: "avatar-for-Ada", clientId: "ada-id" }
  Object.assign(result.players[0], avatars, { username: "Ada Beispiel" })
  const [question] = result.questions
  question.submittedBy = "Private submitter"
  Object.assign(question.playerAnswers[0], avatars, { playerName: "Ada Beispiel", answerId: -1, answerText: "[1]" })
  Object.assign(question, { type: "fill-blank", slots: [{ options: ["rot", "blau"], correctIndex: 1 }] })
  result.questions.push({
    ...question,
    type: "confidence",
    playerAnswers: [{ playerName: "Ada Beispiel", answerId: 1 }],
  })
  result.recap = { superlatives: [
    { key: "fastest_finger", winnerName: "Ada Beispiel", winnerAvatar: "avatar-for-Ada", value: 100 },
    { key: "hardest_question", winnerName: "#1", value: 50 },
  ] }
  const createUrl = vi.spyOn(URL, "createObjectURL")
  setupDom()
  const createElement = document.createElement.bind(document)
  vi.spyOn(document, "createElement").mockImplementation(((tag: string) => {
    const node = createElement(tag)
    if (tag === "a") node.click = vi.fn()
    return node
  }) as typeof document.createElement)
  try {
    await renderDom(<RadixDialog.Root open>
      <ResultModalProvider result={result} onClose={() => {}}>
        <ResultModalHeader />
        <ToggleNames />
      </ResultModalProvider>
    </RadixDialog.Root>)
    await click(byLabel("manager:result.export.json"))
    const masked = await (createUrl.mock.calls[0][0] as Blob).text()
    expect(masked).not.toContain("Ada Beispiel")
    expect(masked).not.toContain("avatar-for-Ada")
    expect(masked).not.toContain("ada-id")
    expect(masked).not.toContain("Private submitter")
    const exported = JSON.parse(masked) as GameResult
    const alias = exported.players[0].username
    expect(exported.questions[0].playerAnswers[0].playerName).toBe(alias)
    expect(exported.recap?.superlatives.map((award) => award.winnerName)).toEqual([alias, "#1"])

    await click(byLabel("manager:aria.exportQuestionsCsv"))
    const csv = await (createUrl.mock.calls[1][0] as Blob).text()
    expect(csv).not.toContain("Private submitter")
    expect(csv).toContain('"blau","manager:result.table.yes"')
    expect(csv).toContain('"game:confidence.medium",""')

    await click(byLabel("manager:result.export.csv"))
    expect(await (createUrl.mock.calls[2][0] as Blob).text()).not.toContain("Private submitter")

    await click(byLabel("Toggle names"))
    await click(byLabel("manager:result.export.json"))
    expect(JSON.parse(await (createUrl.mock.calls[3][0] as Blob).text())).toEqual(result)
  } finally {
    vi.restoreAllMocks()
    cleanup()
  }
})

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
  it("labels the median in German and renders subsecond answers in seconds", () => {
    const result = makeResult(1, 1)
    result.questions[0].playerAnswers[0].responseMs = 604
    const html = render(result, <ResultModalStats />)
    expect(html).toContain("Median 0.6 s")
    expect(html).toContain("min 0.6 s · max 0.6 s")
  })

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
