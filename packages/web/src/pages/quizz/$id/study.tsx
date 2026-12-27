/**
 * /quizz/:id/study — free-paced review with answers visible (no scoring).
 */
import { isUnscoredQuestionType } from "@razzoozle/common/constants"
import type { Question } from "@razzoozle/common/types/game"
import Button from "@razzoozle/web/components/Button"
import LoadingScreen from "@razzoozle/web/components/LoadingScreen"
import Markdown from "@razzoozle/web/components/Markdown"
import QuestionMedia from "@razzoozle/web/components/QuestionMedia"
import { DropPinDisplay } from "@razzoozle/web/features/game/components/displays/DropPinDisplay"
import { FillBlankDisplay } from "@razzoozle/web/features/game/components/displays/FillBlankDisplay"
import { MatchingDisplay } from "@razzoozle/web/features/game/components/displays/MatchingDisplay"
import { SequencingDisplay } from "@razzoozle/web/features/game/components/displays/SequencingDisplay"
import SoloMessageCard from "@razzoozle/web/features/game/components/solo/SoloMessageCard"
import { AnswerRevealPanel } from "@razzoozle/web/features/game/components/stage/AnswerRevealPanel"
import { fillBlankSpace } from "@razzoozle/web/features/game/utils/fill-blank-spacing"
import { fetchWithAuth } from "@razzoozle/web/lib/api"
import { createFileRoute, useNavigate, useParams } from "@tanstack/react-router"
import { Check } from "lucide-react"
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react"
import { useTranslation } from "react-i18next"

type StudyQuestion = Question & { explanation?: string }
type StudyError = "statusError" | "networkError" | "errors:assignments.assignment_open" | "game:study.gameLive" | "game:study.denied"
const STUDY_RECHECK_MS = 5_000
const STUDY_REQUEST_TIMEOUT_MS = 10_000

