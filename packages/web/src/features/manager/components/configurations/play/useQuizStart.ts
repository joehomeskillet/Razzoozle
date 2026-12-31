import { EVENTS } from "@razzoozle/common/constants"
import type { GameSummary, QuizzMeta } from "@razzoozle/common/types/game"
import { STATUS } from "@razzoozle/common/types/game/status"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { useClassManager } from "@razzoozle/web/features/manager/components/configurations/klassen/useClassManager"
import { useConfig } from "@razzoozle/web/features/manager/contexts/config-context"
import { useNavigate, useSearch } from "@tanstack/react-router"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import {
  defaultPlayOptions,
  loadPlayOptions,
  normalizePlayOptions,
  savePlayOptions,
  toSelectedModes,
  type PlayOptions,
} from "./playOptions"

const OPTIONS_BUTTON_ID = "play-options-panel-trigger"

/**
 * The start that was sent or interrupted without an answer, kept across a tab
 * change. The next one asks for the running games first. Exactly the same start
 * keeps its number, so the server opens one game for both.
 */
let unanswered: { start?: string; requestId?: number; socketId?: string } | undefined

export function useQuizStart(visibleQuizzes: readonly QuizzMeta[], clearFilters: () => void) {
  const { socket, isConnected } = useSocket()
  const config = useConfig()
  const navigate = useNavigate()
  const { again, ended } = useSearch({ strict: false })
  const { classes } = useClassManager()
  const { t } = useTranslation()
  const username = useManagerStore((state) => state.username)
  const setGameId = useManagerStore((state) => state.setGameId)
  const setInviteCode = useManagerStore((state) => state.setInviteCode)
  const setStatus = useManagerStore((state) => state.setStatus)
  const [selectedId, setSelected] = useState<string | null>(null)
  const [optionsOpen, setOptionsOpen] = useState(false)
  const optionsOpener = useRef(OPTIONS_BUTTON_ID)
  const [running, setRunning] = useState<GameSummary>()
  const [classesLoaded, setClassesLoaded] = useState(false)
  // True from the start until the server answers it.
  const [isOpeningLobby, setIsOpeningLobby] = useState(false)
  /** Why the lobby did not open. */
  const [startError, setStartError] = useState<string | null>(null)
  /** The own running game held a start back. */
  const [heldBack, setHeldBack] = useState(false)
  // The create request that waits for its answer. `only`: no other start of this
  // connection can still be answered.
  const openRequest = useRef<{ requestId: number; only: boolean }>(undefined)
  // The quiz that waits for the list of running games.
  const quizToCheck = useRef<string>(undefined)
  // After «Spielen» in a list the class may already wait in a lobby. A second
  // game would leave it behind, so the next start asks first.
  const mayRunAlready = useRef(false)

  const selectedQuiz = visibleQuizzes.find((quiz) => !quiz.archived && quiz.id === selectedId) ?? null
  const selected = selectedQuiz?.id ?? null

  useEffect(() => {
    if (selectedId && !selected) setSelected(null)
  }, [selectedId, selected])

  // The last choice of this account. Checked again whenever an admin changes
  // the settings, so a game never starts with something no longer allowed.
  const [choice, setChoice] = useState<{ username: string | null; options: PlayOptions }>()
  const knownClasses = classesLoaded ? classes : null
  const options = useMemo(() => {
    if (choice?.username === username) return normalizePlayOptions(choice.options, config, knownClasses)
    return username ? loadPlayOptions(username, config, knownClasses) : defaultPlayOptions(config)
  }, [choice, username, config, knownClasses])
  // A game must not open without the remembered class, only because its list is late.
  const checkingClass = options.classId !== null && !classesLoaded
  const changeOptions = (next: PlayOptions) => {
    const allowed = normalizePlayOptions(next, config, knownClasses)
    setChoice({ username, options: allowed })
    if (username) savePlayOptions(username, allowed)
  }
  const openOptions = (opener = OPTIONS_BUTTON_ID) => {
    optionsOpener.current = opener
    setOptionsOpen(true)
  }

  const selectQuiz = (id: string) => {
    setSelected(id)
    setStartError(null)
    setHeldBack(false)
  }

  // Reads only the options in force, never the draft of the open dialog.
  const createGame = (quizzId: string) => {
    const request = {
      quizzId,
      selectedModes: toSelectedModes(options, config),
      classId: options.classId === null ? undefined : Number(options.classId),
    }
    const start = JSON.stringify(request)
    const earlier = unanswered
    const requestId = (earlier?.start === start && earlier.requestId) ||
      crypto.getRandomValues(new Uint32Array(1))[0]
    mayRunAlready.current = false
    unanswered = { start, requestId, socketId: socket.id }
    openRequest.current = { requestId, only: !earlier || earlier.socketId !== socket.id }
    socket.emit(EVENTS.GAME.CREATE, { ...request, requestId })
  }

  const openLobby = (quizzId: string) => {
    if (isOpeningLobby || openRequest.current || quizToCheck.current) return
    setHeldBack(false)
    if (!config.quizz.some((quiz) => !quiz.archived && quiz.id === quizzId)) {
      setStartError(t("errors:quizz.notFound"))
      return
    }
    // The socket would keep the request and open a lobby at some later moment.
    if (!isConnected) {
      mayRunAlready.current = true
      setStartError(t("errors:connection.offline"))
      return
    }

    setStartError(null)
    setIsOpeningLobby(true)
    if (mayRunAlready.current || unanswered) {
      quizToCheck.current = quizzId
      socket.emit(EVENTS.MANAGER.LIST_GAMES)
    } else {
      createGame(quizzId)
    }
  }

  // The server refuses a create (hourly limit, inactive class) with this event.
  useEvent(EVENTS.GAME.ERROR_MESSAGE, (message, params) => {
    unanswered = undefined
    openRequest.current = undefined
    quizToCheck.current = undefined
    setIsOpeningLobby(false)
    setStartError(t(message, params))
  })

  useEvent(EVENTS.MANAGER.GAME_CREATED, ({ gameId, inviteCode, teamCount, requestId }) => {
    const open = openRequest.current
    // An older server names no request, so its answer has to fit without doubt.
    if (!open || (requestId === undefined ? !open.only : requestId !== open.requestId)) {
      if (open && requestId === undefined) {
        // It may have been the answer to this start. Do not wait for another.
        openRequest.current = undefined
        setIsOpeningLobby(false)
      }
      // Not the start this page waits for: offer the game as running instead.
      socket.emit(EVENTS.MANAGER.LIST_GAMES)
      return
    }
    unanswered = undefined
    openRequest.current = undefined
    setGameId(gameId)
    setInviteCode(inviteCode)
    setStatus(STATUS.SHOW_ROOM, {
      text: "game:waitingForPlayers",
      inviteCode,
      teamCount,
    })
    void navigate({ to: "/party/manager/$gameId", params: { gameId } })
  })

  // The answer to a request sent before the connection dropped never arrives.
  useEffect(() => {
    if (isConnected || !isOpeningLobby) return
    unanswered ??= {}
    openRequest.current = undefined
    quizToCheck.current = undefined
    setIsOpeningLobby(false)
    setStartError(t("errors:connection.interrupted"))
  }, [isConnected, isOpeningLobby, t])

  useEvent(EVENTS.CLASS.DATA, useCallback(() => setClassesLoaded(true), []))

  // "Nochmals spielen" and «Spielen» in the quiz list (?again=<quizId>) open the
  // lobby once per visit of the address, unless an own game still runs. The ref
  // holds the quiz until the parameter is gone, so neither a second render nor a
  // refusal starts it again.
  const startedAgain = useRef<string>(undefined)
  useEffect(() => {
    if (startedAgain.current === again) return
    // Losing the connection ends the wait as well: openLobby then names the reason.
    if (again && checkingClass && isConnected) return
    startedAgain.current = again
    if (!again) return

    void navigate({
      to: "/manager/config/$tab",
      params: { tab: "play" },
      search: (previous) => ({ ...previous, again: undefined }),
      replace: true,
    })
    clearFilters()
    setSelected(again)
    mayRunAlready.current = true
    openLobby(again)
  })

  useEvent(EVENTS.MANAGER.GAMES_DATA, (games) => {
    // An admin gets every game. Another person's class is not to be taken over here.
    const newest = games.filter((game) => game.own).reduce<GameSummary | undefined>(
      (latest, game) => (latest && latest.createdAt >= game.createdAt ? latest : game),
      undefined,
    )
    setRunning(newest)

    const quizzId = quizToCheck.current
    if (quizzId === undefined) return
    quizToCheck.current = undefined
    if (isConnected && selected !== quizzId) {
      setIsOpeningLobby(false)
    } else if (!isConnected || checkingClass) {
      setIsOpeningLobby(false)
      setStartError(t(!isConnected ? "errors:connection.offline" : "errors:connection.interrupted"))
    } else if (newest) {
      setIsOpeningLobby(false)
      setHeldBack(true)
    } else {
      createGame(quizzId)
    }
  })
  useEffect(() => {
    if (isConnected) socket.emit(EVENTS.MANAGER.LIST_GAMES)
  }, [isConnected, socket])

  const resumeGame = () => {
    if (!running) return
    const { gameId, inviteCode } = running
    setGameId(gameId)
    setInviteCode(inviteCode)
    void navigate({ to: "/party/manager/$gameId", params: { gameId } })
  }

  const showResult = () => {
    if (!ended) return
    void navigate({
      to: "/manager/config/$tab",
      params: { tab: "results" },
      search: { result: ended },
    })
  }

  return {
    selected, selectedQuiz, selectQuiz,
    options, changeOptions, classes, optionsOpen, openOptions,
    closeOptions: () => setOptionsOpen(false),
    returnFocusTo: () => optionsOpener.current,
    startDisabled: isOpeningLobby || checkingClass || !selected,
    startQuiz: () => {
      if (selected && !checkingClass) openLobby(selected)
    },
    startError, running, heldBack, resumeGame,
    ended, showResult,
  }
}
