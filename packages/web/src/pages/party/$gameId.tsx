import { EVENTS } from "@razzoozle/common/constants"
import {
  STATUS,
  type CommonStatusDataMap,
  type Status,
} from "@razzoozle/common/types/game/status"
import type { FlowerBattlePlayerStatus as FlowerBattlePlayerStatusData } from "@razzoozle/common/types/game/socket"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import LoadingScreen from "@razzoozle/web/components/LoadingScreen"
import { sendPendingAnswer } from "@razzoozle/web/features/game/components/states/Answers"
import Ended from "@razzoozle/web/features/game/components/states/Ended"
import GameWrapper from "@razzoozle/web/features/game/components/GameWrapper"
import PluginRenderSlot from "@razzoozle/web/features/game/components/PluginRenderSlot"
import FlowerPowerupVote from "@razzoozle/web/features/game/components/player/FlowerPowerupVote"
import TargetTeamVote from "@razzoozle/web/features/game/components/player/TargetTeamVote"
import PlayerFinalResults, { ownFinalResult } from "@razzoozle/web/features/game/components/player/PlayerFinalResults"
import PyramidConfidenceSelector from "@razzoozle/web/features/game/components/player/PyramidConfidenceSelector"
import { ExperienceCanvasErrorBoundary } from "@razzoozle/web/experiences/_core/pixi-host/ExperienceCanvasErrorBoundary"
import type { FlowerBattleSeasonHudState } from "@razzoozle/web/experiences/flower-battle/flower-battle-scene.types"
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
import { useAnswerStore } from "@razzoozle/web/features/game/stores/answer"
import { useLowLatencyStore } from "@razzoozle/web/features/game/stores/lowLatency"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { useQuestionStore } from "@razzoozle/web/features/game/stores/question"
import {
  GAME_STATE_COMPONENTS,
  isKeyOf,
} from "@razzoozle/web/features/game/utils/constants"
import { monoNow } from "@razzoozle/web/features/game/utils/monoNow"
import { isReconnectForActiveRoute } from "@razzoozle/web/features/game/utils/reconnectRouteGuard"
import { sceneFromStatus, useScene } from "@razzoozle/web/features/theme/scene"
import { posLabel } from "@razzoozle/web/features/game/components/stage/AnswerRevealPanel"
import Result from "@razzoozle/web/features/game/components/states/Result"
import {
  isChunkFailure,
  reloadWhenReachable,
} from "@razzoozle/web/utils/chunkRecovery"
import { createFileRoute, useNavigate, useParams } from "@tanstack/react-router"
import {
  lazy,
  type ReactNode,
  Suspense,
  useEffect,
  useRef,
  useState,
} from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

// Lazy-loaded mode components
const FlowerBattlePlayerStatus = lazy(() =>
  import("@razzoozle/web/experiences/flower-battle/FlowerBattlePlayerStatus").then(
    (m) => ({ default: m.FlowerBattlePlayerStatus }),
  ),
)

const PyramidPlayerStatus = lazy(() =>
  import("@razzoozle/web/experiences/pyramid/PyramidPlayerStatus").then((m) => ({
    default: m.PyramidPlayerStatus,
  })),
)

const PyramidItemButtons = lazy(() =>
  import("@razzoozle/web/features/game/items/PyramidItemButtons").then((m) => ({
    default: m.PyramidItemButtons,
  })),
)

const DeepSeaPlayerStatus = lazy(() =>
  import("@razzoozle/web/features/game/components/player/DeepSeaPlayerStatus").then((m) => ({
    default: m.DeepSeaPlayerStatus,
  })),
)

