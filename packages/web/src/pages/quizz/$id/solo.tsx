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
import {
  needsNameCorrection,
  type SoloPhase,
  useSoloStore,
} from "@razzoozle/web/features/game/stores/solo"
import { getSoloSubmitErrorContent } from "@razzoozle/web/features/game/components/solo/soloSubmitError"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { sceneFromStatus, useScene } from "@razzoozle/web/features/theme/scene"
import { createFileRoute, useNavigate, useParams } from "@tanstack/react-router"
import { useEffect, useRef, useState } from "react"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import { useTranslation } from "react-i18next"
import Button from "@razzoozle/web/components/Button"
import LoadingScreen from "@razzoozle/web/components/LoadingScreen"
import SoloMessageCard from "@razzoozle/web/features/game/components/solo/SoloMessageCard"
import NameScreen from "@razzoozle/web/features/game/components/solo/SoloNameScreen"
import SoloFooterControls from "@razzoozle/web/features/game/components/solo/SoloFooterControls"
import {
  SoloAutoAdvance,
  SoloResultAutoAdvance,
} from "@razzoozle/web/features/game/components/solo/SoloAutoAdvance"
import { PhoneSoloFinish } from "@razzoozle/web/features/game/phone/solo/PhoneSoloFinish"
import { PhoneSoloFrame } from "@razzoozle/web/features/game/phone/solo/PhoneSoloFrame"
import { PhoneSoloQuestion, PhoneSoloReading } from "@razzoozle/web/features/game/phone/solo/PhoneSoloQuestion"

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
    answers,
    error,
    submitError,
    submissionId,
    isSubmittingScore,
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

  const correctName = needsNameCorrection({ phase, playerName, submitError })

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
    void loadQuiz(id, controller.signal)
  }

  // Load quiz on mount or when the route switches quiz.
  useEffect(() => {
    finishedRef.current = false
    if (!resumePendingScore(id)) load()
    return () => {
      loadAbortRef.current?.abort()
      loadAbortRef.current = null
      // Back and forth inside the app continues the run, like a reload.
      reset({ keepProgress: true })
    }
    // oxlint-disable-next-line
  }, [id])

  // When phase transitions to "finished" for the current quiz id, POST the score once.
  useEffect(() => {
    if (
      !correctName &&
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
  }, [phase, id, quizzId, correctName, finishGame])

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

  const replay = () => {
    discardPendingScore()
    reset()
    load()
  }

  // ---- Error state ----
  const assignmentOpen = error === "errors:assignments.assignment_open"
  const interrupted = assignmentOpen && (phase === "answering" || phase === "finished")
  const showsError = error && !interrupted
  const enteringName = phase === "name" || correctName
  useScene(showsError ? "work" : enteringName ? "start" : sceneFromStatus(phase), "phone")
  if (showsError) {
    return (
      <SoloMessageCard
        message={t(error)}
        actions={[
          error === "errors:game.quizChanged"
            ? { children: t("game:phone.solo.restart"), onClick: replay }
            : { children: t(assignmentOpen ? "game:study.checkAgain" : "common:offlinePage.retry"), onClick: load },
          { children: t("common:home"), onClick: () => void navigate({ to: "/" }) },
        ]}
      />
    )
  }

  // ---- Loading ----
  if (phase === "idle" || phase === "loading") {
    return <LoadingScreen text={t("common:connecting")} />
  }

  const studyOpen = studyAllowed && quizzId === id && !correctName
  const goTo = (to: "/quizz/$id/study" | "/quizz/$id/practice") => () => void navigate({ to, params: { id } })
  const studyLink = "min-w-11 px-0 text-scene-fg hover:bg-transparent active:bg-transparent"
  const studyAction = studyOpen && (
    <div className="text-base">
      <div className="flex flex-wrap gap-x-6">
        <Button type="button" variant="ghost" className={studyLink} aria-describedby="solo-study-practice-hint" onClick={goTo("/quizz/$id/study")}>
          {t("game:study.badge")}
        </Button>
        <Button type="button" variant="ghost" className={studyLink} aria-describedby="solo-study-practice-hint" onClick={goTo("/quizz/$id/practice")}>
          {t("game:practice.action")}
        </Button>
      </div>
      <p id="solo-study-practice-hint">{t("game:practice.studyHint")}</p>
    </div>
  )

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
  if (phase === "finished") {
    const submitErrorContent = assignmentOpen
      ? { titleKey: "errors:game.submitRejectedTitle", messageKey: error, canRetry: false }
      : submitError ? getSoloSubmitErrorContent(submitError) : null

    return (
      <>
        <PhoneSoloFinish
          points={totalPoints}
          leaderboard={leaderboard}
          playerName={playerName}
          answers={answers}
          sending={isSubmittingScore}
          problem={submitErrorContent?.messageKey}
          onRetry={submitErrorContent?.canRetry ? () => void finishGame(id) : undefined}
          onStudy={studyOpen ? goTo("/quizz/$id/study") : undefined}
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
      </>
    )
  }

  const currentQuestion = questions.at(currentIndex)

  if (!currentQuestion) {
    return null
  }

  // ---- Question / answering / result phases ----
  // question → time to read, answering/result → answers and verdict on one board
  return (
    <PhoneSoloFrame current={currentIndex + 1} total={questions.length}>
      {phase === "question" ? (
        <>
          <PhoneSoloReading question={currentQuestion} />
          {/* Opens the answers after the time to read. */}
          <SoloAutoAdvance cooldown={currentQuestion.cooldown} />
        </>
      ) : (
        <PhoneSoloQuestion
          key={`${id}-${currentIndex}`}
          quizzId={id}
          question={currentQuestion}
          notice={assignmentOpen ? (
            <>
              <p role="alert" className="min-w-0 flex-1 basis-40">{t(error)}</p>
              <Button className="phone-button" variant="stage" onClick={() => navigate({ to: "/" })}>{t("common:home")}</Button>
            </>
          ) : undefined}
          footer={(
            <SoloFooterControls
              visible={phase === "result"}
              autoAdvance={autoAdvance}
              toggleAutoAdvance={toggleAutoAdvance}
              nextQuestion={nextQuestion}
              currentIndex={currentIndex}
              questions={questions}
            />
          )}
        />
      )}

      {/* RESULT auto-advance: mounts only while the player has auto-advance ON,
          so toggling it off unmounts this and cancels the pending advance. */}
      {phase === "result" && autoAdvance && <SoloResultAutoAdvance />}
    </PhoneSoloFrame>
  )
}

// ---------------------------------------------------------------------------
// Route definition (TanStack file-based router — route.gen.ts auto-updates on build)
// ---------------------------------------------------------------------------

export const Route = createFileRoute("/quizz/$id/solo")({
  component: SoloPlayPage,
})
