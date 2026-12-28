import clsx from "clsx"
import { useId, useLayoutEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import { useGameAudience } from "@razzoozle/web/features/game/audience"
import { STAGE_TITLE } from "@razzoozle/web/features/game/utils/answers"

export interface FinalStandingsRow {
  username: string
  points: number
  rank: number
}

export interface FinalStandingsProps {
  rows: FinalStandingsRow[]
}

const rowKey = ({ rank, username }: FinalStandingsRow) => `${rank}-${username}`

// Above this many rows one column no longer fits a 768px-high beamer.
const SINGLE_COLUMN_MAX_ROWS = 10

/**
 * How many rows the projector shows whole: nobody scrolls it. The line below the
 * list keeps its height without a text, so the count cannot change the space it
 * comes from.
 */
const useRowsThatFit = (enabled: boolean, total: number, firstRow?: string) => {
  const list = useRef<HTMLOListElement>(null)
  const [fit, setFit] = useState(total)

  useLayoutEffect(() => {
    const el = list.current
    const row = el?.firstElementChild as HTMLElement | null | undefined
    if (!enabled || !el || !row || typeof ResizeObserver === "undefined") return
    const measure = () => {
      const { rowGap, gridTemplateColumns } = getComputedStyle(el)
      const gap = parseFloat(rowGap) || 0
      // One line of text and the border. The row itself may be stretched.
      const height = row.lastElementChild!.getBoundingClientRect().height + row.offsetHeight - row.clientHeight
      const perColumn = Math.max(1, Math.floor((el.clientHeight + gap) / (height + gap)))
      setFit(perColumn * gridTemplateColumns.split(" ").length)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    observer.observe(row)
    return () => observer.disconnect()
    // A new leader brings a new first row. The old one is gone and measures nothing.
  }, [enabled, total, firstRow])

  return { list, count: enabled ? Math.min(fit, total) : total }
}

/**
 * FinalStandings — the "Gesamtrangliste" on the presenter, shared by the classic
 * podium and the experience finales. Rows follow design.md §3·B (LeaderboardRow).
 * Scaffolded via `pnpm g:display FinalStandings`.
 */
export function FinalStandings({ rows }: FinalStandingsProps) {
  const headingId = useId()
  const { t } = useTranslation()
  const twoColumns = rows.length > SINGLE_COLUMN_MAX_ROWS
  // The rows of the projector give up height until the class fits.
  const isDisplay = useGameAudience() === "display"
  const { list, count } = useRowsThatFit(isDisplay, rows.length, rows[0] && rowKey(rows[0]))
  const missing = rows.length - count
  const trackRows = twoColumns ? Math.ceil(count / 2) : count

  return (
    <section
      data-testid="final-standings"
      aria-labelledby={headingId}
      className={clsx(
        "mx-auto flex h-full min-h-0 w-full max-w-7xl flex-1 flex-col items-center",
        isDisplay ? "gap-2 px-4 pt-3 pb-1" : "gap-6 p-4",
        isDisplay && !twoColumns && "lg:gap-6 lg:p-4",
      )}
    >
      <h2
        id={headingId}
        className={`shrink-0 ${STAGE_TITLE}`}
      >
        {t("game:finalResults.overall")}
      </h2>

      {/* Ranks run down the left column first. The rows size themselves, so a
          whole class scrolls down instead of spilling into columns off-screen. */}
      <ol
        ref={list}
        style={
          twoColumns || isDisplay
            ? { gridTemplateRows: `repeat(${trackRows}, ${isDisplay ? "minmax(auto, 3rem)" : "auto"})` }
            : undefined
        }
        className={clsx(
          "grid min-h-0 w-full flex-1 grid-cols-1 content-start",
          isDisplay ? "gap-1 overflow-hidden" : "gap-2 overflow-y-auto",
          twoColumns
            ? "md:grid-flow-col md:grid-cols-2 md:gap-x-6"
            : "max-w-3xl",
        )}
      >
        {rows.slice(0, count).map((row) => (
          <li
            key={rowKey(row)}
            data-testid={`final-standings-row-${row.rank}`}
            className={clsx(
              "flex items-center gap-2 rounded-theme border border-hairline bg-surface px-3 font-semibold text-field-ink sm:gap-4 sm:px-4",
              isDisplay ? "text-stage-label leading-tight" : "min-h-11 py-2 text-base sm:text-xl lg:leading-tight",
              // Two columns of a whole class only fit a projector with the smallest readable size.
              twoColumns ? "lg:text-[clamp(1.25rem,2.2vh,1.75rem)]" : "lg:text-stage-value",
            )}
          >
            <span className="min-w-7 shrink-0 font-bold tabular-nums sm:min-w-10">
              <span className="sr-only">
                {t("game:leaderboard.place", { rank: row.rank })}
              </span>
              <span aria-hidden="true">{row.rank}.</span>
            </span>
            <span
              title={row.username}
              className={clsx("min-w-0 flex-1", isDisplay ? "truncate" : "max-sm:line-clamp-2 max-sm:wrap-anywhere sm:truncate")}
            >
              {row.username}
            </span>
            <span className="shrink-0 font-bold tabular-nums">
              {t("game:finalResults.points", { count: row.points })}
            </span>
          </li>
        ))}
      </ol>
      {isDisplay && (
        <p aria-hidden={missing === 0} className="shrink-0 text-stage-label leading-none font-medium whitespace-nowrap text-field-ink">
          {missing > 0 ? t("game:leaderboard.andMore", { count: missing }) : "\u00a0"}
        </p>
      )}
    </section>
  )
}

export default FinalStandings
