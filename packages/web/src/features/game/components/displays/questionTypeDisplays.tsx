import type { QuestionMedia, SequencingItem } from "@razzoozle/common/types/game"
import type { ManagerStatusDataMap } from "@razzoozle/common/types/game/status"
import type { ReactNode } from "react"
import type { QuestionTypeKey } from "@razzoozle/web/lib/questionTypeMeta"
import { useReveal } from "@razzoozle/web/features/game/animation/presets"
import { isUnscoredQuestionType } from "@razzoozle/common/constants"
import { AnswerRevealPanel } from "@razzoozle/web/features/game/components/stage/AnswerRevealPanel"
import { calculatePercentages } from "@razzoozle/web/features/game/utils/score"
import { motion } from "motion/react"
import { AnswerDistributionDisplay } from "./AnswerDistributionDisplay"
import BrainstormDisplay from "./BrainstormDisplay"
import { DropPinDisplay } from "./DropPinDisplay"
import { FillBlankDisplay } from "./FillBlankDisplay"
import { MatchingDisplay } from "./MatchingDisplay"
import { MathematikWortartenDisplay } from "./MathematikWortartenDisplay"
import { MicroLessonDisplay } from "./MicroLessonDisplay"
import { SliderValueDisplay } from "./SliderValueDisplay"
import TextAnswersDisplay from "./TextAnswersDisplay"
import { WordCloudResponsesDisplay } from "./WordCloudResponsesDisplay"
import { SequencingDisplay } from "./SequencingDisplay"

export interface ResponsesDisplayProps {
  stage?: boolean
  question: string
  responses: Record<number, number>
  solutions: number[]
  answers: string[]
  media?: QuestionMedia
  type?: ManagerStatusDataMap["SHOW_RESPONSES"]["type"]
  correct?: number
  correctAnswer?: string
  unit?: string
  averageGuess?: number
  textResponses?: Record<string, number>
  acceptedAnswers?: string[]
  matchMode?: "exact" | "normalized" | "fuzzy"
  correctChunks?: string[]
  correctOrder?: string[]
  items?: SequencingItem[]
  correctTokenPos?: { token: string; pos: string }[]
  segments?: string[]
  correctOptions?: string[]
  correctMatches?: string[]
  correctMatchPairs?: [left: string, right: string][]
  correctHotspotIndex?: number
  dropPin?: ManagerStatusDataMap["SHOW_RESPONSES"]["dropPin"]
}

export type QuestionTypeDisplay = (
  props: ResponsesDisplayProps,
) => ReactNode

/**
 * Shared centering shell for fill-blank / matching / drop-pin. Mirrors the
 * wrapper `motion.div` (`mx-auto flex w-full max-w-3xl flex-col items-center
 * gap-4 px-4`) that, in the pre-registry Responses.tsx, ALWAYS rendered for
 * these three types regardless of whether the type's own reveal guard
 * passed — only the inner content (now the extracted display component,
 * which returns null when its guard fails) was conditional. Keeping this
 * shell here (rather than inside the individual display components, which
 * are frozen 1:1 extractions) preserves that always-present layout wrapper.
 */
function ResultShell({
  children,
  stage,
  maxWidthClass = "max-w-3xl lg:max-w-[max(48rem,56vw)]",
}: {
  children: ReactNode
  stage?: boolean
  maxWidthClass?: string
}) {
  const reveal = useReveal()
  return (
    <motion.div
      className={stage ? "flex min-h-0 w-full flex-1 flex-col" : `mx-auto flex w-full ${maxWidthClass} flex-col items-center gap-4 px-4`}
      variants={reveal.container()}
      initial="hidden"
      animate="visible"
    >
      {children}
    </motion.div>
  )
}

// Bar-chart distribution — today's catch-all for choice/boolean/poll/
// multiple-select. `percentages` isn't part of ResponsesDisplayProps (it was
// derived state in the old Responses.tsx); calculatePercentages is pure, so
// it's recomputed here from `responses` instead — same function, same result.
const answerDistribution: QuestionTypeDisplay = (props) => (
  <AnswerDistributionDisplay
    answers={props.answers}
    responses={props.responses}
    percentages={calculatePercentages(props.responses)}
    solutions={isUnscoredQuestionType(props.type) ? undefined : props.solutions}
  />
)

