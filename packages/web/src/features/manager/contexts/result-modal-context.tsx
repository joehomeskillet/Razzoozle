import type {
  GameResult,
  PlayerAnswerRecord,
  QuestionResult,
} from "@razzoozle/common/types/game"
import {
  createPlayerResolver,
  hasAnswer,
  isScoredQuestion,
  type PlayerResolver,
} from "@razzoozle/web/features/manager/components/results/resultMatrix"
import { isAnswerCorrect as isAnswerCorrectPure } from "@razzoozle/web/features/manager/utils/answerCorrectness"
import {
  createContext,
  useContext,
  useMemo,
  useState,
  type PropsWithChildren,
} from "react"
import { useTranslation } from "react-i18next"

interface ResultModalContextType {
  result: GameResult
  questionResult: QuestionResult
  questionIndex: number
  total: number
  totalPlayers: number
  answeredCount: number
  correctCount: number
  correctPct: number
  maxAnswerCount: number
  isAnswerCorrect: (_pa: PlayerAnswerRecord) => boolean
  // Practice questions and opinions show neither right, wrong nor a percentage.
  isScored: boolean
  // Names are visible until the teacher hides them; then `players.name` answers
  // "Person N" in the order of places.
  showNames: boolean
  toggleShowNames: () => void
  players: PlayerResolver
  playerAwards: { key: string; label: string; winner: string; playerIndex?: number }[]
  goNext: () => void
  goPrev: () => void
  goToQuestion: (_index: number) => void
  onClose: () => void
}

const ResultModalContext = createContext<ResultModalContextType | null>(null)

// A fully-typed empty QuestionResult for the out-of-range / no-questions
// fallback below. Every required field carries an inert default (the cooldown/
// time bounds mirror the zod questionValidator) so the modal renders an empty
// table without a partial `as unknown as` cast.
const EMPTY_QUESTION_RESULT: QuestionResult = {
  question: "",
  cooldown: 3,
  time: 5,
  playerAnswers: [],
}

type Props = PropsWithChildren<{
  result: GameResult
  onClose: () => void
  names?: { visible: boolean; toggle: () => void }
}>

export function summarizeQuestion(question: QuestionResult, totalPlayers: number) {
  const correctCount = question.playerAnswers.filter((answer) => isAnswerCorrectPure(question, answer)).length
  return {
    correctCount,
    correctPct: totalPlayers > 0 ? Math.round((correctCount / totalPlayers) * 100) : 0,
  }
}

export const ResultModalProvider = ({ children, result, onClose, names }: Props) => {
  const [questionIndex, setQuestionIndex] = useState(0)
  const [localShowNames, setShowNames] = useState(true)
  const showNames = names?.visible ?? localShowNames
  const { t } = useTranslation()

  const total = result.questions.length
  const totalPlayers = result.players.length

  // A result with zero questions (or an out-of-range index) has no question to
  // show; fall back to a safe empty question so the modal renders an empty
  // table instead of crashing on `questionResult.playerAnswers`.
  const questionResult = result.questions[questionIndex] ?? EMPTY_QUESTION_RESULT

  const answeredCount = questionResult.playerAnswers.filter(hasAnswer).length

  // Single source of truth for per-player correctness, so the table and the
  // aggregate counts can never drift apart. The logic is extracted to a pure
  // helper (answerCorrectness.ts) so it can be reused across the manager UI
  // and export functions.
  const isAnswerCorrect = (pa: PlayerAnswerRecord) =>
    isAnswerCorrectPure(questionResult, pa)

  const { correctCount, correctPct } = summarizeQuestion(questionResult, totalPlayers)

  const maxAnswerCount = Math.max(
    1,
    ...(questionResult.answers ?? []).map(
      (_, ai) =>
        questionResult.playerAnswers.filter(
          // Multiple-select counts each selected option; other types keep the
          // scalar answerId.
          (pa) => pa.answerIds?.includes(ai) ?? pa.answerId === ai,
        ).length,
    ),
  )

  const players = useMemo(
    () => createPlayerResolver(result, showNames, t),
    [result, showNames, t],
  )
  const toggleShowNames = names?.toggle ?? (() => setShowNames((v) => !v))

  const playerAwards = (result.recap?.superlatives ?? [])
    .filter(({ key }) => key !== "hardest_question")
    .map(({ key, winnerName, winnerPlayerId }) => ({
      key,
      label: t(`game:recap.superlative.${key}`),
      winner: players.name(winnerName, winnerPlayerId),
      playerIndex: players.row(winnerName, winnerPlayerId)?.index,
    }))

  const goNext = () => setQuestionIndex((i) => Math.min(i + 1, total - 1))

  const goPrev = () => setQuestionIndex((i) => Math.max(i - 1, 0))

  return (
    <ResultModalContext.Provider
      value={{
        result,
        questionResult,
        questionIndex,
        total,
        totalPlayers,
        answeredCount,
        correctCount,
        correctPct,
        maxAnswerCount,
        isAnswerCorrect,
        isScored: isScoredQuestion(questionResult),
        showNames,
        toggleShowNames,
        players,
        playerAwards,
        goNext,
        goPrev,
        goToQuestion: setQuestionIndex,
        onClose,
      }}
    >
      {children}
    </ResultModalContext.Provider>
  )
}

export const useResultModal = () => {
  const ctx = useContext(ResultModalContext)

  if (!ctx) {
    throw new Error("useResultModal must be used inside ResultModalProvider")
  }

  return ctx
}
