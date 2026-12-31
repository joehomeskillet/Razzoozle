import { AI, EVENTS, type QuestionType } from "@razzoozle/common/constants"
import type { Question } from "@razzoozle/common/types/game"
import { sliderDefaultStep } from "@razzoozle/common/utils/slider"
import Button from "@razzoozle/web/components/Button"
import Input from "@razzoozle/web/components/Input"
import Card from "@razzoozle/web/components/Card"
import { RichText } from "@razzoozle/web/components/RichText"
import Select from "@razzoozle/web/components/Select"
import DialogPanel from "@razzoozle/web/components/manager/DialogPanel"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { useQuizzEditor, type QuestionWithId } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { projectQuestionForMerge } from "@razzoozle/web/features/quizz/questionTypeTransition"
import { useNavigate } from "@tanstack/react-router"
import clsx from "clsx"
import { Sparkles } from "lucide-react"
import { useCallback, useEffect, useId, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

// The AI server returns its payload WITHOUT persisting it (see
// AI.QUESTION_GENERATED / AI.DISTRACTORS_GENERATED). We hold the result in a
// local `pendingResult` so the manager can review a small preview and decide
// to apply ("Übernehmen") or discard ("Verwerfen") before it touches the form.
//
// Merge distractors with the live answers so edits after generation survive.
type PendingResult = RequestTarget &
  (
    | { kind: "question"; question: GeneratedQuestion }
    | { kind: "distractors"; distractors: string[] }
  )

type GeneratedQuestion = Question & { explanation?: string }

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
const DISTRACTORS_MAX = 3

// The stored question and a generated reply can serialize nested fields in a different key order.
const contentValue = (value: unknown) => JSON.stringify(value, (_key, nested: unknown) => {
  if (!nested || typeof nested !== "object" || Array.isArray(nested)) return nested

  return Object.fromEntries(Object.keys(nested).sort().map((key) => [key, (nested as Record<string, unknown>)[key]]))
})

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
  const { currentQuestion, isManager, applySuggestion } = useQuizzEditor()
  const { socket, isConnected } = useSocket()
  const { t, i18n } = useTranslation(["common", "quizz"])
  const navigate = useNavigate()
  const textAiConfigured = useManagerStore((state) => state.config?.textAiConfigured)
  const role = useManagerStore((state) => state.role)
  const dialogTitleId = useId()
  const contentId = `${dialogTitleId}-panel`
  const topicId = `${dialogTitleId}-topic`
  const distractorsCountId = `${dialogTitleId}-count`
  const [open, setOpen] = useState(false)
  const [providerUnavailable, setProviderUnavailable] = useState(false)
  const [topic, setTopic] = useState("")
  const [distractorsCount, setDistractorsCount] = useState(DISTRACTORS_MAX)
  // Replies carry no request id, so only one request runs at a time.
  const requestRef = useRef<(RequestTarget & { count: number }) | null>(null)
  const [generating, setGenerating] = useState<PendingResult["kind"] | null>(
    null,
  )
  const [result, setResult] = useState<PendingResult | null>(null)
  const previewHeading = useRef<HTMLHeadingElement>(null)
  const topicInput = useRef<HTMLInputElement>(null)

  const currentType = currentQuestion.type ?? "choice"
  const unavailable = textAiConfigured !== true || providerUnavailable
  const pendingResult =
    result?.questionId === currentQuestion.id ? result : null
  const typeChanged = pendingResult !== null && pendingResult.type !== currentType
  const answers = currentQuestion.answers ?? []
  const solutions = Array.isArray(currentQuestion.solutions) ? currentQuestion.solutions : []
  const correctAnswer = solutions.map((index) => answers[index]?.trim()).find(Boolean)
  const freeSlots = [0, 1, 2, 3].filter((index) => !solutions.includes(index) && !answers[index]?.trim())
  const maxCount = Math.min(DISTRACTORS_MAX, freeSlots.length)
  const count = Math.min(distractorsCount, maxCount)

  useEffect(() => {
    if (open) (pendingResult ? previewHeading.current : topicInput.current)?.focus()
  }, [open, pendingResult])

  const startRequest = (kind: PendingResult["kind"]): boolean => {
    if (unavailable || requestRef.current) {
      return false
    }

    requestRef.current = { questionId: currentQuestion.id, type: currentType, count }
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
      ({ question }: { question: GeneratedQuestion }) => {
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
          setResult({ ...target, kind: "distractors", distractors: distractors.slice(0, target.count) })
        }
      },
      [finishRequest],
    ),
  )

  useEvent(
    EVENTS.AI.ERROR,
    useCallback(
      (message: string) => {
        const target = finishRequest()
        if (target && message === "errors:ai.notConfigured") {
          setProviderUnavailable(true)
          if (!open) toast.error(t("manager:ai.generate.notConfigured"))
        } else if (target) {
          toast.error(t(message))
        }
      },
      [finishRequest, open, t],
    ),
  )

  useEvent(EVENTS.MANAGER.UNAUTHORIZED, finishRequest)

  let patch: Partial<Omit<QuestionWithId, "id">> | undefined
  if (!typeChanged && pendingResult?.kind === "question") {
    const { explanation: _explanation, ...question } = pendingResult.question
    patch = {
      ...projectQuestionForMerge(question),
      // A whole question also replaces what was typed for the former one but not taken over yet.
      sequencingDraft: undefined,
      sentenceDraft: undefined,
      sentenceDraftChunks: undefined,
    }
    // The suggestions replace question content. Keep the editor's settings.
    delete patch.type
    delete patch.time
    delete patch.cooldown
    delete patch.bonus
    delete patch.practice
    delete patch.matchMode
    // Preserve the existing settings when the suggestion omits them.
    if (patch.step === undefined) delete patch.step
    if (patch.unit === undefined) delete patch.unit

    if (currentType === "slider") {
      const { min, max } = patch
      const step = patch.step ?? currentQuestion.step
      // Match the write validator's margin for decimal round-off.
      if (min != null && max != null && min < max && step != null && (
        step <= 0 || step > Number.MAX_SAFE_INTEGER || step - (max - min) > 4 * Number.EPSILON * step
      )) {
        patch.step = sliderDefaultStep(min, max)
      }
    }

    if (currentType === "boolean") {
      patch.answers = [t("quizz:boolean.true"), t("quizz:boolean.false")]
    }

    if (currentType === "drop-pin") {
      // The author supplies the image. Keep the coordinate space of the new
      // hotspots, falling back to the editor's space for older replies.
      delete patch.media
      patch.hotspotSpace ??= currentQuestion.hotspotSpace
    }
  } else if (!typeChanged && pendingResult?.kind === "distractors") {
    const merged = [...answers]
    const suggestions = new Set(answers.map((answer) => answer?.trim()))
    const newAnswers = pendingResult.distractors.map((answer) => answer.trim()).filter((answer) => {
      if (!answer || suggestions.has(answer)) return false
      suggestions.add(answer)
      return true
    })
    newAnswers.slice(0, freeSlots.length).forEach((answer, offset) => {
      const index = freeSlots[offset]
      while (merged.length < index) merged.push("")
      merged[index] = answer
    })
    patch = { answers: merged }
  }

  const hasChanges = patch && Object.entries(patch).some(([key, value]) => {
    const empty = key === "answers" ? [] : undefined

    return contentValue(currentQuestion[key as keyof QuestionWithId] ?? empty) !== contentValue(value ?? empty)
  })

  const applyPending = () => {
    if (!pendingResult || !patch || !hasChanges) return

    applySuggestion(pendingResult.questionId, patch)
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

    if (!question || !correctAnswer || count === 0 || !startRequest("distractors")) {
      return
    }

    socket.emit(EVENTS.AI.GENERATE_DISTRACTORS, {
      question,
      correct: correctAnswer,
      count,
      language: i18n.resolvedLanguage ?? i18n.language,
    })
  }

  const previewAnswers =
    pendingResult?.kind === "question"
      ? (patch?.answers ?? pendingResult.question.answers ?? previewLines(pendingResult.question))
      : pendingResult?.kind === "distractors"
        ? patch?.answers ?? []
        : []

  // Solutions index the answer tiles; preview lines have nothing to highlight.
  const previewSolutions =
    (pendingResult?.kind === "question"
      ? (patch?.answers ?? pendingResult.question.answers) && pendingResult.question.solutions
      : currentQuestion.solutions) ?? []

  const previewExplanation = pendingResult?.kind === "question" && pendingResult.question.explanation?.trim()

  const title = t("manager:ai.generate.title")

  if (!isManager || textAiConfigured !== true || (!open && unavailable) || !AI_QUESTION_TYPES.includes(currentType)) {
    return null
  }

  return (
    <>
      <Button
        id={`${contentId}-trigger`}
        type="button"
        variant="secondary"
        size="sm"
        className="w-full"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <Sparkles aria-hidden />
        {title}
      </Button>

      <DialogPanel
        open={open}
        onOpenChange={setOpen}
        titleId={dialogTitleId}
        contentId={contentId}
        title={title}
        subtitle={unavailable ? undefined : t("manager:ai.generate.help.text")}
        size="l"
      >
        {unavailable ? (
          <div className="mt-4 flex flex-col items-start gap-4">
            <p role="status" className="text-sm text-ink-subtle">{t("manager:ai.generate.notConfigured")}</p>
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setOpen(false)
                void navigate({ to: "/manager/config/$tab", params: { tab: role === "admin" ? "ai" : "profile" } })
              }}
            >
              {t("manager:ai.generate.configure")}
            </Button>
          </div>
        ) : (
          <div className={clsx("mt-4 grid gap-4", !pendingResult && DISTRACTOR_TYPES.includes(currentType) && "sm:grid-cols-2")}>
            {!pendingResult && (
              <section className="flex flex-col gap-2">
                <h3 className="text-base font-semibold text-ink">{t("manager:ai.generate.fromTopic")}</h3>
                <p className="text-sm text-ink-subtle">{t("manager:ai.generate.replaceHint")}</p>
                <div className="flex flex-col items-start gap-2">
                  <div className="w-full min-w-0">
                    <label htmlFor={topicId} className="block text-sm font-medium text-ink-muted">
                      {t("manager:ai.generate.topic")}
                    </label>
                    <Input
                      ref={topicInput}
                      id={topicId}
                      value={topic}
                      maxLength={AI.TOPIC_MAX_LEN}
                      placeholder={t("manager:ai.generate.topicPlaceholder")}
                      onChange={(event) => setTopic(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key !== "Enter" || event.nativeEvent.isComposing) return
                        event.preventDefault()
                        generateQuestion()
                      }}
                      className="mt-1 w-full"
                    />
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    onClick={generateQuestion}
                    disabled={!topic.trim() || generating !== null}
                  >
                    {t(generating === "question" ? "manager:ai.generate.generating" : "manager:ai.generate.requestQuestion")}
                  </Button>
                </div>
              </section>
            )}

            {!pendingResult && DISTRACTOR_TYPES.includes(currentType) && (
              <section className="flex flex-col items-start gap-2 border-t-2 border-hairline pt-3.75 sm:border-t-0 sm:border-l-2 sm:pt-0 sm:pl-3.75">
                <h3 className="text-base font-semibold text-ink">{t("manager:ai.generate.distractors")}</h3>
                <p className="text-sm text-ink-subtle">
                  {freeSlots.length === 0
                    ? t("manager:ai.generate.noFreeSlots")
                    : t("manager:ai.generate.freeSlots", { count: freeSlots.length })}
                </p>
                {maxCount > 1 && (
                  <div>
                    <label htmlFor={distractorsCountId} className="block text-sm font-medium text-ink-muted">
                      {t("manager:ai.generate.distractorCount")}
                    </label>
                    <Select
                      id={distractorsCountId}
                      value={count}
                      onChange={(event) => setDistractorsCount(Number(event.target.value))}
                      className="mt-1"
                    >
                      {Array.from({ length: maxCount }, (_, index) => index + 1).map((value) => (
                        <option key={value} value={value}>
                          {t("manager:ai.generate.distractorsCountValue", { count: value })}
                        </option>
                      ))}
                    </Select>
                  </div>
                )}
                {count > 0 && (!currentQuestion.question?.trim() || !correctAnswer) && (
                  <p className="text-sm text-ink-subtle">{t("manager:ai.generate.distractorsNeedAnswer")}</p>
                )}
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={generateDistractors}
                  disabled={count === 0 || !currentQuestion.question?.trim() || !correctAnswer || generating !== null}
                >
                  {t(generating === "distractors" ? "manager:ai.generate.generating" : "manager:ai.generate.requestDistractors")}
                </Button>
              </section>
            )}

            {pendingResult && (
              <Card className="gap-2 bg-surface-2 p-3">
                <h3 ref={previewHeading} tabIndex={-1} className="text-base font-semibold text-ink outline-none">
                  {t("manager:ai.generate.preview.label")}
                </h3>
                {pendingResult.kind === "question" && (
                  <p className="text-sm font-medium wrap-anywhere text-ink">
                    <RichText text={pendingResult.question.question?.trim() || t("manager:ai.generate.preview.noQuestion")} plainFallback />
                  </p>
                )}

                {previewAnswers.length > 0 && (
                  <ul className="space-y-1">
                    {previewAnswers.map((answer, index) => (
                      <li
                        key={index}
                        className={clsx(
                          "flex items-start gap-2 rounded-lg px-2 py-1 text-sm wrap-anywhere",
                          previewSolutions.includes(index)
                            ? "bg-state-correct-soft font-medium text-field-ink"
                            : "text-ink-muted",
                        )}
                      >
                        <span className="text-ink-subtle tabular-nums">{index + 1}.</span>
                        <span className="min-w-0">
                          <RichText text={answer?.trim() || t("manager:ai.generate.preview.emptyAnswer")} plainFallback />
                        </span>
                      </li>
                    ))}
                  </ul>
                )}

                {previewExplanation && (
                  <p className="text-sm wrap-anywhere text-ink-muted"><RichText text={previewExplanation} plainFallback /></p>
                )}

                {(typeChanged || !hasChanges) && (
                  <p role="status" className="text-sm text-ink-subtle">
                    {t(typeChanged ? "manager:ai.generate.preview.typeChanged" : "manager:ai.generate.preview.noChanges")}
                  </p>
                )}
                <div className="mt-4 flex flex-wrap justify-end gap-2">
                  <Button type="button" variant="secondary" size="sm" onClick={discardPending}>
                    {t("manager:ai.generate.preview.discard")}
                  </Button>
                  {hasChanges && (
                    <Button type="button" size="sm" onClick={applyPending}>
                      {t(pendingResult.kind === "question"
                        ? "manager:ai.generate.preview.replaceQuestion"
                        : "manager:ai.generate.preview.fillAnswers")}
                    </Button>
                  )}
                </div>
              </Card>
            )}
          </div>
        )}
      </DialogPanel>
    </>
  )
}

export default QuestionEditorAIAssist
