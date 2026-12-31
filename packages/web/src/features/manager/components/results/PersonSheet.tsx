import * as RadixDialog from "@radix-ui/react-dialog"
import type { GameResult, PlayerAnswerRecord, QuestionResult } from "@razzoozle/common/types/game"
import { sliderNearestTarget } from "@razzoozle/common/utils/slider"
import Button from "@razzoozle/web/components/Button"
import Markdown from "@razzoozle/web/components/Markdown"
import { RichText } from "@razzoozle/web/components/RichText"
import { gameValueFormat } from "@razzoozle/web/features/game/utils/score"
import { RESULT_MODAL_TITLE_ID } from "@razzoozle/web/features/manager/components/ResultModal"
import {
  buildResultMatrix,
  hasAnswer,
  type Cell,
} from "@razzoozle/web/features/manager/components/results/resultMatrix"
import { useResultModal } from "@razzoozle/web/features/manager/contexts/result-modal-context"
import {
  formatDropPinCoordinates,
  formatResultAnswer,
  formatResultSolution,
  parseDropPin,
  resultAnswerOptions,
} from "@razzoozle/web/features/manager/utils/answerCorrectness"
import { formatMoment } from "@razzoozle/web/utils/formatWhen"
import type { TFunction } from "i18next"
import { Check, X } from "lucide-react"
import { useEffect, useMemo } from "react"
import { useTranslation } from "react-i18next"

import "./print.css"

interface Props {
  result: GameResult
  rowKey: string
  onSelect: (key: string) => void
  onBack: () => void
}

const solutionText = (question: QuestionResult, t: TFunction, format: (value: number) => string) => {
  const structured = formatResultSolution(question, format)
  if (structured) return structured
  if (question.type === "type-answer") return question.acceptedAnswers?.join(" / ") ?? ""
  if (question.type === "slider") {
    const { min, max, correct, precision, step } = question
    const value = precision === "exact" && min != null && max != null && correct != null
      ? sliderNearestTarget(min, max, correct, step ?? undefined) ?? correct
      : correct ?? question.solutions?.[0]
    if (value == null) return ""
    return question.unit ? `${format(value)} ${question.unit}` : format(value)
  }
  const options = resultAnswerOptions(question, t)
  return [...new Set(question.solutions)].map((id) => options?.[id] ?? "").filter(Boolean).join("; ")
}

const answerText = (question: QuestionResult, pa: PlayerAnswerRecord, t: TFunction, verdict: Cell, format: (value: number) => string) => {
  // An unscored pin has no verdict: its picture says where it is, or else the position does.
  if (question.type === "drop-pin" && verdict === "unscored") {
    return question.media?.url ? "" : formatDropPinCoordinates(pa.answerText) || "—"
  }
  return formatResultAnswer(question, pa, t, verdict === "correct", format) || "—"
}

// The picture of a drop-pin question with this person's pin and, if asked, the right zones.
// Only borders draw the marks: browsers leave backgrounds off the paper.
const PinPicture = ({ question, answer, showZones }: {
  question: QuestionResult
  answer?: PlayerAnswerRecord
  showZones: boolean
}) => {
  const { t } = useTranslation()
  const point = parseDropPin(answer?.answerText)
  // "frame" is the legacy 16:9 letterbox; positions are relative to it.
  const inImage = question.hotspotSpace === "image"
  return (
    <span className={inImage ? "relative mt-1 block w-fit" : "relative mt-1 block aspect-video w-24 bg-surface-2 sm:w-40"}>
      <img
        src={question.media?.url}
        alt={showZones ? t("game:dropPin.correctLocation") : ""}
        className={inImage ? "block h-auto max-h-32 w-auto max-w-24 sm:max-w-40" : "h-full w-full object-contain"}
      />
      {showZones && question.hotspots?.map(({ x, y, w, h }, i) => (
        <span
          key={i}
          data-pin-zone
          className="absolute border-2 border-status-online-text"
          style={{ left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, height: `${h * 100}%` }}
        />
      ))}
      {point && (
        <span
          data-pin-point
          className="absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-6 border-ink outline-2 outline-surface"
          style={{ left: `${point.x * 100}%`, top: `${point.y * 100}%` }}
        />
      )}
      {point && (
        <span className="sr-only">
          {t(inImage ? "game:dropPin.pinPosition" : "game:dropPin.pinPositionFrame", {
            x: Math.round(point.x * 100),
            y: Math.round(point.y * 100),
          })}
        </span>
      )}
    </span>
  )
}

const headCell = "border-b border-hairline px-2 py-2 text-left text-sm font-medium text-ink-muted"
const cell = "border-b border-line px-2 py-2 align-top wrap-anywhere print:py-1"

