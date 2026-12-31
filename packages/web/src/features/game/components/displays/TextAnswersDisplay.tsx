import { RichText } from "@razzoozle/web/components/RichText"
import { useReveal } from "@razzoozle/web/features/game/animation/presets"
import { AnswerRevealPanel } from "@razzoozle/web/features/game/components/stage/AnswerRevealPanel"
import { RIGHT_MARK, STAGE_RIGHT_MARK } from "@razzoozle/web/features/game/utils/answers"
import { matchAnswer } from "@razzoozle/web/features/game/utils/text-match"
import { Check } from "lucide-react"
import { motion } from "motion/react"
import { useTranslation } from "react-i18next"
import { RankedAnswerList } from "./RankedAnswerList"
import clsx from "clsx"

interface Props {
  textResponses: Record<string, number> | undefined
  acceptedAnswers: string[] | undefined
  matchMode: "exact" | "normalized" | "fuzzy" | undefined
  correctChunks?: string[] | undefined
  isTypeAnswer?: boolean
  isSentenceBuilder?: boolean
  stage?: boolean
}

const TextAnswersDisplay = ({
  textResponses,
  acceptedAnswers,
  matchMode,
  correctChunks,
  isTypeAnswer = false,
  isSentenceBuilder = false,
  stage,
}: Props) => {
  const reveal = useReveal()
  const { t } = useTranslation()
  const correctSentence = correctChunks?.join(" ")
  const accepted = isSentenceBuilder
    ? (correctSentence ? [correctSentence] : [])
    : acceptedAnswers ?? []
  const sentenceOnStage = stage && isSentenceBuilder && Boolean(correctSentence)
  const hasResponses = Boolean(Object.keys(textResponses ?? {}).length)

  return (
    <div className={stage ? "flex min-h-0 w-full flex-1 flex-col" : "mx-auto flex w-full max-w-7xl flex-col px-4 lg:min-h-0 lg:max-w-[85vw]"}>
      {/* Accepted answers legend (above the list, always in view) */}
      {isTypeAnswer && (!stage || accepted.length > 0) && (
        <div className={clsx("flex flex-wrap items-center font-semibold", stage
          ? "gap-x-4 gap-y-1 border-b-(length:--stage-line) border-ink bg-scene-bg px-(--stage-pad) py-[1.3vh] text-stage-value text-scene-fg"
          : "mb-4 gap-2 text-base text-field-ink md:text-xl lg:text-stage-value lg:leading-tight")}>
          <span role="img" aria-label={t("game:reveal.correctAnswer")}>
            <Check aria-hidden className={stage ? STAGE_RIGHT_MARK : RIGHT_MARK} />
          </span>
          {accepted.map((a) => (
            <span
              key={a}
              className={clsx("min-w-0 max-w-full wrap-anywhere", !stage && "rounded-sm border-2 border-hairline bg-surface px-3.75 py-1.75 lg:py-[0.8vh]")}
            >
              <RichText text={a} />
            </span>
          ))}
        </div>
      )}
      {sentenceOnStage && (
        <AnswerRevealPanel stage sentence variant="text" title={t("game:sentenceBuilder.correctSentence")} text={correctSentence}
          className={hasResponses ? "border-b-(length:--stage-line) border-ink bg-board-right px-(--stage-pad) py-[1.3vh] text-board-right-fg [&_[data-stage-sentence=large]]:text-stage-title" : "flex-1"} />
      )}
      {(!sentenceOnStage || hasResponses) && (
        <RankedAnswerList
          stage={stage}
          textResponses={textResponses}
          isRight={(text) => matchAnswer(text, accepted, isSentenceBuilder ? "normalized" : matchMode)}
          authoredSolutions={accepted}
        />
      )}
      {!stage && isSentenceBuilder && !!correctChunks?.length && (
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
