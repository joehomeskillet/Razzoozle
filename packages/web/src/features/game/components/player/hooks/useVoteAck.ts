import { EVENTS } from "@razzoozle/common/constants"
import { useEvent } from "@razzoozle/web/features/game/contexts/socket-context"
import { useEffect, useRef, useState } from "react"
import { v7 as uuid } from "uuid"

/** Denial reason of the server when no vote is open any more (powerup_vote.rs). */
export const VOTE_CLOSED_REASON = "vote_closed"

/** How long a sent vote may stay unanswered once the time is up. */
export const VOTE_ACK_GRACE_MS = 4_000

/**
 * Tracks the one vote a player casts per offer until the server answers it
 * (POWERUP_VOTE_ACK). Only `accepted` may be shown as a confirmed vote. A denied
 * vote is released again, so the player can retry.
 *
 * The answer to a vote sent just in time can arrive after the deadline. From
 * `timeUp` on the vote is `awaiting` that answer, and `unconfirmed` when none
 * came within {@link VOTE_ACK_GRACE_MS}: the server may still have counted it.
 */
export function useVoteAck(
  offerId: string | undefined,
  timeUp: boolean,
  onDenied: (_reason: string | undefined) => void,
) {
  // The ref guards "exactly once" even if the button fires twice in one tick.
  const sentRef = useRef<{ offerId: string; messageId: string } | null>(null)
  const [vote, setVote] = useState<{
    offerId: string
    state: "sent" | "accepted" | "unconfirmed"
  } | null>(null)

  useEvent(EVENTS.FLOWER_BATTLE.POWERUP_VOTE_ACK, (ack) => {
    const sent = sentRef.current
    if (!sent || ack.clientMessageId !== sent.messageId) return

    if (ack.accepted) {
      setVote({ offerId: sent.offerId, state: "accepted" })
      return
    }
    sentRef.current = null
    setVote(null)
    if (sent.offerId === offerId) onDenied(ack.reason)
  })

  const state = vote !== null && vote.offerId === offerId ? vote.state : null
  const awaiting = state === "sent" && timeUp

  useEffect(() => {
    if (!awaiting || offerId === undefined) return

    const id = setTimeout(
      () => setVote({ offerId, state: "unconfirmed" }),
      VOTE_ACK_GRACE_MS,
    )
    return () => clearTimeout(id)
  }, [awaiting, offerId])

  return {
    pending: state === "sent",
    awaiting,
    unconfirmed: state === "unconfirmed",
    accepted: state === "accepted",
    /** The message id to send with the vote, or null when one is already out. */
    begin: (id: string): string | null => {
      if (sentRef.current?.offerId === id) return null
      const messageId = uuid()
      sentRef.current = { offerId: id, messageId }
      setVote({ offerId: id, state: "sent" })
      return messageId
    },
  }
}
