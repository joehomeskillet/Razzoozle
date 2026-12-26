import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import clsx from "clsx"
import { Minus } from "lucide-react"
import { useEffect, useId, useState } from "react"
import { useTranslation } from "react-i18next"

type MatchMode = NonNullable<
  ReturnType<typeof useQuizzEditor>["currentQuestion"]["matchMode"]
>

const MATCH_MODES: MatchMode[] = ["exact", "normalized", "fuzzy"]

const QuestionEditorAcceptedAnswers = () => {
  const { currentQuestion, currentIndex, updateQuestion } = useQuizzEditor()
  const { t } = useTranslation("quizz")
  const baseId = useId()
  const matchModeId = `${baseId}-match-mode`
  const minErrorId = `${baseId}-min-error`
  const [touchedIndices, setTouchedIndices] = useState<Record<number, boolean>>(
    {},
  )

  useEffect(() => {
    setTouchedIndices({})
  }, [currentIndex])

  const acceptedAnswers = currentQuestion.acceptedAnswers ?? []
  const matchMode = currentQuestion.matchMode ?? "normalized"

  const updateAnswer = (index: number, value: string) => {
    const next = acceptedAnswers.map((a, i) => (i === index ? value : a))
    updateQuestion(currentIndex, { acceptedAnswers: next })
  }

  const addAnswer = () => {
    if (acceptedAnswers.length >= 20) {
      return
    }

    updateQuestion(currentIndex, { acceptedAnswers: [...acceptedAnswers, ""] })
  }

  const removeAnswer = (index: number) => {
    if (acceptedAnswers.length <= 1) {
      return
    }

    const next = acceptedAnswers.filter((_, i) => i !== index)
    setTouchedIndices((prev) => {
      const updated: Record<number, boolean> = {}
      for (const [key, val] of Object.entries(prev)) {
        const idx = Number(key)
        if (idx < index) updated[idx] = val
        else if (idx > index) updated[idx - 1] = val
      }
      return updated
    })
    updateQuestion(currentIndex, { acceptedAnswers: next })
  }

  const markTouched = (index: number) => {
    setTouchedIndices((prev) => (prev[index] ? prev : { ...prev, [index]: true }))
  }

  return (
    <div className="z-10 flex flex-col gap-4 rounded-[var(--radius-theme)] border border-[var(--border-hairline)] bg-[var(--surface)] p-4 shadow-[var(--shadow-flat)]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-semibold text-[var(--ink-muted)]">
          {t("quizz:typeAnswer.acceptedAnswersLabel")}
        </span>
        <button
          type="button"
          onClick={addAnswer}
          disabled={acceptedAnswers.length >= 20}
          aria-label={t("quizz:typeAnswer.addAcceptedAnswer")}
          aria-describedby={acceptedAnswers.length < 1 ? minErrorId : undefined}
          className="flex min-h-11 items-center justify-center rounded-lg bg-surface-4 px-3 py-2 text-sm font-semibold text-ink-medium transition-colors enabled:hover:bg-surface-5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-40"
        >
          {t("quizz:typeAnswer.addAcceptedAnswer")}
        </button>
      </div>

      <div className="flex flex-col gap-2">
        {acceptedAnswers.map((answer, i) => {
          const inputId = `${baseId}-answer-${i}`
          const errorId = `${baseId}-answer-error-${i}`
          const isEmptyError = Boolean(touchedIndices[i]) && answer.trim() === ""

          return (
            <div key={i} className="flex flex-col gap-1">
              <div className="flex items-center gap-2">
                <label htmlFor={inputId} className="sr-only">
                  {t("quizz:typeAnswer.acceptedAnswerItemLabel", {
                    index: i + 1,
                  })}
                </label>
                <input
                  id={inputId}
                  className={clsx(
                    "min-h-11 flex-1 rounded-lg border bg-[var(--surface)] px-3 py-2 text-[var(--ink)] placeholder:text-[var(--ink-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]",
                    isEmptyError
                      ? "border-[var(--danger-bg)]"
                      : "border-[var(--border-hairline)]",
                  )}
                  placeholder={t("quizz:typeAnswer.acceptedAnswerPlaceholder")}
                  value={answer}
                  aria-invalid={isEmptyError || undefined}
                  aria-describedby={isEmptyError ? errorId : undefined}
                  onChange={(e) => updateAnswer(i, e.target.value)}
                  onBlur={() => markTouched(i)}
                />
                <button
                  type="button"
                  onClick={() => removeAnswer(i)}
                  disabled={acceptedAnswers.length <= 1}
                  aria-label={t("quizz:typeAnswer.removeAcceptedAnswer", {
                    index: i + 1,
                  })}
                  className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-status-offline-bg text-status-offline-text transition-colors enabled:hover:bg-surface-2 in-[.console-shell]:enabled:hover:bg-danger-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Minus className="size-5" />
                </button>
              </div>
              {isEmptyError && (
                <p
                  id={errorId}
                  role="alert"
                  className="text-xs font-medium text-status-offline-text"
                >
                  {t("quizz:typeAnswer.emptyAcceptedAnswer")}
                </p>
              )}
            </div>
          )
        })}
      </div>

      {acceptedAnswers.length < 1 && (
        <p
          id={minErrorId}
          role="alert"
          className="text-sm font-medium text-status-offline-text"
        >
          {t("quizz:typeAnswer.minAnswersRequired")}
        </p>
      )}

      <div className="flex w-fit flex-col gap-1">
        <label
          htmlFor={matchModeId}
          className="text-xs font-semibold text-[var(--ink-muted)]"
        >
          {t("quizz:typeAnswer.matchMode.label")}
        </label>
        <select
          id={matchModeId}
          value={matchMode}
          onChange={(e) =>
            updateQuestion(currentIndex, {
              matchMode: e.target.value as MatchMode,
            })
          }
          className="min-h-11 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface)] py-2 pl-3 pr-9 text-sm font-medium text-[var(--ink)] enabled:cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
        >
          {MATCH_MODES.map((mode) => (
            <option key={mode} value={mode}>
              {t(`quizz:typeAnswer.matchMode.${mode}`)}
            </option>
          ))}
        </select>
      </div>
    </div>
  )
}

export default QuestionEditorAcceptedAnswers
