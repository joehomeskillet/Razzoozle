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

/**
 * DeepSeaFinalResults — player finish order flowing from right to left.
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
        className="mx-auto mt-8 flex min-h-0 w-full max-w-5xl flex-1 flex-row-reverse flex-wrap-reverse content-center justify-center gap-3 overflow-y-auto"
      >
        {rows.map((row) => {
          return (
            <li
              key={`${row.rank}:${row.username}:${row.points}`}
              className="border-primary/40 bg-primary/20 relative flex max-w-sm min-w-52 flex-1 items-center gap-4 rounded-full border px-5 py-3 text-start"
            >
              <span className="bg-primary text-text flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-2xl font-extrabold tabular-nums">
                <span className="sr-only">
                  {t("game:leaderboard.place", { rank: row.rank })}
                </span>
                <span aria-hidden="true">{row.rank}</span>
              </span>
              <span
                title={row.username}
                className="min-w-0 flex-1 truncate text-xl font-semibold"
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
                className="bg-accent/60 absolute inset-x-6 bottom-2 h-px"
              />
            </li>
          )
        })}
      </ol>
    </section>
  )
}

export default DeepSeaFinalResults
