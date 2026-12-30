import { StageAction } from "@razzoozle/web/features/game/components/stage/QuestionStage"
import { STAGE_READING } from "@razzoozle/web/features/game/utils/answers"
import type { AnswerViewProps } from "@razzoozle/web/features/game/components/answers/types"
import SubmitButton from "@razzoozle/web/features/game/components/answers/SubmitButton"
import {
  sliderDefaultStep,
  sliderMidpoint,
} from "@razzoozle/web/features/game/utils/slider"
import { useTranslation } from "react-i18next"
import { gameValueFormat } from "../../utils/score"
import clsx from "clsx"
import { useLayoutEffect, useRef, useState } from "react"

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
  const { t, i18n } = useTranslation()
  const format = gameValueFormat(i18n?.language)
  // Label under the centre of the track, not the start value: no step here.
  const midpoint = sliderMidpoint(min, max)
  const boardRef = useRef<HTMLDivElement>(null)
  const rangeRef = useRef<HTMLInputElement>(null)
  const submitRef = useRef<HTMLDivElement>(null)
  // Value, slider and button in one row, for a window too low to stack them.
  const [oneRow, setOneRow] = useState(false)

  /** The digits of the value and the whole slider are on screen, not under the button or a bar. */
  const inView = () => {
    const board = boardRef.current!
    const { left, width, bottom } = rangeRef.current!.getBoundingClientRect()
    // Measured inside the space around the digits and the thumb: that may be cut off.
    return [board.getBoundingClientRect().top + 12, bottom - 4].every((y) =>
      board.contains(document.elementFromPoint(left + width / 2, y)))
  }

  /**
   * Centres value and slider in the room above the button. Only the stage scrolls:
   * scrollIntoView would also move the clipped page around it, for good.
   */
  const showSlider = () => {
    const board = boardRef.current!
    for (let node = board.parentElement; node; node = node.parentElement) {
      if (!/auto|scroll/.test(getComputedStyle(node).overflowY)) continue
      const { top, bottom } = node.getBoundingClientRect()
      const end = oneRow ? bottom : submitRef.current!.getBoundingClientRect().top
      node.scrollTop +=
        (board.getBoundingClientRect().top + rangeRef.current!.getBoundingClientRect().bottom - top - end) / 2
    }
  }

  // Below a long question the button is in view and the slider may not be. Then
  // the tap shows the slider instead of sending a value the child has not seen.
  const handleSubmit = () => {
    if (!inView()) {
      showSlider()
      if (inView()) return
      // The bar with the button covers it. In one row the button is never in view alone.
      if (!oneRow) {
        setOneRow(true)
        return
      }
    }
    onSubmit()
  }

  // The button has moved from the bar into the row: keep the focus on it.
  useLayoutEffect(() => {
    if (!oneRow) return
    showSlider()
    submitRef.current!.querySelector("button")!.focus({ preventScroll: true })
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- only when the row appears
  }, [oneRow])

  const label = submitted
    ? "game:slider.submitted"
    : sending
      ? "game:sending"
      : disabled ? "common:reconnecting" : "game:slider.submit"
  const submitButton = (
    <div ref={submitRef}>
      <SubmitButton
        onClick={handleSubmit}
        disabled={disabled}
        testId={`${testIdPrefix}slider-submit`}
      >
        {oneRow || label === "common:reconnecting"
          ? <span className="max-lg:-mx-4 max-lg:block max-lg:text-sm max-lg:leading-7">{t(label)}</span>
          : t(label)}
      </SubmitButton>
    </div>
  )

  return (
    <div ref={boardRef} className={clsx(
      "mx-auto flex w-full items-center px-4",
      readOnly ? "max-w-5xl" : "mb-4 max-w-2xl",
      oneRow ? "flex-wrap gap-x-2" : "flex-col gap-4 pt-1 phone-sideways:gap-0 phone-sideways:pt-0",
    )}>
      {/* Slider value display */}
      {!readOnly && <div
        data-testid="slider-value-display"
        className={clsx(
          "rounded-theme text-center font-bold tabular-nums text-game-fg",
          oneRow ? "max-w-28 text-2xl leading-tight wrap-anywhere" : "px-4 text-5xl phone-sideways:text-3xl lg:text-[clamp(3rem,8vh,8rem)]",
          feedback && (feedback.correct ? "ring-2 ring-state-correct" : "ring-2 ring-state-wrong"),
        )}
      >
        {format(value)}
        {unit && <span className="text-[0.6em] font-medium">{` ${unit}`}</span>}
      </div>}

      {/* Slider input */}
      {readOnly ? (
        // The scale has a mark above each of its three numbers.
        <div aria-hidden className="relative flex h-[6vh] w-full justify-between *:rounded-full *:bg-scene-fg-muted">
          <span className="absolute inset-x-0 top-1/2 h-[1vh] -translate-y-1/2" />
          {[min, midpoint, max].map((mark, index) => <span key={index} data-mark={mark} className="w-[1vh]" />)}
        </div>
      ) : <input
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
        aria-valuetext={`${format(value)}${unit ? ` ${unit}` : ""}`}
        className={clsx(
          "quiz-range accent-primary h-11 cursor-pointer appearance-none rounded-full bg-transparent disabled:cursor-not-allowed disabled:bg-surface-3 disabled:text-ink-muted",
          oneRow ? "min-w-0 flex-1" : "w-full",
        )}
      />}

      {/* Min/Mid/Max labels */}
      <div className={clsx(
        "order-last grid w-full grid-cols-3 gap-2 wrap-anywhere tabular-nums",
        readOnly ? `font-bold text-game-fg ${STAGE_READING}` : "text-sm font-semibold text-scene-fg-muted lg:text-stage-label",
      )}>
        <span className="text-left">
          {format(min)}
          {unit ? ` ${unit}` : ""}
        </span>
        <span className="text-center">{format(midpoint)}</span>
        <span className="text-right">
          {format(max)}
          {unit ? ` ${unit}` : ""}
        </span>
      </div>

      {/* Submit button */}
      {!readOnly && (oneRow ? submitButton : <StageAction>{submitButton}</StageAction>)}
    </div>
  )
}
