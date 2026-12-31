import { motion } from "motion/react"
import { useTranslation } from "react-i18next"
import { useReveal } from "@razzoozle/web/features/game/animation/presets"
import { AnswerRevealPanel } from "@razzoozle/web/features/game/components/stage/AnswerRevealPanel"

interface Props {
  correctOrder?: string[]
  items?: Array<{ id: string; label: string }>
  stage?: boolean
}

export const SequencingDisplay = ({
  correctOrder,
  items,
  stage,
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
      className="w-full"
      variants={reveal.item()}
      transition={reveal.spring}
    >
      <AnswerRevealPanel stage={stage} numbered variant="chips" title={t("game:sequencing.correctOrder")} chips={orderedLabels} />
    </motion.div>
  )
}
