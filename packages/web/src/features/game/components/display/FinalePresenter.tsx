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

import type { ExperienceTransition } from "@razzoozle/common/types/game/experience"

export interface FinalePresenterProps {
  data: ExperienceTransition
}

export function FinalePresenter({ data }: FinalePresenterProps) {
  // WP-FIN-SHELL: Presenter-Hülle für Finale-Ansichten.
  // Konkrete Komponenten (FinalResults, RecapLeaderboard) implementiert WP4.
  // Hier: Routing + Slot für resultsProjection.

  const terminalView = data.terminalView
  const resultsProjection = data.resultsProjection
  const mode = data.mode

  // TODO (WP4): Implementiere FinalResults und RecapLeaderboard als separate Komponenten
  // const FinalResults = () => { ... }
  // const RecapLeaderboard = () => { ... }

  if (!terminalView) {
    return null
  }

  if (terminalView === "final_results") {
    // WP4: Zeige Spielergebnis (Classic, FlowerBattle, Pyramid je nach mode)
    return (
      <div className="display-stage flex h-full w-full flex-col items-center justify-center gap-8 p-8 text-center">
        <p className="text-[3vh] font-bold text-ink">Finale: {mode}</p>
        <pre className="text-xs text-ink-subtle max-h-96 overflow-auto">
          {JSON.stringify(resultsProjection, null, 2)}
        </pre>
      </div>
    )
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
