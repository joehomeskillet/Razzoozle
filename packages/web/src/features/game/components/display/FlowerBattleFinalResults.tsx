import type { FlowerBattleState } from "@razzoozle/common/types/game/experience"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"

import type { FinalResultsProjection } from "../../../../../../../rust/protocol/bindings/FinalResultsProjection"

import { WorldStandings } from "./WorldStandings"

export interface FlowerBattleFinalResultsProps {
  projection: FinalResultsProjection
  state?: FlowerBattleState
  heading: ReactNode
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
  state,
  heading,
  className,
}: FlowerBattleFinalResultsProps) {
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
      .map((teamId) => ({ teamId, points: 0, growthStage: undefined, rank: undefined })),
  ]
  const firstGrowthStage = standings[0]?.growthStage
  const belowGoal = firstGrowthStage == null
    ? !projection.winnerTeamIds?.length
    : firstGrowthStage < 10
  const rows =
    teams.length > 0
      ? [...teams]
          .sort(
            (left, right) =>
              (left.rank ?? Infinity) - (right.rank ?? Infinity) ||
              Number(isWinner(right.teamId)) - Number(isWinner(left.teamId)) ||
              (right.growthStage ?? 0) - (left.growthStage ?? 0) ||
              right.points - left.points ||
              compareText(left.teamId, right.teamId),
          )
          .map((team, _, sorted) => {
            const plant = state?.teams?.find(({ name }) => name === team.teamId)
            const growth = team.growthStage ?? plant?.growthStage
            // Older snapshots have winners but no ranks. A tie must not include a losing team.
            const rank = team.rank ?? (isWinner(team.teamId) ? 1 : 1 + sorted.findIndex(other =>
              !isWinner(other.teamId) && other.growthStage === team.growthStage && other.points === team.points))
            return {
              teamId: team.teamId,
              rank,
              level: growth != null ? t("game:phone.finish.flower", { value: growth }) : undefined,
              name: t(`game:teams.${team.teamId}`, {
                defaultValue: team.teamId.charAt(0).toUpperCase() + team.teamId.slice(1),
              }),
              points: team.points,
            }
          })
      : [...projection.displayResults]
          .sort(
            (left, right) =>
              left.rank - right.rank ||
              right.points - left.points ||
              compareText(left.username, right.username),
          )
          .map((player) => ({
            name: player.username,
            points: player.points,
            rank: player.rank,
          }))

  return (
    <WorldStandings
      title={heading}
      subtitle={teams.length > 0
        ? t(belowGoal ? "game:finalResults.flowerNoWinner" : "game:finalResults.flowerRanking")
        : undefined}
      className={className}
      rows={rows}
    />
  )
}

export default FlowerBattleFinalResults
