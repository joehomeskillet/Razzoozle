import * as RadixDialog from "@radix-ui/react-dialog"
import type { GameResult } from "@razzoozle/common/types/game"
import Button from "@razzoozle/web/components/Button"
import ResultModalAnswers from "@razzoozle/web/features/manager/components/ResultModal/ResultModalAnswers"
import ResultModalHeader from "@razzoozle/web/features/manager/components/ResultModal/ResultModalHeader"
import ResultModalStats from "@razzoozle/web/features/manager/components/ResultModal/ResultModalStats"
import ResultModalTable from "@razzoozle/web/features/manager/components/ResultModal/ResultModalTable"
import { buildResultMatrix, createPlayerResolver } from "@razzoozle/web/features/manager/components/results/resultMatrix"
import { ResultModalProvider, useResultModal } from "@razzoozle/web/features/manager/contexts/result-modal-context"
import { buildQuestionsCsv, buildResultCsv } from "@razzoozle/web/features/manager/utils/resultExport"
import { button, byLabel, cleanup, click, render as renderDom, setupDom } from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import type { TFunction } from "i18next"
import german from "@razzoozle/web/locales/de/manager.json"
import frenchGame from "@razzoozle/web/locales/fr/game.json"
import frenchManager from "@razzoozle/web/locales/fr/manager.json"
import { createInstance } from "i18next"
import type { ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

// Tests that need real texts set `translate`; all others see the keys.
const i18n = vi.hoisted(() => ({ translate: null as null | ((_key: string) => string), language: undefined as string | undefined }))

vi.mock("@radix-ui/react-dropdown-menu", async () =>
  (await import("@razzoozle/web/features/manager/components/results/testDropdownMenu")).dropdownMenu)

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    i18n: { language: i18n.language },
    t: (key: string, options?: { value: string; index: number }) => {
      if (i18n.translate) return i18n.translate(key)
      if (key === "manager:result.stats.median") return german.result.stats.median.replace("{{value}}", options!.value)
      if (key === "manager:resultView.person") return german.resultView.person.replace("{{index}}", String(options?.index))
      if (key === "manager:result.table.answer") {
        return (german.result.table as Record<string, string>)[key.split(".").at(-1)!]
      }
      return key
    },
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

const header = <ResultModalHeader view="fragen" onViewChange={() => {}} onShare={() => {}} />

it("exports the scored children and the separate Flower Battle team ranking", () => {
  const result = {
    ...makeResult(2, 2),
    recap: {
      superlatives: [],
      flowerBattleStandings: [
        { teamId: "blue", points: 80, playerCount: 1, growthStage: 8, rank: 1 },
        { teamId: "red", points: 900, playerCount: 1, growthStage: 4, rank: 2 },
      ],
    },
  }
  const labels = {
    rank: "Rank", player: "Player", points: "Points",
    flowerBattle: { team: "Team", growth: "Growth", name: (id: string) => id },
  }
  const csv = buildResultCsv(result, labels, () => "Masked", ",")
  expect(csv).toContain('"Rank","Player","Points"')
  expect(csv).toContain('"Masked"')
  expect(csv).toContain('"Rank","Team","Points","Growth"\r\n"1","blue","80","8"\r\n"2","red","900","4"')
  const markup = render(result, <ResultModalStats />)
  expect(markup).toContain("1. game:teams.blue")
  expect(markup.indexOf("game:teams.blue")).toBeLessThan(markup.indexOf("game:teams.red"))
})

it("altes Ergebnis nennt die Tiere", async () => {
  const french = createInstance()
  await french.init({ lng: "fr", fallbackLng: false, resources: { fr: { game: frenchGame, manager: frenchManager } } })
  i18n.translate = (key) => french.t(key)

  const result = {
    ...makeResult(2, 2),
    recap: {
      superlatives: [],
      flowerBattleStandings: [
        { teamId: "blue", points: 80, playerCount: 1, growthStage: 8, rank: 1 },
        { teamId: "red", points: 900, playerCount: 1, growthStage: 4, rank: 2 },
      ],
    },
  }
  const createUrl = vi.spyOn(URL, "createObjectURL")
  setupDom()
  const createElement = document.createElement.bind(document)
  vi.spyOn(document, "createElement").mockImplementation(((tag: string) => {
    const node = createElement(tag)
    if (tag === "a") node.click = vi.fn()
    return node
  }) as typeof document.createElement)
  try {
    const markup = render(result, <ResultModalStats />)
    await renderDom(<RadixDialog.Root open>
      <ResultModalProvider result={result} onClose={() => {}}>
        {header}
      </ResultModalProvider>
    </RadixDialog.Root>)
    await click(button(french.t("manager:resultView.exportTable")))
    const csv = await (createUrl.mock.calls[0][0] as Blob).text()

    expect(markup).toContain("1. Aigle")
    expect(markup).toContain("2. Renard")
    expect(csv).toContain('"1";"Aigle";"80";"8"')
    expect(csv).toContain('"2";"Renard";"900";"4"')
    for (const shown of [markup, csv]) expect(shown).not.toMatch(/\b(blue|red)\b|flowerBattle|game:/)
  } finally {
    i18n.translate = null
    vi.restoreAllMocks()
    cleanup()
  }
})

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
  expect(render(result, <ResultModalStats />)).toContain("100\u00a0%")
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

const questionsCsv = (result: GameResult) => buildQuestionsCsv(result, {
  questionNo: "No.", question: "Question", player: "Player", answer: "Answer",
  correct: "Correct", responseMs: "Time", yes: "Yes", no: "No",
}, (name) => name, ((key: string) => key) as TFunction, ",")

it("exports lesson completions as a localized label and leaves missing answers empty", () => {
  const csv = questionsCsv(makeLessonResult())
  expect(csv).toContain('"P0","game:microLesson.done","",""')
  expect(csv).toContain('"P1","","",""')
  expect(csv).not.toContain("Lesson paragraph")
})

it("exports distinct drop-pin misses as coordinates and keeps the verdict in its own column", () => {
  const result = makeResult(3, 3)
  Object.assign(result.questions[0], {
    type: "drop-pin",
    hotspots: [{ x: 0, y: 0, w: 0.1, h: 0.1 }],
    playerAnswers: [
      { playerName: "P0", answerId: null, answerText: '{"x":0.424,"y":0.629}', correct: false },
      { playerName: "P1", answerId: null, answerText: '{"x":0.574,"y":0.21}', correct: false },
      { playerName: "P2", answerId: null, answerText: '{"x":2,"y":null}', correct: false },
    ],
  })

  expect(questionsCsv(result)).toContain(
    '"1","Q","P0","42 % / 63 %","No",""\r\n' +
    '"1","Q","P1","57 % / 21 %","No",""\r\n' +
    '"1","Q","P2","","No",""\r\n',
  )
})

it.each([
  ["exact", 9],
  ["rough", 10],
  [undefined, 10],
] as const)("shows the slider solution with precision %s", (precision, target) => {
  const result = makeResult(1, 1)
  Object.assign(result.questions[0], { type: "slider", min: 0, max: 10, step: 3, correct: 10, precision })

  expect(render(result, <ResultModalAnswers />)).toContain(`manager:result.slider.correctAnswer ${target}<`)
})

it.each([
  [[0.3, 0.3], 0.3],
  [[0.3, 0.4], 0.35],
])("shows the mean of slider answers %j with decimal precision", (guesses, mean) => {
  const result = makeResult(2, 2)
  Object.assign(result.questions[0], { type: "slider", min: 0, max: 1, step: 0.1, correct: 0.3 })
  result.questions[0].playerAnswers.forEach((answer, i) => { answer.answerId = guesses[i] })

  expect(render(result, <ResultModalAnswers />)).toContain(`manager:result.slider.average ${mean}<`)
})

it.each([
  ["de", "1291", "1291,5"],
  ["en", "1291", "1291.5"],
])("keeps the year of an estimate free of group separators in %s", (language, solution, average) => {
  i18n.language = language
  try {
    const result = makeResult(2, 2)
    Object.assign(result.questions[0], { type: "slider", min: 1200, max: 1400, step: 1, correct: 1291 })
    result.questions[0].playerAnswers.forEach((answer, i) => { answer.answerId = 1291 + i })
    const html = render(result, <ResultModalAnswers />)
    expect(html).toContain(`manager:result.slider.correctAnswer ${solution}<`)
    expect(html).toContain(`manager:result.slider.average ${average}<`)
  } finally {
    i18n.language = undefined
  }
})

it.each([
  [["Die Katze", "auf dem Sofa."], "Die Katze sitzt auf dem Sofa."],
  [["Die Katze ", " auf dem Sofa."], "Die Katze sitzt auf dem Sofa."],
  [["Die Katze (", ")."], "Die Katze (sitzt)."],
  [["Die Katze", "!"], "Die Katze sitzt!"],
])("uses word and punctuation spacing around the blank in %j", (segments, sentence) => {
  const result = makeResult(1, 1)
  Object.assign(result.questions[0], {
    type: "fill-blank", segments, slots: [{ options: ["sitzt", "liegt"], correctIndex: 0 }],
    playerAnswers: [{ playerName: "P0", answerId: null, answerText: "[0]" }],
  })

  expect(render(result, <ResultModalAnswers />)).toContain(sentence)
  expect(render(result, <ResultModalTable />)).toContain(sentence)
  expect(questionsCsv(result)).toContain(`"P0","${sentence}","Yes",""`)
})

const ToggleNames = () => {
  const { toggleShowNames } = useResultModal()

  return <Button aria-label="Toggle names" onClick={toggleShowNames} />
}

it("Namen aus: in keinem Namensfeld der drei heruntergeladenen Dateien steht ein Klartext, nirgends playerId oder Kennung", async () => {
  const result = makeResult(1, 1)
  Object.assign(result, {
    id: "public-share-id", gameId: "live-game-id", quizId: "source-quiz-id", date: "2026-12-24T15:32:47.123Z",
  })
  const avatars = { avatar: "dicebear:people:ada", clientId: "ada-id", studentId: "school-id", playerId: "player-id" }
  Object.assign(result.players[0], avatars, { username: "Ada Beispiel" })
  result.players.push({ username: "Ada Beispiel", playerId: "other-id", rank: 2, points: 0 })
  const [question] = result.questions
  question.submittedBy = "Private submitter"
  Object.assign(question.playerAnswers[0], avatars, { playerName: "Ada Beispiel", answerId: -1, answerText: "[1]" })
  question.playerAnswers.unshift({ playerName: "Ada Beispiel", playerId: "other-id", answerId: -1, answerText: "[0]" })
  Object.assign(question, { type: "fill-blank", slots: [{ options: ["rot", "blau"], correctIndex: 1 }] })
  result.questions.push({
    ...question,
    type: "confidence",
    playerAnswers: [{ playerName: "Ada Beispiel", answerId: 1 }],
  })
  const fastestAward = { key: "fastest_finger" as const, winnerName: "Ada Beispiel", winnerPlayerId: "other-id", winnerAvatar: "dicebear:zoo:bee", value: 100 }
  result.recap = { superlatives: [
    fastestAward,
    { key: "most_correct", winnerName: "Ada Beispiel", value: 2 },
    { key: "hardest_question", winnerName: "#1", value: 50 },
  ] }
  const createUrl = vi.spyOn(URL, "createObjectURL")
  setupDom()
  const filenames: string[] = []
  const createElement = document.createElement.bind(document)
  vi.spyOn(document, "createElement").mockImplementation(((tag: string) => {
    const node = createElement(tag)
    if (tag === "a") {
      node.click = () => { filenames.push((node as HTMLAnchorElement).download) }
    }
    return node
  }) as typeof document.createElement)
  try {
    await renderDom(<RadixDialog.Root open>
      <ResultModalProvider result={result} onClose={() => {}}>
        {header}
        <ToggleNames />
      </ResultModalProvider>
    </RadixDialog.Root>)
    await click(byLabel("Toggle names"))
    await click(button("manager:resultView.exportJson"))
    const masked = await (createUrl.mock.calls[0][0] as Blob).text()
    expect(masked).not.toContain("Ada Beispiel")
    expect(masked).not.toContain("dicebear:")
    expect(masked).not.toContain("ada-id")
    expect(masked).not.toContain("Private submitter")
    expect(masked).not.toContain("public-share-id")
    expect(masked).not.toContain("live-game-id")
    expect(masked).not.toContain("source-quiz-id")
    expect(masked).not.toContain("school-id")
    expect(masked).not.toContain("player-id")
    expect(masked).not.toContain("other-id")
    const exported = JSON.parse(masked) as GameResult
    expect(exported.date).toBe("2026-12-24")
    expect(exported.players.map(({ username }) => username)).toEqual(["Person 1", "Person 2"])
    expect(exported.questions[0].playerAnswers.map(({ playerName }) => playerName)).toEqual(["Person 2", "Person 1"])
    expect(exported.recap?.superlatives.map((award) => award.winnerName)).toEqual(["Person 2", "—", "#1"])
    expect(render(result, <ResultModalStats />)).toContain("game:recap.superlative.fastest_finger</dt><dd>Ada Beispiel (2)")

    await click(button("manager:resultView.exportAnswers"))
    const csv = await (createUrl.mock.calls[1][0] as Blob).text()
    expect(csv).not.toContain("Private submitter")
    expect(csv).toContain('"Person 1";"blau";"manager:result.table.yes"')
    expect(csv).toContain('"game:confidence.medium";""')

    await click(button("manager:resultView.exportTable"))
    const ranking = await (createUrl.mock.calls[2][0] as Blob).text()
    expect(ranking).not.toContain("Private submitter")
    expect(ranking).toContain('"Person 1"')
    expect(ranking).toContain('"2";"Person 2";"0";"game:recap.superlative.fastest_finger"')
    for (const file of [csv, ranking]) {
      expect(file).not.toMatch(/Ada Beispiel|dicebear:|player-id|other-id|ada-id|school-id|public-share-id|live-game-id|source-quiz-id/)
    }
    expect(filenames).toEqual(["quiz-2026-12-24.json", "quiz-2026-12-24-fragen.csv", "quiz-2026-12-24.csv"])

    await click(byLabel("Toggle names"))
    await click(button("manager:resultView.exportJson"))
    const { id: _shareId, ...namedResult } = result
    expect(JSON.parse(await (createUrl.mock.calls[3][0] as Blob).text())).toEqual(namedResult)
  } finally {
    vi.restoreAllMocks()
    cleanup()
  }
})

it("uses the translated Answer label in the question CSV header", async () => {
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
      <ResultModalProvider result={makeResult(1, 1)} onClose={() => {}}>
        {header}
      </ResultModalProvider>
    </RadixDialog.Root>)
    await click(button("manager:resultView.exportAnswers"))

    const csv = await (createUrl.mock.calls[0][0] as Blob).text()
    expect(csv.split("\r\n")[0]).toContain('"Antwort"')
  } finally {
    vi.restoreAllMocks()
    cleanup()
  }
})

