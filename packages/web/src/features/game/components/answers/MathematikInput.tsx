import Button from "@razzoozle/web/components/Button"
import { useGameAudience } from "@razzoozle/web/features/game/audience"
import { StageAction } from "@razzoozle/web/features/game/components/stage/QuestionStage"
import type { AnswerViewProps } from "@razzoozle/web/features/game/components/answers/types"
import { ANSWER_TILE_SURFACE } from "@razzoozle/web/features/game/utils/answers"
import { isComposingKey } from "@razzoozle/web/features/game/utils/isComposingKey"
import SubmitButton from "@razzoozle/web/features/game/components/answers/SubmitButton"
import clsx from "clsx"
import { useTranslation } from "react-i18next"

interface MathematikInputProps extends AnswerViewProps<string> {
  /** Decimals hint (Solo mode only) */
  decimalsHint?: string
}

export default function MathematikInput({
  value,
  onChange,
  onSubmit,
  disabled,
  feedback,
  testIdPrefix: _testIdPrefix,
  decimalsHint,
}: MathematikInputProps) {
  const { t } = useTranslation()
  const player = useGameAudience() === "player"
  // A lone minus is not an answer yet.
  const empty = value.replace("-", "").trim().length === 0

  return (
    <div className="mx-auto mb-3 flex w-full max-w-xl flex-col gap-4 px-4 pt-1">
      <div className="flex gap-2">
        <input
          data-testid="mathematik-input"
          type="text"
          inputMode="decimal"
          value={value}
          onChange={(e) => {
            let val = e.target.value
            // Accept both comma and point, display with point
            val = val.replace(",", ".")
            onChange(val)
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !isComposingKey(e) && !empty) {
              onSubmit()
            }
          }}
          disabled={disabled}
          placeholder={decimalsHint || t("game:typeAnswerPlaceholder")}
          aria-label={t("game:mathematik.inputAria")}
          autoFocus
          className={clsx(
            ANSWER_TILE_SURFACE,
            "w-full min-w-0 flex-1 px-5 py-4 text-center text-2xl font-semibold tabular-nums max-sm:placeholder:text-base text-[color:var(--game-fg)] placeholder:text-ink-subtle focus:border-[var(--border-hairline)] focus:ring-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] disabled:bg-surface-3 disabled:text-ink-muted disabled:opacity-100 disabled:placeholder:text-ink-muted md:text-3xl lg:py-6",
            feedback &&
              (feedback.correct
                ? "ring-2 ring-[var(--state-correct)]"
                : "ring-2 ring-[var(--state-wrong)]"),
          )}
        />
        {/* The number pad of an iPhone has no minus key. Always there, so that it
            does not give a negative solution away. */}
        {player && (
          <Button
            type="button"
            variant="stage"
            className="min-w-14 shrink-0 rounded-[var(--radius-theme)] text-2xl"
            aria-label={t("game:mathematik.toggleSign")}
            disabled={disabled}
            // Keeps the focus in the field, and with it the keyboard open.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onChange(value.startsWith("-") ? value.slice(1) : `-${value}`)}
            data-testid="mathematik-sign"
          >
            ±
          </Button>
        )}
      </div>
      <StageAction className="max-w-xl flex-col px-4">
        <SubmitButton
          onClick={onSubmit}
          disabled={disabled || empty}
          testId="mathematik-submit"
        >
          {t("game:submitAnswer")}
        </SubmitButton>
      </StageAction>
    </div>
  )
}
