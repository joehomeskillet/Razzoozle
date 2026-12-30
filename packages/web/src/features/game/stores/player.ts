import { TEAMS } from "@razzoozle/common/constants"
import type { StatusDataMap } from "@razzoozle/common/types/game/status"
import type {
  PlayerTeamStanding,
  PowerupApplied,
  PowerupOffer,
  PowerupOffered,
  PowerupSelected,
  PowerupTargetVote,
  FlowerBattlePlayerStatus,
  PyramidPlayerStatus,
  DeepSeaPlayerStatus,
  JoinBlocked,
  RosterEntry,
} from "@razzoozle/common/types/game/socket"
import type {
  ExperienceTransition,
  PyramidTeamState,
} from "@razzoozle/common/types/game/experience"
import {
  createStatus,
  type Status,
} from "@razzoozle/web/features/game/utils/createStatus"
import { create, type StoreApi } from "zustand"

interface PlayerState {
  username?: string
  points?: number
  avatar?: string
  /** Own team as the server knows it. */
  teamId?: string | null
}

/** Latest SUCCESS_ROOM for the name step, including after Room unmounts. */
export interface PendingRoom {
  gameId: string
  klassen: boolean
  roster: RosterEntry[]
  requireIdentifier: boolean
  joinBlocked?: JoinBlocked
}

function toPendingRoom(
  gameId: string,
  room: Partial<PendingRoom>,
  set: StoreApi<PlayerStore<StatusDataMap>>["setState"],
): PendingRoom {
  const pendingRoom: PendingRoom = {
    gameId,
    klassen: Boolean(room.klassen),
    roster: Array.isArray(room.roster) ? room.roster : [],
    requireIdentifier: Boolean(room.requireIdentifier),
  }
  const { joinBlocked } = room
  if (joinBlocked !== undefined) {
    // Load Zod only when the server sends a hint and keep the name step available.
    void import("@razzoozle/common/validators/live-game").then(({ joinBlockedValidator }) => {
      const parsed = joinBlockedValidator.safeParse(joinBlocked)
      if (parsed.success) {
        set((state) => state.pendingRoom === pendingRoom
          ? { pendingRoom: { ...pendingRoom, joinBlocked: parsed.data } }
          : state)
      }
    }, () => {})
  }
  return pendingRoom
}

/**
 * Majority-locked power-up selection for this player's own team (WP #942
 * target vote). `optionId` stays the raw wire string — the route narrows it
 * via `isPowerupType` before building the UI's `TargetVoteSelection`.
 */
export interface FlowerBattlePowerupSelection {
  offerId: string
  optionId: string
  selectedAtServerMs: number
  /** Set only while the server holds a target vote open for this selection. */
  targetVote?: PowerupTargetVote
}

/**
 * Open power-up offer + locked selection for this player's own team
 * (WP-946-C4). Fed only by POWERUP_* S2C envelopes whose `teamId` matches the
 * personalized `flowerBattlePlayerStatus.teamId`; cleared on applied /
 * game-completed / join / reset.
 */
export interface FlowerBattlePowerupState {
  offer: PowerupOffer | null
  selection: FlowerBattlePowerupSelection | null
}

/**
 * Client-derived anchors for `receiveFlowerBattlePowerupSelected`.
 * The live rust emitter today sends all fields, but anchors keep compatibility
 * should emit gaps reappear.
 */
export interface FlowerBattlePowerupSelectedAnchors {
  fallbackOfferId: string | null
  localSelectedAtServerMs: number
}

interface PlayerStore<T> {
  gameId: string | null
  player: PlayerState | null
  status: Status<T> | null
  teamStanding: PlayerTeamStanding | null
  receiveTeamStanding: (payload: unknown) => void
  /** Latest GAME.TOTAL_PLAYERS (null = none yet). Leaving the game page resets it. */
  totalPlayers: number | null
  /** Last SUCCESS_ROOM payload for the name step. */
  pendingRoom: PendingRoom | null
  /**
   * Personalized FlowerBattle status for this player socket (WP-946-C1).
   * Null outside Flower Battle or after clear/reset/join/route leave.
   */
  flowerBattlePlayerStatus: FlowerBattlePlayerStatus | null

