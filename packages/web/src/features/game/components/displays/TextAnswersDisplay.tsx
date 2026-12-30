import { RichText } from "@razzoozle/web/components/RichText"
import { useReveal } from "@razzoozle/web/features/game/animation/presets"
import { AnswerRevealPanel } from "@razzoozle/web/features/game/components/stage/AnswerRevealPanel"
import { RIGHT_MARK } from "@razzoozle/web/features/game/utils/answers"
import { matchAnswer } from "@razzoozle/web/features/game/utils/text-match"
import { Check } from "lucide-react"
import { motion } from "motion/react"
import { useTranslation } from "react-i18next"
import { RankedAnswerList } from "./RankedAnswerList"

interface Props {
  textResponses: Record<string, number> | undefined
  acceptedAnswers: string[] | undefined
  matchMode: "exact" | "normalized" | "fuzzy" | undefined
  correctChunks?: string[] | undefined
  isTypeAnswer?: boolean
  isSentenceBuilder?: boolean
}

const TextAnswersDisplay = ({
  textResponses,
  acceptedAnswers,
  matchMode,
  correctChunks,
  isTypeAnswer = false,
  isSentenceBuilder = false,
}: Props) => {
  const reveal = useReveal()
  const { t } = useTranslation()
  const correctSentence = correctChunks?.join(" ")
  const accepted = isSentenceBuilder
    ? (correctSentence ? [correctSentence] : [])
    : acceptedAnswers ?? []

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col px-4 lg:min-h-0 lg:max-w-[85vw]">
      {/* Accepted answers legend (above the list, always in view) */}
      {isTypeAnswer && (
        <div className="mb-4 flex flex-wrap items-center gap-2 text-base font-semibold text-field-ink md:text-xl lg:text-stage-value lg:leading-tight">
          <span role="img" aria-label={t("game:reveal.correctAnswer")}>
            <Check aria-hidden className={RIGHT_MARK} />
          </span>
          {accepted.map((a) => (
            <span
              key={a}
              className="min-w-0 max-w-full rounded-full border border-hairline bg-surface px-4 py-2 wrap-anywhere lg:py-[0.8vh]"
            >
              <RichText text={a} />
            </span>
          ))}
        </div>
      )}
      <RankedAnswerList
        textResponses={textResponses}
        isRight={(text) => matchAnswer(text, accepted, isSentenceBuilder ? "normalized" : matchMode)}
        authoredSolutions={accepted}
      />
      {isSentenceBuilder && !!correctChunks?.length && (
        <motion.div
          className="mt-6"
          variants={reveal.item()}
          transition={reveal.spring}
        >
          <AnswerRevealPanel variant="chips" title={t("game:sentenceBuilder.correctSentence")} chips={correctChunks} />
        </motion.div>
      )}
    </div>
  )
}

export default TextAnswersDisplay
