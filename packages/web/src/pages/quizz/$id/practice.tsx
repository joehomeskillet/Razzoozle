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
import SoloMessageCard from "@razzoozle/web/features/game/components/solo/SoloMessageCard"
import NameScreen from "@razzoozle/web/features/game/components/solo/SoloNameScreen"
import { Board } from "@razzoozle/web/features/game/phone/Board"
import { PhoneSoloFrame } from "@razzoozle/web/features/game/phone/solo/PhoneSoloFrame"
import { PhoneSoloQuestion } from "@razzoozle/web/features/game/phone/solo/PhoneSoloQuestion"
import { useSoloStore } from "@razzoozle/web/features/game/stores/solo"
import { sceneFromStatus, useScene } from "@razzoozle/web/features/theme/scene"

const PracticePage = () => {
  const { id } = useParams({ from: "/quizz/$id/practice" })
  const { t } = useTranslation()
  const navigate = useNavigate()
  const {
    phase,
    questions,
    currentIndex,
    subject,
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

  const replay = () => {
    finishedRef.current = false
    reset()
    load()
  }
  const goHome = () => void navigate({ to: "/" })
  const assignmentOpen = error === "errors:assignments.assignment_open"
  const interrupted = assignmentOpen && (phase === "answering" || phase === "finished")
  const showsError = error && !interrupted
  useScene(showsError ? "work" : phase === "name" ? "start" : sceneFromStatus(phase), "phone")
  if (showsError) {
    return (
      <SoloMessageCard
        message={t(error)}
        actions={[
          error === "errors:game.quizChanged"
            ? { children: t("game:phone.solo.restart"), onClick: replay }
            : { children: t(assignmentOpen ? "game:study.checkAgain" : "common:offlinePage.retry"), onClick: load },
          { children: t("common:home"), onClick: goHome },
        ]}
      />
    )
  }
  if (phase === "loading" || phase === "idle") return <LoadingScreen text={t("common:connecting")} />

  if (phase === "name") {
    return (
      <NameScreen
        subject={subject}
        hint={t("game:practice.banner")}
        onStart={(name) => {
          setPlayerName(name)
          startGame()
        }}
      />
    )
  }

  if (phase === "finished") {
    return (
      <PhoneSoloFrame>
        <Board
          tone="main"
          edge={56}
          testId="practice-finished"
          above={<h1 className="phone-word pb-4">{t("game:practice.finished")}</h1>}
          below={
            <>
              <p className="phone-text">{t("game:practice.notRanked")}</p>
              {assignmentOpen && <p role="alert" className="phone-text mt-3 font-bold">{t(error)}</p>}
              <div className="mt-auto flex flex-col gap-1 pt-4">
                <Button variant="stage" className="phone-button" onClick={replay}>
                  {t("game:phone.solo.replay")}
                </Button>
                <button type="button" className="min-h-11 font-semibold underline underline-offset-4" onClick={goHome}>
                  {t("common:home")}
                </button>
              </div>
            </>
          }
        />
      </PhoneSoloFrame>
    )
  }

  const question = questions[currentIndex]
  if (!question) return null

  return (
    <PhoneSoloFrame current={currentIndex + 1} total={questions.length} label="game:phone.solo.practiceHead">
      <PhoneSoloQuestion
        key={currentIndex}
        question={question}
        quizzId={id}
        notice={assignmentOpen ? (
          <>
            <p role="alert" className="min-w-0 flex-1 basis-40">{t(error)}</p>
            <Button className="phone-button" variant="stage" onClick={goHome}>{t("common:home")}</Button>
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
            onEnd={() => {
              // Unlike leaving the page, this is the end of the run.
              reset()
              goHome()
            }}
          />
        )}
      />
      {phase === "result" && autoAdvance && <SoloResultAutoAdvance />}
    </PhoneSoloFrame>
  )
}

export const Route = createFileRoute("/quizz/$id/practice")({
  component: PracticePage,
})
