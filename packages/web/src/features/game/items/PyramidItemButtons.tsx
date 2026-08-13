/**
 * Pyramid item buttons — HUD mount for player:item:apply (WP p0-add-items-skeleton).
 *
 * Renders exactly two buttons (Skip + Push-Down) inside the Pyramid player HUD.
 * The buttons are DISABLED when:
 *  - the player has 0 of the corresponding item in their inventory, OR
 *  - the current phase is anything other than `select_answer`.
 *
 * Tapping a button is a single-fire action: the local inventory is decremented
 * first (synchronous, optimistic), then the wire event is emitted. A duplicate
 * tap is impossible because the disabled state flips the moment the count
 * drops to 0.
 *
 * Mount contract: render this component inside the Pyramid display / HUD
 * overlay. Pass `phase` from the experience envelope (`data.phase` from
 * `ExperienceTransition`). The component reads everything else from the
 * player + socket + item-registry stores.
 */

import { useEffect, useState } from "react"

import type { ItemTypeId } from "@razzoozle/common/types/game/socket"

import {
  ITEM_DESCRIPTORS,
  type ItemDescriptor,
} from "@razzoozle/web/experiences/shared/items/itemTypes"
import { useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { useItemRegistryStore } from "@razzoozle/web/features/game/items/itemRegistryStore"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { EVENTS } from "@razzoozle/common/constants"
import clsx from "clsx"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"
import PushDownTargetPicker from "@razzoozle/web/features/game/items/PushDownTargetPicker"
import type { FlowerTeamView } from "@razzoozle/web/features/game/components/player/flower-battle.types"

/**
 * Wire-stable phase value the engine emits during the answer-window. The
 * literal is mirrored from `razzoozle_protocol::status::GameStatus::SelectAnswer`
 * (snake-cased from the Rust enum's serde-rename convention); the value
 * flows through the existing `data.phase` field on `ExperienceTransition`.
 */
export const PYRAMID_PHASE_SELECT_ANSWER = "select_answer"

/**
 * Item type IDs that require a target team. Currently only "push_down" requires selection.
 */
const ITEM_REQUIRES_TARGET = new Set(["push_down"])

export interface PyramidItemButtonsProps {
  /** Phase string from `ExperienceTransition.phase`. */
  phase: string
  /** Extra classes for the outer wrapper. */
  className?: string
}

/**
 * Decide whether the buttons should be enabled for `phase`. Defensive —
 * the phase can come from the wire as anything; only the exact match
 * `select_answer` opens the buttons. Any drift between TS and Rust is
 * surfaced immediately (the buttons stay disabled).
 */
export const isItemPhaseOpen = (phase: string): boolean =>
  phase === PYRAMID_PHASE_SELECT_ANSWER

/**
 * Single-button wrapper. Kept as a leaf so its `data-testid` and
 * disabled state are testable in isolation (no shared store plumbing).
 */
const ItemButton = ({
  descriptor,
  count,
  disabled,
  onApply,
}: {
  descriptor: ItemDescriptor
  count: number
  disabled: boolean
  onApply: (_id: ItemTypeId) => void
}) => {
  const [iconError, setIconError] = useState(false)
  const hasItem = count > 0
  const isDisabled = disabled || !hasItem
  const buttonClass = clsx(
    "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors",
    "border-[var(--border-hairline)] bg-surface text-ink",
    "hover:bg-surface-3",
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]",
    "disabled:cursor-not-allowed disabled:opacity-50",
  )
  const testId = `pyramid-item-btn-${descriptor.id}`

  return (
    <button
      type="button"
      data-testid={testId}
      data-item-id={descriptor.id}
      data-count={count}
      data-enabled={!isDisabled ? "true" : "false"}
      disabled={isDisabled}
      onClick={() => onApply(descriptor.id)}
      aria-label={descriptor.label}
      title={descriptor.description}
      className={buttonClass}
    >
      {!iconError && (
        <img
          src={descriptor.assetUrl}
          alt={`${descriptor.label} icon`}
          width={32}
          height={32}
          onError={() => setIconError(true)}
          className="flex-shrink-0"
        />
      )}
      <span aria-hidden="true" className="font-bold tabular-nums">
        {`${descriptor.label} ${count}`}
      </span>
    </button>
  )
}

/**
 * PyramidItemButtons — the actual mount surface. Renders ZERO buttons when
 * the player is not in a Pyramid game (no pyramidPlayerStatus). Renders
 * DISABLED buttons when phase != select_answer (the engine-side phase gate
 * mirrors the client-side one).
 */
