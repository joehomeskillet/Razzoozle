/**
 * /quizz/:id/assignment/:assignmentId — player assignment play route.
 *
 * Validates the assignment deadline, then mounts the existing Solo play flow
 * passing assignmentId through to score submission.
 */
import { createFileRoute, useNavigate, useParams } from "@tanstack/react-router"
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react"
import { useTranslation } from "react-i18next"
import { motion } from "motion/react"
import { trimWhiteSpace } from "@razzoozle/common/validators/storedName"
import Button from "@razzoozle/web/components/Button"
import Loader from "@razzoozle/web/components/Loader"
import { needsNameCorrection, useSoloStore } from "@razzoozle/web/features/game/stores/solo"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import ScoreToast from "@razzoozle/web/features/game/components/ScoreToast"
import SoloRewardToast from "@razzoozle/web/features/game/components/SoloRewardToast"
import SoloAnswers from "@razzoozle/web/features/game/components/states/SoloAnswers"
import Question from "@razzoozle/web/features/game/components/states/Question"
import SoloShell from "@razzoozle/web/features/game/components/solo/SoloShell"
import NameScreen from "@razzoozle/web/features/game/components/solo/SoloNameScreen"
import FinishedScreen from "@razzoozle/web/features/game/components/solo/SoloFinishedScreen"
import SoloFooterControls from "@razzoozle/web/features/game/components/solo/SoloFooterControls"
import {
  SoloAutoAdvance,
  SoloResultAutoAdvance,
} from "@razzoozle/web/features/game/components/solo/SoloAutoAdvance"
import { getSoloSubmitErrorContent } from "@razzoozle/web/features/game/components/solo/soloSubmitError"

// ─────────────────────────────────────────────────────────────────────────
// Error screen for closed/invalid assignments
// ─────────────────────────────────────────────────────────────────────────

interface AssignmentErrorScreenProps {
  title: string
  message?: string
  onRetry?: () => void
  retryLabel?: string
  onDiscard?: () => void
}

const AssignmentErrorScreen = ({
  title,
  message,
  onRetry,
  retryLabel,
  onDiscard,
}: AssignmentErrorScreenProps) => {
  const { t } = useTranslation()
  const navigate = useNavigate()

  return (
    <section className="flex h-dvh touch-pan-y touch-pinch-zoom flex-col overflow-y-auto bg-field-cream px-6 py-6 text-center">
      <div className="m-auto flex w-full max-w-md shrink-0 flex-col items-center gap-4 wrap-anywhere">
        <motion.div
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.3 }}
          className="flex flex-col items-center gap-3"
          role="alert"
        >
          <h1 className="text-3xl font-bold text-field-ink">{title}</h1>
          {message && <p className="max-w-md text-lg text-field-ink/70">{message}</p>}
        </motion.div>

        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:justify-center">
          {onRetry && (
            <Button type="button" variant="stage" onClick={onRetry}>
              {retryLabel}
            </Button>
          )}
          {onDiscard && (
            <Button type="button" variant="secondary" size="md" onClick={onDiscard}>
              {t("errors:game.submitDiscard")}
            </Button>
          )}
          <Button onClick={() => navigate({ to: "/" })}>{t("common:home")}</Button>
        </div>
      </div>
    </section>
  )
}

// ─────────────────────────────────────────────────────────────────────────
// Main assignment play page
// ─────────────────────────────────────────────────────────────────────────

type AssignmentLoad = { routeQuizId: string; routeAssignmentId: string } & (
  | { quizzId: string; deadline?: number }
  | { error: "notFound" | "closed" | "networkLoad" | "quizMismatch" }
)

const isPast = (deadline?: number) => Boolean(deadline && deadline < Date.now())

// A lasting 500 keeps canRetry true, so this tab would stay on the error screen.
// After several failed sends, offer the same discard as a final rejection.
const ASSIGNMENT_DISCARD_AFTER_FAILURES = 3

