import { isUnscoredQuestionType } from "@razzoozle/common/constants"
import Markdown from "@razzoozle/web/components/Markdown"
import {
  ANSWERS_COLORS,
  ANSWERS_LABELS,
} from "@razzoozle/web/features/game/utils/constants"
import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import clsx from "clsx"
import { Check, Minus, Plus } from "lucide-react"
import { useId } from "react"
import { useTranslation } from "react-i18next"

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

const INLINE_MARKDOWN_RE =
  /(\*\*|__|~~|`[^`]+`|\[[^\]]+\]\([^)]+\)|(?:^|[^\w*])\*[^\s*]|(?:^|[^\w_])_[^\s_])/

const QuestionEditorAnswers = () => {
  const { currentQuestion, currentIndex, updateQuestion } = useQuizzEditor()
  const { t } = useTranslation("quizz")
  const baseId = useId()
  const multiSelectHintId = `${baseId}-multiselect-hint`

  const questionType = currentQuestion.type
  const isConfidence = questionType === "confidence"
  const isMicroLesson = questionType === "micro-lesson"

  if (isConfidence || (!isMicroLesson && !currentQuestion.answers)) {
    return null
  }

  const answers = currentQuestion.answers ?? [""]
  const solutions = currentQuestion.solutions ?? []

  const isUnscored = isUnscoredQuestionType(questionType)
  const isBoolean = questionType === "boolean"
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
    const next = [...answers]
    next[index] = value
    updateQuestion(currentIndex, { answers: next })
  }

  const addAnswer = () => {
    if (isBoolean || answers.length >= maxAnswers) {
      return
    }

    updateQuestion(currentIndex, { answers: [...answers, ""] })
  }

  const removeAnswer = () => {
    if (isBoolean || answers.length <= minAnswers) {
      return
    }

    const next = answers.slice(0, -1)
    const maxIndex = next.length - 1
    const nextSolution = solutions.filter((s) => s <= maxIndex)

    updateQuestion(currentIndex, {
      answers: next,
      solutions: isUnscored
        ? []
        : nextSolution.length > 0
          ? nextSolution
          : [0],
    })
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

  const showMultiSelectHint = isMultiSelect && solutions.length < 2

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
            disabled={isBoolean || answers.length <= minAnswers}
            aria-label={removeCountAriaLabel}
            className="flex size-11 items-center justify-center rounded-lg bg-[var(--surface-4)] text-[var(--ink-medium)] transition-colors hover:bg-[var(--surface-5)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Minus className="size-4" />
          </button>
          <button
            type="button"
            onClick={addAnswer}
            disabled={isBoolean || answers.length >= maxAnswers}
            aria-label={addCountAriaLabel}
            className="flex size-11 items-center justify-center rounded-lg bg-[var(--surface-4)] text-[var(--ink-medium)] transition-colors hover:bg-[var(--surface-5)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Plus className="size-4" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {answers.map((answer, i) => {
          const isSelected = solutions.includes(i)
          const label = isMicroLesson
            ? String(i + 1)
            : ANSWERS_LABELS[i % ANSWERS_LABELS.length]
          const inputId = `${baseId}-answer-${i}`
          const inputLabel = getInputAriaLabel(label)
          // Only show the rendered preview when the text actually contains
          // inline markdown so plain text (incl. "C#" or "#1") isn't duplicated.
          const hasMarkdown = INLINE_MARKDOWN_RE.test(answer)

          return (
            <div
              key={i}
              className={clsx(
                "flex flex-wrap items-center gap-3 rounded-[var(--radius-theme)] border border-[var(--border-hairline)] px-4 py-4 shadow-[var(--shadow-flat)] focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--color-primary)]",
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
              <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
                <label htmlFor={inputId} className="sr-only">
                  {inputLabel}
                </label>
                <input
                  id={inputId}
                  className="min-h-11 w-full border-0 bg-transparent p-0 font-semibold text-answer-text placeholder:text-answer-text/80 outline-none focus:ring-0"
                  placeholder={inputPlaceholder}
                  value={answer}
                  onChange={(e) => updateAnswer(i, e.target.value)}
                />
                {!isUnscored && (
                  <button
                    type="button"
                    onClick={() => toggleSolution(i)}
                    aria-pressed={isSelected}
                    aria-label={t("quizz:markAnswerCorrectLabel", { label })}
                    aria-describedby={
                      showMultiSelectHint ? multiSelectHintId : undefined
                    }
                    className="flex size-11 shrink-0 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
                  >
                    <span
                      aria-hidden="true"
                      className={clsx(
                        "flex size-7 items-center justify-center rounded-full border-2 transition-colors",
                        isSelected
                          ? "border-answer-text bg-[var(--surface)] text-status-online-text"
                          : "border-answer-text/70 bg-[var(--surface)]/30",
                      )}
                    >
                      {isSelected && <Check className="size-4 stroke-5" />}
                    </span>
                  </button>
                )}
              </div>
              {answer.trim() !== "" && hasMarkdown && (
                <div className="basis-full text-sm text-answer-text/80">
                  <Markdown>{answer}</Markdown>
                </div>
              )}
            </div>
          )
        })}
      </div>

      {showMultiSelectHint && (
        <p
          id={multiSelectHintId}
          role="status"
          className="mt-2 w-fit rounded-lg bg-status-pending-bg px-3 py-1.5 text-sm font-medium text-status-pending-text"
        >
          {t("quizz:multipleSelect.minSolutionsHint")}
        </p>
      )}
    </div>
  )
}

export default QuestionEditorAnswers
