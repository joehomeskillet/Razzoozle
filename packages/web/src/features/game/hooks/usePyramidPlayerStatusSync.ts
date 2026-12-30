import { useTranslation } from "react-i18next"
import { toast } from "react-hot-toast"

import { EVENTS } from "@razzoozle/common/constants"
import type { PlayerItemGranted } from "@razzoozle/common/types/game/socket"
import { useEvent, useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { useItemRegistryStore } from "@razzoozle/web/features/game/items/itemRegistryStore"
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
 *
 * Also handles W3-D: player:item:granted events (Collect-Grant Phase 2)
 * for server-authoritative inventory updates and toast notifications (R-6).
 */
export const usePyramidPlayerStatusSync = (): void => {
  const { t } = useTranslation("game", { useSuspense: false })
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

    // Toast notification (pattern: react-hot-toast, Masterplan §3 D4)
    const item = t(`pyramid.item.${payload.itemId}.label`)
    toast.success(t("pyramid.item.collected", { item, amount: payload.newCount }), {
      duration: 3000,
    })
  })
}
