import type { Question } from "@razzoozle/common/types/game"
import { parseCorrectCell } from "@razzoozle/common/utils/csvQuestionParser"
import Checkbox from "@razzoozle/web/components/Checkbox"
import Input, { fieldClasses } from "@razzoozle/web/components/Input"
import { twMerge } from "@razzoozle/web/utils/twMerge"
import clsx from "clsx"
import { AlertTriangle, Check } from "lucide-react"
import { useId } from "react"
import { useTranslation } from "react-i18next"

import { checkImportRow, type ImportField, type ImportRow } from "./importQuizzFile"

export type CheckedBoxes = [boolean, boolean, boolean, boolean]
export type RowVerdict = ReturnType<typeof checkImportRow>

const ANSWER_INDEXES = [0, 1, 2, 3] as const

const FIELD_LABELS: Record<ImportField, string> = {
  question: "quizz:question.inputLabel",
  answer1: "quizz:answerInputLabel",
  answer2: "quizz:answerInputLabel",
  answer3: "quizz:answerInputLabel",
  answer4: "quizz:answerInputLabel",
  correct: "manager:quizz.csv.markCorrect",
  time: "quizz:question.config.timings",
}

/** Pre-ticks answer checkboxes from `row.correct` using the shared CSV parser semantics. */
export function initialSelection(row: ImportRow): {
  checked: CheckedBoxes
  bound: boolean
  invalidParts: string[]
} {
  const checked: CheckedBoxes = [false, false, false, false]
  const filledBoxes = ANSWER_INDEXES.filter((index) => row.answers[index].trim() !== "")
  if (filledBoxes.length === 0) {
    return { checked, bound: false, invalidParts: [] }
  }
  const filledAnswers = filledBoxes.map((index) => row.answers[index].trim())
  const parsed = parseCorrectCell(
    row.correct,
    filledAnswers,
    row.positionsOnly ? "position" : "richtig",
  )
  for (const index of parsed.indexes) {
    const box = filledBoxes[index]
    if (box !== undefined) checked[box] = true
  }
  return { checked, bound: parsed.complete, invalidParts: parsed.invalidParts }
}

/** Pre-ticks answer checkboxes from `row.correct` as far as unambiguously readable. */
export function initialCheckedBoxes(row: ImportRow): CheckedBoxes {
  return initialSelection(row).checked
}

/** Formats 1-based positions of ticked boxes among filled answers only. */
export function positionsFromChecked(
  answers: readonly [string, string, string, string],
  checked: readonly [boolean, boolean, boolean, boolean],
): string {
  const positions: number[] = []
  let filledIndex = 0
  for (const index of ANSWER_INDEXES) {
    if (!answers[index].trim()) continue
    filledIndex += 1
    if (checked[index]) positions.push(filledIndex)
  }
  return positions.join(",")
}

/** Merges initially valid CSV questions with corrected rows by source line number. */
export function mergeImportQuestions(
  valid: readonly Question[],
  lines: readonly number[],
  fixed: readonly { line: number; question: Question }[],
): Question[] {
  if (fixed.length === 0) return [...valid]
  return [
    ...valid.map((question, index) => ({
      line: lines[index] ?? index,
      question,
    })),
    ...fixed,
  ]
    .sort((a, b) => a.line - b.line)
    .map(({ question }) => question)
}

export interface ImportRowFixProps {
  row: ImportRow
  verdict: RowVerdict
  checked: CheckedBoxes
  ticked: boolean
  disabled?: boolean
  autoFocusField?: ImportField
  onRowChange: (row: ImportRow, checked: CheckedBoxes, ticked: boolean) => void
}

