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
import { useCallback, useEffect, useRef, useState } from "react"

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

type HostClaim = "ready" | "pending" | "blocked"

const hostSocketKey = (gameId: string) => `razzoozle:host-socket:${gameId}`
const hostLockName = (gameId: string) => `razzoozle:host:${gameId}`

const hostLocks = (): LockManager | undefined => {
  const locks = typeof navigator === "undefined" ? undefined : navigator.locks
  return locks?.request ? locks : undefined
}

const readHostSocket = (gameId: string): string | null => {
  try {
    return window.sessionStorage.getItem(hostSocketKey(gameId)) || null
  } catch {
    return null
  }
}

const writeHostSocket = (gameId: string, socketId: string) => {
  try {
    window.sessionStorage.setItem(hostSocketKey(gameId), socketId)
  } catch {
    // The next reload asks without the former connection.
  }
}

// A stored id is only named again when this tab holds the lock. A duplicated
// tab copies sessionStorage, finds the lock taken, and stays a second view.
const initialClaim = (gameId: string | undefined, requestControl?: boolean): HostClaim =>
  requestControl && gameId && readHostSocket(gameId) && hostLocks() ? "pending" : "ready"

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
  const releaseClaimRef = useRef<(() => void) | null>(null)
  const aliveRef = useRef(true)
  const gameIdRef = useRef(gameId)
  gameIdRef.current = gameId
  const [claim, setClaim] = useState<HostClaim>(() => initialClaim(gameId, requestControl))
  const [claimGame, setClaimGame] = useState(gameId)
  const claimRef = useRef(claim)
  claimRef.current = claim
  if (claimGame !== gameId) {
    const nextClaim = initialClaim(gameId, requestControl)
    setClaimGame(gameId)
    setClaim(nextClaim)
    claimRef.current = nextClaim
  }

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
    if (!gameId || !socket.connected || (requestControl && claim === "pending")) return
    // A copy of the host tab only watches. Taking the seat is the explicit
    // open of this route in the tab that holds the lock.
    const viewOnly = claim === "blocked"
    const previousSocketId = viewOnly ? undefined : confirmedByGameRef.current.get(gameId)
    socket.emit(EVENTS.MANAGER.RECONNECT, {
      gameId,
      ...(previousSocketId ? { previousSocketId } : {}),
      ...(viewOnly ? { displayOnly: true } : {}),
    })
  }, [claim, gameId, requestControl, socket])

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

  // Reload and in-app navigation both ask through `reconnect`, so a stored id
  // is sent on each of them. While the lock is undecided the ask waits.
  useEffect(() => {
    if (reconnectIfConnected && gameId && socket.connected) reconnect()
  }, [reconnectIfConnected, socket, gameId, reconnect])

  useEffect(() => {
    aliveRef.current = true
    return () => {
      aliveRef.current = false
    }
  }, [])

  // The tab that reloads may name its former connection. A copy of the tab
  // finds the lock held and must not. Both ways of acquiring the lock share
  // this cleanup, including the first join that had nothing stored yet.
  useEffect(() => {
    if (!requestControl || !gameId) return
    let cancelled = false
    if (claimRef.current === "pending") {
      const stored = readHostSocket(gameId)
      const locks = hostLocks()
      const heldGame = gameId
      if (!stored || !locks) {
        setClaim("ready")
      } else {
        const hold = (lock: Lock | null) => {
          if (cancelled || !aliveRef.current || gameIdRef.current !== heldGame) return
          if (lock) {
            const known = confirmedByGameRef.current
            if (!known.has(heldGame)) known.set(heldGame, stored)
            setClaim("ready")
            return new Promise<void>((resolve) => {
              releaseClaimRef.current = () => {
                releaseClaimRef.current = null
                resolve()
              }
            })
          }
          setClaim("blocked")
        }
        void locks.request(hostLockName(heldGame), { ifAvailable: true }, hold).catch(() => {
          if (!cancelled && gameIdRef.current === heldGame) setClaim("blocked")
        })
      }
    }
    return () => {
      cancelled = true
      releaseClaimRef.current?.()
    }
    // The claim is read once per game. Updating it must not drop the lock.
  }, [gameId, requestControl])

  useEvent(
    EVENTS.MANAGER.SUCCESS_RECONNECT,
    ({
      gameId: reconnectGameId,
      hasControl,
      status: reconnectStatus,
      players,
      currentQuestion,
    }) => {
      // A reply for another game must not move this screen or its stored id.
      if (hasControl && socket.id && claimRef.current !== "blocked") {
        confirmedByGameRef.current.set(reconnectGameId, socket.id)
      }
      if (reconnectGameId !== gameId) return
      if (hasControl && socket.id && claimRef.current !== "blocked") {
        setClaim("ready")
        if (requestControl) {
          const id = socket.id
          if (releaseClaimRef.current) writeHostSocket(gameId, id)
          else {
            const locks = hostLocks()
            const heldGame = gameId
            if (locks) {
              void locks.request(hostLockName(heldGame), { ifAvailable: true }, (lock) => {
                if (!lock || !aliveRef.current || gameIdRef.current !== heldGame) return
                writeHostSocket(heldGame, confirmedByGameRef.current.get(heldGame) || id)
                return new Promise<void>((resolve) => {
                  releaseClaimRef.current = () => {
                    releaseClaimRef.current = null
                    resolve()
                  }
                })
              }).catch(() => {})
            }
          }
        }
      }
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
