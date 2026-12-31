/**
 * /quizz/:id/study — free-paced review with answers visible (no scoring).
 */
import { isUnscoredQuestionType } from "@razzoozle/common/constants"
import type { Question } from "@razzoozle/common/types/game"
import { sliderNearestTarget } from "@razzoozle/common/utils/slider"
import Button from "@razzoozle/web/components/Button"
import LoadingScreen from "@razzoozle/web/components/LoadingScreen"
import Markdown from "@razzoozle/web/components/Markdown"
import QuestionMedia from "@razzoozle/web/components/QuestionMedia"
import SoloMessageCard from "@razzoozle/web/features/game/components/solo/SoloMessageCard"
import { posLabel } from "@razzoozle/web/features/game/components/stage/AnswerRevealPanel"
import { Board } from "@razzoozle/web/features/game/phone/Board"
import { OrderList } from "@razzoozle/web/features/game/phone/states/solutions/OrderList"
import { PairList } from "@razzoozle/web/features/game/phone/states/solutions/PairList"
import { PinSolution } from "@razzoozle/web/features/game/phone/states/solutions/PinSolution"
import { SolutionBand } from "@razzoozle/web/features/game/phone/states/solutions/SolutionBand"
import { fillBlankSpace } from "@razzoozle/web/features/game/utils/fill-blank-spacing"
import { gameNumberFormat, gameValueFormat } from "@razzoozle/web/features/game/utils/score"
import { useScene } from "@razzoozle/web/features/theme/scene"
import { fetchWithAuth } from "@razzoozle/web/lib/api"
import { createFileRoute, useNavigate, useParams } from "@tanstack/react-router"
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

type StudyQuestion = Question & { explanation?: string }
type StudyError = "statusError" | "networkError" | "errors:assignments.assignment_open" | "game:study.gameLive" | "game:study.denied"
const STUDY_RECHECK_MS = 5_000
const STUDY_REQUEST_TIMEOUT_MS = 10_000