const StudyPage = () => {
  const { id } = useParams({ from: "/quizz/$id/study" })
  const navigate = useNavigate()
  const { t } = useTranslation()
  const [subject, setSubject] = useState("")
  const [questions, setQuestions] = useState<StudyQuestion[]>([])
  const [index, setIndex] = useState(0)
  const [error, setError] = useState<StudyError | null>(null)
  const [loading, setLoading] = useState(true)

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
    if (scrollRef.current) scrollRef.current.scrollTop = 0
  }, [index])

  const goTo = (next: number) => {
    if (next < 0 || next >= questions.length) return
    nextIndexRef.current = next
    void load(true, true)
  }

  if (loading) return <LoadingScreen text={t("common:connecting")} />
  const q = questions[index]
  const playSolo = () => void navigate({ to: "/quizz/$id/solo", params: { id } })
  if (error || !q) {
    const blocked = error && error !== "statusError" && error !== "networkError"
    const offerSolo = blocked && error !== "errors:assignments.assignment_open"
    return (
      <SoloMessageCard
        message={blocked ? t(error) : error ? t(`errors:game.${error}`) : t("game:study.empty")}
        role={error ? "alert" : "status"}
        testId={error ? "study-error" : "study-empty"}
      >
        {error && (
          <Button size="lg" onClick={() => void load()}>
            {t(blocked ? "game:study.checkAgain" : "common:offlinePage.retry")}
          </Button>
        )}
        <Button size="lg" variant="stage" onClick={offerSolo ? playSolo : () => void navigate({ to: "/" })}>
          {t(offerSolo ? "game:solo.play" : "common:home")}
        </Button>
      </SoloMessageCard>
    )
  }

  const unscored = isUnscoredQuestionType(q.type)
  const solution = (() => {
    if (unscored) return null
    switch (q.type) {
      case "matching": {
        const pairs = q.leftItems?.map<[string, string]>(({ label, options, correctIndex }) => [
          label, options[correctIndex],
        ])
        return pairs?.length && pairs.every(([, option]) => option)
          ? <MatchingDisplay correctMatchPairs={pairs} />
          : null
      }
      case "fill-blank": {
        const options = q.slots?.map((slot) => slot.options[slot.correctIndex])
        if (!options?.length || !options.every(Boolean)) return null
        if (!q.segments?.some((segment) => segment.trim())) return <FillBlankDisplay correctOptions={options} />
        return (
          <div className="rounded-lg bg-state-correct-soft p-3">
            <p className="text-sm font-semibold">{t("game:study.correctAnswer")}</p>
            <p className="mt-1 text-lg leading-relaxed">
              {options.map((option, i) => (
                <Fragment key={i}>
                  {q.segments?.[i]}
                  {fillBlankSpace(q.segments?.[i], "before")}
                  <strong className="rounded-lg bg-state-correct box-decoration-clone px-1.5 py-0.5 text-state-correct-text">
                    {option}
                  </strong>
                  {fillBlankSpace(q.segments?.[i + 1], "after")}
                </Fragment>
              ))}
              {q.segments[options.length]}
            </p>
          </div>
        )
      }
      case "sequencing":
        return q.correctOrder?.length && q.items?.length
          ? <SequencingDisplay correctOrder={q.correctOrder} items={q.items} />
          : null
      case "wortarten": {
        const tokenPos = q.tokens?.flatMap((token, i) => {
          if (q.disabledTokens?.includes(i) || q.solutions?.[i] == null) return []
          const pos = q.posSet?.[q.solutions[i]]
          return pos ? [{ token, pos }] : []
        })
        return tokenPos?.length ? <AnswerRevealPanel variant="tokenPos" tokenPos={tokenPos} /> : null
      }
      case "drop-pin":
        return q.media?.url && q.hotspots?.length
          ? <DropPinDisplay dropPin={{ imageUrl: q.media.url, hotspots: q.hotspots, hotspotSpace: q.hotspotSpace }} />
          : null
    }
    if (q.acceptedAnswers?.length) return q.acceptedAnswers.join(" / ")
    if (q.correct != null) return q.unit ? `${q.correct} ${q.unit}` : String(q.correct)
    if (q.chunks?.length) return q.chunks.join(" ")
    const answers = q.solutions?.flatMap((i) => q.answers?.[i] || [])
    // Formatted one by one: joined first, signs of two answers could pair up.
    return answers?.length
      ? answers.map((answer, i) => <Fragment key={i}>{i > 0 && ", "}<Markdown>{answer}</Markdown></Fragment>)
      : null
  })()

  return (
    <div
      ref={scrollRef}
      className="mx-auto flex h-dvh max-w-2xl touch-pan-y touch-pinch-zoom flex-col gap-4 overflow-y-auto p-4 wrap-anywhere *:shrink-0"
      style={{ "--game-fg": "var(--color-field-ink)", color: "var(--game-fg)" } as CSSProperties}
      data-testid="study-page"
    >
      <header className="flex items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium opacity-70">
            {t("game:study.badge", { defaultValue: "Study" })}
          </p>
          <h1 className="max-w-full text-lg font-bold wrap-anywhere hyphens-auto">{subject}</h1>
        </div>
        <Button variant="stage" className="shrink-0" onClick={playSolo}>{t("game:solo.play")}</Button>
      </header>

      <p className="text-sm tabular-nums opacity-70" aria-live="polite" data-testid="study-progress">
        {t("game:study.progress", {
          defaultValue: "Question {{n}} of {{total}}",
          n: index + 1,
          total: questions.length,
        })}
      </p>

      <section className="flex flex-col gap-4 rounded-theme border border-hairline bg-surface p-4 shadow-flat">
        <h2 className="text-xl font-semibold" data-testid="study-question">
          <Markdown>{q.question}</Markdown>
        </h2>
        {q.type === "wortarten" && q.sentence && (
          <p className="text-lg"><Markdown>{q.sentence}</Markdown></p>
        )}
        {q.media?.url && !(q.type === "drop-pin" && solution) && (
          <QuestionMedia media={q.media} />
        )}
        {!!q.answers?.length && (
          <div className="flex flex-col gap-2">
            {(q.type === "word-cloud" || q.type === "brainstorm") && (
              <p className="text-sm font-semibold">{t("game:examples")}</p>
            )}
            <ul className="flex flex-col gap-2">
              {q.answers.map((a, i) => {
                const ok = !unscored && q.solutions?.includes(i)
                return (
                  <li
                    key={i}
                    className={`flex items-center gap-2 rounded-lg border border-hairline px-3 py-2 ${ok ? "bg-state-correct-soft" : ""}`}
                    data-testid={`study-answer-${i}`}
                  >
                    {ok && (
                      <>
                        <Check className="size-5 shrink-0" aria-hidden />
                        <span className="sr-only">{t("game:study.correctAnswer")}</span>
                      </>
                    )}
                    <Markdown>{a}</Markdown>
                  </li>
                )
              })}
            </ul>
          </div>
        )}
        {solution && (
          <div data-testid="study-correct">
            {typeof solution === "string" || Array.isArray(solution) ? (
              <div className="rounded-lg bg-state-correct-soft p-3 text-sm">
                <p className="font-semibold">{t("game:study.correctAnswer")}</p>
                <p>{solution}</p>
              </div>
            ) : solution}
          </div>
        )}
        {q.explanation?.trim() && <p className="text-sm text-ink-medium">{q.explanation}</p>}
      </section>

      <footer className="mt-auto flex gap-2">
        <Button
          variant="stage"
          aria-disabled={index <= 0}
          className="min-h-12 flex-1 aria-disabled:opacity-60"
          onClick={() => goTo(index - 1)}
          data-testid="study-prev"
        >
          {t("game:study.prev", { defaultValue: "Previous" })}
        </Button>
        <Button
          aria-disabled={index >= questions.length - 1}
          className="min-h-12 flex-1 aria-disabled:opacity-60"
          onClick={() => goTo(index + 1)}
          data-testid="study-next"
        >
          {t("game:study.next", { defaultValue: "Next" })}
        </Button>
      </footer>
    </div>
  )
}

export const Route = createFileRoute("/quizz/$id/study")({
  component: StudyPage,
})
