/**
 * /quizz/:id/study — free-paced review with answers visible (no scoring).
 */
import { isUnscoredQuestionType } from "@razzoozle/common/constants"
import type { Question } from "@razzoozle/common/types/game"
import Button from "@razzoozle/web/components/Button"
import Loader from "@razzoozle/web/components/Loader"
import Markdown from "@razzoozle/web/components/Markdown"
import QuestionMedia from "@razzoozle/web/components/QuestionMedia"
import { DropPinDisplay } from "@razzoozle/web/features/game/components/displays/DropPinDisplay"
import { FillBlankDisplay } from "@razzoozle/web/features/game/components/displays/FillBlankDisplay"
import { MatchingDisplay } from "@razzoozle/web/features/game/components/displays/MatchingDisplay"
import { SequencingDisplay } from "@razzoozle/web/features/game/components/displays/SequencingDisplay"
import SoloMessageCard from "@razzoozle/web/features/game/components/solo/SoloMessageCard"
import { AnswerRevealPanel } from "@razzoozle/web/features/game/components/stage/AnswerRevealPanel"
import { fetchWithAuth } from "@razzoozle/web/lib/api"
import { createFileRoute, useNavigate, useParams } from "@tanstack/react-router"
import { Check } from "lucide-react"
import { Fragment, useCallback, useEffect, useRef, useState, type CSSProperties } from "react"
import { useTranslation } from "react-i18next"

type StudyQuestion = Question & { explanation?: string }
type StudyError = "statusError" | "networkError" | "game:study.assignmentOpen" | "game:study.gameLive" | "game:study.denied"

// Teachers type the parts around a blank without edge spaces. A space goes in,
// except where a bracket, quote or punctuation mark belongs to the word.
const OPENS_WORD = /(?:[([{'’„]|(?:^|\s)["“«‘])$/
const CLOSES_WORD = /^(?:[.,;:!?…)\]}、。，！？；：'’»]|["“”](?!\p{L}))/u

const StudyPage = () => {
  const { id } = useParams({ from: "/quizz/$id/study" })
  const navigate = useNavigate()
  const { t } = useTranslation()
  const [subject, setSubject] = useState("")
  const [questions, setQuestions] = useState<StudyQuestion[]>([])
  const [index, setIndex] = useState(0)
  const [error, setError] = useState<StudyError | null>(null)
  const [loading, setLoading] = useState(true)

  const requestRef = useRef(0)

  // `quiet` checks behind the page: only an answer of the server changes it.
  const load = useCallback(async (quiet = false) => {
    const request = ++requestRef.current
    if (!quiet) {
      setLoading(true)
      setError(null)
    }
    let nextError: StudyError | null = null
    try {
      const res = await fetchWithAuth(`/api/quizz/${encodeURIComponent(id)}/study`, { cache: "no-store" })
      if (res.ok) {
        const data = (await res.json()) as {
          subject: string
          questions: StudyQuestion[]
        }
        if (requestRef.current !== request) return
        const loaded = data.questions ?? []
        setSubject(data.subject)
        setQuestions(loaded)
        setIndex((i) => Math.min(i, Math.max(0, loaded.length - 1)))
      } else {
        const reason = res.status === 403 ? await res.text() : ""
        nextError = reason === "assignment_open" ? "game:study.assignmentOpen"
          : reason === "game_live" ? "game:study.gameLive"
          : res.status === 403 ? "game:study.denied"
          : "statusError"
      }
    } catch {
      nextError = "networkError"
    }
    if (requestRef.current !== request) return
    if (!quiet || (nextError !== "statusError" && nextError !== "networkError")) setError(nextError)
    setLoading(false)
  }, [id])

  useEffect(() => {
    setIndex(0)
    void load()
    return () => {
      requestRef.current += 1
    }
  }, [load])

  // A live game or an assignment can start while the page is open.
  useEffect(() => {
    if (loading) return
    const recheck = () => {
      if (document.visibilityState === "visible") void load(true)
    }
    document.addEventListener("visibilitychange", recheck)
    return () => document.removeEventListener("visibilitychange", recheck)
  }, [load, loading])

  const goTo = (next: number) => {
    setIndex(next)
    void load(true)
  }

  if (loading) return <Loader className="mx-auto h-20" />
  const q = questions[index]
  const playSolo = () => void navigate({ to: "/quizz/$id/solo", params: { id } })
  if (error || !q) {
    const blocked = error && error !== "statusError" && error !== "networkError"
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
        <Button size="lg" variant="stage" onClick={blocked ? playSolo : () => void navigate({ to: "/" })}>
          {t(blocked ? "game:solo.play" : "common:home")}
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
                  {OPENS_WORD.test(q.segments?.[i] ?? "") ? "" : " "}
                  <strong className="rounded-md bg-state-correct box-decoration-clone px-1.5 py-0.5 text-state-correct-text">
                    {option}
                  </strong>
                  {CLOSES_WORD.test(q.segments?.[i + 1] ?? "") ? "" : " "}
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

      <p className="text-sm opacity-70" data-testid="study-progress">
        {t("game:study.progress", {
          defaultValue: "Question {{n}} of {{total}}",
          n: index + 1,
          total: questions.length,
        })}
      </p>

      <section className="rounded-[var(--radius-theme)] border border-hairline bg-surface p-4 shadow-[var(--shadow-flat)]">
        <h2 className="text-xl font-semibold" data-testid="study-question">
          <Markdown>{q.question}</Markdown>
        </h2>
        {q.type === "wortarten" && q.sentence && (
          <p className="mt-2 text-lg"><Markdown>{q.sentence}</Markdown></p>
        )}
        {q.media?.url && !(q.type === "drop-pin" && solution) && (
          <div className="mt-3">
            <QuestionMedia media={q.media} />
          </div>
        )}
        {(q.type === "word-cloud" || q.type === "brainstorm") && !!q.answers?.length && (
          <p className="mt-4 -mb-2 text-sm font-semibold">{t("game:examples")}</p>
        )}
        {q.answers && (
          <ul className="mt-4 flex flex-col gap-2">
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
        )}
        {solution && (
          <div className="mt-4" data-testid="study-correct">
            {typeof solution === "string" || Array.isArray(solution) ? (
              <div className="rounded-lg bg-state-correct-soft p-3 text-sm">
                <p className="font-semibold">{t("game:study.correctAnswer")}</p>
                <p>{solution}</p>
              </div>
            ) : solution}
          </div>
        )}
        {q.explanation?.trim() && <p className="mt-2 text-sm opacity-70">{q.explanation}</p>}
      </section>

      <footer className="mt-auto flex gap-2">
        <Button
          variant="stage"
          disabled={index <= 0}
          className="min-h-12 flex-1"
          onClick={() => goTo(index - 1)}
          data-testid="study-prev"
        >
          {t("game:study.prev", { defaultValue: "Previous" })}
        </Button>
        <Button
          disabled={index >= questions.length - 1}
          className="min-h-12 flex-1"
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

export default StudyPage
