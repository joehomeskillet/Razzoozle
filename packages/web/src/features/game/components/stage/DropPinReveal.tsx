import type { DropPinRevealData } from "@razzoozle/common/types/game/status"
import clsx from "clsx"
import type { TFunction } from "i18next"
import { Check } from "lucide-react"
import { useRef, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { useGameAudience } from "../../audience"
import { RIGHT_MARK, STAGE_RIGHT_MARK } from "../../utils/answers"
import { pinBoxToFrame, useObjectContainBox, usePinImageFailure } from "../answers/imageContain"

type DropPinZone = DropPinRevealData["hotspots"][number]
type DropPinPoint = NonNullable<DropPinRevealData["playerPin"]>

type DropPinRevealProps = DropPinRevealData & {
  className?: string
  stage?: boolean
}

// Older servers sent a count instead of geometry. Keep authored labels intact.
export function dropPinAnswer(answer: string, t: TFunction): string {
  const count = /^(\d+) zone\(s\)$/.exec(answer)
  return count ? t("quizz:preview.zoneCount", { count: Number(count[1]) }) : answer
}

function isInside(pin: DropPinPoint, zone: DropPinZone): boolean {
  return (
    pin.x >= zone.x &&
    pin.x <= zone.x + zone.w &&
    pin.y >= zone.y &&
    pin.y <= zone.y + zone.h
  )
}

/**
 * Reusable drop-pin reveal visual (presenter + player): theme-framed image with
 * the correct hotspot zone(s) highlighted and an optional player pin overlay.
 */
export function DropPinReveal({
  imageUrl,
  hotspots,
  hotspotSpace = "frame",
  playerPin,
  className,
  stage,
}: DropPinRevealProps): ReactNode {
  const { t } = useTranslation()
  const player = useGameAudience() === "player"
  const frameRef = useRef<HTMLDivElement>(null)
  const { content, frame, ready, measure } = useObjectContainBox(frameRef, imageUrl)
  const { imageFailed, onImageError } = usePinImageFailure(imageUrl)
  const pin = ready && playerPin ? pinBoxToFrame(hotspotSpace, content, frame, playerPin) : null
  const pinCorrect = playerPin && hotspots.some((zone) => isInside(playerPin, zone))
  const containerClass = clsx("mx-auto flex w-full flex-col gap-3",
    stage ? "min-h-0 flex-1" : "max-w-2xl", !stage && !player && "lg:max-w-[min(49vw,87vh)]", className)

  if (imageFailed) return (
    <div className={containerClass} data-testid="drop-pin-reveal">
      <p role="alert" className={clsx("font-semibold text-field-ink", stage ? "text-stage-label" : "text-center text-sm md:text-xl")}>
        {t("game:dropPin.imageFailed")}
      </p>
    </div>
  )

  return (
    <div className={containerClass} data-testid="drop-pin-reveal">
      <p className={clsx(
        "flex items-center gap-2 font-semibold text-field-ink",
        stage ? "shrink-0 text-stage-label" : [
          "justify-center text-center text-sm md:text-xl",
          player ? "lg:text-[clamp(1.25rem,2.2vh,1.75rem)]" : "lg:text-stage-label",
        ],
      )}>
        <Check aria-hidden className={stage ? STAGE_RIGHT_MARK : RIGHT_MARK} />
        {t("game:dropPin.correctLocation")}
        {" · "}
        {t("quizz:preview.zoneCount", { count: hotspots.length })}
      </p>
      <div className={clsx("overflow-hidden bg-surface",
        stage ? "flex min-h-0 flex-1 justify-center" : "rounded-theme border-2 border-hairline")}>
        <div ref={frameRef} className={clsx("relative", !stage ? "aspect-video w-full"
          : hotspotSpace === "frame" ? "my-auto aspect-video h-full max-h-[calc((100vw_-_2_*_var(--stage-pad))_*_9_/_16)]" : "size-full")}>
          <img src={imageUrl} alt="" className="h-full w-full object-contain" draggable={false} onLoad={measure} onError={onImageError} />
          {ready && hotspots.map((zone, index) => (
            <div
              key={index}
              className="pointer-events-none absolute border-2 border-state-correct"
              style={pinBoxToFrame(hotspotSpace, content, frame, zone)}
              data-testid={`drop-pin-reveal-zone-${index}`}
            >
              <span className="absolute inset-0 bg-state-correct opacity-20" />
            </div>
          ))}
          {pin && (
            <div
              className={clsx(
                "pointer-events-none absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-answer-text",
                pinCorrect ? "bg-state-correct" : "bg-state-wrong",
              )}
              style={{ left: pin.left, top: pin.top }}
              data-testid="drop-pin-reveal-pin"
            />
          )}
        </div>
      </div>
      {playerPin && (
        <p className="sr-only">
          {t(hotspotSpace === "image" ? "game:dropPin.pinPosition" : "game:dropPin.pinPositionFrame", {
            x: Math.round(playerPin.x * 100),
            y: Math.round(playerPin.y * 100),
          })}
        </p>
      )}
    </div>
  )
}
