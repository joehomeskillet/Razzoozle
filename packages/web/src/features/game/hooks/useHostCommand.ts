import type { ClientToServerEvents } from "@razzoozle/common/types/game/socket"
import {
  type SocketContextValue,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { useQuestionStore } from "@razzoozle/web/features/game/stores/question"
import { useCallback } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

type HostCommand = Extract<keyof ClientToServerEvents, `manager:${string}`>
type Payload<E extends HostCommand> = Parameters<ClientToServerEvents[E]>[0]

const CONFIRM_TIMEOUT_MS = 5_000
const OFFLINE = "errors:connection.offline"

/**
 * true: the server has carried out the command. false: it was not sent or the
 * answer is missing. null: the server refused it, sending it again is no use.
 */
type Outcome = boolean | null

/** Sends now or not at all. Resolves to the outcome and the error to show. */
const emitOnce = (
  socket: SocketContextValue["socket"],
  event: HostCommand,
  payload: unknown,
) =>
  new Promise<{ outcome: Outcome; error?: string | null }>((resolve) => {
    if (!socket.connected) {
      resolve({ outcome: false, error: OFFLINE })

      return
    }

    const buffered = socket.sendBuffer.length
    const sender = socket.timeout(CONFIRM_TIMEOUT_MS) as unknown as {
      emit: (
        _event: HostCommand,
        _payload: unknown,
        _ack: (_error: Error | null, _answer?: boolean | string | null) => void,
      ) => void
    }
    sender.emit(event, payload, (error, answer) => {
      if (error) {
        resolve({
          outcome: false,
          error: socket.connected
            ? "errors:connection.timeout"
            : "errors:connection.interrupted",
        })
      } else if (answer === true) {
        resolve({ outcome: true })
      } else {
        // Without a reason the server has told the host by an event of its own.
        resolve({ outcome: null, error: answer === false ? "errors:class.unauthorized" : answer })
      }
    })

    // With an overdue heartbeat the socket still says "connected" but buffers.
    // Taken back, or it would arrive after the reconnect, ahead of everything else.
    if (socket.sendBuffer.length > buffered) {
      socket.sendBuffer.length = buffered
      resolve({ outcome: false, error: OFFLINE })
    }
  })

// A host command belongs to the screen it was clicked on. It is never kept for
// later, and it names its screen and question so that the server can drop one
// that was delayed on the way. Unless both senders resolve to true, the command
// had no confirmed effect and the host has been told.
export const useHostCommand = () => {
  const { socket, isConnected } = useSocket()
  const { awaitingSync, status } = useManagerStore()
  const { questionStates } = useQuestionStore()
  const { t } = useTranslation()
  const ready = isConnected && !awaitingSync
  const screen = status?.name
  const questionIndex = questionStates ? questionStates.current - 1 : undefined

  /** For a command that does not depend on what the screen shows. */
  const sendNow = useCallback(
    async <E extends HostCommand>(
      event: E,
      payload: Payload<E>,
      confirmOnMissingAck?: () => boolean,
    ): Promise<Outcome> => {
      const { outcome, error } = await emitOnce(socket, event, payload)

      if (outcome === false && confirmOnMissingAck?.()) return true

      if (error) {
        toast.error(t(error), { id: "host-command" })
      }

      return outcome
    },
    [socket, t],
  )

  /** For a command to the running game: waits until its state is known. */
  const sendCommand = useCallback(
    async <E extends HostCommand>(
      event: E,
      payload: Payload<E>,
    ): Promise<Outcome> => {
      if (!ready) {
        toast.error(t(OFFLINE), { id: "host-command" })

        return false
      }

      return sendNow(event, {
        ...(payload as object),
        screen,
        questionIndex,
      } as Payload<E>)
    },
    [ready, sendNow, screen, questionIndex, t],
  )

  return { ready, sendCommand, sendNow }
}
