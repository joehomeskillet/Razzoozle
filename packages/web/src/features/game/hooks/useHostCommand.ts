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
 * Sends now or not at all. Resolves to the error to show, or to null once the
 * server has confirmed the command.
 */
const emitOnce = (
  socket: SocketContextValue["socket"],
  event: HostCommand,
  payload: unknown,
) =>
  new Promise<string | null>((resolve) => {
    if (!socket.connected) {
      resolve(OFFLINE)

      return
    }

    const buffered = socket.sendBuffer.length
    const sender = socket.timeout(CONFIRM_TIMEOUT_MS) as unknown as {
      emit: (
        _event: HostCommand,
        _payload: unknown,
        _ack: (_error: Error | null, _done?: boolean) => void,
      ) => void
    }
    sender.emit(event, payload, (error, done) => {
      if (error) {
        resolve(
          socket.connected
            ? "errors:connection.timeout"
            : "errors:connection.interrupted",
        )
      } else {
        resolve(done ? null : "errors:class.unauthorized")
      }
    })

    // With an overdue heartbeat the socket still says "connected" but buffers.
    // Taken back, or it would arrive after the reconnect, ahead of everything else.
    if (socket.sendBuffer.length > buffered) {
      socket.sendBuffer.length = buffered
      resolve(OFFLINE)
    }
  })

// A host command belongs to the screen it was clicked on. It is never kept for
// later, and it names its screen and question so that the server can drop one
// that was delayed on the way. Both senders resolve to whether the server
// confirmed the command; if not, the host has been told.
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
    ): Promise<boolean> => {
      const error = await emitOnce(socket, event, payload)

      if (error) {
        toast.error(t(error), { id: "host-command" })
      }

      return !error
    },
    [socket, t],
  )

  /** For a command to the running game: waits until its state is known. */
  const sendCommand = useCallback(
    async <E extends HostCommand>(
      event: E,
      payload: Payload<E>,
    ): Promise<boolean> => {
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
