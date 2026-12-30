import { EVENTS } from "@razzoozle/common/constants"
import ErrorBoundary from "@razzoozle/web/components/ErrorBoundary"
import ErrorPage from "@razzoozle/web/components/ErrorPage"
import { Landscape } from "@razzoozle/web/components/Landscape"
import { useLandscapeHeight } from "@razzoozle/web/components/landscapeFit"
import Loader from "@razzoozle/web/components/Loader"
import NotFound from "@razzoozle/web/components/NotFound"
import {
  SocketProvider,
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { applyTheme, fetchTheme, registerScene, type Surface } from "@razzoozle/web/features/theme/apply"
import { receiveTheme } from "@razzoozle/web/features/theme/receiveTheme"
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
import { Fragment, type ReactNode, useEffect, useLayoutEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import "@razzoozle/web/features/theme/motion.css"

// The projected game stage at /party/manager and the kiosk routes /display and /satellite
// are "stage". Join (/), sign-in (/manager), player handset and solo runs are "phone". All
// other pages are working surfaces.
const surfaceFromPath = (pathname: string): Surface => {
  const match = /^\/(?:(party\/manager|display|satellite)|party\/|quizz\/[^/]+\/(?:solo|practice|assignment)(?:\/|$)|manager\/?$|$)/.exec(pathname)
  return match ? (match[1] ? "stage" : "phone") : "console"
}

/** Holds the place at the bottom of the screen. The footers of a phone stay below it. */
const LandscapeSlot = ({ height, bottom, children }: { height: number; bottom: string; children: ReactNode }) => {
  useLayoutEffect(() => {
    const { style } = document.documentElement
    style.setProperty("--landscape-h", `${height}px`)
    return () => style.setProperty("--landscape-h", "0px")
  }, [height])

  return <div className={`landscape pointer-events-none fixed inset-x-0 -z-10 ${bottom}`} style={{ height }}>{children}</div>
}

export const ThemedBackdrop = () => {
  const { theme, loaded, globalTheme } = useThemeStore()
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const surface = surfaceFromPath(pathname)
  const height = useLandscapeHeight(surface)
  const [showFallback, setShowFallback] = useState(false)

  useEffect(() => {
    if (loaded) return
    const timer = setTimeout(() => setShowFallback(true), 4000)
    return () => clearTimeout(timer)
  }, [loaded])

  const phone = surface === "phone"
  // The assignment page does not keep its place free yet (--landscape-h).
  const shown = height > 0 && !pathname.includes("/assignment/") &&
    theme.backgrounds?.animated?.[phone ? "playerGame" : "managerGame"]?.type !== "none"
  // A phone shows the picture once the theme has arrived or four seconds have passed: the
  // theme can switch it off. Its place is free from the start, so the page does not jump.
  const waiting = phone && !loaded && !globalTheme && !showFallback
  // Own CSS never reaches the PIN and the sign-in: a mistake there would lock everyone out.
  const isEntry = phone && (pathname === "/" || pathname.startsWith("/manager"))
  const safeCss = isEntry ? "" : sanitizeAnimatedCss(theme.backgrounds?.animatedCss)
  const bottom = isEntry ? "bottom-17.5 sm:bottom-19" : "bottom-[var(--landscape-bottom,0px)]"

  return (
    <>
      {shown && (
        <LandscapeSlot height={height} bottom={bottom}>
          {!waiting && <Landscape surface={phone && window.innerWidth < window.innerHeight ? "phone" : "stage"} />}
        </LandscapeSlot>
      )}
      {safeCss && <style>{safeCss}</style>}
    </>
  )
}

const GameLayout = () => {
  const { isConnected, connect } = useSocket()
  const { loaded, globalTheme, theme } = useThemeStore()
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const surface = surfaceFromPath(pathname)
  const motion = surface === "console" ? "normal" : theme.motionMode ?? "normal"
  // The outlet may already own a scene when the root's layout effect runs.
  useLayoutEffect(() => registerScene([/^\/(?:manager\/?)?$/.test(pathname) ? "start" : "work", surface], 0), [pathname, surface])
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
  useEvent(EVENTS.MANAGER.THEME, (value) => void receiveTheme(value))

  return (
    <MotionConfig
      reducedMotion={motion === "normal" ? "user" : "always"}
      transition={motion === "off" ? { duration: 0 } : undefined}
    >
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
        className="button-primary sr-only z-50 rounded-md bg-brand-primary px-4 py-2 font-semibold text-primary-contrast-text focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:inline-flex focus:min-h-11 focus:items-center focus:px-4 focus:outline-2 focus:outline-offset-2 focus:outline-scene-fg"
      >
        {t("common:skipToContent")}
      </a>
      <main id="main" className="antialiased">
        <ThemedBackdrop />
        {waitingForTheme ? <Loader className="mx-auto my-8 size-10 text-ink-subtle" /> : <Outlet />}
      </main>
    </MotionConfig>
  )
}

const Root = () => {
  // The frames of «Ansehen» share the client ID of the editor around them, a connection of their
  // own would push that one out. Without the provider connect() does nothing.
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const Connection = /^\/(?:display|party)\/editor\/?$/.test(pathname) ? Fragment : SocketProvider
  return (
    <Connection>
      {/* Top-level safety net for non-router render errors. The router's own
          errorComponent (below) handles route render failures; this catches
          anything that slips past it so the user never sees a white screen. */}
      <ErrorBoundary>
        <GameLayout />
      </ErrorBoundary>
    </Connection>
  )
}

export const Route = createRootRoute({
  beforeLoad: ({ location, abortController }) => loadRouteTranslations(location.pathname, abortController.signal),
  component: Root,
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
