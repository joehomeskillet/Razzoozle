import clsx from "clsx"
import { useId } from "react"
import { useTranslation } from "react-i18next"

export interface FinalStandingsRow {
  username: string
  points: number
  rank: number
}

export interface FinalStandingsProps {
  rows: FinalStandingsRow[]
}

// Above this many rows one column no longer fits a 768px-high beamer.
const SINGLE_COLUMN_MAX_ROWS = 10

/**
 * FinalStandings — the "Gesamtrangliste" on the presenter, shared by the classic
 * podium and the experience finales. Rows follow design.md §3·B (LeaderboardRow).
 * Scaffolded via `pnpm g:display FinalStandings`.
 */
export function FinalStandings({ rows }: FinalStandingsProps) {
  const headingId = useId()
  const { t } = useTranslation()
  const twoColumns = rows.length > SINGLE_COLUMN_MAX_ROWS

  return (
    <section
      data-testid="final-standings"
      aria-labelledby={headingId}
      className="mx-auto flex h-full min-h-0 w-full max-w-7xl flex-1 flex-col items-center gap-6 p-4"
    >
      <h2
        id={headingId}
        className="text-field-ink shrink-0 text-center text-3xl font-bold md:text-5xl"
      >
        {t("game:finalResults.overall")}
      </h2>

      {/* Ranks run down the left column first. The rows size themselves, so a
          whole class scrolls down instead of spilling into columns off-screen. */}
      <ol
        style={
          twoColumns
            ? { gridTemplateRows: `repeat(${Math.ceil(rows.length / 2)}, auto)` }
            : undefined
        }
        className={clsx(
          "grid min-h-0 w-full flex-1 grid-cols-1 content-start gap-2 overflow-y-auto",
          twoColumns
            ? "md:grid-flow-col md:grid-cols-2 md:gap-x-6"
            : "max-w-3xl",
        )}
      >
        {rows.map((row) => (
          <li
            key={`${row.rank}-${row.username}`}
            data-testid={`final-standings-row-${row.rank}`}
            className="text-field-ink flex min-h-11 items-center gap-2 rounded-[var(--radius-theme)] border border-[var(--border-hairline)] bg-[var(--surface)] px-3 py-2 text-base font-semibold sm:gap-4 sm:px-4 sm:text-xl"
          >
            <span className="min-w-7 shrink-0 font-bold tabular-nums sm:min-w-10">
              <span className="sr-only">
                {t("game:leaderboard.place", { rank: row.rank })}
              </span>
              <span aria-hidden="true">{row.rank}.</span>
            </span>
            <span title={row.username} className="min-w-0 flex-1 max-sm:line-clamp-2 max-sm:wrap-anywhere sm:truncate">
              {row.username}
            </span>
            <span className="shrink-0 font-bold tabular-nums">
              {t("game:finalResults.points", { count: row.points })}
            </span>
          </li>
        ))}
      </ol>
    </section>
  )
}

export default FinalStandings
