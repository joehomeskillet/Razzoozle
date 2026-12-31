import { STAGE_READING } from "@razzoozle/web/features/game/utils/answers"
import { sliderMidpoint } from "@razzoozle/web/features/game/utils/slider"
import { useTranslation } from "react-i18next"
import { gameValueFormat } from "../../utils/score"

export default function SliderInput({ min, max, unit, stage }: { min: number; max: number; unit?: string; stage?: boolean }) {
  const { i18n } = useTranslation()
  const format = gameValueFormat(i18n?.language)
  const midpoint = sliderMidpoint(min, max)
  return (
    <div className={`flex w-full flex-col items-center gap-4 ${stage ? "my-auto" : "mx-auto max-w-5xl px-4 pt-1 phone-sideways:gap-0 phone-sideways:pt-0"}`}>
      {/* The scale has a mark above each of its three numbers. */}
      <div aria-hidden className={`relative flex h-[6vh] w-full justify-between ${stage ? "*:bg-ink" : "*:bg-scene-fg-muted"}`}>
        <span className="absolute inset-x-0 top-1/2 h-[1vh] -translate-y-1/2" />
        {[min, midpoint, max].map((mark, index) => <span key={index} data-mark={mark} className="w-[1vh]" />)}
      </div>
      <div className={`order-last grid w-full grid-cols-3 gap-2 wrap-anywhere tabular-nums font-bold ${stage ? "text-stage-title text-ink" : `text-game-fg ${STAGE_READING}`}`}>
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
    </div>
  )
}
