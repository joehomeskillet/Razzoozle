/**
 * ExperienceDisplay — Content-free Display shell for Experience modes.
 *
 * Renders a static placeholder showing phase and progress counters {answered, total}
 * only. No question text, answers, media, or animations—pure display info for the
 * beamer/kiosk, divorced from player knowledge.
 *
 * Mounted by three consumers (pages/display/play.tsx, pages/satellite/$gameId.tsx,
 * pages/party/manager/$gameId.tsx) — the mode branch below is the single place
 * that fans out to a mode-specific scene, so all three inherit it for free
 * (WP-939C). mode=flowerBattle renders FlowerBattleDisplay (real garden scene +
 * presenter HUD); mode=deepSea renders DeepSeaDisplay (fish-standings shell,
 * canvas lands in a later wave); mode=pyramid renders PyramidDisplay (climb
 * standings strip + canvas slot, content-frei per pyr-p2-c contract §6); every
 * other mode keeps the original content-free placeholder.
 *
 * WP-FIN-SHELL: Added terminalView switch. If terminalView is present
 * ("final_results" or "recap_leaderboard"), the FinalePresenter renders the
 * appropriate final view; Pixi scene pauses/hides but stays mounted (R25).
 * Otherwise, normal mode rendering.
 *
 * Scaffolded via `pnpm g:display ExperienceDisplay` with WP 877.
 */

import type { ExperienceTransition } from "@razzoozle/common/types/game/experience"
import { lazy, Suspense } from "react"
import { FinalePresenter } from "./FinalePresenter"

const DeepSeaDisplay = lazy(() =>
  import("@razzoozle/web/experiences/deep-sea/DeepSeaDisplay").then((m) => ({
    default: m.DeepSeaDisplay,
  })),
)

const FlowerBattleDisplay = lazy(() =>
  import("@razzoozle/web/experiences/flower-battle/FlowerBattleDisplay").then((m) => ({
    default: m.FlowerBattleDisplay,
  })),
)

const PyramidDisplay = lazy(() =>
  import("@razzoozle/web/experiences/pyramid/PyramidDisplay").then((m) => ({
    default: m.PyramidDisplay,
  })),
)

export interface ExperienceDisplayProps {
  data: ExperienceTransition
}

export function ExperienceDisplay({ data }: ExperienceDisplayProps) {
  // WP-FIN-SHELL: Terminal-view presenter switch. If terminalView is set,
  // we render FinalePresenter which routes to FinalResults or RecapLeaderboard.
  // The scene stays mounted but is paused/hidden (R25).
  if (data.terminalView === "final_results" || data.terminalView === "recap_leaderboard") {
    return <FinalePresenter data={data} />
  }

  if (data.mode === "flowerBattle") {
    return (
      <Suspense fallback={null}>
        <FlowerBattleDisplay data={data} />
      </Suspense>
    )
  }

  if (data.mode === "deepSeaEscape") {
    return (
      <Suspense fallback={null}>
        <DeepSeaDisplay data={data} />
      </Suspense>
    )
  }

  if (data.mode === "pyramidClimb") {
    return (
      <Suspense fallback={null}>
        <PyramidDisplay data={data} />
      </Suspense>
    )
  }

  const phase = data.phase?.replace(/_/g, " ").toLowerCase() || "loading"
  const answered = data.answered ?? 0
  const total = data.total ?? 0
  const progressPct = total > 0 ? Math.round((answered / total) * 100) : 0

  return (
    <div className="display-stage flex h-full flex-col items-center justify-center gap-8 p-8 text-center">
      {/* Phase Display */}
      <div className="flex flex-col items-center gap-4">
        <p className="text-[2vh] font-semibold uppercase tracking-widest text-ink-subtle">
          {phase}
        </p>
        <div className="h-1 w-64 rounded-full bg-surface-2">
          <div
            className="h-1 rounded-full bg-brand-primary transition-all"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {/* Progress Counter */}
      <div className="flex items-baseline gap-3">
        <span className="text-[10vh] font-extrabold text-ink">{answered}</span>
        <span className="text-[4vh] font-semibold text-ink-subtle"> / {total}</span>
      </div>

      {/* Percentage Display */}
      <p className="text-[3vh] font-medium text-ink-subtle">{progressPct}% complete</p>
    </div>
  )
}

export default ExperienceDisplay
