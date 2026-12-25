/**
 * /quizz/:id/practice — Solo UX; score POSTs to practice-score (not ranked).
 */
import { createFileRoute, useNavigate, useParams } from "@tanstack/react-router"
import { useEffect, useRef } from "react"
import { useTranslation } from "react-i18next"
import Button from "@razzoozle/web/components/Button"
import Loader from "@razzoozle/web/components/Loader"
import SoloAnswers from "@razzoozle/web/features/game/components/states/SoloAnswers"
import SoloShell from "@razzoozle/web/features/game/components/solo/SoloShell"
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
    lastResult,
    error,
    loadQuiz,
    setPlayerName,
    startGame,
    nextQuestion,
    finishPractice,
    reset,
  } = useSoloStore()
  const finishedRef = useRef(false)

  useEffect(() => {
    void loadQuiz(id, undefined, "practice")
    return () => reset()
    // oxlint-disable-next-line
  }, [id])

  useEffect(() => {
    if (phase === "finished" && !finishedRef.current) {
      finishedRef.current = true
      void finishPractice(id)
    }
  }, [phase, id, finishPractice])

  if (phase === "loading" || phase === "idle") return <Loader className="mx-auto h-20" />
  if (error) {
    return <div className="p-6 text-center text-red-600">{error}</div>
  }

  return (
    <SoloShell
      variant="solo"
      playerName={playerName || "—"}
      totalPoints={totalPoints}
      phaseKey={currentIndex}
      questionCurrent={currentIndex + 1}
      questionTotal={questions.length}
    >
      <div
        className="bg-amber-50 px-3 py-2 text-center text-sm text-amber-900"
        data-testid="practice-banner"
      >
        {t("game:practice.banner", {
          defaultValue: "Practice run — your score will not be ranked",
        })}
      </div>
      {phase === "name" && (
        <NameScreen
          subject={subject}
          onStart={(name) => {
            setPlayerName(name)
            startGame()
          }}
        />
      )}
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
          <Button
            type="button"
            variant="primary"
            size="lg"
            className="rounded-xl"
            onClick={() => {
              finishedRef.current = false
              reset()
              void loadQuiz(id, undefined, "practice")
            }}
          >
            {t("game:solo.replay")}
          </Button>
          <Button
            type="button"
            variant="stage"
            className="text-sm duration-150"
            onClick={() => void navigate({ to: "/" as never })}
          >
            {t("common:back", { defaultValue: "Home" })}
          </Button>
        </div>
      )}
      {phase === "result" && lastResult && (
        <Button
          type="button"
          variant="stage"
          size="lg"
          className="mx-auto my-4 rounded-xl duration-150"
          onClick={nextQuestion}
        >
          {currentIndex >= questions.length - 1
            ? t("game:solo.finish")
            : t("game:solo.next")}
        </Button>
      )}
    </SoloShell>
  )
}

export const Route = createFileRoute("/quizz/$id/practice")({
  component: PracticePage,
})
