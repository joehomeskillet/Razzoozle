import { fieldLabel } from "../../console/formStyles"
import { isUnscoredQuestionType } from "@razzoozle/common/constants"
import type { Question } from "@razzoozle/common/types/game"
import Badge from "@razzoozle/web/components/manager/Badge"
import QuestionMedia from "@razzoozle/web/components/QuestionMedia"
import { RichText } from "@razzoozle/web/components/RichText"
import { pinBoxToFrame, useObjectContainBox } from "@razzoozle/web/features/game/components/answers/imageContain"
import { ANSWERS_LABELS } from "@razzoozle/web/features/game/utils/constants"
import { formatFillBlankSentence } from "@razzoozle/web/features/game/utils/fill-blank-spacing"
import { PhonePreview } from "@razzoozle/web/features/quizz/preview/PhonePreview"
import { previewPayload } from "@razzoozle/web/features/submission/SubmitPage/localPreview"
import { isSubmitType } from "@razzoozle/web/features/submission/SubmitPage/submitSteps"
import { solutionLine } from "@razzoozle/web/features/quizz/components/QuestionPreview"
import clsx from "clsx"
import { Check, Clock, Timer } from "lucide-react"
import { useMemo, useRef } from "react"
import { useTranslation } from "react-i18next"

// Read-only render of the full question for the moderator to vet correctness.
// Manager-auth only — showing the solution(s) is intended here.
export const SubmissionQuestionView = ({ question, showQuestion = true }: { question: Question; showQuestion?: boolean }) => {
  const { t } = useTranslation("quizz")

  const type = question.type ?? "choice"
  const payload = useMemo(() => isSubmitType(type) ? previewPayload(question) : null, [question, type])
  const isScored = !isUnscoredQuestionType(type)
  const isSlider = type === "slider"
  const isTypeAnswer = type === "type-answer"
  const solutions = question.solutions ?? []
  const unit = question.unit ? ` ${question.unit}` : ""
  const pinImage = type === "drop-pin" && question.media?.type === "image" ? question.media.url : ""
  const pinFrame = useRef<HTMLDivElement>(null)
  const { content, frame, ready, measure } = useObjectContainBox(pinFrame, pinImage)
  const sequence = type === "sequencing" || type === "mathematik" ? solutionLine(question, t) : undefined

  return (
    <div className="space-y-3">
      {showQuestion && !payload && <p className="font-semibold wrap-anywhere hyphens-auto text-ink"><RichText text={question.question} /></p>}

      {pinImage ? (
        <div ref={pinFrame} className="relative aspect-video w-full overflow-hidden rounded-lg bg-surface">
          <img src={pinImage} alt={question.question} className="size-full object-contain" onLoad={measure} />
          {ready && question.hotspots?.map((zone, index) => (
            <span key={index} className="absolute border-2 border-status-online-text ring-1 ring-surface"
              style={pinBoxToFrame(question.hotspotSpace ?? "frame", content, frame, zone)}
              aria-label={t("game:phone.result.zonePosition", {
                x: Math.round((zone.x + zone.w / 2) * 100), y: Math.round((zone.y + zone.h / 2) * 100),
              })} role="img" />
          ))}
        </div>
      ) : question.media && (!payload || question.media.type === "image") && (
        <div className="flex justify-start">
          <QuestionMedia media={question.media} alt={question.question} />
        </div>
      )}

      {sequence && <p className="wrap-anywhere text-ink"><RichText text={sequence} /></p>}
      {type === "matching" && (
        <dl className="space-y-1 wrap-anywhere text-ink">
          {question.leftItems?.map((item, index) => (
            <div key={index} className="flex flex-wrap gap-x-2">
              <dt className="font-semibold"><RichText text={item.label} /></dt>
              <dd><RichText text={item.options[item.correctIndex] ?? ""} /></dd>
            </div>
          ))}
        </dl>
      )}
      {type === "fill-blank" && (
        <p className="wrap-anywhere text-ink"><RichText text={formatFillBlankSentence(
          question.segments ?? [], (question.slots ?? []).map(slot => slot.options[slot.correctIndex]),
        )} /></p>
      )}

      {/* Sentence builder: the building blocks in solution order. */}
      {type === "sentence-builder" && (
        <div className="flex flex-wrap gap-2">
          {(question.chunks ?? []).map((chunk, ci) => (
            <Badge
              key={ci}
              className="bg-surface break-all text-ink"
            >
              <span><RichText text={chunk} /></span>
            </Badge>
          ))}
        </div>
      )}

      {/* Answer grid with the correct option(s) highlighted. Unscored types
          have no correct answer. Console tokens only, no game colors. */}
      {!isSlider && !isTypeAnswer && (question.answers?.length ?? 0) > 0 && (
        <div className="grid gap-2">
          {(question.answers ?? []).map((answer, ai) => {
            const correct = isScored && solutions.includes(ai)

            return (
              <div
                key={ai}
                className={clsx(
                  "flex items-center gap-2 rounded-sm px-3 py-2 text-sm font-medium",
                  correct
                    ? "bg-status-online-bg text-status-online-text"
                    : "bg-surface-2 text-ink",
                )}
              >
                <span className="flex size-6 shrink-0 items-center justify-center rounded-sm bg-surface-4 text-xs font-semibold text-ink">
                  {ANSWERS_LABELS[ai % ANSWERS_LABELS.length]}
                </span>
                <span className="min-w-0 flex-1 break-words"><RichText text={answer} /></span>
                {correct && (
                  <Check className="size-4 shrink-0" strokeWidth={4} aria-hidden />
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* Type-answer: accepted-answers legend */}
      {isTypeAnswer && (
        <div className="space-y-1">
          <p className={fieldLabel}>
            {t("quizz:typeAnswer.acceptedAnswersLabel")}
          </p>
          <div className="flex flex-wrap gap-2">
            {(question.acceptedAnswers ?? []).map((a) => (
              <Badge
                key={a}
                className="bg-status-online-bg text-status-online-text"
              >
                <span><RichText text={a} /></span>
              </Badge>
            ))}
          </div>
        </div>
      )}

      {/* Slider: min / max / correct */}
      {isSlider && (
        <div className="flex flex-wrap gap-2 text-sm">
          <span className="rounded-lg bg-surface px-3 py-1.5 text-ink-muted outline-1 -outline-offset-1 outline-line">
            {t("quizz:slider.min")}: {question.min}
            {unit}
          </span>
          <span className="rounded-lg bg-surface px-3 py-1.5 text-ink-muted outline-1 -outline-offset-1 outline-line">
            {t("quizz:slider.max")}: {question.max}
            {unit}
          </span>
          <span className="rounded-lg bg-status-online-bg px-3 py-1.5 font-semibold text-status-online-text">
            {t("manager:result.slider.correctAnswer")} {question.correct}
            {unit}
          </span>
        </div>
      )}

      {/* Timing */}
      <div className="flex flex-wrap items-center gap-4 text-xs text-ink-subtle">
        <span className="flex items-center gap-1.5">
          <Clock className="size-3.5" aria-hidden />
          {question.time}
          {t("manager:result.timeLimitSuffix")}
        </span>
        <span className="flex items-center gap-1.5">
          <Timer className="size-3.5" aria-hidden />
          {t("manager:submissions.previewLabels.cooldown")}: {question.cooldown}
          {t("manager:submissions.cooldownSuffix")}
        </span>
      </div>
      {payload && (
        <details>
          <summary className="min-h-11 cursor-pointer py-3 underline decoration-2 underline-offset-4">{t("submit:form.preview")}</summary>
          <div className="flex justify-center">
            <PhonePreview payload={payload} title={t("submit:form.preview")} />
          </div>
        </details>
      )}
    </div>
  )
}