// A mode HUD is optional: after an update its chunk can be gone from the server.
// Then only the HUD is missing, and the player can still answer the question.
const OptionalHud = ({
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
 * show the compact player HUD even when the typed store is hydrated.
 * FINISHED and any unknown status return false, allowing the game Ended
 * component to take over for post-game results display.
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
    experienceTransition,
    setExperienceTransition,
  } = usePlayerStore()
  const { questionStates, setQuestionStates } = useQuestionStore()
  const setLowLatencyActive = useLowLatencyStore((s) => s.setActive)
  const setSubmissionScope = useAnswerStore((s) => s.setSubmissionScope)
  const setAlreadyAnswered = useAnswerStore((s) => s.setAlreadyAnswered)
  const alreadyAnswered = useAnswerStore((s) => s.alreadyAnswered && s.gameId === gameIdParam)
  const waitAnswer = useAnswerStore((s) => {
    if (status?.name !== STATUS.WAIT || status.data.text !== "game:waitingForAnswers") return
    if (s.answerSaved && s.gameId === gameIdParam) return "game:hud.answerSaved"
    if (questionStates && s.pendingAnswers.some(({ message }) =>
      message.gameId === gameIdParam && message.data.questionIndex === questionStates.current - 1
    )) return "game:sending"
  })
  const { t } = useTranslation()
  // PyramidClimb teamSteps LWW (WP-pyr-p6-b2 / conf-1 confidence follow-up).
  usePyramidPlayerStatusSync()

  useClockSync()

  const lastServerSeqRef = useRef<number | undefined>(undefined)
  const resultQuestionNumber = useRef<number | undefined>(undefined)
  const reconnectSocketsRef = useRef<{ gameId: string; ids: string[] } | undefined>(
    undefined,
  )
  const reconcileAfterTabReset = useRef(false)

  const reconnectTimeoutRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  )

  const [endedMessage, setEndedMessage] = useState<string | null>(null)
  const [flowerBattleSeason, setFlowerBattleSeason] = useState<
    FlowerBattleSeasonHudState | undefined
  >(undefined)

  // Also while connecting (no status yet, e.g. after a reload): leaving would
  // drop the player from a lobby they are still registered in.
  const isBackGuarded =
    endedMessage === null && status?.name !== STATUS.FINISHED
  const backConfirmation = useBackConfirmation(isBackGuarded)

  const isLeaveDialogOpen = backConfirmation.status === "blocked"
  const leaveOpenerRef = useRef<HTMLElement | null>(null)
  const wasLeaveDialogOpenRef = useRef(false)

  // Capture focus before Radix mounts AlertDialog.Content and moves focus to Cancel.
  if (
    isLeaveDialogOpen &&
    !wasLeaveDialogOpenRef.current &&
    typeof document !== "undefined"
  ) {
    const active = document.activeElement as HTMLElement | null
    leaveOpenerRef.current =
      active && typeof active.focus === "function" ? active : null
  }
  wasLeaveDialogOpenRef.current = isLeaveDialogOpen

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
  const openedInOtherTab = endedMessage === OPENED_IN_OTHER_TAB
  useEvent("connect", () => {
    if (!endedMessage) requestReconnect()
  })

  // Coming back to the route on a live socket never re-fires `connect`. The same
  // request serves a fresh join: whatever the server sent before this page was
  // mounted is lost, so a player without a status always asks for the current one.
  useEffect(() => {
    if (socket.connected && !usePlayerStore.getState().status) {
      requestReconnect()
    }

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

  // The server's verdict comes on the connection the answer was sent on. After a
  // reconnect a retry can still recover the verdict on a previous question.
  const settleLostAnswers = (currentIndex: number, open: boolean) => {
    const { pendingAnswers, takePendingAnswer } = useAnswerStore.getState()

    for (const { message, socketId } of pendingAnswers) {
      if (message.gameId !== gameIdParam || (!reconcileAfterTabReset.current && socketId === socket.id)) {
        continue
      }

      const index = message.data.questionIndex
      if (index !== undefined && (index < currentIndex || (open && index === currentIndex))) {
        sendPendingAnswer(socket, { message })
      } else {
        takePendingAnswer(message.data.clientMessageId)
        toast.error(t("errors:game.answerTooLate"))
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
      toast.error(t("errors:game.answerTooLate"))
      return
    }

    // UPDATE_QUESTION can arrive in the same render batch as this ACK.
    const current = useQuestionStore.getState().questionStates?.current
    if (current && pending.message.data.questionIndex === current - 1) {
      useAnswerStore.getState().setAnswerSaved(gameIdParam)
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
      setEndedMessage((message) => message === OPENED_IN_OTHER_TAB ? null : message)

      // A replay can open the result directly, without mounting Answers.
      setSubmissionScope(
        {
          gameId: gameIdParam,
          username: player.username,
          playerToken: localStorage.getItem(`player_token:${gameIdParam}`) ?? undefined,
          questionNumber: currentQuestion.current,
          questionStartAtServerMs: reconnectStatus.name === STATUS.SELECT_ANSWER
            ? (reconnectStatus.data as CommonStatusDataMap["SELECT_ANSWER"]).questionStartAtServerMs
            : undefined,
        },
        reconnectStatus.name === STATUS.SELECT_ANSWER || (alreadyAnswered ?? false),
      )

      setGameId(gameIdParam)
      setQuestionStates(currentQuestion)
      if (reconnectStatus.name === STATUS.SHOW_RESULT) {
        resultQuestionNumber.current = currentQuestion.current
      }
      syncAnswerClock(reconnectStatus.name, reconnectStatus.data)
      setStatus(reconnectStatus.name, reconnectStatus.data)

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
        toast.success(confirmation.join(" · "), { id: `flower-vote-${gameIdParam}` })
      }

      setPlayer(player)
      setAlreadyAnswered(gameIdParam, alreadyAnswered ?? false)

      const { pendingAnswers, setAnswerSaved, takePendingAnswer } =
        useAnswerStore.getState()
      if (alreadyAnswered && !skipped) {
        setAnswerSaved(gameIdParam)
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

  useEvent(EVENTS.FLOWER_BATTLE.SNAPSHOT, (payload) => {
    if (!payload?.teams?.length) {
      return
    }
    setFlowerBattleSeason(
      payload.season
        ? {
            mode: payload.season.mode,
            current: payload.season.current,
            activeWeather: payload.season.activeWeather,
          }
        : undefined,
    )
  })

  useEvent(EVENTS.FLOWER_BATTLE.GAME_COMPLETED, (_payload) => {
    if (!gameIdParam) {
      return
    }
    clearFlowerBattlePlayerStatus()
    setFlowerBattleSeason(undefined)
    receiveFlowerBattlePowerupApplied({ gameId: gameIdParam }, gameIdParam)
  })

  useEvent(EVENTS.EXPERIENCE.TRANSITION, (data) => {
    setExperienceTransition(data)
  })

  useEvent(EVENTS.GAME.TEAM_STANDING, (payload) => usePlayerStore.getState().receiveTeamStanding(payload))

  useEvent(EVENTS.GAME.STATUS, ({ name, data }) => {
    if (name in GAME_STATE_COMPONENTS) {
      if (name === STATUS.SHOW_QUESTION) {
        receiveFlowerBattlePowerupApplied({ gameId: gameIdParam }, gameIdParam)
        setAlreadyAnswered(gameIdParam, false)
      }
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
      setStatus(name, data)
    }
  })

  // The total can arrive before the answer screen that shows it is mounted.
  useEvent(EVENTS.GAME.TOTAL_PLAYERS, (totalPlayers) => usePlayerStore.setState({ totalPlayers }))

  useEvent(EVENTS.GAME.RESET, (message) => {
    clearReconnectTimeout()

    if (endedMessage && !openedInOtherTab) return

    if (message !== OPENED_IN_OTHER_TAB && usePlayerStore.getState().status?.name === STATUS.FINISHED) {
      return
    }

    const wasPlaying = usePlayerStore.getState().status != null
    reset()
    setQuestionStates(null)
    reconcileAfterTabReset.current = message === OPENED_IN_OTHER_TAB
    if (!reconcileAfterTabReset.current) useAnswerStore.getState().clearPendingAnswers()

    if (message === "errors:game.managerDisconnected" || message === OPENED_IN_OTHER_TAB ||
      (wasPlaying && message === "errors:game.notFound")) {
      setEndedMessage(message)
      return
    }

    navigate({ to: "/" })
    toast.error(t(message))
  })

  useEffect(() => {
    if (!isConnected) {
      clearReconnectTimeout()
    }
  }, [isConnected])

  // A mode HUD that did not load stays away until the page reloads. Do that
  // while a result is on screen: no answer is open then.
  const [hudMissing, setHudMissing] = useState(false)
  const reportMissingHud = () => setHudMissing(true)
  const showsResult = status?.name === STATUS.SHOW_RESULT
  useEffect(() => {
    if (showsResult && hudMissing) return reloadWhenReachable()
  }, [showsResult, hudMissing])

  const waitingForAnswers = status?.name === STATUS.WAIT && status.data.text === "game:waitingForAnswers"
  useScene(
    endedMessage || !gameIdParam ? "work" : waitingForAnswers ? "question" : sceneFromStatus(status?.name),
    "phone",
  )

  if (!gameIdParam) {
    return null
  }

  const CurrentComponent =
    status && isKeyOf(GAME_STATE_COMPONENTS, status.name)
      ? GAME_STATE_COMPONENTS[status.name]
      : null

  const isPyramidClimb = pyramidPlayerStatus?.gameId === gameIdParam || Boolean(pyramidTeamSteps?.length)
  const votingWhileWaiting = isPyramidClimb && waitingForAnswers
  const showPyramidConfidence = votingWhileWaiting ||
    (isPyramidClimb && status?.name === STATUS.SELECT_ANSWER && alreadyAnswered)

  let announcement = ""
  if (!endedMessage && status?.name === STATUS.WAIT) {
    if (status.data.text === "game:waitingForPlayers") {
      const teamId = status.data.teamAssignment === "auto" ? player?.teamId : undefined
      const assigned = teamId
        ? ` ${t("game:teams.assigned", { team: t(`game:teams.${teamId}`) })}`
        : ""
      announcement = `${t("game:waitingRoom.joined")} ${t("game:waitingRoom.soon")}${assigned}`
    } else if (votingWhileWaiting) {
      announcement = waitAnswer ? t(waitAnswer) : ""
    } else {
      announcement = waitAnswer
        ? `${t(waitAnswer)}. ${t(status.data.text)}`
        : t(status.data.text)
    }
  } else if (!endedMessage && status?.name === STATUS.PAUSED) {
    announcement = `${t("game:pause.paused")} — ${t("game:pause.resumeHint")}`
  } else if (!endedMessage && status?.name === STATUS.SHOW_RESULT) {
    const { message, correct, partial, points, poll, correctAnswer, correctChunks, correctOrder, items, correctTokenPos } = status.data
    // Same rule as the headline in Result.
    announcement = t(!poll && !correct && (partial || points > 0) ? "game:partlyCorrect" : message)
    if (!poll) {
      const solution =
        correctTokenPos?.map(({ token, pos }) => `${token}: ${posLabel(pos, t)}`).join(", ") ||
        correctAnswer ||
        correctOrder
          ?.map((id) => items?.find((item) => item.id === id)?.label ?? id)
          .join(", ") ||
        correctChunks?.filter(Boolean).join(" ")
      if (solution) {
        announcement = `${announcement} — ${t("game:reveal.correctAnswer")}: ${solution}`
      }
    }
  }
  // Keep the same live region before the game content in every phase.
  const gameStatusRegion = (
    <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
      {announcement}
    </div>
  )

  if (endedMessage) {
    return (
      <>
        {gameStatusRegion}
        <GameWrapper statusName={undefined}>
          <Ended
            data={{ message: endedMessage }}
            onResume={
              openedInOtherTab
                ? () => {
                    setEndedMessage(null)
                    requestReconnect(false)
                  }
                : undefined
            }
          />
        </GameWrapper>
      </>
    )
  }

  const leaveDialog = (
    <AlertDialog
      gameTheme
      open={isLeaveDialogOpen}
      onOpenChange={(open) => {
        if (!open) {
          backConfirmation.reset?.()
        }
      }}
      onCloseAutoFocus={(event) => {
        event.preventDefault()
        const opener = leaveOpenerRef.current
        leaveOpenerRef.current = null
        if (
          opener?.isConnected &&
          opener !== document.body &&
          opener !== document.documentElement &&
          !(opener as { disabled?: boolean }).disabled
        ) {
          opener.focus({ preventScroll: true })
          if (document.activeElement === opener) {
            return
          }
        }
        document
          .querySelector<HTMLElement>('[data-audience="player"]')
          ?.focus({ preventScroll: true })
      }}
      title={t("game:leave.title")}
      description={t("game:leave.description")}
      confirmLabel={t("game:leave.confirm")}
      onConfirm={() => backConfirmation.proceed?.()}
    />
  )

  if (!status) {
    return (
      <>
        {gameStatusRegion}
        <LoadingScreen text={t("common:connecting")} />
        {leaveDialog}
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
  const experienceFinalResults =
    status.name === STATUS.FINISHED && experienceTransition?.mode !== "classic"
      ? experienceTransition?.resultsProjection
      : undefined
  const ownRow = experienceFinalResults && ownFinalResult(experienceFinalResults, player?.username)
  const showResultCard = !(
    experienceFinalResults?.playerRank && experienceFinalResults.displayResults?.length
  )

  return (
    <>
      {gameStatusRegion}
      <GameWrapper
        statusName={status.name}
        hidePlayerPoints={Boolean(experienceFinalResults && (ownRow || showResultCard))}
        contentTransitionKey={flowerBattleGameplay ? "flowerBattle" : undefined}
      >
        {flowerBattleGameplay && flowerBattlePlayerStatus && (
          <OptionalHud onMissing={reportMissingHud}>
            <FlowerBattlePlayerStatus
              status={flowerBattlePlayerStatus}
              season={flowerBattleSeason}
            />
          </OptionalHud>
        )}
        {pyramidPlayerStatus && (
          <OptionalHud onMissing={reportMissingHud}>
            <PyramidPlayerStatus
              playerStatus={pyramidPlayerStatus}
              maxStep={pyramidStepCount ?? 10}
            />
          </OptionalHud>
        )}
        {/* Pyramid item buttons (WP pyr-b-items-1, B1). Bound to the game status:
            players get no game:experience before the finale, that envelope is
            for the display. */}
        {pyramidPlayerStatus && status.name === STATUS.SELECT_ANSWER && (
          <OptionalHud onMissing={reportMissingHud}>
            <PyramidItemButtons phase={status.name} />
          </OptionalHud>
        )}
        {deepSeaPlayerStatus && (
          <OptionalHud onMissing={reportMissingHud}>
            <DeepSeaPlayerStatus
              playerStatus={deepSeaPlayerStatus}
              playerName={player?.username}
            />
          </OptionalHud>
        )}
        {/* Experience modes only: classic games get the same envelope, but
            PlayerFinished below already is their complete end screen. */}
        {experienceFinalResults && (
          <PlayerFinalResults
            projection={experienceFinalResults}
            ownRow={ownRow}
            endScreen={
              (status.data as CommonStatusDataMap["FINISHED"]).endScreen
            }
          />
        )}
        {votingWhileWaiting && waitAnswer && (
          <p
            className="text-center text-lg font-bold text-field-ink"
            data-testid={waitAnswer === "game:hud.answerSaved" ? "answer-submitted" : undefined}
          >
            {t(waitAnswer)}
          </p>
        )}
        {showPyramidConfidence && (
          <PyramidConfidenceSelector key={`confidence-${questionStates?.current}`} gameId={gameIdParam} />
        )}
        {CurrentComponent && !votingWhileWaiting && (
          <CurrentComponent
            // A reconnect can go straight to the question or result of a later round.
            key={status.name === STATUS.SELECT_ANSWER
              ? questionStates?.current
              : status.name === STATUS.SHOW_RESULT ? resultQuestionNumber.current : undefined}
            {...(status.name === STATUS.WAIT ? { waitAnswer } : {})}
            {...(CurrentComponent === Result ? { audience: "player", questionNumber: resultQuestionNumber.current } : {})}
            {...(status.name === STATUS.FINISHED
              ? {
                  showStandings: !experienceFinalResults?.displayResults?.length,
                  finalPoints: ownRow?.points,
                  showResultCard,
                }
              : {})}
            data={status.data as never}
          />
        )}
        {CurrentComponent && (
          <PluginRenderSlot status={status.name} data={status.data} />
        )}
        {/* FLB-T5: pre-gameplay bleibt vote-frei — gemountet wird bei Gameplay
            ODER vorliegendem Offer (die Offer-Phase hat keinen Gameplay-Status,
            WP 1358). */}
        {(flowerBattleGameplay || flowerBattlePowerup?.offer) &&
          flowerBattlePlayerStatus && (
            <FlowerPowerupVote
              mode="flowerBattle"
              offer={flowerBattlePowerup?.offer}
            />
          )}
        {/* FLB-1372: Target vote mountet bei Gameplay ODER vorliegender Selection
            (nach Vote-Submit, wenn die Phase nicht mehr als Gameplay gelten kann,
            muss der Dialog trotzdem sichtbar sein für die Ziel-Wahl). */}
        {(flowerBattleGameplay || targetVoteSelection) && flowerBattlePlayerStatus && (
          <TargetTeamVote
            mode="flowerBattle"
            selection={targetVoteSelection}
          />
        )}
      </GameWrapper>
      {leaveDialog}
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
  },
})
