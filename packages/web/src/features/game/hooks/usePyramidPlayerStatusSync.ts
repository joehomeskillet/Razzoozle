import { EVENTS } from "@razzoozle/common/constants"
import { useEvent } from "@razzoozle/web/features/game/contexts/socket-context"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"

/**
 * Player-side listener for the shared `game:experience` envelope
 * (WP-pyr-p6-b2). Forwards every transition to the player store, which
 * filters for `mode: "pyramidClimb"` and applies the LWW revision guard
 * (mirrors `useManagerGameSession`'s EXPERIENCE.TRANSITION wiring, split out
 * so the player route can opt in independently of the manager/display
 * routes). Intended mount point: the future route-integration WP for
 * `pages/party/$gameId.tsx` (Gate-Render predicate: `isPyramidGameplay` in
 * `features/game/utils/pyramidGameplayGuard.ts`).
 */
export const usePyramidPlayerStatusSync = (): void => {
  const receivePyramidExperienceTransition = usePlayerStore(
    (s) => s.receivePyramidExperienceTransition,
  )

  useEvent(EVENTS.EXPERIENCE.TRANSITION, (transition) => {
    receivePyramidExperienceTransition(transition)
  })
}
