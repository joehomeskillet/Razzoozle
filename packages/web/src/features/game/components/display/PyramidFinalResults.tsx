import type { PyramidState } from "@razzoozle/common/types/game/experience"
import { competitionRanks } from "@razzoozle/web/features/game/utils/rank"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"

import type { FinalResultsProjection } from "../../../../../../../rust/protocol/bindings/FinalResultsProjection"

import { WorldStandings } from "./WorldStandings"

export interface PyramidFinalResultsProps {
  projection: FinalResultsProjection
  state?: PyramidState
  heading: ReactNode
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
  state,
  heading,
  className,
}: PyramidFinalResultsProps) {
  const { t } = useTranslation()
  const teams = [...(projection.teamStandings ?? [])].sort(
    (left, right) => right.points - left.points || compareText(left.teamId, right.teamId),
  )
  const ranks = competitionRanks(teams)
  const rows =
    teams.length > 0
      ? teams.map((team, index) => {
          const step = state?.teamSteps?.find(({ teamId }) => teamId === team.teamId)?.step
          return {
            teamId: team.teamId,
            level: step != null ? t("game:phone.finish.step", { value: step }) : undefined,
            name: t(`game:teams.${team.teamId}`, {
              defaultValue:
                team.teamId.charAt(0).toUpperCase() + team.teamId.slice(1),
            }),
            points: team.points,
            rank: ranks[index],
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
      subtitle={teams.length > 0 ? t("game:finalResults.pyramidRanking") : undefined}
      className={className}
      steps={STEP_WIDTHS}
      rows={rows}
    />
  )
}

export default PyramidFinalResults
