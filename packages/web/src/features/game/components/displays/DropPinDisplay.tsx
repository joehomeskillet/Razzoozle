import type { ManagerStatusDataMap } from "@razzoozle/common/types/game/status"
import { useReveal } from "@razzoozle/web/features/game/animation/presets"
import { dropPinAnswer, DropPinReveal } from "@razzoozle/web/features/game/components/stage/DropPinReveal"
import { ANSWER_TILE_SURFACE, STAGE_RIGHT_MARK } from "@razzoozle/web/features/game/utils/answers"
import { Check } from "lucide-react"
import { motion } from "motion/react"
import { useTranslation } from "react-i18next"
import { usePinImageFailure } from "../answers/imageContain"

interface Props {
  dropPin?: ManagerStatusDataMap["SHOW_RESPONSES"]["dropPin"]
  media?: { url: string }
  correctAnswer?: string
  correctHotspotIndex?: number | null
  stage?: boolean
}

/**
 * Displays the drop-pin image and correct location label.
 * Renders nothing if none of media.url, correctAnswer, or correctHotspotIndex are present.
 */
export function DropPinDisplay({
  dropPin,
  media,
  correctAnswer,
  correctHotspotIndex,
  stage,
}: Props) {
  const { t } = useTranslation()
  const reveal = useReveal()
  const { imageFailed, onImageError } = usePinImageFailure(media?.url || undefined)

  if (dropPin) return <DropPinReveal {...dropPin} stage={stage} />

  if (imageFailed) return (
    <p role="alert" className="font-semibold text-field-ink text-sm lg:text-stage-label">
      {t("game:dropPin.imageFailed")}
    </p>
  )

  if (!media?.url && !correctAnswer && correctHotspotIndex == null) {
    return null
  }

  if (stage) {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-3 text-stage-label text-field-ink">
        <p className="flex items-center gap-2 font-semibold">
          <Check aria-hidden className={STAGE_RIGHT_MARK} />
          {t("game:dropPin.correctLocation")}
          {correctAnswer && ` · ${dropPinAnswer(correctAnswer, t)}`}
        </p>
        {media?.url && (
          <img src={media.url} alt="" className="min-h-0 w-full flex-1 object-contain" onError={onImageError} />
        )}
      </div>
    )
  }

  return (
    <motion.div
      className={`flex w-full flex-col items-center gap-3 p-4 text-center ${ANSWER_TILE_SURFACE}`}
      variants={reveal.item()}
      transition={reveal.spring}
    >
      {media?.url && (
        <img
          src={media.url}
          alt={t("game:dropPin.correctLocation")}
          className="max-h-[40vh] max-w-full rounded-theme border-2 border-hairline object-contain"
          onError={onImageError}
        />
      )}
      <p className="text-sm font-semibold text-field-ink lg:text-stage-label">
        {t("game:dropPin.correctLocation")}
      </p>
      {correctAnswer && (
        <span className="inline-flex items-center rounded-theme border-2 border-hairline bg-state-correct px-2.75 py-1.75 text-lg font-bold text-state-correct-text md:text-xl lg:text-stage-value">
          {dropPinAnswer(correctAnswer, t)}
        </span>
      )}
    </motion.div>
  )
}
