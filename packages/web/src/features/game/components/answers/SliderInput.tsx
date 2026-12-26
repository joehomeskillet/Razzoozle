import { StageAction } from "@razzoozle/web/features/game/components/stage/QuestionStage"
import type { AnswerViewProps } from "@razzoozle/web/features/game/components/answers/types"
import SubmitButton from "@razzoozle/web/features/game/components/answers/SubmitButton"
import {
  sliderDefaultStep,
  sliderMidpoint,
} from "@razzoozle/web/features/game/utils/slider"
import { useTranslation } from "react-i18next"
import clsx from "clsx"
import { useRef } from "react"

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
  const boardRef = useRef<HTMLDivElement>(null)
  const rangeRef = useRef<HTMLInputElement>(null)
  const shownAtRef = useRef<number>(null)

  /** The digits of the value and the whole slider are on screen, not under the button or a bar. */
  const inView = () => {
    const board = boardRef.current!
    const { left, width, bottom } = rangeRef.current!.getBoundingClientRect()
    // Measured inside the space around the digits and the thumb: that may be cut off.
    return [board.getBoundingClientRect().top + 12, bottom - 4].every((y) =>
      board.contains(document.elementFromPoint(left + width / 2, y)))
  }

  // Below a long question the button is in view and the slider may not be. Then
  // the tap shows the slider instead of sending a value the child has not seen.
  // In a window too low for all of it the second tap sends.
  const handleSubmit = () => {
    if (!inView()) {
      rangeRef.current!.scrollIntoView({ block: "center" })
      const { top } = rangeRef.current!.getBoundingClientRect()
      if (inView() || top !== shownAtRef.current) {
        shownAtRef.current = top
        return
      }
    }
    onSubmit()
  }

  return (
    <div ref={boardRef} className="mx-auto mb-4 flex w-full max-w-2xl flex-col items-center gap-4 px-4 pt-1 phone-sideways:gap-0 phone-sideways:pt-0">
      {/* Slider value display */}
      {!readOnly && <div
        data-testid="slider-value-display"
        className={clsx(
          "rounded-theme px-4 text-center text-5xl font-bold tabular-nums text-game-fg phone-sideways:text-3xl lg:text-[clamp(3rem,8vh,8rem)]",
          feedback && (feedback.correct ? "ring-2 ring-state-correct" : "ring-2 ring-state-wrong"),
        )}
      >
        {value}
        {unit && <span className="text-[0.6em] font-medium">{` ${unit}`}</span>}
      </div>}

      {/* Slider input */}
      {readOnly ? <div className="h-1 w-full rounded-full bg-surface-5 supports-[color:color-mix(in_oklab,black,white)]:bg-field-ink/20" /> : <input
        ref={rangeRef}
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
        className="quiz-range accent-primary h-11 w-full cursor-pointer appearance-none rounded-full bg-transparent disabled:cursor-not-allowed disabled:bg-surface-3 disabled:text-ink-muted"
      />}

      {/* Min/Mid/Max labels */}
      <div className="grid w-full grid-cols-3 gap-2 text-sm font-semibold wrap-anywhere tabular-nums text-game-fg/70 lg:text-stage-label">
        <span className="text-left">
          {min}
          {unit ? ` ${unit}` : ""}
        </span>
        <span className="text-center">{midpoint}</span>
        <span className="text-right">
          {max}
          {unit ? ` ${unit}` : ""}
        </span>
      </div>

      {/* Submit button */}
      {!readOnly && <StageAction>
        <SubmitButton
          onClick={handleSubmit}
          disabled={disabled}
          testId={`${testIdPrefix}slider-submit`}
        >
          {submitted
            ? t("game:slider.submitted")
            : sending
              ? t("game:sending")
              : disabled
                ? <span className="max-lg:-mx-4 max-lg:block max-lg:text-sm max-lg:leading-7">{t("common:reconnecting")}</span>
                : t("game:slider.submit")}
        </SubmitButton>
      </StageAction>}
    </div>
  )
}
