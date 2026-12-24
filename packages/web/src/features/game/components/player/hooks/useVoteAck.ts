import { EVENTS } from "@razzoozle/common/constants"
import { useEvent } from "@razzoozle/web/features/game/contexts/socket-context"
import { useRef, useState } from "react"
import { v7 as uuid } from "uuid"

/** Denial reason of the server when no vote is open any more (powerup_vote.rs). */
export const VOTE_CLOSED_REASON = "vote_closed"

/**
 * Tracks the one vote a player casts per offer until the server answers it
 * (POWERUP_VOTE_ACK). Only `accepted` may be shown as a confirmed vote. A denied
 * vote is released again, so the player can retry.
 */
export function useVoteAck(
  offerId: string | undefined,
  onDenied: (_reason: string | undefined) => void,
) {
  // The ref guards "exactly once" even if the button fires twice in one tick.
  const sentRef = useRef<{ offerId: string; messageId: string } | null>(null)
  const [vote, setVote] = useState<{
    offerId: string
    accepted: boolean
  } | null>(null)

  useEvent(EVENTS.FLOWER_BATTLE.POWERUP_VOTE_ACK, (ack) => {
    const sent = sentRef.current
    if (!sent || ack.clientMessageId !== sent.messageId) return

    if (ack.accepted) {
      setVote({ offerId: sent.offerId, accepted: true })
      return
    }
    sentRef.current = null
    setVote(null)
    if (sent.offerId === offerId) onDenied(ack.reason)
  })

  const isCurrent = vote !== null && vote.offerId === offerId

  return {
    pending: isCurrent && !vote.accepted,
    accepted: isCurrent && vote.accepted,
    /** The message id to send with the vote, or null when one is already out. */
    begin: (id: string): string | null => {
      if (sentRef.current?.offerId === id) return null
      const messageId = uuid()
      sentRef.current = { offerId: id, messageId }
      setVote({ offerId: id, accepted: false })
      return messageId
    },
  }
}
