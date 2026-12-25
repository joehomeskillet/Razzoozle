import { isUnscoredQuestionType, MEDIA_TYPES } from "@razzoozle/common/constants"
import type { QuestionMedia } from "@razzoozle/common/types/game"
import Markdown from "@razzoozle/web/components/Markdown"
import Badge from "@razzoozle/web/components/manager/Badge"
import { answerLabel } from "@razzoozle/web/features/game/utils/answers"
import {
  matchAnswer,
  normalizeText,
} from "@razzoozle/web/features/game/utils/text-match"
import { useResultModal } from "@razzoozle/web/features/manager/contexts/result-modal-context"
import clsx from "clsx"
import { Check, Clock, ImageOff, Music, Video, X } from "lucide-react"
import { useTranslation } from "react-i18next"

interface AnswerRow {
  label: string
  count: number
  isCorrect: boolean
  answerLabel: string | null
}

const MediaPreview = ({ media }: { media?: QuestionMedia }) => {
  if (media?.type === MEDIA_TYPES.IMAGE) {
    return (
      <img
        src={media.url}
        alt=""
        className="h-12 w-auto rounded-lg object-contain md:h-full"
      />
    )
  }

  if (media?.type === MEDIA_TYPES.VIDEO) {
    return (
      <div className="flex h-12 w-24 items-center justify-center rounded-lg bg-[var(--surface-4)] md:h-38 md:w-full">
        <Video className="size-6 text-[var(--ink-faint)] md:size-10" />
      </div>
    )
  }

  if (media?.type === MEDIA_TYPES.AUDIO) {
    return (
      <div className="flex h-12 w-24 items-center justify-center rounded-lg bg-[var(--surface-4)] md:h-38 md:w-full">
        <Music className="size-6 text-[var(--ink-faint)] md:size-10" />
      </div>
    )
  }

  // No media: the placeholder only fills the desktop side column; on small
  // screens it would take the height the player table needs.
  return (
    <div className="hidden items-center justify-center rounded-lg bg-[var(--surface-4)] md:flex md:h-38 md:w-full">
      <ImageOff className="size-6 text-[var(--ink-faint)] md:size-10" />
    </div>
  )
}

