import { useId } from "react"

import type { FinalResultsProjection } from "../../../../../../../rust/protocol/bindings/FinalResultsProjection"

export interface FlowerBattleFinalResultsProps {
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
 * FlowerBattleFinalResults — team-first finale standings on shallow garden beds.
 * Scaffolded via `pnpm g:display FlowerBattleFinalResults`.
 */
export function FlowerBattleFinalResults({
  projection,
  heading,
  className,
}: FlowerBattleFinalResultsProps) {
  const headingId = useId()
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
            name: team.teamId,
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
        aria-label={`${heading} rankings`}
        aria-live="polite"
        className="mx-auto mt-8 flex min-h-0 w-full max-w-5xl flex-1 flex-col gap-3 overflow-y-auto"
      >
        {rows.map((row) => {
          const accessibleName = `Rank ${row.rank}: ${row.name}, ${row.points} points`
          return (
            <li
              key={row.key}
              aria-label={accessibleName}
              className="border-primary/40 bg-primary/20 relative flex items-center gap-4 rounded-2xl border px-5 py-3 text-start"
            >
              <span
                aria-hidden="true"
                className="bg-primary text-text flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-2xl font-extrabold tabular-nums"
              >
                {row.rank}
              </span>
              <span
                aria-hidden="true"
                title={row.name}
                className="min-w-0 flex-1 truncate text-2xl font-semibold"
              >
                {row.name}
              </span>
              <span
                aria-hidden="true"
                className="text-accent shrink-0 text-xl font-bold tabular-nums"
              >
                {row.points}
              </span>
              <span
                aria-hidden="true"
                className="bg-accent absolute inset-x-5 bottom-0 h-1 rounded-t-full"
              />
            </li>
          )
        })}
      </ol>
    </section>
  )
}

export default FlowerBattleFinalResults
