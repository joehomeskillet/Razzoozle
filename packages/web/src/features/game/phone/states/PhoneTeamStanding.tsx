import type { Team } from "@razzoozle/common/constants"
import type { PlayerTeamStanding } from "@razzoozle/common/types/game/socket"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { gameNumberFormat } from "../../utils/score"
import { Board } from "../Board"
import { FitText } from "../FitText"
import type { Extra } from "../resultModel"
import { useTeamArt } from "../useTeamArt"

export interface PhoneTeamStandingProps {
  standing: PlayerTeamStanding | null
  team?: Team
  world?: Extra
  children?: ReactNode
}

/**
 * PhoneTeamStanding — Mobile Phone Player Client component (Portrait Viewports).
 * Scaffolded via `pnpm g:player PhoneTeamStanding`.
 */
export function PhoneTeamStanding({ standing, team, world, children }: PhoneTeamStandingProps) {
  const { t, i18n } = useTranslation()
  const { heads } = useTeamArt("moment")
  if (!standing) return <>{children}</>

  const format = gameNumberFormat(i18n.language)
  const points = format(standing.points)
  return (
    <Board
      tone="scene"
      band={team}
      bandHead={heads ? "still" : undefined}
      testId="phone-team-standing"
      above={
        <h2 className="space-y-3">
          <span className="phone-word block">{t("game:phone.worlds.standing.title")}</span>{" "}
          <FitText text={format(standing.rank)} min={32} max={60} className="font-extrabold leading-none" />
        </h2>
      }
      below={
        world?.kind === "flower" ? (
          <p className="phone-text">{t("game:phone.worlds.result.flower", world)}</p>
        ) : (
          <div className="space-y-2">
            {standing.rank > 1 && standing.teamAhead && (
              <p className="phone-word">
                {t("game:phone.worlds.standing.ahead", {
                  team: t(`game:teams.${standing.teamAhead}`),
                })}
              </p>
            )}
            <p className="phone-text">{t("game:phone.worlds.standing.points", { points })}</p>
          </div>
        )
      }
    />
  )
}

export default PhoneTeamStanding
