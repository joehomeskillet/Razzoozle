import {
  DISPLAY_TOKEN_STORAGE_KEY,
  EVENTS,
} from "@razzoozle/common/constants"
import { getCustomAppTitle } from "@razzoozle/common/types/theme"
import Loader from "@razzoozle/web/components/Loader"
import { Brand } from "@razzoozle/web/components/Background"
import { setHideConnectionLoading } from "@razzoozle/web/components/Toaster"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { useQuestionStore } from "@razzoozle/web/features/game/stores/question"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { Maximize } from "lucide-react"
import QRCode from "@razzoozle/web/components/QRCode"
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

// Display registration ("pairing") page.
//
// A Raspberry Pi kiosk boots straight to `/display`. This page registers the
// display over socket.io, shows a short pairing code on the big screen, and
// waits for the manager (driving from their phone) to enter that code in the
// admin. When the server pairs the display to a live game it pushes
// DISPLAY.PAIR_SUCCESS with the gameId; we then hand off to `/display/play`,
// which renders the game fullscreen.

// The server drops a pairing code after 10 minutes (CODE_TTL_MS in display.rs).
const CODE_REFRESH_MS = 9 * 60_000
const CODE_CHECK_MS = 30_000

// A line on the ground: 26 px at 1366x768, and no less than 2.2 % of the height on an upright screen.
const LINE = "text-[length:max(2.2vh,var(--text-stage-label))]"

