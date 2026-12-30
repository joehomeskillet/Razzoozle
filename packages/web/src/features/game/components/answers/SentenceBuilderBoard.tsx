import { mathToPlain } from "@razzoozle/common/utils/mathText"
import { RichText } from "@razzoozle/web/components/RichText"
import clsx from "clsx"
import { useTranslation } from "react-i18next"
import { useGameAudience } from "@razzoozle/web/features/game/audience"
import { ANSWERS_COLORS, ANSWER_CHIP, ANSWER_TILE_SURFACE, PRESS_FEEDBACK } from "@razzoozle/web/features/game/utils/answers"
import { StageAction } from "@razzoozle/web/features/game/components/stage/QuestionStage"
import SubmitButton from "./SubmitButton"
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

  if (useGameAudience() !== "player") {
    return (
      <ul role="list" className="mx-auto flex w-full max-w-6xl flex-wrap justify-center gap-3 px-4 pb-8">
        {value.bank.map((chip) => (
          <li key={chip.id} className={clsx(ANSWER_CHIP, "max-w-full text-center wrap-anywhere", ANSWERS_COLORS[chip.originalIndex % ANSWERS_COLORS.length])}>
            {chip.text.includes("\\(") ? <span><RichText text={chip.text} /></span> : chip.text}
          </li>
        ))}
      </ul>
    )
  }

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
          "flex min-h-[52px] flex-wrap content-start items-center gap-2 rounded-theme border border-dashed border-hairline p-2.5 shadow-flat sm:min-h-[64px] sm:p-4",
          feedback == null
            ? disabled ? "bg-surface-3 text-ink-muted" : "bg-surface text-ink-subtle"
            : feedback.correct
              ? "bg-state-correct text-state-correct-text"
              : "bg-state-wrong text-state-wrong-text",
        )}
        {...(isSolo && { "data-testid": "solo-sentence-builder-answer-bar" })}
      >
        {value.placed.length === 0 ? (
          <p className="text-sm lg:text-stage-label">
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
                ANSWER_CHIP,
                disabled
                  ? "cursor-not-allowed bg-surface-3 text-ink-muted"
                  : [ANSWERS_COLORS[chip.originalIndex % ANSWERS_COLORS.length], PRESS_FEEDBACK],
              )}
              aria-label={t("game:sentenceBuilder.removeChunk", {
                defaultValue: "Remove {{chunk}}",
                chunk: mathToPlain(chip.text),
              })}
            >
              {chip.text.includes("\\(") ? <span><RichText text={chip.text} /></span> : chip.text}
            </button>
          ))
        )}
      </div>

      {/* Word bank */}
      <div
        className={clsx(ANSWER_TILE_SURFACE, "p-2.5 sm:p-4")}
        {...(isSolo && { "data-testid": "solo-sentence-builder-bank" })}
      >
        <p className="mb-1.5 text-sm font-semibold text-game-fg sm:mb-2 lg:text-stage-label">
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
                ANSWER_CHIP,
                disabled
                  ? "cursor-not-allowed bg-surface-3 text-ink-muted"
                  : [ANSWERS_COLORS[chip.originalIndex % ANSWERS_COLORS.length], PRESS_FEEDBACK],
              )}
              aria-label={t("game:sentenceBuilder.addChunk", {
                defaultValue: "Add {{chunk}}",
                chunk: mathToPlain(chip.text),
              })}
            >
              {chip.text.includes("\\(") ? <span><RichText text={chip.text} /></span> : chip.text}
            </button>
          ))}
        </div>
      </div>

      {/* Submit button */}
      <StageAction>
        <SubmitButton
          onClick={onSubmit}
          disabled={disabled || !isComplete}
          testId={isSolo ? "solo-sentence-builder-submit" : "sentence-submit"}
        >
          {t("game:sentenceBuilder.submit")}
        </SubmitButton>
      </StageAction>
    </div>
  )
}
