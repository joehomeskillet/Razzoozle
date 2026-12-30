import { useReveal } from "@razzoozle/web/features/game/animation/presets"
import { WordCloudDisplay as WordCloudComponent } from "@razzoozle/web/features/game/components/answers/WordCloudDisplay"
import { rankTextResponses } from "@razzoozle/web/features/game/utils/score"
import { motion } from "motion/react"

interface Props {
  textResponses?: Record<string, number>
}

/**
 * Wraps the existing WordCloudDisplay component with reveal animation. The order
 * of the words sets their colours, so it is the same on every screen.
 */
export function WordCloudResponsesDisplay({ textResponses }: Props) {
  const reveal = useReveal()

  const words = rankTextResponses(textResponses).map(([text, count]) => ({ text, count }))

  return (
    <motion.div
      className="lg:min-h-0 lg:overflow-y-auto"
      variants={reveal.container()}
      initial="hidden"
      animate="visible"
    >
      <WordCloudComponent words={words} className="lg:max-w-[66vw]" />
    </motion.div>
  )
}
