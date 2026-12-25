import clsx from "clsx"
import { useTranslation } from "react-i18next"
import { ANSWERS_COLORS, ANSWER_TILE_SURFACE } from "@razzoozle/web/features/game/utils/answers"
import { StageAction } from "@razzoozle/web/features/game/components/stage/QuestionStage"
import type { AnswerViewProps } from "./types"

interface Chip {
  text: string
  originalIndex: number
  id: string
}

interface SentenceBuilderValue {
  bank: Chip[]
  placed: Chip[]
}

type Props = AnswerViewProps<SentenceBuilderValue>

const PRESS_FEEDBACK = "transition-transform duration-150 active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100"

export default function SentenceBuilderBoard({
  value,
  onChange,
  onSubmit,
  disabled,
  feedback,
  testIdPrefix = "",
}: Props) {
  const { t } = useTranslation()
  const isSolo = testIdPrefix === "solo-"

  const handleBankChipClick = (chip: Chip) => {
    if (disabled) return
    onChange({
      bank: value.bank.filter(c => c.id !== chip.id),
      placed: [...value.placed, chip],
    })
  }

  const handlePlacedChipClick = (chipId: string) => {
    if (disabled) return
    const chip = value.placed.find(c => c.id === chipId)
    if (chip) {
      onChange({
        placed: value.placed.filter(c => c.id !== chipId),
        bank: [...value.bank, chip],
      })
    }
  }

  const isComplete = value.bank.length === 0

  return (
    <div className="mx-auto mb-2 flex w-full max-w-4xl flex-col gap-2 px-4 sm:mb-4 sm:gap-[var(--game-space-3)]">
      {/* Placed/answer area */}
      <div
        className={clsx(
          "flex min-h-[52px] flex-wrap content-start items-center gap-2 rounded-[var(--radius-theme)] border border-dashed border-[var(--border-hairline)] p-2.5 shadow-[var(--shadow-flat)] sm:min-h-[64px] sm:p-4",
          feedback == null
            ? disabled ? "bg-surface-3 text-ink-muted" : "bg-surface text-ink-subtle"
            : feedback.correct
              ? "bg-state-correct text-state-correct-text"
              : "bg-state-wrong text-state-wrong-text",
        )}
        {...(isSolo && { "data-testid": "solo-sentence-builder-answer-bar" })}
      >
        {value.placed.length === 0 ? (
          <p className="text-sm">
            {feedback
              ? t("game:reveal.noAnswer")
              : t("game:sentenceBuilder.tapHint", {
                  defaultValue: "Tap the words below to build your answer",
                })}
          </p>
        ) : (
          value.placed.map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => handlePlacedChipClick(chip.id)}
              disabled={disabled}
              {...(isSolo && { "data-testid": `solo-sentence-builder-placed-${chip.id}` })}
              className={clsx(
                "inline-flex min-h-11 min-w-11 items-center justify-center rounded-theme border border-hairline px-3 py-2 text-base font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary sm:px-4 sm:py-3 md:text-lg",
                disabled
                  ? "cursor-not-allowed bg-surface-3 text-ink-muted"
                  : [ANSWERS_COLORS[chip.originalIndex % ANSWERS_COLORS.length], PRESS_FEEDBACK],
              )}
              aria-label={t("game:sentenceBuilder.removeChunk", {
                defaultValue: "Remove {{chunk}}",
                chunk: chip.text,
              })}
            >
              {chip.text}
            </button>
          ))
        )}
      </div>

      {/* Word bank */}
      <div
        className={clsx(ANSWER_TILE_SURFACE, "p-2.5 sm:p-4")}
        {...(isSolo && { "data-testid": "solo-sentence-builder-bank" })}
      >
        <p className="mb-1.5 text-sm font-semibold text-[color:var(--game-fg)] sm:mb-2">
          {t("game:sentenceBuilder.wordBank", {
            defaultValue: "Word bank",
          })} ({value.bank.length})
        </p>
        <div className="flex flex-wrap gap-2">
          {value.bank.map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => handleBankChipClick(chip)}
              disabled={disabled}
              data-testid={isSolo ? `solo-sentence-builder-bank-${chip.id}` : `sentence-chunk-${chip.originalIndex}`}
              className={clsx(
                "inline-flex min-h-11 min-w-11 items-center justify-center rounded-theme border border-hairline px-3 py-2 text-base font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary sm:px-4 sm:py-3 md:text-lg",
                disabled
                  ? "cursor-not-allowed bg-surface-3 text-ink-muted"
                  : [ANSWERS_COLORS[chip.originalIndex % ANSWERS_COLORS.length], PRESS_FEEDBACK],
              )}
              aria-label={t("game:sentenceBuilder.addChunk", {
                defaultValue: "Add {{chunk}}",
                chunk: chip.text,
              })}
            >
              {chip.text}
            </button>
          ))}
        </div>
      </div>

      {/* Submit button */}
      <StageAction className="max-w-4xl flex-col px-4">
        <button
          type="button"
          onClick={onSubmit}
          disabled={disabled || !isComplete}
          data-testid={isSolo ? "solo-sentence-builder-submit" : "sentence-submit"}
          className={clsx(
            "button-primary bg-brand-primary rounded-[var(--radius-theme)] px-8 py-3 text-xl font-bold text-primary-contrast-text transition duration-150 motion-safe:enabled:active:scale-[0.97] motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary lg:px-12 lg:py-5 lg:text-[clamp(1.25rem,3vh,2.5rem)]",
          )}
        >
          {t("game:sentenceBuilder.submit")}
        </button>
      </StageAction>
    </div>
  )
}
