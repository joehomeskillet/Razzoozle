import Room from "@razzoozle/web/features/game/components/join/Room"
import Username from "@razzoozle/web/features/game/components/join/Username"
import { useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { createFileRoute, useRouter } from "@tanstack/react-router"
import { useEffect } from "react"
import { useTranslation } from "react-i18next"

const PlayerAuthPage = () => {
  const { isConnected, connect } = useSocket()
  const { player, gameId } = usePlayerStore()
  const router = useRouter()
  const { t } = useTranslation()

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
      // A speculative preload must never block the name form. If it fails, the
      // route reloads the page once the player opens it (see ErrorBoundary).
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
        className="text-primary focus-visible:ring-primary/40 mt-3 block text-center text-sm font-semibold underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:outline-none"
      >
        🏆 {t("game:achievements.gallery.title", "Trophäen")}
      </a>
    </>
  )
}

export const Route = createFileRoute("/(auth)/")({
  component: PlayerAuthPage,
})
