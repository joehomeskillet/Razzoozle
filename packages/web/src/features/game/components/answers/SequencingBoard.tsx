import clsx from "clsx"
import { useTranslation } from "react-i18next"
import { useStickyActions } from "@razzoozle/web/features/game/audience"
import { ANSWERS_COLORS, ANSWER_TILE_SURFACE } from "@razzoozle/web/features/game/utils/answers"
import {
  StageAction,
  useHasActionRowPortal,
} from "@razzoozle/web/features/game/components/stage/QuestionStage"
import type { AnswerViewProps } from "./types"

export interface SequencingItem {
  label: string
  id: string
}

export interface SequencingBoardValue {
  bank: SequencingItem[]
  placed: SequencingItem[]
}

export type Props = AnswerViewProps<SequencingBoardValue>

const PRESS_FEEDBACK = "transition-transform duration-150 active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100"

export function SequencingBoard({
  value,
  onChange,
  onSubmit,
  disabled,
  feedback,
  testIdPrefix = "",
}: Props) {
  const { t } = useTranslation()
  const isSolo = testIdPrefix === "solo-"
  const hasPortal = useHasActionRowPortal()
  useStickyActions(!hasPortal)

  const handleBankChipClick = (chip: SequencingItem) => {
    if (disabled) return
    onChange({
      bank: value.bank.filter((c) => c.id !== chip.id),
      placed: [...value.placed, chip],
    })
  }

  const handlePlacedChipClick = (chipId: string) => {
    if (disabled) return
    const chip = value.placed.find((c) => c.id === chipId)
    if (chip) {
      onChange({
        placed: value.placed.filter((c) => c.id !== chipId),
        bank: [...value.bank, chip],
      })
    }
  }

  const isComplete = value.bank.length === 0

  return (
    <div
      className={clsx(
        "mx-auto flex w-full max-w-4xl flex-col gap-2 px-4 sm:gap-[var(--game-space-3)]",
        hasPortal && "mb-2 sm:mb-4",
      )}
    >
      {/* Placed/answer area */}
      <div
        className={clsx(
          "flex min-h-[52px] flex-wrap content-start items-center gap-2 rounded-[var(--radius-theme)] border border-dashed border-[var(--border-hairline)] p-2.5 shadow-[var(--shadow-flat)] sm:min-h-[64px] sm:p-4",
          feedback == null
            ? "bg-[var(--surface)]"
            : feedback.correct
              ? "bg-[var(--state-correct)]"
              : "bg-[var(--state-wrong)]",
        )}
        {...(isSolo && { "data-testid": "solo-sequencing-answer-bar" })}
      >
        {value.placed.length === 0 ? (
          <p className="text-sm text-[color:var(--game-fg)]/60">
            {t("game:sequencing.tapHint")}
          </p>
        ) : (
          value.placed.map((chip, idx) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => handlePlacedChipClick(chip.id)}
              disabled={disabled}
              {...(isSolo && { "data-testid": `solo-sequencing-placed-${chip.id}` })}
              className={clsx(
                "inline-flex min-h-11 min-w-11 items-center justify-center rounded-[var(--radius-theme)] border border-[var(--border-hairline)] px-3 py-2 text-base font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] sm:px-4 sm:py-3 md:text-lg",
                ANSWERS_COLORS[idx % ANSWERS_COLORS.length],
                !disabled && PRESS_FEEDBACK,
                disabled && "cursor-not-allowed",
              )}
              aria-label={t("game:sequencing.removeItem", {
                label: chip.label,
              })}
            >
              {chip.label}
            </button>
          ))
        )}
      </div>

      {/* Item bank */}
      <div
        className={clsx(ANSWER_TILE_SURFACE, "p-2.5 sm:p-4")}
        {...(isSolo && { "data-testid": "solo-sequencing-bank" })}
      >
        <p className="mb-1.5 text-sm font-semibold text-[color:var(--game-fg)] sm:mb-2">
          {t("game:sequencing.itemBank")}
        </p>
        <div className="flex flex-wrap gap-2">
          {value.bank.map((chip, idx) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => handleBankChipClick(chip)}
              disabled={disabled}
              data-testid={isSolo ? `solo-sequencing-bank-${chip.id}` : `sequencing-item-${idx}`}
              className={clsx(
                "inline-flex min-h-11 min-w-11 items-center justify-center rounded-[var(--radius-theme)] border border-[var(--border-hairline)] px-3 py-2 text-base font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] sm:px-4 sm:py-3 md:text-lg",
                ANSWERS_COLORS[idx % ANSWERS_COLORS.length],
                !disabled && PRESS_FEEDBACK,
                disabled && "cursor-not-allowed opacity-40 grayscale",
              )}
              aria-label={t("game:sequencing.addItem", {
                label: chip.label,
              })}
            >
              {chip.label}
            </button>
          ))}
        </div>
      </div>

      {/* Submit button */}
      <div
        data-testid="answer-actions"
        // Negative margins cancel the padding; below sm it also restores the 12px
        // gap to the board that the tighter gap-2 there takes away.
        className="sticky bottom-0 z-10 -mx-4 -mt-2 -mb-1 bg-field-cream px-4 pt-3 pb-1 empty:hidden sm:pt-2"
      >
        <StageAction className="max-w-4xl flex-col px-4">
          <button
            type="button"
            onClick={onSubmit}
            disabled={disabled || !isComplete}
            data-testid={isSolo ? "solo-sequencing-submit" : "sequencing-submit"}
            className={clsx(
              "min-h-11 w-full bg-[var(--color-primary)] rounded-[var(--radius-theme)] px-8 py-3 text-xl font-bold text-primary-contrast-text transition duration-150 enabled:hover:bg-primary-hover not-supports-[color:color-mix(in_srgb,black,white)]:enabled:hover:text-surface motion-safe:enabled:active:scale-[0.97] motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] lg:px-12 lg:py-5 lg:text-[clamp(1.25rem,3vh,2.5rem)]",
            )}
          >
            {t("game:sequencing.submit")}
          </button>
        </StageAction>
      </div>
    </div>
  )
}
