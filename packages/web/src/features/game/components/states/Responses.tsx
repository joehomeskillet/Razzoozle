import { isUnscoredQuestionType } from "@razzoozle/common/constants"
import type { ManagerStatusDataMap } from "@razzoozle/common/types/game/status"
import Markdown from "@razzoozle/web/components/Markdown"
import AnswerButton from "@razzoozle/web/features/game/components/AnswerButton"
import { DefaultQuestionTypeDisplay } from "@razzoozle/web/features/game/components/displays/DefaultQuestionTypeDisplay"
import {
  resolveDisplay,
  type QuestionTypeDisplay,
} from "@razzoozle/web/features/game/components/displays/questionTypeDisplays"
import { STAGE_TITLE, answerLabel, questionFillsStage, stageAnswerSize, stageQuestionSize } from "@razzoozle/web/features/game/utils/answers"
import { useSoundUrl } from "@razzoozle/web/features/game/utils/sfx"
import { useSfx } from "@razzoozle/web/features/game/utils/useSfx"
import type { QuestionTypeKey } from "@razzoozle/web/lib/questionTypeMeta"
import { useReveal } from "@razzoozle/web/features/game/animation/presets"
import { motion } from "motion/react"
import { useEffect } from "react"
import { useTranslation } from "react-i18next"

interface Props {
  data: ManagerStatusDataMap["SHOW_RESPONSES"]
}

// resolveDisplay's fallback must satisfy `QuestionTypeDisplay`
// ((props: ResponsesDisplayProps) => ReactNode), but DefaultQuestionTypeDisplay
// requires the narrower `type: QuestionTypeKey`. This adapter bridges the two
// without touching either contract — both are frozen (registry scaffold /
// fertige Vorgabe-Darstellung, see MUI-02d scope).
const defaultDisplay: QuestionTypeDisplay = (props) => (
  <DefaultQuestionTypeDisplay type={props.type as QuestionTypeKey} />
)

const Responses = ({
  data: {
    question,
    answers,
    responses,
    solutions,
    type,
    correct,
    correctAnswer,
    unit,
    averageGuess,
    textResponses,
    acceptedAnswers,
    matchMode,
    correctChunks,
    correctTokenPos,
    correctOrder,
    items,
    media,
    correctOptions,
    correctMatches,
    correctMatchPairs,
    correctHotspotIndex,
    dropPin,
  },
}: Props) => {
  const { t } = useTranslation()
  const reveal = useReveal()
  const isSlider = type === "slider"
  const isTypeAnswer = type === "type-answer"
  const isSentenceBuilder = type === "sentence-builder"
  const isMathematik = type === "mathematik"
  const isWortarten = type === "wortarten"
  const isSequencing = type === "sequencing"
  // Wire strings are kebab-case (server `question_type_wire`, serde-renamed to
  // the `type` field on SHOW_RESPONSES).
  const isFillBlank = type === "fill-blank"
  const isMatching = type === "matching"
  const isDropPin = type === "drop-pin"
  const isWordCloud = type === "word-cloud"
  const isBrainstorm = type === "brainstorm"
  const emptyTextReveal = (isWordCloud || isBrainstorm) && Object.keys(textResponses ?? {}).length === 0
  const answerList = type === "confidence"
    ? [t("game:confidence.high"), t("game:confidence.medium"), t("game:confidence.low")]
    : answers ?? []
  const solutionList = solutions ?? []
  const hasSolutions = !isUnscoredQuestionType(type) && solutionList.length > 0
  // Then every gap gives way before an answer leaves the projector.
  const fillsStage = questionFillsStage(question)

  const sfxResults = useSfx(useSoundUrl("results"), 0.2)

  useEffect(() => {
    sfxResults()
  }, [responses, sfxResults])

  return (
    <div
      data-testid="responses-view"
      className={`flex h-full flex-1 flex-col justify-between ${stageAnswerSize(question, false, answerList)}`}
    >
      <div className={`mx-auto inline-flex h-full w-full max-w-7xl flex-1 flex-col items-center justify-center lg:max-w-[85vw] ${fillsStage ? "gap-5 md:gap-2" : "gap-5 [@media(height<40rem)]:gap-(--game-space-2)"} ${stageQuestionSize(question)}`}>
        <h2 className={`min-w-0 ${STAGE_TITLE}`}>
          <Markdown>{question}</Markdown>
        </h2>

        {emptyTextReveal ? (
          <p className="text-center text-lg text-field-ink md:text-2xl">
            {t("game:reveal.noAnswers")}
          </p>
        ) : resolveDisplay(type ?? "choice", defaultDisplay)({
          question,
          responses,
          solutions,
          answers: answerList,
          media,
          type,
          correct,
          correctAnswer,
          unit,
          averageGuess,
          textResponses,
          acceptedAnswers,
          matchMode,
          correctChunks,
          correctTokenPos,
          correctOrder,
          items,
          correctOptions,
          correctMatches,
          correctMatchPairs,
          correctHotspotIndex,
          dropPin,
        })}
      </div>

      {!isSlider &&
        !isTypeAnswer &&
        !isSentenceBuilder &&
        !isSequencing &&
        !isMathematik &&
        !isWortarten &&
        !isFillBlank &&
        !isMatching &&
        !isDropPin &&
        !isWordCloud &&
        type !== "micro-lesson" &&
        !isBrainstorm && (
          <div>
            <div data-testid="response-tiles" className={`mx-auto grid w-full max-w-7xl px-2 font-bold lg:max-w-[85vw] ${fillsStage ? "mt-3 mb-4 gap-2 md:mt-1 md:mb-0 md:gap-1" : "mt-3 mb-4 gap-2 md:gap-3 [@media(height<40rem)]:my-2"} ${type === "confidence" ? "grid-cols-1 sm:grid-cols-3" : "grid-cols-2"}`}>
              {answerList.map((answer, key) => {
                const correct = hasSolutions && solutionList.includes(key)
                const wrong = hasSolutions && !correct
                const letter = answerLabel(key)
                const tile = (
                  <AnswerButton
                    key={key}
                    colorIndex={key}
                    label={letter}
                    correct={correct ? true : undefined}
                    muted={wrong}
                    className={correct ? "h-full" : undefined}
                  >
                    <span className="flex items-center gap-2 sm:gap-3">
                      <span aria-hidden="true" className="shrink-0">{letter}</span>
                      <Markdown className="min-w-0">{answer}</Markdown>
                    </span>
                  </AnswerButton>
                )
                return correct ? (
                  <motion.div key={key} variants={reveal.pop()} initial="hidden" animate="visible" transition={reveal.snap}>
                    {tile}
                  </motion.div>
                ) : tile
              })}
            </div>
          </div>
        )}
    </div>
  )
}

export default Responses