const AssignmentPlayPage = () => {
  const { id, assignmentId } = useParams({
    from: "/quizz/$id/assignment/$assignmentId",
  })
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { updatePoints } = usePlayerStore()

  const [loaded, setLoaded] = useState<AssignmentLoad | null>(null)
  const [retryableFailures, setRetryableFailures] = useState(0)
  const assignment = loaded?.routeQuizId === id && loaded.routeAssignmentId === assignmentId
    ? loaded
    : null
  const quizzId = assignment && "quizzId" in assignment ? assignment.quizzId : null

  const {
    phase,
    questions,
    currentIndex,
    subject,
    playerName,
    totalPoints,
    leaderboard,
    lastResult,
    lastAchievements,
    answers,
    error,
    submitError,
    isSubmittingScore,
    loadQuiz,
    resumePendingScore,
    setPlayerName,
    setAssignmentId,
    startGame,
    nextQuestion,
    autoAdvance,
    toggleAutoAdvance,
    finishGame,
    discardPendingScore,
    reset,
  } = useSoloStore()

  const finishedRef = useRef(false)
  const correctName = needsNameCorrection({ phase, playerName, submitError })

  // 1. Load and validate assignment
  useEffect(() => {
    let cancelled = false
    const route = { routeQuizId: id, routeAssignmentId: assignmentId }

    const loadAssignment = async () => {
      try {
        const res = await fetch(
          `/api/assignment/${encodeURIComponent(assignmentId)}`,
        )
        if (!res.ok) {
          if (!cancelled) {
            const error = res.status === 400 || res.status === 404 ? "notFound" : "networkLoad"
            setLoaded({ ...route, error })
          }
          return
        }

        const assignment = (await res.json()) as {
          id: string
          quizzId: string
          deadline?: number
        }

        if (cancelled) return
        if (assignment.quizzId !== id) {
          setLoaded({ ...route, error: "quizMismatch" })
          return
        }

        // An unsent score comes before the deadline check: the server may have
        // stored it in time and confirms that even now.
        setAssignmentId(assignment.id)
        if (!resumePendingScore(assignment.quizzId)) {
          if (isPast(assignment.deadline)) {
            setLoaded({ ...route, error: "closed" })
            return
          }
          void loadQuiz(assignment.quizzId)
        }
        setLoaded({ ...route, quizzId: assignment.quizzId, deadline: assignment.deadline })
      } catch (err) {
        if (!cancelled) {
          setLoaded({ ...route, error: "networkLoad" })
          console.error("Assignment load error:", err)
        }
      }
    }

    void loadAssignment()

    return () => {
      cancelled = true
      finishedRef.current = false
      // Back and forth inside the app continues the run, like a reload.
      reset({ keepProgress: true })
    }
  }, [assignmentId, id, loadQuiz, resumePendingScore, reset, setAssignmentId])

  const sendScore = useCallback((quizId: string) => {
    void finishGame(quizId).then(() => {
      const error = useSoloStore.getState().submitError
      if (error && getSoloSubmitErrorContent(error).canRetry) {
        setRetryableFailures((count) => count + 1)
      }
    })
  }, [finishGame])

  // 2. When phase = "finished", submit score with assignmentId
  useEffect(() => {
    if (phase !== "finished") setRetryableFailures(0)
  }, [phase])

  useEffect(() => {
    if (quizzId !== null && phase === "finished" && !correctName && !finishedRef.current) {
      finishedRef.current = true
      sendScore(quizzId)
    }
  }, [phase, quizzId, correctName, sendScore])

  // 3. Keep player store points in sync
  useEffect(() => {
    updatePoints(totalPoints)
  }, [totalPoints, updatePoints])

  // ─ Loading state
  if (!assignment) {
    return (
      <section className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-field-cream">
        <Loader className="h-20" />
        <p className="text-xl font-bold text-field-ink">
          {t("common:connecting")}
        </p>
      </section>
    )
  }

  // ─ Assignment closed or error
  if ("error" in assignment) {
    return <AssignmentErrorScreen title={t(`errors:assignment.${assignment.error}`)} />
  }

  // ─ Solo quiz error
  if (error) {
    return <AssignmentErrorScreen title={t(error)} />
  }

  // ─ Solo quiz loading
  if (phase === "idle" || phase === "loading") {
    return (
      <section className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-field-cream">
        <Loader className="h-20" />
        <p className="text-xl font-bold text-field-ink">{t("common:connecting")}</p>
      </section>
    )
  }

  // ─ Name entry
  if (phase === "name" || correctName) {
    return (
      <NameScreen
        subject={subject}
        invalidName={correctName ? playerName : undefined}
        onStart={(name) => {
          setPlayerName(trimWhiteSpace(name) || t("game:solo.anonymousName"))
          if (!correctName) startGame()
        }}
      />
    )
  }

  // ─ Finished
  if (phase === "finished") {
    // finishGame clears submitError as soon as a retry starts. Until the
    // response arrives, keep the result screen (and its replay) hidden so a
    // second run cannot drop the in-flight submission.
    if (isSubmittingScore) {
      return (
        <section
          role="status"
          className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-field-cream"
          style={
            {
              "--game-fg": "var(--color-field-ink)",
              color: "var(--game-fg)",
            } as CSSProperties
          }
        >
          <Loader className="h-20" />
          <p className="text-xl font-bold">{t("game:sending")}</p>
        </section>
      )
    }

    // #471: the score POST was rejected or never reached the server. Same
    // mapping as free solo: retry on network, 429 and 503; a definitive
    // rejection (including 403) does not offer a retry.
    if (submitError) {
      const submitErrorContent = getSoloSubmitErrorContent(submitError)

      return (
        <AssignmentErrorScreen
          title={t(submitErrorContent.titleKey)}
          message={t(submitErrorContent.messageKey)}
          onRetry={
            submitErrorContent.canRetry
              ? () => sendScore(assignment.quizzId)
              : undefined
          }
          retryLabel={t("errors:game.submitRetry", { defaultValue: "Erneut senden" })}
          onDiscard={
            !submitErrorContent.canRetry ||
            retryableFailures >= ASSIGNMENT_DISCARD_AFTER_FAILURES
              ? () => {
                  discardPendingScore()
                  void navigate({ to: "/" })
                }
              : undefined
          }
        />
      )
    }

    return (
      <FinishedScreen
        subject={subject}
        totalPoints={totalPoints}
        leaderboard={leaderboard}
        playerName={playerName}
        answers={answers}
        onReplay={
          isPast(assignment.deadline)
            ? undefined
            : () => {
                // The deadline may have passed while the result was on screen.
                if (isPast(assignment.deadline)) {
                  setLoaded({ routeQuizId: id, routeAssignmentId: assignmentId, error: "closed" })
                  return
                }
                finishedRef.current = false
                void loadQuiz(assignment.quizzId)
              }
        }
      />
    )
  }

  const currentQuestion = questions.at(currentIndex)

  if (!currentQuestion) {
    return null
  }

  const questionData: import("@razzoozle/common/types/game/status").CommonStatusDataMap["SHOW_QUESTION"] =
    {
      question: currentQuestion.question,
      media: currentQuestion.media,
      cooldown: currentQuestion.cooldown,
      submittedBy: currentQuestion.submittedBy,
    }
  const toastVisible = phase === "result" && lastResult !== null && !lastResult?.poll

  return (
    <>
      <SoloShell
        questionCurrent={currentIndex + 1}
        questionTotal={questions.length}
        playerName={playerName}
        totalPoints={totalPoints}
        phaseKey={`${currentIndex}-${phase === "question" ? "question" : "answers"}`}
        variant="assignment"
        reserveToastSpace={phase !== "question"}
        footerAction={
          <SoloFooterControls
            visible={phase === "result"}
            autoAdvance={autoAdvance}
            toggleAutoAdvance={toggleAutoAdvance}
            nextQuestion={nextQuestion}
            currentIndex={currentIndex}
            questions={questions}
            assignment
          />
        }
      >
        {phase === "question" && (
          <div className="flex flex-1 flex-col">
            <Question data={questionData} />
            <SoloAutoAdvance cooldown={currentQuestion.cooldown} />
          </div>
        )}

        {(phase === "answering" || phase === "result") && (
          <SoloAnswers
            key={currentIndex}
            quizzId={assignment.quizzId}
            question={currentQuestion}
          />
        )}

        {phase === "result" && autoAdvance && <SoloResultAutoAdvance />}
      </SoloShell>

      {/* Gate by !poll so unscored question types do not show wrong-answer
          feedback on empty/timeout submissions. After server hotfix, poll will be
          true for all unscored types, suppressing toast display. */}
      <ScoreToast
        correct={lastResult?.correct ?? false}
        points={lastResult?.points ?? 0}
        visible={toastVisible}
      />

      <SoloRewardToast
        achievementIds={lastAchievements}
        visible={toastVisible}
      />
    </>
  )
}

export const Route = createFileRoute("/quizz/$id/assignment/$assignmentId")({
  component: AssignmentPlayPage,
})
