import { useReveal } from "@razzoozle/web/features/game/animation/presets"
import { WordCloudDisplay as WordCloudComponent } from "@razzoozle/web/features/game/components/answers/WordCloudDisplay"
import { rankTextResponses } from "@razzoozle/web/features/game/utils/score"
import { motion } from "motion/react"

interface Props {
  textResponses?: Record<string, number>
  stage?: boolean
}

/**
 * Wraps the existing WordCloudDisplay component with reveal animation. The order
 * of the words sets their colours, so it is the same on every screen.
 */
export function WordCloudResponsesDisplay({ textResponses, stage }: Props) {
  const reveal = useReveal()

  const words = rankTextResponses(textResponses).map(([text, count]) => ({ text, count }))

  return (
    <motion.div
      className={stage ? "flex min-h-0 flex-1 flex-col" : "lg:min-h-0 lg:overflow-y-auto"}
      variants={reveal.container()}
      initial="hidden"
      animate="visible"
    >
      <WordCloudComponent words={words} stage={stage} className={stage ? undefined : "lg:max-w-[66vw]"} />
    </motion.div>
  )
}
