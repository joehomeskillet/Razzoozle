import { EVENTS } from "@razzoozle/common/constants"
import type { ExperienceTransition } from "@razzoozle/common/types/game/experience"
import { STATUS } from "@razzoozle/common/types/game/status"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { useQuestionStore } from "@razzoozle/web/features/game/stores/question"
import { isKeyOf } from "@razzoozle/web/features/game/utils/constants"
import { GAME_STATE_COMPONENTS_MANAGER } from "@razzoozle/web/features/game/utils/presenterStates"
import { useCallback, useEffect, useRef } from "react"

interface ManagerGameSessionOptions {
  // Extra work run inside the `connect` handler before the MANAGER.RECONNECT
  // emit (the satellite kiosk uses this to attach + send its auth token).
  onConnect?: () => void
  // What to do when the server pushes a full GAME.RESET. Defaults to clearing
  // the in-memory status + question state (the pure-display behaviour). The
  // host route overrides this to navigate back to its dashboard.
  onReset?: (_message: string, _endedGameId?: string, _retainedGameId?: string) => void
  // When true, also fire MANAGER.RECONNECT immediately on mount if the socket
  // is already connected (in-app navigation that skips a fresh `connect`).
  reconnectIfConnected?: boolean
  // Only the host takes control. Kiosks and paired displays need just the state.
  requestControl?: boolean
  // The game on screen when no `gameId` is passed: a PIN-paired display must not
  // send MANAGER.RECONNECT. Defaults to `gameId`.
  shownGameId?: string
}

