import { teamDot } from "@razzoozle/web/features/game/utils/teams"
import { useId } from "react"
import { useTranslation } from "react-i18next"

import type { FinalResultsProjection } from "../../../../../../../rust/protocol/bindings/FinalResultsProjection"

export interface PyramidFinalResultsProps {
  projection: FinalResultsProjection
  heading: string
  className?: string
}

const STEP_WIDTHS = [
  "w-full sm:w-9/12",
  "w-full sm:w-10/12",
  "w-full sm:w-11/12",
  "w-full",
] as const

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
      className={`display-stage flex h-full w-full flex-col text-game-fg ${className ?? ""}`}
    >
      <header className="shrink-0 text-center">
        <h2
          id={headingId}
          className="font-display text-4xl font-extrabold tracking-tight text-balance lg:text-stage-title"
        >
          {heading}
        </h2>
        {teams.length > 0 && (
          <p className="mt-2 text-base font-semibold text-balance sm:text-xl lg:text-stage-value lg:leading-tight">
            {t("game:finalResults.pyramidRanking")}
          </p>
        )}
      </header>

      <ol
        aria-live="polite"
        className="mx-auto mt-4 flex min-h-0 w-full max-w-5xl flex-1 flex-col items-start justify-start supports-[justify-content:safe_center]:justify-center-safe gap-3 overflow-y-auto sm:mt-8 lg:mt-4 lg:max-w-[75vw]"
      >
        {rows.map((row, index) => {
          const stepWidth =
            STEP_WIDTHS[Math.min(index, STEP_WIDTHS.length - 1)] ?? "w-full"
          const dot = teams.length > 0 && teamDot(row.key)
          return (
            <li
              key={row.key}
              className={`${stepWidth} relative mx-auto flex shrink-0 items-center gap-2 overflow-hidden rounded-theme border border-hairline bg-surface px-3 py-3 text-start text-field-ink sm:gap-4 sm:px-5 lg:py-2 lg:text-[min(5vh,2.9vw)]`}
            >
              <span className="bg-brand-primary text-primary-contrast-text flex size-9 shrink-0 items-center justify-center rounded-lg text-lg font-extrabold tabular-nums sm:size-12 sm:text-2xl lg:size-[1.6em] lg:text-[1em]">
                <span className="sr-only">
                  {t("game:leaderboard.place", { rank: row.rank })}
                </span>
                <span aria-hidden="true">{row.rank}</span>
              </span>
              {dot && <span aria-hidden="true" className={`size-3 shrink-0 rounded-full lg:size-[0.5em] ${dot}`} />}
              <span
                title={row.name}
                className="min-w-0 flex-1 truncate text-lg font-semibold sm:text-2xl lg:text-[1em] lg:leading-tight"
              >
                {row.name}
              </span>
              <span className="shrink-0 text-lg font-bold tabular-nums sm:text-xl lg:text-[1em] lg:leading-tight">
                <span className="sr-only">
                  {t("game:podium.points")}: {row.points}
                </span>
                <span aria-hidden="true">{row.points}</span>
              </span>
              <span
                aria-hidden="true"
                className={`${dot || "bg-brand-accent"} absolute inset-x-0 bottom-0 h-1`}
              />
            </li>
          )
        })}
      </ol>
    </section>
  )
}

export default PyramidFinalResults
