import type {
  GameResult,
  PlayerAnswerRecord,
  QuestionResult,
} from "@razzoozle/common/types/game"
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
  getPlayerPoints: (_answer: PlayerAnswerRecord) => number | undefined
  // Privacy toggle (default OFF → anonymized). When off, `displayName` masks the
  // real player name as "Spieler N"; when on, it returns the real name.
  showNames: boolean
  toggleShowNames: () => void
  // Anonymized labels use the same roster position across all questions.
  displayName: (_name: string, _playerId?: string) => string
  playerAwards: { key: string; label: string; winner: string; playerIndex?: number }[]
  goNext: () => void
  goPrev: () => void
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
}>

export const ResultModalProvider = ({ children, result, onClose }: Props) => {
  const [questionIndex, setQuestionIndex] = useState(0)
  // Default OFF → names start anonymized; the manager opts in to reveal them.
  const [showNames, setShowNames] = useState(false)
  const { t } = useTranslation()

  const total = result.questions.length
  const totalPlayers = result.players.length

  // A result with zero questions (or an out-of-range index) has no question to
  // show; fall back to a safe empty question so the modal renders an empty
  // table instead of crashing on `questionResult.playerAnswers`.
  const questionResult = result.questions[questionIndex] ?? EMPTY_QUESTION_RESULT

  const answeredCount = questionResult.playerAnswers.filter(
    // A record counts as answered if it carries any answer payload: the scalar
    // answerId, the multiple-select set, free text, or a legacy answer order.
    (pa) =>
      Boolean(pa.answerText) ||
      (pa.answerIds != null && pa.answerIds.length > 0) ||
      (pa.answerOrder != null && pa.answerOrder.length > 0) ||
      pa.answerId != null,
  ).length

  // Single source of truth for per-player correctness, so the table and the
  // aggregate counts can never drift apart. The logic is extracted to a pure
  // helper (answerCorrectness.ts) so it can be reused across the manager UI
  // and export functions.
  const isAnswerCorrect = (pa: PlayerAnswerRecord) =>
    isAnswerCorrectPure(questionResult, pa)

  const correctCount =
    questionResult.playerAnswers.filter(isAnswerCorrect).length

  const correctPct =
    totalPlayers > 0 ? Math.round((correctCount / totalPlayers) * 100) : 0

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

  const { byId, byName } = useMemo(() => {
    type RosterEntry = { index: number; points: number }
    const byId = new Map<string, RosterEntry>()
    const byName = new Map<string, RosterEntry | null>()
    result.players.forEach(({ playerId, username, points }, index) => {
      const entry = { index: index + 1, points }
      if (playerId != null) byId.set(playerId, entry)
      byName.set(username, byName.has(username) ? null : entry)
    })

    // A player may have left the roster after answering with a duplicate name.
    for (const question of result.questions) {
      const seen = new Set<string>()
      for (const { playerName } of question.playerAnswers) {
        if (seen.has(playerName)) byName.set(playerName, null)
        seen.add(playerName)
      }
    }

    return { byId, byName }
  }, [result])

  const getPlayer = (playerName: string, playerId?: string) =>
    playerId == null ? byName.get(playerName) : byId.get(playerId)
  const getPlayerPoints = ({ playerName, playerId }: PlayerAnswerRecord) =>
    getPlayer(playerName, playerId)?.points
  const toggleShowNames = () => setShowNames((v) => !v)

  const displayName = (name: string, playerId?: string) => {
    if (showNames) {
      return name
    }

    const index = getPlayer(name, playerId)?.index
    return index == null ? "—" : t("manager:result.anonymizedPlayer", { index })
  }

  const playerAwards = (result.recap?.superlatives ?? [])
    .filter(({ key }) => key !== "hardest_question")
    .map(({ key, winnerName, winnerPlayerId }) => ({
      key,
      label: t(`game:recap.superlative.${key}`),
      winner: displayName(winnerName, winnerPlayerId),
      playerIndex: getPlayer(winnerName, winnerPlayerId)?.index,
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
        getPlayerPoints,
        showNames,
        toggleShowNames,
        displayName,
        playerAwards,
        goNext,
        goPrev,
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
