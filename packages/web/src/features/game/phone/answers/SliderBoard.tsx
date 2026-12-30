import { sliderGridValue } from "@razzoozle/common/utils/slider"
import Button from "@razzoozle/web/components/Button"
import { sliderDefaultStep, sliderMidpoint } from "@razzoozle/web/features/game/utils/slider"
import clsx from "clsx"
import { useSyncExternalStore, type CSSProperties } from "react"
import { useTranslation } from "react-i18next"
import { ANSWER_CONTROL } from "../../utils/answers"
import { gameValueFormat } from "../../utils/score"
import { FitText } from "../FitText"
import { AnswerBoard, AnswerHint, AnswerPlace } from "../PhoneQuestionBoard"
import type { PhoneAnswerProps } from "./types"

const adjustmentKeys = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"])

function subscribeToResize(notify: () => void) {
  window.addEventListener("resize", notify)
  return () => window.removeEventListener("resize", notify)
}

export function SliderBoard(props: PhoneAnswerProps) {
  const { question, value, locked, verdict, prefix } = props
  const { t, i18n } = useTranslation()
  const { min = 0, max = 100, step = sliderDefaultStep(min, max), unit } = question
  const scoreSize = useSyncExternalStore(subscribeToResize, () => window.innerHeight >= 700 ? 60 : 46, () => 60)
  const draft = typeof value === "number" && Number.isFinite(value) ? value : null
  const position = draft ?? sliderMidpoint(min, max, step)
  const format = gameValueFormat(i18n.language)
  const withUnit = (n: number) => `${format(n)}${unit ? ` ${unit}` : ""}`
  const percent = max > min ? 100 * (position - min) / (max - min) : 0
  const track = draft === null ? undefined : {
    "--quiz-range-track": `linear-gradient(to right, var(--color-secondary) ${percent}%, var(--border-hairline) ${percent}%)`,
  }

  const changePosition = (input: HTMLInputElement) => {
    const value = Number.isFinite(input.valueAsNumber) ? input.valueAsNumber : Number(input.value)
    if (Number.isFinite(value)) props.onChange(value)
  }

  const move = (direction: -1 | 1) => {
    const lastTick = Math.floor((max - min) / step + 1e-9)
    const tick = Math.max(0, Math.min(lastTick, Math.round((position - min) / step)))
    props.onChange(sliderGridValue(min, step, Math.max(0, Math.min(lastTick, tick + direction))))
  }

  return <AnswerBoard
    above={<>
      {draft === null
        ? !verdict && <AnswerPlace className="phone-score min-w-32 self-start" />
        : <div data-testid="slider-value-display">
          <FitText as="p" className="phone-score px-1 tabular-nums" text={withUnit(draft)} max={scoreSize} min={32} />
        </div>}
      {!verdict && <AnswerHint>{t("game:phone.typing.moveSlider")}</AnswerHint>}
    </>}
    below={<>
      <div className="flex items-center gap-2">
        <Button type="button" size="icon" variant="stage" className={clsx("shrink-0 text-2xl", ANSWER_CONTROL)} aria-label={t("game:phone.typing.sliderDecrease")}
          disabled={locked} onClick={() => move(-1)}>−</Button>
        <input type="range" className="quiz-range h-11 min-w-0 flex-1 bg-transparent" style={locked ? undefined : track as CSSProperties}
          data-testid={`${prefix}slider-input`} min={min} max={max} step={step} value={position} disabled={locked}
          aria-label={t("game:sliderAnswerLabel")} aria-valuetext={draft === null ? t("game:phone.typing.sliderUntouched") : withUnit(draft)}
          onChange={event => changePosition(event.currentTarget ?? event.target)}
          onClick={event => { if (draft === null) changePosition(event.currentTarget) }}
          onPointerUp={event => {
            if (event.pointerType === "touch" && !locked && draft === null) changePosition(event.currentTarget)
          }}
          onKeyUp={event => {
            // At a stop, the native control emits no change event.
            if (draft === null && adjustmentKeys.has(event.key)) changePosition(event.currentTarget)
          }} />
        <Button type="button" size="icon" variant="stage" className={clsx("shrink-0 text-2xl", ANSWER_CONTROL)} aria-label={t("game:phone.typing.sliderIncrease")}
          disabled={locked} onClick={() => move(1)}>+</Button>
      </div>
      <div className={clsx("flex justify-between gap-2 text-base tabular-nums", !verdict && "text-scene-fg-muted")}>
        <span>{withUnit(min)}</span><span className="text-end">{withUnit(max)}</span>
      </div>
    </>}
    bar={<>
      {draft === null && <span>{t("game:phone.typing.sliderUntouched")}</span>}
      <Button type="button" className="phone-button ml-auto disabled:bg-surface-3 disabled:text-ink-muted disabled:opacity-100"
        data-testid={`${prefix}slider-submit`} disabled={locked || draft === null}
        onClick={() => { if (!locked && draft !== null) props.onSubmit(draft) }}>
        {t("game:phone.typing.submit")}
      </Button>
    </>}
  />
}
