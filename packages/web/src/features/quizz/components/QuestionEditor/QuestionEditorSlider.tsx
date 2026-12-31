import { sliderNearestTarget, sliderToleranceRange, type SliderPrecision } from "@razzoozle/common/utils/slider"
import Button from "@razzoozle/web/components/Button"
import Input from "@razzoozle/web/components/Input"
import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import clsx from "clsx"
import { type ChangeEvent, useId } from "react"
import { useTranslation } from "react-i18next"
import { EditorCard } from "./editorParts"
import { useDecimalInput } from "./useDecimalInput"

const precisionOptions = [
  ["exact", "exact"],
  [undefined, "about"],
  ["rough", "rough"],
] as const satisfies readonly (readonly [SliderPrecision | undefined, string])[]

type SliderField = "min" | "max" | "correct" | "step" | "unit"
type SliderIssue = { field: string; message: string }

/** Settings and solution for an estimate. */
export default function QuestionEditorSlider({ issue }: { issue?: SliderIssue }) {
  const { currentQuestion, currentIndex, updateQuestion } = useQuizzEditor()
  const { t } = useTranslation("quizz")
  const id = useId()
  const { min, max, correct, step, precision } = currentQuestion
  const errors: Partial<Record<SliderField, string>> = {}
  const write = (field: SliderField, value: number | undefined) => updateQuestion(currentIndex, { [field]: value })
  const increment = step != null && step > 0 ? step : 1
  const numbers = {
    correct: useDecimalInput(correct, value => write("correct", value), { allowNegative: true, increment }),
    min: useDecimalInput(min, value => write("min", value), { allowNegative: true, increment }),
    max: useDecimalInput(max, value => write("max", value), { allowNegative: true, increment }),
    // The optional step may be empty. An unreadable step must still fail save validation.
    step: useDecimalInput(step, value => write("step", value), { invalidValue: 0 }),
  }

  // Use the same range and f64 limits as the write validators.
  if (min != null && max != null) {
    if (min >= max) errors.min = "errors:quizz.sliderRange"
    else if (correct != null && (correct < min || correct > max)) errors.correct = "errors:quizz.sliderCorrect"
    if (step != null && min < max && step - (max - min) > 4 * Number.EPSILON * step) {
      errors.step = "errors:quizz.sliderStepRange"
    }
  }
  if (step != null && step <= 0) errors.step = "errors:quizz.sliderStepPositive"
  for (const field of ["min", "max", "correct", "step"] as const) {
    if (numbers[field].invalid) errors[field] = field === "step" ? "errors:quizz.sliderStepPositive" : "errors:quizz.sliderMissing"
    if (Math.abs(currentQuestion[field] ?? 0) > Number.MAX_SAFE_INTEGER) {
      errors[field] = "errors:quizz.sliderBounds"
    }
  }

  const validScale = min != null && max != null && correct != null && !Object.keys(errors).length
  const accepted = validScale ? sliderToleranceRange(min, max, correct, step, precision) : undefined
  const nearest = validScale ? sliderNearestTarget(min, max, correct, step) : undefined
  const acceptedId = `${id}-accepted`
  const offGridId = `${id}-off-grid`

  const fieldInput = (field: SliderField) => {
    const message = errors[field] ?? (issue?.field === field ? issue.message : undefined)
    const messageId = message ? `${id}-${field}-error` : undefined
    return (
      <div className="flex min-w-0 flex-col gap-1">
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-ink-muted">{t(`quizz:slider.${field}`)}</span>
          <Input
            {...(field === "unit" ? {
              value: currentQuestion.unit ?? "",
              placeholder: t("quizz:slider.unitPlaceholder"),
              onChange: ({ target }: ChangeEvent<HTMLInputElement>) => updateQuestion(currentIndex, { unit: target.value }),
            } : numbers[field].input)}
            name={field}
            data-issue-path={field}
            aria-invalid={message ? true : undefined}
            aria-describedby={clsx(messageId, field === "correct" && accepted && acceptedId,
              field === "correct" && nearest !== undefined && offGridId) || undefined}
            className="w-full aria-invalid:border-status-offline-text"
          />
        </label>
        {message && (
          <p id={messageId} role="alert" className="text-sm font-medium text-status-offline-text">{t(message)}</p>
        )}
      </div>
    )
  }

  return (
    <EditorCard title={t("quizz:slider.title")}>
      <div className="grid grid-cols-2 gap-2">
        {fieldInput("correct")}
        {fieldInput("unit")}
      </div>
      <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
        <div role="group" aria-labelledby={`${id}-precision`} className="flex flex-wrap gap-1">
          <p id={`${id}-precision`} className="w-full text-sm font-medium text-ink-muted">{t("quizz:slider.precision")}</p>
          {precisionOptions.map(([value, label]) => (
            <Button
              key={label}
              type="button"
              variant="secondary"
              size="sm"
              aria-pressed={precision === value}
              className="aria-pressed:border-brand-primary aria-pressed:bg-accent-tint aria-pressed:text-accent-contrast"
              onClick={() => updateQuestion(currentIndex, { precision: value })}
            >
              {t(`quizz:slider.${label}`)}
            </Button>
          ))}
        </div>
        <p id={acceptedId} aria-live="polite" className="text-sm font-semibold text-ink">
          {accepted && (accepted.min === accepted.max
            ? t("quizz:slider.acceptedExact", { value: accepted.min })
            : t("quizz:slider.acceptedRange", accepted))}
        </p>
      </div>
      {nearest !== undefined && (
        <p id={offGridId} role="status" className="rounded-lg bg-status-pending-bg px-3 py-1.5 text-sm font-medium text-status-pending-text">
          {t("quizz:slider.offGridHint", { value: nearest })}
        </p>
      )}
      <div role="group" aria-labelledby={`${id}-scale`} className="flex flex-col gap-1">
        <p id={`${id}-scale`} className="text-sm font-medium text-ink-muted">{t("quizz:slider.scale")}</p>
        <div className="grid grid-cols-3 gap-2">
          {fieldInput("min")}
          {fieldInput("max")}
          {fieldInput("step")}
        </div>
      </div>
    </EditorCard>
  )
}
