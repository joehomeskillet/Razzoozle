/**
 * FinalePresenter — Routes between final results and recap leaderboard.
 *
 * WP-FIN-SHELL (2026-08-09): Presenter-Hülle für Finale-Ansichten.
 *
 * Weiche auf terminalView:
 * - "final_results": Zeigt Spielergebnis der aktuellen Szene (WP4)
 * - "recap_leaderboard": Zeigt Gesamtrangliste (FinalStandings)
 *
 * Klassischer Modus: beide Ansichten kommen aus states/Podium.tsx.
 *
 * resultsProjection und mode werden als Props weitergereicht, damit WP4
 * Finale-Komponenten und RecapLeaderboard diese Daten rendern können.
 *
 * Pixi-Szene: Beim Wechsel pausieren/verbergen, nicht unmount (R25). Das
 * bleibt GameWrapper-Job. Diese Komponente kümmert sich nur um die Presenter-UI.
 */

import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"

import type { ExperienceTransition } from "@razzoozle/common/types/game/experience"
import { useLandscapeFit } from "@razzoozle/web/components/landscapeFit"

import { DeepSeaFinalResults } from "./DeepSeaFinalResults"
import { FinalStandings, standingsLandscape } from "./FinalStandings"
import { FlowerBattleFinalResults } from "./FlowerBattleFinalResults"
import { PyramidFinalResults } from "./PyramidFinalResults"
import Podium from "../states/Podium"

export interface FinalePresenterProps {
  data: ExperienceTransition
}

/**
 * GameWrapper gives a running world its whole frame. The results keep the margin of the
 * classic screens and end above the landscape.
 */
const WorldResults = ({ rows, children }: { rows: number; children: ReactNode }) => {
  useLandscapeFit(standingsLandscape(rows))
  return (
    <div
      className="flex h-full min-h-0 w-full flex-col px-4 pt-2"
      style={{ paddingBottom: "calc(var(--landscape-h, 0px) + 1rem)" }}
    >
      {children}
    </div>
  )
}

export function FinalePresenter({ data }: FinalePresenterProps) {
  const { t } = useTranslation("game", { useSuspense: false })

  const terminalView = data.terminalView
  const resultsProjection = data.resultsProjection
  const mode = data.mode

  if (!terminalView) {
    return null
  }

  if (!resultsProjection) {
    return null
  }

  // A classic screen gets FINISHED with the whole result before this envelope, live and
  // when it comes back, and keeps that podium (hasOwnPodium in useManagerGameSession).
  // Only without it the podium is built from the projection, which knows no end screen.
  // Podium itself switches to the standings on "recap_leaderboard".
  if (mode === "classic") {
    return (
      <Podium
        data={{
          subject: t("finalResults.standings"),
          top: resultsProjection.displayResults.map((player) => ({
            id: `${player.rank}-${player.username}`,
            clientId: "",
            connected: true,
            username: player.username,
            points: player.points,
            streak: 0,
          })),
          teamStandings: resultsProjection.teamStandings,
        }}
      />
    )
  }

  if (terminalView === "final_results") {
    if (mode !== "flowerBattle" && mode !== "pyramidClimb" && mode !== "deepSeaEscape") return null
    // R23: identische Wire-Literale wie die Szenen-Weiche in ExperienceDisplay.tsx
    const props = { projection: resultsProjection, heading: t("finalResults.standings") }
    const { payload } = data
    if (mode === "flowerBattle") {
      return <FlowerBattleFinalResults {...props} state={payload?.mode === "flowerBattle" ? payload.data?.state : undefined} />
    }
    if (mode === "pyramidClimb") {
      return <PyramidFinalResults {...props} state={payload?.mode === "pyramid" ? payload.data : undefined} />
    }
    // Only the deep sea lists the people while there are teams.
    return <DeepSeaFinalResults {...props} />
  }

  if (terminalView === "recap_leaderboard") {
    return (
      <WorldResults rows={resultsProjection.displayResults.length}>
        <FinalStandings rows={resultsProjection.displayResults} />
      </WorldResults>
    )
  }

  return null
}

export default FinalePresenter
