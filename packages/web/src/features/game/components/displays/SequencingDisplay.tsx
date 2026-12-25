import { motion } from "motion/react"
import { useTranslation } from "react-i18next"
import { useReveal } from "@razzoozle/web/features/game/animation/presets"

interface Props {
  correctOrder?: string[]
  items?: Array<{ id: string; label: string }>
}

export const SequencingDisplay = ({
  correctOrder,
  items,
}: Props) => {
  const { t } = useTranslation()
  const reveal = useReveal()

  if (!correctOrder?.length || !items?.length) {
    return null
  }

  // Map correctOrder (item ids) to their labels via items lookup
  const orderedLabels = correctOrder
    .map((itemId) => items.find((item) => item.id === itemId)?.label)
    .filter((label): label is string => label !== undefined)

  if (!orderedLabels.length) {
    return null
  }

  return (
    <motion.div
      className="w-full rounded-[var(--radius-theme)] border border-[var(--border-hairline)] bg-white p-4 text-center shadow-[var(--shadow-flat)]"
      variants={reveal.item()}
      transition={reveal.spring}
    >
      <p className="mb-2 text-sm font-semibold text-[color:var(--game-fg)]">
        {t("game:sequencing.correctOrder")}
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        {orderedLabels.map((label, i) => (
          <span
            key={`${label}-${i}`}
            className="text-state-correct-text inline-flex items-center rounded-[var(--radius-theme)] border border-[var(--border-hairline)] bg-[var(--state-correct)] px-3 py-2 text-lg font-bold md:text-xl lg:text-[clamp(1.25rem,3vh,2.5rem)]"
          >
            {label}
          </span>
        ))}
      </div>
    </motion.div>
  )
}
