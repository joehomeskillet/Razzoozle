import type { Question, SoloCheckAnswerResponse } from "@razzoozle/common/types/game"
import { dropEmptyAnswers } from "@razzoozle/common/utils/dropEmptyAnswers"
import Button from "@razzoozle/web/components/Button"
import type { AnswerSubmitPayload } from "@razzoozle/web/features/game/components/answers/types"
import { useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { OPEN_LAYER } from "@razzoozle/web/features/quizz/components/QuizzEditorHeader"
import { adoptPendingEntry } from "@razzoozle/web/features/quizz/pendingEntry"
import { projectQuestionForSave } from "@razzoozle/web/features/quizz/questionTypeTransition"
import { fetchWithAuth } from "@razzoozle/web/lib/api"
import { useEffect, useEffectEvent, useMemo, useRef, useState, type JSX } from "react"
import { useTranslation } from "react-i18next"
import { PhonePreview } from "./PhonePreview"
import { canPreview, type PreviewPayload } from "./protocol"
import { StagePreview } from "./StagePreview"

const blank = (text?: string) => !text?.trim()

/** The question as saving would store it, also where it is not finished yet. */
const asSaved = (question: Question) => {
  const { id: _id, acceptedAnswers, ...rest } = dropEmptyAnswers(projectQuestionForSave(adoptPendingEntry(question).question)) as Question & { id?: string }
  // With small mistakes allowed, a single letter would match an empty entry.
  return acceptedAnswers ? { ...rest, acceptedAnswers: acceptedAnswers.filter(text => !blank(text)) } : rest
}

/** Asked before the check: the server compares places and would call an empty solution right. */
const lacksSolution = (question: Question) => {
  const { type, answers, solutions, correct, acceptedAnswers, chunks, items, slots, leftItems, tokens = [], disabledTokens, posSet, hotspots } = question
  switch (type) {
    case undefined:
    case "choice":
    case "boolean":
    case "multiple-select":
      return !solutions?.some(index => !blank(answers?.[index]))
    case "slider":
    case "mathematik":
      return typeof correct !== "number"
    case "type-answer":
      return !acceptedAnswers?.length
    case "sentence-builder":
      return !chunks?.length || chunks.some(blank)
    case "sequencing":
      return !items?.length || items.some(({ label }) => blank(label))
    case "fill-blank":
    case "matching": {
      const parts = type === "matching" ? leftItems : slots
      return !parts?.length || parts.some(({ options, correctIndex }) => blank(options[correctIndex]))
    }
    case "wortarten":
      return tokens.some((_, word) => !disabledTokens?.includes(word) && !posSet?.[solutions?.[word] ?? -1])
    case "drop-pin":
      return !hotspots?.length
    default:
      return false
  }
}

const post = async <T,>(path: string, body: object, signal: AbortSignal): Promise<T> => {
  const response = await fetchWithAuth(path, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal,
  })
  if (!response.ok) throw new Error(String(response.status))
  return response.json() as Promise<T>
}

/** The answer of a player in the form of a solo answer, which has no -1 for "not a number". */
const checkBody = (answer: AnswerSubmitPayload) =>
  "answerKeys" in answer ? { answerIds: answer.answerKeys }
    : "answerText" in answer ? { answerText: answer.answerText }
    : { answerId: answer.answerKey }

interface EditorPreviewProps {
  questions: readonly Question[]
  index: number
  onIndexChange: (index: number) => void
  onClose: () => void
  backLabel: string
}

/**
 * The open question on the projector and on a phone that can be played, as it stands in the
 * editor. Nothing is stored. The answer of the phone is checked here, with the sign-in of the
 * editor, because the frames have none.
 */