const ResultModalAnswers = () => {
  const { questionIndex, questionResult, totalPlayers, answeredCount, maxAnswerCount } = useResultModal()
  const { t } = useTranslation()

  // Clamped: a player who left the roster can still have an answer on record.
  const noAnswerCount = Math.max(0, totalPlayers - answeredCount)
  // Bars are relative to the longest row, which can be the "no answer" one.
  const maxRowCount = Math.max(maxAnswerCount, noAnswerCount)
  const isUnscored = isUnscoredQuestionType(questionResult.type)
  const isSlider = questionResult.type === "slider"
  const isTypeAnswer = questionResult.type === "type-answer"

  // Type-answer: bucket the submitted free-text by its normalized form so
  // case/diacritic variants collapse into one row, ranked by frequency. Match
  // status is computed once per bucket via the same util the server scores with.
  const textBuckets = isTypeAnswer
    ? (() => {
        const buckets: Record<
          string,
          { display: string; count: number; isMatch: boolean }
        > = {}

        for (const pa of questionResult.playerAnswers) {
          if (!pa.answerText) {
            continue
          }

          const key = normalizeText(pa.answerText)

          if (!buckets[key]) {
            buckets[key] = {
              display: pa.answerText,
              count: 0,
              isMatch: matchAnswer(
                pa.answerText,
                questionResult.acceptedAnswers ?? [],
                questionResult.matchMode ?? "normalized",
              ),
            }
          }

          buckets[key].count += 1
        }

        return Object.values(buckets).sort((a, b) => b.count - a.count)
      })()
    : []
  const sliderGuesses = questionResult.playerAnswers
    .map((pa) => pa.answerId)
    .filter((v): v is number => v !== null)
  const sliderAvg = sliderGuesses.length
    ? Math.round(
        sliderGuesses.reduce((s, v) => s + v, 0) / sliderGuesses.length,
      )
    : null
  const unit = questionResult.unit ? ` ${questionResult.unit}` : ""

  const rows: AnswerRow[] = [
    ...(questionResult.answers ?? []).map((label, ai) => ({
      label,
      count: questionResult.playerAnswers.filter(
        // Multiple-select stores the selected set in answerIds; choice/boolean/
        // poll keep the scalar answerId, so fall back to that when absent.
        (pa) => pa.answerIds?.includes(ai) ?? pa.answerId === ai,
      ).length,
      isCorrect: (questionResult.solutions ?? []).includes(ai),
      answerLabel: answerLabel(ai),
    })),
    {
      label: t("manager:result.noAnswer"),
      count: noAnswerCount,
      isCorrect: false,
      answerLabel: null,
    },
  ]

  return (
    <div className="flex flex-col border-b border-[var(--line)] md:flex-row">
      <div className="flex shrink-0 flex-row items-center gap-4 border-b border-[var(--line)] bg-[var(--surface-2)] px-4 py-2 md:w-66 md:flex-col md:justify-center md:border-r md:border-b-0 md:py-4">
        <MediaPreview media={questionResult.media} />
        <div className="flex items-center gap-1.5 text-xs text-[var(--ink-subtle)]">
          <Clock className="size-3.5" />
          <span>
            {questionResult.time}
            {t("manager:result.timeLimitSuffix")}
          </span>
        </div>
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-1.5 overflow-hidden px-4 py-3 md:gap-2 md:px-5 md:py-4">
        <p className="mb-1 text-base font-semibold text-[var(--ink)]">
          <Markdown>{questionResult.question}</Markdown>
        </p>

        {isTypeAnswer ? (
          <div className="flex flex-col gap-2">
            {/* Accepted answers legend */}
            <div className="mb-2 flex flex-wrap gap-2">
              {(questionResult.acceptedAnswers ?? []).map((a) => (
                <Badge
                  key={a}
                  className="bg-status-online-bg text-status-online-text"
                >
                  {a}
                </Badge>
              ))}
            </div>

            {/* Submitted answers, ranked by frequency */}
            {textBuckets.map(({ display, count, isMatch }) => (
              <div
                key={display}
                className="flex items-center gap-3 rounded-lg border border-[var(--line)] px-3 py-2"
              >
                {isMatch ? (
                  <Check className="size-5 shrink-0 rounded-full bg-status-online-bg p-0.5 text-status-online-text" />
                ) : (
                  <X className="size-5 shrink-0 rounded-full bg-status-offline-bg p-0.5 text-status-offline-text" />
                )}
                <span className="min-w-0 flex-1 truncate text-sm font-medium text-[var(--ink)]">
                  {display}
                </span>
                <span className="shrink-0 text-sm font-semibold text-[var(--ink-medium)]">
                  {count}
                </span>
              </div>
            ))}

            {noAnswerCount > 0 && (
              <div className="flex items-center justify-between px-3 py-2 text-[var(--ink-faint)]">
                <span className="text-sm">{t("manager:result.noAnswer")}</span>
                <span className="text-sm font-semibold">{noAnswerCount}</span>
              </div>
            )}
          </div>
        ) : isSlider ? (
          <div className="flex flex-col gap-1 text-sm">
            <div className="font-semibold text-[var(--ink)]">
              {t("manager:result.slider.correctAnswer")}{" "}
              {questionResult.correct}
              {unit}
            </div>
            {sliderAvg !== null && (
              <div className="text-[var(--ink-medium)]">
                {t("manager:result.slider.average")} {sliderAvg}
                {unit}
              </div>
            )}
            <div className="text-[var(--ink-subtle)]">
              {t("manager:result.slider.guessSummary", {
                count: answeredCount,
                noAnswer: noAnswerCount,
              })}
            </div>
          </div>
        ) : (
          rows.map((row, i) => {
            const barFillPercent = maxRowCount ? Math.round((row.count / maxRowCount) * 100) : 0
            const barColor = row.isCorrect
              ? "bg-status-online-text"
              : row.answerLabel
                ? "bg-[var(--ink-subtle)]"
                : "bg-[var(--ink-faint)]"

            return (
              <div key={`${questionIndex}:${i}`} className="flex flex-col gap-1.5">
                <div className="flex items-center gap-3">
                  {row.answerLabel ? (
                    <div className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-4)] text-xs font-bold text-[var(--ink)]">
                      {row.answerLabel}
                    </div>
                  ) : (
                    <div className="flex size-6 shrink-0 items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--surface)]">
                      <X className="size-3 text-[var(--ink-faint)]" />
                    </div>
                  )}

                  <span
                    className={clsx("min-w-0 flex-1 truncate text-sm font-medium", {
                      "text-[var(--ink-faint)]": !row.answerLabel,
                    })}
                  >
                    <Markdown>{row.label}</Markdown>
                  </span>

                  {!isUnscored && (
                    <div className="shrink-0">
                      {row.isCorrect ? (
                        <Check className="size-5 rounded-full bg-status-online-bg p-0.5 text-status-online-text" />
                      ) : (
                        <X className="size-5 rounded-full bg-status-offline-bg p-0.5 text-status-offline-text" />
                      )}
                    </div>
                  )}

                  <div className="flex shrink-0 items-center gap-2">
                    <span className="text-center text-sm font-semibold text-[var(--ink-medium)]">
                      {row.count}
                    </span>
                  </div>
                </div>

                <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface-4)]">
                  <div
                    className={clsx("h-full w-full animate-result-bar rounded-full", barColor)}
                    style={{ transform: `translateX(${barFillPercent - 100}%)` }}
                  />
                </div>
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}

export default ResultModalAnswers
