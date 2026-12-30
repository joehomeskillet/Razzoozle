import type { DropPinRevealData } from "@razzoozle/common/types/game/status"
import { MapPin } from "lucide-react"
import { useRef } from "react"
import { useTranslation } from "react-i18next"
import { pinBoxToFrame, useObjectContainBox } from "../../../components/answers/imageContain"

export function PinSolution({ imageUrl, hotspots, hotspotSpace = "frame", playerPin }: DropPinRevealData) {
  const { t } = useTranslation()
  const image = useRef<HTMLDivElement>(null)
  const { content, frame, ready, measure } = useObjectContainBox(image, imageUrl)
  const pin = ready && playerPin && pinBoxToFrame(hotspotSpace, content, frame, playerPin)

  return (
    <div data-testid="drop-pin-reveal">
      <div ref={image} className="relative mx-auto aspect-video w-full max-w-lg overflow-hidden rounded-theme bg-surface [@media(max-height:479px)]:max-w-64">
        <img src={imageUrl} alt="" className="h-full w-full object-contain" onLoad={measure} />
        {ready && hotspots.map((zone, index) => (
          <span
            key={index}
            aria-hidden
            className="absolute border-2 border-board-right ring-1 ring-surface"
            style={pinBoxToFrame(hotspotSpace, content, frame, zone)}
            data-testid={`drop-pin-reveal-zone-${index}`}
          >
            <span className="absolute inset-0 bg-board-right opacity-15" />
          </span>
        ))}
        {pin && (
          <MapPin
            aria-hidden
            className="absolute size-8 fill-ink text-surface"
            style={{ left: pin.left, top: pin.top, transform: "translate(-50%, -100%)" }}
            data-testid="drop-pin-reveal-pin"
          />
        )}
      </div>
      <span className="sr-only">
        {hotspots.map(({ x, y, w, h }) => t("game:phone.result.zonePosition", {
          x: Math.round((x + w / 2) * 100), y: Math.round((y + h / 2) * 100),
        })).join(". ")}
        {playerPin && " "}
        {playerPin && t(hotspotSpace === "image" ? "game:dropPin.pinPosition" : "game:dropPin.pinPositionFrame", {
          x: Math.round(playerPin.x * 100), y: Math.round(playerPin.y * 100),
        })}
      </span>
    </div>
  )
}
