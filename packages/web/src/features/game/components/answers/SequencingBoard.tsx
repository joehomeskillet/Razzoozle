import { mathToPlain } from "@razzoozle/common/utils/mathText"
import { RichText } from "@razzoozle/web/components/RichText"
import clsx from "clsx"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { useGameAudience, useStickyActions } from "@razzoozle/web/features/game/audience"
import { ANSWERS_COLORS, ANSWER_CHIP, ANSWER_TILE_SURFACE, PRESS_FEEDBACK } from "@razzoozle/web/features/game/utils/answers"
import {
  StageAction,
  useHasActionRowPortal,
} from "@razzoozle/web/features/game/components/stage/QuestionStage"
import SubmitButton from "./SubmitButton"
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

export function SequencingBoard({
  value,
  onChange,
  onSubmit,
  disabled,
  feedback,
  testIdPrefix = "",
}: Props) {
  const { t } = useTranslation()
  const player = useGameAudience() === "player"
  const isSolo = testIdPrefix === "solo-"
  const hasPortal = useHasActionRowPortal()
  useStickyActions(player && !hasPortal)
  // Use the supplied shuffle. Sorting the IDs can reveal the authored order.
  const [colors] = useState(() => new Map(
    [...value.placed, ...value.bank].map((chip, index) => [chip.id, ANSWERS_COLORS[index % ANSWERS_COLORS.length]]),
  ))

  if (!player) {
    return (
      <ul role="list" className="mx-auto flex w-full max-w-6xl flex-wrap justify-center gap-3 px-4 pb-8">
        {value.bank.map((chip) => (
          <li key={chip.id} className={clsx(ANSWER_CHIP, "max-w-full text-center wrap-anywhere", colors.get(chip.id))}>
            <span><RichText text={chip.label} /></span>
          </li>
        ))}
      </ul>
    )
  }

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
          "flex min-h-[52px] flex-wrap content-start items-center gap-2 rounded-theme border border-dashed border-hairline p-2.5 shadow-flat sm:min-h-[64px] sm:p-4",
          feedback == null
            ? disabled ? "bg-surface-3 text-ink-muted" : "bg-surface text-ink-subtle"
            : feedback.correct
              ? "bg-state-correct text-state-correct-text"
              : "bg-state-wrong text-state-wrong-text",
        )}
        {...(isSolo && { "data-testid": "solo-sequencing-answer-bar" })}
      >
        {value.placed.length === 0 ? (
          <p className="text-sm lg:text-stage-label">
            {feedback ? t("game:reveal.noAnswer") : t("game:sequencing.tapHint")}
          </p>
        ) : (
          value.placed.map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => handlePlacedChipClick(chip.id)}
              disabled={disabled}
              {...(isSolo && { "data-testid": `solo-sequencing-placed-${chip.id}` })}
              className={clsx(
                ANSWER_CHIP,
                disabled
                  ? "cursor-not-allowed bg-surface-3 text-ink-muted"
                  : [colors.get(chip.id), PRESS_FEEDBACK],
              )}
              aria-label={t("game:sequencing.removeItem", {
                label: mathToPlain(chip.label),
              })}
            >
              <span><RichText text={chip.label} /></span>
            </button>
          ))
        )}
      </div>

      {/* Item bank */}
      <div
        className={clsx(ANSWER_TILE_SURFACE, "p-2.5 sm:p-4")}
        {...(isSolo && { "data-testid": "solo-sequencing-bank" })}
      >
        <p className="mb-1.5 text-sm font-semibold text-game-fg sm:mb-2 lg:text-stage-label">
          {t("game:sequencing.itemBank")} ({value.bank.length})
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
                ANSWER_CHIP,
                disabled
                  ? "cursor-not-allowed bg-surface-3 text-ink-muted"
                  : [colors.get(chip.id), PRESS_FEEDBACK],
              )}
              aria-label={t("game:sequencing.addItem", {
                label: mathToPlain(chip.label),
              })}
            >
              <span><RichText text={chip.label} /></span>
            </button>
          ))}
        </div>
      </div>

      {/* Submit button */}
      <div
        data-testid="answer-actions"
        // Negative margins cancel the padding; below sm it also restores the 12px
        // gap to the board that the tighter gap-2 there takes away.
        className="sticky bottom-0 z-10 -mx-4 -mt-2 -mb-1 bg-scene-bg px-4 pt-3 pb-1 empty:hidden sm:pt-2"
      >
        <StageAction>
          <SubmitButton
            onClick={onSubmit}
            disabled={disabled || !isComplete}
            testId={isSolo ? "solo-sequencing-submit" : "sequencing-submit"}
          >
            {t("game:sequencing.submit")}
          </SubmitButton>
        </StageAction>
      </div>
    </div>
  )
}
