import { isUnscoredQuestionType } from "@razzoozle/common/constants"
import { formatResultAnswer } from "@razzoozle/web/features/manager/utils/answerCorrectness"
import { answerLabel } from "@razzoozle/web/features/game/utils/answers"
import { useResultModal } from "@razzoozle/web/features/manager/contexts/result-modal-context"
import Button from "@razzoozle/web/components/Button"
import clsx from "clsx"
import { Check, Eye, EyeOff, X } from "lucide-react"
import { useRef, useState, type UIEvent } from "react"
import { useTranslation } from "react-i18next"

const answerBadge =
  "inline-flex max-w-full items-center gap-1.5 rounded-lg bg-[var(--surface-3)] px-2 py-1 text-xs text-[var(--ink)]"

// Head and body are separate boxes, so both use the same fixed column tracks.
// Name and points stay pinned and leave room for the middle columns at 375 px.
const tableClass =
  "w-full min-w-128 table-fixed border-separate border-spacing-0 text-sm sm:min-w-164"

const columns = (
  <colgroup>
    <col className="w-28 sm:w-40" />
    <col className="w-44 sm:w-52" />
    <col className="w-32 sm:w-36" />
    <col className="w-24 sm:w-36" />
  </colgroup>
)

const headCell = "px-3 py-2.5 wrap-anywhere sm:px-4"
const bodyCell = "border-b border-[var(--line)] px-3 py-2.5 sm:px-4"
const pinnedHeadCell = "sticky bg-[var(--surface-2)]"
const pinnedBodyCell =
  "sticky bg-[var(--surface)] group-hover:bg-[var(--surface-2)]"

