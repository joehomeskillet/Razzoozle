import {
  DISPLAY_TOKEN_STORAGE_KEY,
  EVENTS,
} from "@razzoozle/common/constants"
import { getCustomAppTitle } from "@razzoozle/common/types/theme"
import Loader from "@razzoozle/web/components/Loader"
import { Brand } from "@razzoozle/web/components/Background"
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
import { useEffect, useState } from "react"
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

const DisplayRegisterPage = () => {
  const navigate = useNavigate()
  const { socket, isConnected } = useSocket()
  const { t } = useTranslation()
  const { theme } = useThemeStore()
  const { appTitle } = theme
  const [pairingCode, setPairingCode] = useState<string | null>(null)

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

  // Register as a display as soon as the socket is connected. The server replies
  // with a pairing code. Re-runs on reconnect so a flaky network re-registers.
  // A screen that waits longer gets a new code in time. It checks the age, because
  // a sleeping screen runs no timers.
  useEffect(() => {
    if (!isConnected) {
      return
    }

    let registeredAt = 0
    const refresh = () => {
      if (Date.now() - registeredAt >= CODE_REFRESH_MS) {
        registeredAt = Date.now()
        socket.emit(EVENTS.DISPLAY.REGISTER, { name: displayName })
      }
    }

    refresh()
    const id = setInterval(refresh, CODE_CHECK_MS)
    document.addEventListener("visibilitychange", refresh)

    return () => {
      clearInterval(id)
      document.removeEventListener("visibilitychange", refresh)
    }
  }, [socket, isConnected, displayName])

  // Some server builds hand the pairing code back synchronously in the ack of
  // the very first connect rather than waiting for `isConnected` to flip, so we
  // also (re)register on the raw connect event.
  useEvent("connect", () => {
    socket.emit(EVENTS.DISPLAY.REGISTER, { name: displayName })
  })

  // The server assigns this display a short pairing code to show on the beamer.
  useEvent(EVENTS.DISPLAY.REGISTERED, ({ code }) => {
    if (code) {
      setPairingCode(code)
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

  const joinUrl = `${window.location.origin}/manager`

  return (
    <div className="flex h-full w-full flex-col items-center gap-[3vh] px-[5vw] py-[2vh] text-center">
      <header className="relative min-h-11 w-full shrink-0 px-[max(3.5rem,7vh)]">
        <h1 id="display-pairing-title" className="mx-auto flex w-full max-w-md items-center justify-center text-[6vh] leading-tight font-extrabold tracking-tight max-sm:text-[min(6vh,9vw)] *:overflow-visible *:whitespace-normal *:wrap-anywhere [&>.brand-word]:h-20 [&>.brand-word]:max-h-[12vh] [&>img]:max-h-[12vh]">
          <Brand theme={theme} />
        </h1>
        <button
          type="button"
          onClick={toggleFullscreen}
          title={t("display:fullscreen", { defaultValue: "Vollbild" })}
          aria-label={t("display:fullscreen", { defaultValue: "Vollbild" })}
          className="absolute top-0 right-0 flex min-h-11 min-w-11 items-center justify-center rounded-md bg-surface-2 p-[1.4vh] text-field-ink ring-1 ring-hairline transition-colors duration-150 hover:bg-surface-3 supports-[color:color-mix(in_oklab,black,white)]:bg-field-ink/5 supports-[color:color-mix(in_oklab,black,white)]:hover:bg-field-ink/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-field-ink"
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
        <div className="my-auto flex w-full shrink-0 flex-col items-center gap-[3vh] p-2">
          {pairingCode ? (
            <>
              <p className="text-[2.6vh] font-medium text-[color:var(--color-field-ink)]/70">
                {t("display:enterCode", {
                  defaultValue: "Enter this code in the Razzoozle admin on your phone",
                })}
              </p>

              <div className="rounded-[var(--radius-theme)] bg-surface px-[6vw] py-[4vh] shadow-[var(--shadow-flat)]">
                {/* Six of the widest letters must fit the width of the screen. */}
                <span className="font-display text-[min(14vh,10vw)] leading-none font-black tracking-[0.15em] text-field-ink tabular-nums slashed-zero">
                  {pairingCode}
                </span>
              </div>

              <div className="mt-[1vh] flex flex-col items-center gap-[1.5vh]">
                <div className="w-[24vh] max-w-full rounded-2xl bg-white p-[1.4vh]">
                  <QRCode size={320} value={joinUrl} />
                </div>
                <p className="text-[1.8vh] font-semibold break-all text-[color:var(--color-field-ink)]/60">
                  {joinUrl}
                </p>
              </div>
            </>
          ) : (
            <div className="flex flex-col items-center gap-[3vh]">
              <Loader className="h-[12vh]" />
              <p className="text-[3vh] font-bold text-[color:var(--color-field-ink)]/80">
                {isConnected
                  ? t("display:registering", {
                      defaultValue: "Preparing display…",
                    })
                  : t("common:connecting")}
              </p>
            </div>
          )}
        </div>
      </div>

      <p className="flex shrink-0 items-center gap-[1.2vh] text-[2vh] font-semibold text-[color:var(--color-field-ink)]/60">
        <span className="relative flex h-[1.6vh] w-[1.6vh]">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-ink-faint supports-[color:color-mix(in_oklab,black,white)]:bg-[color:var(--color-field-ink)]/40" />
          <span className="relative inline-flex h-[1.6vh] w-[1.6vh] rounded-full bg-ink-faint supports-[color:color-mix(in_oklab,black,white)]:bg-[color:var(--color-field-ink)]/40" />
        </span>
        {t("display:waitingForManager", {
          defaultValue: "Waiting for manager to pair…",
        })}
      </p>
    </div>
  )
}

export const Route = createFileRoute("/display/")({
  component: DisplayRegisterPage,
})
