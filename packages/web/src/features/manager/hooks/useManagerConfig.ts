import { EVENTS } from "@razzoozle/common/constants"
import { useEvent, useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { useEffect } from "react"

const CONFIG_REQUEST_TIMEOUT_MS = 5_000

export function useManagerConfig() {
  const { socket, isConnected } = useSocket()
  const config = useManagerStore((state) => state.config)
  const setConfig = useManagerStore((state) => state.setConfig)

  useEvent(EVENTS.MANAGER.CONFIG, setConfig)

  useEffect(() => {
    if (!isConnected || config) return

    let active = true
    let retry: ReturnType<typeof setTimeout> | undefined
    const requestConfig = () => {
      if (!active || !socket.connected || useManagerStore.getState().config) return

      socket.timeout(CONFIG_REQUEST_TIMEOUT_MS).emit(EVENTS.MANAGER.GET_CONFIG, (error, signedIn?: boolean) => {
        if (!active || signedIn === false) return
        if (error) {
          requestConfig()
        } else {
          // The acknowledgement confirms the session before CONFIG is built.
          retry = setTimeout(requestConfig, CONFIG_REQUEST_TIMEOUT_MS)
        }
      })
    }

    requestConfig()
    return () => {
      active = false
      clearTimeout(retry)
    }
  }, [isConnected, socket, config])

  return { config, isConnected }
}