const DisplayRegisterPage = () => {
  const navigate = useNavigate()
  const { socket, isConnected } = useSocket()
  const { t } = useTranslation()
  const { theme } = useThemeStore()
  const { appTitle } = theme
  const [registration, setRegistration] = useState<{ code: string; kept?: boolean } | null>(null)
  const registeredAt = useRef<number | null>(null)

  // Offline the page says so in its middle. The notice would say it again on top of the logo.
  useLayoutEffect(() => {
    setHideConnectionLoading(!isConnected)
    return () => setHideConnectionLoading(false)
  }, [isConnected])

  // Manual fullscreen for the beamer: the auto-request below is blocked without
  // a user gesture in a normal browser, so the operator needs a button to click.
  const toggleFullscreen = () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen?.()
    } else {
      void document.documentElement.requestFullscreen?.().catch(() => {
        /* ignore */
      })
    }
  }

  // Best-effort fullscreen. Chromium `--kiosk` already boots fullscreen, so a
  // rejected promise here (no user gesture) is harmless.
  useEffect(() => {
    document.documentElement.requestFullscreen?.().catch(() => {
      /* Fullscreen needs a gesture in non-kiosk browsers; ignore */
    })
  }, [])

  // Label this display for the manager status card.
  const displayName =
    getCustomAppTitle(appTitle) ??
    t("display:defaultName", { defaultValue: "Beamer" })

  const refresh = useCallback(() => {
    if (!socket.connected) return
    const now = Date.now()
    if (registeredAt.current !== null && now - registeredAt.current < CODE_REFRESH_MS) return
    registeredAt.current = now
    const displayToken = window.sessionStorage.getItem(DISPLAY_TOKEN_STORAGE_KEY)
    socket.emit(EVENTS.DISPLAY.REGISTER, {
      name: displayName,
      ...(displayToken ? { displayToken } : {}),
    })
  }, [socket, displayName])

  useEvent("connect", refresh)
  useEvent("disconnect", () => {
    registeredAt.current = null
    setRegistration(null)
  })

  // The server assigns this display a short pairing code to show on the beamer.
  useEvent(EVENTS.DISPLAY.REGISTERED, (registered) => {
    if (socket.connected && registered.code) {
      setRegistration(registered)
    }
  })

  // Manager paired us to a game from their phone → render the game fullscreen.
  useEvent(EVENTS.DISPLAY.PAIR_SUCCESS, ({ gameId, displayToken }) => {
    if (!gameId) {
      return
    }

    // The game view returns with it after an outage or a reload.
    if (displayToken) {
      window.sessionStorage.setItem(DISPLAY_TOKEN_STORAGE_KEY, displayToken)
    }

    // The stage replays the new snapshot after navigation. Discard any state
    // left behind by the previous stage in this browser tab.
    useManagerStore.setState({
      gameId,
      inviteCode: null,
      status: null,
      players: [],
      totalPlayers: null,
      experienceTransition: null,
      terminalView: null,
    })
    useQuestionStore.setState({ questionStates: null })

    navigate({
      to: "/display/play",
      search: { gameId },
    })
  })

  // REGISTER may pair immediately, so subscribe to PAIR_SUCCESS before sending it.
  useEffect(() => {
    if (!isConnected) return
    refresh()
    const id = setInterval(refresh, CODE_CHECK_MS)
    document.addEventListener("visibilitychange", refresh)
    return () => {
      clearInterval(id)
      document.removeEventListener("visibilitychange", refresh)
    }
  }, [isConnected, refresh])

  const joinUrl = `${window.location.origin}/manager`
  const showsCode = isConnected && registration !== null
  const kept = showsCode && registration?.kept === true

  return (
    <div className="flex h-full w-full flex-col items-center gap-[3vh] px-[5vw] py-[2vh] text-center text-scene-fg">
      <header className="relative min-h-11 w-full shrink-0 px-[max(3.5rem,7vh)]">
        <h1 id="display-pairing-title" className="mx-auto flex w-full max-w-md items-center justify-center text-[6vh] leading-tight font-extrabold tracking-tight max-sm:text-[min(6vh,9vw)] *:overflow-visible *:whitespace-normal *:wrap-anywhere [&>.brand-word]:h-20 [&>.brand-word]:max-h-[12vh] [&>img]:max-h-[12vh]">
          <Brand theme={theme} />
        </h1>
        <button
          type="button"
          onClick={toggleFullscreen}
          title={t("display:fullscreen", { defaultValue: "Vollbild" })}
          aria-label={t("display:fullscreen", { defaultValue: "Vollbild" })}
          className="absolute top-0 right-0 flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-hairline bg-surface p-[1.4vh] text-field-ink transition-colors hover:bg-field-cream focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-field-ink"
        >
          <Maximize className="h-[3vh] w-[3vh]" />
        </button>
      </header>

      <div
        role="region"
        aria-labelledby="display-pairing-title"
        tabIndex={0}
        className="console-scroll flex min-h-0 w-full flex-1 flex-col overflow-y-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-field-ink"
      >
        <div className="my-auto flex w-full shrink-0 flex-col items-center p-2">
          {/* Always in the page and empty beside a code: a region that comes together with its
              text is not read out. */}
          <div role="status" className="flex flex-col items-center gap-[3vh]">
            {!showsCode && (
              <>
                {/* The loader is a live region of its own. */}
                <span aria-hidden="true"><Loader className="h-[12vh]" /></span>
                <p className="text-stage-value font-bold">
                  {isConnected
                    ? t("display:registering", {
                        defaultValue: "Preparing display…",
                      })
                    : t("common:connecting")}
                </p>
              </>
            )}
          </div>
          {showsCode && (
            <div className="flex w-full flex-col items-center gap-[3vh]">
              <p className={`${LINE} font-medium`}>
                {kept
                  ? t("display:kept")
                  : t("display:enterCode", {
                      defaultValue: "Enter this code in the Razzoozle admin on your phone",
                    })}
              </p>

              <div className="rounded-theme border border-hairline bg-surface px-[6vw] py-[4vh] shadow-flat">
                {/* Six of the widest letters must fit the width of the screen.
                    The margin takes back the letter spacing after the last one. */}
                <span className="-mr-[0.15em] font-display text-[min(14vh,10vw)] leading-none font-extrabold tracking-[0.15em] text-field-ink tabular-nums slashed-zero">
                  {registration.code}
                </span>
              </div>

              <div className="mt-[1vh] flex flex-col items-center gap-[1.5vh]">
                <div className="w-[24vh] max-w-full rounded-theme border border-hairline bg-surface p-[1.4vh] shadow-flat">
                  <QRCode size={320} value={joinUrl} />
                </div>
                <p className={`${LINE} font-semibold wrap-anywhere`}>
                  {joinUrl}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {!kept && (
        <p className={`flex shrink-0 items-center gap-[1.2vh] ${LINE} font-semibold`}>
          <span className="relative flex h-[1.6vh] w-[1.6vh]">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-ink-faint supports-[color:color-mix(in_oklab,black,white)]:bg-field-ink/40" />
            <span className="relative inline-flex h-[1.6vh] w-[1.6vh] rounded-full bg-ink-faint supports-[color:color-mix(in_oklab,black,white)]:bg-field-ink/40" />
          </span>
          {t("display:waitingForManager", {
            defaultValue: "Waiting for manager to pair…",
          })}
        </p>
      )}
    </div>
  )
}

export const Route = createFileRoute("/display/")({
  component: DisplayRegisterPage,
})
