import { ShapeIcon } from "@razzoozle/web/features/game/components/AnswerButton"
import { answerColor } from "@razzoozle/web/features/game/utils/answers"
import clsx from "clsx"
import { useTranslation } from "react-i18next"

export type ConfidenceLevel = "high" | "medium" | "low"

export interface ConfidenceSelectorProps {
  value?: ConfidenceLevel
  onChange: (level: ConfidenceLevel) => void
  disabled?: boolean
  testIdPrefix?: string
  className?: string
}

export function ConfidenceSelector({
  value,
  onChange,
  disabled = false,
  testIdPrefix = "",
  className,
}: ConfidenceSelectorProps) {
  const { t } = useTranslation()

  const levels: Array<{ id: ConfidenceLevel; label: string }> = [
    {
      id: "high",
      label: t("game:confidence.high", { defaultValue: "100% Sicher" }),
    },
    {
      id: "medium",
      label: t("game:confidence.medium", { defaultValue: "Unsicher" }),
    },
    {
      id: "low",
      label: t("game:confidence.low", { defaultValue: "Geraten" }),
    },
  ]

  return (
    <div
      className={clsx(
        "mx-auto mb-4 flex w-full max-w-4xl flex-col gap-3 rounded-[var(--radius-theme)] border border-[var(--border-hairline)] bg-[var(--surface)] p-4 shadow-[var(--shadow-flat)]",
        className,
      )}
      data-testid={`${testIdPrefix}confidence-container`}
    >
      <span className="text-center text-sm font-semibold text-[color:var(--game-fg)] lg:text-[clamp(1rem,2.5vh,2rem)]">
        {t("game:confidence.prompt", { defaultValue: "Wie sicher bist du?" })}
      </span>

      <div
        className="grid grid-cols-3 gap-2 sm:gap-3"
        role="radiogroup"
        aria-label={t("game:confidence.prompt", { defaultValue: "Wie sicher bist du?" })}
      >
        {levels.map((item, index) => {
          const isSelected = value === item.id

          return (
            <button
              key={item.id}
              type="button"
              role="radio"
              aria-checked={isSelected}
              disabled={disabled}
              onClick={() => !disabled && onChange(item.id)}
              className={clsx(
                "flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-[var(--radius-theme)] border border-[var(--border-hairline)] px-2 py-2 text-base font-bold wrap-anywhere hyphens-auto enabled:hover:shadow-[var(--shadow-flat)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed sm:flex-row sm:gap-3 sm:px-4 lg:py-4 lg:text-[clamp(1.25rem,3vh,2.5rem)]",
                disabled && value !== undefined && !isSelected
                  ? "bg-surface-3 text-ink-muted"
                  : answerColor(index),
                isSelected && "ring-4 ring-[var(--color-primary)]",
              )}
              data-testid={`${testIdPrefix}confidence-option-${item.id}`}
            >
              <ShapeIcon colorIndex={index} className="size-5 shrink-0 lg:size-9" />
              <span className="min-w-0">{item.label}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
