import { AI, EVENTS, type QuestionType } from "@razzoozle/common/constants"
import type { Question } from "@razzoozle/common/types/game"
import Button from "@razzoozle/web/components/Button"
import Input from "@razzoozle/web/components/Input"
import DialogPanel from "@razzoozle/web/components/manager/DialogPanel"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { projectQuestionForMerge } from "@razzoozle/web/features/quizz/questionTypeTransition"
import clsx from "clsx"
import { CircleHelp, Sparkles } from "lucide-react"
import { useCallback, useEffect, useId, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"
import { motion, useReducedMotion } from "motion/react"

// The AI server returns its payload WITHOUT persisting it (see
// AI.QUESTION_GENERATED / AI.DISTRACTORS_GENERATED). We hold the result in a
// local `pendingResult` so the manager can review a small preview and decide
// to apply ("Übernehmen") or discard ("Verwerfen") before it touches the form.
//
// For distractors we keep ONLY the raw suggestions: the merge against the
// current answers is recomputed (via mergeDistractors) both for the live
// preview and at apply time, so any edits the manager makes between Generate
// and "Übernehmen" are honoured instead of being clobbered by a stale snapshot.
type PendingResult = RequestTarget &
  (
    | { kind: "question"; question: Question }
    | { kind: "distractors"; distractors: string[] }
  )

// The question a request was started for. A result is only shown for and applied
// to this question, and only while it still has the type it was generated for.
interface RequestTarget {
  questionId: string
  type: QuestionType
}

// Types the server can generate (ALLOWED_TYPES in ai_validate.rs).
const AI_QUESTION_TYPES: readonly QuestionType[] = [
  "choice",
  "boolean",
  "slider",
  "poll",
  "multiple-select",
  "type-answer",
  "sentence-builder",
  "mathematik",
  "wortarten",
  "sequencing",
  "fill-blank",
  "matching",
  "drop-pin",
]

// Types with free answer tiles and a correct answer to invent wrong ones for.
const DISTRACTOR_TYPES: readonly QuestionType[] = ["choice", "multiple-select"]

// Distractor count bounds mirror aiGenerateDistractorsValidator.count (1–3).
const DISTRACTORS_MIN = 1
const DISTRACTORS_MAX = 3

const clampDistractorsCount = (value: number) =>
  Math.min(DISTRACTORS_MAX, Math.max(DISTRACTORS_MIN, Math.round(value)))

// Fill empty, non-solution answer slots with the AI distractors (in order),
// then append any leftovers up to a 4-slot ceiling. Pure so it can run against
// either a live `currentQuestion` (preview/apply) or any answers snapshot.
const mergeDistractors = (
  answers: string[] | undefined,
  solutions: number[] | undefined,
  distractors: string[],
): string[] => {
  const merged = [...(answers ?? [])]
  const solutionSet = Array.isArray(solutions) ? solutions : []
  let distractorIndex = 0

  for (
    let i = 0;
    i < merged.length && distractorIndex < distractors.length;
    i++
  ) {
    if (!solutionSet.includes(i) && (!merged[i] || !merged[i].trim())) {
      merged[i] = distractors[distractorIndex++]
    }
  }

  while (distractorIndex < distractors.length && merged.length < 4) {
    merged.push(distractors[distractorIndex++])
  }

  return merged
}

// Preview rows for the types without answer tiles; plain content, no labels.
const previewLines = (question: Question): string[] => {
  switch (question.type) {
    case "slider":
      return [
        `${question.min} – ${question.max} ${question.unit ?? ""}`.trim(),
        `= ${question.correct}`,
      ]
    case "mathematik":
      return [`= ${question.correct} ± ${question.tolerance ?? 0}`]
    case "type-answer":
      return question.acceptedAnswers ?? []
    case "sentence-builder":
      return [(question.chunks ?? []).join(" ")]
    case "sequencing":
      return (question.items ?? []).map((item) => item.label)
    case "matching":
      return (question.leftItems ?? []).map(
        (item) => `${item.label} → ${item.options[item.correctIndex] ?? ""}`,
      )
    case "fill-blank":
      return [
        (question.segments ?? [])
          .map((segment, i) => {
            const slot = question.slots?.[i]

            return slot
              ? `${segment} [${slot.options[slot.correctIndex] ?? ""}]`
              : segment
          })
          .join(" "),
      ]
    case "wortarten":
      return (question.tokens ?? []).map(
        (token, i) =>
          `${token} → ${question.posSet?.[question.solutions?.[i] ?? -1] ?? ""}`,
      )
    default:
      return []
  }
}

const QuestionEditorAIAssist = () => {
  const { currentQuestion, isManager, updateQuestionById } = useQuizzEditor()
  const { socket, isConnected } = useSocket()
  const { t, i18n } = useTranslation()
  const reduceMotion = useReducedMotion()
  const distractorsCountId = useId()
  const dialogTitleId = useId()
  const [open, setOpen] = useState(false)
  const [topic, setTopic] = useState("")
  const [distractorsCount, setDistractorsCount] = useState(DISTRACTORS_MAX)
  // Replies carry no request id, so only one request runs at a time.
  const requestRef = useRef<RequestTarget | null>(null)
  const [generating, setGenerating] = useState<PendingResult["kind"] | null>(
    null,
  )
  const [result, setResult] = useState<PendingResult | null>(null)

  const currentType = currentQuestion.type ?? "choice"
  const pendingResult =
    result?.questionId === currentQuestion.id ? result : null
  const typeChanged = pendingResult !== null && pendingResult.type !== currentType
  const correctAnswer =
    currentQuestion.answers?.[currentQuestion.solutions?.[0] ?? -1]?.trim() ?? ""

  const startRequest = (kind: PendingResult["kind"]): boolean => {
    if (requestRef.current) {
      return false
    }

    requestRef.current = { questionId: currentQuestion.id, type: currentType }
    setResult(null)
    setGenerating(kind)

    return true
  }

  const finishRequest = useCallback(() => {
    const target = requestRef.current
    requestRef.current = null
    setGenerating(null)

    return target
  }, [])

  // A reply to the old connection never arrives, so release the lock.
  useEffect(() => {
    if (!isConnected) {
      finishRequest()
    }
  }, [isConnected, finishRequest])

  // Socket handlers stay on this parent so generation can finish while the
  // dialog is closed; reopening on the same question shows the stored result.
  useEvent(
    EVENTS.AI.QUESTION_GENERATED,
    useCallback(
      ({ question }: { question: Question }) => {
        const target = finishRequest()

        if (target) {
          setResult({ ...target, kind: "question", question })
        }
      },
      [finishRequest],
    ),
  )

  useEvent(
    EVENTS.AI.DISTRACTORS_GENERATED,
    useCallback(
      ({ distractors }: { distractors: string[] }) => {
        const target = finishRequest()

        // Store ONLY the raw suggestions; the merge against the answers is
        // recomputed live (preview) and at apply time so edits aren't clobbered.
        if (target) {
          setResult({ ...target, kind: "distractors", distractors })
        }
      },
      [finishRequest],
    ),
  )

  useEvent(
    EVENTS.AI.ERROR,
    useCallback(
      (message: string) => {
        finishRequest()
        toast.error(t(message))
      },
      [finishRequest, t],
    ),
  )

  useEvent(EVENTS.MANAGER.UNAUTHORIZED, finishRequest)

  const applyPending = () => {
    if (!pendingResult || typeChanged) {
      return
    }

    if (pendingResult.kind === "question") {
      const patch = projectQuestionForMerge(pendingResult.question)
      // Preview hides timings; preserve the slide's existing time and cooldown.
      delete patch.time
      delete patch.cooldown

      if (currentType === "drop-pin") {
        // The author supplies the image. Keep the coordinate space of the new
        // hotspots, falling back to the editor's space for older replies.
        delete patch.media
        patch.hotspotSpace ??= currentQuestion.hotspotSpace
      }

      updateQuestionById(pendingResult.questionId, patch)
    } else {
      // Recompute the merge against the LIVE answers/solutions so any edits made
      // between Generate and "Übernehmen" survive.
      updateQuestionById(pendingResult.questionId, {
        answers: mergeDistractors(
          currentQuestion.answers,
          Array.isArray(currentQuestion.solutions)
            ? currentQuestion.solutions
            : undefined,
          pendingResult.distractors,
        ),
      })
    }

    setResult(null)
    setOpen(false)
    toast.success(t("manager:ai.generate.applied"))
  }

  const discardPending = () => {
    setResult(null)
  }

  const generateQuestion = () => {
    const trimmedTopic = topic.trim()

    if (!trimmedTopic || !startRequest("question")) {
      return
    }

    socket.emit(EVENTS.AI.GENERATE_QUESTION, {
      topic: trimmedTopic,
      type: currentType,
      language: i18n.resolvedLanguage ?? i18n.language,
    })
  }

  const generateDistractors = () => {
    const question = currentQuestion.question?.trim()

    if (!question || !correctAnswer || !startRequest("distractors")) {
      return
    }

    socket.emit(EVENTS.AI.GENERATE_DISTRACTORS, {
      question,
      correct: correctAnswer,
      count: clampDistractorsCount(distractorsCount),
      language: i18n.resolvedLanguage ?? i18n.language,
    })
  }

  const previewAnswers =
    pendingResult?.kind === "question"
      ? (pendingResult.question.answers ?? previewLines(pendingResult.question))
      : pendingResult?.kind === "distractors"
        ? // Recompute against the LIVE answers so the preview reflects edits the
          // manager makes after generating (same merge that applyPending uses).
          mergeDistractors(
            currentQuestion.answers,
            Array.isArray(currentQuestion.solutions)
              ? currentQuestion.solutions
              : undefined,
            pendingResult.distractors,
          )
        : []

  // Solutions index the answer tiles; preview lines have nothing to highlight.
  const previewSolutions =
    (pendingResult?.kind === "question"
      ? pendingResult.question.answers && pendingResult.question.solutions
      : currentQuestion.solutions) ?? []

  const title = t("manager:ai.generate.title")

  if (!isManager || !AI_QUESTION_TYPES.includes(currentType)) {
    return null
  }

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="min-h-11 w-full"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <Sparkles className="size-4 shrink-0" aria-hidden />
        {title}
      </Button>

      <DialogPanel
        open={open}
        onOpenChange={setOpen}
        titleId={dialogTitleId}
        title={title}
        maxWidth="lg"
      >
        {/* Body spacing only — surface/chrome comes from DialogPanel tokens. */}
        <div className="mt-4 space-y-3">
          <div className="flex items-center justify-end">
            {/* Inline "?" help — explains both actions. CSS-only hover/focus
                tooltip (no portal); the group wraps the trigger so keyboard
                focus reveals it too. */}
            <span className="group relative inline-flex">
              <button
                type="button"
                className="flex size-6 items-center justify-center rounded-full text-[var(--ink-faint)] transition-colors hover:text-[var(--ink-medium)] focus-visible:text-[var(--ink-medium)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
                aria-label={t("manager:ai.generate.help.aria", {
                  defaultValue: "Hilfe zu den KI-Funktionen",
                })}
              >
                <CircleHelp className="size-4" aria-hidden />
              </button>
              <span
                role="tooltip"
                className="pointer-events-none absolute top-full right-0 z-20 mt-1 w-60 rounded-lg bg-[var(--ink)] px-3 py-2 text-xs leading-relaxed text-[var(--surface)] opacity-0 shadow-lg transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
              >
                {t("manager:ai.generate.help.text", {
                  defaultValue:
                    "„Frage aus Thema“ erzeugt eine komplette Frage mit Antworten. „Distraktoren“ füllt leere Antwortfelder mit plausiblen falschen Optionen. Du siehst immer zuerst eine Vorschau und entscheidest mit „Übernehmen“ oder „Verwerfen“.",
                })}
              </span>
            </span>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              variant="sm"
              value={topic}
              maxLength={AI.TOPIC_MAX_LEN}
              placeholder={t("manager:ai.generate.topicPlaceholder")}
              onChange={(event) => setTopic(event.target.value)}
              className="min-w-0 flex-1"
            />
            <Button
              type="button"
              size="sm"
              onClick={generateQuestion}
              disabled={!topic.trim() || generating !== null}
            >
              {generating === "question"
                ? t("manager:ai.generate.generating")
                : t("manager:ai.generate.fromTopic")}
            </Button>
          </div>

          {DISTRACTOR_TYPES.includes(currentType) && (
            <div className="space-y-2">
              {/* Distractor count slider — mirrors the WP-9 quiz-gen slider;
                  bounded by aiGenerateDistractorsValidator.count (1–3). */}
              <label
                htmlFor={distractorsCountId}
                className="block text-xs font-medium text-[var(--ink-medium)]"
              >
                {t("manager:ai.generate.distractorsCountValue", {
                  defaultValue: "Antworten: {{count}}",
                  count: distractorsCount,
                })}
              </label>
              <div className="flex items-center gap-3">
                <input
                  id={distractorsCountId}
                  type="range"
                  min={DISTRACTORS_MIN}
                  max={DISTRACTORS_MAX}
                  step={1}
                  value={distractorsCount}
                  aria-valuetext={t("manager:ai.generate.distractorsCountValue", {
                    defaultValue: "Antworten: {{count}}",
                    count: distractorsCount,
                  })}
                  onChange={(event) =>
                    setDistractorsCount(
                      clampDistractorsCount(Number(event.target.value)),
                    )
                  }
                  className="h-11 w-full cursor-pointer accent-[var(--color-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
                />
                <span className="w-6 shrink-0 text-right text-base font-bold tabular-nums text-[var(--ink)]">
                  {distractorsCount}
                </span>
              </div>

              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={generateDistractors}
                disabled={
                  !currentQuestion.question?.trim() ||
                  !correctAnswer ||
                  generating !== null
                }
              >
                {generating === "distractors"
                  ? t("manager:ai.generate.generating")
                  : t("manager:ai.generate.distractors")}
              </Button>
            </div>
          )}

          {pendingResult ? (
            <motion.div
              initial={reduceMotion ? false : { opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={
                reduceMotion
                  ? { duration: 0 }
                  : { duration: 0.18, ease: "easeOut" }
              }
              className="space-y-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-2)] p-3"
            >
              <p className="text-xs font-semibold tracking-wide text-[var(--ink-subtle)] uppercase">
                {t("manager:ai.generate.preview.label", {
                  defaultValue: "Vorschau",
                })}
              </p>

              {pendingResult.kind === "question" ? (
                <p className="text-sm font-medium break-words text-[var(--ink)]">
                  {pendingResult.question.question?.trim() ||
                    t("manager:ai.generate.preview.noQuestion", {
                      defaultValue: "(Keine Fragestellung)",
                    })}
                </p>
              ) : null}

              {previewAnswers.length > 0 ? (
                <ul className="space-y-1">
                  {previewAnswers.map((answer, index) => (
                    <li
                      key={index}
                      className={clsx(
                        "flex items-start gap-2 rounded-md px-2 py-1 text-sm break-words",
                        previewSolutions.includes(index)
                          ? "bg-[var(--state-correct-soft)] font-medium text-field-ink"
                          : "text-[var(--ink-muted)]",
                      )}
                    >
                      <span className="text-[var(--ink-faint)] tabular-nums">
                        {index + 1}.
                      </span>
                      <span className="min-w-0">
                        {answer?.trim() ||
                          t("manager:ai.generate.preview.emptyAnswer", {
                            defaultValue: "(leer)",
                          })}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}

              {typeChanged && (
                <p role="status" className="text-sm text-[var(--ink-medium)]">
                  {t("manager:ai.generate.preview.typeChanged")}
                </p>
              )}

              <div className="flex flex-col gap-2 pt-1 sm:flex-row">
                {!typeChanged && (
                  <Button type="button" size="sm" onClick={applyPending}>
                    {t("manager:ai.generate.preview.apply", {
                      defaultValue: "Übernehmen",
                    })}
                  </Button>
                )}
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={discardPending}
                >
                  {t("manager:ai.generate.preview.discard", {
                    defaultValue: "Verwerfen",
                  })}
                </Button>
              </div>
            </motion.div>
          ) : null}
        </div>
      </DialogPanel>
    </>
  )
}

export default QuestionEditorAIAssist
