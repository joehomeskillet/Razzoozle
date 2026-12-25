import Room from "@razzoozle/web/features/game/components/join/Room"
import Username from "@razzoozle/web/features/game/components/join/Username"
import { useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { createFileRoute, useRouter } from "@tanstack/react-router"
import { useEffect } from "react"

const PlayerAuthPage = () => {
  const { isConnected, connect } = useSocket()
  const { player, gameId } = usePlayerStore()
  const router = useRouter()

  useEffect(() => {
    if (!isConnected) {
      connect()
    }
  }, [connect, isConnected])

  useEffect(() => {
    if (!player || !gameId) return

    // The room accepted the PIN. Use the name step to warm the play route,
    // which loads all question renderers before any timed round can render.
    const preload = () => {
      // A speculative preload must never block the name form.
      void router.preloadRoute({ to: "/party/$gameId", params: { gameId } }).catch(() => {})
    }
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(preload, { timeout: 1000 })
      return () => window.cancelIdleCallback(id)
    }
    // iOS 16.0 has no requestIdleCallback.
    const timer = setTimeout(preload, 150)
    return () => clearTimeout(timer)
  }, [gameId, player, router])

  if (player) {
    return <Username />
  }

  return <Room />
}

export const Route = createFileRoute("/(auth)/")({
  component: PlayerAuthPage,
})