const ResultModalTable = () => {
  const {
    questionResult,
    isAnswerCorrect,
    getPlayerPoints,
    displayName,
    showNames,
    toggleShowNames,
  } = useResultModal()
  const { t } = useTranslation()
  const headRef = useRef<HTMLDivElement>(null)
  const [scrollerFocusVisible, setScrollerFocusVisible] = useState(false)

  const followBody = (event: UIEvent<HTMLDivElement>) => {
    if (headRef.current) {
      headRef.current.scrollLeft = event.currentTarget.scrollLeft
    }
  }

  // Copy plus original index: descending totals, ties keep engine order.
  // Sort mutates only this copy, never playerAnswers or players.
  const rankedAnswers = questionResult.playerAnswers
    .map((pa, index) => ({ pa, index }))
    .sort((a, b) => {
      const byPoints =
        getPlayerPoints(b.pa.playerName) - getPlayerPoints(a.pa.playerName)

      return byPoints !== 0 ? byPoints : a.index - b.index
    })

  return (
    <>
      {/* Privacy toggle — masks player names as "Spieler N" across the table and
          answer breakdown. Default OFF; the manager opts in to reveal real
          names. role=switch so screen readers announce the on/off state. */}
      <div className="flex items-center justify-end border-b border-[var(--line)] px-5 py-2">
        <Button
          type="button"
          role="switch"
          aria-checked={showNames}
          onClick={toggleShowNames}
          variant="secondary"
          size="md"
          className="font-medium text-[var(--ink-medium)]"
        >
          {showNames ? (
            <Eye className="size-4 text-[var(--ink-subtle)]" aria-hidden />
          ) : (
            <EyeOff className="size-4 text-[var(--ink-faint)]" aria-hidden />
          )}
          <span>
            {t("manager:result.showNames", { defaultValue: "Namen anzeigen" })}
          </span>
          <span
            aria-hidden
            className={clsx(
              "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors",
              showNames ? "bg-[var(--color-primary)]" : "bg-[var(--surface-5)]",
            )}
          >
            <span
              className={clsx(
                "inline-block size-4 rounded-full bg-[var(--surface)] shadow-[var(--shadow-flat)] transition-transform",
                showNames ? "translate-x-4" : "translate-x-0.5",
              )}
            />
          </span>
        </Button>
      </div>

      {/* A horizontal scroller would capture the sticky head, so the head sits
          outside it and follows its position. The roles join both boxes into
          one table for assistive technology. */}
      <div
        role="table"
        aria-label={t("manager:result.table.label")}
        // The pinned cells would cover the scroller's own focus outline.
        className={clsx(
          "relative after:pointer-events-none after:absolute after:inset-0 after:z-30 after:-outline-offset-2 after:outline-[var(--color-primary)]",
          scrollerFocusVisible && "after:outline-2",
        )}
      >
        <div
          ref={headRef}
          role="rowgroup"
          className="sticky top-0 z-20 overflow-hidden bg-[var(--surface-2)] shadow-[var(--shadow-flat)]"
        >
          <table role="presentation" className={tableClass}>
            {columns}
            <thead>
              <tr
                role="row"
                className="text-left text-xs font-semibold tracking-wide text-[var(--ink-subtle)] uppercase"
              >
                <th
                  role="columnheader"
                  className={clsx(headCell, pinnedHeadCell, "left-0")}
                >
                  {t("manager:result.table.player")}
                </th>
                <th role="columnheader" className={headCell}>
                  {t("manager:result.table.answered")}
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
              {rankedAnswers.map(({ pa }) => {
                const isSlider = questionResult.type === "slider"
                const isUnscored = isUnscoredQuestionType(questionResult.type)
                const isCorrect = isAnswerCorrect(pa)
                const textAnswer =
                  pa.answerText != null || pa.answerOrder?.length || isSlider ||
                  questionResult.type === "confidence" || questionResult.type === "micro-lesson"
                    ? formatResultAnswer(questionResult, pa, t, isCorrect)
                    : null
                const label =
                  pa.answerId !== null
                    ? answerLabel(pa.answerId)
                    : null

                return (
                  <tr
                    key={pa.playerName}
                    role="row"
                    className="group hover:bg-[var(--surface-2)]"
                  >
                    <td
                      role="cell"
                      className={clsx(
                        bodyCell,
                        pinnedBodyCell,
                        "left-0 font-medium wrap-anywhere text-[var(--ink)]",
                      )}
                    >
                      {displayName(pa.playerName)}
                    </td>
                    <td role="cell" className={bodyCell}>
                      {textAnswer !== null ? (
                        <span className={textAnswer
                          ? clsx("inline-block max-w-full break-words wrap-anywhere rounded-lg bg-surface-3 px-2 py-1 align-middle text-xs font-medium text-ink-muted", isSlider && "font-semibold tabular-nums")
                          : "text-xs text-ink-subtle"}>
                          {textAnswer || "—"}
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
                                  {questionResult.answers?.[id] ?? id}
                                </span>
                              </span>
                            ))
                          ) : (
                            <span className="text-xs text-[var(--ink-subtle)]">
                              —
                            </span>
                          )}
                        </div>
                      ) : pa.answerId === null ? (
                        <span className="text-xs text-[var(--ink-subtle)]">
                          —
                        </span>
                      ) : label ? (
                        <span className={answerBadge}>
                          <span className="font-bold">{label}</span>
                          <span className="min-w-0 truncate">
                            {questionResult.answers?.[pa.answerId] ??
                              pa.answerId}
                          </span>
                        </span>
                      ) : (
                        <span className="text-xs text-[var(--ink-subtle)]">
                          —
                        </span>
                      )}
                    </td>
                    <td role="cell" className={bodyCell}>
                      {isUnscored ? (
                        <span className="text-[var(--ink-subtle)]">—</span>
                      ) : isCorrect ? (
                        <span className="bg-status-online-bg text-status-online-text inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs">
                          <Check className="size-3.5" />{" "}
                          {t("manager:result.table.correct")}
                        </span>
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
                        "right-0 text-right font-semibold text-[var(--ink-muted)] tabular-nums",
                      )}
                    >
                      {getPlayerPoints(pa.playerName)}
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