  /**
   * Personalized PyramidClimb status for this player (WP-1306/pyws-1).
   * Null outside PyramidClimb or after clear/reset/join/route leave.
   */
  pyramidPlayerStatus: PyramidPlayerStatus | null

  /**
   * Personalized DeepSeaEscape status for this player (WP-1307/dsws-1).
   * Null outside DeepSeaEscape or after clear/reset/join/route leave.
   */
  deepSeaPlayerStatus: DeepSeaPlayerStatus | null

  /**
   * Broadcast PyramidClimb team-climb projection (WP-pyr-p6-b2). Unlike
   * FlowerBattle there is no personalized per-player envelope in the frozen
   * wire contract (docs/design/pyramid-wps/contracts/wire-contract.md) — this
   * is the same `teamSteps` array every client in the room receives via
   * `game:experience` (mode "pyramidClimb"), LWW-guarded by the envelope's
   * own `revision`. Resolving "which entry is my team" needs a Rust
   * follow-up (a teamId on SUCCESS_RECONNECT.player or a dedicated
   * envelope) — deliberately out of scope here.
   */
  pyramidTeamSteps: PyramidTeamState[] | null
  pyramidStepCount: number | null
  pyramidRevision: number | null

  /**
   * Experience transition envelope for terminal views (final results, recap leaderboard).
   * Synced across all player routes (WP-FIN-SHELL). Null outside experience modes or after
   * clear/reset/join/route leave.
   */
  experienceTransition: ExperienceTransition | null


  /**
   * Changing the game id drops Flower status unless the stored Flower payload
   * already belongs to the new id (hard-reload: live status can arrive before
   * SUCCESS_RECONNECT sets the store gameId).
   */
  setGameId: (_gameId: string | null) => void

  /** Merges the reconnect snapshot, including the avatar when present. */
  setPlayer: (_state: PlayerState) => void
  login: (_username: string) => void
  /**
   * Called when SUCCESS_ROOM arrives. Sets gameId + player shell so the auth
   * page swaps Room → Username, and stashes room flags for Username to read
   * (SUCCESS_ROOM is not re-emitted after the swap).
   */
  join: (_gameId: string, _room?: Partial<PendingRoom> | null) => void
  setPendingRoom: (_gameId: string, _room: Partial<PendingRoom>) => void
  updatePoints: (_points: number) => void
  setAvatar: (_avatar: string) => void

  setStatus: <K extends keyof T>(_name: K, _data: T[K]) => void

  /** Own-team power-up vote state (WP-946-C4). */
  flowerBattlePowerup: FlowerBattlePowerupState

  /** Unconditional write. Guarded paths prefer hydrate/receive. */
  setFlowerBattlePlayerStatus: (_status: FlowerBattlePlayerStatus) => void
  /** Drop Flower status so Classic/next game cannot retain it. */
  clearFlowerBattlePlayerStatus: () => void
  /**
   * Reconnect hydrate (WP-946-C1-R1). Sets only when the payload's gameId
   * matches both expectedGameId and the store gameId; clears on absent or
   * mismatch so a Classic reconnect or foreign payload cannot retain/leak
   * Flower state. Same-game non-increasing revisions are ignored.
   */
  hydrateFlowerBattlePlayerStatus: (
    _status: FlowerBattlePlayerStatus | undefined,
    _expectedGameId: string,
  ) => void
  /**
   * Live `game:flowerBattle:playerStatus` path.
   * Accepts when payload.gameId equals routeGameId and store gameId is either
   * null (hard-reload before SUCCESS_RECONNECT) or already matches.
   * Same-game non-increasing revisions are ignored.
   */
  receiveFlowerBattlePlayerStatus: (
    _status: FlowerBattlePlayerStatus,
    _routeGameId: string,
  ) => void
  /**
   * Live `game:flowerBattle:powerupOffered` path. Stores the offer only when
   * the payload's gameId/teamId match the active route, store gameId, and the
   * current player's team.
   */
  receiveFlowerBattlePowerupOffered: (
    _payload: PowerupOffered,
    _routeGameId: string,
  ) => void
  /**
   * Live `game:flowerBattle:powerupSelected` path. Closes option vote and stores
   * target-selection data. Anchors support backfill if the emitter temporarily
   * omits fields.
   */
  receiveFlowerBattlePowerupSelected: (
    _payload: Omit<PowerupSelected, "offerId" | "selectedAtServerMs"> &
      Partial<Pick<PowerupSelected, "offerId" | "selectedAtServerMs">>,
    _routeGameId: string,
    _anchors: FlowerBattlePowerupSelectedAnchors,
  ) => void
  /**
   * Live `game:flowerBattle:powerupApplied` path. The event goes to the whole
   * room, so only the own team's effect for the active vote closes it. Without
   * `sourceTeamId` (game completed, next question) it clears unconditionally.
   */
  receiveFlowerBattlePowerupApplied: (
    _payload: Pick<PowerupApplied, "gameId"> &
      Partial<Pick<PowerupApplied, "sourceTeamId" | "optionId">>,
    _routeGameId: string,
  ) => void

