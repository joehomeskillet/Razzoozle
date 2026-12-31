import { mathToPlain } from "@razzoozle/common/utils/mathText"
import { NamesToggle, PersonName, UnscoredMark } from "@razzoozle/web/features/manager/components/ResultModal/ResultModalTable"
import {
  buildResultMatrix,
  type Cell,
} from "@razzoozle/web/features/manager/components/results/resultMatrix"
import { useResultModal } from "@razzoozle/web/features/manager/contexts/result-modal-context"
import clsx from "clsx"
import { Check, X } from "lucide-react"
import { useMemo } from "react"
import { useTranslation } from "react-i18next"

// Fixed heights: the second head row sticks right below the first one.
const headRow = "h-11 sm:h-9"
const headCell = "sticky z-10 border-ink-subtle bg-surface whitespace-nowrap"
const headText = "px-3 font-medium text-ink-muted"
const secondHeadCell = clsx(headCell, "top-11 border-y sm:top-9")
const bodyCell = "h-9 border-b border-line py-1"
// Name and points stay in place while the questions scroll sideways.
const pinnedCell = "sticky bg-surface group-hover:bg-surface-2"

const Verdict = ({ cell }: { cell: Cell }) => {
  const { t } = useTranslation()
  if (cell === "unscored") return <UnscoredMark />
  if (cell === "none") {
    return <span role="img" aria-label={t("manager:resultView.noAnswer")} className="text-ink-subtle">–</span>
  }
  return cell === "correct" ? (
    <Check
      role="img"
      aria-hidden={false}
      aria-label={t("manager:result.table.correct").trim()}
      className="mx-auto size-4 text-ink-subtle"
    />
  ) : (
    <X
      role="img"
      aria-hidden={false}
      aria-label={t("manager:result.table.incorrect").trim()}
      className="mx-auto size-4 text-status-offline-text"
    />
  )
}

/** People by question. A question in the head opens it in the other view. */
const ResultMatrix = ({ onOpenQuestion, onOpenPerson }: {
  onOpenQuestion: (index: number) => void
  onOpenPerson?: (key: string) => void
}) => {
  const { result, players } = useResultModal()
  const { t, i18n } = useTranslation()
  const numbers = new Intl.NumberFormat(i18n?.language, { maximumFractionDigits: 1 })
  const { questions, rows, scoredTotal, averageCorrect } = useMemo(
    () => buildResultMatrix(result, players),
    [result, players],
  )
  const hasScore = scoredTotal > 0
  const hasTotals = hasScore && rows.length > 0
  // The line belongs to the lower row, so sticking never hides it.
  const firstHeadCell = clsx(headCell, "top-0", !hasTotals && "border-b")

  return (
    <>
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-line px-5 py-2">
        <p className="text-sm text-ink-muted">
          {hasTotals && t("manager:resultView.average", {
            count: rows.length,
            correct: numbers.format(averageCorrect),
            total: numbers.format(scoredTotal),
          })}
        </p>
        <div className="ml-auto">
          <NamesToggle />
        </div>
      </div>

      <div className="relative flex min-h-0 flex-auto flex-col">
        <div
          role="region"
          tabIndex={0}
          aria-label={t("manager:result.table.label")}
          className="peer console-scroll min-h-0 flex-auto overflow-auto overscroll-contain outline-none"
        >
          <table className="w-full min-w-max border-separate border-spacing-0 text-sm text-ink">
            <thead>
              <tr className={headRow}>
                <th scope="col" className={clsx(firstHeadCell, headText, "pl-5 text-right")}>{t("manager:resultView.place")}</th>
                <th scope="col" className={clsx(firstHeadCell, headText, "left-0 z-20 text-left")}>{t("manager:resultView.name")}</th>
                {questions.map(({ index, text }) => (
                  <th key={index} scope="col" className={firstHeadCell}>
                    <button
                      type="button"
                      title={mathToPlain(text)}
                      aria-label={`${t("manager:result.table.question")} ${index + 1}: ${mathToPlain(text)}`}
                      onClick={() => onOpenQuestion(index)}
                      className="min-h-11 w-full min-w-11 font-semibold text-ink hover:bg-surface-3 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-primary sm:min-h-9"
                    >
                      {index + 1}
                    </button>
                  </th>
                ))}
                {hasScore && (
                  <th scope="col" className={clsx(firstHeadCell, headText, "text-right")}>{t("manager:resultView.correct")}</th>
                )}
                <th scope="col" className={clsx(firstHeadCell, headText, "right-0 z-20 pr-5 text-right")}>{t("manager:resultView.points")}</th>
              </tr>
              {hasTotals && (
                <tr className="h-9">
                  <td className={secondHeadCell} />
                  <th scope="row" className={clsx(secondHeadCell, headText, "left-0 z-20 text-left")}>
                    {t("manager:resultView.everyone")}
                  </th>
                  {questions.map(({ index, correctPct }) => (
                    <td
                      key={index}
                      data-percent={correctPct ?? undefined}
                      className={clsx(
                        secondHeadCell,
                        "px-1 text-center tabular-nums",
                        correctPct !== null && correctPct < 50
                          ? "font-semibold text-status-offline-text"
                          : "text-ink-muted",
                      )}
                    >
                      {correctPct === null ? <UnscoredMark /> : `${correctPct}\u00a0%`}
                    </td>
                  ))}
                  <td className={secondHeadCell} />
                  <td className={clsx(secondHeadCell, "right-0 z-20")} />
                </tr>
              )}
            </thead>
            <tbody>
              {rows.map(({ key, name, rank, points, correct, cells }) => (
                <tr key={key} className="group hover:bg-surface-2">
                  <td className={clsx(bodyCell, "pr-3 pl-5 text-right text-ink-subtle tabular-nums")}>{rank}</td>
                  <th scope="row" className={clsx(bodyCell, pinnedCell, "left-0 px-3 text-left font-semibold")}>
                    {/* A long name wraps on a phone instead of covering the questions. */}
                    <div className="w-28 leading-tight wrap-anywhere sm:w-44">
                      <PersonName onOpen={onOpenPerson && (() => onOpenPerson(key))}>{name}</PersonName>
                    </div>
                  </th>
                  {cells.map((cell, index) => (
                    <td key={index} className={clsx(bodyCell, "px-1 text-center")}>
                      <Verdict cell={cell} />
                    </td>
                  ))}
                  {hasScore && <td className={clsx(bodyCell, "px-3 text-right tabular-nums")}>{correct}</td>}
                  <td className={clsx(bodyCell, pinnedCell, "right-0 pr-5 pl-3 text-right font-semibold tabular-nums")}>{points}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {/* The pinned cells would cover the scroller's own focus outline. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 z-30 -outline-offset-2 outline-brand-primary peer-focus-visible:outline-2"
        />
      </div>
    </>
  )
}

export default ResultMatrix
