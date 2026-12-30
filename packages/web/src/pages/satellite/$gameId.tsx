import {
  DISPLAY_HEARTBEAT_INTERVAL_MS,
  EVENTS,
} from "@razzoozle/common/constants"
import { STATUS } from "@razzoozle/common/types/game/status"
import { getCustomAppTitle } from "@razzoozle/common/types/theme"
import ErrorBoundary from "@razzoozle/web/components/ErrorBoundary"
import Loader from "@razzoozle/web/components/Loader"
import { ExperienceDisplay } from "@razzoozle/web/features/game/components/display/ExperienceDisplay"
import { ExperiencePauseNotice } from "@razzoozle/web/features/game/components/display/ExperiencePauseNotice"
import GameWrapper from "@razzoozle/web/features/game/components/GameWrapper"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { useDisplayTypeScale } from "@razzoozle/web/features/game/hooks/useDisplayTypeScale"
import { useManagerGameSession } from "@razzoozle/web/features/game/hooks/useManagerGameSession"
import { useSoundStore } from "@razzoozle/web/features/game/stores/sound"
import { sceneFromExperience, sceneFromStatus, useScene } from "@razzoozle/web/features/theme/scene"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import { createFileRoute, useNavigate, useParams } from "@tanstack/react-router"
import { useEffect, useLayoutEffect, useState } from "react"
import { useTranslation } from "react-i18next"

// The satellite is a display-only "kiosk" client: a Raspberry Pi wired to a
// beamer/TV renders this route fullscreen, while the real manager drives the
// game from their phone. Auth is NOT enforced at the route level (this route is
// intentionally outside the (auth) layout). It never uses a manager session:
//
// 1. `#pin=<game PIN>` — the host's "Satellit" button opens this link. The page
//    pairs itself as a display (DISPLAY.PIN_JOIN), again on every reconnect.
// 2. A configured satelliteToken (kiosk URL or VITE_SATELLITE_TOKEN), sent in
//    the socket handshake by socket-context.tsx.
//
// Without a valid credential the page falls back to `/display`, which shows a
// fresh pairing code.

// The PIN stays in the fragment (never sent to the server) so a reload pairs again.
const readPin = (): string | null =>
  typeof window === "undefined"
    ? null
    : new URLSearchParams(window.location.hash.slice(1)).get("pin")

