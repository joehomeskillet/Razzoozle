import type { GameResult } from "@razzoozle/common/types/game"
import { mathToPlain } from "@razzoozle/common/utils/mathText"
import { isScoredQuestion, rankedPlayers, type PlayerResolver } from "@razzoozle/web/features/manager/components/results/resultMatrix"
import { formatDropPinCoordinates, formatResultAnswer, isAnswerCorrect } from "@razzoozle/web/features/manager/utils/answerCorrectness"
import type { TFunction } from "i18next"

// Excel in Switzerland splits columns at the semicolon.
export type CsvSeparator = ";" | ","

const SEPARATOR_KEY = "razzoozle_csv_separator"

export const readCsvSeparator = (): CsvSeparator => {
  try {
    return window.localStorage.getItem(SEPARATOR_KEY) === "," ? "," : ";"
  } catch {
    return ";"
  }
}

export const saveCsvSeparator = (separator: CsvSeparator) => {
  try {
    window.localStorage.setItem(SEPARATOR_KEY, separator)
  } catch {
    // Ignore storage failures (private mode / quota).
  }
}

type DisplayName = PlayerResolver["name"]

// Quote a single CSV field per RFC 4180: wrap in double quotes and double any
// embedded quote, so commas/quotes/newlines in a username can't break the grid.
// Also neutralise CSV/formula injection: a value beginning with =,+,-,@,tab or
// CR is treated as a formula by Excel/Sheets, so prefix it with a single quote.
export const csvField = (value: string | number) => {
  let s = String(value)
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`
  }
  return `"${s.replace(/"/g, '""')}"`
}

// An invalid/missing date would make `toISOString()` throw a RangeError.
const resultDay = (date: string) => {
  const parsed = new Date(date)
  return Number.isNaN(parsed.getTime()) ? "" : parsed.toISOString().slice(0, 10)
}

