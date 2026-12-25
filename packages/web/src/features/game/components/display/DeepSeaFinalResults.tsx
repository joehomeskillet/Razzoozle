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

// Above this many players the cards shrink and the list widens, so a class
// of 30 fits a 1366x768 beamer without scrolling.
const MAX_LARGE_CARDS = 20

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

  const compact = rows.length > MAX_LARGE_CARDS

  return (
    <section
      data-testid="finale-container"
      aria-labelledby={headingId}
      className={`display-stage bg-secondary text-text flex h-full w-full flex-col p-8 ${className ?? ""}`}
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
        className={`mx-auto mt-8 grid min-h-0 w-full flex-1 grid-cols-[repeat(auto-fit,minmax(13rem,1fr))] content-center-safe overflow-y-auto ${compact ? "max-w-7xl gap-2" : "max-w-5xl gap-3"}`}
      >
        {rows.map((row) => {
          return (
            <li
              key={`${row.rank}:${row.username}:${row.points}`}
              className={`border-primary/40 bg-primary/20 relative flex min-w-0 items-center rounded-full border text-start ${compact ? "gap-3 px-4 py-2" : "gap-4 px-5 py-3"}`}
            >
              <span className={`bg-primary text-text flex shrink-0 items-center justify-center rounded-full font-extrabold tabular-nums ${compact ? "h-10 w-10 text-xl" : "h-12 w-12 text-2xl"}`}>
                <span className="sr-only">
                  {t("game:leaderboard.place", { rank: row.rank })}
                </span>
                <span aria-hidden="true">{row.rank}</span>
              </span>
              <span
                title={row.username}
                className={`min-w-0 flex-1 truncate font-semibold ${compact ? "text-lg" : "text-xl"}`}
              >
                {row.username}
              </span>
              <span className="text-accent shrink-0 text-lg font-bold tabular-nums">
                <span className="sr-only">
                  {t("game:podium.points")}: {row.points}
                </span>
                <span aria-hidden="true">{row.points}</span>
              </span>
              <span
                aria-hidden="true"
                className={`bg-accent/60 absolute inset-x-6 h-px ${compact ? "bottom-1" : "bottom-2"}`}
              />
            </li>
          )
        })}
      </ol>
    </section>
  )
}

export default DeepSeaFinalResults
