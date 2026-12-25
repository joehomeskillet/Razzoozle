import Input from "@razzoozle/web/components/Input"
import { useConfigField } from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorConfig/ConfigField"
import clsx from "clsx"
import { useEffect, useId, useState, type KeyboardEvent } from "react"
import { flushSync } from "react-dom"
import { useTranslation } from "react-i18next"

interface Props {
  value: number
  min?: number
  max?: number
  onChange: (_value: number) => void
  id?: string
  name?: string
  "aria-label"?: string
  "aria-invalid"?: boolean
  "aria-describedby"?: string
}

const ConfigNumberInput = ({
  value,
  min,
  max,
  onChange,
  id,
  name,
  "aria-label": ariaLabel,
  "aria-invalid": externalInvalid,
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
  const notInteger = hasValue && !Number.isInteger(num)
  const isInvalid = belowMin || aboveMax || notInteger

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
      : notInteger
        ? t("quizz:question.config.wholeSeconds")
        : null

  const describedBy =
    [field?.descriptionId, hint ? hintId : undefined, externalDescribedBy]
      .filter(Boolean)
      .join(" ") || undefined

  // Keep the raw input visible while typing. Only valid seconds propagate.
  const handleChange = (raw: string) => {
    setInput(raw)

    const parsed = Number(raw)

    if (raw === "" || !Number.isInteger(parsed)) {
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

    if (input === "" || !Number.isInteger(parsed)) {
      setInput(String(value))

      return
    }

    const clamped = Math.min(max ?? parsed, Math.max(min ?? parsed, parsed))

    if (clamped !== value) {
      onChange(clamped)
    }

    setInput(String(clamped))
  }

  // The editor saves on Ctrl/Cmd+S without a blur. Its window listener runs
  // after this one and must already see the committed value.
  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
      flushSync(handleBlur)
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <Input
        id={id ?? field?.inputId}
        name={name}
        variant="sm"
        type="number"
        min={min}
        max={max}
        step={1}
        value={input}
        aria-label={ariaLabel}
        aria-invalid={isInvalid || externalInvalid || undefined}
        aria-describedby={describedBy}
        onChange={(e) => handleChange(e.target.value)}
        onBlur={handleBlur}
        onKeyDown={handleKeyDown}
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