  /**
   * Reconnect hydrate (WP-1306/pyws-1). Sets only when the payload's gameId
   * matches both expectedGameId and the store gameId; clears on absent or
   * mismatch so a Classic reconnect or foreign payload cannot retain/leak
   * Pyramid state.
   */
  hydratePyramidPlayerStatus: (
    _status: PyramidPlayerStatus | undefined,
    _expectedGameId: string,
  ) => void
  /** Drop Pyramid status so Classic/next game cannot retain it. */
  clearPyramidPlayerStatus: () => void

  /**
   * Reconnect hydrate (WP-1307/dsws-1). Sets only when the payload's gameId
   * matches both expectedGameId and the store gameId; clears on absent or
   * mismatch so a Classic reconnect or foreign payload cannot retain/leak
   * DeepSea state.
   */
  hydrateDeepSeaPlayerStatus: (
    _status: DeepSeaPlayerStatus | undefined,
    _expectedGameId: string,
  ) => void
  /** Drop DeepSea status so Classic/next game cannot retain it. */
  clearDeepSeaPlayerStatus: () => void

  /**
   * Live `game:experience` path (WP-pyr-p6-b2). Ignores transitions for any
   * other mode and same-game non-increasing revisions (LWW, mirrors
   * `shouldIgnoreRevision`).
   */
  receivePyramidExperienceTransition: (
    _transition: ExperienceTransition,
  ) => void
  /** Drop Pyramid status so Classic/next game cannot retain it. */
  clearPyramidTeamSteps: () => void

  /**
   * Experience transition setter (WP-FIN-SHELL). Updates the full envelope for terminal-view
   * routing and results projection access.
   */
  setExperienceTransition: (_transition: ExperienceTransition | null) => void

  reset: () => void
}

/** Shared empty vote state — never mutated, safe to reuse by reference. */
const NO_FLOWER_POWERUP: FlowerBattlePowerupState = {
  offer: null,
  selection: null,
}

const initialState = {
  gameId: null as string | null,
  player: null as PlayerState | null,
  status: null as Status<StatusDataMap> | null,
  teamStanding: null,
  totalPlayers: null as number | null,
  pendingRoom: null as PendingRoom | null,
  flowerBattlePlayerStatus: null as FlowerBattlePlayerStatus | null,
  pyramidPlayerStatus: null as PyramidPlayerStatus | null,
  deepSeaPlayerStatus: null as DeepSeaPlayerStatus | null,
  flowerBattlePowerup: NO_FLOWER_POWERUP,
  pyramidTeamSteps: null as PyramidTeamState[] | null,
  pyramidStepCount: null as number | null,
  pyramidRevision: null as number | null,
  experienceTransition: null as ExperienceTransition | null,
}

const CANONICAL_REVISION = /^(0|[1-9]\d*)$/

function parseRevision(revision: string): bigint | null {
  if (
    typeof revision !== "string" ||
    !CANONICAL_REVISION.test(revision)
  ) {
    return null
  }
  return BigInt(revision)
}

function shouldIgnoreRevision(
  current: FlowerBattlePlayerStatus | null,
  incoming: FlowerBattlePlayerStatus,
): boolean {
  const incomingRevision = parseRevision(incoming.revision)
  if (incomingRevision === null) {
    return true
  }
  if (!current || current.gameId !== incoming.gameId) {
    return false
  }

  const currentRevision = parseRevision(current.revision)
  return currentRevision !== null && incomingRevision <= currentRevision
}

