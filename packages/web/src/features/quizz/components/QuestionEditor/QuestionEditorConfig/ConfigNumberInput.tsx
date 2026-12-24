import Input from "@razzoozle/web/components/Input"
import { useConfigField } from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorConfig/ConfigField"
import clsx from "clsx"
import { useEffect, useId, useState } from "react"
import { useTranslation } from "react-i18next"

interface Props {
  value: number
  min?: number
  max?: number
  onChange: (_value: number) => void
  id?: string
  "aria-label"?: string
  "aria-describedby"?: string
}

const ConfigNumberInput = ({
  value,
  min,
  max,
  onChange,
  id,
  "aria-label": ariaLabel,
  "aria-describedby": externalDescribedBy,
}: Props) => {
  const { t } = useTranslation("quizz")
  const hintId = useId()
  const field = useConfigField()
  const [input, setInput] = useState(String(value))

  useEffect(() => {
    setInput(String(value))
  }, [value])

  const num = Number(input)
  const hasValue = input !== "" && !isNaN(num)
  const belowMin = hasValue && min !== undefined && num < min
  const aboveMax = hasValue && max !== undefined && num > max
  const isInvalid = belowMin || aboveMax

  const hint = belowMin
    ? t("quizz:question.config.rangeMin", {
        defaultValue: "Mindestens {{min}} Sekunden.",
        min,
      })
    : aboveMax
      ? t("quizz:question.config.rangeMax", {
          defaultValue: "Höchstens {{max}} Sekunden.",
          max,
        })
      : null

  const describedBy =
    [field?.descriptionId, hint ? hintId : undefined, externalDescribedBy]
      .filter(Boolean)
      .join(" ") || undefined

  // While typing we KEEP the raw value (even out of range) so the range hint
  // stays visible instead of flashing for a single frame. Only in-range edits
  // propagate live; the clamp happens on blur (handleBlur), which also re-syncs
  // the input to the committed value.
  const handleChange = (raw: string) => {
    setInput(raw)

    const parsed = Number(raw)

    if (raw === "" || isNaN(parsed)) {
      return
    }

    const outOfRange =
      (min !== undefined && parsed < min) ||
      (max !== undefined && parsed > max)

    if (outOfRange) {
      return
    }

    onChange(parsed)
  }

  // Commit on blur: clamp the typed value into range, push it up, and re-sync
  // the input. The effect above mirrors `value` back, so an in-range entry that
  // already matched stays put.
  const handleBlur = () => {
    const parsed = Number(input)

    if (input === "" || isNaN(parsed)) {
      setInput(String(value))

      return
    }

    const clamped = Math.min(max ?? parsed, Math.max(min ?? parsed, parsed))

    if (clamped !== value) {
      onChange(clamped)
    }

    setInput(String(clamped))
  }

  return (
    <div className="flex flex-col gap-1">
      <Input
        id={id ?? field?.inputId}
        variant="sm"
        type="number"
        min={min}
        max={max}
        value={input}
        aria-label={ariaLabel}
        aria-invalid={isInvalid || undefined}
        aria-describedby={describedBy}
        onChange={(e) => handleChange(e.target.value)}
        onBlur={handleBlur}
        className={clsx(
          "min-h-11 w-full",
          isInvalid && "border-[var(--danger-bg)]",
        )}
      />
      {hint && (
        <p
          id={hintId}
          role="alert"
          className="text-xs font-medium text-status-offline-text"
        >
          {hint}
        </p>
      )}
    </div>
  )
}

export default ConfigNumberInput
