import type { CSSProperties } from "react"
import { useGameAudience } from "@razzoozle/web/features/game/audience"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import type { ExperienceTransition } from "@razzoozle/common/types/game/experience"

import { CURRENT_GARDEN_RECIPE_VERSION } from "./background"
import { FlowerBattlePresenterHud } from "./FlowerBattlePresenterHud"
import { GardenBattleCanvasHost } from "./GardenBattleCanvasHost"
import { usePresenterProgress } from "../_core/usePresenterProgress"
import type { ExperienceFinaleCallbacks } from "../_core/pixi-host"

export interface FlowerBattleDisplayProps extends ExperienceFinaleCallbacks {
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
 * The scene follows the latest envelope. Only the timer and live answer count
 * update between snapshots.
 */
export function FlowerBattleDisplay({ data, onSceneReady, onFinaleShown }: FlowerBattleDisplayProps) {
  const audience = useGameAudience()
  const storedWinnerTeamIds = useManagerStore((s) => s.flowerBattleWinnerTeamIds)
  const winnerTeamIds = data.resultsProjection?.winnerTeamIds ?? storedWinnerTeamIds
  const state =
    data.payload?.mode === "flowerBattle" ? data.payload.data?.state : undefined
  const season = state?.season
  const teams = state?.teams ?? []
  const { countdown, answerCounter, phaseIndicator } = usePresenterProgress(
    data,
    teams.reduce((total, team) => total + team.members.length, 0),
    state?.answeredCount ?? 0,
  )
  const showProgress = data.phase === "question" && state?.phase !== "start" && state?.phase !== "greeting"
  const seed = state?.background.seed ?? 0
  const recipeVersion =
    state?.background.recipeVersion ?? CURRENT_GARDEN_RECIPE_VERSION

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
          // A paired display has no toolbar.
          "--experience-safe-top": audience === "display" ? "0.75rem" : "4.75rem",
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
        winnerTeamIds={winnerTeamIds ?? undefined}
        onSceneReady={onSceneReady}
        onFinaleShown={onFinaleShown}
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
          // The host has the question number in its toolbar.
          phaseIndicator={audience === "display" ? phaseIndicator : undefined}
          countdown={showProgress ? countdown : undefined}
          answerCounter={showProgress ? answerCounter : undefined}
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
