import { motion } from "motion/react"
import { useTranslation } from "react-i18next"
import { useReveal } from "@razzoozle/web/features/game/animation/presets"
import { AnswerRevealPanel } from "../stage/AnswerRevealPanel"
import { formatGameSolution, gameValueFormat } from "../../utils/score"

interface Props {
  correctAnswer?: string | number
  stage?: boolean
}

export const MathematikWortartenDisplay = ({
  correctAnswer,
  stage,
}: Props) => {
  const { t, i18n } = useTranslation()
  const reveal = useReveal()

  if (!correctAnswer) {
    return null
  }

  const value = formatGameSolution(correctAnswer, gameValueFormat(i18n?.language))
  if (stage) return <AnswerRevealPanel stage variant="number" text={value} />

  return (
    <motion.div
      className="flex flex-col items-center gap-3"
      variants={reveal.container()}
      initial="hidden"
      animate="visible"
    >
      <motion.div
        variants={reveal.item()}
        transition={reveal.spring}
        className="text-lg font-semibold text-scene-fg-muted lg:text-stage-value"
      >
        {t("game:reveal.correctAnswer")}
      </motion.div>
      <motion.div
        variants={reveal.item()}
        transition={reveal.spring}
        className="text-center text-6xl font-bold wrap-anywhere text-game-fg lg:text-[clamp(4rem,10vh,10rem)]"
      >
        {value}
      </motion.div>
    </motion.div>
  )
}
