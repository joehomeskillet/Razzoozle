import { ShapeIcon } from "@razzoozle/web/features/game/components/AnswerButton"
import { useGameAudience } from "@razzoozle/web/features/game/audience"
import { ANSWER_TILE_SURFACE, answerColor } from "@razzoozle/web/features/game/utils/answers"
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
  const player = useGameAudience() === "player"
  const Option = player ? "button" : "div"

  const levels: Array<{ id: ConfidenceLevel; label: string }> = [
    {
      id: "high",
      label: t("game:confidence.high", { defaultValue: "100% sicher" }),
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
        "mx-auto flex w-full flex-col gap-3",
        // On the stage the answers stand on the ground, like the tiles of a choice.
        player ? [ANSWER_TILE_SURFACE, "mb-4 max-w-4xl p-4"] : "max-w-7xl px-2 lg:max-w-[85vw]",
        className,
      )}
      data-testid={`${testIdPrefix}confidence-container`}
    >
      {player && (
        <span className="text-center text-sm font-semibold text-game-fg lg:text-stage-label">
          {t("game:confidence.prompt", { defaultValue: "Wie sicher bist du?" })}
        </span>
      )}

      <div
        className="grid grid-cols-3 gap-2 sm:gap-3"
        role={player ? "radiogroup" : undefined}
        aria-label={player ? t("game:confidence.prompt", { defaultValue: "Wie sicher bist du?" }) : undefined}
      >
        {levels.map((item, index) => {
          const isSelected = value === item.id

          return (
            <Option
              key={item.id}
              {...(player && {
                type: "button",
                role: "radio",
                "aria-checked": isSelected,
                disabled,
                onClick: () => !disabled && onChange(item.id),
              })}
              className={clsx(
                "flex min-w-0 items-center justify-center rounded-theme px-2 py-2 font-bold wrap-anywhere hyphens-auto",
                player
                  ? "min-h-14 flex-col gap-1 border border-hairline text-base enabled:hover:inset-ring-1 enabled:hover:inset-ring-field-ink disabled:cursor-not-allowed sm:flex-row sm:gap-3 sm:px-4 lg:py-4 lg:text-stage-value"
                  : "min-h-[16vh] gap-[1vw] border-2 border-ink text-stage-answer leading-tight",
                player && disabled
                  ? "bg-surface-3 text-ink-muted"
                  : answerColor(index),
                player && isSelected && "ring-4 ring-ink",
              )}
              data-testid={`${testIdPrefix}confidence-option-${item.id}`}
            >
              <ShapeIcon colorIndex={index} className={player ? "size-5 shrink-0 lg:size-9" : "size-[2.85vw] shrink-0"} />
              <span className="min-w-0">{item.label}</span>
            </Option>
          )
        })}
      </div>
    </div>
  )
}