/**
 * Fail-closed gate for team-scoped POWERUP_* envelopes:
 * payload must match route + store and the player's own team.
 */
function isOwnFlowerBattleEnvelope(
  state: {
    gameId: string | null
    flowerBattlePlayerStatus: FlowerBattlePlayerStatus | null
  },
  routeGameId: string,
  payloadGameId: string,
  payloadTeamId: string,
): boolean {
  if (payloadGameId !== routeGameId || payloadGameId !== state.gameId) {
    return false
  }
  const ownTeam = state.flowerBattlePlayerStatus?.teamId
  return ownTeam != null && ownTeam === payloadTeamId
}

/**
 * Fail-open gate for POWERUP_SELECTED (WP-21).
 * Accepts when gameId matches route+store.
 * If flowerBattlePlayerStatus has been hydrated, validates teamId.
 * If flowerBattlePlayerStatus is null (hard-reload before SUCCESS_RECONNECT),
 * trusts the server payload (fail-open) and logs a warning (R31).
 * Returns true if payload should be accepted, false if rejected.
 */
function shouldAcceptPowerupSelectedPayload(
  state: {
    gameId: string | null
    flowerBattlePlayerStatus: FlowerBattlePlayerStatus | null
  },
  routeGameId: string,
  payloadGameId: string,
  payloadTeamId: string,
): boolean {
  // Guard 1: gameId must match route + store (fail-closed)
  if (payloadGameId !== routeGameId || payloadGameId !== state.gameId) {
    console.warn(
      "[WP-21] PowerupSelected rejected: gameId mismatch",
      {
        routeGameId,
        payloadGameId,
        storeGameId: state.gameId,
      },
    )
    return false
  }

  const ownTeam = state.flowerBattlePlayerStatus?.teamId

  // Guard 2a: If flowerBattlePlayerStatus is null (not yet hydrated),
  // fail-open to server payload (WP-21: hard-reload before SUCCESS_RECONNECT)
  if (ownTeam === undefined) {
    console.warn(
      "[WP-21] PowerupSelected accepted with null flowerBattlePlayerStatus (hard-reload before hydration)",
      { payloadTeamId },
    )
    return true
  }

  // Guard 2b: If flowerBattlePlayerStatus exists, validate teamId (fail-closed)
  if (ownTeam !== payloadTeamId) {
    console.warn(
      "[WP-21] PowerupSelected rejected: teamId mismatch",
      { ownTeamId: ownTeam, payloadTeamId },
    )
    return false
  }

  return true
}

/**
 * LWW guard for `game:experience` (mirrors `shouldIgnoreRevision`). The
 * envelope's `revision` is a plain non-decreasing `number` (protocol:
 * `rust/protocol/src/experience.rs::ExperienceTransition.revision`, always
 * sent), unlike FlowerBattle's canonical-decimal-string ticket.
 */
function shouldIgnorePyramidRevision(
  currentRevision: number | null,
  incomingRevision: number | undefined,
): boolean {
  if (typeof incomingRevision !== "number" || !Number.isFinite(incomingRevision)) {
    return true
  }
  return currentRevision !== null && incomingRevision <= currentRevision
}