const ImportRowFix = ({
  row,
  verdict,
  checked,
  ticked,
  disabled = false,
  autoFocusField,
  onRowChange,
}: ImportRowFixProps) => {
  const { t } = useTranslation(["manager", "quizz", "errors"])
  const rowId = useId()
  const isValid = "question" in verdict
  const errorField = isValid ? null : verdict.field
  const errorId = `${rowId}-error`

  const fieldLabel = errorField
    ? errorField.startsWith("answer")
      ? t("quizz:answerInputLabel", { label: Number(errorField.slice(-1)) })
      : t(FIELD_LABELS[errorField])
    : ""
  const errorText = isValid
    ? ""
    : t([verdict.message, "manager:quizz.csv.invalidField"], { field: fieldLabel })

  const errorMessage = errorField && (
    <p
      id={errorId}
      role="alert"
      className="mt-1 flex items-start gap-1.5 text-sm font-medium text-status-offline-text"
    >
      <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>{errorText}</span>
    </p>
  )

  const handleAnswerChange = (index: number, value: string) => {
    const nextAnswers = [...row.answers] as [string, string, string, string]
    nextAnswers[index] = value
    if (ticked) {
      const nextCorrect = positionsFromChecked(nextAnswers, checked)
      onRowChange({ ...row, answers: nextAnswers, correct: nextCorrect, positionsOnly: true }, checked, true)
      return
    }
    const { invalidParts } = initialSelection(row)
    if (checked.some(Boolean)) {
      const validPositions = positionsFromChecked(nextAnswers, checked)
      const nextCorrect = [validPositions, ...invalidParts]
        .filter((part, idx) => part !== "" || idx > 0)
        .join(",")
      const nextRow: ImportRow = {
        ...row,
        answers: nextAnswers,
        correct: nextCorrect,
        positionsOnly: true,
      }
      const next = initialSelection(nextRow)
      const nextChecked = checked.map((was, box) => was || next.checked[box]) as CheckedBoxes
      onRowChange(nextRow, nextChecked, next.bound)
      return
    }
    const nextRow = { ...row, answers: nextAnswers }
    const next = initialSelection(nextRow)
    onRowChange(nextRow, next.checked, next.bound)
  }

  const handleToggle = (index: number) => {
    const nextChecked = [...checked] as CheckedBoxes
    nextChecked[index] = !nextChecked[index]
    const nextCorrect = positionsFromChecked(row.answers, nextChecked)
    onRowChange({ ...row, correct: nextCorrect, positionsOnly: true }, nextChecked, true)
  }

  return (
    <section
      aria-labelledby={`${rowId}-heading`}
      className="space-y-3 py-4"
      data-testid={`import-fix-line-${row.line}`}
    >
      {isValid ? (
        <p
          id={`${rowId}-heading`}
          role="status"
          className="inline-flex items-center gap-1.5 rounded-lg bg-status-online-bg px-2.5 py-1 text-sm font-semibold text-status-online-text"
        >
          <Check className="size-4 shrink-0" aria-hidden />
          <span>{t("manager:quizz.csv.fixed", { line: row.line })}</span>
        </p>
      ) : (
        <p id={`${rowId}-heading`} className="text-sm font-semibold text-ink">
          {t("manager:quizz.csv.line", { line: row.line })}
        </p>
      )}

      <div>
        <label htmlFor={`${rowId}-question`} className="block text-sm font-medium text-ink-muted">
          {t("quizz:question.inputLabel")}
        </label>
        <textarea
          id={`${rowId}-question`}
          value={row.question}
          disabled={disabled}
          rows={Math.min(4, Math.max(1, row.question.split(/\r?\n/).length))}
          onChange={(event) => onRowChange({ ...row, question: event.target.value }, checked, ticked)}
          className={twMerge(
            fieldClasses,
            "mt-1 w-full resize-y px-3 placeholder:font-normal",
            errorField === "question" && "border-status-offline-text",
          )}
          aria-invalid={errorField === "question" || undefined}
          aria-describedby={errorField === "question" ? errorId : undefined}
          data-fix-focus={autoFocusField === "question" ? "true" : undefined}
        />
        {errorField === "question" && errorMessage}
      </div>

      <div className="space-y-2">
        {ANSWER_INDEXES.map((index) => {
          const answerField = `answer${index + 1}` as ImportField
          const answerId = `${rowId}-${answerField}`
          const isFieldError = errorField === answerField
          return (
            <div key={index}>
              <label htmlFor={answerId} className="block text-sm font-medium text-ink-muted">
                {t("quizz:answerInputLabel", { label: index + 1 })}
              </label>
              <div className="mt-1 flex flex-col gap-2 sm:flex-row sm:items-start">
                <div className="min-w-0 flex-1">
                  <textarea
                    id={answerId}
                    value={row.answers[index]}
                    disabled={disabled}
                    rows={Math.min(4, Math.max(1, row.answers[index].split(/\r?\n/).length))}
                    onChange={(event) => handleAnswerChange(index, event.target.value)}
                    className={twMerge(
                      fieldClasses,
                      "w-full resize-y px-3 placeholder:font-normal",
                      isFieldError && "border-status-offline-text",
                    )}
                    aria-invalid={isFieldError || undefined}
                    aria-describedby={isFieldError ? errorId : undefined}
                    data-fix-focus={autoFocusField === answerField ? "true" : undefined}
                  />
                  {isFieldError && errorMessage}
                </div>
                <div className="shrink-0">
                  <Checkbox
                    checked={checked[index]}
                    disabled={disabled}
                    onChange={() => handleToggle(index)}
                    label={t("manager:quizz.csv.markCorrect")}
                    aria-label={t("quizz:markAnswerCorrectLabel", { label: index + 1 })}
                    aria-invalid={errorField === "correct" || undefined}
                    aria-describedby={errorField === "correct" ? errorId : undefined}
                    data-fix-focus={autoFocusField === "correct" && index === 0 ? "true" : undefined}
                  />
                </div>
              </div>
            </div>
          )
        })}
        {errorField === "correct" && errorMessage}
      </div>

      <div>
        <label htmlFor={`${rowId}-time`} className="block text-sm font-medium text-ink-muted">
          {t("quizz:question.config.timings")}
        </label>
        <Input
          id={`${rowId}-time`}
          type="text"
          inputMode="numeric"
          value={row.time}
          disabled={disabled}
          onChange={(event) => onRowChange({ ...row, time: event.target.value }, checked, ticked)}
          className={clsx("mt-1 w-28", errorField === "time" && "border-status-offline-text")}
          aria-invalid={errorField === "time" || undefined}
          aria-describedby={errorField === "time" ? errorId : undefined}
          data-fix-focus={autoFocusField === "time" ? "true" : undefined}
        />
        {errorField === "time" && errorMessage}
      </div>
    </section>
  )
}

export default ImportRowFix
