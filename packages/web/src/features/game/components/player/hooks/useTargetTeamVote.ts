import { EVENTS } from "@razzoozle/common/constants"
import { useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { monoNow } from "@razzoozle/web/features/game/utils/monoNow"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import {
  filterVoteCandidates,
  TARGET_VOTE_WINDOW_MS,
  VOTE_CLOSE_DELAY_MS,
  type FlowerTeamView,
  type TargetTeamVoteProps,
} from "../flower-battle.types"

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
  /** FlowerBattle mode + an active targeted selection with at least one selectable team, until the outcome was shown. */
  isOpen: boolean
  /** All teams except the voter's own. */
  candidates: FlowerTeamView[]
  selectedTeam: string | null
  /** Vote submitted. */
  locked: boolean
  /** Time ran out without a submitted vote. */
  expired: boolean
  cooldownSec: number
  totalSec: number
  statusMessage: string
  /** Visible error text, empty when there is none. */
  errorMessage: string
  /** Umbrella-shielded — visibly marked but still selectable. */
  isTeamShielded: (_team: FlowerTeamView) => boolean
  /** Blocked by the anti-repeat rule specifically (independent of the vote-window lock), so the UI can show its own reason text. */
  isTeamAntiRepeat: (_team: FlowerTeamView) => boolean
  /** Locked/expired OR blocked by anti-repeat. */
  isTeamDisabled: (_team: FlowerTeamView) => boolean
  selectTeam: (_teamName: string) => void
  submit: () => void
}

/**
 * useTargetTeamVote — all state/timing/socket logic for {@link TargetTeamVote}
 * (WP #942), so the component itself stays a thin render layer under 400 LOC.
 *
 * Mirrors WP #941's FlowerPowerupVote countdown/exactly-once-submit pattern,
 * but counts TARGET_VOTE_WINDOW_MS from the arrival of the selection — the
 * typed POWERUP_SELECTED contract (common socket.ts) carries no deadline field.
 */
