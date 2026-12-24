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
import ScoreToast from "@razzoozle/web/features/game/components/ScoreToast"
import SoloRewardToast from "@razzoozle/web/features/game/components/SoloRewardToast"
import SoloAnswers from "@razzoozle/web/features/game/components/states/SoloAnswers"
import {
  type SoloPhase,
  type SubmitError,
  useSoloStore,
} from "@razzoozle/web/features/game/stores/solo"
import Question from "@razzoozle/web/features/game/components/states/Question"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { createFileRoute, useNavigate, useParams } from "@tanstack/react-router"
import { useEffect, useRef } from "react"
import { useTranslation } from "react-i18next"
import Button from "@razzoozle/web/components/Button"
import Loader from "@razzoozle/web/components/Loader"
import SoloShell from "@razzoozle/web/features/game/components/solo/SoloShell"
import NameScreen from "@razzoozle/web/features/game/components/solo/SoloNameScreen"
import FinishedScreen from "@razzoozle/web/features/game/components/solo/SoloFinishedScreen"
import SoloFooterControls from "@razzoozle/web/features/game/components/solo/SoloFooterControls"
import {
  SoloAutoAdvance,
  SoloResultAutoAdvance,
} from "@razzoozle/web/features/game/components/solo/SoloAutoAdvance"

// ---------------------------------------------------------------------------
// Pure guards & error mapping (exported for direct unit testing)
// ---------------------------------------------------------------------------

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

export interface SoloSubmitErrorContent {
  titleKey: string
  messageKey: string
  canRetry: boolean
}

// Only retry HTTP rejections that are transient and unambiguously failed before
// handle_solo_score inserted a row (429 rate-limit, 503 unavailable). 500 can
// happen *after* INSERT (e.g. leaderboard SELECT failure), and 4xx are permanent.
const RETRYABLE_REJECTED_STATUSES = new Set([429, 503])

/**
 * Maps a score-POST failure to localized error copy and whether a manual
 * retry should be offered.
 */
export function getSoloSubmitErrorContent(
  submitError: SubmitError,
): SoloSubmitErrorContent {
  if (submitError.kind === "network") {
    return {
      titleKey: "errors:game.submitNetworkTitle",
      messageKey: "errors:game.submitNetworkMessage",
      canRetry: true,
    }
  }

  if (submitError.reason === "deadline") {
    return {
      titleKey: "errors:game.submitRejectedTitle",
      messageKey: "errors:game.submitDeadlinePassed",
      canRetry: false,
    }
  }

  if (submitError.reason === "attemptLimit") {
    return {
      titleKey: "errors:game.submitRejectedTitle",
      messageKey: "errors:game.submitAttemptLimitReached",
      canRetry: false,
    }
  }

  return {
    titleKey: "errors:game.submitRejectedTitle",
    messageKey: "errors:game.submitRejectedOther",
    canRetry:
      typeof submitError.status === "number" &&
      RETRYABLE_REJECTED_STATUSES.has(submitError.status),
  }
}

// ---------------------------------------------------------------------------
// Main page component
// ---------------------------------------------------------------------------

const SoloPlayPage = () => {
  const { id } = useParams({ from: "/quizz/$id/solo" })
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { updatePoints } = usePlayerStore()

  const {
    quizzId,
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
    setPlayerName,
    startGame,
    nextQuestion,
    autoAdvance,
    toggleAutoAdvance,
    finishGame,
    reset,
  } = useSoloStore()

  // Track if finishGame has been called for the current quiz run to avoid
  // double-submit. Reset whenever the route quiz id changes or on replay.
  const finishedRef = useRef(false)
  const loadAbortRef = useRef<AbortController | null>(null)

  // Load quiz on mount / when id changes.
  useEffect(() => {
    loadAbortRef.current?.abort()
    const controller = new AbortController()
    loadAbortRef.current = controller
    finishedRef.current = false
    void loadQuiz(id, controller.signal)
    return () => {
      loadAbortRef.current?.abort()
      loadAbortRef.current = null
      reset()
    }
    // oxlint-disable-next-line
  }, [id])

  // When phase transitions to "finished" for the current quiz id, POST the score once.
  useEffect(() => {
    if (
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
  }, [phase, id, quizzId, finishGame])

  // Keep the player store's point counter in sync for the bottom bar reference.
  useEffect(() => {
    updatePoints(totalPoints)
  }, [totalPoints, updatePoints])

  // ---- Error state ----
  if (error) {
    return (
      <section className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-color-field-cream px-6 text-center">
        <p className="text-2xl font-bold text-[color:var(--color-field-ink)]">{t(error)}</p>
        <button
          type="button"
          onClick={() => navigate({ to: "/" })}
          className="mt-4 rounded-xl bg-white px-6 py-3 font-bold text-black"
        >
          {t("common:exit")}
        </button>
      </section>
    )
  }

  // ---- Loading ----
  if (phase === "idle" || phase === "loading") {
    return (
      <section className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-color-field-cream">
        <Loader className="h-20" />
        <p className="text-xl font-bold text-[color:var(--color-field-ink)]">{t("common:connecting")}</p>
      </section>
    )
  }

  // ---- Name entry ----
  if (phase === "name") {
    return (
      <NameScreen
        subject={subject}
        onStart={(name) => {
          setPlayerName(name.trim() || "Anonym")
          startGame()
        }}
      />
    )
  }

  // ---- Finished ----
  if (phase === "finished") {
    const submitErrorContent = submitError
      ? getSoloSubmitErrorContent(submitError)
      : null

    return (
      <div className="flex min-h-dvh flex-col bg-field-cream">
        {submitErrorContent && (
          <div className="w-full px-4 pt-6">
            <div
              role="alert"
              data-testid="solo-score-submit-error"
              className="mx-auto flex w-full max-w-md flex-col gap-3 rounded-2xl border border-state-wrong bg-status-offline-bg px-4 py-3 text-status-offline-text shadow-sm sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="text-left">
                <p className="font-bold">{t(submitErrorContent.titleKey)}</p>
                <p className="text-sm">{t(submitErrorContent.messageKey)}</p>
              </div>
              {submitErrorContent.canRetry && (
                <Button
                  data-testid="solo-score-retry"
                  type="button"
                  variant="secondary"
                  size="md"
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
          totalPoints={totalPoints}
          leaderboard={leaderboard}
          playerName={playerName}
          answers={answers}
          onReplay={() => {
            loadAbortRef.current?.abort()
            const controller = new AbortController()
            loadAbortRef.current = controller
            finishedRef.current = false
            reset()
            void loadQuiz(id, controller.signal)
          }}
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

  return (
    <>
      <SoloShell
        questionCurrent={currentIndex + 1}
        questionTotal={questions.length}
        playerName={playerName}
        totalPoints={totalPoints}
        phaseKey={currentIndex}
        variant="solo"
        footerAction={
          phase === "result" ? (
            <SoloFooterControls
              autoAdvance={autoAdvance}
              toggleAutoAdvance={toggleAutoAdvance}
              nextQuestion={nextQuestion}
              currentIndex={currentIndex}
              questions={questions}
            />
          ) : undefined
        }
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
        visible={phase === "result" && lastResult !== null && !lastResult?.poll}
      />

      <SoloRewardToast
        achievementIds={lastAchievements}
        visible={phase === "result" && lastResult !== null && !lastResult?.poll}
      />
    </>
  )
}

// ---------------------------------------------------------------------------
// Route definition (TanStack file-based router — route.gen.ts auto-updates on build)
// ---------------------------------------------------------------------------

export const Route = createFileRoute("/quizz/$id/solo")({
  component: SoloPlayPage,
})
