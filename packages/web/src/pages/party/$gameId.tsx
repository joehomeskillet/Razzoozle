import { EVENTS } from "@razzoozle/common/constants"
import { STATUS } from "@razzoozle/common/types/game/status"
import type { FlowerBattlePlayerStatus as FlowerBattlePlayerStatusData } from "@razzoozle/common/types/game/socket"
import type { PyramidPlayerStatus as PyramidPlayerStatusData } from "@razzoozle/common/types/game/socket"
import Ended from "@razzoozle/web/features/game/components/states/Ended"
import GameWrapper from "@razzoozle/web/features/game/components/GameWrapper"
import PluginRenderSlot from "@razzoozle/web/features/game/components/PluginRenderSlot"
import FlowerPowerupVote from "@razzoozle/web/features/game/components/player/FlowerPowerupVote"
import TargetTeamVote from "@razzoozle/web/features/game/components/player/TargetTeamVote"
import { FlowerBattlePlayerStatus } from "@razzoozle/web/experiences/flower-battle/FlowerBattlePlayerStatus"
import { PyramidPlayerStatus } from "@razzoozle/web/experiences/pyramid/PyramidPlayerStatus"
import type { FlowerBattleSeasonHudState } from "@razzoozle/web/experiences/flower-battle/flower-battle-scene.types"
import {
  isPowerupType,
  type FlowerTeamView,
  type TargetVoteSelection,
} from "@razzoozle/web/features/game/components/player/flower-battle.types"
import {
  socketClient,
  useClockSync,
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { usePyramidPlayerStatusSync } from "@razzoozle/web/features/game/hooks/usePyramidPlayerStatusSync"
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
import Result from "@razzoozle/web/features/game/components/states/Result"
import { createFileRoute, useNavigate, useParams } from "@tanstack/react-router"
import { useEffect, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

const FLOWER_TEAM_VIEWS: FlowerTeamView[] = ["red", "blue", "green", "yellow"].map(
  (name) => ({
    name,
    effects: [],
    previousAttackerTeamId: undefined,
  }),
)

/**
 * Positive whitelist of Flower Battle gameplay phases. Only these statuses
 * show the compact player HUD even when the typed store is hydrated.
 * SHOW_ROOM and any unknown status return false.
 */
const FLOWER_BATTLE_GAMEPLAY_STATUSES: ReadonlySet<string> = new Set([
  STATUS.SHOW_QUESTION,
  STATUS.SELECT_ANSWER,
  STATUS.SHOW_RESULT,
  STATUS.PAUSED,
  STATUS.FINISHED,
])

/**
 * Explicit Flower Battle gameplay predicate: typed store presence AND a
 * recognised gameplay phase. Exported for focused route-integration tests.
 * SHOW_ROOM and unknown statuses always return false.
 */
export const isFlowerBattleGameplay = (
  statusName: string | null,
  flowerBattlePlayerStatus: FlowerBattlePlayerStatusData | null,
): boolean =>
  flowerBattlePlayerStatus != null &&
  statusName != null &&
  FLOWER_BATTLE_GAMEPLAY_STATUSES.has(statusName)

/** Exported for focused route-integration tests (WP-946-C3). */
export const PlayerGamePage = () => {
  const navigate = useNavigate()
  const { socket, isConnected } = useSocket()
  const { gameId: gameIdParam } = useParams({ from: "/party/$gameId" })
  const {
    status,
    setPlayer,
    setGameId,
    setStatus,
    reset,
    flowerBattlePlayerStatus,
    pyramidPlayerStatus,
    pyramidStepCount,
    hydratePyramidPlayerStatus,
    hydrateFlowerBattlePlayerStatus,
    receiveFlowerBattlePlayerStatus,
    clearFlowerBattlePlayerStatus,
    flowerBattlePowerup,
    receiveFlowerBattlePowerupOffered,
    receiveFlowerBattlePowerupSelected,
    receiveFlowerBattlePowerupApplied,
  } = usePlayerStore()
  const { setQuestionStates, setDisplayOrder } = useQuestionStore()
  const setLowLatencyActive = useLowLatencyStore((s) => s.setActive)
  const setAlreadyAnswered = useAnswerStore((s) => s.setAlreadyAnswered)
  const { t } = useTranslation()
  // PyramidClimb teamSteps LWW (WP-pyr-p6-b2 / conf-1 confidence follow-up).
  usePyramidPlayerStatusSync()

  // Drive UI-only clock sync while low-latency mode is active (no-op otherwise).
  useClockSync()

  // Last server sequence this client has seen, sent back on reconnect so the
  // server can detect a stale view. Defaults to undefined (normal mode / old
  // server simply ignores it). Held in a ref so updating it never re-renders.
  const lastServerSeqRef = useRef<number | undefined>(undefined)

  // Timeout ID for reconnect attempt. If SUCCESS_RECONNECT doesn't arrive within
  // a reasonable window (8s), the game is unavailable and we navigate home.
  const reconnectTimeoutRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  )

  // The host leaving (server emits the existing EVENTS.GAME.RESET via
  // notifyManagerGone) should land the player on the explanatory Ended
  // screen rather than a silent redirect. Holds the forwarded i18n key so
  // Ended can adapt its copy; null => game still live.
  const [endedMessage, setEndedMessage] = useState<string | null>(null)
  const [flowerBattleTeams, setFlowerBattleTeams] = useState(FLOWER_TEAM_VIEWS)
  const [flowerBattleSeason, setFlowerBattleSeason] = useState<
    FlowerBattleSeasonHudState | undefined
  >(undefined)

  useEvent("connect", () => {
    if (gameIdParam) {
      // Reuse the durable clientId (carried in the socket handshake auth) plus
      // the last server sequence so resume can show "answered" if appropriate.
      setGameId(gameIdParam)
      socket.emit(EVENTS.PLAYER.RECONNECT, {
        gameId: gameIdParam,
        playerToken:
          localStorage.getItem(`player_token:${gameIdParam}`) ?? undefined,
        lastServerSeq: lastServerSeqRef.current,
      })

      // Start a timeout for reconnect response. If the server doesn't confirm
      // the game exists within 8s, the game has been terminated and we should
      // bounce the player home.
      reconnectTimeoutRef.current = setTimeout(() => {
        navigate({ to: "/" })
        toast.error(
          t("errors:game.notFound", { defaultValue: "Spiel nicht gefunden" }),
        )
      }, 8000)
    }
  })

  useEvent(
    EVENTS.PLAYER.SUCCESS_RECONNECT,
    ({
      gameId: reconnectGameId,
      status: reconnectStatus,
      player,
      currentQuestion,
      // OPTIONAL — absent in normal mode; default to false so we never crash and
      // never wrongly lock a player out of answering.
      alreadyAnswered,
      // Flower Battle only (WP-946 R2). Classic/other modes omit the field —
      // clear explicitly so a prior Flower session cannot leak into Classic.
      flowerBattlePlayerStatus,
      // PyramidClimb only (WP-1306/pyws-1). Classic/other modes omit the field —
      // clear explicitly so a prior Pyramid session cannot leak into Classic.
      pyramidPlayerStatus,
    }) => {
      // #978: gameIdParam is authoritative. Reject a delayed foreign envelope
      // before clearing the timeout and before ANY store writes — otherwise
      // setGameId(reconnectGameId) makes hydrate's store match tautological.
      if (!isReconnectForActiveRoute(gameIdParam, reconnectGameId)) {
        return
      }

      // Reconnect succeeded for this route; clear the timeout.
      if (reconnectTimeoutRef.current !== undefined) {
        clearTimeout(reconnectTimeoutRef.current)
        reconnectTimeoutRef.current = undefined
      }

      setGameId(gameIdParam)
      setStatus(reconnectStatus.name, reconnectStatus.data)
      setPlayer(player)
      setQuestionStates(currentQuestion)
      // If the server says we already answered the current question, surface that
      // so the answer screen renders the answered/locked state instead of fresh
      // buttons. ?? false keeps normal-mode behaviour untouched.
      setAlreadyAnswered(gameIdParam, alreadyAnswered ?? false)

      // Guarded hydrate (WP-946-C1-R1): expected id is the route gameIdParam
      // (authoritative after the match above); clears on absent (Classic) or
      // payload mismatch so no stale/foreign Flower state can survive.
      hydrateFlowerBattlePlayerStatus(flowerBattlePlayerStatus, gameIdParam)
      hydratePyramidPlayerStatus(pyramidPlayerStatus, gameIdParam)
    },
  )

  // Personalized FlowerBattle status (WP-946-C1). Store applies gameId +
  // questionIndex guards; route gameId is the expected match key.
  useEvent(EVENTS.FLOWER_BATTLE.PLAYER_STATUS, (payload) => {
    if (!gameIdParam) {
      return
    }
    receiveFlowerBattlePlayerStatus(payload, gameIdParam)
  })

  // FlowerBattle power-up vote bridge (WP-946-C4, FLB-T5). All gameId + own-team
  // gating lives in the store actions (fail-closed); the route only forwards
  // the authoritative route gameId and, for SELECTED, derives fallback
  // anchors.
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
    setFlowerBattleTeams(
      payload.teams.map((team) => ({
        name: team.name,
        effects: team.effects.map((effect) => effect.kind),
        previousAttackerTeamId: team.previousAttackerTeamId,
      })),
    )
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

  // Victory ends every vote window server-side without a further APPLIED —
  // drop lingering offer/selection so a locked modal cannot cover the result.
  useEvent(EVENTS.FLOWER_BATTLE.GAME_COMPLETED, (_payload) => {
    if (!gameIdParam) {
      return
    }
    clearFlowerBattlePlayerStatus()
    setFlowerBattleSeason(undefined)
    receiveFlowerBattlePowerupApplied({ gameId: gameIdParam }, gameIdParam)
  })

  useEvent(EVENTS.GAME.STATUS, ({ name, data }) => {
    if (name in GAME_STATE_COMPONENTS) {
      // Capture displayOrder when a new question arrives for shuffled answers.
      if (name === STATUS.SHOW_QUESTION) {
        const questionData = data as {
          displayOrder?: number[]
        }
        setDisplayOrder(questionData?.displayOrder)
        // Defense-in-depth: a new question is dispositive — playability must win
        // over a possibly-hung vote overlay. Force-clear offer/selection via
        // the same call shape the GAME_COMPLETED handler uses, independent of
        // whether the proper close/apply event ever arrived (fixed-but-could-
        // recur lost-server-event class of bug, owner-reported).
        receiveFlowerBattlePowerupApplied({ gameId: gameIdParam }, gameIdParam)
      }

      // Detect low-latency mode from the presence of server-timing anchors and
      // track the latest server sequence. All reads optional/guarded so a
      // normal-mode (anchor-less) payload is a no-op here.
      if (name === STATUS.SELECT_ANSWER) {
        const anchored = data as {
          serverSeq?: number
          serverNowMs?: number
          answerDeadlineAtServerMs?: number
        }

        if (
          typeof anchored?.serverNowMs === "number" ||
          typeof anchored?.answerDeadlineAtServerMs === "number"
        ) {
          setLowLatencyActive(true)
        }

        if (typeof anchored?.serverSeq === "number") {
          lastServerSeqRef.current = anchored.serverSeq
        }

        // A fresh question always clears any prior "already answered" lock.
        setAlreadyAnswered(gameIdParam, false)
      }

      setStatus(name, data)
    }
  })

  useEvent(EVENTS.GAME.RESET, (message) => {
    // Clear the live-game stores either way; the manager-gone signal is the
    // expected "host closed the room" case, so show the calm Ended view
    // instead of bouncing the player home with an error toast. Genuine error
    // resets (kicked / not-found / expired / duplicate host) still redirect.
    if (reconnectTimeoutRef.current !== undefined) {
      clearTimeout(reconnectTimeoutRef.current)
      reconnectTimeoutRef.current = undefined
    }

    reset()
    setQuestionStates(null)

    if (message === "errors:game.managerDisconnected") {
      setEndedMessage(message)
      return
    }

    navigate({ to: "/" })
    toast.error(t(message))
  })

  // Clean up reconnect timeout on disconnect to prevent stale timeouts.
  useEffect(() => {
    if (!isConnected && reconnectTimeoutRef.current !== undefined) {
      clearTimeout(reconnectTimeoutRef.current)
      reconnectTimeoutRef.current = undefined
    }
  }, [isConnected])

  if (!gameIdParam) {
    return null
  }

  const CurrentComponent =
    status && isKeyOf(GAME_STATE_COMPONENTS, status.name)
      ? GAME_STATE_COMPONENTS[status.name]
      : null

  // Host ended/left the room: render the explanatory Ended screen. Placed
  // before the `!status` guard so it survives the store reset above.
  if (endedMessage) {
    return (
      <GameWrapper statusName={undefined}>
        <Ended data={{ message: endedMessage }} />
      </GameWrapper>
    )
  }

  if (!status) {
    return null
  }

  // WP-946-C3 + #982: gameplay chrome only with typed store status AND a real
  // gameplay phase. Join/start/wait/prepared keep classic chrome + statusName
  // keys even when the store was already hydrated (WP-946-C1-R1).
  const flowerBattleGameplay = isFlowerBattleGameplay(
    status.name,
    flowerBattlePlayerStatus,
  )

  const powerupSelection = flowerBattlePowerup?.selection
  const targetVoteSelection: TargetVoteSelection | null =
    powerupSelection && isPowerupType(powerupSelection.optionId)
      ? { ...powerupSelection, optionId: powerupSelection.optionId }
      : null

  return (
    <GameWrapper
      statusName={status.name}
      // Stable key keeps plant/HUD/answer subtree mounted across SELECT_ANSWER,
      // answers_locked (SHOW_RESPONSES), resolution (SHOW_RESULT), and finish.
      contentTransitionKey={flowerBattleGameplay ? "flowerBattle" : undefined}
      hidePlayerTopbar={flowerBattleGameplay}
    >
      {flowerBattleGameplay && flowerBattlePlayerStatus && (
        <FlowerBattlePlayerStatus
          status={flowerBattlePlayerStatus}
          season={flowerBattleSeason}
        />
      )}
      {pyramidPlayerStatus && (
        <PyramidPlayerStatus
          playerStatus={pyramidPlayerStatus}
          maxStep={pyramidStepCount ?? 10}
        />
      )}
      {CurrentComponent && (
        <CurrentComponent
          {...(CurrentComponent === Result ? { audience: "player" } : {})}
          data={status.data as never}
        />
      )}
      {CurrentComponent && (
        <PluginRenderSlot status={status.name} data={status.data} />
      )}
      {flowerBattleGameplay && flowerBattlePlayerStatus && (
        <>
          <FlowerPowerupVote
            mode="flowerBattle"
            offer={flowerBattlePowerup?.offer}
          />
          <TargetTeamVote
            mode="flowerBattle"
            selection={targetVoteSelection}
            teams={flowerBattleTeams}
            ownTeamName={flowerBattlePlayerStatus.teamId ?? ""}
          />
        </>
      )}
    </GameWrapper>
  )
}

export const Route = createFileRoute("/party/$gameId")({
  component: PlayerGamePage,
  onLeave: ({ params: { gameId } }) => {
    socketClient.emit(EVENTS.PLAYER.LEAVE, { gameId })
    // Drop Flower status on route leave so a sequential Classic game cannot
    // retain prior Flower Battle state (WP-946-C1).
    usePlayerStore.getState().clearFlowerBattlePlayerStatus()
  },
})
