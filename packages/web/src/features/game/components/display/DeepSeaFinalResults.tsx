import { useId } from "react"
import { useTranslation } from "react-i18next"

import type { FinalResultsProjection } from "../../../../../../../rust/protocol/bindings/FinalResultsProjection"

export interface DeepSeaFinalResultsProps {
  projection: FinalResultsProjection
  heading: string
  className?: string
}

const compareText = (left: string, right: string): number => {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

// Below this many players the list is a single column instead of a grid with
// empty cells.
const MIN_GRID_PLAYERS = 4

const rankBorder = (rank: number) =>
  rank === 1
    ? "border-l-8 border-l-tier-gold"
    : rank === 2
      ? "border-l-8 border-l-tier-silver"
      : rank === 3
        ? "border-l-8 border-l-tier-bronze"
        : ""

/**
 * DeepSeaFinalResults — player finish order, first place at the top left.
 * Scaffolded via `pnpm g:display DeepSeaFinalResults`.
 */
export function DeepSeaFinalResults({
  projection,
  heading,
  className,
}: DeepSeaFinalResultsProps) {
  const headingId = useId()
  const { t } = useTranslation()
  const rows = [...projection.displayResults].sort(
    (left, right) =>
      left.rank - right.rank || compareText(left.username, right.username),
  )

  return (
    <section
      data-testid="finale-container"
      aria-labelledby={headingId}
      className={`display-stage bg-secondary text-text flex h-full w-full flex-col p-8 lg:px-3 ${className ?? ""}`}
    >
      <header className="shrink-0 text-center">
        <h2
          id={headingId}
          className="font-display text-4xl font-extrabold tracking-tight"
        >
          {heading}
        </h2>
      </header>

      <ol
        aria-live="polite"
        style={
          rows.length >= MIN_GRID_PLAYERS
            ? { gridTemplateRows: `repeat(${Math.ceil(rows.length / 3)}, auto)` }
            : undefined
        }
        className={`mx-auto mt-8 grid min-h-0 w-full flex-1 content-start gap-3 overflow-y-auto supports-[align-content:safe_center]:content-center-safe ${rows.length < MIN_GRID_PLAYERS ? "max-w-2xl" : "max-w-384 sm:grid-cols-2 lg:mt-4 lg:grid-flow-col lg:grid-cols-3 lg:gap-x-3 lg:gap-y-1.5"}`}
      >
        {rows.map((row) => (
          <li
            key={`${row.rank}:${row.username}:${row.points}`}
            className={`flex min-w-0 items-center justify-between gap-3 rounded-[var(--radius-theme)] border border-[var(--border-hairline)] bg-[var(--surface)] px-4 py-2 text-start text-xl font-semibold text-[var(--game-fg)] lg:gap-2 lg:px-2 lg:py-0 lg:text-[2rem] lg:leading-12 ${rankBorder(row.rank)}`}
          >
            <span className="flex min-w-0 items-center gap-3 lg:gap-2">
              <span className="min-w-[2.2ch] shrink-0 text-end font-extrabold tabular-nums slashed-zero">
                <span className="sr-only">
                  {t("game:leaderboard.place", { rank: row.rank })}
                </span>
                <span aria-hidden="true">{row.rank}</span>
              </span>
              <span title={row.username} className="truncate">
                {row.username}
              </span>
            </span>
            <span className="shrink-0 font-bold tabular-nums slashed-zero">
              <span className="sr-only">
                {t("game:podium.points")}: {row.points}
              </span>
              <span aria-hidden="true">{row.points}</span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  )
}

export default DeepSeaFinalResults
