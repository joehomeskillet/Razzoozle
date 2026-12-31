import QuestionEditorDropPin from "./QuestionEditorDropPin"
import type { QuestionType } from "@razzoozle/common/types/game"
import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import QuestionEditorAcceptedAnswers from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorAcceptedAnswers"
import QuestionEditorAnswers from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorAnswers"
import QuestionEditorConfig from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorConfig"
import { QuestionEditorMediaView } from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorMedia/QuestionEditorMedia"
import { useCanvasFiles } from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorMedia/useCanvasFiles"
import { useMediaGeneration } from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorMedia/useMediaGeneration"
import QuestionEditorSentence from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorSentence"
import QuestionEditorSlider from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorSlider"
import QuestionEditorFillBlank from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorFillBlank"
import QuestionEditorMatching from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorMatching"
import QuestionEditorSequencing from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorSequencing"
import QuestionEditorTitle from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorTitle"
import QuestionEditorMathe from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorMathe"
import QuestionEditorWortarten from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorWortarten"
import QuestionEditorVokabel from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorVokabel"
import clsx from "clsx"
import { useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

type QuestionTypeKey = QuestionType | "vokabelliste"

interface QuestionEditorProps {
  excludeTypes?: QuestionTypeKey[]
  /** Which question of the quiz this is. Set beside the question list. */
  lead?: ReactNode
  /** Extra fields of the host form, scrolled together with the question. */
  children?: ReactNode
  /** Extra fields in the question settings column. */
  settings?: ReactNode
  onMediaBusyChange?: (_busy: boolean) => void
}

/**
 * The editor body: the question canvas plus the per-question config. The
 * `<main>` landmark belongs to the page (`__root.tsx`).
 *
 * From md on, canvas and settings are two columns with a line between them, and
 * each scrolls on its own. On a phone they form one page, with the settings
 * folded in below the question. Question, answers and media stand on the page
 * itself: the forms leave out the card that they have on /submit.
 *
 * The `excludeTypes` prop is passed through to QuestionEditorConfig, which
 * delegates it to QuestionTypeSelector to filter unavailable question types
 * from selection (e.g., hide vokabelliste in catalog context).
 */
const QuestionEditor = ({ excludeTypes, lead, children, settings, onMediaBusyChange }: QuestionEditorProps) => {
  const { currentQuestion, suggestionCount } = useQuizzEditor()
  const { t } = useTranslation("quizz")
  // A vocabulary list hides the media card; a running request has to survive that.
  const mediaGeneration = useMediaGeneration()
  const { dragActive, fileHandlers } = useCanvasFiles(mediaGeneration)
  const mediaBusy = mediaGeneration.busy || mediaGeneration.confirmingReplacement
  useLayoutEffect(() => {
    onMediaBusyChange?.(mediaBusy)
  }, [mediaBusy, onMediaBusyChange])

  const slide = `${currentQuestion.id}:${currentQuestion.type}:${suggestionCount}`
  const [opening, setOpening] = useState<string | null>(slide)
  if (opening !== null && opening !== slide) setOpening(null)

  // On a phone the whole page scrolls, and the next question starts at its top.
  const page = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (page.current) page.current.scrollTop = 0
  }, [currentQuestion.id])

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
    <div ref={page} className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain console-scroll md:flex-row md:overflow-hidden md:pr-4">
      {mediaGeneration.replacementDialog}
      <div
        {...(isVokabelliste ? undefined : fileHandlers)}
        className={clsx(
          "flex min-w-0 flex-1 flex-col gap-4 border-line p-3 md:mr-1.75 md:overflow-y-auto md:border-r md:pr-1.75 lg:mr-3.5 lg:pr-3.25 console-scroll",
          lead ? "md:pl-1.75 lg:pl-3.25" : "md:pl-4",
          dragActive && "outline-2 -outline-offset-4 outline-dashed outline-brand-primary",
        )}
      >
        {dragActive && (
          // Without height, and the margin takes back the gap: nothing moves under the pointer.
          <div aria-hidden className="pointer-events-none sticky top-0 z-20 -mb-4 flex h-0 justify-center">
            <p className="h-fit shrink-0 rounded-sm border-2 border-brand-primary bg-accent-tint px-3.75 py-1.75 font-semibold text-accent-contrast">
              {t("quizz:media.dropHere")}
            </p>
          </div>
        )}
        <div className={opening ? "animate-console-enter" : undefined}>
          {lead}
          <QuestionEditorTitle label={t("quizz:canvas.questionText")} />
        </div>

        <div
          key={slide}
          className={clsx(
            opening ? "animate-console-enter" : "animate-answer-in",
            "*:rounded-none *:border-0 *:bg-transparent *:p-0 *:shadow-none",
            // Drawing on the picture needs all of it on a low laptop, below its media line.
            isDropPin && "max-w-lg 2xl:max-w-2xl",
          )}
          style={opening ? { animationDelay: "30ms" } : undefined}
        >
          {isSlider && <QuestionEditorSlider />}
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
            <QuestionEditorDropPin
              key={currentQuestion.id}
              media={<QuestionEditorMediaView generation={mediaGeneration} />}
            />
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

        {/* The place in a picture carries the media line in its own form. */}
        {!isVokabelliste && !isDropPin && (
          <div className={opening ? "animate-console-enter" : undefined} style={{ animationDelay: "60ms" }}>
            <div data-testid="question-media-card" className="border-t border-line pt-4 *:p-0 [&_audio]:max-w-full [&_img]:max-w-full [&_video]:max-w-full">
              <QuestionEditorMediaView generation={mediaGeneration} />
            </div>
          </div>
        )}

        {children}
      </div>

      <QuestionEditorConfig excludeTypes={excludeTypes}>{settings}</QuestionEditorConfig>
    </div>
  )
}

export default QuestionEditor
