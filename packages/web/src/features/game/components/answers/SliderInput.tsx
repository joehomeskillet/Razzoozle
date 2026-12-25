import { StageAction } from "@razzoozle/web/features/game/components/stage/QuestionStage"
import type { AnswerViewProps } from "@razzoozle/web/features/game/components/answers/types"
import SubmitButton from "@razzoozle/web/features/game/components/answers/SubmitButton"
import {
  sliderDefaultStep,
  sliderMidpoint,
} from "@razzoozle/web/features/game/utils/slider"
import { useTranslation } from "react-i18next"
import clsx from "clsx"

interface SliderInputProps extends AnswerViewProps<number> {
  min: number
  max: number
  step?: number
  unit?: string
  // The server has the answer.
  submitted: boolean
  // The answer is on its way. `disabled` without either means no connection.
  sending: boolean
  readOnly?: boolean
}

export default function SliderInput({
  value,
  onChange,
  onSubmit,
  disabled,
  submitted,
  sending,
  min,
  max,
  step = sliderDefaultStep(min, max),
  unit,
  readOnly = false,
  feedback,
  testIdPrefix = "",
}: SliderInputProps) {
  const { t } = useTranslation()
  // Label under the centre of the track, not the start value: no step here.
  const midpoint = sliderMidpoint(min, max)

  return (
    <div className="mx-auto mb-4 flex w-full max-w-2xl flex-col items-center gap-4 px-4">
      {/* Slider value display */}
      {!readOnly && <div
        data-testid="slider-value-display"
        aria-live="polite"
        className={clsx(
          "text-5xl font-bold text-[color:var(--game-fg)] [font-variant-numeric:tabular-nums_slashed-zero]",
          testIdPrefix === "solo-" && "drop-shadow-lg",
          feedback && (
            feedback.correct
              ? "ring-2 ring-[var(--state-correct)]"
              : "ring-2 ring-[var(--state-wrong)]"
          ),
          "lg:text-[clamp(3rem,8vh,8rem)]"
        )}
      >
        {value}
        {unit ? ` ${unit}` : ""}
      </div>}

      {/* Slider input */}
      {readOnly ? <div className="h-1 w-full rounded-full bg-surface-5 supports-[color:color-mix(in_oklab,black,white)]:bg-field-ink/20" /> : <input
        data-testid={`${testIdPrefix}slider-input`}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label={t("game:sliderAnswerLabel", {
          defaultValue: "Answer value",
        })}
        aria-valuetext={`${value}${unit ? ` ${unit}` : ""}`}
        className="quiz-range accent-primary h-3 w-full cursor-pointer appearance-none rounded-full bg-surface-4 supports-[color:color-mix(in_oklab,black,white)]:bg-[color:var(--color-field-ink)]/5 disabled:cursor-not-allowed lg:h-[clamp(0.75rem,1.5vh,1.5rem)]"
      />}

      {/* Min/Mid/Max labels */}
      <div className="flex w-full justify-between text-sm font-semibold text-[color:var(--game-fg)]/70 lg:text-[clamp(1rem,2.5vh,2rem)]">
        <span>
          {min}
          {unit ? ` ${unit}` : ""}
        </span>
        <span>{midpoint}</span>
        <span>
          {max}
          {unit ? ` ${unit}` : ""}
        </span>
      </div>

      {/* Submit button */}
      {!readOnly && <StageAction className="max-w-2xl flex-col items-center px-4">
        <SubmitButton
          onClick={onSubmit}
          disabled={disabled}
          testId={`${testIdPrefix}slider-submit`}
        >
          {submitted
            ? t("game:slider.submitted")
            : sending
              ? t("game:sending")
              : disabled
                ? t("common:reconnecting")
                : t("game:slider.submit")}
        </SubmitButton>
      </StageAction>}
    </div>
  )
}
