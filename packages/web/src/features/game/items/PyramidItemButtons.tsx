/**
 * Pyramid item buttons — HUD mount for player:item:apply (WP p0-add-items-skeleton).
 *
 * Renders exactly two buttons (Skip + Push-Down) inside the Pyramid player HUD.
 * The buttons are DISABLED when:
 *  - the player has 0 of the corresponding item in their inventory, OR
 *  - the current game status is anything other than `SELECT_ANSWER`, OR
 *  - the item needs a target team and there is none.
 *
 * Tapping a button is a single-fire action: the local inventory is decremented
 * first (synchronous, optimistic), then the wire event is emitted. A duplicate
 * tap is impossible because the disabled state flips the moment the count
 * drops to 0.
 *
 * Mount contract: render this component on the player route and pass the game
 * status name as `phase`. The component reads everything else from the
 * player + socket + item-registry stores.
 */

import { useEffect, useRef, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import Button from "@razzoozle/web/components/Button"

import type { ItemTypeId, PlayerItemResult } from "@razzoozle/common/types/game/socket"
import { STATUS } from "@razzoozle/common/types/game/status"

import {
  ITEM_DESCRIPTORS,
  type ItemDescriptor,
} from "@razzoozle/web/experiences/shared/items/itemTypes"
import { useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { useItemRegistryStore } from "@razzoozle/web/features/game/items/itemRegistryStore"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { useQuestionStore } from "@razzoozle/web/features/game/stores/question"
import { EVENTS } from "@razzoozle/common/constants"
import clsx from "clsx"
import { usePhoneGame } from "@razzoozle/web/features/game/phone/phoneGame"
import PyramidItemTargetPicker from "@razzoozle/web/features/game/items/PyramidItemTargetPicker"
import type { FlowerTeamView } from "@razzoozle/web/features/game/components/player/flower-battle.types"

/** The server accepts items only while answers are open. */
export const PYRAMID_PHASE_SELECT_ANSWER = STATUS.SELECT_ANSWER

export interface PyramidItemButtonsProps {

  /** Name of the current game status. */
  phase: string
  /** Extra classes for the outer wrapper. */
  className?: string
  board?: boolean
  /** Places the item row in the question bar. The picker takes over the question while open. */
  renderQuestion?: (_items: ReactNode) => ReactNode
}

/**
 * Decide whether the buttons should be enabled for `phase`. Defensive —
 * the phase can come from the wire as anything; only the exact match
 * `SELECT_ANSWER` opens the buttons. Any drift between TS and Rust is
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
  onApply: (_id: ItemTypeId, _trigger?: HTMLButtonElement | null) => void
}) => {
  const { t } = useTranslation()
  const [iconError, setIconError] = useState(false)
  const label = t(descriptor.labelKey)
  const hasItem = count > 0
  const isDisabled = disabled || !hasItem
  const buttonClass = clsx(
    "inline-flex min-h-11 min-w-11 items-center gap-1.5 rounded-sm border-2 px-2.75 py-0.75 text-xs font-semibold transition-colors",
    "border-hairline bg-surface text-field-ink enabled:hover:bg-field-cream",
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
      onClick={(e) => onApply(descriptor.id, e.currentTarget)}
      aria-label={label}
      title={t(descriptor.descriptionKey)}
      className={buttonClass}
    >
      {!iconError && (
        <img
          src={descriptor.assetUrl}
          alt=""
          width={32}
          height={32}
          onError={() => setIconError(true)}
          className="flex-shrink-0"
        />
      )}
      <span aria-hidden="true" className="font-bold tabular-nums">
        {`${label} ${count}`}
      </span>
    </button>
  )
}

/**
 * PyramidItemButtons — the actual mount surface. Renders ZERO buttons when
 * the player is not in a Pyramid game (no pyramidPlayerStatus). Renders
 * DISABLED buttons when phase != SELECT_ANSWER (the engine-side phase gate
 * mirrors the client-side one).
 */
export function PyramidItemButtons({
  phase,
  className,
  board = false,
  renderQuestion,
}: PyramidItemButtonsProps) {
  const { t } = useTranslation()
  const { socket, clientId: playerId } = useSocket()
  const gameId = usePlayerStore((s) => s.gameId)
  const pyramidPlayerStatus = usePlayerStore((s) => s.pyramidPlayerStatus)
  const questionNumber = useQuestionStore((s) => s.questionStates?.current)

  const seedIfNeeded = useItemRegistryStore((s) => s.seedIfNeeded)
  const consume = useItemRegistryStore((s) => s.consume)
  const skipCount = useItemRegistryStore((s) => gameId ? s.countFor(gameId, playerId, "skip") : 0)
  const pushDownCount = useItemRegistryStore((s) => gameId ? s.countFor(gameId, playerId, "push-down") : 0)
  const counts = { skip: skipCount, "push-down": pushDownCount }

  // Hooks must run unconditionally on every render — the `isPyramid` early
  // return below happens AFTER every hook call (rules-of-hooks: a mounted
  // instance can flip pyramidPlayerStatus from null to non-null between
  // renders, which would otherwise change the hook count and crash React).
  const [picker, setPicker] = useState<{ itemId: ItemTypeId; questionNumber?: number } | null>(null)
  // An item used on this question keeps its place until the next one, so that no answer moves.
  const [used, setUsed] = useState<ItemTypeId[]>([])
  const feedback = usePhoneGame((s) => s.feedback)
  const pickerTriggerRef = useRef<HTMLButtonElement | null>(null)

  const isPyramid = pyramidPlayerStatus != null
  const phaseOpen = isItemPhaseOpen(phase)
  const showPicker = picker !== null && (!board || (phaseOpen && picker.questionNumber === questionNumber))

  const row = isPyramid && phaseOpen
    ? ITEM_DESCRIPTORS.filter(({ id }) => counts[id] > 0 || used.includes(id))
    : []

  useEffect(() => {
    if (!board) return
    setPicker(null)
    setUsed([])
  }, [board, phaseOpen, questionNumber])

  // Seed the skeleton budget (1 skip + 1 push-down) once per (game, player).
  useEffect(() => {
    if (!isPyramid || !gameId) return
    seedIfNeeded(gameId, playerId)
  }, [isPyramid, gameId, playerId, seedIfNeeded])

  // Listen for server response (ack/deny) and rollback inventory on denial.
  useItemResultListener(gameId, playerId, board && row.length > 0)

  if (!isPyramid && !board) return null

  const phaseDisabled = !phaseOpen

  /** Spends the item on the question that is on screen right now. */
  const applyItem = (itemId: ItemTypeId, targetTeamId?: string) => {
    const question = useQuestionStore.getState().questionStates
    if (!gameId || !question) return

    const playerToken = localStorage.getItem(`player_token:${gameId}`)
    if (!playerToken) return

    const result = consume(gameId, playerId, itemId, targetTeamId ?? null)
    if (!result.consumeOk) return
    setUsed((ids) => [...ids, itemId])

    socket.emit(EVENTS.PLAYER.ITEM_APPLY, {
      gameId,
      questionIndex: question.current - 1,
      itemId,
      playerToken,
      ...(targetTeamId && { targetTeamId }),
    })
  }

  const handleApply = (
    itemId: ItemTypeId,
    trigger?: HTMLButtonElement | null,
  ) => {
    if (phaseDisabled) return

    // B4: If this item requires a target, open picker instead of applying
    // immediately. `requiresTarget` is owned by the descriptor (single
    // source of truth) so it can never drift from a parallel id list.
    const descriptor = ITEM_DESCRIPTORS.find((d) => d.id === itemId)
    if (descriptor?.requiresTarget) {
      pickerTriggerRef.current = trigger ?? null
      setPicker({ itemId, questionNumber })
      return
    }

    // Skip or other items without targets: apply immediately
    applyItem(itemId)
  }

  const handleTargetSelect = (targetTeamName: string) => {
    if (!picker || !showPicker) return

    applyItem(picker.itemId, targetTeamName)
    setPicker(null)
  }

  // B4/B3: Team candidates for the picker — `name` carries the wire-stable
  // teamId (matches `targetTeamId` on the wire), not the localised display
  // name. The server already leaves out the own team. An older server can omit
  // the field; push-down is then disabled instead of crashing the question.
  const teamCandidates: FlowerTeamView[] =
    (pyramidPlayerStatus?.targetTeamIds ?? []).map((teamId) => ({
      name: teamId,
      effects: [],
      previousAttackerTeamId: undefined,
    }))

  const closePicker = () => setPicker(null)

  if (board) {
    const picking = showPicker && teamCandidates.length > 0
    const count = row.length > 0 ? counts[row[0].id] : 0
    const items = row.length === 0 ? null : (
      <div
        role="group"
        aria-label={t("game:pyramid.item.groupLabel")}
        data-testid="pyramid-item-buttons"
        className={clsx("grid w-full gap-1 text-base", className)}
      >
        {feedback?.inItems
          ? <p key="feedback" role={feedback.error ? "alert" : "status"}>{feedback.text}</p>
          : <p>{count > 0 ? t(count === 1 ? "game:phone.worlds.items.joker" : "game:phone.worlds.items.jokers", { count }) : "\u00a0"}</p>}
        <div className="grid auto-cols-fr grid-flow-col gap-2">
          {row.map(descriptor => (
            <Button
              key={descriptor.id}
              type="button"
              variant="stage"
              className="min-h-11 min-w-0 px-1 text-base"
              data-testid={`pyramid-item-btn-${descriptor.id}`}
              disabled={counts[descriptor.id] === 0 || (descriptor.requiresTarget && teamCandidates.length === 0)}
              onClick={event => handleApply(descriptor.id, event.currentTarget)}
            >
              {t(descriptor.labelKey)}
            </Button>
          ))}
        </div>
      </div>
    )
    return (
      <>
        <div className={picking ? "hidden" : "contents"}>{renderQuestion ? renderQuestion(items) : items}</div>
        {picking && (
          <PyramidItemTargetPicker
            board
            isOpen
            candidates={teamCandidates}
            ownTeamName={pyramidPlayerStatus?.teamId ?? ""}
            returnFocusTo={pickerTriggerRef}
            onSelect={handleTargetSelect}
            onClose={closePicker}
          />
        )}
      </>
    )
  }

  return (
    <div
      data-testid="pyramid-item-buttons"
      data-phase={phase}
      data-phase-open={phaseOpen ? "true" : "false"}
      role="group"
      aria-label={t("game:pyramid.item.groupLabel")}
      className={clsx("flex items-center gap-2", className)}
    >
      {ITEM_DESCRIPTORS.map((descriptor) => (
        <ItemButton
          key={descriptor.id}
          descriptor={descriptor}
          count={counts[descriptor.id]}
          disabled={
            phaseDisabled ||
            (descriptor.requiresTarget && teamCandidates.length === 0)
          }
          onApply={handleApply}
        />
      ))}

      {/* B4: PushDown target picker modal */}
      <PyramidItemTargetPicker
        isOpen={showPicker}
        candidates={teamCandidates}
        ownTeamName={pyramidPlayerStatus?.teamId ?? ""}
        returnFocusTo={pickerTriggerRef}
        onSelect={handleTargetSelect}
        onClose={closePicker}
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
  gameId: string | null,
  playerId: string,
  inItems: boolean,
) {
  const { socket } = useSocket()
  const restore = useItemRegistryStore((s) => s.restore)
  const { t } = useTranslation()

  useEffect(() => {
    if (!socket || !gameId || !playerId) return

    const handleItemResult = ({ accepted, itemId }: PlayerItemResult) => {
      if (itemId !== "skip" && itemId !== "push-down") return

      const descriptor = ITEM_DESCRIPTORS.find((d) => d.id === itemId)

      // Server denied — rollback the optimistic decrement and show feedback
      if (!accepted) restore(gameId, playerId, itemId)
      // D4: the inventory was already decremented optimistically. Skip stays
      // silent, its confirmation is the switch to the waiting screen.
      if (descriptor && (!accepted || descriptor.requiresTarget)) {
        const text = t(accepted ? "game:pyramid.item.applied" : "game:pyramid.item.denied", { item: t(descriptor.labelKey) })
        usePhoneGame.setState({ feedback: { text, error: !accepted, ...(inItems && { inItems }) } })
      }
    }

    socket.on(EVENTS.PLAYER.ITEM_RESULT, handleItemResult)

    return () => {
      socket.off(EVENTS.PLAYER.ITEM_RESULT, handleItemResult)
    }
  }, [socket, gameId, playerId, inItems, restore, t])
}
