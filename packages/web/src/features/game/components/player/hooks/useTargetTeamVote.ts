import { EVENTS } from "@razzoozle/common/constants"
import type { PowerupTargetCandidate } from "@razzoozle/common/types/game/socket"
import { useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { useLowLatencyStore } from "@razzoozle/web/features/game/stores/lowLatency"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { monoNow } from "@razzoozle/web/features/game/utils/monoNow"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import {
  TARGET_VOTE_WINDOW_MS,
  VOTE_CLOSE_DELAY_MS,
  type TargetTeamVoteProps,
} from "../flower-battle.types"
import { remainingSecondsUntil } from "../voteDialog"
import { useVoteAck, VOTE_CLOSED_REASON } from "./useVoteAck"

// Live: server handler rust/server/src/socket/player/powerup_vote.rs requires
// the SEC-01 playerToken on the wire (TargetVotePayload).
const TARGET_VOTE_HANDLER_LIVE = true

/**
 * Offensive Powerups, die ein gegnerisches Team als Ziel brauchen. Beide
 * Einträge spiegeln die Server-Semantik (`rust/engine/src/flower_battle/
 * powerups/mod.rs` — „locust_swarm mirrors acid_rain exactly"). Defensive
 * Powerups (fertilizer, sunbeam, umbrella_shield) wirken ohne Zielwahl.
 */
export const TARGETED_POWERUP_IDS: readonly string[] = [
  "acid_rain",
  "locust_swarm",
]

const TARGET_VOTE_WINDOW_SEC = TARGET_VOTE_WINDOW_MS / 1000

export interface UseTargetTeamVoteResult {
  /** FlowerBattle mode + an open target vote with at least one selectable team, until dismissed or the outcome was shown. */
  isOpen: boolean
  /** Every opposing team, as the server's vote lists them. */
  candidates: PowerupTargetCandidate[]
  selectedTeam: string | null
  /** Vote sent, the server has not answered yet. */
  pending: boolean
  /** Vote accepted by the server. */
  locked: boolean
  /** Time ran out without a submitted vote. */
  expired: boolean
  /** Time ran out while the server's answer to the vote is still missing. */
  awaiting: boolean
  /** The server never answered the vote — it may or may not count. */
  unconfirmed: boolean
  cooldownSec: number
  totalSec: number
  statusMessage: string
  /** Visible error text, empty when there is none. */
  errorMessage: string
  selectTeam: (_teamId: string) => void
  submit: () => void
  /** Closes the dialog without casting a vote. */
  dismiss: () => void
}

/**
 * useTargetTeamVote — all state/timing/socket logic for {@link TargetTeamVote}
 * (WP #942), so the component itself stays a thin render layer under 400 LOC.
 *
 * Mirrors WP #941's FlowerPowerupVote countdown/exactly-once-submit pattern.
 * Deadline and candidates come from the server's vote (`selection.targetVote`).
 */
export function useTargetTeamVote({
  mode,
  selection,
}: TargetTeamVoteProps): UseTargetTeamVoteResult {
  const { t } = useTranslation()
  const { socket } = useSocket()
  const { gameId } = usePlayerStore()
  const clockOffsetMs = useLowLatencyStore((s) => s.offsetMs)
  const clockOffsetRef = useRef(clockOffsetMs)

  useEffect(() => {
    clockOffsetRef.current = clockOffsetMs
  }, [clockOffsetMs])

  // Zielgerichtete (offensive) Powerups verlangen eine Team-Wahl. locust_swarm
  // spiegelt acid_rain exakt (rust/engine/.../powerups/mod.rs:181) — fehlte hier,
  // wodurch ein gezogenes locust_swarm ohne Ziel-Dialog verpuffte.
  const isTargetedSelection =
    mode === "flowerBattle" &&
    !!selection &&
    TARGETED_POWERUP_IDS.includes(selection.optionId)

  const deadlineMs = selection?.targetVote?.deadlineAtServerMs
  const candidates = selection?.targetVote?.candidates ?? []

  const [selectedTeam, setSelectedTeam] = useState<string | null>(null)
  // Keyed by offer id, so a new selection never inherits the previous outcome.
  const [expiredOfferId, setExpiredOfferId] = useState<string | null>(null)
  const [closedOfferId, setClosedOfferId] = useState<string | null>(null)
  const [statusMessage, setStatusMessage] = useState("")
  const [errorMessage, setErrorMessage] = useState("")
  const [cooldownSec, setCooldownSec] = useState(TARGET_VOTE_WINDOW_SEC)

  const timeUp = !!selection && expiredOfferId === selection.offerId
  const {
    pending,
    awaiting,
    unconfirmed,
    accepted: locked,
    begin,
  } = useVoteAck(selection?.offerId, timeUp, (reason) => {
    if (reason === VOTE_CLOSED_REASON) {
      setExpiredOfferId(selection?.offerId ?? null)
      return
    }
    setErrorMessage(t("game:flowerBattle.targetVote.status.rejected"))
  })
  const expired = timeUp && !locked && !pending && !unconfirmed
  const isOver = locked || expired || unconfirmed
  const chipsDisabled = pending || isOver

  // New selection opened: reset the vote UI.
  useEffect(() => {
    if (!selection) return

    setSelectedTeam(null)
    setStatusMessage("")
    setErrorMessage("")
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- only a new offerId resets the vote; the full object churns every render.
  }, [selection?.offerId])

  // Server-authoritative countdown, capped at the vote window since arrival.
  // Locks the chips once time runs out — no late emit is possible after this.
  useEffect(() => {
    if (!selection || deadlineMs === undefined) return

    const windowEnd = monoNow() + TARGET_VOTE_WINDOW_MS
    const tick = () => {
      const remaining = Math.min(
        remainingSecondsUntil(deadlineMs, clockOffsetRef.current),
        remainingSecondsUntil(windowEnd, 0),
      )
      setCooldownSec(remaining)
      if (remaining <= 0) {
        setExpiredOfferId(selection.offerId)
      }
    }

    tick()
    const id = setInterval(tick, 250)
    return () => clearInterval(id)
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- only offerId is read; the full object churns every render.
  }, [selection?.offerId, deadlineMs])

  // Confirmed, unconfirmed or expired: show the outcome briefly, then uncover the game.
  useEffect(() => {
    if (!selection || !isOver) return

    const id = setTimeout(
      () => setClosedOfferId(selection.offerId),
      VOTE_CLOSE_DELAY_MS,
    )
    return () => clearTimeout(id)
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- only offerId is read; the full object churns every render.
  }, [selection?.offerId, isOver])

  // Without a selectable team the dialog would be a dead end.
  const isOpen =
    isTargetedSelection &&
    closedOfferId !== selection.offerId &&
    candidates.some((team) => team.selectable)

  const selectTeam = (teamId: string) => {
    const team = candidates.find((candidate) => candidate.teamId === teamId)
    if (chipsDisabled || !team?.selectable) return

    setSelectedTeam(teamId)
    setErrorMessage("")
    setStatusMessage(
      t("game:flowerBattle.targetVote.status.selected", {
        name: t(`game:teams.${teamId}`, { defaultValue: teamId }),
      }),
    )
  }

  const submit = () => {
    // R31: Log every early return to diagnose silent drops (Issue #1388).
    // Validate conditions in order, separating each guard.
    if (!selectedTeam) {
      console.warn("[TargetTeamVote] Submit blocked: no team selected")
      return
    }

    // A closed dialog keeps the focus while it fades out: no vote after Escape.
    if (!isOpen || chipsDisabled) {
      console.warn("[TargetTeamVote] Submit blocked: dialog closed, vote window expired or locked")
      return
    }

    if (!selection) {
      console.warn("[TargetTeamVote] Submit blocked: no powerup selection available")
      return
    }

    if (!gameId) {
      console.warn("[TargetTeamVote] Submit blocked: gameId not yet loaded from store (early mount)")
      return
    }

    // SEC-01: required on the wire — same successJoin/localStorage pattern as
    // Answers.tsx. No token → no doomed emit, chips stay unlocked.
    const playerToken = localStorage.getItem(`player_token:${gameId}`)
    if (!playerToken) {
      console.warn("[TargetTeamVote] Submit blocked: player token not found in localStorage")
      setErrorMessage(t("game:flowerBattle.targetVote.status.error"))
      return
    }

    const clientMessageId = begin(selection.offerId)
    if (!clientMessageId) {
      console.warn("[TargetTeamVote] Submit blocked: exactly-once guard (offer already voted)")
      return
    }
    setErrorMessage("")

    if (TARGET_VOTE_HANDLER_LIVE) {
      // Flat { gameId, targetTeamId, playerToken, offerId, … } — TargetVotePayload;
      // the server re-derives the attacker team from the socket's own player.
      console.debug("[TargetTeamVote] Emitting SUBMIT_POWERUP_TARGET_VOTE", {
        gameId,
        targetTeamId: selectedTeam,
      })
      socket.emit(EVENTS.FLOWER_BATTLE.SUBMIT_POWERUP_TARGET_VOTE, {
        gameId,
        targetTeamId: selectedTeam,
        playerToken,
        clientMessageId,
        offerId: selection.offerId,
      })
    }
  }

  const dismiss = () => setClosedOfferId(selection?.offerId ?? null)

  return {
    isOpen,
    candidates,
    selectedTeam,
    pending,
    locked,
    expired,
    awaiting,
    unconfirmed,
    cooldownSec,
    totalSec: TARGET_VOTE_WINDOW_SEC,
    statusMessage,
    errorMessage,
    selectTeam,
    submit,
    dismiss,
  }
}