function SatelliteManagerPage() {
  const { gameId: gameIdParam } = useParams({ from: "/satellite/$gameId" })
  const navigate = useNavigate()
  const { socket } = useSocket()
  const { t } = useTranslation()
  const appTitle = useThemeStore((s) => s.theme.appTitle)
  const [pin] = useState(readPin)
  const [pairedGameId, setPairedGameId] = useState<string | null>(null)
  const setDisplayMuted = useSoundStore((s) => s.setDisplayMuted)
  useDisplayTypeScale()

  // Drive the TV into fullscreen on the Pi's kiosk browser. Best-effort: some
  // browsers require a user gesture, but Chromium kiosk mode (--kiosk) already
  // boots fullscreen, so a rejected promise here is harmless.
  useEffect(() => {
    document.documentElement.requestFullscreen?.().catch(() => {
      /* Fullscreen not permitted without a gesture; kiosk flag covers this */
    })
  }, [])

  const joinByPin = () => {
    if (pin) {
      // The PIN may have moved to another game while the screen was offline.
      setPairedGameId(null)
      socket.emit(EVENTS.DISPLAY.PIN_JOIN, { pin, gameId: gameIdParam })
    }
  }

  // Already connected on mount: `connect` will not fire again.
  useEffect(() => {
    if (pin && socket.connected) {
      socket.emit(EVENTS.DISPLAY.PIN_JOIN, { pin, gameId: gameIdParam })
    }
  }, [pin, socket, gameIdParam])

  useEvent(EVENTS.DISPLAY.PAIR_SUCCESS, ({ gameId }) => {
    // The PIN of an old link may belong to another game by now. Load /display
    // afresh: a new socket is the only way out of that game's rooms.
    if (pin && gameId !== gameIdParam) {
      window.location.replace("/display")

      return
    }

    setPairedGameId(gameId)
  })

  // Heartbeat: keeps this screen listed as online for the host.
  useEffect(() => {
    if (!pairedGameId) {
      return
    }

    const name =
      getCustomAppTitle(appTitle) ?? t("display:defaultName", { defaultValue: "Beamer" })
    const ping = () => {
      socket.emit(EVENTS.DISPLAY.PING, { gameId: pairedGameId, name })
    }

    ping()
    const id = setInterval(ping, DISPLAY_HEARTBEAT_INTERVAL_MS)

    return () => clearInterval(id)
  }, [socket, pairedGameId, appTitle, t])

  // Rejected PIN or token: offer a fresh pairing code instead of a dead screen.
  const pairAgain = () => {
    navigate({ to: "/display", replace: true })
  }

  useEvent(EVENTS.DISPLAY.PAIR_ERROR, pairAgain)
  useEvent(EVENTS.DISPLAY.MUTED, ({ gameId, muted }) => {
    if (gameId === gameIdParam) setDisplayMuted(muted)
  })
  useLayoutEffect(() => () => setDisplayMuted(null), [gameIdParam, setDisplayMuted])
  useEvent(EVENTS.MANAGER.UNAUTHORIZED, pairAgain)

  // A PIN-paired display must not send MANAGER.RECONNECT, hence no gameId. The
  // token kiosk needs it on SPA mount too, where `connect` never re-fires
  // (WP 959): the server then joins display:{gameId} and resends the envelope.
  const session = useManagerGameSession(pin ? undefined : gameIdParam, {
    onConnect: joinByPin,
    onReset: pairAgain,
    reconnectIfConnected: true,
    shownGameId: gameIdParam,
  })

  // The server sends the game state before PAIR_SUCCESS names the game, so a
  // PIN screen shows nothing until the game is known to be the expected one.
  const isConfirmed = !pin || pairedGameId !== null
  const status = isConfirmed ? session.status : null
  const experienceTransition = isConfirmed ? session.experienceTransition : null
  const { CurrentComponent } = session

  // The lobby WAIT screen is made for players (avatar and team picker).
  const isLobby =
    status?.name === STATUS.WAIT &&
    (status.data as { text?: string } | undefined)?.text ===
      "game:waitingForPlayers"

  let scene = sceneFromStatus(status?.name)
  if (experienceTransition) {
    scene = session.isPaused ? "lobby" : sceneFromExperience(experienceTransition, status?.name)
  } else if (!status?.data) {
    scene = "lobby"
  }
  useScene(scene, "stage")

  // Render the manager presentation chrome (background + question counter +
  // rejoin QR) with `controls={false}`, so GameWrapper suppresses every manager
  // interactive control (auto-advance toggle, low-latency health, display
  // pairing panel, fullscreen button); we also pass NO onNext/onBack handlers,
  // so the skip/back buttons are absent too — the phone is the controller, the
  // satellite is a pure display.
  return (
    <GameWrapper
      statusName={status?.name}
      manager
      controls={false}
      managerKioskFullBleed
      contentTransitionKey={
        experienceTransition && experienceTransition.mode !== "classic"
          ? experienceTransition.mode
          : undefined
      }
    >
      {/* Nobody operates this screen: after an error the next state shows again. */}
      <ErrorBoundary resetKey={experienceTransition ?? status}>
        {experienceTransition ? (
          <>
            <ExperienceDisplay data={experienceTransition} />
            {session.isPaused && <ExperiencePauseNotice />}
          </>
        ) : status?.data && !isLobby ? (
          CurrentComponent && (
            <CurrentComponent
              data={status.data as never}
              {...((status.name === STATUS.SHOW_ROOM ||
                status.name === STATUS.SHOW_ROUND_RECAP) && { controls: false })}
              {...(status.name === STATUS.FINISHED && { recapProgress: session.recapProgress })}
              {...(status.name === STATUS.SHOW_ROUND_RECAP && { progress: session.roundRecapProgress })}
            />
          )
        ) : (
          <div
            role="status"
            className="flex flex-1 flex-col items-center justify-center gap-[3vh] text-center text-scene-fg"
          >
            <Loader className="h-[12vh]" />
            <p className="text-stage-value font-bold">
              {t("display:waitingForGame", {
                defaultValue: "Waiting for the game to start…",
              })}
            </p>
          </div>
        )}
      </ErrorBoundary>
    </GameWrapper>
  )
}

export const Route = createFileRoute("/satellite/$gameId")({
  component: SatelliteManagerPage,
  validateSearch: ({ satellite, token }: Record<string, unknown>): {
    satellite?: boolean
    token?: string
  } => ({
    // `?satellite=true` signals that route-level auth is intentionally skipped;
    // the socket.io token is the only credential.
    satellite: satellite === undefined ? undefined : Boolean(satellite),
    // Bleibt im Schema: dokumentiert den Kiosk-URL-Contract (?token=...) und
    // verhindert, dass der Router den Param strippt — GELESEN wird der Token
    // modulglobal in socket-context.tsx (resolveSatelliteAuth), nicht hier.
    // oxlint-disable-next-line typescript/no-base-to-string -- Preserve String coercion for all defined router search values.
    token: token === undefined ? undefined : String(token),
  }),
})