export function useTargetTeamVote({
  mode,
  selection,
  teams,
  ownTeamName,
}: TargetTeamVoteProps): UseTargetTeamVoteResult {
  const { t } = useTranslation()
  const { socket } = useSocket()
  const { gameId } = usePlayerStore()

  // Zielgerichtete (offensive) Powerups verlangen eine Team-Wahl. locust_swarm
  // spiegelt acid_rain exakt (rust/engine/.../powerups/mod.rs:181) — fehlte hier,
  // wodurch ein gezogenes locust_swarm ohne Ziel-Dialog verpuffte.
  const isTargetedSelection =
    mode === "flowerBattle" &&
    !!selection &&
    TARGETED_POWERUP_IDS.includes(selection.optionId)

  const candidates = filterVoteCandidates(teams, ownTeamName)

  const [selectedTeam, setSelectedTeam] = useState<string | null>(null)
  // Keyed by offer id, so a new selection never inherits the previous outcome.
  const [submittedOfferId, setSubmittedOfferId] = useState<string | null>(null)
  const [expiredOfferId, setExpiredOfferId] = useState<string | null>(null)
  const [closedOfferId, setClosedOfferId] = useState<string | null>(null)
  const [statusMessage, setStatusMessage] = useState("")
  const [errorMessage, setErrorMessage] = useState("")
  const [cooldownSec, setCooldownSec] = useState(TARGET_VOTE_WINDOW_SEC)
  // Guards the "exactly once" requirement even if the disabled button is
  // somehow activated twice in the same tick (e.g. fast double-tap).
  const votedOfferIdRef = useRef<string | null>(null)

  const locked = !!selection && submittedOfferId === selection.offerId
  const expired = !!selection && !locked && expiredOfferId === selection.offerId
  const chipsDisabled = locked || expired

  // New selection opened: reset the vote UI.
  useEffect(() => {
    if (!selection) return

    setSelectedTeam(null)
    setStatusMessage("")
    setErrorMessage("")
    votedOfferIdRef.current = null
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- only a new offerId resets the vote; the full object churns every render.
  }, [selection?.offerId])

  // Countdown from arrival. Locks the chips once time runs out — no late emit
  // is possible after this. The server re-broadcasts a skipped selection under
  // the same offerId; that must not reopen or restart the vote.
  useEffect(() => {
    if (!selection) return

    const deadline = monoNow() + TARGET_VOTE_WINDOW_MS
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((deadline - monoNow()) / 1000))
      setCooldownSec(remaining)
      if (remaining <= 0) {
        setExpiredOfferId(selection.offerId)
      }
    }

    tick()
    const id = setInterval(tick, 250)
    return () => clearInterval(id)
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- only offerId is read; the full object churns every render.
  }, [selection?.offerId])

  // Submitted or expired: show the outcome briefly, then uncover the game.
  useEffect(() => {
    if (!selection || !chipsDisabled) return

    const id = setTimeout(
      () => setClosedOfferId(selection.offerId),
      VOTE_CLOSE_DELAY_MS,
    )
    return () => clearTimeout(id)
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- only offerId is read; the full object churns every render.
  }, [selection?.offerId, chipsDisabled])

  const isTeamShielded = (team: FlowerTeamView): boolean =>
    team.effects.includes("umbrella_shield")

  // Anti-repeat: this candidate was hit by the voter's own team last time —
  // blocked from being hit again back-to-back (rust/protocol FlowerBattleTeamState
  // .previousAttackerTeamId, WP #931 domain rule). Exposed separately from
  // isTeamDisabled so the UI can show the reason text specifically for this
  // cause, not for a generic locked/expired chip.
  const isTeamAntiRepeat = (team: FlowerTeamView): boolean =>
    team.previousAttackerTeamId === ownTeamName

  const isTeamDisabled = (team: FlowerTeamView): boolean =>
    chipsDisabled || isTeamAntiRepeat(team)

  // Without a selectable team the dialog would be a dead end.
  const isOpen =
    isTargetedSelection &&
    closedOfferId !== selection.offerId &&
    candidates.some((team) => !isTeamAntiRepeat(team))

  const selectTeam = (teamName: string) => {
    const team = candidates.find((candidate) => candidate.name === teamName)
    if (!team || isTeamDisabled(team)) return

    setSelectedTeam(teamName)
    setErrorMessage("")
    setStatusMessage(
      t("game:flowerBattle.targetVote.status.selected", {
        name: t(`game:teams.${teamName}`, { defaultValue: teamName }),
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

    if (chipsDisabled) {
      console.warn("[TargetTeamVote] Submit blocked: vote window expired or locked")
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

    if (votedOfferIdRef.current === selection.offerId) {
      console.warn("[TargetTeamVote] Submit blocked: exactly-once guard (offer already voted)")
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

    // All validations passed — mark as voted immediately to guard against
    // double-submit (exactly-once requirement).
    votedOfferIdRef.current = selection.offerId
    setSubmittedOfferId(selection.offerId)
    setErrorMessage("")
    setStatusMessage(t("game:flowerBattle.targetVote.status.submitted"))

    if (TARGET_VOTE_HANDLER_LIVE) {
      // Flat { gameId, targetTeamId, playerToken } — TargetVotePayload; the
      // server re-derives the attacker team from the socket's own player.
      console.debug("[TargetTeamVote] Emitting SUBMIT_POWERUP_TARGET_VOTE", {
        gameId,
        targetTeamId: selectedTeam,
      })
      socket.emit(EVENTS.FLOWER_BATTLE.SUBMIT_POWERUP_TARGET_VOTE, {
        gameId,
        targetTeamId: selectedTeam,
        playerToken,
      })
    }
  }

  return {
    isOpen,
    candidates,
    selectedTeam,
    locked,
    expired,
    cooldownSec,
    totalSec: TARGET_VOTE_WINDOW_SEC,
    statusMessage,
    errorMessage,
    isTeamShielded,
    isTeamAntiRepeat,
    isTeamDisabled,
    selectTeam,
    submit,
  }
}