const correctAnswer = "manager:result.slider.correctAnswer"

it.each([
  ["Übungsfrage", { practice: true }, "bg-status-online-text"],
  ["Übungsfrage mit Text", { practice: true, type: "type-answer", acceptedAnswers: ["Option A"] }, "Option A"],
  ["Übungsfrage mit Regler", { practice: true, type: "slider", min: 0, max: 10, correct: 0 }, correctAnswer],
  ["Übungsfrage mit Reihenfolge", {
    practice: true, type: "sequencing", items: [{ id: "a", label: "Zuerst" }], correctOrder: ["a"],
  }, `${correctAnswer} Zuerst`],
  ["Übungsfrage mit Bild", {
    practice: true, type: "drop-pin", hotspots: [{ x: 0, y: 0, w: 1, h: 1 }], media: { type: "image", url: "/karte.webp" },
  }, "game:dropPin.reveal"],
  ["Umfrage", { type: "poll", solutions: [] }, null],
] as const)("nicht gewertet, %s: Lösung ja, Bewertung je Person und Prozent nein", (_name, question, solution) => {
  const result = makeResult(2, 2)
  Object.assign(result.questions[0], question)
  result.questions[0].playerAnswers.forEach((answer, i) => {
    Object.assign(answer, { answerId: i, answerText: '{"x":0.4,"y":0.6}', correct: i === 0 })
  })
  const stats = render(result, <ResultModalStats />)
  const table = render(result, <ResultModalTable />)

  expect(stats).not.toContain("%")
  expect(stats).not.toContain("manager:result.stats.correctAnswers")
  expect(table.match(/aria-label="quizz:question\.config\.unscored"/g)).toHaveLength(2)
  expect(table).not.toMatch(/status-(online|offline)|table\.(correct|incorrect)\b|dropPin\./)
  expect(questionsCsv(result)).not.toMatch(/"(Yes|No)"/)

  const answers = render(result, <ResultModalAnswers />)
  if (solution === null) {
    expect(answers).not.toMatch(/status-(online|offline)|correctAnswer/)
    return
  }
  // The distribution shows the solution exactly as in a scored question.
  expect(answers).toContain(solution)
  result.questions[0].practice = false
  expect(answers).toBe(render(result, <ResultModalAnswers />))
})

