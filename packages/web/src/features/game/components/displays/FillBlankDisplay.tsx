import { motion } from "motion/react"
import { useTranslation } from "react-i18next"
import { useReveal } from "@razzoozle/web/features/game/animation/presets"
import { AnswerRevealPanel } from "@razzoozle/web/features/game/components/stage/AnswerRevealPanel"

interface Props {
  correctOptions?: string[]
}

export const FillBlankDisplay = ({
  correctOptions,
}: Props) => {
  const { t } = useTranslation()
  const reveal = useReveal()

  if (!correctOptions?.length) {
    return null
  }

  return (
    <motion.div
      className="w-full"
      variants={reveal.item()}
      transition={reveal.spring}
    >
      <AnswerRevealPanel variant="chips" title={t("game:fillBlank.correctAnswers")} chips={correctOptions} />
    </motion.div>
  )
}
