import { RichText } from "@razzoozle/web/components/RichText"
import { buildResultMatrix, hasAnswer } from "@razzoozle/web/features/manager/components/results/resultMatrix"
import { gameValueFormat } from "@razzoozle/web/features/game/utils/score"
import { formatDropPinCoordinates, formatResultAnswer, formatResultSolution } from "@razzoozle/web/features/manager/utils/answerCorrectness"
import { answerLabel } from "@razzoozle/web/features/game/utils/answers"
import { useResultModal } from "@razzoozle/web/features/manager/contexts/result-modal-context"
import Button from "@razzoozle/web/components/Button"
import clsx from "clsx"
import { Check, Eye, EyeOff, X } from "lucide-react"
import { useMemo, useRef, useState, type UIEvent } from "react"
import { useTranslation } from "react-i18next"

const answerBadge =
  "inline-flex max-w-full items-center gap-1.5 rounded-lg bg-surface-3 px-2 py-1 text-xs text-ink"

// Head and body are separate boxes, so both use the same fixed column tracks.
// Name and points stay pinned and leave room for the middle columns at 375 px.
const tableClass =
  "w-full min-w-128 table-fixed border-separate border-spacing-0 text-sm sm:min-w-164"

const columns = (
  <colgroup>
    <col className="w-28 sm:w-48" />
    <col className="w-44" />
    <col className="w-32 sm:w-36" />
    <col className="w-24 sm:w-36" />
  </colgroup>
)

const headCell = "px-3 py-2.5 wrap-anywhere first:pl-5 last:pr-5"
const bodyCell = "border-b border-line px-3 py-2.5 first:pl-5 last:pr-5"
const pinnedHeadCell = "sticky bg-surface-2"
const pinnedBodyCell =
  "sticky bg-surface group-hover:bg-surface-2"

