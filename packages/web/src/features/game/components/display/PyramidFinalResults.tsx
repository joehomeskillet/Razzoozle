import { useId } from "react"
import { useTranslation } from "react-i18next"

import type { FinalResultsProjection } from "../../../../../../../rust/protocol/bindings/FinalResultsProjection"

export interface PyramidFinalResultsProps {
  projection: FinalResultsProjection
  heading: string
  className?: string
}

const STEP_WIDTHS = ["w-full", "w-11/12", "w-10/12", "w-9/12"] as const

const compareText = (left: string, right: string): number => {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

/**
 * PyramidFinalResults — finale standings arranged as an ascending stepped face.
 * Scaffolded via `pnpm g:display PyramidFinalResults`.
 */
export function PyramidFinalResults({
  projection,
  heading,
  className,
}: PyramidFinalResultsProps) {
  const headingId = useId()
  const { t } = useTranslation()
  const teams = projection.teamStandings ?? []
  const rows =
    teams.length > 0
      ? [...teams]
          .sort(
            (left, right) =>
              right.points - left.points ||
              compareText(left.teamId, right.teamId),
          )
          .map((team, index) => ({
            key: team.teamId,
            name: t(`game:teams.${team.teamId}`, {
              defaultValue:
                team.teamId.charAt(0).toUpperCase() + team.teamId.slice(1),
            }),
            points: team.points,
            rank: index + 1,
          }))
      : [...projection.displayResults]
          .sort(
            (left, right) =>
              left.rank - right.rank ||
              right.points - left.points ||
              compareText(left.username, right.username),
          )
          .map((player) => ({
            key: `${player.rank}:${player.username}:${player.points}`,
            name: player.username,
            points: player.points,
            rank: player.rank,
          }))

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
        className="mx-auto mt-8 flex min-h-0 w-full max-w-5xl flex-1 flex-col items-start gap-3 overflow-y-auto"
      >
        {rows.map((row, index) => {
          const stepWidth =
            STEP_WIDTHS[Math.min(index, STEP_WIDTHS.length - 1)] ?? "w-9/12"
          return (
            <li
              key={row.key}
              className={`${stepWidth} border-primary/40 bg-primary/20 relative ms-auto flex items-center gap-4 rounded-lg border px-5 py-3 text-start`}
            >
              <span className="bg-primary text-text flex h-12 w-12 shrink-0 items-center justify-center rounded-lg text-2xl font-extrabold tabular-nums">
                <span className="sr-only">
                  {t("game:leaderboard.place", { rank: row.rank })}
                </span>
                <span aria-hidden="true">{row.rank}</span>
              </span>
              <span
                title={row.name}
                className="min-w-0 flex-1 truncate text-2xl font-semibold"
              >
                {row.name}
              </span>
              <span className="text-accent shrink-0 text-xl font-bold tabular-nums">
                <span className="sr-only">
                  {t("game:podium.points")}: {row.points}
                </span>
                <span aria-hidden="true">{row.points}</span>
              </span>
              <span
                aria-hidden="true"
                className="bg-accent absolute inset-x-0 bottom-0 h-1"
              />
            </li>
          )
        })}
      </ol>
    </section>
  )
}

export default PyramidFinalResults
