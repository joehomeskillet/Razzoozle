/**
 * /quizz/:id/solo — offline solo play route.
 *
 * Self-contained: no socket, no multiplayer stores.
 * Uses the useSoloStore (zustand) for the state machine.
 *
 * Phases:
 *   idle / loading → name → question → answering → result → (loop) → finished
 *
 * REST endpoints used (all relative, nginx proxies to socket server):
 *   GET  /api/quizz/:id/solo
 *   POST /api/quizz/:id/check-answer
 *   POST /api/quizz/:id/solo-score
 */
import { trimWhiteSpace } from "@razzoozle/common/validators/storedName"
import ScoreToast from "@razzoozle/web/features/game/components/ScoreToast"
import SoloRewardToast from "@razzoozle/web/features/game/components/SoloRewardToast"
import SoloAnswers from "@razzoozle/web/features/game/components/states/SoloAnswers"
import {
  needsNameCorrection,
  type SoloPhase,
  useSoloStore,
} from "@razzoozle/web/features/game/stores/solo"
import { getSoloSubmitErrorContent } from "@razzoozle/web/features/game/components/solo/soloSubmitError"
import Question from "@razzoozle/web/features/game/components/states/Question"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { sceneFromStatus, useScene } from "@razzoozle/web/features/theme/scene"
import { createFileRoute, useNavigate, useParams, useSearch } from "@tanstack/react-router"
import { useEffect, useRef, useState } from "react"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import { useTranslation } from "react-i18next"
import Button from "@razzoozle/web/components/Button"
import LoadingScreen from "@razzoozle/web/components/LoadingScreen"
import SoloShell from "@razzoozle/web/features/game/components/solo/SoloShell"
import SoloMessageCard from "@razzoozle/web/features/game/components/solo/SoloMessageCard"
import NameScreen from "@razzoozle/web/features/game/components/solo/SoloNameScreen"
import FinishedScreen from "@razzoozle/web/features/game/components/solo/SoloFinishedScreen"
import SoloFooterControls from "@razzoozle/web/features/game/components/solo/SoloFooterControls"
import {
  SoloAutoAdvance,
  SoloResultAutoAdvance,
} from "@razzoozle/web/features/game/components/solo/SoloAutoAdvance"

// ---------------------------------------------------------------------------
// Pure guards (exported for direct unit testing).
// ---------------------------------------------------------------------------

/**
 * The discard dialog has no Radix trigger. Cancel and Escape both emit
 * `onCloseAutoFocus`; send that focus back to «Nochmal spielen».
 */
export function returnFocusToSoloReplay(event: Event) {
  event.preventDefault()
  document
    .querySelector<HTMLElement>('[data-testid="solo-finished-restart"]')
    ?.focus({ preventScroll: true })
}

/** The discard confirmation may only drop the quiz run it was opened for. */
export function soloDiscardTargetMatches(
  target: { quizzId: string; submissionId: string | undefined } | null,
  current: { quizzId: string; submissionId: string | undefined },
): boolean {
  return (
    target !== null &&
    target.quizzId === current.quizzId &&
    target.submissionId === current.submissionId
  )
}

/**
 * Decides whether entering the finished phase should automatically POST the
 * solo score for the current route quiz `routeId`. Couples submission to both
 * the matching store `quizzId` and the per-run trigger ref.
 */
export function shouldAutoSubmitSoloScore(params: {
  phase: SoloPhase
  quizzId: string | null
  routeId: string
  alreadyTriggered: boolean
}): boolean {
  return (
    params.phase === "finished" &&
    params.quizzId === params.routeId &&
    !params.alreadyTriggered
  )
}

// ---------------------------------------------------------------------------
// Main page component
// ---------------------------------------------------------------------------

