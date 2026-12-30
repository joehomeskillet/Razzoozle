import { EVENTS } from "@razzoozle/common/constants"
import ErrorBoundary from "@razzoozle/web/components/ErrorBoundary"
import ErrorPage from "@razzoozle/web/components/ErrorPage"
import CreamBackdrop from "@razzoozle/web/components/CreamBackdrop"
import Loader from "@razzoozle/web/components/Loader"
import NotFound from "@razzoozle/web/components/NotFound"
import {
  SocketProvider,
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { applyTheme, fetchTheme } from "@razzoozle/web/features/theme/apply"
import { sanitizeAnimatedCss } from "@razzoozle/web/features/theme/sanitizeAnimatedCss"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import { usePlayTheme } from "@razzoozle/web/features/theme/usePlayTheme"
import { loadRouteTranslations } from "@razzoozle/web/i18n"
import {
  createRootRoute,
  Outlet,
  useRouterState,
} from "@tanstack/react-router"
import { MotionConfig } from "motion/react"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"

type BackdropSlot = "auth" | "managerGame" | "playerGame"

const slotFromPath = (pathname: string): BackdropSlot => {
  if (/^\/(?:party\/)?manager|^\/(?:display|satellite)/.test(pathname)) return "managerGame"
  if (pathname.startsWith("/party")) return "playerGame"
  return "auth"
}

// Presenter surfaces (beamer/TV): the projected game stage at /party/manager
// and the kiosk routes /display and /satellite. These get the brand backdrop in its "stage"
// form, the two large eyes; the admin console (/manager/*) keeps the academy
// default — it is a working surface, not a brand stage.
const isStagePath = (pathname: string) =>
  /^\/(?:party\/manager|display|satellite)/.test(pathname)

// Join (/), the player handset (/party/$id), and the solo runs. These stay on
// the plain body field until the theme arrives or four seconds pass.
const isLightPlayPath = (pathname: string) => {
  if (pathname === "/") return true
  if (pathname.startsWith("/party/manager")) return false
  if (pathname.startsWith("/party/")) return true
  return /^\/quizz\/[^/]+\/(?:solo|practice|assignment)(?:\/|$)/.test(pathname)
}

export const ThemedBackdrop = () => {
  const { theme, loaded, globalTheme } = useThemeStore()
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const [showFallback, setShowFallback] = useState(false)

  useEffect(() => {
    if (loaded) return
    const timer = setTimeout(() => setShowFallback(true), 4000)
    return () => clearTimeout(timer)
  }, [loaded])

  if (pathname === "/" || pathname === "/manager" || pathname === "/manager/") return null

  const still = /^\/manager\/(config|quizz|template)(?:\/|$)/.test(pathname)

  if (!loaded && !globalTheme && !showFallback && isLightPlayPath(pathname)) return null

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
        still={still}
        motif={motif}
        brandDensity={brandDensity}
        speed={cfg?.speed}
        intensity={cfg?.intensity}
        iconCount={cfg?.iconCount}
        color={stage ? cfg?.color : undefined}
      />
      {safeCss && <style>{safeCss}</style>}
    </>
  )
}

const GameLayout = () => {
  const { isConnected, connect } = useSocket()
  const { setTheme, loaded, globalTheme } = useThemeStore()
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  usePlayTheme(pathname)
  // Both editors seed their draft on mount and save a complete theme.
  const waitingForTheme = (!loaded || globalTheme) && /^\/manager\/config\/(design|dev)\/?$/.test(pathname)
  const { t } = useTranslation()

  useEffect(() => {
    if (!isConnected) {
      connect()
    }
  }, [connect, isConnected])

  // Load + apply the persisted theme on first render.
  useEffect(() => {
    const controller = new AbortController()
    fetchTheme(controller.signal).then((theme) => {
      if (controller.signal.aborted) return
      // A theme pushed over the socket meanwhile is newer than this answer.
      const initialTheme = useThemeStore.getState().initializeTheme(theme)
      if (initialTheme) applyTheme(initialTheme)
    })
    return () => controller.abort()
  }, [])

  // Live-update when a manager saves a new theme.
  useEvent(EVENTS.MANAGER.THEME, (theme) => {
    setTheme(theme)
    applyTheme(useThemeStore.getState().theme)
  })

  return (
    <>
      {/* Skip link — first focusable element so keyboard users can jump past
          the persistent chrome straight to the page content (#main below). */}
      <a
        href="#main"
        onClick={(event) => {
          const target = document.getElementById("main")
            ?.querySelector<HTMLElement>("[data-skip-target]")
          if (!target) return
          event.preventDefault()
          target.focus()
        }}
        className="button-primary sr-only z-50 rounded-md bg-brand-primary px-4 py-2 font-semibold text-primary-contrast-text focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:inline-flex focus:min-h-11 focus:items-center focus:px-4 focus:outline-2 focus:outline-offset-2 focus:outline-field-ink"
      >
        {t("common:skipToContent")}
      </a>
      <main id="main" className="antialiased">
        <ThemedBackdrop />
        {waitingForTheme ? <Loader className="mx-auto my-8 size-10 text-ink-subtle" /> : <Outlet />}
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
        {/* Reduced motion for every motion element: no move, scale or layout
            animation; opacity still fades. */}
        <MotionConfig reducedMotion="user">
          <GameLayout />
        </MotionConfig>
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
