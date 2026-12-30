import Room from "@razzoozle/web/features/game/components/join/Room"
import Username from "@razzoozle/web/features/game/components/join/Username"
import { useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { prefetchGameTranslations } from "@razzoozle/web/i18n"
import { createFileRoute } from "@tanstack/react-router"
import { useEffect } from "react"

/**
 * Puts the files of the play route, which the build lists in index.html, into
 * the browser's cache. Unlike a failed import, a failed request has no effect on
 * the import that opens the game. iOS does not support <link rel="prefetch">.
 */
const prefetchGame = () => {
  const files = document.getElementById("game-files")?.textContent
  if (!files) return
  for (const file of JSON.parse(files) as string[]) {
    void fetch(file, { priority: "low" })
      .then((response) => response.blob())
      .catch(() => {})
  }
}

const PlayerAuthPage = () => {
  const { isConnected, connect } = useSocket()
  const { player, gameId } = usePlayerStore()

  useEffect(() => {
    if (!isConnected) {
      connect()
    }
  }, [connect, isConnected])

  useEffect(() => {
    if (!player || !gameId) return

    prefetchGameTranslations()
    // The room accepted the PIN. Use the name step to fetch the play route.
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(prefetchGame, { timeout: 1000 })
      return () => window.cancelIdleCallback(id)
    }
    // iOS 16.0 has no requestIdleCallback.
    const timer = setTimeout(prefetchGame, 150)
    return () => clearTimeout(timer)
  }, [gameId, player])

  if (player) {
    return <Username />
  }

  return <Room />
}

export const Route = createFileRoute("/(auth)/")({
  component: PlayerAuthPage,
})
