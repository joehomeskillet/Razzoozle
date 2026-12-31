import { EVENTS, TEAMS } from "@razzoozle/common/constants"
import {
  STATUS,
  type CommonStatusDataMap,
  type Status,
} from "@razzoozle/common/types/game/status"
import type { FlowerBattlePlayerStatus as FlowerBattlePlayerStatusData } from "@razzoozle/common/types/game/socket"
import LoadingScreen from "@razzoozle/web/components/LoadingScreen"
import PluginRenderSlot from "@razzoozle/web/features/game/components/PluginRenderSlot"
import { ExperienceCanvasErrorBoundary } from "@razzoozle/web/experiences/_core/pixi-host/ExperienceCanvasErrorBoundary"
import type { TargetVoteSelection } from "@razzoozle/web/features/game/components/player/flower-battle.types"
import { TARGETED_POWERUP_IDS } from "@razzoozle/web/features/game/components/player/hooks/useTargetTeamVote"
import {
  socketClient,
  useClockSync,
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { useBackConfirmation } from "@razzoozle/web/features/game/hooks/useBackConfirmation"
import { usePyramidPlayerStatusSync } from "@razzoozle/web/features/game/hooks/usePyramidPlayerStatusSync"
import { useItemRegistryStore } from "@razzoozle/web/features/game/items/itemRegistryStore"
import { PyramidItemButtons } from "@razzoozle/web/features/game/items/PyramidItemButtons"
import { loadAnswerField } from "@razzoozle/web/features/game/phone/answers/PhoneAnswers"
import type { PhoneSelection } from "@razzoozle/web/features/game/phone/answers/types"
import { LeaveBoard } from "@razzoozle/web/features/game/phone/leave"
import type { NoticeId } from "@razzoozle/web/features/game/phone/notices"
import { PhoneFrame } from "@razzoozle/web/features/game/phone/PhoneFrame"
import { usePhoneGame } from "@razzoozle/web/features/game/phone/phoneGame"
import { PhoneNotice } from "@razzoozle/web/features/game/phone/PhoneNotice"
import { PHONE_STATE_COMPONENTS } from "@razzoozle/web/features/game/phone/phoneStates"
import { PhoneTeamStanding } from "@razzoozle/web/features/game/phone/states/PhoneTeamStanding"
import { sendPendingAnswer } from "@razzoozle/web/features/game/phone/useLiveAnswer"
import { worldExtra } from "@razzoozle/web/features/game/phone/worldExtra"
import { useAnswerStore } from "@razzoozle/web/features/game/stores/answer"
import { useLowLatencyStore } from "@razzoozle/web/features/game/stores/lowLatency"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { useQuestionStore } from "@razzoozle/web/features/game/stores/question"
import { monoNow } from "@razzoozle/web/features/game/utils/monoNow"
import { forgetPause, observePause } from "@razzoozle/web/features/game/utils/pauseWitness"
import { isReconnectForActiveRoute } from "@razzoozle/web/features/game/utils/reconnectRouteGuard"
import {
  isChunkFailure,
  reloadWhenReachable,
} from "@razzoozle/web/utils/chunkRecovery"
import { createFileRoute, useNavigate, useParams } from "@tanstack/react-router"
import {
  type ComponentType,
  lazy,
  type ReactNode,
  Suspense,
  useEffect,
  useRef,
  useState,
} from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

// The votes of the game worlds. A classic game never loads them.
const FlowerPowerupVote = lazy(() => import("@razzoozle/web/features/game/components/player/FlowerPowerupVote"))
const TargetTeamVote = lazy(() => import("@razzoozle/web/features/game/components/player/TargetTeamVote"))
const loadConfidence = () => import("@razzoozle/web/features/game/components/player/PyramidConfidenceSelector")
const PyramidConfidenceSelector = lazy(loadConfidence)

// A vote is optional: after an update its chunk can be gone from the server.
// Then only the vote is missing, and the player can still answer the question.
const OptionalVote = ({
  children,
  onMissing,
}: {
  children: ReactNode
  onMissing: () => void
}) => (
  <ExperienceCanvasErrorBoundary
    fallback={null}
    onError={(error) => {
      if (isChunkFailure(error)) onMissing()
    }}
  >
    <Suspense fallback={null}>{children}</Suspense>
  </ExperienceCanvasErrorBoundary>
)

/**
 * Positive whitelist of Flower Battle gameplay phases. Only these statuses
 * mount the votes even when the typed store is hydrated.
 * SHOW_ROOM and any unknown status return false.
 */
const FLOWER_BATTLE_GAMEPLAY_STATUSES: ReadonlySet<string> = new Set([
  STATUS.SHOW_QUESTION,
  STATUS.SELECT_ANSWER,
  STATUS.SHOW_RESULT,
  STATUS.PAUSED,
])

/**
 * Explicit Flower Battle gameplay predicate: typed store presence AND a
 * recognised gameplay phase. Exported for focused route-integration tests.
 * FINISHED and unknown statuses always return false.
 */
export const isFlowerBattleGameplay = (
  statusName: string | null,
  flowerBattlePlayerStatus: FlowerBattlePlayerStatusData | null,
): boolean =>
  flowerBattlePlayerStatus != null &&
  statusName != null &&
  FLOWER_BATTLE_GAMEPLAY_STATUSES.has(statusName)

const RECONNECT_RETRY_MS = 8000
const OPENED_IN_OTHER_TAB = "errors:game.openedInOtherTab"
/** Reasons of GAME.RESET that stay on this page as a board. */
const ENDINGS: Record<string, NoticeId> = {
  [OPENED_IN_OTHER_TAB]: "otherTab",
  "errors:game.managerDisconnected": "ended",
  "errors:game.kickedByManager": "kicked",
}
const reconnectStorageKey = (gameId: string) => `player_reconnect:${gameId}`

const loadReconnectSocketIds = (gameId: string): string[] => {
  try {
    const ids: unknown = JSON.parse(window.sessionStorage.getItem(reconnectStorageKey(gameId)) ?? "[]")
    if (Array.isArray(ids) && ids.every((id) => typeof id === "string")) return ids
  } catch {
    // Reconnect still works within the current mount when storage is unavailable.
  }
  return []
}

const PlayerGamePage = () => {
  const navigate = useNavigate()
  const { socket, isConnected, clientId } = useSocket()
  const { gameId: gameIdParam } = useParams({ from: "/party/$gameId" })
  const {
    status,
    player,
    setPlayer,
    setGameId,
    setStatus,
    reset,
    flowerBattlePlayerStatus,
    pyramidPlayerStatus,
    pyramidTeamSteps,
    pyramidStepCount,
    deepSeaPlayerStatus,
    hydratePyramidPlayerStatus,
    hydrateFlowerBattlePlayerStatus,
    hydrateDeepSeaPlayerStatus,
    receiveFlowerBattlePlayerStatus,
    clearFlowerBattlePlayerStatus,
    flowerBattlePowerup,
    receiveFlowerBattlePowerupOffered,
    receiveFlowerBattlePowerupSelected,
    receiveFlowerBattlePowerupApplied,
    teamStanding,
    setExperienceTransition,
  } = usePlayerStore()
  const { questionStates, setQuestionStates } = useQuestionStore()
  const setLowLatencyActive = useLowLatencyStore((s) => s.setActive)
  const setAlreadyAnswered = useAnswerStore((s) => s.setAlreadyAnswered)
  const alreadyAnswered = useAnswerStore((s) => s.alreadyAnswered && s.gameId === gameIdParam)
  const savedAnswerQuestion = useRef<number | undefined>(undefined)
  const waitAnswer = useAnswerStore((s) => {
    if (status?.name !== STATUS.WAIT || status.data.text !== "game:waitingForAnswers") return
    if (s.answerSaved && s.gameId === gameIdParam && savedAnswerQuestion.current === questionStates?.current) {
      return "game:hud.answerSaved"
    }
    if (questionStates && s.pendingAnswers.some(({ message }) =>
      message.gameId === gameIdParam && message.data.questionIndex === questionStates.current - 1
    )) return "game:sending"
  })
  const setAnswered = usePhoneGame((s) => s.setAnswered)
  const late = usePhoneGame((s) => s.late !== null && s.late === questionStates?.current)
  const { t } = useTranslation()
  // PyramidClimb teamSteps LWW (WP-pyr-p6-b2 / conf-1 confidence follow-up).
  usePyramidPlayerStatusSync()

  useClockSync()

  const lastServerSeqRef = useRef<number | undefined>(undefined)
  const lastAnswerClock = useRef<{ gameId: string; question: number; data: PhoneSelection; receivedAt: number } | undefined>(undefined)
  const resultQuestionNumber = useRef<number | undefined>(undefined)
  const reconnectSocketsRef = useRef<{ gameId: string; ids: string[] } | undefined>(
    undefined,
  )
  const reconcileAfterTabReset = useRef(false)

  const reconnectTimeoutRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  )

  const [ending, setEnding] = useState<NoticeId | null>(null)

  // Also while connecting (no status yet, e.g. after a reload): leaving would
  // drop the player from a lobby they are still registered in.
  const isBackGuarded =
    ending === null && status?.name !== STATUS.FINISHED
  const backConfirmation = useBackConfirmation(isBackGuarded)

  // The game can end while the Back question is still open. Disabling the
  // blocker does not settle that navigation, so end it here: stay on the page.
  useEffect(() => {
    if (!isBackGuarded && backConfirmation.status === "blocked") {
      backConfirmation.reset()
    }
  }, [isBackGuarded, backConfirmation])

  const clearReconnectTimeout = () => {
    clearTimeout(reconnectTimeoutRef.current)
    reconnectTimeoutRef.current = undefined
  }

  const rememberReconnectSockets = (ids: string[]) => {
    reconnectSocketsRef.current = { gameId: gameIdParam, ids }
    try {
      window.sessionStorage.setItem(reconnectStorageKey(gameIdParam), JSON.stringify(ids))
    } catch {
      // The ref is still available for reconnects before a reload.
    }
  }

  const requestReconnect = (automatic = true) => {
    if (!gameIdParam) {
      return
    }

    clearReconnectTimeout()
    setGameId(gameIdParam)
    const known = reconnectSocketsRef.current
    const ids = known?.gameId === gameIdParam ? known.ids : loadReconnectSocketIds(gameIdParam)
    const [previousSocketId, ...reconnectSocketIds] = ids
    const request = {
      gameId: gameIdParam,
      automatic,
      previousSocketId,
      ...(reconnectSocketIds.length ? { reconnectSocketIds } : {}),
      playerToken:
        localStorage.getItem(`player_token:${gameIdParam}`) ?? undefined,
      lastServerSeq: lastServerSeqRef.current,
    }
    // The server can switch to this socket before the reply reaches the tab.
    if (socket.id && !ids.includes(socket.id)) rememberReconnectSockets([...ids, socket.id])
    socket.emit(EVENTS.PLAYER.RECONNECT, request)

    // A slow answer does not mean the game is gone — the server says so itself
    // with GAME.RESET. Until either answer arrives, ask again.
    reconnectTimeoutRef.current = setTimeout(
      requestReconnect,
      RECONNECT_RETRY_MS,
    )
  }

  // Two tabs must not take the game from each other on every network change, and
  // a game that is over must not replace its end screen with a "not found".
  useEvent("connect", () => {
    if (!ending) requestReconnect()
  })

  // Coming back to the route on a live socket never re-fires `connect`. The same
  // request serves a fresh join: whatever the server sent before this page was
  // mounted is lost, and only the answer to this request opens the answer fields.
  useEffect(() => {
    usePhoneGame.getState().reset()
    if (socket.connected) requestReconnect()

    return clearReconnectTimeout
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per game/socket
  }, [gameIdParam, socket])

  // Shared by live and replayed questions: both carry the server's clock.
  const syncAnswerClock = (name: Status, data: unknown) => {
    if (name !== STATUS.SELECT_ANSWER) {
      return
    }

    const anchored = data as Partial<CommonStatusDataMap["SELECT_ANSWER"]>

    // The time anchors are always there, the sequence only in low-latency mode.
    if (typeof anchored?.serverSeq === "number") {
      setLowLatencyActive(true)
      lastServerSeqRef.current = anchored.serverSeq
    }
  }

  const receiveTotal = (count: number) => {
    usePlayerStore.setState({ totalPlayers: count })
    usePhoneGame.setState({ playerCount: count })
  }

  // What the phone keeps of an open question. The same one can come again, with
  // another time or after a reconnect: then an answer that was given stays.
  const openAnswers = (data: PhoneSelection) => {
    const question = useQuestionStore.getState().questionStates?.current
    if (question === undefined) return
    lastAnswerClock.current = { gameId: gameIdParam, question, data, receivedAt: Date.now() }
    const { own, answered } = usePhoneGame.getState()
    // Without an answer the result still needs the question, to show the solution as its tile.
    if (own?.question !== question) usePhoneGame.setState({ own: { question, data, value: null } })
    if (data.answeredCount !== undefined || answered?.question !== question) setAnswered(question, data.answeredCount)
    if (usePlayerStore.getState().totalPlayers === null) receiveTotal(data.totalPlayer)
  }

  // The answer does not count. The board says so as long as this question is on.
  const rejectAnswer = (questionIndex: number | undefined) => {
    const current = useQuestionStore.getState().questionStates?.current
    if (questionIndex === undefined || current !== questionIndex + 1) return
    // A paused question opens again, and the answer can be given then.
    if (usePlayerStore.getState().status?.name === STATUS.PAUSED) return
    usePhoneGame.setState({ late: current })
    setAlreadyAnswered(gameIdParam, true)
  }

  const saveAnswer = (question: number) => {
    savedAnswerQuestion.current = question
    useAnswerStore.getState().setAnswerSaved(gameIdParam)
  }

  // A reconnect can retry the current answer. Earlier questions are over.
  const settleLostAnswers = (currentIndex: number, open: boolean) => {
    const { pendingAnswers, takePendingAnswer } = useAnswerStore.getState()

    for (const { message, socketId } of pendingAnswers) {
      if (message.gameId !== gameIdParam) continue
      const index = message.data.questionIndex
      const previousQuestion = index !== undefined && index < currentIndex
      if (!previousQuestion && !reconcileAfterTabReset.current && socketId === socket.id) {
        continue
      }

      if (open && index === currentIndex) {
        sendPendingAnswer(socket, { message })
      } else {
        takePendingAnswer(message.data.clientMessageId)
        rejectAnswer(index)
      }
    }
  }

  // Handled here and not on the answer screen: by the time the verdict arrives,
  // WAIT or the next question can have replaced that screen. Every field is
  // guarded, a malformed ack must never throw.
  useEvent(EVENTS.PLAYER.ANSWER_ACK, (ack) => {
    const pending = useAnswerStore.getState().takePendingAnswer(ack?.clientMessageId)

    if (!pending || pending.message.gameId !== gameIdParam) {
      return
    }

    if (!ack.accepted) {
      rejectAnswer(pending.message.data.questionIndex)
      return
    }

    // UPDATE_QUESTION can arrive in the same render batch as this ACK.
    const current = useQuestionStore.getState().questionStates?.current
    if (current && pending.message.data.questionIndex === current - 1) {
      saveAnswer(current)
    }

    // Observability: report send→ack latency for the host health widget.
    // UI-derived metric, never a scoring input.
    if (pending.sentAt !== undefined) {
      const latency = monoNow() - pending.sentAt

      if (Number.isFinite(latency) && latency >= 0) {
        socket.emit(EVENTS.METRICS.REPORT, { kind: "answerAck", value: latency })
      }
    }
  })

  useEvent(
    EVENTS.PLAYER.SUCCESS_RECONNECT,
    ({
      gameId: reconnectGameId,
      status: reconnectStatus,
      player,
      currentQuestion,
      alreadyAnswered,
      skipped,
      flowerBattlePlayerStatus,
      flowerBattleVote,
      pyramidPlayerStatus,
      deepSeaPlayerStatus,
    }) => {
      if (!isReconnectForActiveRoute(gameIdParam, reconnectGameId)) {
        return
      }

      if (socket.id) {
        rememberReconnectSockets([socket.id])
      }
      clearReconnectTimeout()
      setEnding((id) => id === "otherTab" ? null : id)

      setGameId(gameIdParam)
      setQuestionStates(currentQuestion)
      if (reconnectStatus.name === STATUS.SHOW_RESULT) {
        resultQuestionNumber.current = currentQuestion.current
      }
      syncAnswerClock(reconnectStatus.name, reconnectStatus.data)
      // A replayed state: a pause in it did not begin in front of this screen.
      forgetPause()
      observePause(reconnectStatus.name === STATUS.PAUSED)
      setStatus(reconnectStatus.name, reconnectStatus.data)
      // While waiting the server names no count: rather none than an old one.
      if (reconnectStatus.name === STATUS.SELECT_ANSWER) openAnswers(reconnectStatus.data as PhoneSelection)
      else setAnswered(currentQuestion.current)

      // A stored vote may be long over, this device missed the events that end
      // it. The server repeats an open one right after this state. Only while the
      // answers are closed can a selection belong to the running target vote: it
      // stays, because the server does not repeat it after the player's own vote.
      const answersClosed =
        reconnectStatus.name === STATUS.WAIT &&
        (reconnectStatus.data as CommonStatusDataMap["WAIT"]).text ===
          "game:waitingForAnswers"
      if (flowerBattleVote || !answersClosed || usePlayerStore.getState().flowerBattlePowerup.offer) {
        receiveFlowerBattlePowerupApplied({ gameId: gameIdParam }, gameIdParam)
      }
      if (flowerBattleVote) {
        const confirmation = "powerup" in flowerBattleVote
          ? [t("game:flowerBattle.powerupVote.status.submitted"),
              t(`game:flowerBattle.powerupVote.options.${flowerBattleVote.powerup}.name`)]
          : [t("game:flowerBattle.targetVote.status.submitted"),
              t(`game:teams.${flowerBattleVote.targetTeam}`)]
        usePhoneGame.setState({ feedback: { text: confirmation.join(" · ") } })
      }

      setPlayer(player)
      if (skipped || savedAnswerQuestion.current !== currentQuestion.current) {
        useAnswerStore.setState({ answerSaved: false })
      }
      setAlreadyAnswered(gameIdParam, alreadyAnswered ?? false)

      const { pendingAnswers, takePendingAnswer } = useAnswerStore.getState()
      if (alreadyAnswered && !skipped) {
        saveAnswer(currentQuestion.current)
        // The state says it as well: this answer has arrived.
        const arrived = pendingAnswers.find(
          ({ message }) =>
            message.gameId === gameIdParam &&
            message.data.questionIndex === currentQuestion.current - 1,
        )
        takePendingAnswer(arrived?.message.data.clientMessageId)
      }
      settleLostAnswers(currentQuestion.current - 1, reconnectStatus.name === STATUS.SELECT_ANSWER)
      reconcileAfterTabReset.current = false

      const itemCounts = pyramidPlayerStatus?.itemCounts
      if (pyramidPlayerStatus?.gameId === gameIdParam && itemCounts) {
        const { setCount } = useItemRegistryStore.getState()
        setCount(gameIdParam, clientId, "skip", itemCounts.skip)
        setCount(gameIdParam, clientId, "push-down", itemCounts.pushDown)
      }
      hydrateFlowerBattlePlayerStatus(flowerBattlePlayerStatus, gameIdParam)
      hydratePyramidPlayerStatus(pyramidPlayerStatus, gameIdParam)
      hydrateDeepSeaPlayerStatus(deepSeaPlayerStatus, gameIdParam)
      // Last, with everything in place: the answer fields open.
      usePhoneGame.setState({ synced: true })
    },
  )

  useEvent(EVENTS.FLOWER_BATTLE.PLAYER_STATUS, (payload) => {
    if (!gameIdParam) {
      return
    }
    receiveFlowerBattlePlayerStatus(payload, gameIdParam)
  })

  // Arrives after every resolution, so the HUD keeps up with the beamer.
  useEvent(EVENTS.PLAYER.DEEP_SEA_STATUS, (payload) => {
    if (!gameIdParam || payload.gameId !== gameIdParam) {
      return
    }
    hydrateDeepSeaPlayerStatus(payload, gameIdParam)
  })

  useEvent(EVENTS.FLOWER_BATTLE.POWERUP_OFFERED, (payload) => {
    if (!gameIdParam) {
      return
    }
    receiveFlowerBattlePowerupOffered(payload, gameIdParam)
  })

  useEvent(EVENTS.FLOWER_BATTLE.POWERUP_SELECTED, (payload) => {
    if (!gameIdParam) {
      return
    }
    receiveFlowerBattlePowerupSelected(payload, gameIdParam, {
      fallbackOfferId: usePlayerStore.getState().flowerBattlePowerup.offer?.id ?? null,
      localSelectedAtServerMs:
        monoNow() + useLowLatencyStore.getState().offsetMs,
    })
  })

  useEvent(EVENTS.FLOWER_BATTLE.POWERUP_APPLIED, (payload) => {
    if (!gameIdParam) {
      return
    }
    receiveFlowerBattlePowerupApplied(payload, gameIdParam)
  })

  useEvent(EVENTS.FLOWER_BATTLE.GAME_COMPLETED, (_payload) => {
    if (!gameIdParam) {
      return
    }
    clearFlowerBattlePlayerStatus()
    receiveFlowerBattlePowerupApplied({ gameId: gameIdParam }, gameIdParam)
  })

  useEvent(EVENTS.EXPERIENCE.TRANSITION, (data) => {
    setExperienceTransition(data)
  })

  useEvent(EVENTS.GAME.TEAM_STANDING, (payload) => usePlayerStore.getState().receiveTeamStanding(payload))

  useEvent(EVENTS.GAME.STATUS, ({ name, data }) => {
    if (name in PHONE_STATE_COMPONENTS) {
      if (name === STATUS.SHOW_QUESTION) {
        receiveFlowerBattlePowerupApplied({ gameId: gameIdParam }, gameIdParam)
        setAlreadyAnswered(gameIdParam, false)
      }
      if (name === STATUS.SHOW_PREPARED) {
        // The answers are there when they open. If not now, they are asked for again then.
        loadAnswerField((data as CommonStatusDataMap["SHOW_PREPARED"]).type).catch(() => {})
      }
      if (name === STATUS.SELECT_ANSWER) openAnswers(data as PhoneSelection)
      if (name === STATUS.SHOW_RESULT) {
        resultQuestionNumber.current = useQuestionStore.getState().questionStates?.current
      }

      // The answer lock lasts until the next question: SELECT_ANSWER also comes
      // again for the same one when the host changes the time.
      if (name === STATUS.WAIT) {
        const wait = data as CommonStatusDataMap["WAIT"]
        if (wait.text === "game:waitingForAnswers") {
          setAlreadyAnswered(gameIdParam, true)
        }
        // The lobby names this player's team. A later balance arrives on the roster.
        if (wait.teamId) setPlayer({ teamId: wait.teamId })
      }

      syncAnswerClock(name, data)
      observePause(name === STATUS.PAUSED)
      setStatus(name, data)
    }
  })

  // The total can arrive before the answer screen that shows it is mounted.
  useEvent(EVENTS.GAME.TOTAL_PLAYERS, receiveTotal)

  useEvent(EVENTS.GAME.PLAYER_ANSWER, (count) => {
    const question = useQuestionStore.getState().questionStates?.current
    if (question !== undefined) setAnswered(question, count)
  })

  useEvent(EVENTS.GAME.RESET, (message) => {
    clearReconnectTimeout()

    if (ending && ending !== "otherTab") return

    if (message !== OPENED_IN_OTHER_TAB && usePlayerStore.getState().status?.name === STATUS.FINISHED) {
      return
    }

    const wasPlaying = usePlayerStore.getState().status != null
    reset()
    setQuestionStates(null)
    reconcileAfterTabReset.current = message === OPENED_IN_OTHER_TAB
    if (reconcileAfterTabReset.current) {
      usePhoneGame.setState({ synced: false })
    } else {
      useAnswerStore.getState().clearPendingAnswers()
      usePhoneGame.getState().reset()
    }

    const board = wasPlaying && message === "errors:game.notFound" ? "gone" : ENDINGS[message]
    if (board) {
      setEnding(board)
      return
    }

    navigate({ to: "/" })
    toast.error(t(message))
  })

  useEffect(() => {
    if (!isConnected) {
      forgetPause()
      clearReconnectTimeout()
      // The host may open another question meanwhile. A live socket alone opens nothing.
      usePhoneGame.setState({ synced: false })
    }
  }, [isConnected])

  // A vote that did not load stays away until the page reloads. Do that while a
  // result is on screen: no answer is open then.
  const [voteMissing, setVoteMissing] = useState(false)
  const reportMissingVote = () => setVoteMissing(true)
  const showsResult = status?.name === STATUS.SHOW_RESULT
  useEffect(() => {
    if (showsResult && voteMissing) return reloadWhenReachable()
  }, [showsResult, voteMissing])

  const isPyramidClimb = pyramidPlayerStatus?.gameId === gameIdParam || Boolean(pyramidTeamSteps?.length)
  // It opens right after the answer.
  useEffect(() => {
    if (isPyramidClimb) loadConfidence().catch(() => {})
  }, [isPyramidClimb])

  if (!gameIdParam) {
    return null
  }

  const waitingForAnswers = status?.name === STATUS.WAIT && status.data.text === "game:waitingForAnswers"
  const showPyramidConfidence = isPyramidClimb && !late &&
    (waitingForAnswers || (status?.name === STATUS.SELECT_ANSWER && alreadyAnswered))
  const lastClock = lastAnswerClock.current
  const confidenceClock = lastClock?.gameId === gameIdParam && lastClock.question === questionStates?.current ? lastClock : undefined
  const teamId = player?.teamId ?? flowerBattlePlayerStatus?.teamId ?? pyramidPlayerStatus?.teamId
  const team = TEAMS.find((id) => id === teamId)

  // The other views speak for themselves (PhoneNotice, PhoneResult) or stand still.
  let announcement = ""
  if (status?.name === STATUS.WAIT && !late) {
    if (status.data.text === "game:waitingForPlayers") {
      const assigned = status.data.teamAssignment === "auto" ? player?.teamId : undefined
      announcement = [
        t("game:phone.lobby.joinedLead", { name: player?.username }),
        t("game:phone.lobby.joinedWord"),
        t("game:phone.lobby.soon"),
        assigned && t("game:teams.assigned", { team: t(`game:teams.${assigned}`) }),
      ].filter(Boolean).join(" ")
    } else {
      announcement = [
        waitAnswer === "game:hud.answerSaved" && t("game:phone.lobby.saved") + t("game:phone.result.stop"),
        waitAnswer === "game:sending" && t(waitAnswer),
        !showPyramidConfidence && t("game:phone.lobby.look"),
      ].filter(Boolean).join(" ")
    }
  } else if (status?.name === STATUS.SHOW_RESULT && status.data.poll) {
    announcement = t(status.data.message)
  }

  const leaveBoard = (
    <LeaveBoard
      open={backConfirmation.status === "blocked"}
      onStay={() => backConfirmation.reset?.()}
      onLeave={() => backConfirmation.proceed?.()}
    />
  )

  if (ending || !status) {
    return (
      <>
        <PhoneFrame announcement="">
          {ending ? (
            <PhoneNotice
              id={ending}
              onAction={ending === "otherTab"
                ? () => {
                    setEnding(null)
                    requestReconnect(false)
                  }
                : () => navigate({ to: "/" })}
            />
          ) : <LoadingScreen text={t("common:connecting")} />}
        </PhoneFrame>
        {leaveBoard}
      </>
    )
  }

  const flowerBattleGameplay = isFlowerBattleGameplay(
    status.name,
    flowerBattlePlayerStatus,
  )

  // Issue 1388: Server-side target window starts on POWERUP_SELECTED emit and
  // runs independently of client phase (targetVote.deadlineAtServerMs).
  // Thus TargetTeamVote must mount whenever a targeted powerup selection exists,
  // regardless of whether we're in a gameplay phase or transiting between
  // questions. Non-targeted powerups (fertilizer, sunbeam, umbrella_shield)
  // never get targetVoteSelection set, so component won't mount for them.
  const powerupSelection = flowerBattlePowerup?.selection
  const targetVoteSelection: TargetVoteSelection | null =
    powerupSelection && TARGETED_POWERUP_IDS.includes(powerupSelection.optionId)
      ? { ...powerupSelection, optionId: powerupSelection.optionId as TargetVoteSelection["optionId"] }
      : null

  const world = worldExtra({
    flower: flowerBattlePlayerStatus,
    pyramid: pyramidPlayerStatus,
    pyramidStepCount,
    deepSea: deepSeaPlayerStatus,
    aheadOfMe: status.name === STATUS.SHOW_RESULT ? status.data.aheadOfMe : null,
  })
  const View = status.name in PHONE_STATE_COMPONENTS
    ? PHONE_STATE_COMPONENTS[status.name as keyof typeof PHONE_STATE_COMPONENTS] as ComponentType<Record<string, unknown>>
    : null
  const viewProps: Partial<Record<Status, object>> = {
    [STATUS.WAIT]: { waitAnswer, late },
    [STATUS.PAUSED]: { id: "paused" },
    [STATUS.SHOW_RESULT]: { questionNumber: resultQuestionNumber.current ?? 0, band: team, world },
    [STATUS.SELECT_ANSWER]: {
      band: team,
      withItems: pyramidPlayerStatus
        ? (question: (items: ReactNode) => ReactNode) => (
            <PyramidItemButtons board phase={status.name} renderQuestion={question} />
          )
        : undefined,
    },
  }
  // The table arrives while the result or, after a reconnect, the waiting board is on.
  const standing = showsResult || status.name === STATUS.WAIT ? teamStanding : null

  return (
    <>
      <PhoneFrame
        // The vote belongs to the question, also while the answer waits for the others.
        statusName={showPyramidConfidence ? STATUS.SELECT_ANSWER : status.name}
        announcement={announcement}
      >
        {/* An open vote covers the view, which stays mounted below it. */}
        <div className="peer flex min-h-0 flex-1 flex-col empty:hidden">
          {showPyramidConfidence && (
            <OptionalVote onMissing={reportMissingVote}>
              <PyramidConfidenceSelector board key={`confidence-${questionStates?.current}`} gameId={gameIdParam} clockSource={confidenceClock} />
            </OptionalVote>
          )}
          {/* FLB-T5: pre-gameplay bleibt vote-frei — gemountet wird bei Gameplay
              ODER vorliegendem Offer (die Offer-Phase hat keinen Gameplay-Status,
              WP 1358). */}
          {(flowerBattleGameplay || flowerBattlePowerup?.offer) && flowerBattlePlayerStatus && (
            <OptionalVote onMissing={reportMissingVote}>
              <FlowerPowerupVote board mode="flowerBattle" offer={flowerBattlePowerup?.offer} />
            </OptionalVote>
          )}
          {/* FLB-1372: Target vote mountet bei Gameplay ODER vorliegender Selection
              (nach Vote-Submit, wenn die Phase nicht mehr als Gameplay gelten kann,
              muss die Tafel trotzdem sichtbar sein für die Ziel-Wahl). */}
          {(flowerBattleGameplay || targetVoteSelection) && flowerBattlePlayerStatus && (
            <OptionalVote onMissing={reportMissingVote}>
              <TargetTeamVote board mode="flowerBattle" selection={targetVoteSelection} />
            </OptionalVote>
          )}
        </div>
        <div className="flex min-h-0 flex-1 flex-col peer-not-empty:hidden">
          <PhoneTeamStanding standing={standing} team={team} world={world}>
            {View && (
              <View
                // A reconnect can go straight to the question or result of a later round.
                key={status.name === STATUS.SELECT_ANSWER
                  ? questionStates?.current
                  : status.name === STATUS.SHOW_RESULT ? resultQuestionNumber.current : undefined}
                {...viewProps[status.name]}
                data={status.data}
              />
            )}
          </PhoneTeamStanding>
          {View && <PluginRenderSlot status={status.name} data={status.data} />}
        </div>
      </PhoneFrame>
      {leaveBoard}
    </>
  )
}

export const Route = createFileRoute("/party/$gameId")({
  component: PlayerGamePage,
  onLeave: ({ params: { gameId } }) => {
    socketClient.emit(EVENTS.PLAYER.LEAVE, { gameId })
    // The server may have dropped the player: a stale status would show a
    // waiting room they are no longer in when they navigate forward again.
    usePlayerStore.getState().reset()
    useAnswerStore.getState().clearPendingAnswers()
    usePhoneGame.getState().reset()
  },
})
