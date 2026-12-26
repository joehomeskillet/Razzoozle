/**
 * RoundRecapStrip — the per-round recap strip.
 *
 * Renders up to three compact `RoundRecapCard`s on the per-round Result screen.
 * The strip owns the
 * first-appearance reveal (container stagger + per-card item variants), while
 * each Card stays presentational (its own optional pulse is reserved for
 * explicit re-emphasis elsewhere — not used here, so no `highlight` is passed).
 *
 * Motion: `motion/react` only, via `useReveal()` — opacity/transform only, no
 * `layout` prop, total under ~3s (default stagger + spring settle). Reduced
 * motion is handled by `useReveal` (stagger → 0, opacity-only fallback).
 *
 * Old SHOW_RESULT payloads omit `roundRecap`. An empty array indicates a
 * completed round without awards.
 */

import type { RoundRecapAward } from "@razzoozle/common/types/game"
import { useReveal } from "@razzoozle/web/features/game/animation/presets"
import { motion } from "motion/react"
import { useTranslation } from "react-i18next"
import RoundRecapCard from "./RoundRecapCard"

interface Props {
  awards: RoundRecapAward[]
}

const RoundRecapStrip = ({ awards }: Props) => {
  const { t } = useTranslation()
  const reveal = useReveal()

  const list = awards.slice(0, 3)

  return (
    <div className="mt-4 flex w-full flex-col items-center gap-3">
      <h3 className="text-lg font-bold text-field-ink">
        {t("game:roundRecap.title")}
      </h3>
      {list.length === 0 && <p className="text-sm text-ink-subtle">{t("game:roundRecap.noAwards")}</p>}

      <motion.div
        variants={reveal.container()}
        initial="hidden"
        animate="visible"
        className="flex w-full max-w-md flex-col gap-2"
      >
        {list.map((award) => (
          <motion.div
            key={award.key}
            variants={reveal.item()}
            transition={reveal.spring}
            className="flex"
          >
            <RoundRecapCard award={award} />
          </motion.div>
        ))}
      </motion.div>
    </div>
  )
}

export default RoundRecapStrip