export const usePlayerStore = create<PlayerStore<StatusDataMap>>((set) => ({
  ...initialState,

  setGameId: (gameId) =>
    set((state) => {
      if (state.gameId === gameId) {
        return { gameId }
      }
      // Keep live Flower status when it already targets the new gameId
      // (live PLAYER_STATUS can beat SUCCESS_RECONNECT on hard-reload).
      const flower = state.flowerBattlePlayerStatus
      if (flower && flower.gameId === gameId) {
        return { gameId, teamStanding: null }
      }
      // A different game must not inherit Flower, Pyramid, or DeepSea status from the
      // prior one (Pyramid's and DeepSea's broadcast payloads carry no gameId of its own
      // to compare against, so they always clear here — no "keep" case).
      return {
        gameId,
        teamStanding: null,
        flowerBattlePlayerStatus: null,
        flowerBattlePowerup: NO_FLOWER_POWERUP,
        pyramidPlayerStatus: null,
        pyramidTeamSteps: null,
        pyramidStepCount: null,
        pyramidRevision: null,
        deepSeaPlayerStatus: null,
      }
    }),

  setPlayer: (player: PlayerState) =>
    set((state) => ({ player: { ...state.player, ...player } })),
  login: (username) =>
    set((state) => ({
      player: { ...state.player, username },
      pendingRoom: null,
    })),

  join: (gameId, room) => {
    const pendingRoom = room ? toPendingRoom(gameId, room, set) : null
    set((state) => ({
      gameId,
      player: { ...state.player, points: 0, teamId: undefined },
      teamStanding: null,
      pendingRoom,
      // New game must not inherit Flower, Pyramid, or DeepSea status from a prior session.
      flowerBattlePlayerStatus: null,
      flowerBattlePowerup: NO_FLOWER_POWERUP,
      pyramidPlayerStatus: null,
      pyramidTeamSteps: null,
      pyramidStepCount: null,
      pyramidRevision: null,
      deepSeaPlayerStatus: null,
    }))
  },

  setPendingRoom: (gameId, room) => set({ pendingRoom: toPendingRoom(gameId, room, set) }),

  updatePoints: (points) =>
    set((state) => ({
      player: { ...state.player, points },
    })),

  setAvatar: (avatar) =>
    set((state) => ({
      player: { ...state.player, avatar },
    })),

  setStatus: (name, data) => set({ status: createStatus(name, data), teamStanding: null }),

  receiveTeamStanding: (payload) => {
    if (!payload || typeof payload !== "object") return
    const { rank, points, teamAhead } = payload as PlayerTeamStanding
    if (!Number.isInteger(rank) || rank < 1 || rank > 2147483647 ||
        !Number.isInteger(points) || points < -2147483648 || points > 2147483647 ||
        (teamAhead !== undefined && !TEAMS.includes(teamAhead))) return
    set({ teamStanding: { rank, points, teamAhead } })
  },

  setFlowerBattlePlayerStatus: (status) =>
    set({ flowerBattlePlayerStatus: status }),

  clearFlowerBattlePlayerStatus: () =>
    set({
      flowerBattlePlayerStatus: null,
      flowerBattlePowerup: NO_FLOWER_POWERUP,
    }),

  hydrateFlowerBattlePlayerStatus: (status, expectedGameId) =>
    set((state) => {
      // Set only on a full match (payload ↔ expected ↔ store); otherwise
      // clear so absent (Classic) or mismatched state cannot survive.
      if (
        !status ||
        status.gameId !== expectedGameId ||
        status.gameId !== state.gameId
      ) {
        return {
          flowerBattlePlayerStatus: null,
          flowerBattlePowerup: NO_FLOWER_POWERUP,
        }
      }

      if (shouldIgnoreRevision(state.flowerBattlePlayerStatus, status)) {
        return state
      }

      return { flowerBattlePlayerStatus: status }
    }),

  hydratePyramidPlayerStatus: (status, expectedGameId) =>
    set((state) => {
      // Set only on a full match (payload ↔ expected ↔ store); otherwise
      // clear so absent (Classic) or mismatched state cannot survive.
      if (
        !status ||
        status.gameId !== expectedGameId ||
        status.gameId !== state.gameId
      ) {
        return { pyramidPlayerStatus: null }
      }

      // Every answer of any team sends a status. Most leave the own one unchanged.
      if (JSON.stringify(status) === JSON.stringify(state.pyramidPlayerStatus)) {
        return state
      }

      return { pyramidPlayerStatus: status }
    }),

  hydrateDeepSeaPlayerStatus: (status, expectedGameId) =>
    set((state) => {
      // Set only on a full match (payload ↔ expected ↔ store); otherwise
      // clear so absent (Classic) or mismatched state cannot survive.
      if (
        !status ||
        status.gameId !== expectedGameId ||
        status.gameId !== state.gameId
      ) {
        return { deepSeaPlayerStatus: null }
      }

      return { deepSeaPlayerStatus: status }
    }),

  clearPyramidPlayerStatus: () =>
    set({ pyramidPlayerStatus: null }),

  clearDeepSeaPlayerStatus: () =>
    set({ deepSeaPlayerStatus: null }),

  receiveFlowerBattlePowerupOffered: (payload, routeGameId) =>
    set((state) => {
      if (
        !isOwnFlowerBattleEnvelope(
          state,
          routeGameId,
          payload.gameId,
          payload.teamId,
        )
      ) {
        return state
      }

      return {
        flowerBattlePowerup: { offer: payload.offer, selection: null },
      }
    }),

  receiveFlowerBattlePowerupSelected: (payload, routeGameId, anchors) =>
    set((state) => {
      // WP-21: Use fail-open validation instead of strict guard.
      // Allows first emit to be processed even if flowerBattlePlayerStatus
      // hasn't been hydrated yet (hard-reload before SUCCESS_RECONNECT).
      if (
        !shouldAcceptPowerupSelectedPayload(
          state,
          routeGameId,
          payload.gameId,
          payload.teamId,
        )
      ) {
        return state
      }

      // Repeated without a target vote: the server closed the open one without
      // a target. End the countdown so the dialog reports it and closes.
      const current = state.flowerBattlePowerup.selection
      if (
        current?.targetVote &&
        !payload.targetVote &&
        current.offerId === payload.offerId
      ) {
        return {
          flowerBattlePowerup: {
            offer: null,
            selection: {
              ...current,
              targetVote: { ...current.targetVote, deadlineAtServerMs: 0 },
            },
          },
        }
      }

      return {
        flowerBattlePowerup: {
          offer: null,
          selection: {
            offerId:
              payload.offerId ??
              anchors.fallbackOfferId ??
              `selected-${Math.round(
                payload.selectedAtServerMs ?? anchors.localSelectedAtServerMs,
              )}`,
            optionId: payload.optionId,
            selectedAtServerMs:
              payload.selectedAtServerMs ?? anchors.localSelectedAtServerMs,
            ...(payload.targetVote ? { targetVote: payload.targetVote } : {}),
          },
        },
      }
    }),

  receiveFlowerBattlePowerupApplied: (payload, routeGameId) =>
    set((state) => {
      if (routeGameId !== state.gameId || payload.gameId !== state.gameId) {
        return state
      }
      const { offer, selection } = state.flowerBattlePowerup
      if (!offer && !selection) {
        return state
      }
      if (payload.sourceTeamId !== undefined) {
        const ownTeam = state.flowerBattlePlayerStatus?.teamId
        if (ownTeam != null && payload.sourceTeamId !== ownTeam) {
          return state
        }
        if (selection && payload.optionId !== selection.optionId) {
          return state
        }
      }
      return { flowerBattlePowerup: NO_FLOWER_POWERUP }
    }),

  receiveFlowerBattlePlayerStatus: (status, routeGameId) =>
    set((state) => {
      // Route is authoritative. Store gameId may still be null on hard-reload
      // before SUCCESS_RECONNECT; reject only a concrete foreign store id.
      if (status.gameId !== routeGameId) {
        return state
      }
      if (state.gameId !== null && status.gameId !== state.gameId) {
        return state
      }

      if (shouldIgnoreRevision(state.flowerBattlePlayerStatus, status)) {
        return state
      }

      return { flowerBattlePlayerStatus: status }
    }),

  receivePyramidExperienceTransition: (transition) =>
    set((state) => {
      if (transition.mode !== "pyramidClimb" || transition.payload?.mode !== "pyramid") {
        return state
      }
      const { data } = transition.payload
      if (!data?.teamSteps || typeof data.stepCount !== "number") {
        return state
      }
      if (shouldIgnorePyramidRevision(state.pyramidRevision, transition.revision)) {
        return state
      }

      return {
        pyramidTeamSteps: data.teamSteps,
        pyramidStepCount: data.stepCount,
        pyramidRevision: transition.revision ?? state.pyramidRevision,
      }
    }),

  clearPyramidTeamSteps: () =>
    set({
      pyramidTeamSteps: null,
      pyramidStepCount: null,
      pyramidRevision: null,
    }),

  setExperienceTransition: (experienceTransition) =>
    set({ experienceTransition }),

  reset: () => set(initialState),
}))