/** Sits above the table on the right in both views and hides every name at once. */
export const NamesToggle = () => {
  const { showNames, toggleShowNames } = useResultModal()
  const { t } = useTranslation()

  return (
    <Button type="button" variant="secondary" size="sm" onClick={toggleShowNames}>
      {showNames ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
      <span>{t(showNames ? "manager:resultView.hideNames" : "manager:resultView.showNames")}</span>
    </Button>
  )
}

/** A name in either table leads to that person's sheet. */
export const PersonName = ({ children, onOpen }: { children: string; onOpen?: () => void }) =>
  onOpen ? (
    <button
      type="button"
      onClick={onOpen}
      className="min-h-11 min-w-11 max-w-full text-left underline decoration-line underline-offset-4 wrap-anywhere hover:decoration-current focus-visible:outline-2 focus-visible:outline-brand-primary sm:min-h-6"
    >
      {children}
    </button>
  ) : children

/** Stands where a scored question has a check or a cross. */
export const UnscoredMark = () => {
  const { t } = useTranslation()
  return <span role="img" aria-label={t("quizz:question.config.unscored")} className="text-ink-subtle">·</span>
}

const ResultModalTable = ({ onOpenPerson }: { onOpenPerson?: (key: string) => void }) => {
  const { result, questionResult, isAnswerCorrect, isScored, players } = useResultModal()
  const { rows } = useMemo(() => buildResultMatrix(result, players), [result, players])
  const { t, i18n } = useTranslation()
  const format = gameValueFormat(i18n?.language)
  const headRef = useRef<HTMLDivElement>(null)
  const [scrollerFocusVisible, setScrollerFocusVisible] = useState(false)

  const type = questionResult.type
  const authoredSolutions = type === "type-answer" ? questionResult.acceptedAnswers
    : type === "sentence-builder" || type === "wortarten" ? [formatResultSolution(questionResult)]
    : undefined

  const followBody = (event: UIEvent<HTMLDivElement>) => {
    if (headRef.current) {
      headRef.current.scrollLeft = event.currentTarget.scrollLeft
    }
  }

  // Copy plus original index: descending totals, ties keep engine order.
  // Sort mutates only this copy, never playerAnswers or players.
  const rankedAnswers = questionResult.playerAnswers
    .map((pa, index) => ({ pa, index, points: players.row(pa.playerName, pa.playerId)?.points }))
    .sort((a, b) => a.points === b.points
      ? a.index - b.index
      : (b.points ?? -Infinity) - (a.points ?? -Infinity),
    )

  return (
    <>
      <div className="flex items-center justify-end border-b border-line px-5 py-2">
        <NamesToggle />
      </div>

      {/* A horizontal scroller would capture the sticky head, so the head sits
          outside it and follows its position. The roles join both boxes into
          one table for assistive technology. */}
      <div
        role="table"
        aria-label={t("manager:result.table.label")}
        // The pinned cells would cover the scroller's own focus outline.
        className={clsx(
          "relative after:pointer-events-none after:absolute after:inset-0 after:z-30 after:-outline-offset-2 after:outline-brand-primary",
          scrollerFocusVisible && "after:outline-2",
        )}
      >
        <div
          ref={headRef}
          role="rowgroup"
          className="sticky top-0 z-20 overflow-hidden bg-surface-2"
        >
          <table role="presentation" className={tableClass}>
            {columns}
            <thead>
              <tr
                role="row"
                className="text-left text-sm font-medium text-ink-muted"
              >
                <th
                  role="columnheader"
                  className={clsx(headCell, pinnedHeadCell, "left-0")}
                >
                  {t("manager:result.table.player")}
                </th>
                <th role="columnheader" className={headCell}>
                  {t("manager:result.table.answer")}
                </th>
                <th role="columnheader" className={headCell}>
                  {t("manager:result.table.correctIncorrect")}
                </th>
                <th
                  role="columnheader"
                  className={clsx(
                    headCell,
                    pinnedHeadCell,
                    "right-0 text-right whitespace-nowrap",
                  )}
                >
                  <span className="sm:hidden">{t("manager:result.table.points")}</span>
                  <span className="hidden sm:inline">{t("manager:result.table.totalPoints")}</span>
                </th>
              </tr>
            </thead>
          </table>
        </div>
        <div
          role="rowgroup"
          tabIndex={0}
          aria-label={t("manager:result.table.label")}
          onScroll={followBody}
          onFocus={(e) => {
            setScrollerFocusVisible(e.target.matches(":focus-visible"))
          }}
          onBlur={() => setScrollerFocusVisible(false)}
          className="console-scroll overflow-x-auto overscroll-x-contain outline-none"
        >
          <table role="presentation" className={tableClass}>
            {columns}
            <tbody>
              {rankedAnswers.map(({ pa, index, points }) => {
                const isSlider = questionResult.type === "slider"
                const isCorrect = isAnswerCorrect(pa)
                const place = players.row(pa.playerName, pa.playerId)?.index
                const key = place === undefined ? undefined : rows[place - 1].key
                const textAnswer =
                  pa.answerText != null || pa.answerOrder?.length || isSlider ||
                  questionResult.type === "confidence" || questionResult.type === "micro-lesson"
                    // The usual text of a pin is its verdict.
                    ? questionResult.type === "drop-pin" && !isScored
                      ? formatDropPinCoordinates(pa.answerText)
                      : formatResultAnswer(questionResult, pa, t, isCorrect, format)
                    : null
                const label =
                  pa.answerId !== null
                    ? answerLabel(pa.answerId)
                    : null
                // These structured answers resolve indices or IDs to authored text.
                const isAuthored = pa.answerText == null || type === "fill-blank" || type === "matching" ||
                  type === "sequencing" || (textAnswer !== null && authoredSolutions?.includes(textAnswer))

                return (
                  <tr
                    key={pa.playerId ?? index}
                    role="row"
                    className="group hover:bg-surface-2"
                  >
                    <td
                      role="cell"
                      className={clsx(
                        bodyCell,
                        pinnedBodyCell,
                        "left-0 font-medium wrap-anywhere text-ink",
                      )}
                    >
                      {/* Someone who left the roster has no sheet. */}
                      <PersonName onOpen={onOpenPerson && key !== undefined ? () => onOpenPerson(key) : undefined}>
                        {players.name(pa.playerName, pa.playerId)}
                      </PersonName>
                    </td>
                    <td role="cell" className={bodyCell}>
                      {textAnswer !== null ? (
                        <span className={textAnswer
                          ? clsx("inline-block max-w-full break-words wrap-anywhere rounded-lg bg-surface-3 px-2 py-1 align-middle text-xs font-medium text-ink-muted", isSlider && "font-semibold tabular-nums")
                          : "text-xs text-ink-subtle"}>
                          {isAuthored ? <RichText text={textAnswer || "—"} /> : textAnswer || "—"}
                        </span>
                      ) : pa.answerIds != null ? (
                        // Multiple-select: one badge per selected option
                        <div className="flex flex-wrap gap-1">
                          {pa.answerIds.length > 0 ? (
                            pa.answerIds.map((id) => (
                              <span key={id} className={answerBadge}>
                                <span className="font-bold">
                                  {answerLabel(id)}
                                </span>
                                <span className="min-w-0 truncate">
                                  <RichText text={questionResult.answers?.[id] ?? String(id)} />
                                </span>
                              </span>
                            ))
                          ) : (
                            <span className="text-xs text-ink-subtle">
                              —
                            </span>
                          )}
                        </div>
                      ) : pa.answerId === null ? (
                        <span className="text-xs text-ink-subtle">
                          —
                        </span>
                      ) : label ? (
                        <span className={answerBadge}>
                          <span className="font-bold">{label}</span>
                          <span className="min-w-0 truncate">
                            <RichText text={questionResult.answers?.[pa.answerId] ?? String(pa.answerId)} />
                          </span>
                        </span>
                      ) : (
                        <span className="text-xs text-ink-subtle">
                          —
                        </span>
                      )}
                    </td>
                    <td role="cell" className={bodyCell}>
                      {!isScored ? (
                        <UnscoredMark />
                      ) : isCorrect ? (
                        <span className="bg-status-online-bg text-status-online-text inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs">
                          <Check className="size-3.5" />{" "}
                          {t("manager:result.table.correct")}
                        </span>
                      ) : !hasAnswer(pa) ? (
                        <span className="text-xs text-ink-subtle">{t("manager:resultView.noAnswer")}</span>
                      ) : (
                        <span className="bg-status-offline-bg text-status-offline-text inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs">
                          <X className="size-3.5" />{" "}
                          {t("manager:result.table.incorrect")}
                        </span>
                      )}
                    </td>
                    <td
                      role="cell"
                      className={clsx(
                        bodyCell,
                        pinnedBodyCell,
                        "right-0 text-right font-semibold text-ink-muted tabular-nums",
                      )}
                    >
                      {points ?? t("manager:result.unassignedPoints")}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
    </>
  )
}

export default ResultModalTable
