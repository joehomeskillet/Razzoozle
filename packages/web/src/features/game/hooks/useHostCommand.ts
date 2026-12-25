import type { ClientToServerEvents } from "@razzoozle/common/types/game/socket"
import { useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { useCallback } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

type HostCommand = Extract<keyof ClientToServerEvents, `manager:${string}`>

// A host command belongs to the screen it was clicked on. While offline,
// socket.io would buffer it and deliver it ahead of MANAGER.RECONNECT, where the
// server denies it or applies it to a later phase. So it is only sent once the
// server has confirmed this connection; otherwise the host is told to try again.
export const useHostCommand = () => {
  const { socket, isConnected } = useSocket()
  const { awaitingSync } = useManagerStore()
  const { t } = useTranslation()
  const ready = isConnected && !awaitingSync

  /** Returns false when the command was not sent. */
  const sendCommand = useCallback(
    <E extends HostCommand>(
      event: E,
      payload: Parameters<ClientToServerEvents[E]>[0],
    ): boolean => {
      if (!ready) {
        toast.error(t("errors:connection.offline"), { id: "host-command" })

        return false
      }

      const emit = socket.emit.bind(socket) as (
        _event: E,
        _payload: typeof payload,
      ) => void
      emit(event, payload)

      return true
    },
    [ready, socket, t],
  )

  return { ready, sendCommand }
}
