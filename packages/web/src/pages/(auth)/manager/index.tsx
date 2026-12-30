import { EVENTS } from "@razzoozle/common/constants"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import ManagerPassword from "@razzoozle/web/features/manager/components/ManagerPassword"
import { validateConsoleSearch } from "@razzoozle/web/pages/manager/-configSearch"
import { createFileRoute, defaultParseSearch, useNavigate } from "@tanstack/react-router"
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
    // (forwarded as `?redirect=`). Only honor a config address, a running game,
    // or a specific quiz in the editor; anything else falls back to the bare
    // dashboard, which resolves the default tab.
    const [, page, segment, query = ""] = redirect?.match(
      /^\/(manager\/config|party\/manager|manager\/quizz)(?:\/([^/?#]+))?\/?(\?[^#]*)?(?:#.*)?$/,
    ) ?? []
    let id: string | undefined
    try {
      id = segment && decodeURIComponent(segment)
    } catch {
      // A malformed return path falls back to the default tab.
    }
    const safeId = id && id !== "." && id !== ".." && !id.includes("/") && !id.includes("\\") ? id : undefined
    if (page === "party/manager" && safeId) {
      navigate({
        to: "/party/manager/$gameId",
        params: { gameId: safeId },
        replace: true,
      })
    } else if (page === "manager/quizz" && safeId) {
      navigate({
        to: "/manager/quizz/$quizzId",
        params: { quizzId: safeId },
        replace: true,
      })
    } else if (page === "manager/config" && (!segment || safeId)) {
      // A session recovery must never replay an automatic game start.
      const search = validateConsoleSearch(defaultParseSearch(query))
      delete search.again
      if (safeId) {
        navigate({ to: "/manager/config/$tab", params: { tab: safeId }, search, replace: true })
      } else {
        navigate({ to: "/manager/config", search: () => search, replace: true })
      }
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
