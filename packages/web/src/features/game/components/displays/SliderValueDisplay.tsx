import { motion } from "motion/react"
import { useTranslation } from "react-i18next"
import { useReveal } from "@razzoozle/web/features/game/animation/presets"
import { AnswerRevealPanel } from "../stage/AnswerRevealPanel"
import { formatGameSolution, gameValueFormat } from "../../utils/score"

interface Props {
  correct: number | string
  unit?: string
  averageGuess?: number | null
  stage?: boolean
}

export const SliderValueDisplay = ({
  correct,
  unit,
  averageGuess,
  stage,
}: Props) => {
  const { t, i18n } = useTranslation()
  const format = gameValueFormat(i18n?.language)
  const reveal = useReveal()
  const value = formatGameSolution(correct ?? "", format)
  const average = averageGuess == null ? undefined : t("game:slider.averageGuess", { value: format(averageGuess) })
  if (stage) {
    return <AnswerRevealPanel stage variant="number" title={t("game:slider.correctAnswer")} text={value}
      unit={unit} detail={average === undefined ? undefined : unit ? `${average} ${unit}` : average} />
  }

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
        {t("game:slider.correctAnswer")}
      </motion.div>
      <motion.div
        variants={reveal.item()}
        transition={reveal.spring}
        className="text-6xl font-bold tabular-nums text-game-fg lg:text-[clamp(4rem,10vh,10rem)]"
      >
        {value}
        {unit ? ` ${unit}` : ""}
      </motion.div>
      {averageGuess != null && (
        <motion.div
          variants={reveal.item()}
          transition={reveal.spring}
          className="text-xl font-semibold text-scene-fg-muted lg:text-stage-value"
        >
          {average}
          {unit ? ` ${unit}` : ""}
        </motion.div>
      )}
    </motion.div>
  )
}