export function PyramidItemButtons({
  phase,
  className,
}: PyramidItemButtonsProps) {
  const { socket } = useSocket()
  const player = usePlayerStore((s) => s.player)
  const gameId = usePlayerStore((s) => s.gameId)
  const pyramidPlayerStatus = usePlayerStore((s) => s.pyramidPlayerStatus)
  const experienceTransition = usePlayerStore((s) => s.experienceTransition)

  const [showPicker, setShowPicker] = useState(false)
  const [pendingItemId, setPendingItemId] = useState<ItemTypeId | null>(null)

  const { t } = useTranslation()

  const seedIfNeeded = useItemRegistryStore((s) => s.seedIfNeeded)
  const consume = useItemRegistryStore((s) => s.consume)
  const countFor = useItemRegistryStore((s) => s.countFor)

  const isPyramid = pyramidPlayerStatus != null
  const phaseOpen = isItemPhaseOpen(phase)

  // Seed the skeleton budget (1 skip + 1 push-down) once per (game, player).
  // `player.id` is the durable player id; falls back to clientId-less
  // `client_id` so legacy / reconnect paths still get a row.
  useEffect(() => {
    if (!isPyramid || !gameId) return
    const playerId = player?.id ?? "unknown"
    seedIfNeeded(gameId, playerId)
  }, [isPyramid, gameId, player?.id, seedIfNeeded])

  // Listen for server response (ack/deny) and rollback inventory on denial.
  useItemResultListener(gameId, player?.id)

  if (!isPyramid) return null

  const playerId = player?.id ?? "unknown"
  const phaseDisabled = !phaseOpen

  const handleApply = (itemId: ItemTypeId) => {
    if (!gameId) return
    if (phaseDisabled) return

    const playerToken = localStorage.getItem(`player_token:${gameId}`)
    if (!playerToken) return

    // B4: If this item requires a target, open picker instead of applying immediately
    if (ITEM_REQUIRES_TARGET.has(itemId)) {
      setPendingItemId(itemId)
      setShowPicker(true)
      return
    }

    // Skip (or other items without targets): apply immediately
    const result = consume(gameId, playerId, itemId, null)
    if (!result.consumeOk) return

    socket.emit(EVENTS.PLAYER.ITEM_APPLY, {
      gameId,
      itemId,
      playerToken,
    })
  }

  const handleTargetSelect = (targetTeamId: string) => {
    if (!gameId || !pendingItemId) return

    const playerToken = localStorage.getItem(`player_token:${gameId}`)
    if (!playerToken) return

    const result = consume(gameId, playerId, pendingItemId, targetTeamId)
    if (!result.consumeOk) return

    socket.emit(EVENTS.PLAYER.ITEM_APPLY, {
      gameId,
      itemId: pendingItemId,
      playerToken,
      targetTeamId,
    })

    const descriptor = ITEM_DESCRIPTORS.find((d) => d.id === pendingItemId)
    if (descriptor) {
      toast.success(
        t("game:pyramid.item.applied", {
          defaultValue: `${descriptor.label} applied!`,
          item: descriptor.label,
        }),
      )
    }

    setShowPicker(false)
    setPendingItemId(null)
  }

  const teamCandidates: FlowerTeamView[] = experienceTransition?.payload?.data?.teamSteps?.map((ts) => ({ name: ts.name || ts.teamId || "", effects: [], previousAttackerTeamId: undefined })) ?? []
  const ownTeamId = pyramidPlayerStatus?.teamId
  const otherTeams = teamCandidates.filter((t) => t.name !== ownTeamId)

  return (
    <div
      data-testid="pyramid-item-buttons"
      data-phase={phase}
      data-phase-open={phaseOpen ? "true" : "false"}
      aria-label="Pyramid items"
      className={clsx("flex items-center gap-2", className)}
    >
      {ITEM_DESCRIPTORS.map((descriptor) => (
        <ItemButton
          key={descriptor.id}
          descriptor={descriptor}
          count={gameId ? countFor(gameId, playerId, descriptor.id) : 0}
          disabled={phaseDisabled}
          onApply={handleApply}
        />
      ))}
    </div>
  )
}

export default PyramidItemButtons

// ============================================================================
// Server Response Handler: player:itemResult
// ============================================================================

/**
 * Hook to listen for item result (ack/deny) from server and rollback
 * inventory on denial.
 */
function useItemResultListener(
  gameId: string | undefined,
  playerId: string | undefined,
) {
  const { socket } = useSocket()
  const restore = useItemRegistryStore((s) => s.restore)

  useEffect(() => {
    if (!socket || !gameId || !playerId) return

    const handleItemResult = (payload: Record<string, any>) => {
      const accepted = payload.accepted === true
      const itemId = payload.itemId as ItemTypeId | undefined

      if (!itemId) return

      if (!accepted) {
        // Server denied — rollback the optimistic decrement
        restore(gameId, playerId, itemId)
      }
      // Accepted case: inventory already decremented optimistically,
      // and server has now confirmed it. No action needed.
    }

    socket.on(EVENTS.PLAYER.ITEM_RESULT, handleItemResult)

    return () => {
      socket.off(EVENTS.PLAYER.ITEM_RESULT, handleItemResult)
    }
  }, [socket, gameId, playerId, restore])
}
