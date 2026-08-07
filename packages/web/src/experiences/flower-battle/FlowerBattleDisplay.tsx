import type { CSSProperties } from "react"
import { useState } from "react"
import { EVENTS } from "@razzoozle/common/constants"
import { useEvent } from "@razzoozle/web/features/game/contexts/socket-context"
import type { FlowerBattleGameCompletedEvent } from "@razzoozle/common/types/game/socket"
import type { ExperienceTransition } from "@razzoozle/common/types/game/experience"

import { CURRENT_GARDEN_RECIPE_VERSION } from "./background"
import { FlowerBattlePresenterHud } from "./FlowerBattlePresenterHud"
import { GardenBattleCanvasHost } from "./GardenBattleCanvasHost"

export interface FlowerBattleDisplayProps {
  data: ExperienceTransition
}

/**
 * FlowerBattleDisplay — binds the live `game:experience` envelope
 * (mode=flowerBattle) to GardenBattleCanvasHost + FlowerBattlePresenterHud for
 * the beamer/kiosk display route (WP-939C / WP-PIX-05B). Content-free: reads
 * only teams/background/progress/phase from the payload, never question text.
 *
 * Immersive stage: full-bleed Pixi canvas at z=0; React HUD as absolute
 * overlays (pointer-events only on interactive chips). Parent
 * GameWrapper `presenterLayout="experience-immersive"` removes flow chrome
 * so the body cream field never shows beside/under the game.
 *
 * Purely presentational — no local state. Every render reflects exactly the
 * latest envelope prop, so a reconnect that hands in a fresh envelope never
 * shows a stale mid-animation snapshot.
 */
export function FlowerBattleDisplay({ data }: FlowerBattleDisplayProps) {
  const [winnerTeamIds, setWinnerTeamIds] = useState<readonly string[] | undefined>(
    undefined,
  )
  const state =
    data.payload?.mode === "flowerBattle" ? data.payload.data?.state : undefined
  const season = state?.season
  const teams = state?.teams ?? []
  const seed = state?.background.seed ?? 0
  const recipeVersion =
    state?.background.recipeVersion ?? CURRENT_GARDEN_RECIPE_VERSION

  // Listen for game completion to update winner display
  useEvent(EVENTS.FLOWER_BATTLE.GAME_COMPLETED, (payload: FlowerBattleGameCompletedEvent) => {
    if ("winnerTeamIds" in payload) {
      setWinnerTeamIds(payload.winnerTeamIds)
    }
  })

  return (
    <div
      data-testid="flower-battle-display"
      data-phase={data.phase}
      data-flower-battle-phase={state?.phase}
      data-phase-duration-ms={data.phaseDurationMs}
      data-presenter-layout="experience-immersive"
      className="display-stage absolute inset-0 overflow-hidden"
      style={
        {
          // Defaults when parent shell has not set the experience safe-area
          // contract (e.g. satellite without immersive presenterLayout).
          "--experience-safe-top": "4.75rem",
          "--experience-safe-bottom": "7.5rem",
          "--experience-safe-bottom-pad": "var(--experience-safe-bottom, 0.75rem)",
          "--experience-safe-left": "0.75rem",
          "--experience-safe-right": "0.75rem",
        } as CSSProperties
      }
    >
      {/* z=0 full-bleed game background — never a flow sibling under HUD */}
      <GardenBattleCanvasHost
        teams={teams}
        seed={seed}
        recipeVersion={recipeVersion}
        phase={data.phase}
        season={season}
        winnerTeamIds={winnerTeamIds}
        className="absolute inset-0 z-0 h-full w-full"
      />

      {/* Decorative atmospheric padding — no pointer capture */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 z-[5]"
        data-testid="flower-battle-atmosphere-overlay"
      />

      {/* z=20 React HUD overlays — interactive chips re-enable pointer-events */}
      <div
        data-testid="flower-battle-display-hud"
        className="pointer-events-none absolute inset-0 z-20"
      >
        <FlowerBattlePresenterHud
          variant="overlay"
          teams={teams}
          sunPoints={{}}
          season={
            season
              ? {
                  mode: season.mode,
                  current: season.current,
                  activeWeather: season.activeWeather,
                }
              : undefined
          }
        />
      </div>
    </div>
  )
}

export default FlowerBattleDisplay