export function EditorPreview({ questions, index, onIndexChange, onClose, backLabel }: EditorPreviewProps): JSX.Element {
  const { t } = useTranslation()
  const { isConnected } = useSocket()
  const total = questions.length
  const open = questions[index]
  // Once per question: an entry that is taken over gets a new ID every time.
  const question = useMemo(() => JSON.stringify(asSaved(open)), [open])

  const [round, setRound] = useState({ index, question, run: 1 })
  const { run } = round
  if (round.index !== index || round.question !== question) setRound({ index, question, run: run + 1 })
  const [payload, setPayload] = useState<PreviewPayload | null>(null)
  const [given, setGiven] = useState<{ run: number; answer: AnswerSubmitPayload } | null>(null)
  const [checked, setChecked] = useState<{ run: number; verdict: SoloCheckAnswerResponse }>()
  const [problem, setProblem] = useState<{ run: number; text: string } | null>(null)

  // The frames get nothing until the question of this run is there, never the one before.
  const current = payload?.run === run ? payload : null
  // Both start over with the next run, and what is still on its way is dropped.
  const loading = isConnected && !current
  useEffect(() => {
    if (!loading) return
    const request = new AbortController()
    post<{ select: PreviewPayload["select"] }>("/api/quizz-preview", { question: JSON.parse(round.question) }, request.signal)
      .then(({ select }) => {
        if (request.signal.aborted) return
        setProblem(null)
        setPayload({ select, index: round.index, total, run: round.run, playable: true })
      })
      .catch(() => { if (!request.signal.aborted) setProblem({ run: round.run, text: "quizz:editor.loadError" }) })
    return () => request.abort()
  }, [loading, round, total])

  useEffect(() => {
    if (given?.run !== round.run) return
    const request = new AbortController()
    post<SoloCheckAnswerResponse>("/api/quizz-preview/check-answer", { question: JSON.parse(round.question), ...checkBody(given.answer) }, request.signal)
      .then(verdict => { if (!request.signal.aborted) setChecked({ run: given.run, verdict }) })
      .catch(() => { if (!request.signal.aborted) setProblem({ run: given.run, text: "errors:game.checkAnswerNetwork" }) })
    return () => request.abort()
  }, [given, round])

  const again = () => setRound({ ...round, run: run + 1 })
  const retry = () => {
    setProblem(null)
    // Once the question is there, only its answer has to go out again.
    if (current && given) setGiven({ ...given })
    else again()
  }
  const check = (run: number, answer: AnswerSubmitPayload) => {
    if (lacksSolution(JSON.parse(round.question) as Question)) setChecked({ run, verdict: { correct: false, points: 0 } })
    else setGiven({ run, answer })
  }

  const section = useRef<HTMLElement>(null)
  const back = useRef<HTMLButtonElement>(null)
  useEffect(() => { back.current?.focus() }, [])
  const leave = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.isComposing) return
    // A dialog above the preview closes first. One that holds the preview stays open.
    const above = [...document.querySelectorAll(OPEN_LAYER)].some(layer => !layer.contains(section.current))
    if (above) return
    event.preventDefault()
    event.stopPropagation()
    onClose()
  })
  useEffect(() => {
    const listen = (event: KeyboardEvent) => leave(event)
    window.addEventListener("keydown", listen, true)
    return () => window.removeEventListener("keydown", listen, true)
  }, [])

  const previous = questions.slice(0, index).map(canPreview).lastIndexOf(true)
  const next = questions.findIndex((other, at) => at > index && canPreview(other))

  return (
    <section ref={section} aria-label={t("quizz:preview.open")} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 py-2 console-scroll sm:px-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <p className="text-sm text-ink-muted">
          <span className="font-semibold text-ink tabular-nums">{t("quizz:canvas.counter", { index: index + 1, total })}</span>
          {" · "}
          {t("quizz:preview.current")}
        </p>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-1 sm:gap-2">
          {total > 1 && (
            <>
              <Button size="sm" variant="ghost" disabled={previous < 0} onClick={() => onIndexChange(previous)}>{t("quizz:canvas.previous")}</Button>
              <Button size="sm" variant="ghost" disabled={next < 0} onClick={() => onIndexChange(next)}>{t("quizz:canvas.next")}</Button>
            </>
          )}
          <Button size="sm" variant="secondary" onClick={again}>{t("quizz:preview.again")}</Button>
          <Button ref={back} size="sm" onClick={onClose}>{backLabel}</Button>
        </div>
      </div>

      {!isConnected && <p role="status" className="text-sm font-medium text-status-offline-text">{t("quizz:preview.needsConnection")}</p>}
      {isConnected && problem?.run === run && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <p role="alert" className="text-sm font-medium text-status-offline-text">{t(problem.text)}</p>
          <Button size="sm" variant="secondary" onClick={retry}>{t("common:offlinePage.action")}</Button>
        </div>
      )}

      {(isConnected || payload) && (
        // Below each other the phone comes first: it is the one to play on.
        <div className="flex flex-col-reverse items-center gap-4 md:flex-row md:items-start md:gap-7">
          <figure className="w-full max-w-225 min-w-0 md:flex-1">
            <figcaption className="mb-1 text-sm font-medium text-ink-muted">{t("quizz:preview.stage")}</figcaption>
            <StagePreview payload={current} title={t("quizz:preview.stage")} />
          </figure>
          <figure className="shrink-0">
            <figcaption className="mb-1 text-sm font-medium text-ink-muted">{t("quizz:preview.phone")}</figcaption>
            <PhonePreview
              payload={current}
              verdict={checked}
              onAnswer={check}
              title={t("quizz:preview.phone")}
            />
          </figure>
        </div>
      )}
    </section>
  )
}