// Mathematik/Wortarten: reveal the correct answer when present; otherwise
// today's ternary chain falls all the way through to the bar chart (none of
// the other type branches match either) — replicated here so the visible
// fallback for this edge case is unchanged.
const mathematikWortarten: QuestionTypeDisplay = (props) =>
  props.correctAnswer ? (
    <MathematikWortartenDisplay correctAnswer={props.correctAnswer} stage={props.stage} />
  ) : (
    answerDistribution(props)
  )

export const QUESTION_TYPE_DISPLAYS: Partial<
  Record<QuestionTypeKey, QuestionTypeDisplay>
> = {
  "type-answer": (props) => (
    <TextAnswersDisplay
      textResponses={props.textResponses}
      acceptedAnswers={props.acceptedAnswers}
      matchMode={props.matchMode}
      correctChunks={props.correctChunks}
      isTypeAnswer={true}
      isSentenceBuilder={false}
      stage={props.stage}
    />
  ),
  "sentence-builder": (props) => (
    <TextAnswersDisplay
      textResponses={props.textResponses}
      acceptedAnswers={props.acceptedAnswers}
      matchMode={props.matchMode}
      correctChunks={props.correctChunks}
      isTypeAnswer={false}
      isSentenceBuilder={true}
      stage={props.stage}
    />
  ),
  brainstorm: (props) => (
    <BrainstormDisplay textResponses={props.textResponses} stage={props.stage} />
  ),
  // SliderValueDisplay.correct is required (number | string); the server
  // always populates `correct` on SHOW_RESPONSES for slider questions (the
  // field is optional on the shared payload only because most other types
  // don't use it) — same unguarded usage as the original inline JSX.
  slider: (props) => (
    <SliderValueDisplay
      correct={props.correct!}
      unit={props.unit}
      averageGuess={props.averageGuess}
      stage={props.stage}
    />
  ),
  mathematik: mathematikWortarten,
  wortarten: (props) => props.correctTokenPos?.length ? (
    <ResultShell stage={props.stage} maxWidthClass="max-w-7xl lg:max-w-[85vw]">
      <AnswerRevealPanel variant="tokenPos" tokenPos={props.correctTokenPos} stage={props.stage} />
    </ResultShell>
  ) : mathematikWortarten(props),
  "fill-blank": (props) => (
    <ResultShell stage={props.stage}>
      <FillBlankDisplay correctOptions={props.correctOptions} segments={props.segments} stage={props.stage} />
    </ResultShell>
  ),
  matching: (props) => (
    <ResultShell stage={props.stage}>
      <MatchingDisplay
        correctMatches={props.correctMatches}
        correctMatchPairs={props.correctMatchPairs}
        correctAnswer={props.correctAnswer}
        stage={props.stage}
      />
    </ResultShell>
  ),
  "drop-pin": (props) => (
    <ResultShell stage={props.stage}>
      <DropPinDisplay
        dropPin={props.dropPin}
        media={props.media}
        correctAnswer={props.correctAnswer}
        correctHotspotIndex={props.correctHotspotIndex}
        stage={props.stage}
      />
    </ResultShell>
  ),
  sequencing: (props) => (
    <ResultShell stage={props.stage}>
      <SequencingDisplay correctOrder={props.correctOrder} items={props.items} stage={props.stage} />
    </ResultShell>
  ),
  "word-cloud": (props) => (
    <WordCloudResponsesDisplay textResponses={props.textResponses} stage={props.stage} />
  ),
  "micro-lesson": (props) => <MicroLessonDisplay answers={props.answers} stage={props.stage} />,
  // Classic answer-array + bar-chart types (today's ternary catch-all).
  choice: answerDistribution,
  boolean: answerDistribution,
  poll: answerDistribution,
  confidence: answerDistribution,
  "multiple-select": answerDistribution,
}

export function resolveDisplay(
  type: QuestionTypeKey | undefined,
  fallback: QuestionTypeDisplay,
): QuestionTypeDisplay {
  if (type === undefined) {
    return fallback
  }
  return QUESTION_TYPE_DISPLAYS[type] ?? fallback
}
