import { fieldLabel } from "../../console/formStyles"
import { isUnscoredQuestionType } from "@razzoozle/common/constants"
import type { Question } from "@razzoozle/common/types/game"
import Badge from "@razzoozle/web/components/manager/Badge"
import QuestionMedia from "@razzoozle/web/components/QuestionMedia"
import { RichText } from "@razzoozle/web/components/RichText"
import { ANSWERS_LABELS } from "@razzoozle/web/features/game/utils/constants"
import { TYPE_META_BY_ID } from "@razzoozle/web/lib/questionTypeMeta"
import clsx from "clsx"
import { Check, Clock, Timer } from "lucide-react"
import { useTranslation } from "react-i18next"

// Read-only render of the full question for the moderator to vet correctness.
// Manager-auth only — showing the solution(s) is intended here.
export const QuestionPreview = ({ question }: { question: Question }) => {
  const { t } = useTranslation()

  const type = question.type ?? "choice"
  const isScored = !isUnscoredQuestionType(type)
  const isSlider = type === "slider"
  const isTypeAnswer = type === "type-answer"
  const solutions = question.solutions ?? []
  const unit = question.unit ? ` ${question.unit}` : ""

  return (
    <div className="mt-3 space-y-3 rounded-lg bg-surface-2 p-3">
      {/* Type badge */}
      <Badge>{t(TYPE_META_BY_ID[type].labelKey)}</Badge>

      <p className="font-semibold wrap-anywhere hyphens-auto text-ink"><RichText text={question.question} /></p>

      {question.media && (
        <div className="flex justify-start">
          <QuestionMedia media={question.media} alt={question.question} />
        </div>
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
        <div className="grid gap-2 sm:grid-cols-2">
          {(question.answers ?? []).map((answer, ai) => {
            const correct = isScored && solutions.includes(ai)

            return (
              <div
                key={ai}
                className={clsx(
                  "flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm font-medium",
                  correct
                    ? "bg-status-online-bg text-status-online-text"
                    : "bg-surface text-ink",
                )}
              >
                <span className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-surface-4 text-xs font-semibold text-ink">
                  {ANSWERS_LABELS[ai % ANSWERS_LABELS.length]}
                </span>
                <span className="min-w-0 flex-1 break-words"><RichText text={answer} /></span>
                {correct && (
                  <Check className="size-5 shrink-0" aria-hidden />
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
    </div>
  )
}
