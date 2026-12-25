import { useEffect, useId } from "react"
import { useTranslation } from "react-i18next"

import type { FinalResultsProjection } from "../../../../../../../rust/protocol/bindings/FinalResultsProjection"
import { playFinaleFanfareSound } from "../../utils/finaleFanfareSound"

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
 * WP-33a: Plays finale fanfare on mount.
 */
export function FlowerBattleFinalResults({
  projection,
  heading,
  className,
}: FlowerBattleFinalResultsProps) {
  const headingId = useId()
  const { t } = useTranslation()
  // Growth decides the battle, so a winner can have fewer points than a loser.
  const isWinner = (teamId: string) =>
    projection.winnerTeamIds?.includes(teamId) ?? false
  const standings = projection.teamStandings ?? []
  // Standings are built from the players. A winner whose last member was removed
  // has none and, as in the win check, no points.
  const teams = [
    ...standings,
    ...(projection.winnerTeamIds ?? [])
      .filter((id) => !standings.some(({ teamId }) => teamId === id))
      .map((teamId) => ({ teamId, points: 0 })),
  ]
  const rows =
    teams.length > 0
      ? [...teams]
          .sort(
            (left, right) =>
              Number(isWinner(right.teamId)) - Number(isWinner(left.teamId)) ||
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
            rank: isWinner(team.teamId) ? 1 : index + 1,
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

  // WP-33a: Play finale fanfare on mount, once per completion.
  useEffect(() => {
    playFinaleFanfareSound()
  }, [])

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
        className="mx-auto mt-8 flex min-h-0 w-full max-w-5xl flex-1 flex-col gap-3 overflow-y-auto"
      >
        {rows.map((row) => {
          return (
            <li
              key={row.key}
              className="border-primary/40 bg-primary/20 relative flex items-center gap-4 rounded-2xl border px-5 py-3 text-start"
            >
              <span className="bg-primary text-text flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-2xl font-extrabold tabular-nums">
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
