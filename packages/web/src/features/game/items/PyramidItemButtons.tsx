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
import { useTranslation } from "react-i18next"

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
import PyramidItemTargetPicker from "@razzoozle/web/features/game/items/PyramidItemTargetPicker"
import {
  filterVoteCandidates,
  type FlowerTeamView,
} from "@razzoozle/web/features/game/components/player/flower-battle.types"

/**
 * Wire-stable phase value the engine emits during the answer-window. The
 * literal is mirrored from `razzoozle_protocol::status::GameStatus::SelectAnswer`
 * (snake-cased from the Rust enum's serde-rename convention); the value
 * flows through the existing `data.phase` field on `ExperienceTransition`.
 */
export const PYRAMID_PHASE_SELECT_ANSWER = "select_answer"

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

  const seedIfNeeded = useItemRegistryStore((s) => s.seedIfNeeded)
  const consume = useItemRegistryStore((s) => s.consume)
  const countFor = useItemRegistryStore((s) => s.countFor)

  // Hooks must run unconditionally on every render — the `isPyramid` early
  // return below happens AFTER every hook call (rules-of-hooks: a mounted
  // instance can flip pyramidPlayerStatus from null to non-null between
  // renders, which would otherwise change the hook count and crash React).
  const [showPicker, setShowPicker] = useState(false)
  const [pendingItemId, setPendingItemId] = useState<ItemTypeId | null>(null)
  const { t } = useTranslation()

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

    // B4: If this item requires a target, open picker instead of applying
    // immediately. `requiresTarget` is owned by the descriptor (single
    // source of truth) so it can never drift from a parallel id list.
    const descriptor = ITEM_DESCRIPTORS.find((d) => d.id === itemId)
    if (descriptor?.requiresTarget) {
      setPendingItemId(itemId)
      setShowPicker(true)
      return
    }

    // Skip or other items without targets: apply immediately
    const result = consume(gameId, playerId, itemId, null)
    if (!result.consumeOk) return

    socket.emit(EVENTS.PLAYER.ITEM_APPLY, {
      gameId,
      itemId,
      playerToken,
    })
  }

  const handleTargetSelect = (targetTeamName: string) => {
    if (!gameId || !pendingItemId) return

    const playerToken = localStorage.getItem(`player_token:${gameId}`)
    if (!playerToken) return

    const result = consume(gameId, playerId, pendingItemId, targetTeamName)
    if (!result.consumeOk) return

    socket.emit(EVENTS.PLAYER.ITEM_APPLY, {
      gameId,
      itemId: pendingItemId,
      playerToken,
      targetTeamId: targetTeamName,
    })

    // D4: success feedback for the target-based apply (mirrors the D1 deny
    // toast pattern). Skip's immediate-apply path stays silent — it never
    // opens the picker, so there is nothing to confirm.
    const appliedDescriptor = ITEM_DESCRIPTORS.find(
      (d) => d.id === pendingItemId,
    )
    if (appliedDescriptor) {
      toast.success(
        t("game:pyramid.item.applied", {
          defaultValue: `${appliedDescriptor.label} applied!`,
          item: appliedDescriptor.label,
        }),
      )
    }

    setShowPicker(false)
    setPendingItemId(null)
  }

  // B4/B3: Build team candidates for picker — `name` carries the wire-stable
  // teamId (matches `targetTeamId` on the wire and `pyramidPlayerStatus.teamId`
  // used for `ownTeamName`), not the localised display name. Own team is
  // filtered out via the shared `filterVoteCandidates` helper (same pattern
  // as TargetTeamVote's flower-battle target picker) rather than only
  // disabling it — B3 spec: "Kandidaten = Teams ohne eigenes".
  const allTeamCandidates: FlowerTeamView[] =
    experienceTransition?.payload?.data?.teamSteps?.map((ts) => ({
      name: ts.teamId,
      effects: [],
      previousAttackerTeamId: undefined,
    })) ?? []
  const teamCandidates = filterVoteCandidates(
    allTeamCandidates,
    pyramidPlayerStatus?.teamId ?? "",
  )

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

      {/* B4: PushDown target picker modal */}
      <PyramidItemTargetPicker
        isOpen={showPicker}
        candidates={teamCandidates}
        ownTeamName={pyramidPlayerStatus?.teamId ?? ""}
        onSelect={handleTargetSelect}
        onClose={() => {
          setShowPicker(false)
          setPendingItemId(null)
        }}
      />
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
  const { t } = useTranslation()

  useEffect(() => {
    if (!socket || !gameId || !playerId) return

    const handleItemResult = (payload: Record<string, any>) => {
      const accepted = payload.accepted === true
      const itemId = payload.itemId as ItemTypeId | undefined

      if (!itemId) return

      if (!accepted) {
        // Server denied — rollback the optimistic decrement and show feedback
        restore(gameId, playerId, itemId)
        const descriptor = ITEM_DESCRIPTORS.find((d) => d.id === itemId)
        if (descriptor) {
          toast.error(
            t("game:pyramid.item.denied", {
              defaultValue: `${descriptor.label} denied`,
              item: descriptor.label,
            }),
          )
        }
      }
      // Accepted case: inventory already decremented optimistically,
      // and server has now confirmed it. No action needed.
    }

    socket.on(EVENTS.PLAYER.ITEM_RESULT, handleItemResult)

    return () => {
      socket.off(EVENTS.PLAYER.ITEM_RESULT, handleItemResult)
    }
  }, [socket, gameId, playerId, restore, t])
}
