import type { ManagerStatusDataMap } from "@razzoozle/common/types/game/status"
import { useReveal } from "@razzoozle/web/features/game/animation/presets"
import { dropPinAnswer, DropPinReveal } from "@razzoozle/web/features/game/components/stage/DropPinReveal"
import { ANSWER_TILE_SURFACE } from "@razzoozle/web/features/game/utils/answers"
import { motion } from "motion/react"
import { useTranslation } from "react-i18next"

interface Props {
  dropPin?: ManagerStatusDataMap["SHOW_RESPONSES"]["dropPin"]
  media?: { url: string }
  correctAnswer?: string
  correctHotspotIndex?: number | null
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
}: Props) {
  const { t } = useTranslation()
  const reveal = useReveal()

  if (dropPin) return <DropPinReveal {...dropPin} />

  if (!media?.url && !correctAnswer && correctHotspotIndex == null) {
    return null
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
          className="max-h-[40vh] max-w-full rounded-theme border border-hairline object-contain"
        />
      )}
      <p className="text-sm font-semibold text-field-ink lg:text-stage-label">
        {t("game:dropPin.correctLocation")}
      </p>
      {correctAnswer && (
        <span className="inline-flex items-center rounded-theme border border-hairline bg-state-correct px-3 py-2 text-lg font-bold text-state-correct-text md:text-xl lg:text-stage-value">
          {dropPinAnswer(correctAnswer, t)}
        </span>
      )}
    </motion.div>
  )
}
