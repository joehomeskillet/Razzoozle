/**
 * /quizz/:id/assignment/:assignmentId — the assignment of a class.
 *
 * Name and PIN, then the overview, then the questions on the solo stage. What
 * belongs to a child lives in the store and never in the browser storage.
 */
import type { AssignmentPublic } from "@razzoozle/common/validators/assignment"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Button from "@razzoozle/web/components/Button"
import LoadingScreen from "@razzoozle/web/components/LoadingScreen"
import { assignmentApi, AssignmentApiError } from "@razzoozle/web/features/game/api/assignment"
import AssignmentLogin from "@razzoozle/web/features/game/components/assignment/AssignmentLogin"
import AssignmentOverview, { AssignmentResult } from "@razzoozle/web/features/game/components/assignment/AssignmentOverview"
import AssignmentReview from "@razzoozle/web/features/game/components/assignment/AssignmentReview"
import ScoreToast from "@razzoozle/web/features/game/components/ScoreToast"
import {
  SoloAutoAdvance,
  SoloResultAutoAdvance,
} from "@razzoozle/web/features/game/components/solo/SoloAutoAdvance"
import SoloFooterControls from "@razzoozle/web/features/game/components/solo/SoloFooterControls"
import SoloMessageCard from "@razzoozle/web/features/game/components/solo/SoloMessageCard"
import SoloShell from "@razzoozle/web/features/game/components/solo/SoloShell"
import Question from "@razzoozle/web/features/game/components/states/Question"
import SoloAnswers from "@razzoozle/web/features/game/components/states/SoloAnswers"
import { useSoloStore } from "@razzoozle/web/features/game/stores/solo"
import { holdReloadForAttempt } from "@razzoozle/web/features/game/utils/swAutoReload"
import { sceneFromStatus, useScene } from "@razzoozle/web/features/theme/scene"
import { createFileRoute, useNavigate, useParams } from "@tanstack/react-router"
import { useCallback, useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

const DEADLINE_NOTICE_MS = 10 * 60_000

type Loaded = { data: AssignmentPublic } | { error: string; final?: true }

/** Without a class or names nobody can sign in. A closed assignment still shows its results. */
function usable(data: AssignmentPublic, quizzId: string): Loaded {
  if (data.quizzId !== quizzId) return { error: "errors:assignment.quizMismatch", final: true }
  if (data.state === "unavailable") return { error: "errors:assignments.unavailable" }
  return data.roster.length > 0 ? { data } : { error: "errors:assignments.emptyRoster" }
}

function loadError(error: unknown): Loaded {
  const code = error instanceof AssignmentApiError ? error.body.error : null
  if (code === "not_found") return { error: "errors:assignments.not_found", final: true }
  return { error: code === "rate_limited" ? "errors:assignments.rate_limited" : "errors:assignment.networkLoad" }
}

const AssignmentPage = () => {
  const { id, assignmentId } = useParams({ from: "/quizz/$id/assignment/$assignmentId" })
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [loggedOut, setLoggedOut] = useState(false)
  const [reviewing, setReviewing] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const requestRef = useRef(0)
  const viewRef = useRef<HTMLDivElement>(null)
  const enteredRef = useRef(false)
  const {
    assignment, phase, error, questions, currentIndex, answers, lastResult, submitError, scoreSent, autoAdvance,
    loginAssignment, openAttempt, refreshAssignment, submitAttempt, logoutAssignment, nextQuestion, toggleAutoAdvance,
  } = useSoloStore()

  const load = useCallback(async () => {
    const request = ++requestRef.current
    setLoaded(null)
    let next: Loaded
    try {
      next = usable(await assignmentApi.get(assignmentId), id)
    } catch (failure) {
      next = loadError(failure)
    }
    if (requestRef.current === request) setLoaded(next)
  }, [id, assignmentId])

  useEffect(() => {
    setLoggedOut(false)
    setReviewing(false)
    void load()
    return () => {
      requestRef.current += 1
      logoutAssignment()
    }
  }, [load, logoutAssignment])

  // Going back from another site can bring this page back as it was left.
  useEffect(() => {
    const reloadIfRestored = ({ persisted }: PageTransitionEvent) => {
      if (persisted) window.location.reload()
    }
    window.addEventListener("pagehide", logoutAssignment)
    window.addEventListener("pageshow", reloadIfRestored)
    return () => {
      window.removeEventListener("pagehide", logoutAssignment)
      window.removeEventListener("pageshow", reloadIfRestored)
    }
  }, [logoutAssignment])

  // The last question, or a login after it, leads straight to handing in.
  useEffect(() => {
    if (phase === "finished") void submitAttempt()
  }, [phase, submitAttempt])

  // A new app version waits for the attempt and for its result.
  const attemptOnShow = assignment !== null && (phase !== "idle" || assignment.open !== null)
  useEffect(() => {
    holdReloadForAttempt(attemptOnShow)
    return () => holdReloadForAttempt(false)
  }, [attemptOnShow])

  const view = loggedOut ? "loggedOut"
    : !loaded ? "loading"
    : "error" in loaded ? "problem"
    : !assignment ? "login"
    : reviewing && assignment.review ? "review"
    : phase === "idle" ? "overview"
    : phase === "finished" ? (scoreSent ? "result" : submitError ? "unsent" : "loading")
    : error ? "interrupted" : "questions"

  const scene = view === "login" ? "start"
    : view === "review" ? "reveal"
    : view === "result" ? "podium"
    : view === "questions" ? sceneFromStatus(phase)
    : "work"
  useScene(scene, "phone")

  useEffect(() => {
    if (view !== "overview" && view !== "result") return
    const recheck = () => {
      if (document.visibilityState === "visible") void refreshAssignment({ quiet: true })
    }
    document.addEventListener("visibilitychange", recheck)
    return () => document.removeEventListener("visibilitychange", recheck)
  }, [view, refreshAssignment])

  // The pressed button goes with its view. Keyboard and screen reader continue
  // at the new heading or message, but nothing takes the focus on arrival.
  useEffect(() => {
    if (view === "loading") return
    const target = enteredRef.current
      ? viewRef.current?.querySelector<HTMLElement>("h1, h2, [role=alert], [role=status]")
      : null
    enteredRef.current = true
    if (!target) return
    target.tabIndex = -1
    target.focus({ preventScroll: true })
  }, [view])

  const logout = () => {
    logoutAssignment()
    setReviewing(false)
    setLoggedOut(true)
  }

  // The teacher may have opened the assignment again since the sign-in.
  const showReview = async () => {
    const current = await refreshAssignment()
    if (current && useSoloStore.getState().assignment?.review) setReviewing(true)
  }

  const renderView = () => {
    if (loggedOut) {
      return (
        <SoloMessageCard role="status" message={t("game:assignments.loggedOut")}>
          {/* Fresh names: the next child may have joined the class meanwhile. */}
          <Button size="lg" variant="stage" onClick={() => { setLoggedOut(false); void load() }}>
            {t("game:assignments.login")}
          </Button>
        </SoloMessageCard>
      )
    }

    if (!loaded) return <LoadingScreen text={t("common:connecting")} />

    if ("error" in loaded) {
      return (
        <SoloMessageCard message={t(loaded.error)}>
          {!loaded.final && (
            <Button size="lg" onClick={() => void load()}>{t("common:offlinePage.retry")}</Button>
          )}
          <Button size="lg" variant="stage" onClick={() => void navigate({ to: "/" })}>{t("common:home")}</Button>
        </SoloMessageCard>
      )
    }

    const { data } = loaded
    if (!assignment) {
      return (
        <AssignmentLogin
          assignment={data}
          notice={error}
          onLogin={(studentId, pin) => loginAssignment(assignmentId, id, studentId, pin)}
        />
      )
    }

    if (reviewing && assignment.review) {
      return <AssignmentReview review={assignment.review} onBack={() => setReviewing(false)} />
    }

    const pageProps = {
      session: assignment, error, onOpen: openAttempt, onReview: showReview, onLogout: logout,
    }
    if (phase === "idle") {
      return <AssignmentOverview {...pageProps} quizSubject={data.quizSubject} questionCount={data.questionCount} />
    }

    if (phase === "finished") {
      if (scoreSent) return <AssignmentResult {...pageProps} />
      if (!submitError) return <LoadingScreen text={t("game:assignments.submitting")} />
      return (
        <SoloMessageCard message={t("errors:assignments.notSubmitted")}>
          <p className="mb-4 text-base text-field-ink">{t("errors:assignments.submitConnection")}</p>
          <Button size="lg" onClick={() => void submitAttempt()}>{t("game:assignments.retrySending")}</Button>
          <Button size="lg" variant="stage" onClick={logout}>{t("game:assignments.logout")}</Button>
        </SoloMessageCard>
      )
    }

    // The deadline came during the attempt.
    if (error) {
      const nothingCounts = error === "errors:assignments.assignment_closed" && answers.length === 0
      return (
        <SoloMessageCard message={t(nothingCounts ? "game:assignments.pastDeadline" : error)}>
          <Button
            size="lg"
            disabled={refreshing}
            aria-busy={refreshing}
            onClick={() => {
              setRefreshing(true)
              void refreshAssignment().finally(() => setRefreshing(false))
            }}
          >
            {t("game:assignments.overview")}
          </Button>
        </SoloMessageCard>
      )
    }

    const currentQuestion = questions.at(currentIndex)
    if (!currentQuestion) return null

    const { question, media, cooldown } = currentQuestion
    const { deadline } = assignment
    const dueSoon = deadline !== null && deadline - Date.now() <= DEADLINE_NOTICE_MS

    return (
      <>
        <SoloShell
          questionCurrent={currentIndex + 1}
          questionTotal={questions.length}
          phaseKey={`${currentIndex}-${phase === "question" ? "question" : "answers"}`}
          variant="assignment"
          reserveToastSpace={phase !== "question"}
          headerAction={
            <div className="flex min-w-0 items-center gap-2 text-field-ink">
              <p className="min-w-0 truncate text-sm font-semibold">{assignment.student.displayName}</p>
              {dueSoon && (
                // On phones in the lower padding of the bar, above the result toast: no width is left beside the name.
                <p className="absolute right-4 bottom-0 text-xs leading-4 sm:static sm:shrink-0 sm:text-sm">
                  {t("game:assignments.dueAt", {
                    time: new Date(deadline).toLocaleTimeString(i18n.resolvedLanguage ?? i18n.language, {
                      hour: "2-digit", minute: "2-digit",
                    }),
                  })}
                </p>
              )}
              <AlertDialog
                trigger={<Button size="sm" variant="stage" className="shrink-0">{t("game:assignments.logout")}</Button>}
                title={t("game:assignments.confirmLogout")}
                description={t("game:assignments.confirmLogoutHint")}
                confirmLabel={t("game:assignments.logout")}
                cancelLabel={t("game:assignments.keepPlaying")}
                confirmVariant="primary"
                onConfirm={logout}
                gameTheme
              />
            </div>
          }
          footerAction={
            <SoloFooterControls
              visible={phase === "result"}
              autoAdvance={autoAdvance}
              toggleAutoAdvance={toggleAutoAdvance}
              nextQuestion={nextQuestion}
              // The button names the last step by what is open, not by the position.
              currentIndex={answers.length - 1}
              questions={questions}
              assignment
            />
          }
        >
          {phase === "question" ? (
            <div className="flex flex-1 flex-col">
              <Question data={{ question, media, cooldown }} />
              <SoloAutoAdvance cooldown={cooldown} />
            </div>
          ) : (
            <SoloAnswers key={currentIndex} quizzId={id} question={currentQuestion} />
          )}
          {phase === "result" && autoAdvance && <SoloResultAutoAdvance />}
        </SoloShell>

        <ScoreToast
          correct={lastResult?.correct ?? false}
          points={lastResult?.points ?? 0}
          visible={phase === "result" && lastResult !== null && !lastResult.poll}
        />
      </>
    )
  }

  return <div ref={viewRef} className="contents">{renderView()}</div>
}

export const Route = createFileRoute("/quizz/$id/assignment/$assignmentId")({
  component: AssignmentPage,
})
