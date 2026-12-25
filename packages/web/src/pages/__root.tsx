import { EVENTS } from "@razzoozle/common/constants"
import ErrorBoundary from "@razzoozle/web/components/ErrorBoundary"
import ErrorPage from "@razzoozle/web/components/ErrorPage"
import CreamBackdrop from "@razzoozle/web/components/CreamBackdrop"
import NotFound from "@razzoozle/web/components/NotFound"
import {
  SocketProvider,
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { applyTheme, fetchTheme } from "@razzoozle/web/features/theme/apply"
import { sanitizeAnimatedCss } from "@razzoozle/web/features/theme/sanitizeAnimatedCss"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import { loadRouteTranslations } from "@razzoozle/web/i18n"
import {
  createRootRoute,
  Outlet,
  useRouterState,
} from "@tanstack/react-router"
import { useEffect } from "react"

type BackdropSlot = "auth" | "managerGame" | "playerGame"

const slotFromPath = (pathname: string): BackdropSlot => {
  if (pathname.startsWith("/party")) return "playerGame"
  if (pathname.startsWith("/manager") || pathname.startsWith("/display"))
    return "managerGame"
  return "auth"
}

// Presenter surfaces (beamer/TV): the projected game stage at /party/manager
// and the kiosk /display routes. These get the star-brand backdrop in its
// calmer "stage" dosage; the admin console (/manager/*) keeps the academy
// default — it is a working surface, not a brand stage.
const isStagePath = (pathname: string) =>
  pathname.startsWith("/party/manager") || pathname.startsWith("/display")

// Join (/), the player handset (/party/$id), and solo. These must not paint
// the academy blobs while the theme file is still missing.
const isLightPlayPath = (pathname: string) => {
  if (pathname === "/") return true
  if (pathname.startsWith("/party/manager")) return false
  if (pathname.startsWith("/party/")) return true
  return /^\/quizz\/[^/]+\/solo(?:\/|$)/.test(pathname)
}

const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches

export const ThemedBackdrop = () => {
  const { theme } = useThemeStore()
  const pathname = useRouterState({ select: (s) => s.location.pathname })

  // Academy blobs are blur(64px) plus will-change. Reduced motion skips that
  // layer entirely. Join, player, and solo also skip it until a theme exists;
  // the body cream field is the light background. The theme store already
  // seeds a default, so the unloaded branch is the fallback only.
  if (prefersReducedMotion() || (!theme && isLightPlayPath(pathname))) return null
  if (!theme) return <CreamBackdrop />

  const slot = slotFromPath(pathname)
  const cfg = theme.backgrounds?.animated?.[slot]
  if (cfg?.type === "none") return null

  const safeCss = sanitizeAnimatedCss(theme.backgrounds?.animatedCss)

  const stage = isStagePath(pathname)
  // The admin console (/manager/* outside the presenter stage) is a working
  // surface, not a brand stage — it keeps the academy default. Every other
  // slot (auth, both party slots, the display kiosk) gets the star-brand
  // motif.
  const consoleWorkingSurface = slot === "managerGame" && !stage
  const motif = consoleWorkingSurface ? "academy" : "brand"
  // Player phone slot (/party/$gameId, not the presenter stage) gets its own
  // sparse "phone" dosage — small screen, game content must dominate.
  const brandDensity = stage ? "stage" : slot === "playerGame" ? "phone" : "full"

  return (
    <>
      <CreamBackdrop
        motif={motif}
        brandDensity={brandDensity}
        speed={cfg?.speed}
        intensity={cfg?.intensity}
        iconCount={cfg?.iconCount}
      />
      {safeCss && <style>{safeCss}</style>}
    </>
  )
}

const GameLayout = () => {
  const { isConnected, connect } = useSocket()
  const { setTheme } = useThemeStore()

  useEffect(() => {
    if (!isConnected) {
      connect()
    }
  }, [connect, isConnected])

  // Load + apply the persisted theme on first render.
  useEffect(() => {
    fetchTheme().then((theme) => {
      setTheme(theme)
      applyTheme(theme)
    })
  }, [setTheme])

  // Live-update when a manager saves a new theme.
  useEvent(EVENTS.MANAGER.THEME, (theme) => {
    setTheme(theme)
    applyTheme(theme)
  })

  return (
    <>
      {/* Skip link — first focusable element so keyboard users can jump past
          the persistent chrome straight to the page content (#main below). */}
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-[var(--color-primary)] px-4 py-2 font-semibold text-white focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:outline-2 focus:outline-offset-2 focus:outline-white"
      >
        Zum Inhalt springen
      </a>
      <main id="main" className="antialiased">
        <ThemedBackdrop />
        <Outlet />
      </main>
    </>
  )
}

export const Route = createRootRoute({
  beforeLoad: ({ location }) => loadRouteTranslations(location.pathname),
  component: () => (
    <SocketProvider>
      {/* Top-level safety net for non-router render errors. The router's own
          errorComponent (below) handles route render failures; this catches
          anything that slips past it so the user never sees a white screen. */}
      <ErrorBoundary>
        <GameLayout />
      </ErrorBoundary>
    </SocketProvider>
  ),
  errorComponent: ({ error }) => (
    <div className="antialiased">
      <ErrorPage error={error} />
    </div>
  ),
  notFoundComponent: () => (
    <div className="antialiased">
      <NotFound />
    </div>
  ),
})
