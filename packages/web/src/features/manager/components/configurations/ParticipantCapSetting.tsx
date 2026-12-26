import Input from "@razzoozle/web/components/Input"
import Select from "@razzoozle/web/components/Select"
import LabelRow from "@razzoozle/web/components/ui/LabelRow"
import clsx from "clsx"
import { useId, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"

// A string holds an invalid custom draft. Only an explicit unlimited choice is null.
export type ParticipantCapDraft = number | null | string

export interface ParticipantCapSettingProps {
  value?: ParticipantCapDraft
  onChange: (cap: ParticipantCapDraft) => void
  disabled?: boolean
  testIdPrefix?: string
  className?: string
}

const PRESET_VALUES = new Set<number | null>([null, 25, 50, 100, 200])

export function ParticipantCapSetting({
  value = null,
  onChange,
  disabled = false,
  testIdPrefix = "",
  className,
}: ParticipantCapSettingProps) {
  const { t } = useTranslation()
  const errorId = useId()
  const invalid = typeof value === "string"
  const isCustom =
    invalid || (value != null && value > 0 && !PRESET_VALUES.has(value))
  const [customMode, setCustomMode] = useState(isCustom)

  const selectValue = useMemo(() => {
    if (customMode || isCustom) return "custom"
    if (value == null || value === 0) return "unlimited"
    return String(value)
  }, [customMode, isCustom, value])

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value
    const cap = Number(raw)
    onChange(Number.isInteger(cap) && cap >= 1 && cap <= 200 ? cap : raw)
  }

  return (
    <div
      className={clsx("min-w-0", className)}
      data-testid={`${testIdPrefix}participant-cap-setting`}
      data-variant="compact"
    >
      <LabelRow
        label={t("manager:cap.title", { defaultValue: "Teilnehmer-Limit" })}
        htmlFor={`${testIdPrefix}cap-select`}
      >
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Select
            id={`${testIdPrefix}cap-select`}
            value={selectValue}
            disabled={disabled}
            data-testid={`${testIdPrefix}participant-cap-select`}
            className="min-w-[8rem] flex-1 sm:w-auto"
            onChange={(e) => {
              const v = e.target.value
              if (v === "unlimited") {
                setCustomMode(false)
                onChange(null)
              } else if (v === "custom") {
                setCustomMode(true)
                if (!isCustom) {
                  onChange(30)
                }
              } else {
                setCustomMode(false)
                onChange(Number(v))
              }
            }}
          >
            <option value="unlimited">
              {t("manager:cap.unlimited", { defaultValue: "Unbegrenzt" })}
            </option>
            <option value="25">25</option>
            <option value="50">50</option>
            <option value="100">100</option>
            <option value="200">200</option>
            <option value="custom">
              {t("manager:cap.custom", { defaultValue: "Benutzerdefiniert" })}
            </option>
          </Select>
          {(customMode || isCustom) && (
            <Input
              type="number"
              min={1}
              max={200}
              value={value ?? ""}
              onChange={handleInputChange}
              disabled={disabled}
              className="w-24 min-h-11"
              data-testid={`${testIdPrefix}participant-cap-input`}
              aria-invalid={invalid || undefined}
              aria-describedby={invalid ? errorId : undefined}
              aria-label={t("manager:cap.custom", {
                defaultValue: "Benutzerdefiniert",
              })}
            />
          )}
        </div>
        {invalid && (
          <p id={errorId} className="mt-1 text-sm text-status-offline-text">
            {t("manager:cap.invalid")}
          </p>
        )}
      </LabelRow>
    </div>
  )
}