describe("ResultModalAnswers distribution", () => {
  it("shows the time limit on older results and hides it on untimed rounds", () => {
    const result = makeResult(2, 1)
    expect(render(result, <ResultModalAnswers />)).toContain("manager:result.timeLimitSuffix")

    result.questions[0].timeLimit = false
    const untimed = render(result, <ResultModalAnswers />)
    expect(untimed).not.toContain("manager:result.timeLimitSuffix")
    expect(untimed).toContain("Option A")
  })

  it("«Keine Antwort» trägt kein Kreuz", () => {
    const html = render(makeResult(10, 2), <ResultModalAnswers />)
    const noAnswer = html.slice(html.lastIndexOf("flex flex-col gap-1.5"))

    expect(noAnswer).toContain("manager:result.noAnswer")
    expect(noAnswer).not.toContain("<svg")
    // Option A is right, option B is wrong: one mark each, plus the clock.
    expect(html.match(/<svg/g)).toHaveLength(3)
  })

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

  it("renders checks and crosses with status ink and no filled circle", () => {
    const choice = render(makeResult(10, 2), <ResultModalAnswers />)
    const freeText = render(makeFreeTextResult(), <ResultModalAnswers />)

    for (const html of [choice, freeText]) {
      const icons = [...html.matchAll(/<svg[^>]*class="([^"]+)"/g)]
        .map((match) => match[1])
        .filter((classes) => classes.includes("text-status-"))

      expect(icons.some((c) => c.includes("lucide-check") && c.includes("text-status-online-text"))).toBe(true)
      expect(icons.some((c) => c.includes("lucide-x") && c.includes("text-status-offline-text"))).toBe(true)

      for (const classes of icons) expect(classes).not.toMatch(/rounded-full|bg-status-/)
    }
  })

  it("renders no game-stage answer or state colors", () => {
    const html = render(makeResult(10, 2), <ResultModalAnswers />)

    expect(html).not.toMatch(/answer-[1-4]|answer-text|text-white|state-(correct|wrong)/) // token-ok: checks forbidden classes are absent
  })
})