// Build a deterministic, spreadsheet-friendly filename from the game subject +
// date. Strips anything that isn't a safe path char so the download never
// produces a slash/colon that confuses the OS.
const csvFilename = (subject: string, date: string) => {
  const slug = (s: string) =>
    s
      .normalize("NFKD")
      .replace(/[^\w-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .toLowerCase()
  const base = [slug(subject), resultDay(date)].filter(Boolean).join("-") || "ergebnis"

  return `${base}.csv`
}

export interface ResultCsvLabels {
  rank: string
  player: string
  points: string
  flowerBattle?: { team: string; growth: string; name: (teamId: string) => string }
  awards?: { title: string; entries: { playerIndex?: number; label: string }[] }
}

// Build the CSV text for a finished game's ranking: a header row + one row per
// player (rank, player, points), sorted by rank. `displayName` maps the real
// username to the label that should appear in the file — pass the result-modal's
// `players.name` so the export honours the names toggle (hidden → "Person N",
// shown → real name). The leading BOM lets Excel open UTF-8 names (umlauts /
// accents) correctly; lines use CRLF per RFC 4180.
export const buildResultCsv = (
  result: GameResult,
  labels: ResultCsvLabels,
  displayName: DisplayName,
  separator: CsvSeparator,
) => {
  const { awards } = labels
  const header = [labels.rank, labels.player, labels.points]
  if (awards) header.push(awards.title)
  const rows = rankedPlayers(result).map((player, index) => {
    const awardLabels = awards?.entries.filter((award) => award.playerIndex === index + 1)
    const row = [player.rank, displayName(player.username, player.playerId, index + 1), player.points]
    if (awardLabels) row.push(awardLabels.map(({ label }) => label).join(", "))
    return row
  })

  const teams = result.recap?.flowerBattleStandings
  const teamLabels = labels.flowerBattle
  const tables = [header, ...rows]
  if (teams?.length && teamLabels) {
    tables.push([], [labels.rank, teamLabels.team, labels.points, teamLabels.growth])
    tables.push(...teams.map(({ teamId, rank, points, growthStage }) => [
      rank ?? "", teamLabels.name(teamId), points, growthStage ?? "",
    ]))
  }
  const lines = tables.map((cols) => cols.map(csvField).join(separator))

  return `﻿${lines.join("\r\n")}\r\n`
}

// Trigger a client-side download of `csv` as a UTF-8 CSV file via a transient
// object-URL anchor. No backend round-trip; the blob is built from the already
// loaded GameResult.
export const downloadResultCsv = (csv: string, subject: string, date: string) => {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = csvFilename(subject, date)
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

// Trigger a client-side download of `json` as a UTF-8 JSON file via a transient
// object-URL anchor. No backend round-trip; the blob is built from the already
// loaded GameResult.
export const downloadResultJson = (json: string, subject: string, date: string) => {
  const blob = new Blob([json], { type: "application/json;charset=utf-8" })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = csvFilename(subject, date).replace(".csv", ".json")
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

export const exportResultJson = (
  result: GameResult,
  displayName: DisplayName,
  showNames: boolean,
) => {
  // The result ID opens the public ranking and is not needed in a download.
  const { id: _shareId, ...named } = result
  // Use only the result fields needed for analysis in the masked download.
  // Legacy player/award records can carry extra identifiers and avatars.
  const exported: Omit<GameResult, "id"> = showNames ? named : {
    subject: result.subject,
    date: resultDay(result.date),
    players: rankedPlayers(result).map(({ username, playerId, rank, points }, index) => ({
      username: displayName(username, playerId, index + 1), rank, points,
    })),
    questions: result.questions.map(({ submittedBy: _, ...question }) => ({
      ...question,
      playerAnswers: question.playerAnswers.map(({
        playerName, playerId, answerId, answerIds, answerText, answerOrder, responseMs, correct,
      }) => ({
        playerName: displayName(playerName, playerId), answerId, answerIds, answerText, answerOrder, responseMs, correct,
      })),
    })),
    recap: result.recap && {
      hardestQuestion: result.recap.hardestQuestion,
      superlatives: result.recap.superlatives.map(({ key, winnerName, winnerPlayerId, value }) => ({
        key, value, winnerName: key === "hardest_question" ? winnerName : displayName(winnerName, winnerPlayerId),
      })),
    },
  }

  downloadResultJson(JSON.stringify(exported, null, 2), result.subject, result.date)
}

export interface QuestionsCsvLabels {
  questionNo: string
  question: string
  player: string
  answer: string
  correct: string
  responseMs: string
  yes: string
  no: string
}

// Build the CSV text for per-question per-player answers: one header row + one
// row per (question × playerAnswer). Columns: question number, question text,
// player (display name), answer (plain text), correct (yes/no or empty for polls),
// response time (ms). `displayName` honors the anonymise toggle. Uses csvField
// for RFC 4180 safety + BOM for UTF-8 Excel compatibility.
export const buildQuestionsCsv = (
  result: GameResult,
  labels: QuestionsCsvLabels,
  displayName: DisplayName,
  t: TFunction,
  separator: CsvSeparator,
): string => {
  const header = [
    labels.questionNo,
    labels.question,
    labels.player,
    labels.answer,
    labels.correct,
    labels.responseMs,
  ]

  const rows: (string | number)[][] = []

  for (let qi = 0; qi < result.questions.length; qi++) {
    const question = result.questions[qi]

    for (const pa of question.playerAnswers) {
      const isCorrect = isAnswerCorrect(question, pa)
      const correct = !isScoredQuestion(question) ? "" : isCorrect ? labels.yes : labels.no
      const answer = question.type === "drop-pin"
        ? formatDropPinCoordinates(pa.answerText)
        : formatResultAnswer(question, pa, t, isCorrect)

      rows.push([
        qi + 1,
        mathToPlain(question.question),
        displayName(pa.playerName, pa.playerId),
        mathToPlain(answer),
        correct,
        pa.responseMs ?? "",
      ])
    }
  }

  const lines = [header, ...rows].map((cols) => cols.map(csvField).join(separator))

  return `﻿${lines.join("\r\n")}\r\n`
}

// Convenience wrapper: build + download per-question CSV in one call from a GameResult.
export const exportQuestionsCsv = (
  result: GameResult,
  labels: QuestionsCsvLabels,
  displayName: DisplayName,
  t: TFunction,
  separator: CsvSeparator,
) => {
  const csv = buildQuestionsCsv(result, labels, displayName, t, separator)
  const filename = csvFilename(result.subject, result.date).replace(
    ".csv",
    "-fragen.csv",
  )
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

// Convenience wrapper: build + download in one call from a GameResult.
export const exportResultCsv = (
  result: GameResult,
  labels: ResultCsvLabels,
  displayName: DisplayName,
  separator: CsvSeparator,
) => {
  const csv = buildResultCsv(result, labels, displayName, separator)
  downloadResultCsv(csv, result.subject, result.date)
}
