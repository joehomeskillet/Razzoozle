import { isUnscoredQuestionType } from "@razzoozle/common/constants"
import Markdown from "@razzoozle/web/components/Markdown"
import {
  ANSWERS_COLORS,
  ANSWERS_LABELS,
} from "@razzoozle/web/features/game/utils/constants"
import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { EditorFeedbackContext } from "@razzoozle/web/features/quizz/components/QuizzEditorHeader"
import clsx from "clsx"
import { Check, Minus, Plus } from "lucide-react"
import { useContext, useId } from "react"
import { useTranslation } from "react-i18next"
import { syncMarkdownPreview } from "./QuestionEditorTitle"

/** Non-color shape differentiator matching AnswerButton (design.md guardrail #3). */
const AnswerShapeIcon = ({ index }: { index: number }) => {
  const shape = index % 4

  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
      className="size-3.5 shrink-0"
    >
      {shape === 0 && <polygon points="12,3 22,21 2,21" />}
      {shape === 1 && <polygon points="12,2 22,12 12,22 2,12" />}
      {shape === 2 && <circle cx="12" cy="12" r="10" />}
      {shape === 3 && <rect x="3" y="3" width="18" height="18" rx="1.5" />}
    </svg>
  )
}

/** Replace one answer line. Ungraded editors call this without a solutions array. */
export function applyAnswerDraft(answers: string[], index: number, value: string): string[] {
  const next = answers.slice()
  next[index] = value
  return next
}

