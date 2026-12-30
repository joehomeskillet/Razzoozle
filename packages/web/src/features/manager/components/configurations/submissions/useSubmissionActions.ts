import { EVENTS } from "@razzoozle/common/constants"
import type { ClientToServerEvents } from "@razzoozle/common/types/game/socket"
import type { SubmissionDecisionAck } from "@razzoozle/common/types/submission"
import { useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { ACK_TIMEOUT_MS, useAckQueue } from "../useAckQueue"

const {
  EDIT_SUBMISSION, APPROVE_SUBMISSION, REJECT_SUBMISSION, REOPEN_SUBMISSION,
  DELETE_SUBMISSION, SUBMISSION_ERROR,
} = EVENTS.MANAGER

type Decision = typeof EDIT_SUBMISSION | typeof APPROVE_SUBMISSION | typeof REJECT_SUBMISSION
  | typeof REOPEN_SUBMISSION | typeof DELETE_SUBMISSION
type Payload<E extends Decision> = Parameters<ClientToServerEvents[E]>[0] & { version: number }

const validVersion = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0

const readDecision = (ack: unknown): SubmissionDecisionAck => {
  if (ack && typeof ack === "object") {
    if ("error" in ack && typeof ack.error === "string" && ack.error) return { error: ack.error }
    if ("ok" in ack && ack.ok === true && "version" in ack && validVersion(ack.version)) {
      const quizId = "quizId" in ack && typeof ack.quizId === "string" ? ack.quizId : undefined
      return { ok: true, version: ack.version, ...(quizId && { quizId }) }
    }
  }
  return { error: "errors:submission.saveFailed" }
}

export const useSubmissionActions = () => {
  const { socket } = useSocket()
  const { busy, enqueue } = useAckQueue(SUBMISSION_ERROR)

  const send = <E extends Decision>(event: E, payload: Payload<E>) =>
    new Promise<SubmissionDecisionAck>((resolve) => {
      if (!validVersion(payload.version)) {
        resolve({ error: "errors:submission.saveFailed" })
        return
      }

      let result: SubmissionDecisionAck = { error: "errors:submission.saveFailed" }
      enqueue([{
        // A refusal is also broadcast for legacy clients. Only our ack can settle this write.
        replies: { [SUBMISSION_ERROR]: () => false },
        send: ({ complete }) => {
          const transport = socket.timeout(ACK_TIMEOUT_MS)
          // Socket.IO's decorated overloads lose the payload/ack pairing for a generic event.
          type SendDecision = (_event: E, _payload: Payload<E>, _ack: (_error: Error | null, _ack: unknown) => void) => void
          const emit = transport.emit.bind(transport) as SendDecision
          emit(event, payload, (error, ack) => {
            result = error ? { error: "errors:connection.timeout" } : readDecision(ack)
            complete("error" in result ? result.error : null)
          })
        },
      }], ({ error }) => resolve(error ? { error } : result))
    })

  return {
    busy,
    edit: (payload: Payload<typeof EDIT_SUBMISSION>) => send(EDIT_SUBMISSION, payload),
    approve: (payload: Payload<typeof APPROVE_SUBMISSION>) => send(APPROVE_SUBMISSION, payload),
    reject: (payload: Payload<typeof REJECT_SUBMISSION>) => send(REJECT_SUBMISSION, payload),
    reopen: (payload: Payload<typeof REOPEN_SUBMISSION>) => send(REOPEN_SUBMISSION, payload),
    remove: (payload: Payload<typeof DELETE_SUBMISSION>) => send(DELETE_SUBMISSION, payload),
  }
}