const SoloPlayPage = () => {
  const { id } = useParams({ from: "/quizz/$id/solo" })
  const { preview } = useSearch({ from: "/quizz/$id/solo" })
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { updatePoints } = usePlayerStore()

  const {
    quizzId,
    studyAllowed,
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
    submissionId,
    isSubmittingScore,
    scoreSent,
    loadQuiz,
    resumePendingScore,
    setPlayerName,
    startGame,
    nextQuestion,
    autoAdvance,
    toggleAutoAdvance,
    finishGame,
    discardPendingScore,
    reset,
  } = useSoloStore()

  const correctName = !preview && needsNameCorrection({ phase, playerName, submitError })

  // Track if finishGame has been called for the current quiz run to avoid
  // double-submit. Reset whenever the route quiz id changes or on replay.
  const finishedRef = useRef(false)
  const loadAbortRef = useRef<AbortController | null>(null)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [discardTarget, setDiscardTarget] = useState<{
    quizzId: string
    submissionId: string | undefined
  } | null>(null)

  const load = () => {
    loadAbortRef.current?.abort()
    const controller = new AbortController()
    loadAbortRef.current = controller
    finishedRef.current = false
    void loadQuiz(id, controller.signal, preview ? "preview" : undefined)
  }

  // Load quiz on mount or when the route switches quiz or mode.
  useEffect(() => {
    finishedRef.current = false
    if (preview || !resumePendingScore(id)) load()
    return () => {
      loadAbortRef.current?.abort()
      loadAbortRef.current = null
      // Back and forth inside the app continues the run, like a reload.
      reset({ keepProgress: true })
    }
    // oxlint-disable-next-line
  }, [id, preview])

  // When phase transitions to "finished" for the current quiz id, POST the score once.
  useEffect(() => {
    if (
      !preview && !correctName &&
      shouldAutoSubmitSoloScore({
        phase,
        quizzId,
        routeId: id,
        alreadyTriggered: finishedRef.current,
      })
    ) {
      finishedRef.current = true
      void finishGame(id)
    }
  }, [phase, id, quizzId, preview, correctName, finishGame])

  // Keep the player store's point counter in sync for the bottom bar reference.
  useEffect(() => {
    updatePoints(totalPoints)
  }, [totalPoints, updatePoints])

  // A retry clears the error while the POST is in flight. Close a discard
  // prompt that was opened for another quiz or submission, or for a failure
  // that is already being sent again.
  useEffect(() => {
    const switched =
      confirmDiscard &&
      !soloDiscardTargetMatches(discardTarget, { quizzId: id, submissionId })
    if (!submitError || isSubmittingScore || switched) setConfirmDiscard(false)
  }, [confirmDiscard, discardTarget, id, submissionId, submitError, isSubmittingScore])

  // ---- Error state ----
  const assignmentOpen = error === "errors:assignments.assignment_open"
  const interrupted = assignmentOpen && (phase === "answering" || phase === "finished")
  const showsError = error && !interrupted
  const enteringName = phase === "name" || correctName
  useScene(showsError ? "work" : enteringName ? "start" : sceneFromStatus(phase), "phone")
  if (showsError) {
    return (
      <SoloMessageCard message={t(error)}>
        <Button size="lg" onClick={load}>{t(assignmentOpen ? "game:study.checkAgain" : "common:offlinePage.retry")}</Button>
        <Button size="lg" variant="stage" onClick={() => navigate({ to: "/" })}>{t("common:home")}</Button>
      </SoloMessageCard>
    )
  }

  // ---- Loading ----
  if (phase === "idle" || phase === "loading") {
    return <LoadingScreen text={t("common:connecting")} />
  }

  const studyAction = studyAllowed && quizzId === id && !correctName ? (
    <div className="flex flex-col gap-2 text-center">
      <div className="flex flex-wrap justify-center gap-2">
        <Button
          type="button"
          variant="stage"
          size="lg"
          className="flex-1 whitespace-nowrap"
          disabled={isSubmittingScore}
          aria-describedby="solo-study-practice-hint"
          onClick={() => void navigate({ to: "/quizz/$id/study", params: { id } })}
        >
          {t("game:study.badge")}
        </Button>
        <Button
          type="button"
          variant="stage"
          size="lg"
          className="flex-1 whitespace-nowrap"
          disabled={isSubmittingScore}
          aria-describedby="solo-study-practice-hint"
          onClick={() => void navigate({ to: "/quizz/$id/practice", params: { id } })}
        >
          {t("game:practice.action")}
        </Button>
      </div>
      <p id="solo-study-practice-hint" className="text-sm text-field-ink/70">
        {t("game:practice.studyHint")}
      </p>
    </div>
  ) : null

  // ---- Name entry ----
  if (enteringName) {
    return (
      <NameScreen
        subject={subject}
        studyAction={studyAction}
        invalidName={correctName ? playerName : undefined}
        onStart={(name) => {
          setPlayerName(trimWhiteSpace(name) || "Anonym")
          if (!correctName) startGame()
        }}
      />
    )
  }

  // ---- Finished ----
  if (phase === "finished" && preview) {
    return (
      <FinishedScreen
        subject={subject}
        totalPoints={totalPoints}
        leaderboard={leaderboard}
        playerName={playerName}
        answers={answers}
        editorHref={`/manager/quizz/${encodeURIComponent(id)}`}
      />
    )
  }

  if (phase === "finished") {
    const submitErrorContent = assignmentOpen
      ? { titleKey: "errors:game.submitRejectedTitle", messageKey: error, canRetry: false }
      : submitError ? getSoloSubmitErrorContent(submitError) : null
    const replay = () => {
      discardPendingScore()
      reset()
      load()
    }

    return (
      <div className="flex h-dvh flex-col">
        {submitErrorContent && (
          // Starts below the two-line connection notice at the top of the screen.
          <div className="w-full px-4 pt-24">
            <div
              role="alert"
              data-testid="solo-score-submit-error"
              className="mx-auto flex w-full max-w-md flex-col gap-3 rounded-theme border border-state-wrong bg-status-offline-bg px-4 py-3 text-status-offline-text shadow-flat sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="text-left">
                <p className="font-bold">{t(submitErrorContent.titleKey)}</p>
                <p className="text-sm">{t(submitErrorContent.messageKey)}</p>
              </div>
              {submitErrorContent.canRetry && (
                <Button
                  data-testid="solo-score-retry"
                  type="button"
                  variant="stage"
                  disabled={isSubmittingScore}
                  onClick={() => {
                    void finishGame(id)
                  }}
                >
                  {t("errors:game.submitRetry")}
                </Button>
              )}
            </div>
          </div>
        )}
        <FinishedScreen
          subject={subject}
          studyAction={studyAction}
          totalPoints={totalPoints}
          leaderboard={leaderboard}
          playerName={playerName}
          answers={answers}
          replayDisabled={isSubmittingScore}
          leaderboardStatus={
            submitErrorContent ? "failed"
              : scoreSent ? undefined
              // The first paint comes before the effect above sends the score.
              : isSubmittingScore || !finishedRef.current ? "loading"
              : undefined
          }
          onReplay={() => {
            if (isSubmittingScore) return
            // Network, 408, 429 and 5xx can still be sent. Ask before dropping them.
            if (submitErrorContent?.canRetry) {
              setDiscardTarget({ quizzId: id, submissionId })
              setConfirmDiscard(true)
              return
            }
            replay()
          }}
        />
        <AlertDialog
          open={confirmDiscard}
          onOpenChange={setConfirmDiscard}
          title={t("errors:game.submitDiscardConfirmTitle")}
          description={t("errors:game.submitDiscardConfirmMessage")}
          confirmLabel={t("errors:game.submitDiscard")}
          onConfirm={() => {
            if (!soloDiscardTargetMatches(discardTarget, { quizzId: id, submissionId })) {
              setConfirmDiscard(false)
              return
            }
            replay()
          }}
          onCloseAutoFocus={returnFocusToSoloReplay}
          gameTheme
        />
      </div>
    )
  }

  const currentQuestion = questions.at(currentIndex)

  if (!currentQuestion) {
    return null
  }

  // ---- Question / answering / result phases ----
  // question → show Question component (cooldown display)
  // answering/result → show SoloAnswers (answers + inline result feedback)

  // Synthesize a SHOW_QUESTION payload for the existing Question component.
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
        playerName={preview ? undefined : playerName}
        totalPoints={totalPoints}
        phaseKey={`${currentIndex}-${phase === "question" ? "question" : "answers"}`}
        variant="solo"
        reserveToastSpace={phase !== "question"}
        footerAction={assignmentOpen ? (
          <div className="flex items-center gap-2">
            <p role="alert" className="text-sm font-semibold">{t(error)}</p>
            <Button variant="stage" onClick={() => navigate({ to: "/" })}>{t("common:home")}</Button>
          </div>
        ) : (
          <SoloFooterControls
            visible={phase === "result"}
            autoAdvance={autoAdvance}
            toggleAutoAdvance={toggleAutoAdvance}
            nextQuestion={nextQuestion}
            currentIndex={currentIndex}
            questions={questions}
          />
        )}
      >
        {phase === "question" && (
          <div className="flex flex-1 flex-col">
            <Question data={questionData} />
            {/* After cooldown the state machine moves to "answering" via SoloAnswers
                mounted below once the question phase auto-transitions — but we
                need the user to see the question first. We auto-advance after the
                cooldown animation completes (cooldown seconds). */}
            <SoloAutoAdvance cooldown={currentQuestion.cooldown} />
          </div>
        )}

        {(phase === "answering" || phase === "result") && (
          <SoloAnswers
            key={`${id}-${currentIndex}`}
            quizzId={id}
            question={currentQuestion}
          />
        )}

        {/* RESULT auto-advance: mounts only while the player has auto-advance ON,
            so toggling it off unmounts this and cancels the pending advance. */}
        {phase === "result" && autoAdvance && <SoloResultAutoAdvance />}
      </SoloShell>

      {/* Top-center result toast. Rendered at the page level (sibling of
          SoloShell, portals to document.body) so SoloPlayPage stays mounted
          across question changes — letting the toast's AnimatePresence EXIT
          (slide-up) finally play when advancing to the next question.

          Gate by !poll so unscored question types (poll, word-cloud,
          brainstorm, confidence, micro-lesson) don't show wrong-answer feedback
          even on empty/timeout submissions. After server hotfix, poll will be
          true for all unscored types, suppressing toast display. */}
      <ScoreToast
        correct={lastResult?.correct ?? false}
        points={lastResult?.points ?? 0}
        visible={toastVisible}
      />

      <SoloRewardToast
        achievementIds={lastAchievements}
        visible={!preview && toastVisible}
      />
    </>
  )
}

// ---------------------------------------------------------------------------
// Route definition (TanStack file-based router — route.gen.ts auto-updates on build)
// ---------------------------------------------------------------------------

export const Route = createFileRoute("/quizz/$id/solo")({
  validateSearch: ({ preview }: Record<string, unknown>): { preview?: boolean } =>
    preview === true ? { preview: true } : {},
  component: SoloPlayPage,
})
