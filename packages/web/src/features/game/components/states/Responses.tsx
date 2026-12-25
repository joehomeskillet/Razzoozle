import { isUnscoredQuestionType } from "@razzoozle/common/constants"
import type { ManagerStatusDataMap } from "@razzoozle/common/types/game/status"
import Markdown from "@razzoozle/web/components/Markdown"
import AnswerButton from "@razzoozle/web/features/game/components/AnswerButton"
import { DefaultQuestionTypeDisplay } from "@razzoozle/web/features/game/components/displays/DefaultQuestionTypeDisplay"
import {
  resolveDisplay,
  type QuestionTypeDisplay,
} from "@razzoozle/web/features/game/components/displays/questionTypeDisplays"
import { answerLabel } from "@razzoozle/web/features/game/utils/answers"
import { useSoundUrl } from "@razzoozle/web/features/game/utils/sfx"
import { useSfx } from "@razzoozle/web/features/game/utils/useSfx"
import type { QuestionTypeKey } from "@razzoozle/web/lib/questionTypeMeta"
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

  const sfxResults = useSfx(useSoundUrl("results"), 0.2)

  useEffect(() => {
    sfxResults()
  }, [responses, sfxResults])

  return (
    <div
      data-testid="responses-view"
      className="flex h-full flex-1 flex-col justify-between"
    >
      <div className="mx-auto inline-flex h-full w-full max-w-7xl flex-1 flex-col items-center justify-center gap-5 lg:max-w-[85vw]">
        <h2 className="text-center text-3xl font-bold text-[color:var(--game-fg)] md:text-5xl lg:text-[clamp(2.5rem,6vh,6rem)]">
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
            <div className={`mx-auto mt-3 mb-4 grid w-full max-w-7xl gap-2 px-2 text-lg font-bold md:gap-3 md:text-xl lg:max-w-[85vw] lg:text-[clamp(1.25rem,3vh,2.5rem)] ${type === "confidence" ? "grid-cols-1 sm:grid-cols-3" : "grid-cols-2"}`}>
              {answerList.map((answer, key) => (
                <AnswerButton
                  key={key}
                  colorIndex={key}
                  label={answerLabel(key)}
                  correct={
                    isUnscoredQuestionType(type)
                      ? undefined
                      : solutionList.includes(key)
                  }
                >
                  <Markdown>{answer}</Markdown>
                </AnswerButton>
              ))}
            </div>
          </div>
        )}
    </div>
  )
}

export default Responses
