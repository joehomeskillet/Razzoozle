/**
 * /quizz/:id/practice — Solo UX; score POSTs to practice-score (not ranked).
 */
import { createFileRoute, useNavigate, useParams } from "@tanstack/react-router"
import { useEffect, useRef } from "react"
import { useTranslation } from "react-i18next"
import Button from "@razzoozle/web/components/Button"
import LoadingScreen from "@razzoozle/web/components/LoadingScreen"
import { SoloResultAutoAdvance } from "@razzoozle/web/features/game/components/solo/SoloAutoAdvance"
import SoloFooterControls from "@razzoozle/web/features/game/components/solo/SoloFooterControls"
import SoloAnswers from "@razzoozle/web/features/game/components/states/SoloAnswers"
import SoloShell from "@razzoozle/web/features/game/components/solo/SoloShell"
import SoloMessageCard from "@razzoozle/web/features/game/components/solo/SoloMessageCard"
import NameScreen from "@razzoozle/web/features/game/components/solo/SoloNameScreen"
import { useSoloStore } from "@razzoozle/web/features/game/stores/solo"

const PracticePage = () => {
  const { id } = useParams({ from: "/quizz/$id/practice" })
  const { t } = useTranslation()
  const navigate = useNavigate()
  const {
    phase,
    questions,
    currentIndex,
    subject,
    playerName,
    totalPoints,
    autoAdvance,
    toggleAutoAdvance,
    error,
    loadQuiz,
    setPlayerName,
    startGame,
    nextQuestion,
    finishPractice,
    reset,
  } = useSoloStore()
  const finishedRef = useRef(false)

  const load = () => void loadQuiz(id, undefined, "practice")

  useEffect(() => {
    load()
    // Back and forth inside the app continues the run, like a reload.
    return () => reset({ keepProgress: true })
    // oxlint-disable-next-line
  }, [id])

  useEffect(() => {
    if (phase === "finished" && !finishedRef.current) {
      finishedRef.current = true
      void finishPractice(id)
    }
  }, [phase, id, finishPractice])

  const goHome = () => void navigate({ to: "/" })
  if (error) {
    return (
      <SoloMessageCard message={t(error)}>
        <Button size="lg" onClick={load}>{t("common:offlinePage.retry")}</Button>
        <Button size="lg" variant="stage" onClick={goHome}>{t("common:home")}</Button>
      </SoloMessageCard>
    )
  }
  if (phase === "loading" || phase === "idle") return <LoadingScreen text={t("common:connecting")} />

  const banner = t("game:practice.banner")
  if (phase === "name") {
    return (
      <NameScreen
        subject={subject}
        hint={banner}
        onStart={(name) => {
          setPlayerName(name)
          startGame()
        }}
      />
    )
  }

  return (
    <SoloShell
      variant="solo"
      playerName={playerName || "—"}
      totalPoints={totalPoints}
      phaseKey={currentIndex}
      questionCurrent={currentIndex + 1}
      questionTotal={questions.length}
      footerAction={phase !== "finished" && (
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
      <div
        className="shrink-0 bg-status-pending-bg px-3 py-2 text-center text-sm text-status-pending-text"
        data-testid="practice-banner"
      >
        {banner}
      </div>
      {(phase === "question" || phase === "answering" || phase === "result") &&
        questions[currentIndex] && (
          <SoloAnswers
            key={currentIndex}
            question={questions[currentIndex]!}
            quizzId={id}
          />
        )}
      {phase === "finished" && (
        <div
          className="flex flex-col items-center gap-4 p-6"
          data-testid="practice-finished"
        >
          <p className="text-lg font-semibold">
            {t("game:practice.finished", {
              defaultValue: "Practice complete",
            })}
          </p>
          <p data-testid="practice-score">
            {t("game:solo.yourScore")}: {totalPoints}
          </p>
          <p className="text-sm text-[color:var(--game-fg)]/70">
            {t("game:practice.notRanked", {
              defaultValue: "Not ranked — practice only",
            })}
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button
              size="lg"
              onClick={() => {
                finishedRef.current = false
                reset()
                load()
              }}
            >
              {t("game:solo.replay")}
            </Button>
            <Button size="lg" variant="stage" onClick={goHome}>{t("common:home")}</Button>
          </div>
        </div>
      )}
      {phase === "result" && autoAdvance && <SoloResultAutoAdvance />}
    </SoloShell>
  )
}

export const Route = createFileRoute("/quizz/$id/practice")({
  component: PracticePage,
})
