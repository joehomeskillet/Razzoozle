/**
 * FinalePresenter — Routes between final results and recap leaderboard.
 *
 * WP-FIN-SHELL (2026-08-09): Presenter-Hülle für Finale-Ansichten.
 *
 * Weiche auf terminalView:
 * - "final_results": Zeigt Spielergebnis der aktuellen Szene (WP4)
 * - "recap_leaderboard": Zeigt Gesamtrangliste (WP4)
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
import { FlowerBattleFinalResults } from "./FlowerBattleFinalResults"
import { PyramidFinalResults } from "./PyramidFinalResults"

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

  if (terminalView === "final_results") {
    if (!resultsProjection) {
      return null
    }
    const heading = t("finalResults.standings")
    // R23: identische Wire-Literale wie die Szenen-Weiche in ExperienceDisplay.tsx
    if (mode === "flowerBattle") {
      return (
        <FlowerBattleFinalResults projection={resultsProjection} heading={heading} />
      )
    }
    if (mode === "pyramidClimb") {
      return <PyramidFinalResults projection={resultsProjection} heading={heading} />
    }
    if (mode === "deepSeaEscape") {
      return <DeepSeaFinalResults projection={resultsProjection} heading={heading} />
    }
    return null
  }

  if (terminalView === "recap_leaderboard") {
    // WP4: Zeige Gesamtrangliste
    return (
      <div className="display-stage flex h-full w-full flex-col items-center justify-center gap-8 p-8 text-center">
        <p className="text-[3vh] font-bold text-ink">Gesamtrangliste</p>
        <pre className="text-xs text-ink-subtle max-h-96 overflow-auto">
          {JSON.stringify(resultsProjection, null, 2)}
        </pre>
      </div>
    )
  }

  return null
}

export default FinalePresenter