const StudyPage = () => {
  const { id } = useParams({ from: "/quizz/$id/study" })
  const navigate = useNavigate()
  const { t, i18n } = useTranslation()
  const [subject, setSubject] = useState("")
  const [questions, setQuestions] = useState<StudyQuestion[]>([])
  const [index, setIndex] = useState(0)
  const [error, setError] = useState<StudyError | null>(null)
  const [loading, setLoading] = useState(true)
  // A step the child asked for and did not get. The background check leaves it alone.
  const [failedStep, setFailedStep] = useState<{ error: StudyError; to: number } | null>(null)

  const requestRef = useRef<AbortController | null>(null)
  const nextIndexRef = useRef<number | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

  // `quiet` checks behind the page: only an answer of the server changes it.
  const load = useCallback(async function checkStudy(quiet = false, forNavigation = false) {
    if (requestRef.current) return
    const request = new AbortController()
    requestRef.current = request
    const timeout = setTimeout(() => request.abort(), STUDY_REQUEST_TIMEOUT_MS)
    if (!quiet) {
      setLoading(true)
      setError(null)
      setFailedStep(null)
    }
    let nextError: StudyError | null = null
    try {
      const res = await fetchWithAuth(`/api/quizz/${encodeURIComponent(id)}/study`, {
        cache: "no-store",
        signal: request.signal,
      })
      if (res.ok) {
        const data = (await res.json()) as {
          subject: string
          questions: StudyQuestion[]
        }
        if (requestRef.current !== request) return
        const loaded = data.questions ?? []
        setSubject(data.subject)
        setQuestions(loaded)
        const next = nextIndexRef.current
        setIndex((i) => Math.min(next ?? i, Math.max(0, loaded.length - 1)))
        if (next !== null) setFailedStep(null)
      } else {
        const reason = res.status === 403 ? await res.text() : ""
        nextError = reason === "assignment_open" ? "errors:assignments.assignment_open"
          : reason === "game_live" ? "game:study.gameLive"
          : res.status === 403 ? "game:study.denied"
          : "statusError"
      }
    } catch {
      nextError = "networkError"
    } finally {
      clearTimeout(timeout)
    }
    if (requestRef.current !== request) return
    requestRef.current = null
    // Any other failure of a silent check, such as a slow database, keeps the open page.
    const lock = nextError === "errors:assignments.assignment_open" || nextError === "game:study.gameLive"
    if (quiet && nextError && !lock && !forNavigation && nextIndexRef.current !== null) {
      void checkStudy(true, true)
      return
    }
    const destination = nextIndexRef.current
    if (lock) setFailedStep(null)
    else if (forNavigation && nextError && destination !== null) setFailedStep({ error: nextError, to: destination })
    // Keep the child's destination while the quiz is locked, without revealing it.
    if (!lock) nextIndexRef.current = null
    if (!quiet || !nextError || lock) setError(nextError)
    setLoading(false)
  }, [id])

  useEffect(() => {
    setIndex(0)
    void load()
    return () => {
      requestRef.current?.abort()
      requestRef.current = null
      nextIndexRef.current = null
    }
  }, [load])

  // A live game or an assignment can start while the page is open.
  useEffect(() => {
    if (loading) return
    const recheck = () => {
      if (document.visibilityState === "visible") void load(true)
    }
    document.addEventListener("visibilitychange", recheck)
    const interval = setInterval(recheck, STUDY_RECHECK_MS)
    return () => {
      clearInterval(interval)
      document.removeEventListener("visibilitychange", recheck)
    }
  }, [load, loading])

  useLayoutEffect(() => {
    for (const selector of [".phone-board-fields", ".phone-board-below"]) {
      const field = scrollRef.current?.querySelector<HTMLElement>(selector)
      if (field) field.scrollTop = 0
    }
  }, [index])

  const goTo = (next: number) => {
    if (next < 0 || next >= questions.length) return
    nextIndexRef.current = next
    void load(true, true)
  }

  useScene("work", "phone")
  if (loading) return <LoadingScreen text={t("common:connecting")} />
  const q = questions[index]
  const playSolo = () => void navigate({ to: "/quizz/$id/solo", params: { id } })
  const message = (error: StudyError) =>
    error === "statusError" || error === "networkError" ? t(`errors:game.${error}`) : t(error)
  if (error || !q) {
    const blocked = error && error !== "statusError" && error !== "networkError"
    const offerSolo = blocked && error !== "errors:assignments.assignment_open"
    return (
      <SoloMessageCard
        message={error ? message(error) : t("game:study.empty")}
        role={error ? "alert" : "status"}
        testId={error ? "study-error" : "study-empty"}
        actions={[
          error !== null && { children: t(blocked ? "game:study.checkAgain" : "common:offlinePage.retry"), onClick: () => void load() },
          { children: t(offerSolo ? "game:solo.play" : "common:home"), onClick: offerSolo ? playSolo : () => void navigate({ to: "/" }) },
        ]}
      />
    )
  }

  const unscored = isUnscoredQuestionType(q.type)
  const isLesson = q.type === "micro-lesson"
  const last = index === questions.length - 1
  const language = i18n.resolvedLanguage ?? i18n.language
  const format = gameNumberFormat(language)
  const choices = unscored ? [] : [...new Set(q.solutions)].flatMap((i) => {
    const text = q.answers?.[i]
    return text ? [{ index: i, text }] : []
  })
  const solution = (() => {
    if (unscored) return null
    switch (q.type) {
      case "matching": {
        const pairs = q.leftItems?.map<[string, string]>(({ label, options, correctIndex }) => [
          label, options[correctIndex],
        ])
        return pairs?.length && pairs.every(([, option]) => option)
          ? <PairList pairs={pairs} />
          : null
      }
      case "fill-blank": {
        const options = q.slots?.map((slot) => slot.options[slot.correctIndex])
        if (!options?.length || !options.every(Boolean)) return null
        // Older questions store the text around gaps without the adjoining spaces.
        const segments = q.segments?.some((segment) => segment.trim()) ? q.segments.map((segment, i) =>
          (i > 0 && !/^\s/.test(segment) ? fillBlankSpace(segment, "after") : "") + segment +
          (i < options.length && !/\s$/.test(segment) ? fillBlankSpace(segment, "before") : ""),
        ) : undefined
        const pairs = options.map((option, i) => [t("game:phone.steps.blankName", { n: i + 1 }), option] as const)
        return <PairList pairs={pairs} segments={segments} />
      }
      case "sequencing": {
        const items = q.correctOrder?.map((id) => q.items?.find((item) => item.id === id)?.label)
        return items?.length && items.every((item) => item !== undefined)
          ? <OrderList items={items} />
          : null
      }
      case "wortarten": {
        const tokenPos = q.tokens?.flatMap((token, i) => {
          if (q.disabledTokens?.includes(i) || q.solutions?.[i] == null) return []
          const pos = q.posSet?.[q.solutions[i]]
          return pos ? [[token, posLabel(pos, t)] as const] : []
        })
        return tokenPos?.length ? <PairList pairs={tokenPos} /> : null
      }
      case "drop-pin":
        return q.media?.url && q.hotspots?.length
          ? (
            <div className="mx-auto max-w-64 [@media(max-height:479px)]:max-w-56 [@media(min-height:700px)]:max-w-none">
              <PinSolution imageUrl={q.media.url} hotspots={q.hotspots} hotspotSpace={q.hotspotSpace} />
            </div>
          )
          : null
    }
    if (q.acceptedAnswers?.length) return <SolutionBand text={q.acceptedAnswers.join(" / ")} />
    if (q.correct != null) {
      // "exact" asks for the value the slider offers, as in the live reveal.
      const shown = q.precision === "exact" && q.min !== undefined && q.max !== undefined
        ? sliderNearestTarget(q.min, q.max, q.correct, q.step) ?? q.correct
        : q.correct
      const value = gameValueFormat(language)(shown)
      return <SolutionBand text={`${value} ${q.unit ?? ""}`.trimEnd()} />
    }
    if (q.chunks?.length) return <SolutionBand text={q.chunks.join(" ")} />
    return choices.length > 0 ? (
      <div className="-mx-5 -mt-5 divide-y-2 divide-ink [@media(min-height:700px)]:-mt-6.5">
        {choices.map(({ index, text }) => (
          <div key={index} data-testid={`study-answer-${index}`}>
            <SolutionBand text={text} index={index} />
          </div>
        ))}
      </div>
    ) : null
  })()

  return (
    <div
      ref={scrollRef}
      className="flex h-dvh touch-pan-y touch-pinch-zoom flex-col"
      data-testid="study-page"
    >
      <Board
        tone="empty"
        above={<>
          <div className="mb-auto space-y-3 [@media(max-height:479px)]:space-y-1">
            <header className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-base font-semibold" aria-live="polite">
                {t("game:phone.study.head", { current: format(index + 1), total: format(questions.length) })}
              </p>
              <Button variant="stage" onClick={playSolo}>{t("game:solo.play")}</Button>
            </header>
            {subject && <h1 className="text-base wrap-anywhere"><Markdown>{subject}</Markdown></h1>}
            <h2 className="phone-question wrap-anywhere" data-testid="study-question">
              <Markdown>{q.question}</Markdown>
            </h2>
            {q.type === "wortarten" && q.sentence && (
              <p className="phone-text"><Markdown>{q.sentence}</Markdown></p>
            )}
            {q.media?.url && !(q.type === "drop-pin" && solution) && <QuestionMedia media={q.media} />}
          </div>
          {(solution || (unscored && !isLesson)) && (
            <p id="study-solution-label" className="phone-text mb-4 [@media(max-height:479px)]:mb-1">
              {unscored ? t("game:phone.study.noVerdict")
                : t(choices.length > 1 ? "game:phone.result.solutions" : "game:phone.result.solution")}
            </p>
          )}
        </>}
        below={<>
          {solution && <div data-testid="study-correct" role="group" aria-labelledby="study-solution-label">{solution}</div>}
          {isLesson && q.answers?.map((section, index) => (
            <p key={index} className="phone-text mb-3 whitespace-pre-line wrap-anywhere"><Markdown>{section}</Markdown></p>
          ))}
          {q.explanation?.trim() && (
            <p className="phone-text mt-3 wrap-anywhere"><Markdown>{q.explanation}</Markdown></p>
          )}
        </>}
        bar={
          <div className="w-full space-y-2">
          {failedStep && (
            <div className="flex flex-wrap items-center gap-2">
              <p role="alert" className="min-w-0 flex-1 basis-40">{message(failedStep.error)}</p>
              <Button className="phone-button" variant="stage" onClick={() => goTo(failedStep.to)}>{t("common:offlinePage.retry")}</Button>
            </div>
          )}
            <div className="flex w-full gap-2">
              <Button
                variant="stage"
                aria-disabled={index === 0}
                className="phone-button min-w-0 flex-1 aria-disabled:bg-surface-3 aria-disabled:text-ink-muted"
                onClick={() => goTo(index - 1)}
                data-testid="study-prev"
              >
                {t("game:study.prev")}
              </Button>
              <Button
                className="phone-button min-w-0 flex-1"
                onClick={last ? playSolo : () => goTo(index + 1)}
                data-testid="study-next"
              >
                {t(last ? "game:phone.study.done" : "game:study.next")}
              </Button>
            </div>
          </div>
        }
      />
    </div>
  )
}

export const Route = createFileRoute("/quizz/$id/study")({
  component: StudyPage,
})
