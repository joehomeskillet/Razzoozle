import * as RadixAlertDialog from "@radix-ui/react-alert-dialog"
import { EVENTS } from "@razzoozle/common/constants"
import { STATUS } from "@razzoozle/common/types/game/status"
import Button from "@razzoozle/web/components/Button"
import CircularTimer from "@razzoozle/web/features/game/components/CircularTimer"
import { useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { useLowLatencyStore } from "@razzoozle/web/features/game/stores/lowLatency"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { monoNow } from "@razzoozle/web/features/game/utils/monoNow"
import clsx from "clsx"
import { CircleAlert, LoaderCircle } from "lucide-react"
import { type CSSProperties, useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import {
  parsePowerupOptions,
  POWERUP_ICONS,
  POWERUP_VOTE_WINDOW_MS,
  VOTE_CLOSE_DELAY_MS,
  type FlowerPowerupVoteProps,
  type PowerupType,
} from "./flower-battle.types"
import { useVoteAck, VOTE_CLOSED_REASON } from "./hooks/useVoteAck"
import { moveVoteRadio } from "./voteRadio"
import {
  focusVoteDialog,
  remainingSecondsUntil,
  returnFocusToGame,
} from "./voteDialog"

// Live: server handler rust/server/src/socket/player/powerup_vote.rs requires
// the SEC-01 playerToken on the wire (PowerupVotePayload).
const POWERUP_VOTE_HANDLER_LIVE = true

export interface FlowerPowerupVoteCardsProps {
  options: PowerupType[]
  selected: PowerupType | null
  cardsDisabled: boolean
  /** Vote sent, not answered yet — drives the spinner. */
  pending?: boolean
  /** Vote accepted by the server — drives the "submitted" label. */
  locked: boolean
  /** Time ran out without a submitted vote. */
  expired?: boolean
  /** Time ran out while the server's answer to the vote is still missing. */
  awaiting?: boolean
  /** The server never answered the vote — it may or may not count. */
  unconfirmed?: boolean
  statusMessage: string
  /** Visible error next to the submit button. */
  errorMessage?: string
  cooldownSec: number
  totalSec: number
  onSelect: (_id: PowerupType) => void
  onSubmit: () => void
}

/**
 * FlowerPowerupVoteCards — the actual vote UI (title, countdown, aria-live
 * status region, the 3-card radiogroup, submit button).
 *
 * Split out from {@link FlowerPowerupVote} as a plain, Portal-free
 * presentational component so it can be exercised directly with
 * `renderToStaticMarkup`: Radix's `Portal` only materialises its children
 * once mounted (`useLayoutEffect`, which never runs during a static server
 * render — @radix-ui/react-portal's `Portal` renders `null` until then), so
 * content living inside `RadixAlertDialog.Portal` is structurally
 * unreachable from a static-markup test regardless of vitest environment.
 * This component carries no Portal, so its markup renders every time.
 *
 * Title/description are plain `<h2>`/`<p>` (not `RadixAlertDialog.Title` /
 * `.Description`) precisely so Cards has zero Radix context dependency and
 * can render standalone in a test — `RadixAlertDialog.Title` throws
 * ("must be used within Dialog") outside a mounted Root/Content tree. The
 * ids below are wired to `RadixAlertDialog.Content`'s
 * `aria-labelledby`/`aria-describedby` in {@link FlowerPowerupVote}, which is
 * standard, valid ARIA labelling independent of Radix's own Title/Description
 * primitives.
 */
const TITLE_ID = "flower-powerup-vote-title"
const DESCRIPTION_ID = "flower-powerup-vote-description"

export function FlowerPowerupVoteCards({
  options,
  selected,
  cardsDisabled,
  pending = false,
  locked,
  expired = false,
  awaiting = false,
  unconfirmed = false,
  statusMessage,
  errorMessage = "",
  cooldownSec,
  totalSec,
  onSelect,
  onSubmit,
}: FlowerPowerupVoteCardsProps) {
  const { t } = useTranslation()
  const outcome = locked
    ? t("game:flowerBattle.powerupVote.status.submitted")
    : unconfirmed
      ? t("game:flowerBattle.powerupVote.status.unconfirmed")
      : expired
        ? t("game:flowerBattle.powerupVote.status.expired")
        : awaiting
          ? t("game:flowerBattle.powerupVote.status.awaiting")
          : pending
            ? t("game:flowerBattle.powerupVote.status.sending")
            : null

  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <h2 id={TITLE_ID} className="text-lg font-bold text-ink">
          {t("game:flowerBattle.powerupVote.title")}
        </h2>
        <CircularTimer seconds={cooldownSec} total={totalSec || 1} size={48} />
      </div>

      <p id={DESCRIPTION_ID} className="mt-1 text-sm text-ink-subtle">
        {t("game:flowerBattle.powerupVote.description")}
      </p>

      {/* A11y: announces selection/submit/lock transitions for screen readers. */}
      <div role="status" aria-live="polite" className="sr-only">
        {outcome ?? statusMessage}
      </div>

      <div
        role="radiogroup"
        aria-label={t("game:flowerBattle.powerupVote.title")}
        className="mt-4 grid grid-cols-1 gap-3"
        onKeyDown={(event) => {
          const next = moveVoteRadio(event)
          if (next !== undefined && options[next]) onSelect(options[next])
        }}
      >
        {options.map((id, index) => {
          const Icon = POWERUP_ICONS[id]
          const isSelected = selected === id

          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={isSelected}
              tabIndex={isSelected || (!selected && index === 0) ? 0 : -1}
              disabled={cardsDisabled}
              data-testid={`flb-powerup-option-${id}`}
              onClick={() => onSelect(id)}
              className={clsx(
                "flex min-h-16 w-full items-center gap-3 rounded-[var(--radius-theme)] border border-[var(--border-hairline)] bg-[var(--surface)] p-3 text-left text-ink transition-colors",
                "disabled:cursor-not-allowed disabled:opacity-60",
                // Selection is never color-only: the amber ring plus the
                // checkmark badge below are the non-color signals.
                isSelected ? "ring-2 ring-accent" : "hover:bg-[var(--surface-2)]",
              )}
            >
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand-accent text-accent-contrast-text">
                <Icon aria-hidden="true" className="size-6" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">
                  {t(`game:flowerBattle.powerupVote.options.${id}.name`)}
                </span>
                <span className="block text-sm opacity-80">
                  {t(`game:flowerBattle.powerupVote.options.${id}.effect`)}
                </span>
              </span>
              {isSelected && (
                <span
                  aria-hidden="true"
                  className="flex size-6 shrink-0 items-center justify-center rounded-full bg-accent text-[color:var(--accent-contrast-text)]"
                >
                  <svg
                    viewBox="0 0 24 24"
                    className="size-3.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={3}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M5 13l4 4L19 7" />
                  </svg>
                </span>
              )}
            </button>
          )
        })}
      </div>

      {errorMessage && (
        <p
          role="alert"
          data-testid="flb-powerup-error"
          className="mt-4 flex items-center gap-2 text-sm font-semibold text-status-offline-text"
        >
          <CircleAlert aria-hidden="true" className="size-4 shrink-0" />
          {errorMessage}
        </p>
      )}

      <Button
        variant="primary"
        className="mt-4 w-full"
        disabled={!selected || cardsDisabled}
        data-testid="flb-powerup-submit"
        onClick={onSubmit}
      >
        {pending && (
          <LoaderCircle
            className="size-4 animate-spin motion-reduce:animate-none"
            aria-hidden="true"
          />
        )}
        {outcome ?? t("game:flowerBattle.powerupVote.submit")}
      </Button>

      {/* Reconnect note: a resumed player's vote is whatever the server
          snapshot says was recorded — this component never restores a
          choice from any client-side cache. */}
    </>
  )
}