const QuestionEditorAnswers = () => {
  const { currentQuestion, currentIndex, updateQuestion } = useQuizzEditor()
  const { issue } = useContext(EditorFeedbackContext)
  const { t } = useTranslation(["quizz", "errors"])
  const baseId = useId()
  const solutionHintId = `${baseId}-solution-hint`
  const isSolutionError = issue?.questionId === currentQuestion.id && issue.path[0] === "solutions"

  const questionType = currentQuestion.type
  const isConfidence = questionType === "confidence"
  const isMicroLesson = questionType === "micro-lesson"
  const isBoolean = questionType === "boolean"
  const storedAnswers = currentQuestion.answers ?? []

  // These types start with an empty list when the stored question has no answers field.
  const answersOptional = isMicroLesson || isBoolean || questionType === "word-cloud" || questionType === "brainstorm"

  if (isConfidence || (!answersOptional && !currentQuestion.answers)) {
    return null
  }

  const answers = isBoolean && storedAnswers.length < 2
    ? [storedAnswers[0] ?? "", ""]
    : storedAnswers.length ? storedAnswers : [""]
  const solutions = currentQuestion.solutions ?? []

  const isUnscored = isUnscoredQuestionType(questionType)
  const isSingleSolution = !questionType || questionType === "choice" || isBoolean
  const isMultiSelect = questionType === "multiple-select"
  const isWordCloud = questionType === "word-cloud"
  const isBrainstorm = questionType === "brainstorm"

  const minAnswers = isMicroLesson ? 1 : 2
  const maxAnswers = isBoolean ? 2 : 4

  const countLabel = isMicroLesson
    ? t("quizz:microLesson.linesCount", { count: answers.length })
    : isWordCloud
      ? `${answers.length}${t("quizz:wordCloud.termsCountSuffix")}`
      : isBrainstorm
        ? `${answers.length}${t("quizz:brainstorm.ideasCountSuffix")}`
        : `${answers.length}${t("quizz:answersCountSuffix")}`

  const addCountAriaLabel = isMicroLesson
    ? t("quizz:microLesson.addLineCountLabel")
    : isWordCloud
      ? t("quizz:wordCloud.addTermCountLabel")
      : isBrainstorm
        ? t("quizz:brainstorm.addIdeaCountLabel")
        : t("quizz:addAnswerCountLabel")

  const removeCountAriaLabel = isMicroLesson
    ? t("quizz:microLesson.removeLineCountLabel")
    : isWordCloud
      ? t("quizz:wordCloud.removeTermCountLabel")
      : isBrainstorm
        ? t("quizz:brainstorm.removeIdeaCountLabel")
        : t("quizz:removeAnswerCountLabel")

  const inputPlaceholder = isMicroLesson
    ? t("quizz:microLesson.addLinePlaceholder")
    : isWordCloud
      ? t("quizz:wordCloud.addTermPlaceholder")
      : isBrainstorm
        ? t("quizz:brainstorm.addIdeaPlaceholder")
        : t("quizz:addAnswerPlaceholder")

  const getInputAriaLabel = (label: string) =>
    isMicroLesson
      ? t("quizz:microLesson.lineInputLabel", { label })
      : isWordCloud
        ? t("quizz:wordCloud.termInputLabel", { label })
        : isBrainstorm
          ? t("quizz:brainstorm.ideaInputLabel", { label })
          : t("quizz:answerInputLabel", { label })

  const updateAnswer = (index: number, value: string) => {
    updateQuestion(currentIndex, { answers: applyAnswerDraft(answers, index, value) })
  }

  const addAnswer = () => {
    if (isBoolean || answers.length >= maxAnswers) {
      return
    }

    updateQuestion(currentIndex, { answers: [...answers, ""] })
  }

  const removeAnswer = () => {
    if (answers.length <= minAnswers) {
      return
    }

    const next = answers.slice(0, -1)
    const nextSolution = solutions.filter((s) => s >= 0 && s < next.length)

    updateQuestion(
      currentIndex,
      isUnscored
        ? { answers: next }
        : { answers: next, solutions: nextSolution },
    )
  }

  const toggleSolution = (index: number) => {
    if (isUnscored) {
      return
    }

    if (isSingleSolution) {
      updateQuestion(currentIndex, { solutions: [index] })
      return
    }

    if (solutions.includes(index)) {
      const next = solutions.filter((s) => s !== index)
      updateQuestion(currentIndex, {
        solutions: next.length > 0 ? next : [index],
      })
    } else {
      updateQuestion(currentIndex, { solutions: [...solutions, index] })
    }
  }

  const solutionHint = isMultiSelect && new Set(solutions.filter((index) => answers[index]?.trim())).size < 2
    ? "errors:quizz.solutionsMin2"
    : isSingleSolution && !solutions.some((index) => answers[index]?.trim())
      ? "errors:quizz.noSolution"
      : null
  const solutionHintIndex = isMultiSelect && solutionHint
    ? Math.max(0, answers.findIndex((answer, i) => answer.trim() && !solutions.includes(i)))
    : 0

  return (
    <div className="z-10 flex flex-col gap-3">
      <div className="flex items-center justify-between px-1">
        <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface)] px-2.5 py-1.5 text-sm font-semibold text-[var(--ink-subtle)]">
          {countLabel}
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={removeAnswer}
            disabled={answers.length <= minAnswers}
            aria-label={removeCountAriaLabel}
            className="flex size-11 items-center justify-center rounded-lg bg-status-offline-bg text-status-offline-text transition-colors enabled:hover:bg-surface-2 in-[.console-shell]:enabled:hover:bg-danger-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Minus className="size-4" />
          </button>
          <button
            type="button"
            onClick={addAnswer}
            disabled={isBoolean || answers.length >= maxAnswers}
            aria-label={addCountAriaLabel}
            className="flex size-11 items-center justify-center rounded-lg bg-[var(--surface-4)] text-[var(--ink-medium)] transition-colors enabled:hover:bg-surface-5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Plus className="size-4" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {answers.map((answer, i) => {
          const isSelected = solutions.includes(i)
          const label = isMicroLesson
            ? String(i + 1)
            : ANSWERS_LABELS[i % ANSWERS_LABELS.length]
          const inputId = `${baseId}-answer-${i}`
          const labelId = `${inputId}-label`
          const emptyMessageId = `${inputId}-empty`
          const isEmpty = answer.trim() === ""
          const inputLabel = getInputAriaLabel(label)

          return (
            <div
              key={i}
              className={clsx(
                "flex flex-wrap items-center gap-3 rounded-[var(--radius-theme)] border border-[var(--border-hairline)] px-4 py-4 shadow-[var(--shadow-flat)]",
                ANSWERS_COLORS[i % ANSWERS_COLORS.length],
              )}
            >
              <span
                aria-hidden="true"
                className="flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-[var(--surface)]/40 px-2 text-sm font-bold text-answer-text md:text-base"
              >
                <AnswerShapeIcon index={i} />
                <span>{label}</span>
              </span>
              <div className="flex min-w-0 flex-1 items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <label id={labelId} htmlFor={inputId} className="sr-only">
                    {inputLabel}
                  </label>
                  <input
                    id={inputId}
                    data-testid={`answer-input-${i}`}
                    aria-labelledby={labelId}
                    data-field-message={isEmpty ? emptyMessageId : undefined}
                    className="peer min-h-11 min-w-11 w-full rounded-lg border-0 bg-transparent p-0 font-semibold text-answer-text placeholder:text-answer-text/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
                    placeholder={inputPlaceholder}
                    value={answer}
                    onChange={(e) => updateAnswer(i, e.target.value)}
                  />
                  {/* Shown and linked once the editor marks the field as invalid. */}
                  {isEmpty && (
                    <p id={emptyMessageId} className="hidden text-sm font-medium text-answer-text peer-aria-invalid:block">
                      {t("errors:quizz.answerEmpty")}
                    </p>
                  )}
                </div>
                {!isUnscored && (
                  <button
                    type="button"
                    onClick={() => toggleSolution(i)}
                    disabled={isBoolean && i >= maxAnswers}
                    aria-pressed={isSelected}
                    aria-label={t("quizz:markAnswerCorrectLabel", { label })}
                    aria-describedby={solutionHint ? solutionHintId : undefined}
                    data-field-message={solutionHint && i === solutionHintIndex ? solutionHintId : undefined}
                    className="group flex size-11 shrink-0 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] aria-invalid:outline-2 aria-invalid:outline-offset-2 aria-invalid:outline-answer-text disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <span
                      aria-hidden="true"
                      className={clsx(
                        "flex size-7 items-center justify-center rounded-full border-2 transition group-enabled:group-hover:shadow-[var(--shadow-flat)]",
                        isSelected
                          ? "border-answer-text bg-[var(--surface)] text-status-online-text"
                          : "border-answer-text supports-[color:color-mix(in_oklab,black,white)]:border-answer-text/70 bg-transparent supports-[color:color-mix(in_oklab,black,white)]:bg-[var(--surface)]/30 group-aria-invalid:border-status-offline-text group-aria-invalid:bg-status-offline-bg",
                      )}
                    >
                      {isSelected && <Check className="size-4 stroke-5" />}
                    </span>
                  </button>
                )}
              </div>
              {solutionHint && i === solutionHintIndex && (
                <p
                  id={solutionHintId}
                  role={isSolutionError ? "alert" : "status"}
                  className={clsx(
                    "w-full rounded-lg px-3 py-1.5 text-sm font-medium",
                    isSolutionError
                      ? "bg-status-offline-bg text-status-offline-text"
                      : "bg-status-pending-bg text-status-pending-text",
                  )}
                >
                  {t(solutionHint)}
                </p>
              )}
              {answer.trim() !== "" && (
                <div
                  hidden
                  ref={(preview) => syncMarkdownPreview(preview, answer)}
                  className="basis-full text-sm text-answer-text"
                >
                  <Markdown>{answer}</Markdown>
                </div>
              )}
            </div>
          )
        })}
      </div>

    </div>
  )
}

export default QuestionEditorAnswers