/** One person's answers, to hand out: no other name, no place, no points. */
const PersonSheet = ({ result, rowKey, onSelect, onBack }: Props) => {
  const { players } = useResultModal()
  const { t, i18n } = useTranslation()
  const { rows, scoredTotal } = useMemo(() => buildResultMatrix(result, players), [result, players])
  const at = rows.findIndex(({ key }) => key === rowKey)
  const row = rows[at]

  useEffect(() => {
    if (!row) onBack()
  }, [row, onBack])

  // print.css hides the rest of the page only while a sheet is open.
  useEffect(() => {
    document.body.setAttribute("data-print-person", "")
    return () => document.body.removeAttribute("data-print-person")
  }, [])

  if (!row) return null

  const format = gameValueFormat(i18n?.language)
  const score = scoredTotal > 0 ? t("manager:sheet.score", { correct: row.correct, total: scoredTotal }) : ""

  const lines = result.questions.map((question, index) => {
    // As in the matrix, the last answer of this person counts.
    const pa = question.playerAnswers
      .filter((entry) => hasAnswer(entry) && players.row(entry.playerName, entry.playerId)?.index === row.index)
      .pop()
    // An unscored question keeps its answer, but gets neither mark nor solution.
    const verdict: Cell = row.cells[index]
    const missed = verdict === "wrong" || verdict === "none"
    return {
      question,
      verdict,
      pa,
      missed,
      answer: pa ? answerText(question, pa, t, verdict, format) : null,
      solution: missed ? solutionText(question, t, format) : "",
    }
  })

  // Past either end the button stays focusable and does nothing.
  const step = (offset: number) => () => {
    const next = rows[at + offset]
    if (next) onSelect(next.key)
  }

  return (
    <div data-person-sheet className="flex min-h-0 flex-auto flex-col print:block">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line px-5 py-2 print:hidden">
        <Button type="button" variant="ghost" size="sm" onClick={onBack} className="mr-auto underline">
          {t("manager:sheet.back")}
        </Button>
        <Button type="button" variant="secondary" size="sm" aria-disabled={at === 0} onClick={step(-1)} className="aria-disabled:opacity-60">
          {t("manager:sheet.previous")}
        </Button>
        <Button type="button" variant="secondary" size="sm" aria-disabled={at === rows.length - 1} onClick={step(1)} className="aria-disabled:opacity-60">
          {t("manager:sheet.next")}
        </Button>
        <Button type="button" variant="primary" size="sm" onClick={() => window.print()}>
          {t("manager:sheet.print")}
        </Button>
        <RadixDialog.Close asChild>
          <Button variant="ghost" size="icon" aria-label={t("manager:result.aria.close")} className="-mr-3">
            <X aria-hidden />
          </Button>
        </RadixDialog.Close>
      </div>

      <p role="status" aria-atomic="true" className="sr-only print:hidden">
        {score ? `${row.name}, ${score}` : row.name}
      </p>
      {/* A new scroller stops even an unfinished End scroll without moving focus off the controls. */}
      <div
        key={rowKey}
        role="region"
        aria-labelledby={RESULT_MODAL_TITLE_ID}
        tabIndex={0}
        className="console-scroll min-h-0 flex-auto overflow-auto overscroll-contain px-5 py-4 focus-visible:-outline-offset-2 print:overflow-visible print:p-0"
      >
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
          <div className="min-w-0">
            <RadixDialog.Title asChild>
              <h2 id={RESULT_MODAL_TITLE_ID} className="text-2xl font-bold wrap-anywhere text-ink">
                {row.name}
              </h2>
            </RadixDialog.Title>
            <p className="text-sm text-ink-muted">
              {result.subject}, {formatMoment(result.date, i18n?.language)}
            </p>
          </div>
          {score && <p className="text-lg text-ink tabular-nums">{score}</p>}
        </div>

        {lines.length > 0 && (
          <table className="mt-4 w-full border-separate border-spacing-0 text-sm text-ink">
            <thead>
              <tr>
                <td className={headCell} />
                <th scope="col" className={headCell}>{t("manager:sheet.question")}</th>
                <th scope="col" className={headCell}>{t("manager:sheet.yours")}</th>
                <th scope="col" className={headCell}>{t("manager:sheet.right")}</th>
              </tr>
            </thead>
            <tbody>
              {lines.map(({ question, verdict, pa, missed, answer, solution }, index) => (
                <tr key={index} className="break-inside-avoid">
                  <td className={`${cell} w-8 text-ink-subtle whitespace-nowrap tabular-nums`}>{index + 1}</td>
                  <th scope="row" className={`${cell} text-left font-normal`}>
                    <Markdown>{question.question}</Markdown>
                  </th>
                  <td className={cell} data-answer={verdict}>
                    {answer === null ? (
                      <span className="text-ink-muted">{t("manager:resultView.noAnswer")}</span>
                    ) : (
                      <span className="flex items-start gap-1.5 font-semibold">
                        {verdict === "correct" && (
                          <Check role="img" aria-hidden={false} aria-label={t("manager:result.table.correct").trim()} className="mt-0.5 size-4 shrink-0 text-ink-subtle" />
                        )}
                        {verdict === "wrong" && (
                          <X role="img" aria-hidden={false} aria-label={t("manager:result.table.incorrect").trim()} className="mt-0.5 size-4 shrink-0 text-status-offline-text" />
                        )}
                        <span className="min-w-0"><RichText text={answer} /></span>
                      </span>
                    )}
                    {question.type === "drop-pin" && question.media?.url && (
                      <PinPicture question={question} answer={pa} showZones={missed} />
                    )}
                  </td>
                  <td className={cell} data-solution>
                    <RichText text={solution} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}

export default PersonSheet
