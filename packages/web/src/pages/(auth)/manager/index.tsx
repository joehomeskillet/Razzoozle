import { EVENTS } from "@razzoozle/common/constants"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import ManagerPassword from "@razzoozle/web/features/manager/components/ManagerPassword"
import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { useEffect, useState } from "react"

const ManagerAuthPage = () => {
  const { setConfig } = useManagerStore()
  const navigate = useNavigate()
  const { redirect } = Route.useSearch()
  const { socket, isConnected, reconnect } = useSocket()
  const [signedOut, setSignedOut] = useState(false)

  useEffect(() => {
    if (!isConnected) {
      return
    }

    socket.emit(EVENTS.MANAGER.GET_CONFIG)
    // `socket` is a stable reference from the socket context for the lifetime of
    // the provider, so re-emitting only on `isConnected` change is correct.
  }, [isConnected, socket])

  // Without a stored token this is a first visit, not a lost session.
  useEvent(EVENTS.MANAGER.UNAUTHORIZED, () => {
    if (useManagerStore.getState().token) {
      setSignedOut(true)
    }
  })

  useEvent(EVENTS.MANAGER.CONFIG, (data) => {
    setConfig(data)
    // Return to the page the manager was on when the session was missing, if any
    // (forwarded as `?redirect=`). Only honor a config tab or a running game;
    // anything else falls back to the bare dashboard, which resolves the default
    // tab.
    const tab = redirect?.match(/^\/manager\/config\/([^/?#]+)/)?.[1]
    const gameId = redirect?.match(/^\/party\/manager\/([^/?#]+)/)?.[1]
    if (gameId) {
      navigate({
        to: "/party/manager/$gameId",
        params: { gameId: decodeURIComponent(gameId) },
        replace: true,
      })
    } else if (tab) {
      navigate({
        to: "/manager/config/$tab",
        params: { tab: decodeURIComponent(tab) },
        replace: true,
      })
    } else {
      navigate({ to: "/manager/config" })
    }
  })

  const handleAuth = () => {
    // The socket connected pre-login as anonymous (no session token in the
    // handshake). Reconnect so auth() re-runs and includes the now-stored
    // sessionToken → the socket authenticates; the isConnected effect above then
    // re-emits GET_CONFIG, whose CONFIG reply drives the redirect to the dashboard.
    reconnect()
  }

  return <ManagerPassword onSubmit={handleAuth} signedOut={signedOut} />
}

export const Route = createFileRoute("/(auth)/manager/")({
  component: ManagerAuthPage,
})
