import type { GameResult, PlayerAnswerRecord, QuestionResult } from "@razzoozle/common/types/game"
import german from "@razzoozle/web/locales/de/manager.json"
import type { TFunction } from "i18next"
import { expect, it } from "vitest"

import { buildResultMatrix, createPlayerResolver } from "./resultMatrix"

const t = ((_key: string, options: { index: number }) =>
  german.resultView.person.replace("{{index}}", String(options.index))) as unknown as TFunction

const choice = (playerAnswers: PlayerAnswerRecord[], extra: Partial<QuestionResult> = {}): QuestionResult => ({
  question: "Frage",
  type: "choice",
  cooldown: 3,
  time: 20,
  answers: ["A", "B"],
  solutions: [0],
  playerAnswers,
  ...extra,
})

const makeResult = (players: GameResult["players"], questions: QuestionResult[]): GameResult => ({
  id: "r1", subject: "Quiz", date: "2026-12-28T13:53:00Z", players, questions,
})

const matrix = (result: GameResult, showNames = true) =>
  buildResultMatrix(result, createPlayerResolver(result, showNames, t))

it("zwei Mia: zwei Zeilen, je eigene Antworten", () => {
  const result = makeResult(
    [
      { username: "Mia", playerId: "a", points: 1000, rank: 1 },
      { username: "Mia", playerId: "b", points: 0, rank: 2 },
    ],
    [choice([
      { playerName: "Mia", playerId: "b", answerId: 1 },
      { playerName: "Mia", playerId: "a", answerId: 0 },
    ])],
  )

  expect(matrix(result).rows).toEqual([
    { key: "a", name: "Mia", index: 1, rank: 1, points: 1000, correct: 1, cells: ["correct"] },
    { key: "b", name: "Mia (2)", index: 2, rank: 2, points: 0, correct: 0, cells: ["wrong"] },
  ])
  expect(matrix(result, false).rows.map(({ name }) => name)).toEqual(["Person 1", "Person 2"])
})

it("altes Ergebnis ohne playerId: doppelter Name ergibt none", () => {
  const result = makeResult(
    [
      { username: "Mia", points: 1000, rank: 1 },
      { username: "Ada", points: 500, rank: 2 },
      { username: "Mia", points: 0, rank: 3 },
    ],
    [choice([
      { playerName: "Mia", answerId: 0 },
      { playerName: "Ada", answerId: 0 },
      { playerName: "Mia", answerId: 1 },
    ])],
  )
  const { rows, questions } = matrix(result)

  expect(rows.map(({ name, cells }) => [name, ...cells])).toEqual([
    ["Mia", "none"], ["Ada", "correct"], ["Mia (2)", "none"],
  ])
  expect(new Set(rows.map(({ key }) => key)).size).toBe(3)
  expect(questions[0].correctPct).toBe(33)
  expect(matrix(result, false).rows.map(({ name }) => name)).toEqual(["Person 1", "Person 2", "Person 3"])
})

it("richtige Übungsfrage, Umfrage, falsche und fehlende Antwort zusammen: scoredTotal 2, correct 0, Prozentzeile 0", () => {
  const result = makeResult(
    [{ username: "Ada", playerId: "a", points: 0, rank: 1 }],
    [
      choice([{ playerName: "Ada", playerId: "a", answerId: 0, correct: true }], { practice: true }),
      choice([{ playerName: "Ada", playerId: "a", answerId: 0 }], { type: "poll", solutions: [] }),
      choice([{ playerName: "Ada", playerId: "a", answerId: 1 }]),
      choice([{ playerName: "Ada", playerId: "a", answerId: null }]),
    ],
  )
  const { questions, rows, scoredTotal, averageCorrect } = matrix(result)

  expect(scoredTotal).toBe(2)
  expect(averageCorrect).toBe(0)
  expect(rows[0]).toMatchObject({ correct: 0, cells: ["unscored", "unscored", "wrong", "none"] })
  expect(questions.map(({ index, scored, correctPct }) => [index, scored, correctPct])).toEqual([
    [0, false, null], [1, false, null], [2, true, 0], [3, true, 0],
  ])
})

it("zählt für die Prozentzeile alle Personen der Rangliste und keine Ausgeschiedenen", () => {
  const result = makeResult(
    ["a", "b", "c", "d"].map((id, i) => ({ username: id, playerId: id, points: 0, rank: i + 1 })),
    [choice([
      { playerName: "a", playerId: "a", answerId: 0 },
      { playerName: "weg", playerId: "x", answerId: 0 },
    ])],
  )

  expect(matrix(result)).toMatchObject({ questions: [{ correctPct: 25 }], averageCorrect: 0.25 })
})

it("nummeriert nach den Plätzen, auch wenn die Liste anders gespeichert ist", () => {
  const result = makeResult(
    [
      { username: "Zoe", playerId: "z", points: 10, rank: 2 },
      { username: "Ada", playerId: "a", points: 90, rank: 1 },
    ],
    [],
  )
  const hidden = createPlayerResolver(result, false, t)

  expect(matrix(result).rows.map(({ name, index }) => [name, index])).toEqual([["Ada", 1], ["Zoe", 2]])
  expect(hidden.name("Zoe", "z")).toBe("Person 2")
  expect(hidden.row("Ada", "a")).toEqual({ index: 1, points: 90 })
})

it("unterscheidet Ausgeschiedene mit gleichem Namen und verrät sie ausgeblendet nicht", () => {
  const result = makeResult(
    [{ username: "Mia", playerId: "a", points: 10, rank: 1 }],
    [choice([
      { playerName: "Mia", playerId: "a", answerId: 0 },
      { playerName: "Mia", playerId: "weg", answerId: 1 },
    ])],
  )

  expect(createPlayerResolver(result, true, t).name("Mia", "weg")).toBe("Mia (2)")
  expect(createPlayerResolver(result, false, t).name("Mia", "weg")).toBe("—")
  // Without an ID this name could be either of them.
  expect(createPlayerResolver(result, true, t).row("Mia")).toBeNull()
})
