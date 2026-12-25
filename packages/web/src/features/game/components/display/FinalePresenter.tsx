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

import { useTranslation } from "react-i18next"

import type { ExperienceTransition } from "@razzoozle/common/types/game/experience"

import { DeepSeaFinalResults } from "./DeepSeaFinalResults"
import { FinalStandings } from "./FinalStandings"
import { FlowerBattleFinalResults } from "./FlowerBattleFinalResults"
import { PyramidFinalResults } from "./PyramidFinalResults"
import Podium from "../states/Podium"

export interface FinalePresenterProps {
  data: ExperienceTransition
}

export function FinalePresenter({ data }: FinalePresenterProps) {
  const { t } = useTranslation("game")

  const terminalView = data.terminalView
  const resultsProjection = data.resultsProjection
  const mode = data.mode

  if (!terminalView) {
    return null
  }

  if (!resultsProjection) {
    return null
  }

  // Classic beamer/satellite: the server sends them this envelope but not the
  // host-only FINISHED status, so the podium is built from the projection.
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
    const heading = t("finalResults.standings")
    // R23: identische Wire-Literale wie die Szenen-Weiche in ExperienceDisplay.tsx
    if (mode === "flowerBattle") {
      return (
        <FlowerBattleFinalResults
          projection={resultsProjection}
          heading={heading}
        />
      )
    }
    if (mode === "pyramidClimb") {
      return (
        <PyramidFinalResults projection={resultsProjection} heading={heading} />
      )
    }
    if (mode === "deepSeaEscape") {
      return (
        <DeepSeaFinalResults projection={resultsProjection} heading={heading} />
      )
    }
    return null
  }

  if (terminalView === "recap_leaderboard") {
    return <FinalStandings rows={resultsProjection.displayResults} />
  }

  return null
}

export default FinalePresenter
