import { Minus, Plus } from "lucide-react"
import { useTranslation } from "react-i18next"

export type SlotDraft = {
  options: string[]
  correctIndex: number
}

type Props = {
  slot: SlotDraft
  groupIndex: number
  onChange: (next: SlotDraft) => void
  i18nPrefix?: "fillBlank" | "matching"
  testIdPrefix?: string
}

/** Shared options + correctIndex picker for fill-blank and matching editors. */
export function QuestionEditorSlotOptions({
  slot,
  groupIndex,
  onChange,
  i18nPrefix = "fillBlank",
  testIdPrefix = "slot",
}: Props) {
  const { t } = useTranslation("quizz")
  const options = slot.options.length >= 2 ? slot.options : ["", ""]

  const setOption = (idx: number, value: string) => {
    const next = options.slice()
    next[idx] = value
    onChange({
      options: next,
      correctIndex: Math.min(slot.correctIndex, next.length - 1),
    })
  }

  const addOption = () => {
    if (options.length >= 12) return
    onChange({ options: [...options, ""], correctIndex: slot.correctIndex })
  }

  const removeOption = (idx: number) => {
    if (options.length <= 2) return
    const next = options.filter((_, i) => i !== idx)
    let correctIndex = slot.correctIndex
    if (idx === correctIndex) correctIndex = 0
    else if (idx < correctIndex) correctIndex -= 1
    onChange({ options: next, correctIndex: Math.min(correctIndex, next.length - 1) })
  }

  return (
    <fieldset className="flex min-w-0 flex-col gap-2 rounded-lg border border-line bg-surface-2 p-3">
      <legend className="sr-only">
        {t(`quizz:${i18nPrefix}.groupLegend`, { index: groupIndex + 1 })}
      </legend>
      <span className="text-xs font-semibold uppercase tracking-wide text-ink-subtle">
        {t(`quizz:${i18nPrefix}.optionsLabel`, { defaultValue: "Options" })}
      </span>
      {options.map((opt, idx) => (
        <div key={idx} className="flex items-center gap-2">
          <label className="flex size-11 shrink-0 cursor-pointer items-center justify-center">
            <input
              type="radio"
              name={`${testIdPrefix}-correct`}
              checked={slot.correctIndex === idx}
              onChange={() => onChange({ options, correctIndex: idx })}
              aria-label={t(`quizz:${i18nPrefix}.correctOption`, { index: idx + 1 })}
              className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
              data-testid={`${testIdPrefix}-correct-${idx}`}
            />
          </label>
          <input
            type="text"
            value={opt}
            onChange={(e) => setOption(idx, e.target.value)}
            placeholder={t(`quizz:${i18nPrefix}.optionPlaceholder`, {
              defaultValue: "Option",
            })}
            className="min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 text-sm text-ink aria-invalid:outline-2 aria-invalid:outline-offset-2 aria-invalid:outline-status-offline-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
            data-testid={`${testIdPrefix}-opt-${idx}`}
          />
          <button
            type="button"
            onClick={() => removeOption(idx)}
            disabled={options.length <= 2}
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg border border-line bg-status-offline-bg text-status-offline-text transition-colors enabled:hover:bg-danger-hover disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
            aria-label={t(`quizz:${i18nPrefix}.removeOption`, { index: idx + 1 })}
          >
            <Minus className="h-4 w-4" />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={addOption}
        disabled={options.length >= 12}
        className="inline-flex min-h-11 items-center justify-center gap-1 rounded-lg border border-dashed border-line text-sm font-medium text-ink-muted transition-colors enabled:hover:bg-surface-3 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
        data-testid={`${testIdPrefix}-add-opt`}
      >
        <Plus className="h-4 w-4" />
        {t(`quizz:${i18nPrefix}.optionPlaceholder`, { defaultValue: "Option" })}
      </button>
    </fieldset>
  )
}

export default QuestionEditorSlotOptions
