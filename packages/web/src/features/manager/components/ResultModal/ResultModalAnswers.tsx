import { isUnscoredQuestionType, MEDIA_TYPES } from "@razzoozle/common/constants"
import type { QuestionResult } from "@razzoozle/common/types/game"
import { decimalPlaces, sliderDefaultStep, sliderNearestTarget } from "@razzoozle/common/utils/slider"
import Markdown from "@razzoozle/web/components/Markdown"
import { RichText } from "@razzoozle/web/components/RichText"
import Badge from "@razzoozle/web/components/manager/Badge"
import { answerLabel } from "@razzoozle/web/features/game/utils/answers"
import { gameValueFormat } from "@razzoozle/web/features/game/utils/score"
import { normalizeText } from "@razzoozle/web/features/game/utils/text-match"
import { useResultModal } from "@razzoozle/web/features/manager/contexts/result-modal-context"
import { formatResultSolution, resultAnswerOptions } from "@razzoozle/web/features/manager/utils/answerCorrectness"
import clsx from "clsx"
import { Check, Clock, Music, Video, X } from "lucide-react"
import { useTranslation } from "react-i18next"

interface AnswerRow {
  label: string
  count: number
  isCorrect: boolean
  answerLabel: string | null
}

const MediaPreview = ({ media }: { media?: QuestionResult["media"] }) => {
  if (media?.type === MEDIA_TYPES.IMAGE) {
    return (
      <img
        src={media.url}
        alt=""
        className="h-12 w-auto rounded-lg object-contain md:h-full lg:h-auto lg:max-h-56"
      />
    )
  }

  if (media?.type === MEDIA_TYPES.VIDEO) {
    return (
      <div className="flex h-12 w-24 items-center justify-center rounded-lg bg-surface-4 md:h-38 md:w-full">
        <Video className="size-6 text-ink-faint md:size-10" />
      </div>
    )
  }

  if (media?.type === MEDIA_TYPES.AUDIO) {
    return (
      <div className="flex h-12 w-24 items-center justify-center rounded-lg bg-surface-4 md:h-38 md:w-full">
        <Music className="size-6 text-ink-faint md:size-10" />
      </div>
    )
  }

  return null
}