// UseManagerGameSession — shared socket wiring for the three manager-presentation
// routes (the host's /party/manager/$gameId, the /satellite/$gameId kiosk, and
// the /display/play beamer view). They all subscribe to the same GAME.STATUS /
// MANAGER.SUCCESS_RECONNECT / GAME.RESET surface, reconnect to the game on
// `connect`, and resolve the current state component the same way. The routes
// differ only in their control handlers (skip/back) and reset behaviour, which
// stay in the routes; this hook owns the common subscriptions and the
// `CurrentComponent` lookup.
//
// WP-FIN-SHELL: experienceTransition moved from local state to manager store
// so it's accessible from all three routes for terminal-view routing.
export const useManagerGameSession = (
  gameId: string | undefined,
  options: ManagerGameSessionOptions = {},
) => {
  const {
    onConnect,
    onReset,
    reconnectIfConnected,
    requestControl,
    shownGameId = gameId,
  } = options
  const { socket } = useSocket()
  const {
    status, experienceTransition, awaitingSync, setGameId, setStatus, setPlayers,
    setTotalPlayers, resetStatus, setAwaitingSync, setExperienceTransition,
    setFlowerBattleWinnerTeamIds, pausedGameId, setGamePaused, recapProgress,
    setRecapProgress,
  } = useManagerStore()
  const { setQuestionStates } = useQuestionStore()
  // The last connection the server confirmed to this tab. After a network drop it
  // may still be alive there; naming it lets the new connection replace it.
  const confirmedSocketIdRef = useRef(socket.id)

  useEvent(EVENTS.EXPERIENCE.TRANSITION, (data: ExperienceTransition) => {
    setExperienceTransition(data)
  })

  useEvent(EVENTS.FLOWER_BATTLE.GAME_COMPLETED, (payload) => {
    // A display paired to another game can still get events of the previous one.
    if ("winnerTeamIds" in payload && payload.gameId === shownGameId) {
      setFlowerBattleWinnerTeamIds(payload.winnerTeamIds)
    }
  })

  useEvent(EVENTS.DISPLAY.PAUSED, (data) => {
    setGamePaused(data.gameId, data.paused)
  })
  useEvent(EVENTS.DISPLAY.RECAP, (data) => {
    setRecapProgress(data)
  })

  useEvent(EVENTS.GAME.STATUS, ({ name, data }) => {
    if (name in GAME_STATE_COMPONENTS_MANAGER) {
      setStatus(name, data)
    } else {
      // Unknown state name — without this branch the previous component would
      // stay mounted forever (silent no-op). Log it so the mismatch is
      // diagnosable; CurrentComponent below already resolves to null for an
      // unknown status, so the UI falls back instead of getting stuck.
      console.warn(`[manager] ignoring unknown GAME.STATUS state: ${name}`)
    }
  })

  useEvent(EVENTS.DISPLAY.LOBBY_PLAYERS, ({ players }) => {
    const lobby = useManagerStore.getState().status
    if (lobby?.name === "SHOW_ROOM" && lobby.data) {
      setStatus("SHOW_ROOM", { ...lobby.data, totalPlayers: players.length, lobbyPlayers: players })
    }
  })

  const reconnect = useCallback(() => {
    if (gameId && socket.connected) {
      socket.emit(EVENTS.MANAGER.RECONNECT, {
        gameId,
        previousSocketId: confirmedSocketIdRef.current,
      })
    }
  }, [gameId, socket])

  useEvent("connect", () => {
    onConnect?.()

    if (gameId) {
      setAwaitingSync(true)
      reconnect()
    }
  })

  // A connection can take control and drop before its reply arrives. Retry
  // with the last confirmed ID until that half-open connection expires.
  useEffect(() => {
    if (!requestControl || !gameId || !awaitingSync) return
    const timer = setInterval(reconnect, 5_000)

    return () => clearInterval(timer)
  }, [requestControl, gameId, awaitingSync, reconnect])

  // If we land here already connected (in-app navigation), reconnect right away
  // instead of waiting for the next `connect` event.
  useEffect(() => {
    if (reconnectIfConnected && gameId && socket.connected) {
      socket.emit(EVENTS.MANAGER.RECONNECT, { gameId })
    }
  }, [reconnectIfConnected, socket, gameId])

  useEvent(
    EVENTS.MANAGER.SUCCESS_RECONNECT,
    ({
      gameId: reconnectGameId,
      hasControl,
      status: reconnectStatus,
      players,
      currentQuestion,
    }) => {
      if (hasControl) confirmedSocketIdRef.current = socket.id
      setAwaitingSync(Boolean(requestControl && !hasControl))
      setGameId(reconnectGameId)
      setStatus(reconnectStatus.name, reconnectStatus.data)
      setPlayers(players)
      setQuestionStates(currentQuestion)
    },
  )

  // A mid-game display snapshot can arrive before GameWrapper mounts.
  useEvent(EVENTS.GAME.UPDATE_QUESTION, setQuestionStates)

  // Recorded here, not in Room: right after a reconnect the total arrives before
  // the lobby is mounted.
  useEvent(EVENTS.GAME.TOTAL_PLAYERS, setTotalPlayers)

  useEvent(EVENTS.GAME.RESET, (message, endedGameId, retainedGameId) => {
    if (onReset) {
      onReset(message, endedGameId, retainedGameId)

      return
    }

    resetStatus()
    setQuestionStates(null)
    setExperienceTransition(null)
  })

  // A satellite reconnects with the bare status name: the server withholds
  // `data` from it and sends only the safe game:experience envelope.
  const CurrentComponent =
    status?.data && isKeyOf(GAME_STATE_COMPONENTS_MANAGER, status.name)
      ? GAME_STATE_COMPONENTS_MANAGER[status.name]
      : null

  // At FINISHED the server also sends classic games a terminal envelope. The host
  // holds the richer FINISHED status, so CurrentComponent (Podium) keeps the
  // stage; only screens without its results (beamer, satellite) need the envelope.
  const hasOwnPodium =
    experienceTransition?.mode === "classic" &&
    status?.name === STATUS.FINISHED &&
    Array.isArray(status.data?.top)

  return {
    status,
    CurrentComponent,
    experienceTransition: hasOwnPodium ? null : experienceTransition,
    // Displays only: they get no PAUSED status in an experience mode.
    isPaused: Boolean(pausedGameId) && pausedGameId === shownGameId,
    recapProgress: recapProgress?.gameId === shownGameId && recapProgress?.round === undefined ? recapProgress : null,
    roundRecapProgress: recapProgress?.gameId === shownGameId && recapProgress?.round !== undefined ? recapProgress : null,
  }
}
