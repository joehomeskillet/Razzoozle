import { motion } from "motion/react"
import { useTranslation } from "react-i18next"
import { useReveal } from "@razzoozle/web/features/game/animation/presets"
import { AnswerRevealPanel } from "@razzoozle/web/features/game/components/stage/AnswerRevealPanel"
import { formatFillBlankSentence } from "@razzoozle/web/features/game/utils/fill-blank-spacing"

interface Props {
  correctOptions?: string[]
  segments?: string[]
  stage?: boolean
}

export const FillBlankDisplay = ({
  correctOptions,
  segments,
  stage,
}: Props) => {
  const { t } = useTranslation()
  const reveal = useReveal()

  if (!correctOptions?.length) {
    return null
  }

  const sentence = segments?.length === correctOptions.length + 1
    ? formatFillBlankSentence(segments, correctOptions)
    : undefined

  return (
    <motion.div
      className={stage && sentence ? "flex w-full flex-1 flex-col" : "w-full"}
      variants={reveal.item()}
      transition={reveal.spring}
    >
      {sentence ? (
        <AnswerRevealPanel stage={stage} variant="text" sentence title={t("game:sentenceBuilder.correctSentence")} text={sentence}
          className={stage ? "flex-1" : undefined} />
      ) : (
        <AnswerRevealPanel stage={stage} variant="chips" title={t("game:fillBlank.correctAnswers")} chips={correctOptions} />
      )}
    </motion.div>
  )
}