/**
 * FlowerPowerupVote — player-facing power-up selection modal (WP-FLB-16).
 *
 * Renders exactly 3 cards parsed from the offer's comma-joined `offerType`
 * wire field (never an array — see rust/protocol/bindings/PowerupOffer.ts).
 * A single tap selects a card; submitting locks every card so a second tap
 * can't re-fire the vote. After `expiresAt` the cards lock without submitting.
 * Either way the dialog closes itself after {@link VOTE_CLOSE_DELAY_MS}: the
 * server resolves the vote only before the next reveal, so waiting for it would
 * hide the result from the player.
 *
 * Structural reference: components/AlertDialog.tsx (controlled Radix
 * AlertDialog). There is no Cancel button, but Escape closes the dialog without
 * casting a vote (design.md D10).
 */
export function FlowerPowerupVote({ mode, offer }: FlowerPowerupVoteProps) {
  const { t } = useTranslation()
  const { socket } = useSocket()
  const { gameId, status } = usePlayerStore()
  // The server stops the vote with the game and repeats the offer with a later end.
  const paused = status?.name === STATUS.PAUSED
  const offerWindow = offer ? `${offer.id}:${offer.expiresAt}` : null
  const clockOffsetMs = useLowLatencyStore((s) => s.offsetMs)
  const clockOffsetRef = useRef(clockOffsetMs)

  useEffect(() => {
    clockOffsetRef.current = clockOffsetMs
  }, [clockOffsetMs])

  const [selected, setSelected] = useState<PowerupType | null>(null)
  // Keyed, so a new offer never inherits the previous outcome. Time runs out per
  // window: after a pause the same offer is open again.
  const [expiredWindow, setExpiredWindow] = useState<string | null>(null)
  // The offer id once the player is done with it, or the window that ran out.
  const [closedOffer, setClosedOffer] = useState<string | null>(null)
  const [statusMessage, setStatusMessage] = useState("")
  const [errorMessage, setErrorMessage] = useState("")
  const [cooldownSec, setCooldownSec] = useState(() =>
    offer
      ? Math.min(
          remainingSecondsUntil(offer.expiresAt, clockOffsetMs),
          POWERUP_VOTE_WINDOW_MS / 1000,
        )
      : 0,
  )
  const [totalSec, setTotalSec] = useState(cooldownSec)
  const timeUp = !!offer && expiredWindow === offerWindow
  const {
    pending,
    awaiting,
    unconfirmed,
    accepted: locked,
    begin,
  } = useVoteAck(offer?.id, timeUp, (reason) => {
    if (reason === VOTE_CLOSED_REASON) {
      setExpiredWindow(offerWindow)
      return
    }
    setErrorMessage(t("game:flowerBattle.powerupVote.status.rejected"))
  })

  const options: PowerupType[] = offer ? parsePowerupOptions(offer.offerType) : []

  const isFlowerBattle = mode === "flowerBattle"
  const hasOffer = !!offer && options.length === 3
  const isOpen =
    isFlowerBattle && hasOffer && !paused && closedOffer !== offer.id && closedOffer !== offerWindow
  const expired = timeUp && !locked && !pending && !unconfirmed
  const isOver = locked || expired || unconfirmed
  // A closed dialog keeps the focus while it fades out: no vote after Escape.
  const cardsDisabled = !isOpen || pending || isOver

  // New offer opened: reset the vote UI and re-anchor the countdown ring.
  useEffect(() => {
    if (!offer) return

    setSelected(null)
    setStatusMessage("")
    setErrorMessage("")

    const initial = Math.min(
      remainingSecondsUntil(offer.expiresAt, clockOffsetRef.current),
      POWERUP_VOTE_WINDOW_MS / 1000,
    )
    setCooldownSec(initial)
    setTotalSec(initial)
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- only a new offer.id re-anchors; a clock resync mid-vote must not reset the ring.
  }, [offer?.id])

  // Server-authoritative countdown to expiresAt (Answers.tsx-Muster), capped at
  // the vote window since arrival. Locks the cards once time runs out — no late
  // emit is possible after this.
  useEffect(() => {
    if (!offer || paused) return

    const windowEnd = monoNow() + POWERUP_VOTE_WINDOW_MS
    const tick = () => {
      const remaining = Math.min(
        remainingSecondsUntil(offer.expiresAt, clockOffsetRef.current),
        remainingSecondsUntil(windowEnd, 0),
      )
      setCooldownSec(remaining)
      if (remaining <= 0) {
        setExpiredWindow(offerWindow)
      }
    }

    tick()
    const id = setInterval(tick, 250)
    return () => clearInterval(id)
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- offer's own id+expiresAt are the only fields read; the full object churns every render.
  }, [offer?.id, offer?.expiresAt, paused])

  // Confirmed, unconfirmed or expired: show the outcome briefly, then uncover the game.
  useEffect(() => {
    if (!offer || !isOver) return

    const id = setTimeout(
      () => setClosedOffer(expired ? offerWindow : offer.id),
      VOTE_CLOSE_DELAY_MS,
    )
    return () => clearTimeout(id)
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- only offer.id and expiresAt are read; the full object churns every render.
  }, [offerWindow, isOver, expired])

  // A closed offer stays mounted so that the dialog can fade out.
  if (!isFlowerBattle || !hasOffer) {
    return null
  }

  const handleSelect = (id: PowerupType) => {
    if (cardsDisabled) {
      console.warn(
        `[FlowerPowerupVote.handleSelect] Guard rejected selection: cardsDisabled=${cardsDisabled} (locked=${locked}, expired=${expired})`
      )
      return
    }
    setSelected(id)
    setErrorMessage("")
    setStatusMessage(
      t("game:flowerBattle.powerupVote.status.selected", {
        name: t(`game:flowerBattle.powerupVote.options.${id}.name`),
      }),
    )
  }

  const handleSubmit = () => {
    console.warn(
      `[FlowerPowerupVote.handleSubmit] entered: selected=${selected}, offer=${offer.id}`,
    )
    if (!selected || cardsDisabled || !gameId) {
      console.warn(
        `[FlowerPowerupVote.handleSubmit] Guard rejected submission: selected=${!!selected}, cardsDisabled=${cardsDisabled} (locked=${locked}, expired=${expired}), gameId=${gameId}`
      )
      return
    }
    // SEC-01: required on the wire — same successJoin/localStorage pattern as
    // Answers.tsx. No token → no doomed emit, cards stay unlocked.
    const playerToken = localStorage.getItem(`player_token:${gameId}`)
    if (!playerToken) {
      console.warn(
        `[FlowerPowerupVote] Missing playerToken for gameId="${gameId}". ` +
          `Checked key="player_token:${gameId}". ` +
          `Available localStorage keys: ${Object.keys(localStorage).join(", ")}`,
      )
      // NICHT sperren: ohne gesendeten Vote muss der Spieler es erneut
      // versuchen können (Bestandstest SEC-01 „stays unlocked").
      setErrorMessage(t("game:flowerBattle.powerupVote.status.error"))
      return
    }

    const clientMessageId = begin(offer.id)
    if (!clientMessageId) {
      console.warn(
        `[FlowerPowerupVote.handleSubmit] Doppel-Submit unterdrückt für offer=${offer.id}`,
      )
      return
    }
    setErrorMessage("")

    if (POWERUP_VOTE_HANDLER_LIVE) {
      // Flat { gameId, optionIndex, playerToken, offerId, … } — PowerupVotePayload;
      // optionIndex is the index into `options`, not the PowerupType string.
      const payload = {
        gameId,
        optionIndex: options.indexOf(selected),
        playerToken,
        clientMessageId,
        offerId: offer.id,
      }
      console.warn(
        `[FlowerPowerupVote] emitting ${EVENTS.FLOWER_BATTLE.SUBMIT_POWERUP_VOTE} connected=${socket?.connected} id=${socket?.id} optionIndex=${payload.optionIndex}`,
      )
      socket.emit(EVENTS.FLOWER_BATTLE.SUBMIT_POWERUP_VOTE, payload)
    }
  }

  return (
    <RadixAlertDialog.Root
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) setClosedOffer(offer.id)
      }}
    >
      <RadixAlertDialog.Portal>
        <RadixAlertDialog.Overlay className="data-[state=open]:animate-overlay-in data-[state=closed]:animate-overlay-out data-[state=closed]:pointer-events-none! fixed inset-0 z-50 bg-black/40" />

        <RadixAlertDialog.Content
          data-testid="flb-powerup-vote"
          aria-labelledby={TITLE_ID}
          aria-describedby={DESCRIPTION_ID}
          onOpenAutoFocus={focusVoteDialog}
          onCloseAutoFocus={returnFocusToGame}
          // The portal is outside the game shell, which sets the ink otherwise.
          style={{ "--game-fg": "var(--color-field-ink)" } as CSSProperties}
          className="data-[state=open]:animate-dialog-in data-[state=closed]:animate-dialog-out data-[state=closed]:pointer-events-none! dialog-center fixed z-50 outline-none w-[min(92vw,26rem)] rounded-[var(--radius-theme)] border border-[var(--border-hairline)] bg-[var(--surface)] p-5 shadow-[var(--shadow-flat)]"
        >
          <FlowerPowerupVoteCards
            options={options}
            selected={selected}
            cardsDisabled={cardsDisabled}
            pending={pending}
            locked={locked}
            expired={expired}
            awaiting={awaiting}
            unconfirmed={unconfirmed}
            statusMessage={statusMessage}
            errorMessage={errorMessage}
            cooldownSec={cooldownSec}
            totalSec={totalSec}
            onSelect={handleSelect}
            onSubmit={handleSubmit}
          />
        </RadixAlertDialog.Content>
      </RadixAlertDialog.Portal>
    </RadixAlertDialog.Root>
  )
}

export default FlowerPowerupVote
