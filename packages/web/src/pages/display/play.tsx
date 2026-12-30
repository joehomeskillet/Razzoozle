import {
  DISPLAY_HEARTBEAT_INTERVAL_MS,
  DISPLAY_TOKEN_STORAGE_KEY,
  EVENTS,
} from "@razzoozle/common/constants"
import { STATUS } from "@razzoozle/common/types/game/status"
import { getCustomAppTitle } from "@razzoozle/common/types/theme"
import Button, { buttonClass } from "@razzoozle/web/components/Button"
import ErrorBoundary from "@razzoozle/web/components/ErrorBoundary"
import Loader from "@razzoozle/web/components/Loader"
import PinInput from "@razzoozle/web/components/PinInput"
import { ExperienceDisplay } from "@razzoozle/web/features/game/components/display/ExperienceDisplay"
import { ExperiencePauseNotice } from "@razzoozle/web/features/game/components/display/ExperiencePauseNotice"
import GameWrapper from "@razzoozle/web/features/game/components/GameWrapper"
import {
  useSocket,
  useEvent,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { useManagerGameSession } from "@razzoozle/web/features/game/hooks/useManagerGameSession"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { useSoundStore } from "@razzoozle/web/features/game/stores/sound"
import { isKeyOf } from "@razzoozle/web/features/game/utils/constants"
import { GAME_STATE_COMPONENTS_MANAGER } from "@razzoozle/web/features/game/utils/presenterStates"
import { sceneFromExperience, sceneFromStatus, useScene } from "@razzoozle/web/features/theme/scene"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import { createFileRoute, useNavigate, useSearch } from "@tanstack/react-router"
import { type FormEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

// Fullscreen display "play" view.
//
// This mirrors the manager presentation (`/party/manager/$gameId` and the
// `/satellite/$gameId` kiosk) but is a PURE display: no skip/back/auto buttons,
// no player score bar, no navigation. We reuse GameWrapper with `manager` so the
// presentation chrome (background, question counter, rejoin QR) matches the host
// screen, but pass `controls={false}` to explicitly suppress every manager
// interactive control (auto-advance toggle, low-latency health, display pairing
// panel, fullscreen button) — the skip/back buttons are also absent since we
// pass NO onNext/onBack handlers.
//
// The display is reached after pairing on `/display`; the gameId arrives as a
// search param. We reconnect to that game over the (already display-authed)
// socket and render whatever EVENTS.GAME.STATUS the server pushes, in realtime.

const PIN_LENGTH = 6
const PIN_STORAGE_KEY = "display.pin"
const PIN_GAME_STORAGE_KEY = "display.pinGameId"

// A manager session, or a satellite handshake that still carries its token,
// reconnects through manager:reconnect. A URL token is removed at startup, so
// only a token that is still visible (or the kiosk env token) counts here.
const hasDisplaySession = (sessionToken: string | null | undefined) => {
  if (sessionToken) {
    return true
  }

  if (typeof window === "undefined") {
    return false
  }

  const params = new URLSearchParams(window.location.search)
  const satellite =
    params.get("satellite") === "true" ||
    window.location.pathname.startsWith("/satellite/")

  if (!satellite) {
    return false
  }

  return Boolean(
    params.get("token") || import.meta.env.VITE_SATELLITE_TOKEN,
  )
}

// A finale status without `top` mounts Podium and throws. Keep the last status
// that can render, so a reconnect that repeats the name without data does not
// replace the snapshot the display already showed.
type ShownStatus = { name: string; data: unknown }

const isShownStatus = (
  value: { name?: string; data?: unknown } | null | undefined,
): value is ShownStatus => {
  if (!value?.name || value.data === null || value.data === undefined) {
    return false
  }

  return (
    value.name !== "FINISHED" ||
    Array.isArray((value.data as { top?: unknown }).top)
  )
}

const hasResultRows = (transition: {
  terminalView?: string | null
  resultsProjection?: { displayResults?: unknown } | null
} | null) =>
  !transition?.terminalView ||
  Array.isArray(transition.resultsProjection?.displayResults)

const DisplayPlayPage = () => {
  const { gameId: gameIdParam } = useSearch({ from: "/display/play" })
  const navigate = useNavigate()
  const { t } = useTranslation()
  const { socket, isConnected } = useSocket()
  const sessionToken = useManagerStore((s) => s.token)
  const resetStatus = useManagerStore((s) => s.resetStatus)
  const setExperienceTransition = useManagerStore((s) => s.setExperienceTransition)
  const appTitle = useThemeStore((s) => s.theme.appTitle)
  // A game ID in the URL comes from code pairing and takes precedence.
  const [pin, setPin] = useState<string | null>(() =>
    typeof window === "undefined" || gameIdParam
      ? null
      : window.sessionStorage.getItem(PIN_STORAGE_KEY),
  )
  const [gameId, setGameId] = useState(() =>
    pin
      ? window.sessionStorage.getItem(PIN_GAME_STORAGE_KEY) ?? undefined
      : gameIdParam,
  )
  const [pinDraft, setPinDraft] = useState("")
  const [pinError, setPinError] = useState<string | null>(null)
  const [pairingLost, setPairingLost] = useState(false)
  // One PIN join per socket connection.
  const joinedThisConnection = useRef(false)
  const awaitingPin = useRef(false)
  const awaitingToken = useRef(false)
  const returningToPairing = useRef(false)
  const pinRejected = useRef(false)
  const heldStatus = useRef<{ gameId: string; status: ShownStatus } | null>(null)
  const setDisplayMuted = useSoundStore((s) => s.setDisplayMuted)

  // The first PIN join hydrates the display before PAIR_SUCCESS names the game.
  useEvent(EVENTS.DISPLAY.MUTED, ({ gameId: sourceGameId, muted }) => {
    const expectedGameId = gameIdParam ?? gameId
    if (sourceGameId === expectedGameId || (!expectedGameId && awaitingPin.current)) {
      setDisplayMuted(muted)
    }
  })
  useLayoutEffect(() => () => setDisplayMuted(null), [gameIdParam, setDisplayMuted])

  const sendPinJoin = useCallback(() => {
    if (!pin || joinedThisConnection.current) {
      return
    }

    joinedThisConnection.current = true
    awaitingPin.current = true
    pinRejected.current = false
    socket.emit(EVENTS.DISPLAY.PIN_JOIN, gameId ? { pin, gameId } : { pin })
  }, [pin, gameId, socket])

  // Each connect is a new socket, so the stored PIN is sent again. The typed
  // event map has no "disconnect", so the guard resets here.
  useEvent("connect", () => {
    joinedThisConnection.current = false
    sendPinJoin()
  })

  // Already connected when this page opens (navigation from /display).
  useEffect(() => {
    if (isConnected) {
      sendPinJoin()
    }
  }, [isConnected, sendPinJoin])

  const handlePinSubmit = (event: FormEvent) => {
    event.preventDefault()

    if (pinDraft.length !== PIN_LENGTH) {
      return
    }

    window.sessionStorage.setItem(PIN_STORAGE_KEY, pinDraft)
    setPinError(null)
    setPin(pinDraft)
  }

  // Best-effort fullscreen for the beamer (kiosk Chromium already covers this).
  useEffect(() => {
    document.documentElement.requestFullscreen?.().catch(() => {
      /* Ignore: fullscreen needs a gesture outside kiosk mode */
    })
  }, [])

  // PIN_JOIN already replays the snapshot, and so does the token of a code pairing.
  // Without either the reconnect must stay read-only even if the socket has a
  // manager session.
  const reconnectDisplay = useCallback(() => {
    if (pin || !gameId || returningToPairing.current) {
      return
    }

    const token = window.sessionStorage.getItem(DISPLAY_TOKEN_STORAGE_KEY)
    awaitingToken.current = Boolean(token)

    if (token) {
      socket.emit(EVENTS.DISPLAY.RECONNECT, { gameId, token })
    } else {
      const request = { gameId, displayOnly: true }
      socket.emit(EVENTS.MANAGER.RECONNECT, request)
    }
  }, [pin, gameId, socket])

  const returnToPairing = () => {
    if (returningToPairing.current) return
    returningToPairing.current = true
    heldStatus.current = null
    setDisplayMuted(null)
    window.sessionStorage.removeItem(PIN_STORAGE_KEY)
    window.sessionStorage.removeItem(PIN_GAME_STORAGE_KEY)
    void navigate({ to: "/display", replace: true })
  }

  // WP-6c: Listen for PAIR_SUCCESS (from PAIR, PIN_JOIN and RECONNECT handlers)
  useEvent(EVENTS.DISPLAY.PAIR_SUCCESS, ({ gameId: successGameId }) => {
    if (returningToPairing.current) return
    if (gameIdParam && successGameId && successGameId !== gameIdParam) {
      // A follow-up pairing can arrive while this route still shows the old game.
      returnToPairing()
      return
    }
    awaitingPin.current = false
    awaitingToken.current = false
    pinRejected.current = false
    setPairingLost(false)

    if (successGameId && successGameId !== gameId) {
      heldStatus.current = null
    }

    if (successGameId) {
      if (pin) {
        window.sessionStorage.removeItem(DISPLAY_TOKEN_STORAGE_KEY)
        window.sessionStorage.setItem(PIN_GAME_STORAGE_KEY, successGameId)
      }
      setGameId(successGameId)
    }
  })

  // A rejected repeat join (the game has ended) drops the stored game so the
  // operator can enter another PIN. A stray error during a code-paired game
  // is not that reply and leaves the running game alone.
  useEvent(EVENTS.DISPLAY.PAIR_ERROR, (message) => {
    if (returningToPairing.current) return

    // The token is void, e.g. when an older snapshot was restored. A signed-in browser may
    // still get in; for anyone else UNAUTHORIZED ends the pairing.
    if (awaitingToken.current) {
      if (message === "errors:game.notFound") {
        returnToPairing()
        return
      }
      window.sessionStorage.removeItem(DISPLAY_TOKEN_STORAGE_KEY)
      reconnectDisplay()

      return
    }

    if (gameId && !awaitingPin.current) {
      return
    }

    awaitingPin.current = false
    joinedThisConnection.current = false
    pinRejected.current = true
    heldStatus.current = null
    setDisplayMuted(null)
    resetStatus()
    setExperienceTransition(null)
    useManagerStore.setState({ gameId: null })
    window.sessionStorage.removeItem(PIN_STORAGE_KEY)
    window.sessionStorage.removeItem(PIN_GAME_STORAGE_KEY)
    setPairingLost(false)
    setGameId(undefined)
    setPin(null)
    setPinDraft("")
    setPinError(message)
  })

  // Code-paired displays have no PIN and no session. Unauthorized after a
  // reconnect without a valid token is the end of that pairing. PIN joins use PAIR_ERROR instead.
  useEvent(EVENTS.MANAGER.UNAUTHORIZED, () => {
    if (
      awaitingPin.current ||
      pinRejected.current ||
      pin ||
      hasDisplaySession(sessionToken)
    ) {
      return
    }

    setPairingLost(true)
    setDisplayMuted(null)
  })

  // WP-15 — once paired, the display heartbeats so the manager's live status
  // card shows it as online + the relative "last seen". The server records the
  // display at PAIR_SUCCESS and bumps lastPingAt on each ping; missing the
  // window flips the card to offline and the 60s sweep prunes a dead kiosk.
  // Cleared on unmount (e.g. navigating away) so no orphaned interval.
  useEffect(() => {
    if (!gameId || pairingLost) {
      return
    }

    const name =
      getCustomAppTitle(appTitle) ??
      t("display:defaultName", { defaultValue: "Beamer" })

    const id = setInterval(() => {
      if (socket.connected && !awaitingPin.current) {
        socket.emit(EVENTS.DISPLAY.PING, { gameId, name })
      }
    }, DISPLAY_HEARTBEAT_INTERVAL_MS)

    return () => {
      clearInterval(id)
    }
  }, [socket, gameId, appTitle, pairingLost, t])

  useEvent(EVENTS.GAME.RESET, (_message, endedGameId) => {
    if (!endedGameId || !gameId || endedGameId === gameId) returnToPairing()
  })

  const { status, experienceTransition, isPaused, recapProgress, roundRecapProgress } =
    useManagerGameSession(undefined, { shownGameId: gameId })

  useEvent("connect", reconnectDisplay)
  useEffect(() => {
    if (socket.connected) {
      reconnectDisplay()
    }
  }, [socket, reconnectDisplay])

  const cached = heldStatus.current
  let visibleStatus: ShownStatus | null = null
  if (gameId && isShownStatus(status)) {
    heldStatus.current = { gameId, status }
    visibleStatus = status
  } else if (
    cached &&
    cached.gameId === gameId &&
    cached.status.name === status?.name
  ) {
    visibleStatus = cached.status
  }

  const showExperience = Boolean(
    experienceTransition &&
      hasResultRows(experienceTransition) &&
      (experienceTransition.terminalView ||
        experienceTransition.phase !== "game_complete"),
  )
  const isExperienceImmersive = Boolean(
    showExperience &&
      experienceTransition &&
      experienceTransition.mode !== "classic",
  )
  const isPlayerLobby =
    visibleStatus?.name === STATUS.WAIT &&
    (visibleStatus.data as { text?: string }).text === "game:waitingForPlayers"
  const VisibleState =
    visibleStatus &&
    isKeyOf(GAME_STATE_COMPONENTS_MANAGER, visibleStatus.name)
      ? GAME_STATE_COMPONENTS_MANAGER[visibleStatus.name]
      : null
  const needsPin = !gameId && !pin
  const waitingForGame = !gameId || ((!visibleStatus || isPlayerLobby) && !showExperience)
  let scene = sceneFromStatus(visibleStatus?.name)
  if (pairingLost || needsPin) scene = "work"
  else if (waitingForGame) scene = "lobby"
  else if (showExperience && experienceTransition) {
    scene = isPaused ? "lobby" : sceneFromExperience(experienceTransition, visibleStatus?.name)
  }
  useScene(scene, "stage")

  if (pairingLost) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-[3vh] px-[5vw] text-center text-scene-fg">
        <p role="alert" className="max-w-4xl text-stage-value font-bold text-balance">
          {t("display:pairingLost")}
        </p>
        <a
          href="/display"
          className={buttonClass("primary", "lg", "text-stage-label")}
        >
          {t("display:pairAgain")}
        </a>
      </div>
    )
  }

  if (needsPin) {
    return (
      <form
        onSubmit={handlePinSubmit}
        className="flex h-full w-full flex-col items-center justify-center gap-[3vh] px-[5vw] text-center text-scene-fg"
      >
        <h1 className="text-stage-title font-bold">
          {t("game:pinLabel")}
        </h1>
        {pinError && (
          <p role="alert" className="text-stage-value font-bold">
            {t(pinError)}
          </p>
        )}
        <PinInput
          data-testid="display-pin-input"
          value={pinDraft}
          onChange={setPinDraft}
          length={PIN_LENGTH}
          className="text-field-ink [&_input]:h-16 [&_input]:w-14 [&_input]:text-stage-value"
        />
        <Button
          type="submit"
          size="lg"
          disabled={pinDraft.length !== PIN_LENGTH}
          // Quiet grey like in the console: dimmed ink cannot be read from the last row.
          className="text-stage-label disabled:bg-surface-3 disabled:text-ink-medium disabled:opacity-100"
        >
          {t("common:submit")}
        </Button>
      </form>
    )
  }

  // Idle screen between pairing and the first status push. `status` (raw
  // game:status) is deliberately wire-excluded from the display room while
  // a non-classic Experience mode is active (security fix, WP-877) — the
  // paired beamer only ever gets `experienceTransition` (game:experience)
  // in that case. Gating solely on `status` left every paired display stuck
  // on this idle screen forever for pyramid_climb / deep_sea_escape /
  // flower_battle (crit-1): the manager's own screen never showed the bug
  // because broadcast_status backfills it a raw STATUS directly.
  if (waitingForGame) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-[3vh] px-[5vw] pb-[var(--landscape-h,0px)] text-center text-scene-fg">
        <Loader className="h-[12vh]" />
        <p className="text-stage-value font-bold">
          {t("display:waitingForGame", {
            defaultValue: "Waiting for the game to start…",
          })}
        </p>
      </div>
    )
  }

  // GameWrapper with `manager` chrome but `controls={false}` → a clean,
  // distraction-free presentation sized for a beamer/TV.
  return (
    <div className="display-stage h-full w-full cursor-none">
      <GameWrapper
        statusName={status?.name}
        // WP-958F-W: stable content key while a non-classic ExperienceDisplay is
        // active so the React/Pixi subtree survives phase transitions. Classic /
        // no experience falls through to statusName remount behavior.
        contentTransitionKey={
          experienceTransition && experienceTransition.mode !== "classic"
            ? experienceTransition.mode
            : undefined
        }
        presenterLayout={
          isExperienceImmersive ? "experience-immersive" : "normal"
        }
        manager
        managerKioskFullBleed
        controls={false}
      >
        {/* Nobody operates this screen: after an error the next state shows again. */}
        <ErrorBoundary resetKey={showExperience ? experienceTransition : visibleStatus}>
          {showExperience && experienceTransition ? (
            <>
              <ExperienceDisplay data={experienceTransition} />
              {isPaused && <ExperiencePauseNotice />}
            </>
          ) : (
            visibleStatus &&
            VisibleState && (
              <VisibleState
                data={visibleStatus.data as never}
                {...((visibleStatus.name === STATUS.SHOW_ROOM ||
                  visibleStatus.name === STATUS.SHOW_ROUND_RECAP) && {
                  controls: false,
                })}
                {...(visibleStatus.name === STATUS.FINISHED && { recapProgress })}
                {...(visibleStatus.name === STATUS.SHOW_ROUND_RECAP && { progress: roundRecapProgress })}
              />
            )
          )}
        </ErrorBoundary>
      </GameWrapper>
    </div>
  )
}

export const Route = createFileRoute("/display/play")({
  component: DisplayPlayPage,
  validateSearch: ({ gameId }: Record<string, unknown>): { gameId?: string } => ({
    // oxlint-disable-next-line typescript/no-base-to-string -- Preserve String coercion for all defined router search values.
    gameId: gameId === undefined ? undefined : String(gameId),
  }),
})