const ResultModalAnswers = () => {
  const { questionIndex, questionResult, totalPlayers, answeredCount, isAnswerCorrect } = useResultModal()
  const { t, i18n } = useTranslation()
  const formatGuess = gameValueFormat(i18n?.language)

  // Clamped: a player who left the roster can still have an answer on record.
  const noAnswerCount = Math.max(0, totalPlayers - answeredCount)
  const isSlider = questionResult.type === "slider"
  const isTypeAnswer = questionResult.type === "type-answer"
  const isFreeText =
    isTypeAnswer || questionResult.type === "word-cloud" || questionResult.type === "brainstorm"
  const isLesson = questionResult.type === "micro-lesson"
  const zones = questionResult.type === "drop-pin" ? questionResult.hotspots : undefined
  // Practice questions keep their solution here, only opinions have none.
  const hasSolution = !isUnscoredQuestionType(questionResult.type)
  const showZones = Boolean(zones?.length && questionResult.media?.url)
  const solution = formatResultSolution(questionResult, formatGuess)

  // Bucket the submitted free-text by its normalized form so
  // case/diacritic variants with the same verdict collapse into one row.
  const textBuckets = isFreeText
    ? (() => {
        const buckets: Record<
          string,
          { display: string; count: number; isMatch: boolean }
        > = {}

        for (const pa of questionResult.playerAnswers) {
          if (!pa.answerText) {
            continue
          }

          const isMatch = hasSolution && isAnswerCorrect(pa)
          const key = `${isMatch}:${normalizeText(pa.answerText)}`

          if (!buckets[key]) {
            buckets[key] = {
              display: pa.answerText,
              count: 0,
              isMatch,
            }
          }

          buckets[key].count += 1
        }

        return Object.values(buckets).sort((a, b) => b.count - a.count)
      })()
    : []
  const sliderGuesses = isSlider
    ? questionResult.playerAnswers.map((pa) => pa.answerId).filter((v): v is number => v !== null)
    : []
  let sliderAvg: number | null = null
  if (sliderGuesses.length) {
    const { min = 0, max = 0, step = sliderDefaultStep(min, max) } = questionResult
    // Keep two more places than the grid to show means between selectable values.
    const places = Math.max(decimalPlaces(min), decimalPlaces(step)) + 2
    const mean = sliderGuesses.reduce((sum, value) => sum + value, 0) / sliderGuesses.length
    sliderAvg = places > 100 ? mean : Number(mean.toFixed(places))
  }
  const unit = questionResult.unit ? ` ${questionResult.unit}` : ""
  const { min, max, correct, precision, step } = questionResult
  const sliderTarget = isSlider && precision === "exact" && min != null && max != null && correct != null
    ? sliderNearestTarget(min, max, correct, step ?? undefined) ?? correct
    : correct

  const rows: AnswerRow[] = [
    ...(solution || showZones || isFreeText || isLesson ? [] : resultAnswerOptions(questionResult, t) ?? []).map((label, ai) => ({
      label,
      count: questionResult.playerAnswers.filter(
        // Multiple-select stores the selected set in answerIds; choice/boolean/
        // poll keep the scalar answerId, so fall back to that when absent.
        (pa) => pa.answerIds?.includes(ai) ?? pa.answerId === ai,
      ).length,
      isCorrect: hasSolution && (questionResult.solutions ?? []).includes(ai),
      answerLabel: answerLabel(ai),
    })),
    {
      label: t("manager:result.noAnswer"),
      count: noAnswerCount,
      isCorrect: false,
      answerLabel: null,
    },
  ]
  const maxRowCount = Math.max(...rows.map((row) => row.count))
  const showTimeLimit = questionResult.timeLimit !== false
  const showMedia = !showZones && Boolean(questionResult.media)

  return (
    <div className={clsx("flex flex-col border-b border-line", questionResult.media && "md:max-lg:flex-row")}>
      {(showTimeLimit || showMedia) && (
        <div
          className={clsx(
            "flex shrink-0 flex-row items-center gap-4 border-b border-line bg-surface-2 px-5 py-2",
            questionResult.media && "md:flex-col md:justify-center md:py-4 md:max-lg:w-66 md:max-lg:border-r md:max-lg:border-b-0",
          )}
        >
          {showMedia && <MediaPreview media={questionResult.media} />}
          {showTimeLimit && (
            <div className="flex items-center gap-1.5 text-xs text-ink-medium">
              <Clock className="size-3.5" />
              <span>
                {`${questionResult.time}\u00a0${t("manager:result.timeLimitSuffix")}`}
              </span>
            </div>
          )}
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col gap-1.5 overflow-hidden px-5 py-3 md:gap-2 md:py-4">
        <p className="mb-1 text-base font-semibold text-ink">
          <Markdown>{questionResult.question}</Markdown>
        </p>

        {isFreeText ? (
          <div className="flex flex-col gap-2">
            {/* Accepted answers legend */}
            {isTypeAnswer && hasSolution && (
              <div className="mb-2 flex flex-wrap gap-2">
                {(questionResult.acceptedAnswers ?? []).map((a) => (
                  <Badge
                    key={a}
                    className="bg-status-online-bg text-status-online-text"
                  >
                    <span><RichText text={a} /></span>
                  </Badge>
                ))}
              </div>
            )}

            {/* Submitted answers, ranked by frequency */}
            {textBuckets.map(({ display, count, isMatch }) => (
              <div
                key={`${isMatch}:${display}`}
                className="flex items-center gap-3 rounded-lg border border-line px-3 py-2"
              >
                {hasSolution && (isMatch ? (
                  <Check className="size-4 shrink-0 stroke-4 text-status-online-text" />
                ) : (
                  <X className="size-4 shrink-0 stroke-4 text-status-offline-text" />
                ))}
                <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink">
                  {isTypeAnswer && questionResult.acceptedAnswers?.includes(display)
                    ? <RichText text={display} />
                    : display}
                </span>
                <span className="shrink-0 text-sm font-semibold text-ink-medium">
                  {count}
                </span>
              </div>
            ))}

            {noAnswerCount > 0 && (
              <div className="flex items-center justify-between px-3 py-2 text-ink-medium">
                <span className="text-sm">{t("manager:result.noAnswer")}</span>
                <span className="text-sm font-semibold">{noAnswerCount}</span>
              </div>
            )}
          </div>
        ) : isLesson ? (
          <div className="flex flex-col gap-1 text-sm text-ink-medium">
            <p>{t("game:microLesson.done")} ({answeredCount})</p>
            <p>{t("manager:result.noAnswer")} ({noAnswerCount})</p>
          </div>
        ) : isSlider ? (
          <div className="flex flex-col gap-1 text-sm">
            {hasSolution && (
              <div className="font-semibold text-ink">
                {t("manager:result.slider.correctAnswer")}{" "}
                {sliderTarget != null && formatGuess(sliderTarget)}
                {unit}
              </div>
            )}
            {sliderAvg !== null && (
              <div className="text-ink-medium">
                {t("manager:result.slider.average")} {formatGuess(sliderAvg)}
                {unit}
              </div>
            )}
            <div className="text-ink-subtle">
              {t("manager:result.slider.guessSummary", {
                count: answeredCount,
                noAnswer: noAnswerCount,
              })}
            </div>
          </div>
        ) : solution || showZones ? (
          <div className="flex flex-col gap-1 text-sm">
            {solution && (
              <p className="break-words font-semibold text-ink">
                {t("manager:result.slider.correctAnswer")} <RichText text={solution} />
              </p>
            )}
            {showZones && (
              <figure>
                <figcaption className="mb-1 font-semibold text-ink">{t("game:dropPin.reveal")}</figcaption>
                <div className={clsx("relative overflow-hidden rounded-lg", questionResult.hotspotSpace === "image"
                  ? "w-fit max-w-full"
                  : "aspect-video w-full max-w-sm bg-surface-2")}>
                  <img
                    src={questionResult.media?.url}
                    alt={t("game:dropPin.correctLocation")}
                    className={questionResult.hotspotSpace === "image" ? "block max-h-56 w-auto max-w-full" : "h-full w-full object-contain"}
                  />
                  {zones?.map(({ x, y, w, h }, i) => (
                    <div key={i} className="absolute border-3 border-status-online-text" style={{
                      left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, height: `${h * 100}%`,
                    }} />
                  ))}
                </div>
              </figure>
            )}
            {noAnswerCount > 0 && (
              <p className="text-ink-medium">{t("manager:result.noAnswer")} ({noAnswerCount})</p>
            )}
          </div>
        ) : (
          rows.map((row, i) => {
            const barFillPercent = maxRowCount ? Math.round((row.count / maxRowCount) * 100) : 0
            const barColor = row.isCorrect
              ? "bg-status-online-text"
              : row.answerLabel
                ? "bg-ink-subtle"
                : "bg-ink-faint"

            return (
              <div key={`${questionIndex}:${i}`} className="flex flex-col gap-1.5">
                <div className="flex items-center gap-3">
                  {row.answerLabel && (
                    <div className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-surface-4 text-xs font-bold text-ink">
                      {row.answerLabel}
                    </div>
                  )}

                  <span
                    className={clsx("min-w-0 flex-1 truncate text-sm font-medium", {
                      "text-ink-medium": !row.answerLabel,
                    })}
                  >
                    <Markdown>{row.label}</Markdown>
                  </span>

                  {/* No answer is neither right nor wrong, so it gets no mark. */}
                  {hasSolution && row.answerLabel && (
                    <div className="shrink-0">
                      {row.isCorrect ? (
                        <Check className="size-4 stroke-4 text-status-online-text" />
                      ) : (
                        <X className="size-4 stroke-4 text-status-offline-text" />
                      )}
                    </div>
                  )}

                  <div className="flex shrink-0 items-center gap-2">
                    <span className="text-center text-sm font-semibold text-ink-medium">
                      {row.count}
                    </span>
                  </div>
                </div>

                <div className="h-2 w-full overflow-hidden bg-surface-4">
                  <div
                    className={clsx("h-full w-full animate-result-bar", barColor)}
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
