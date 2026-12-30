import { EVENTS } from "@razzoozle/common/constants"
import type { PlayerItemGranted } from "@razzoozle/common/types/game/socket"
import { useEvent, useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { useItemRegistryStore } from "@razzoozle/web/features/game/items/itemRegistryStore"
import { usePhoneGame } from "@razzoozle/web/features/game/phone/phoneGame"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { useQuestionStore } from "@razzoozle/web/features/game/stores/question"

/**
 * Player-side listener for the shared `game:experience` envelope
 * (WP-pyr-p6-b2). Forwards every transition to the player store, which
 * filters for `mode: "pyramidClimb"` and applies the LWW revision guard
 * (mirrors `useManagerGameSession`'s EXPERIENCE.TRANSITION wiring, split out
 * so the player route can opt in independently of the manager/display
 * routes). Intended mount point: the future route-integration WP for
 * `pages/party/$gameId.tsx` (Gate-Render predicate: `isPyramidGameplay` in
 * `features/game/utils/pyramidGameplayGuard.ts`).
 *
 * Also handles W3-D: player:item:granted events (Collect-Grant Phase 2)
 * for server-authoritative inventory updates and result notifications (R-6).
 */
export const usePyramidPlayerStatusSync = (): void => {
  const receivePyramidExperienceTransition = usePlayerStore(
    (s) => s.receivePyramidExperienceTransition,
  )
  const { clientId } = useSocket()
  const gameId = usePlayerStore((s) => s.gameId)
  const hydratePyramidPlayerStatus = usePlayerStore(
    (s) => s.hydratePyramidPlayerStatus,
  )
  const setCountItem = useItemRegistryStore((s) => s.setCount)

  useEvent(EVENTS.EXPERIENCE.TRANSITION, (transition) => {
    receivePyramidExperienceTransition(transition)
  })

  // The own team and the item counts arrive here right before each
  // SELECT_ANSWER, so the item buttons also work without a reconnect.
  useEvent(EVENTS.PLAYER.PYRAMID_STATUS, (status) => {
    if (!clientId || !gameId || status.gameId !== gameId) return

    setCountItem(gameId, clientId, "skip", status.itemCounts.skip)
    setCountItem(gameId, clientId, "push-down", status.itemCounts.pushDown)
    hydratePyramidPlayerStatus(status, gameId)
  })

  // W3-D: Listen for server-authoritative grant events (R-6 connected-only delivery)
  useEvent(EVENTS.PLAYER.ITEM_GRANTED, (payload: PlayerItemGranted) => {
    if (!clientId || payload.gameId !== gameId) return

    // Server sends newCount as authoritative post-grant; set it directly (R-6).
    setCountItem(payload.gameId, clientId, payload.itemId, payload.newCount)

    // Only grants sent at reveal count as new. A restored inventory does not.
    const question = useQuestionStore.getState().questionStates?.current
    if (question === undefined) return
    usePhoneGame.setState(({ grants }) => ({
      grants: {
        question,
        counts: { ...(grants?.question === question && grants.counts), [payload.itemId]: payload.newCount },
      },
    }))
  })
}
