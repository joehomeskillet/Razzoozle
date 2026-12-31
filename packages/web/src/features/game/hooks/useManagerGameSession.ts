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
import { forgetPause, observePause } from "@razzoozle/web/features/game/utils/pauseWitness"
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

const hostSocketKey = (gameId: string) => `razzoozle:host-socket:${gameId}`
const handoffKey = (gameId: string) => `razzoozle:host-handoff:${gameId}`
const handoffCount = (gameId: string) =>
  window.localStorage.getItem(handoffKey(gameId)) ?? "0"

const hadControl = (gameId: string) => {
  try {
    return window.sessionStorage.getItem(handoffKey(gameId)) !== null
  } catch {
    return false
  }
}

// The generation carries no socket ID. A copy can recognise a graceful handoff
// even if it starts after the departing document has closed its channel.
const canRecoverWithoutHandoff = (gameId: string) => {
  try {
    return window.sessionStorage.getItem(handoffKey(gameId)) === handoffCount(gameId)
  } catch {
    return false
  }
}

// A tab that once hosted, copied before the original handed its seat on. A tab
// that never hosted, as after a crash or on another device, is no copy: it asks
// until the old connection is gone.
const isStaleCopy = (gameId: string) =>
  hadControl(gameId) && !canRecoverWithoutHandoff(gameId)

const rememberControl = (gameId: string) => {
  try {
    window.sessionStorage.setItem(handoffKey(gameId), handoffCount(gameId))
  } catch {
    // The confirmed socket can still be handed off on pagehide.
  }
}

const takeHostSocket = (gameId: string): string | null => {
  try {
    const key = hostSocketKey(gameId)
    const socketId = window.sessionStorage.getItem(key)
    window.sessionStorage.removeItem(key)
    return socketId
  } catch {
    return null
  }
}

