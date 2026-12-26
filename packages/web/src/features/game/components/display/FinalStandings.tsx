import clsx from "clsx"
import { useId } from "react"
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

// Above this many rows one column no longer fits a 768px-high beamer.
const SINGLE_COLUMN_MAX_ROWS = 10
// The largest class of the lobby. Two columns of it fit from 1366×657.
const DISPLAY_MAX_ROWS = 36

/**
 * FinalStandings — the "Gesamtrangliste" on the presenter, shared by the classic
 * podium and the experience finales. Rows follow design.md §3·B (LeaderboardRow).
 * Scaffolded via `pnpm g:display FinalStandings`.
 */
export function FinalStandings({ rows }: FinalStandingsProps) {
  const headingId = useId()
  const { t } = useTranslation()
  const twoColumns = rows.length > SINGLE_COLUMN_MAX_ROWS
  // Nobody scrolls the projector: its rows give up height until the class fits.
  const dense = useGameAudience() === "display" && twoColumns
  const shown = dense ? rows.slice(0, DISPLAY_MAX_ROWS) : rows
  const missing = rows.length - shown.length

  return (
    <section
      data-testid="final-standings"
      aria-labelledby={headingId}
      className={clsx(
        "mx-auto flex h-full min-h-0 w-full max-w-7xl flex-1 flex-col items-center gap-6 p-4",
        dense && "lg:gap-2 lg:pt-3 lg:pb-1",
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
        style={
          twoColumns
            ? { gridTemplateRows: `repeat(${Math.ceil(shown.length / 2)}, ${dense ? "minmax(auto, 3rem)" : "auto"})` }
            : undefined
        }
        className={clsx(
          "grid min-h-0 w-full flex-1 grid-cols-1 content-start gap-2 overflow-y-auto",
          twoColumns
            ? "md:grid-flow-col md:grid-cols-2 md:gap-x-6"
            : "max-w-3xl",
          dense && "lg:gap-y-1",
        )}
      >
        {shown.map((row) => (
          <li
            key={`${row.rank}-${row.username}`}
            data-testid={`final-standings-row-${row.rank}`}
            className={clsx(
              "flex min-h-11 items-center gap-2 rounded-theme border border-hairline bg-surface px-3 py-2 text-base font-semibold text-field-ink sm:gap-4 sm:px-4 sm:text-xl lg:leading-tight",
              // Two columns of a whole class only fit a projector with the smallest readable size.
              twoColumns ? "lg:text-[clamp(1.25rem,2.2vh,1.75rem)]" : "lg:text-stage-value",
              dense && "lg:min-h-0 lg:py-0",
            )}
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
      {missing > 0 && (
        <p className="shrink-0 text-lg font-medium text-field-ink lg:text-stage-label lg:leading-none">
          {t("game:leaderboard.andMore", { count: missing })}
        </p>
      )}
    </section>
  )
}

export default FinalStandings
