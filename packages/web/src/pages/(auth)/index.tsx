import Room from "@razzoozle/web/features/game/components/join/Room"
import Username from "@razzoozle/web/features/game/components/join/Username"
import { useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { createFileRoute } from "@tanstack/react-router"
import { useEffect } from "react"
import { useTranslation } from "react-i18next"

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
  const { t } = useTranslation()

  useEffect(() => {
    if (!isConnected) {
      connect()
    }
  }, [connect, isConnected])

  useEffect(() => {
    if (!player || !gameId) return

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

  return (
    <>
      {/* Landing page heading. The Background only renders a visible <h1> when a
          themed appTitle is set (logo/default branches use an <img>), so this
          sr-only <h1> guarantees the entry page always exposes a top-level
          heading to assistive tech / outline parsing. */}
      <Room />
      {/* Full navigation to the trophies page (route.gen.ts auto-regens on build) */}
      <a
        href="/trophies"
        className="text-primary-readable focus-visible:ring-primary/40 mt-3 flex min-h-11 items-center justify-center text-sm font-semibold underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:outline-none"
      >
        🏆 {t("game:achievements.gallery.title", "Trophäen")}
      </a>
    </>
  )
}

export const Route = createFileRoute("/(auth)/")({
  component: PlayerAuthPage,
})
