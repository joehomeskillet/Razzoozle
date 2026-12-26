import QuestionEditorDropPin from "./QuestionEditorDropPin"
import type { QuestionType } from "@razzoozle/common/types/game"
import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import QuestionEditorAcceptedAnswers from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorAcceptedAnswers"
import QuestionEditorAnswers from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorAnswers"
import QuestionEditorConfig from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorConfig"
import { QuestionEditorMediaView } from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorMedia/QuestionEditorMedia"
import { useMediaGeneration } from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorMedia/useMediaGeneration"
import QuestionEditorSentence from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorSentence"
import QuestionEditorFillBlank from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorFillBlank"
import QuestionEditorMatching from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorMatching"
import QuestionEditorSequencing from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorSequencing"
import QuestionEditorTitle from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorTitle"
import QuestionEditorMathe from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorMathe"
import QuestionEditorWortarten from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorWortarten"
import QuestionEditorVokabel from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorVokabel"
import { useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { EditorCard } from "./editorParts"

type QuestionTypeKey = QuestionType | "vokabelliste"

interface QuestionEditorProps {
  excludeTypes?: QuestionTypeKey[]
  /** Extra fields of the host form, scrolled together with the question. */
  children?: ReactNode
}

/**
 * The editor body: the question canvas plus the per-question config. The
 * `<main>` landmark belongs to the page (`__root.tsx`).
 *
 * Layout is driven by the parent page shell. On desktop the parent lays
 * sidebar | this | (nothing else) out in a row and canvas + `config` sit
 * side-by-side here (`xl:flex-row`); on mobile (< 768px / < xl when the rail is
 * already cramped) the canvas and the config rail STACK — the config flows
 * full-width below the canvas instead of squeezing into a tiny side column.
 *
 * The shared sub-components (Title/Type/Media/Answers/Config) are reused as-is —
 * /submit wraps the same components, so their markup stays untouched here.
 *
 * The `excludeTypes` prop is passed through to QuestionEditorConfig, which
 * delegates it to QuestionTypeSelector to filter unavailable question types
 * from selection (e.g., hide vokabelliste in catalog context).
 */
const QuestionEditor = ({ excludeTypes, children }: QuestionEditorProps) => {
  const { currentQuestion } = useQuizzEditor()
  const { t } = useTranslation("quizz")
  // A vocabulary list hides the media card; a running request has to survive that.
  const mediaGeneration = useMediaGeneration()

  const slide = `${currentQuestion.id}:${currentQuestion.type}`
  const [opening, setOpening] = useState<string | null>(slide)
  if (opening !== null && opening !== slide) setOpening(null)

  const isSlider = currentQuestion.type === "slider"
  const isTypeAnswer = currentQuestion.type === "type-answer"
  const isSentenceBuilder = currentQuestion.type === "sentence-builder"
  const isSequencing = currentQuestion.type === "sequencing"
  const isFillBlank = currentQuestion.type === "fill-blank"
  const isMatching = currentQuestion.type === "matching"
  const isDropPin = currentQuestion.type === "drop-pin"
  const isMathematik = currentQuestion.type === "mathematik"
  const isWortarten = currentQuestion.type === "wortarten"
  const isVokabelliste = (currentQuestion.type as string) === "vokabelliste"

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain console-scroll xl:flex-row xl:overflow-hidden">
      <div className="flex min-w-0 flex-1 flex-col gap-4 p-4 sm:p-6 xl:overflow-y-auto console-scroll">
        <div className={opening ? "animate-console-enter" : undefined}>
          <QuestionEditorTitle />
        </div>

        {!isVokabelliste && (
          <div className={opening ? "animate-console-enter" : undefined} style={{ animationDelay: "30ms" }}>
            <div data-testid="question-media-card" className="overflow-hidden rounded-[var(--radius-theme)] border border-[var(--border-hairline)] bg-[var(--surface)] shadow-[var(--shadow-flat)] [&_audio]:max-w-full [&_img]:max-w-full [&_video]:max-w-full">
              <QuestionEditorMediaView generation={mediaGeneration} />
            </div>
          </div>
        )}

        <div
          key={slide}
          className={opening ? "animate-console-enter" : "animate-answer-in"}
          style={opening ? { animationDelay: "60ms" } : undefined}
        >
          {isSlider && <EditorCard hint={t("quizz:noAnswers.slider")} />}
          {!isSlider &&
            !isTypeAnswer &&
            !isSentenceBuilder &&
            !isSequencing &&
            !isFillBlank &&
            !isMatching &&
            !isDropPin &&
            !isMathematik &&
            !isWortarten &&
            !isVokabelliste && (
              <QuestionEditorAnswers key={currentQuestion.id} />
            )}
          {isTypeAnswer && (
            <QuestionEditorAcceptedAnswers key={currentQuestion.id} />
          )}
          {isSentenceBuilder && (
            <QuestionEditorSentence key={currentQuestion.id} />
          )}
          {isFillBlank && (
            <QuestionEditorFillBlank key={currentQuestion.id} />
          )}
          {isDropPin && (
            <QuestionEditorDropPin key={currentQuestion.id} />
          )}
          {isMatching && (
            <QuestionEditorMatching key={currentQuestion.id} />
          )}
          {isSequencing && (
            <QuestionEditorSequencing key={currentQuestion.id} />
          )}
          {isMathematik && (
            <QuestionEditorMathe key={currentQuestion.id} />
          )}
          {isWortarten && (
            <QuestionEditorWortarten key={currentQuestion.id} />
          )}
          {isVokabelliste && (
            <QuestionEditorVokabel
              key={currentQuestion.id}
              onReplaced={mediaGeneration.moveRequest}
            />
          )}
        </div>

        {children}
      </div>

      <QuestionEditorConfig excludeTypes={excludeTypes} />
    </div>
  )
}

export default QuestionEditor