const writeHostSocket = (gameId: string, socketId: string) => {
  try {
    window.sessionStorage.setItem(hostSocketKey(gameId), socketId)
    window.localStorage.setItem(handoffKey(gameId), String(Number(handoffCount(gameId)) + 1))
  } catch {
    // Storage may be unavailable during navigation.
  }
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
  // The last connection the server confirmed to this tab, per game. A switch
  // from one game to another must not reuse the previous game's id.
  const confirmedByGameRef = useRef(new Map<string, string>())
  const readOnlyGamesRef = useRef(new Set<string>())
  const inLobby = useRef(false)

  useEffect(() => {
    if (!requestControl || !gameId) return
    const confirmed = confirmedByGameRef.current
    const previousSocketId = takeHostSocket(gameId)
    if (previousSocketId && !confirmed.has(gameId)) confirmed.set(gameId, previousSocketId)

    // A living host identifies a duplicate before the crash retry can fire.
    const channel = typeof BroadcastChannel === "undefined"
      ? null
      : new BroadcastChannel(handoffKey(gameId))
    channel?.addEventListener("message", ({ data }) => {
      if (data === "probe" && confirmed.has(gameId)) channel.postMessage("held")
      if (data === "held" && !confirmed.has(gameId)) readOnlyGamesRef.current.add(gameId)
    })
    if (!confirmed.has(gameId) && !isStaleCopy(gameId)) channel?.postMessage("probe")

    // Duplicating a running tab copies its sessionStorage. Hand off the ID
    // only when this document goes away. A cached document keeps its ref.
    const onPageHide = (event: PageTransitionEvent) => {
      const socketId = confirmed.get(gameId)
      if (!event.persisted && socketId) writeHostSocket(gameId, socketId)
    }
    window.addEventListener("pagehide", onPageHide)
    return () => {
      channel?.close()
      window.removeEventListener("pagehide", onPageHide)
    }
  }, [gameId, requestControl])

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
    if (data.gameId === shownGameId) observePause(data.paused)
    setGamePaused(data.gameId, data.paused)
  })
  useEvent(EVENTS.DISPLAY.RECAP, (data) => {
    setRecapProgress(data)
  })

  useEvent(EVENTS.GAME.STATUS, ({ name, data }) => {
    if (name in GAME_STATE_COMPONENTS_MANAGER) {
      observePause(name === "PAUSED")
      // A raw status on a paired display can be a replay. Only animate a start observed from its lobby.
      const screenData = name === STATUS.SHOW_START && data && inLobby.current
        ? { ...data, witnessedStart: true }
        : data
      inLobby.current = name === STATUS.SHOW_ROOM
      setStatus(name, screenData)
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

  const reconnect = useCallback((retry = false) => {
    if (!gameId || !socket.connected) return
    const previousSocketId = confirmedByGameRef.current.get(gameId)
    const displayOnly = readOnlyGamesRef.current.has(gameId)
    if (retry && (displayOnly || (!previousSocketId && isStaleCopy(gameId)))) return
    socket.emit(EVENTS.MANAGER.RECONNECT, {
      gameId,
      ...(previousSocketId ? { previousSocketId } : {}),
      ...(displayOnly ? { displayOnly: true } : {}),
      ...(!displayOnly && !previousSocketId && !retry && requestControl && hadControl(gameId)
        ? { preserveHost: true }
        : {}),
    })
  }, [gameId, requestControl, socket])

  useEvent("disconnect", () => {
    inLobby.current = false
    forgetPause()
  })

  useEvent("connect", () => {
    onConnect?.()

    if (gameId) {
      setAwaitingSync(true)
      reconnect()
    }
  })

  useEvent(
    EVENTS.MANAGER.SUCCESS_RECONNECT,
    ({
      gameId: reconnectGameId,
      hasControl,
      status: reconnectStatus,
      players,
      currentQuestion,
    }) => {
      if (gameId && reconnectGameId !== gameId) return
      if (requestControl && hasControl && socket.id) {
        confirmedByGameRef.current.set(reconnectGameId, socket.id)
        readOnlyGamesRef.current.delete(reconnectGameId)
        rememberControl(reconnectGameId)
      } else if (requestControl && !hasControl && !confirmedByGameRef.current.has(reconnectGameId)
        && isStaleCopy(reconnectGameId)) {
        readOnlyGamesRef.current.add(reconnectGameId)
      }
      setAwaitingSync(Boolean(requestControl && !hasControl))
      setGameId(reconnectGameId)
      forgetPause()
      observePause(reconnectStatus.name === "PAUSED")
      inLobby.current = reconnectStatus.name === STATUS.SHOW_ROOM
      setStatus(reconnectStatus.name, reconnectStatus.data)
      setPlayers(players)
      setQuestionStates(currentQuestion)
    },
  )

  // A mid-game display snapshot can arrive before GameWrapper mounts.
  useEvent(EVENTS.GAME.UPDATE_QUESTION, setQuestionStates)

  // The current total can arrive before the lobby or answer counter mounts.
  useEvent(EVENTS.GAME.TOTAL_PLAYERS, setTotalPlayers)

  // After a crash the host may need to wait out a half-open connection.
  useEffect(() => {
    if (!requestControl || !gameId || !awaitingSync || readOnlyGamesRef.current.has(gameId)) return
    if (!confirmedByGameRef.current.has(gameId) && isStaleCopy(gameId)) return
    const timer = setInterval(() => reconnect(true), 5_000)
    return () => clearInterval(timer)
  }, [requestControl, gameId, awaitingSync, reconnect])

  useEffect(() => {
    if (!reconnectIfConnected || !gameId || !socket.connected) return
    if (requestControl && confirmedByGameRef.current.has(gameId)) setAwaitingSync(true)
    reconnect()
  }, [reconnectIfConnected, requestControl, socket, gameId, reconnect, setAwaitingSync])

  useEvent(EVENTS.GAME.RESET, (message, endedGameId, retainedGameId) => {
    inLobby.current = false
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
