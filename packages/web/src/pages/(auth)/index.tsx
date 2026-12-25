import Room from "@razzoozle/web/features/game/components/join/Room"
import Username from "@razzoozle/web/features/game/components/join/Username"
import { useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { createFileRoute } from "@tanstack/react-router"
import { useEffect } from "react"

const PlayerAuthPage = () => {
  const { isConnected, connect } = useSocket()
  const { player } = usePlayerStore()

  useEffect(() => {
    if (!isConnected) {
      connect()
    }
  }, [connect, isConnected])

  if (player) {
    return <Username />
  }

  return <Room />
}

export const Route = createFileRoute("/(auth)/")({
  component: PlayerAuthPage,
})
