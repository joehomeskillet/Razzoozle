import { isUnscoredQuestionType } from "@razzoozle/common/constants"
import type {
  GameResult,
  GameResultPlayer,
  PlayerAnswerRecord,
  QuestionResult,
} from "@razzoozle/common/types/game"
import { mathToPlain } from "@razzoozle/common/utils/mathText"
import { isAnswerCorrect } from "@razzoozle/web/features/manager/utils/answerCorrectness"
import type { TFunction } from "i18next"

export type Cell = "correct" | "wrong" | "none" | "unscored"

export interface MatrixRow {
  key: string
  name: string
  index: number
  rank: number
  points: number
  correct: number
  cells: Cell[]
}

export interface ResultMatrixData {
  questions: { index: number; text: string; scored: boolean; correctPct: number | null }[]
  rows: MatrixRow[]
  scoredTotal: number
  averageCorrect: number
}

export interface PlayerResolver {
  /** `place` (from 1) names a roster entry that an old result without IDs cannot tell from its namesake. */
  name: (playerName: string, playerId?: string, place?: number) => string
  row: (playerName: string, playerId?: string) => { index: number; points: number } | null
}

/** The roster in the order of places. Ties keep the saved order. */
export const rankedPlayers = (result: GameResult): GameResultPlayer[] =>
  [...result.players].sort((a, b) => a.rank - b.rank)

/** Same rule as is_scored_question in the engine. */
export const isScoredQuestion = (question: QuestionResult) =>
  question.practice !== true && !isUnscoredQuestionType(question.type)

/** Any answer payload counts: the scalar answerId, a selected set, text, or a legacy answer order. */
export const hasAnswer = (pa: PlayerAnswerRecord) =>
  Boolean(pa.answerText) || Boolean(pa.answerIds?.length) || Boolean(pa.answerOrder?.length) || pa.answerId != null

/** The only place that turns players into names: both views and all exports use it. */
export function createPlayerResolver(result: GameResult, showNames: boolean, t: TFunction): PlayerResolver {
  const taken = new Set<string>()
  const uniqueLabel = (name: string) => {
    let label = name
    for (let count = 2; taken.has(label); count += 1) label = `${name} (${count})`
    taken.add(label)
    return label
  }

  const roster = rankedPlayers(result)
  const entries = roster.map(({ username, points }, i) => ({
    index: i + 1, points, label: uniqueLabel(username),
  }))
  type Entry = (typeof entries)[number]
  const byId = new Map<string, Entry>()
  const byName = new Map<string, Entry | null>()
  roster.forEach(({ playerId, username }, i) => {
    if (playerId != null) byId.set(playerId, entries[i])
    byName.set(username, byName.has(username) ? null : entries[i])
  })

  // A player may have left the roster after answering with a duplicate name.
  const departed = new Map<string, string>()
  for (const question of result.questions) {
    const seen = new Set<string>()
    for (const { playerName, playerId } of question.playerAnswers) {
      if (seen.has(playerName)) byName.set(playerName, null)
      seen.add(playerName)
      if (playerId != null && !byId.has(playerId) && !departed.has(playerId)) {
        departed.set(playerId, uniqueLabel(playerName))
      }
    }
  }

  const find = (playerName: string, playerId?: string) =>
    (playerId == null ? byName.get(playerName) : byId.get(playerId)) ?? null

  return {
    name(playerName, playerId, place) {
      const entry = place == null ? find(playerName, playerId) : entries[place - 1]
      if (!showNames) return entry ? t("manager:resultView.person", { index: entry.index }) : "—"
      return entry?.label ?? (playerId == null ? undefined : departed.get(playerId)) ?? playerName
    },
    row(playerName, playerId) {
      const entry = find(playerName, playerId)
      return entry && { index: entry.index, points: entry.points }
    },
  }
}

export function rosterQuestionCells(question: QuestionResult, totalPlayers: number, players: PlayerResolver) {
  const cells = Array<Cell>(totalPlayers).fill("none")
  for (const pa of question.playerAnswers) {
    const row = players.row(pa.playerName, pa.playerId)
    if (!row) continue
    if (isAnswerCorrect(question, pa)) cells[row.index - 1] = "correct"
    else if (hasAnswer(pa)) cells[row.index - 1] = "wrong"
  }
  return cells
}

export function buildResultMatrix(result: GameResult, players: PlayerResolver): ResultMatrixData {
  const roster = rankedPlayers(result)
  const columns = result.questions.map((question) => {
    const scored = isScoredQuestion(question)
    const cells = scored ? rosterQuestionCells(question, roster.length, players) : roster.map((): Cell => "unscored")
    return { scored, cells, correct: cells.filter((cell) => cell === "correct").length }
  })

  const rows = roster.map(({ username, playerId, rank, points }, i) => {
    const cells = columns.map((column) => column.cells[i])
    return {
      key: playerId ?? `place-${i + 1}`,
      name: players.name(username, playerId, i + 1),
      index: i + 1,
      rank,
      points,
      correct: cells.filter((cell) => cell === "correct").length,
      cells,
    }
  })

  return {
    questions: columns.map(({ scored, correct }, index) => ({
      index,
      text: mathToPlain(result.questions[index].question),
      scored,
      correctPct: scored && roster.length > 0 ? Math.round((correct / roster.length) * 100) : null,
    })),
    rows,
    scoredTotal: columns.filter(({ scored }) => scored).length,
    averageCorrect: rows.length > 0 ? rows.reduce((sum, { correct }) => sum + correct, 0) / rows.length : 0,
  }
}