describe("ResultModalHeader", () => {
  // Layout and focus order are checked in the browser: e2e/result-modal.spec.ts.
  it("offers close first, then sharing, one export button and the arrows", () => {
    const html = render(makeResult(2, 1), header)
    const labels = [...html.matchAll(/<button([^>]*)>(.*?)<\/button>/g)].map(
      ([, attributes, content]) =>
        /aria-label="([^"]+)"/.exec(attributes)?.[1] ?? content.replace(/<[^>]+>/g, ""),
    )

    expect(labels).toEqual([
      "manager:result.aria.close",
      "manager:resultView.share",
      "manager:resultView.export",
      // The entries of the export menu, which the stand-in shows at once.
      "manager:resultView.exportTable",
      "manager:resultView.exportAnswers",
      "manager:resultView.exportJson",
      "manager:resultView.semicolon",
      "manager:resultView.comma",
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
    expect(html).toContain("Median 0.6\u00a0s")
    expect(html).toContain("min 0.6\u00a0s · max 0.6\u00a0s")
  })

  it("shows correct answers percentage for scored questions", () => {
    const html = render(makeResult(2, 1), <ResultModalStats />)
    expect(html).toContain("manager:result.stats.correctAnswers")
    expect(html).toContain("50\u00a0%")
    expect(html).toContain("1/2")
  })

  it.each([true, false])("counts the roster when someone left (person IDs: %s)", (withIds) => {
    const result = makeResult(1, 2)
    const [present, departed] = result.questions[0].playerAnswers
    if (withIds) {
      result.players[0].playerId = "present"
      present.playerId = "present"
      departed.playerId = "departed"
      // A namesake must not get the departed player's correct answer.
      departed.playerName = present.playerName
      present.answerId = 1
    }
    const matrix = buildResultMatrix(result, createPlayerResolver(result, true, ((key: string) => key) as TFunction))
    const stats = render(result, <ResultModalStats />)
    expect(matrix.questions[0].correctPct).toBe(withIds ? 0 : 100)
    expect(stats).toContain(`>${matrix.questions[0].correctPct}\u00a0%</span>`)
    expect(stats).toContain("1/1")
    expect(barOffsets(render(result, <ResultModalAnswers />))).toEqual(["0%", withIds ? "0%" : "-100%", "-100%"])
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
    expect(html).not.toContain("%")
    expect(html).toContain("manager:result.stats.playersAnswered")
    expect(html).toContain("1/2")
  })
})
