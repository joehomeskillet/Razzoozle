import { EVENTS, type Team } from "@razzoozle/common/constants"
import type {
  SoundSlot,
  SubmissionCategory,
  ThemeSlot,
} from "@razzoozle/common/constants"
import type {
  AIProviderConfig,
  AISettingsPublic,
  AITestResult,
} from "@razzoozle/common/types/ai"
import type { CatalogEntry } from "@razzoozle/common/types/catalog"
import type {
  EndGamePayload,
  GameResult,
  GamesDataPayload,
  GameUpdateQuestion,
  Player,
  Question,
  Quizz,
  QuizzWithId,
  SharedResult,
} from "@razzoozle/common/types/game"
import type {
  ExperienceTransition,
  FlowerBattleSeasonState,
  PyramidItemCounts,
} from "@razzoozle/common/types/game/experience"
import type { Status, StatusDataMap } from "@razzoozle/common/types/game/status"
import type { DeepSeaPlayerStatus } from "../../../../../rust/protocol/bindings/DeepSeaPlayerStatus"
import type { DisplayLobbyPlayers } from "../../../../../rust/protocol/bindings/DisplayLobbyPlayers"
import type { JoinBlocked } from "../../../../../rust/protocol/bindings/JoinBlocked"
import type { LeaderboardMode } from "../../../../../rust/protocol/bindings/LeaderboardMode"
import type { LeaderboardPlayer } from "../../../../../rust/protocol/bindings/LeaderboardPlayer"
import type { PlayerItemGranted } from "../../../../../rust/protocol/bindings/PlayerItemGranted"
import type { StartWarningReason } from "../../../../../rust/protocol/bindings/StartWarningReason"
import type { PlayerItemResult } from "../../../../../rust/protocol/bindings/PlayerItemResult"
import type { PlayerSelectConfidence } from "../../../../../rust/protocol/bindings/PlayerSelectConfidence"
import type { PlayerUpdateLeaderboard } from "../../../../../rust/protocol/bindings/PlayerUpdateLeaderboard"
import type { ManagerConfig } from "@razzoozle/common/types/manager"
import type { Submission, SubmissionDecisionAck } from "@razzoozle/common/types/submission"
import type {
  Theme,
  ThemeRevision,
  ThemeTemplate,
} from "@razzoozle/common/types/theme"
import type { MediaMeta } from "@razzoozle/common/types/media"
import type { InstalledPlugin } from "@razzoozle/common/validators/plugin"
import type { Server as ServerIO, Socket as SocketIO } from "socket.io"

export type { DeepSeaPlayerStatus, JoinBlocked, LeaderboardPlayer, PlayerItemGranted, PlayerItemResult }

export type Server = ServerIO<ClientToServerEvents, ServerToClientEvents>

export type Socket = SocketIO<ClientToServerEvents, ServerToClientEvents>

export interface MessageWithoutStatus<T = unknown> {
  gameId?: string
  data: T
}

/**
 * Where the host is in the final awards. `step` counts the cards from 0, then
 * the final cue, then the podium.
 */
export interface RecapProgress {
  round?: number
  step: number
  paused: boolean
}

export interface MessageGameId {
  gameId?: string
  // v2.0 host-token auth: the manager attaches its server-minted host token on every
  // control emit so the server can verify game ownership. Optional for backward-compat.
  hostToken?: string
  // E-11rev (WP #878/#879): host override after a soft START_WARNING — re-emitting
  // START_GAME with `confirmed: true` skips the soft start gate.
  confirmed?: boolean
  // The screen (status name) and question the host clicked on. The server drops
  // a command that arrives after the game has moved on.
  screen?: string
  questionIndex?: number
}

export interface SocketAuthPayload {
  /** Durable client identity, persisted across sessions for reconnect binding. */
  clientId: string
  /** Token for satellite (Raspberry Pi kiosk) authentication, optional for normal clients. */
  satelliteToken?: string
  /** Session token from HTTP /api/login, optional for manager-authenticated flows. */
  sessionToken?: string
}

/** Socket Security-Train #281 Verified Role */
export type VerifiedRole = 'Unauthenticated' | 'Manager' | 'Player' | 'Display'

export interface HandlerCtx {
  socketId: string
  verifiedRole: VerifiedRole
  currentPin?: string
  userId?: string
  capabilities: Set<string>
}

// ---- Mode selection types (W1-M2) ----

export type EndScreen = 'full' | 'top3' | 'private'

/** How players get a team in team-mode games (WP #952). Default server-side: `self`. */
export type TeamAssignment = 'self' | 'auto'

export interface PlayerTeamStanding {
  rank: number
  points: number
  teamAhead?: Team
}

/** Experience presentation mode (WP #876). Mirrors the rust ExperienceMode binding; clamped server-side against the experienceModesEnabled allow-list. */
export type ExperienceMode = 'classic' | 'pyramidClimb' | 'deepSeaEscape' | 'flowerBattle'

export type { LeaderboardMode }
export type TeamCount = 2 | 3 | 4

export interface SelectedModes {
  scoringMode?: 'speed' | 'accuracy'
  teamMode?: boolean
  klassen?: boolean
  endScreen?: EndScreen
  roundRecap?: boolean
  /** Per-game participant cap. None or 0 = unlimited (up to server ceiling of 200). Validated and clamped server-side. */
  participantCap?: number
  /** Experience presentation mode (WP #876). Omitted = classic default on server. */
  experienceMode?: ExperienceMode
  /** Team assignment: players pick (`self`) or server auto-balances on join (`auto`). Default `self`. */
  teamAssignment?: TeamAssignment
  leaderboard?: LeaderboardMode
  timeLimit?: boolean
  teamCount?: TeamCount
}

// ---- Class-mode LIVE join types (Wave 1B) ----

/** Manager class list row (`class:data`). `active` defaulted true since migration 021. */
export interface Class {
  id: number
  name: string
  createdAt: string
  active: boolean
  studentCount?: number
  labelIds?: number[]
  /** Admin unfiltered view only — disambiguates same-named classes across owners. */
  ownerName?: string
}

export interface RosterEntry {
  studentId: number
  displayName: string
  alreadyJoined: boolean
}

export interface EmojiPinSetEntry {
  emoji: string
  label: string
}

/** Manager student list row (`class:allStudentsData`). `active` defaulted true since migration 022. */
export interface Student {
  id: number
  displayName: string
  firstName?: string | null
  lastName?: string | null
  pin?: string
  classes: Array<{ id: number; name: string }>
  birthdate: string | null
  active: boolean
}

export interface CreateStudentPayload {
  displayName?: string;
  firstName?: string;
  lastName?: string;
  classIds?: number[];
  birthdate?: string;
  /** Stable for one student. A repeat with the same id returns the same student. */
  requestId?: string;
}

export interface StudentCreatedData {
  id: number;
  displayName: string;
  firstName?: string;
  lastName?: string | null;
  pin: string;
  labels: string[];
  symbols: string[];
  classes: Array<{id: number; name: string}>;
  birthdate: string | null;
}

export interface StudentPinData {
  studentId: number;
  pin: string;
  labels: string[];
  symbols: string[];
}

export interface PinRegenerated {
  studentId: number;
  pin: string;
  labels: string[];
  symbols: string[];
}


export interface UpdateStudentPayload {
  id: number;
  displayName?: string;
  firstName?: string | null;
  lastName?: string | null;
  classIds?: number[];
  birthdate?: string | null;
}

export interface AllStudentsData {
  students: Array<{
    id: number;
    displayName: string;
    firstName?: string | null;
    lastName?: string | null;
    pin?: string;
    classes: Array<{id: number; name: string}>;
    birthdate: string | null;
    active: boolean;
  }>;
}

/** One id that failed a student bulk op (missing / not owned). Wire reason is always `"not_found"`. */
export interface StudentBulkFailedEntry {
  id: number
  reason: "not_found"
}

/** One id skipped on bulk assign (already enrolled). */
export interface StudentBulkSkippedEntry {
  id: number
  reason: "already_member"
}

export interface StudentBulkResult {
  succeeded: number[]
  failed: StudentBulkFailedEntry[]
}

export interface StudentBulkAssignResult {
  succeeded: number[]
  skipped: StudentBulkSkippedEntry[]
  failed: StudentBulkFailedEntry[]
}



// ---- Low-latency mode contracts (all OPTIONAL / additive) ----------------

// Why a server may accept or reject a submitted answer. Server-authoritative;
// the client only displays it. `ok` = counted, everything else = not counted.
export type AnswerAckReason =
  | "ok"
  | "duplicate"
  | "too_late"
  | "invalid_question"
  | "invalid_answer"

// The server's verdict on one tapped answer, for every answer with a
// clientMessageId.
export interface AnswerAck {
  accepted: boolean
  reason: AnswerAckReason
  // Server receive timestamp (Date.now()). Authoritative scoring clock.
  serverReceivedAtMs: number
  // Echoes the per-tap id so the client can match ack ↔ submit (idempotency).
  clientMessageId?: string
}

// ---- Observability (low-latency health) ----------------------------------

// Kinds of client-measured sample the client can report to the server. RTT and
// clock-offset come from the clock-sync burst; ack latency is the time from a
// player tapping an answer to receiving its server ack. These are measured on
// the CLIENT (a one-way server ping has no observable round-trip), so the
// client reports them and the server aggregates per room for the host widget.
export type MetricKind = "rtt" | "clockOffset" | "answerAck"

// Client → server sample report. `value` is milliseconds. OPTIONAL/additive —
// only sent while low-latency mode is active; ignored by the server otherwise.
export interface MetricsReport {
  kind: MetricKind
  value: number
}

// One percentile bucket of a rolling sample buffer. Nulls mean "no samples yet"
// (the widget renders those as "—"). `count` is the live buffer size.
export interface MetricPercentiles {
  p50: number | null
  p95: number | null
  count: number
}

// Server → host compact health snapshot. Structural mirror of the server's
// metrics.snapshot() return — kept here as the wire contract so the common
// layer (and the web widget) can type it without importing from packages/socket.
export interface MetricsHealthSnapshot {
  rtt: MetricPercentiles
  clockOffset: MetricPercentiles
  answerAck: MetricPercentiles
  reconnectCount: number
  // Rejected-answer counts grouped by AnswerAckReason (only non-zero reasons).
  rejected: Record<string, number>
}

// ---- FlowerBattle mode (WP #927 domain contract, SEC-01 vote gate) ---------

// Hand-mirrored from rust/protocol/bindings (ts-rs) — the repo pattern is
// hand-mirrored TS types, never direct bindings imports. Rust u64 fields are
// plain numbers on the JSON wire (same convention as answerDeadlineAtServerMs).
export type FlowerBattlePhase =
  | "start"
  | "greeting"
  | "role_assignment"
  | "preparation"
  | "round1"
  | "round2"
  | "round3"
  | "voting"
  | "results"
  | "end"

export type FlowerBattleEffect =
  | { kind: "sunbeam"; expiresAfterQuestionId: number }
  | { kind: "umbrella_shield"; remainingQuestions: number }
  | { kind: "acid_rain"; sourceTeamId: string; expiresAfterQuestionId: number }
  | { kind: "locust_swarm"; sourceTeamId: string; expiresAfterQuestionId: number }

export interface FlowerBattleBackground {
  seed: string
  recipeVersion: number
}

export interface FlowerBattleTeamState {
  name: string
  members: string[]
  hp: number
  shield: number
  effects: FlowerBattleEffect[]
  sunPoints: number
  /** Points per offer. Zero disables the meter. Absent means three. */
  sunPointsTarget?: number
  previousAttackerTeamId?: string
}

export interface PowerupOffer {
  id: string
  /** Comma-joined string of exactly 3 power-up ids — never an array. */
  offerType: string
  /** Server epoch ms. */
  expiresAt: number
}

/** S2C `game:flowerBattle:powerupOffered` — mirrors rust/protocol PowerupOffered. */
export interface PowerupOffered {
  gameId: string
  teamId: string
  offer: PowerupOffer
}

/** S2C `game:flowerBattle:powerupSelected` — mirrors rust/protocol PowerupSelected. */
export interface PowerupSelected {
  gameId: string
  teamId: string
  offerId: string
  /** Index into the active offer option list. */
  optionIndex: number
  optionId: string
  /** Server epoch ms — deadline of the resolved vote, not the emit time. */
  selectedAtServerMs: number
  /** Present only while a target vote is open for this selection. */
  targetVote?: PowerupTargetVote
}

/** Open target vote — mirrors rust/protocol PowerupTargetVote. */
export interface PowerupTargetVote {
  /** Server epoch ms — votes after this are rejected. */
  deadlineAtServerMs: number
  candidates: PowerupTargetCandidate[]
}

/** One opposing team in a target vote — mirrors rust/protocol PowerupTargetCandidate. */
export interface PowerupTargetCandidate {
  teamId: string
  /** Umbrella shield active — still a legal target. */
  shielded: boolean
  /** False when the anti-repeat rule or an active negative effect blocks this team. */
  selectable: boolean
}

/** S2C `game:flowerBattle:powerupVoteAck` — mirrors rust/protocol PowerupVoteAck. */
export interface PowerupVoteAck {
  clientMessageId: string
  accepted: boolean
  /** Only on denial; "vote_closed" means no vote is open any more. */
  reason?: string
  battleRevision: string
  voteId?: string
}

/**
 * Stable wire shape for the power-up application result — mirrors
 * rust/protocol PowerupAppliedResult (internally tagged `kind`).
 */
export type PowerupAppliedResult =
  | { kind: "fertilizer"; growthStage: number }
  | { kind: "status"; teamId: string; effect: FlowerBattleEffect }
  | { kind: "restored_idempotent" }

/** S2C `game:flowerBattle:powerupApplied` — mirrors rust/protocol PowerupApplied. */
export interface PowerupApplied {
  gameId: string
  sourceTeamId: string
  optionId: string
  /** Absent for self-buffs (fertilizer / sunbeam / umbrella_shield). */
  targetTeamId?: string
  applied: PowerupAppliedResult
}

export interface FlowerBattleState {
  phase: FlowerBattlePhase
  teams: FlowerBattleTeamState[]
  background: FlowerBattleBackground
  powerups: PowerupOffer[]
  season?: FlowerBattleSeasonState
}

/** Personalized authoritative FlowerBattle state for one player socket. */
export interface FlowerBattlePlayerStatus {
  gameId: string
  /** Server-issued monotonic LWW ticket encoded as a canonical u64 decimal. */
  revision: string
  questionIndex: number
  teamId: string | null
  growthStage: number
  maxGrowthStage: number
  sunPoints: number
  /** Points per offer. Zero disables the meter. Absent means three. */
  sunPointsTarget?: number
  activeEffects: FlowerBattleEffect[]
  victoryResolved: boolean
  winnerTeamIds: string[]
  isWinner: boolean
}

/** Personalized PyramidClimb status for one player (WP-1306/pyws-1). */
export interface PyramidPlayerStatus {
  gameId: string
  teamId: string | null
  /** Mirrors `PyramidPayload.step_count` — client can render step progress without waiting for broadcast. */
  stepCount: number
  /** Same field semantics as `PyramidTeamState` for the player's own team. */
  rank: number
  score: number
  step: number
  delta: number
  answeredCount: number
  memberCount: number
  itemCounts: PyramidItemCounts
  /** Teams this player may push down now (ids only: above step 0, not the own team). */
  targetTeamIds: string[]
}

/** Legacy server payload from earlier FlowerBattle completions. */
export interface FlowerBattleGameCompletedLegacy {
  teams: FlowerBattleTeamState[]
}

/** Canonical server payload for completed games in #999 contract. */
export interface FlowerBattleGameCompleted {
  gameId: string
  winnerTeamIds: string[]
}

export type FlowerBattleGameCompletedEvent =
  | FlowerBattleGameCompletedLegacy
  | FlowerBattleGameCompleted

/** C2S `player:flowerBattle:submitPowerupVote` — mirrors PowerupVotePayload. */
export interface FlowerBattlePowerupVote {
  gameId: string
  /** Index into the active offer's option list, not the power-up id string. */
  optionIndex: number
  /** Server-minted per-player secret from game:successJoin / localStorage (SEC-01). */
  playerToken: string
  /** Echoed in PowerupVoteAck. */
  clientMessageId?: string
  /** Offer the player voted on. Omitted by tabs opened before this field. */
  offerId?: string
}

/**
 * Item identity on the wire (WP p0-add-items-skeleton). Hand-mirrored from
 * `rust/protocol/bindings/ItemTypeId.ts` (ts-rs generated). Wire-stable:
 * adding a new variant is a backwards-incompatible change (R23). Tests
 * for this type live alongside it; see
 * `razzoozle_protocol::player::tests::test_player_item_apply_*`.
 */
export type ItemTypeId = "skip" | "push-down"

/**
 * C2S `player:item:apply` — hand-mirrored from
 * `rust/protocol/bindings/PlayerItemApply.ts` (ts-rs generated). SEC-01:
 * `playerToken` required (same gate as FlowerBattle / PyramidConfidence).
 * `targetTeamId` is optional and only meaningful for `push-down` (skip
 * ignores it). `questionIndex` is the zero-based question on screen when the
 * item was tapped; the server refuses it once another question is open.
 */
export interface PlayerItemApply {
  gameId: string
  questionIndex: number
  itemId: ItemTypeId
  targetTeamId?: string
  playerToken: string
}

/** C2S `player:flowerBattle:submitPowerupTargetVote` — mirrors TargetVotePayload. */
export interface FlowerBattleTargetVote {
  gameId: string
  /** The target team's `name` — one of the fixed team colors. */
  targetTeamId: string
  /** SEC-01, same gate as FlowerBattlePowerupVote. */
  playerToken: string
  /** Echoed in PowerupVoteAck. */
  clientMessageId?: string
  /** Offer the selection came from. Omitted by tabs opened before this field. */
  offerId?: string
}

export interface ServerToClientEvents {
  connect: () => void
  disconnect: () => void

  // Game events
  [EVENTS.GAME.STATUS]: (_data: {
    name: Status
    data: StatusDataMap[Status]
  }) => void
  [EVENTS.GAME.SUCCESS_ROOM]: (_data: {
    gameId: string
    inviteCode?: string
    requireIdentifier?: boolean
    klassen?: boolean
    roster?: RosterEntry[]
    joinBlocked?: JoinBlocked
  }) => void
  [EVENTS.GAME.SUCCESS_JOIN]: (_data: {gameId: string; playerToken?: string}) => void
  [EVENTS.GAME.TOTAL_PLAYERS]: (_count: number) => void
  // `minutes`: wait until the next attempt, only with errors:game.createLimit.
  // `inviteCode`: the PIN this player:join was refused for.
  // `retryAfterSeconds`: the remaining class PIN lock, as in assignment login.
  [EVENTS.GAME.ERROR_MESSAGE]: (
    _message: string,
    _params?: { minutes?: number; inviteCode?: string; retryAfterSeconds?: number },
  ) => void
  [EVENTS.GAME.START_COOLDOWN]: () => void
  [EVENTS.GAME.COOLDOWN]: (_count: number) => void
  // `_gameId` is set when a game ends for everyone in it.
  [EVENTS.GAME.RESET]: (_message: string, _gameId?: string, _retainedGameId?: string) => void
  [EVENTS.GAME.TEAM_STANDING]: (_data: PlayerTeamStanding) => void
  [EVENTS.GAME.UPDATE_QUESTION]: (_data: {
    current: number
    total: number
  }) => void
  [EVENTS.GAME.PLAYER_ANSWER]: (_count: number) => void
  // Experience-mode event family (WP #876/#877). Own envelope, not GAME.STATUS
  // — content-free phase/progress only, broadcast to the display room.
  [EVENTS.EXPERIENCE.TRANSITION]: (_data: ExperienceTransition) => void

  // FlowerBattle mode events (WP #927 / #999). POWERUP_* envelopes mirror
  // rust/protocol/bindings (PowerupOffered / PowerupSelected / PowerupApplied).
  [EVENTS.FLOWER_BATTLE.SNAPSHOT]: (_data: FlowerBattleState) => void
  [EVENTS.FLOWER_BATTLE.ROUND_RESOLVED]: (_data: {
    round: number
    teams: FlowerBattleTeamState[]
  }) => void
  [EVENTS.FLOWER_BATTLE.POWERUP_OFFERED]: (_data: PowerupOffered) => void
  [EVENTS.FLOWER_BATTLE.POWERUP_SELECTED]: (_data: PowerupSelected) => void
  [EVENTS.FLOWER_BATTLE.POWERUP_APPLIED]: (_data: PowerupApplied) => void
  [EVENTS.FLOWER_BATTLE.POWERUP_VOTE_ACK]: (_data: PowerupVoteAck) => void
  [EVENTS.FLOWER_BATTLE.GAME_COMPLETED]: (_data: FlowerBattleGameCompletedEvent) => void
  [EVENTS.FLOWER_BATTLE.PLAYER_STATUS]: (_data: FlowerBattlePlayerStatus) => void

  // Player events
  [EVENTS.PLAYER.SUCCESS_RECONNECT]: (_data: {
    gameId: string
    status: { name: Status; data: StatusDataMap[Status] }
    // teamId is null without a team, so that an outdated one goes away.
    player: { username: string; points: number; avatar?: string; teamId?: string | null }
    currentQuestion: GameUpdateQuestion
    // True if this player already answered or skipped the current question
    // (resume shows "answered" instead of re-enabling buttons).
    // OPTIONAL — client must default to false.
    alreadyAnswered?: boolean
    // With alreadyAnswered: the question was skipped, there is no answer.
    skipped?: boolean
    /** Optional personalized FlowerBattle state for reconnect-capable clients. */
    flowerBattlePlayerStatus?: FlowerBattlePlayerStatus
    /** Only this player's confirmed choice in the current vote. */
    flowerBattleVote?: { powerup: string } | { targetTeam: string }
    /** Optional personalized PyramidClimb state for reconnect-capable clients. */
    pyramidPlayerStatus?: PyramidPlayerStatus
    /** Optional personalized DeepSeaEscape state for reconnect-capable clients. */
    deepSeaPlayerStatus?: DeepSeaPlayerStatus
  }) => void
  [EVENTS.PLAYER.UPDATE_LEADERBOARD]: (_data: PlayerUpdateLeaderboard) => void
  // Verdict on a submitted answer, matched by its clientMessageId.
  [EVENTS.PLAYER.ANSWER_ACK]: (_ack: AnswerAck) => void

  [EVENTS.PLAYER.ITEM_GRANTED]: (_data: PlayerItemGranted) => void
  [EVENTS.PLAYER.ITEM_RESULT]: (_data: PlayerItemResult) => void
  [EVENTS.PLAYER.PYRAMID_STATUS]: (_data: PyramidPlayerStatus) => void
  [EVENTS.PLAYER.DEEP_SEA_STATUS]: (_data: DeepSeaPlayerStatus) => void

  // Manager events
  [EVENTS.MANAGER.AUTO_ADVANCE_STATUS]: (_data: {
    gameId: string
    screen: Status
    remainingMs: number
    deadlineAtServerMs: number
  }) => void
  [EVENTS.MANAGER.SUCCESS_RECONNECT]: (_data: {
    gameId: string
    hasControl: boolean
    autoMode?: boolean
    status: { name: Status; data: StatusDataMap[Status] }
    players: Player[]
    currentQuestion: GameUpdateQuestion
  }) => void
  [EVENTS.MANAGER.CONFIG]: (_config: ManagerConfig) => void
  [EVENTS.QUIZZ.DATA]: (_quizz: QuizzWithId & { updatedAt: string }) => void
  [EVENTS.MANAGER.GAME_CREATED]: (_data: {
    gameId: string
    inviteCode: string
    hostToken?: string
    teamCount?: TeamCount
    /** The number of the request it answers. Older servers send none. */
    requestId?: number
  }) => void
  [EVENTS.MANAGER.STATUS_UPDATE]: (_data: {
    status: Status
    data: StatusDataMap[Status]
  }) => void
  [EVENTS.MANAGER.NEW_PLAYER]: (_player: Player) => void
  [EVENTS.MANAGER.REMOVE_PLAYER]: (_playerId: string) => void
  [EVENTS.MANAGER.ERROR_MESSAGE]: (_message: string) => void
  [EVENTS.MANAGER.PLAYER_KICKED]: (_playerId: string) => void
  [EVENTS.MANAGER.UNAUTHORIZED]: () => void
  [EVENTS.MANAGER.PLAYER_RECONNECTED]: (_data: {
    id: string
    oldId: string
    username: string
  }) => void
  // Only teamSetupIncomplete requires confirmation. The other reasons are
  // notices sent while the server proceeds with the start.
  [EVENTS.MANAGER.START_WARNING]: (_payload: {
    gameId: string
    reason: StartWarningReason
    confirmedRequired?: boolean
    skipped?: number
    remaining?: number
    eligibleCount?: number
  }) => void
  // Manager plugin system (server -> client). Broadcast of the installed plugin
  // list whenever it changes (install / remove / config patch).
  [EVENTS.MANAGER.PLUGIN_CONFIG]: (_plugins: InstalledPlugin[]) => void
  // Media-manager events (server -> client)
  [EVENTS.MEDIA.DATA]: (_media: MediaMeta[]) => void
  // Older servers send no URL.
  [EVENTS.MEDIA.UPLOAD_SUCCESS]: (_data?: { url: string }) => void
  // loadFailed is only about the list that follows a write. After UPLOAD_SUCCESS, or
  // as the only answer to a DELETE, the write itself has succeeded.
  [EVENTS.MEDIA.ERROR]: (_message: string) => void

  // Theme events
  [EVENTS.MANAGER.THEME]: (_theme: Theme) => void
  [EVENTS.MANAGER.SET_THEME_SUCCESS]: (_theme: Theme) => void
  // Skeleton CSS/JS text-edit success (mirrors SET_THEME_SUCCESS).
  [EVENTS.MANAGER.SET_SKELETON_ASSET_SUCCESS]: (_data: {
    kind: "css" | "js"
  }) => void
  // Reset-to-default acknowledgement (the new default theme rides the THEME broadcast).
  [EVENTS.MANAGER.RESET_SKELETON_SUCCESS]: () => void
  [EVENTS.MANAGER.BACKGROUND_UPLOADED]: (_data: {
    slot: ThemeSlot
    path: string
  }) => void
  // Per-slot sound upload ack (mirrors BACKGROUND_UPLOADED). `assetRef` is the
  // served path the client writes into draft.sounds[slot].
  [EVENTS.MANAGER.SOUND_UPLOADED]: (_data: {
    slot: SoundSlot
    assetRef: string
  }) => void
  [EVENTS.MANAGER.THEME_ERROR]: (_message: string) => void

  // Theme-template events (server -> client). DATA carries the full
  // ThemeTemplate[] so the picker can apply a template without a second fetch.
  [EVENTS.THEME_TEMPLATE.DATA]: (_t: ThemeTemplate[]) => void
  [EVENTS.THEME_TEMPLATE.SAVE_SUCCESS]: () => void
  [EVENTS.THEME_TEMPLATE.ERROR]: (_m: string) => void

  // Running-games admin panel (server -> client): the full GameSummary[] list.
  [EVENTS.MANAGER.GAMES_DATA]: (_games: GamesDataPayload) => void

  // Question-submission events (feature #5)
  [EVENTS.MANAGER.SUBMISSIONS_DATA]: (_submissions: Submission[]) => void
  // The public form also receives its client id as an optional second argument.
  [EVENTS.MANAGER.SUBMISSION_ERROR]: (_message: string) => void
  [EVENTS.MANAGER.SUBMIT_SUCCESS]: (_reply?: { id: string | null }) => void
  [EVENTS.MANAGER.IMAGE_GENERATED]: (_data: { url: string }) => void
  [EVENTS.MANAGER.IMAGE_ERROR]: (_message: string) => void
  // #23 media pipeline (server -> client). EDIT_IMAGE + SUBMIT_UPLOAD_IMAGE
  // success reuse IMAGE_GENERATED {url}; errors reuse IMAGE_ERROR (string).
  [EVENTS.MANAGER.UPLOAD_IMAGE_SUCCESS]: (_data: { url: string }) => void
  [EVENTS.MANAGER.PROMPT_ENHANCED]: (_data: { prompt: string }) => void

  // Quizz events
  [EVENTS.QUIZZ.SAVE_SUCCESS]: (_data: { id: string; updatedAt: string }) => void
  [EVENTS.QUIZZ.UPDATE_SUCCESS]: (_data: { id: string; updatedAt: string }) => void
  [EVENTS.QUIZZ.DELETE_SUCCESS]: (_data: { id: string }) => void
  [EVENTS.QUIZZ.DUPLICATE_SUCCESS]: (_data: { id: string; sourceId: string }) => void
  [EVENTS.QUIZZ.ERROR]: (_message: string) => void

  // Catalog (question bank) — server → client
  // `_deletedId` is set when the list answers a DELETE. `_scope` is the area the
  // list covers; older servers do not name it.
  [EVENTS.CATALOG.DATA]: (
    _entries: CatalogEntry[],
    _deletedId?: string | null,
    _scope?: "own" | "global" | "all",
  ) => void
  [EVENTS.CATALOG.ADD_SUCCESS]: (_payload: {
    id?: string
    clientRef?: string
  }) => void
  // `_deleteId` is set when the error answers a DELETE. With loadFailed the entry
  // is deleted and only the list is missing.
  [EVENTS.CATALOG.ERROR]: (_message: string, _deleteId?: string) => void

  // AI provider config + generation — server → client. Settings carry only a
  // `keyConfigured` flag per provider (AISettingsPublic), never a secret.
  [EVENTS.AI.SETTINGS]: (_settings: AISettingsPublic) => void
  [EVENTS.AI.SET_SETTINGS_SUCCESS]: () => void
  [EVENTS.AI.TEST_RESULT]: (_result: AITestResult) => void
  [EVENTS.AI.QUESTION_GENERATED]: (_data: { question: Question }) => void
  [EVENTS.AI.DISTRACTORS_GENERATED]: (_data: { distractors: string[] }) => void
  [EVENTS.AI.QUIZ_GENERATED]: (_data: { quizz: Quizz; requestId?: string }) => void
  [EVENTS.AI.ERROR]: (_message: string, _requestId?: string) => void

  // Results events
  [EVENTS.RESULTS.DATA]: (_result: GameResult) => void
  [EVENTS.RESULTS.SHARED_DATA]: (_result: SharedResult) => void
  [EVENTS.RESULTS.SHARED_NOT_FOUND]: (_id: string) => void
  [EVENTS.RESULTS.BULK_DELETED]: (_outcome: { succeeded: string[]; failed: { id: string; reason: string }[] }) => void

  // Display (satellite) events
  [EVENTS.DISPLAY.REGISTERED]: (_data: { code: string; kept?: boolean }) => void
  // displayToken: only for a display paired by code, to come back on its own.
  [EVENTS.DISPLAY.PAIR_SUCCESS]: (_data: { gameId: string; displayToken?: string }) => void
  [EVENTS.DISPLAY.PAIR_ERROR]: (_message: string) => void
  [EVENTS.DISPLAY.MUTED]: (_data: { gameId: string; muted: boolean }) => void
  [EVENTS.DISPLAY.PAUSED]: (_data: { gameId: string; paused: boolean }) => void
  [EVENTS.DISPLAY.RECAP]: (_data: RecapProgress & { gameId: string }) => void
  [EVENTS.DISPLAY.LOBBY_PLAYERS]: (_data: DisplayLobbyPlayers) => void

  // WP-15 — display live status (manager-facing). lastPingAt is epoch seconds
  // (dayjs().unix()), matching DisplayPairing.createdAt; manager renders relative.
  [EVENTS.DISPLAY.STATUS]: (_data: {
    displays: { socketId: string; name: string; lastPingAt: number }[]
  }) => void

  // WP-18 — theme revisions. DATA carries full revisions; RESTORE_SUCCESS carries
  // the restored Theme so the UI can preview() it immediately (mirrors SET_THEME_SUCCESS).
  [EVENTS.THEME_REVISION.DATA]: (_r: ThemeRevision[]) => void
  [EVENTS.THEME_REVISION.RESTORE_SUCCESS]: (_theme: Theme) => void
  [EVENTS.THEME_REVISION.ERROR]: (_m: string) => void

  // Low-latency mode: UI-only clock sync. Server echoes the client's monotonic
  // send timestamp and adds its own wall clock so the client can derive offset.
  [EVENTS.CLOCK.PONG]: (_data: {
    clientSendMonoMs: number
    serverNowMs: number
  }) => void

  // Low-latency observability: compact health snapshot for the host widget.
  // Only emitted to a subscribed manager while low-latency mode is enabled.
  [EVENTS.METRICS.HEALTH]: (_snapshot: MetricsHealthSnapshot) => void

  // Per-user external AI credentials — server → client. STATUS is a
  // Record<providerId, boolean> (configured true/false), never a secret.
  // EXTERNAL_PROVIDERS carries the instance's configured text providers
  // filtered to external-only (no local/Ollama).
  [EVENTS.USER.AI_KEY_STATUS]: (_status: Record<string, boolean>) => void
  [EVENTS.USER.EXTERNAL_PROVIDERS]: (_data: {
    providers: AIProviderConfig[]
  }) => void

  // Class-roster manager (server -> client). Owner-scoped; wire contract mirrors
  // rust/server/src/socket/manager/classes.rs emits.
  [EVENTS.CLASS.DATA]: (_classes: Class[]) => void
  [EVENTS.CLASS.CREATE_SUCCESS]: (_class: { id: number; name: string }) => void
  [EVENTS.CLASS.UPDATE_SUCCESS]: () => void
  [EVENTS.CLASS.DELETE_SUCCESS]: (_data: { id: number }) => void
  [EVENTS.CLASS.STUDENT_ADDED]: (_student: { id: number; displayName: string; classId: number }) => void
  [EVENTS.CLASS.STUDENT_REMOVED]: (_data: { studentId: number }) => void
  [EVENTS.CLASS.STUDENT_UPDATED]: (_data: { id: number; displayName: string; firstName?: string | null; lastName?: string | null; birthdate: string | null }) => void
  [EVENTS.CLASS.STUDENTS_DATA]: (_data: { classId: number; students: Array<{ id: number; displayName: string; firstName?: string | null; lastName?: string | null; birthdate: string | null }> }) => void
  [EVENTS.CLASS.ERROR]: (_message: string) => void
  [EVENTS.CLASS.STUDENT_MOVED]: (_data: { studentId: number; classId: number; joinedAt: string }) => void
  [EVENTS.CLASS.REMOVED_FROM_CLASS]: (_data: { studentId: number; classId: number; studentDeleted: boolean }) => void
  [EVENTS.CLASS.STUDENT_CLASSES_DATA]: (_data: { studentId: number; classes: Array<{ id: number; name: string; joinedAt: string }> }) => void
  [EVENTS.CLASS.ALL_STUDENTS_DATA]: (_data: AllStudentsData) => void
  [EVENTS.CLASS.STUDENT_CREATED]: (_data: StudentCreatedData) => void
  [EVENTS.CLASS.STUDENT_PIN_DATA]: (_data: { studentId: number; pin: string; labels: string[] }) => void
  [EVENTS.CLASS.PINS_DATA]: (_data: {
    classId: number
    pins: Array<{ studentId: number; displayName: string; pin: string; active: boolean }>
  }) => void
  [EVENTS.CLASS.PIN_REGENERATED]: (_data: { studentId: number; pin: string; labels: string[] }) => void
  [EVENTS.CLASS.ACTIVE_SET]: (_data: { id: number; active: boolean }) => void
  [EVENTS.CLASS.BULK_ACTIVE_SET]: (_outcome: {
    succeeded: number[]
    failed: Array<{ id: number; reason: "not_found" }>
  }) => void
  [EVENTS.CLASS.BULK_DELETED]: (_outcome: {
    succeeded: number[]
    failed: Array<{ id: number; reason: "not_found" }>
  }) => void
  [EVENTS.CLASS.STUDENT_ACTIVE_SET]: (_data: { studentId: number; active: boolean }) => void
  [EVENTS.CLASS.BULK_STUDENT_ACTIVE_SET]: (_outcome: StudentBulkResult) => void
  [EVENTS.CLASS.BULK_STUDENT_DELETED]: (_outcome: StudentBulkResult) => void
  [EVENTS.CLASS.BULK_STUDENT_ASSIGNED]: (_outcome: StudentBulkAssignResult) => void
  [EVENTS.CLASS.BULK_STUDENT_REMOVED]: (_outcome: StudentBulkResult) => void

  // Global labels (server -> client)
  [EVENTS.LABEL.DATA]: (_data: { labels: Array<{ id: number; name: string; color: string }> }) => void
  [EVENTS.LABEL.ERROR]: (_message: string) => void
  [EVENTS.LABEL.ASSIGNED]: (_data: { entityType: "quizz" | "media" | "catalog" | "class"; entityId: string; labelIds: number[] }) => void
}

export interface ClientToServerEvents {
  // Manager actions
  [EVENTS.GAME.CREATE]: (_payload: string | { quizzId: string; selectedModes?: SelectedModes; classId?: number; requestId?: number }) => void
  [EVENTS.MANAGER.AUTH]: (_password: string) => void
  [EVENTS.MANAGER.RECONNECT]: (_message: {
    gameId: string
    // This tab's last confirmed connection, replaced if it still holds the host slot.
    previousSocketId?: string
    // Set by a second view of the same host. Omitting it still asks for the seat.
    displayOnly?: boolean
    // A first probe without a handoff must leave the recorded host's seat intact.
    preserveHost?: boolean
  }) => void
  [EVENTS.MANAGER.LEAVE]: (
    _message: { gameId: string } | { detachGameId: string },
  ) => void
  [EVENTS.MANAGER.KICK_PLAYER]: (_message: {
    gameId: string
    playerId: string
  }) => void
  [EVENTS.MANAGER.START_GAME]: (_message: MessageGameId) => void
  [EVENTS.MANAGER.SET_AUTO]: (_message: {
    gameId?: string
    auto: boolean
  }) => void
  // Sim mode: host adds N scripted bot opponents. Flat payload (matches
  // SET_AUTO), NOT a {data} envelope. Refused server-side unless RAHOOT_SIM_MODE.
  [EVENTS.MANAGER.ADD_BOTS]: (_message: {
    gameId?: string
    count: number
  }) => void
  /** Host rebalance of lobby teams (WP #952). Phase=ShowRoom only. */
  [EVENTS.MANAGER.BALANCE_TEAMS]: (_message: { gameId: string }) => void
  [EVENTS.MANAGER.ABORT_QUIZ]: (_message: MessageGameId) => void
  [EVENTS.MANAGER.NEXT_QUESTION]: (_message: MessageGameId) => void
  [EVENTS.MANAGER.SHOW_LEADERBOARD]: (_message: MessageGameId & {
    terminalView?: ExperienceTransition["terminalView"]
  }) => void
  // Host live-control (manager-auth-gated server-side). SKIP ends the question
  // early; ADJUST_TIMER shifts the remaining time by deltaSeconds (+ extend /
  // - shorten); REVEAL discloses the solution while the question is live.
  [EVENTS.MANAGER.SKIP_QUESTION]: (_message: MessageGameId) => void
  [EVENTS.MANAGER.ADJUST_TIMER]: (_message: {
    gameId?: string
    deltaSeconds: number
  }) => void
  [EVENTS.MANAGER.REVEAL_ANSWER]: (_message: MessageGameId) => void
  // The optional acknowledgement says whether the session is still signed in.
  [EVENTS.MANAGER.GET_CONFIG]: (
    ..._args: [] | [_ack: (_signedIn: boolean, _userId?: string) => void]
  ) => void
  [EVENTS.MANAGER.LOGOUT]: (_ack: (_revoked: boolean) => void) => void

  // Manager plugin system (client -> server, all manager-auth-gated server-side).
  // INSTALL ships a base64 ZIP (mirrors UPLOAD_BACKGROUND's data-carrying shape);
  // REMOVE / SET_CONFIG key by the manifest plugin id.
  [EVENTS.MANAGER.PLUGIN_INSTALL]: (_payload: { zipBase64: string }) => void
  [EVENTS.MANAGER.PLUGIN_REMOVE]: (_payload: { id: string }) => void
  [EVENTS.MANAGER.PLUGIN_SET_CONFIG]: (_payload: {
    id: string
    config: Record<string, unknown>
  }) => void

  // Question-submission actions (feature #5)
  [EVENTS.MANAGER.SUBMIT_QUESTION]: (_payload: unknown) => void
  [EVENTS.MANAGER.GENERATE_IMAGE]: (_payload: { prompt: string }) => void
  // #23 media pipeline (client -> server, public).
  [EVENTS.MANAGER.EDIT_IMAGE]: (_payload: {
    baseUrl: string
    prompt: string
  }) => void
  [EVENTS.MANAGER.SUBMIT_UPLOAD_IMAGE]: (_payload: {
    filename: string
    dataUrl: string
  }) => void
  [EVENTS.MANAGER.ENHANCE_PROMPT]: (_payload: { prompt: string }) => void
  [EVENTS.MANAGER.LIST_SUBMISSIONS]: () => void
  // Running-games admin panel (client -> server, auth-gated). LIST_GAMES has no
  // payload; END_GAME ends a game the requester OWNS.
  [EVENTS.MANAGER.LIST_GAMES]: () => void
  [EVENTS.MANAGER.END_GAME]: (_payload: EndGamePayload) => void
  [EVENTS.MANAGER.GET_RESULT_ID]: (
    _payload: { gameId: string },
    _ack: (_resultId: string | null) => void,
  ) => void
  [EVENTS.MANAGER.EDIT_SUBMISSION]: (_payload: {
    id: string
    version?: number
    question?: Question
    category?: SubmissionCategory | null
    submittedBy?: string | null
  }, _ack?: (_result: SubmissionDecisionAck) => void) => void
  [EVENTS.MANAGER.APPROVE_SUBMISSION]: (_payload: {
    id: string
    version?: number
    quizzId?: string
    toCatalog?: boolean
    newQuizTitle?: string
    tags?: string[]
  }, _ack?: (_result: SubmissionDecisionAck) => void) => void
  [EVENTS.MANAGER.REJECT_SUBMISSION]: (_payload: {
    id: string
    version?: number
    reason?: string
    category?: SubmissionCategory | null
  }, _ack?: (_result: SubmissionDecisionAck) => void) => void
  [EVENTS.MANAGER.REOPEN_SUBMISSION]: (_payload: {
    id: string
    version?: number
    keepInTarget?: boolean
  }, _ack?: (_result: SubmissionDecisionAck) => void) => void
  [EVENTS.MANAGER.DELETE_SUBMISSION]: (_payload: {
    id: string
    version?: number
  }, _ack?: (_result: SubmissionDecisionAck) => void) => void
  [EVENTS.MANAGER.CHECK_SUBMIT_LINK]: (
    _payload: { token: string },
    _ack: (_result: { ok: boolean } | { error: string }) => void,
  ) => void

  // Display (satellite) actions
  // WP-15 — let the display supply a label up-front (was () => void)
  [EVENTS.DISPLAY.REGISTER]: (_data?: { name?: string; displayToken?: string }) => void
  [EVENTS.DISPLAY.PAIR]: (_data: {
    code: string
    managerPassword: string
    gameId: string
  }) => void
  [EVENTS.DISPLAY.DISCONNECT]: (_data: { code: string }) => void
  // gameId: the game the display expects behind the PIN. PINs are reused, so an
  // old satellite link may name a different game.
  [EVENTS.DISPLAY.PIN_JOIN]: (_data: { pin: string; gameId?: string }) => void
  [EVENTS.DISPLAY.RECONNECT]: (_data: { gameId: string; token: string }) => void
  // Host only: the displays of the game follow the host's sound switch.
  [EVENTS.DISPLAY.SET_MUTED]: (_data: { gameId: string; muted: boolean; initialize?: boolean }) => void
  // Host only: the displays show the same card of the final awards.
  [EVENTS.DISPLAY.SET_RECAP]: (_data: RecapProgress & { gameId: string }) => void
  // WP-15 — display heartbeat (C2S). name optional; clamped server-side.
  [EVENTS.DISPLAY.PING]: (_data: { gameId: string; name?: string }) => void

  // WP-18 — theme revision actions (auth-gated server-side)
  [EVENTS.THEME_REVISION.LIST_REVISIONS]: () => void
  [EVENTS.THEME_REVISION.RESTORE_REVISION]: (_p: { id: string }) => void

  // Theme actions
  [EVENTS.MANAGER.GET_THEME]: () => void
  [EVENTS.MANAGER.SET_THEME]: (_theme: Theme & { resetCharacterMode?: true }) => void
  // Skeleton CSS/JS text edit (manager-auth-gated server-side). Writes the
  // file, toggles the matching *Enabled flag, bumps version, broadcasts THEME.
  [EVENTS.MANAGER.SET_SKELETON_ASSET]: (_payload: {
    kind: "css" | "js"
    content: string
  }) => void
  [EVENTS.MANAGER.RESET_SKELETON]: () => void
  [EVENTS.MANAGER.UPLOAD_BACKGROUND]: (_data: {
    slot: ThemeSlot
    dataUrl: string
  }) => void
  // Per-slot sound upload (mirrors UPLOAD_BACKGROUND). dataUrl is the audio file
  // as a data URL; the server transcodes/persists and acks via SOUND_UPLOADED.
  [EVENTS.MANAGER.UPLOAD_SOUND]: (_data: {
    slot: SoundSlot
    dataUrl: string
  }) => void

  // Theme-template actions (client -> server, auth-gated server-side)
  [EVENTS.THEME_TEMPLATE.LIST]: () => void
  [EVENTS.THEME_TEMPLATE.SAVE]: (_p: unknown) => void
  [EVENTS.THEME_TEMPLATE.DELETE]: (_p: { id: string }) => void

  // Quizz actions
  [EVENTS.QUIZZ.GET]: (_id: string) => void
  [EVENTS.QUIZZ.SAVE]: (_quizz: unknown) => void
  [EVENTS.QUIZZ.UPDATE]: (_data: Omit<QuizzWithId, "cover"> & { cover?: string | null; expectedUpdatedAt?: string }) => void
  [EVENTS.QUIZZ.DELETE]: (_id: string) => void
  [EVENTS.QUIZZ.DUPLICATE]: (_id: string) => void
  [EVENTS.QUIZZ.SET_ARCHIVED]: (_payload: {
    id: string
    archived: boolean
  }) => void

  // Catalog actions — client → server
  // `scope` is a server-side ownership filter (own | global | all — global =
  // no-owner entries). Optional: an old client omitting it keeps today's
  // role-default behaviour (own+global for a user, everything for an admin).
  [EVENTS.CATALOG.LIST]: (
    _payload?: { scope?: "own" | "global" | "all" },
  ) => void
  // `{ entry, clientRef }` can be repeated: a server either stores the clientRef
  // or refuses this form. The flat form is the one older servers understand.
  [EVENTS.CATALOG.ADD]: (_payload: unknown) => void
  [EVENTS.CATALOG.UPDATE]: (_payload: unknown) => void
  [EVENTS.CATALOG.DELETE]: (_payload: { id: string }) => void

  // AI actions — client → server (all auth-gated server-side)
  [EVENTS.AI.GET_SETTINGS]: () => void
  [EVENTS.AI.SET_SETTINGS]: (_payload: unknown, _ack: (saved: AISettingsPublic | null) => void) => void
  /** The acknowledgement says whether the key is stored. */
  [EVENTS.AI.SET_KEY]: (_payload: unknown, _ack: (saved: boolean) => void) => void
  [EVENTS.AI.TEST_PROVIDER]: (_payload: unknown) => void
  [EVENTS.AI.GENERATE_QUESTION]: (_payload: unknown) => void
  [EVENTS.AI.GENERATE_DISTRACTORS]: (_payload: unknown) => void
  [EVENTS.AI.GENERATE_QUIZ]: (_payload: { topic: string; count: number; language?: string; requestId?: string }) => void

  // Player actions
  [EVENTS.PLAYER.JOIN]: (_inviteCode: string) => void
  [EVENTS.PLAYER.LOGIN]: (
    _message: MessageWithoutStatus<{
      username: string
      avatar?: string
      // I2 — Privacy-first pseudonymous identifier (opt-in, guest-default).
      // Client supplies raw identifier string; server computes salted SHA-256 hash
      // IF the game config requireIdentifier is true. OPTIONAL — absent for guest play.
      identifier?: string
      // Wave 1B — Class-mode login (klassen). Student ID and emoji PIN for classroom roster join.
      // OPTIONAL — absent for non-klassen games. studentId identifies the student within the
      // class roster; emojiPin is a 4-element array of emoji strings copied verbatim from
      // the server-provided EMOJI_PIN_SET (never client-constructed).
      studentId?: number
      emojiPin?: string[]
    }>,
  ) => void
  // Player avatar selection/upload (generic id or data URL)
  [EVENTS.PLAYER.SET_AVATAR]: (_payload: unknown) => void
  [EVENTS.PLAYER.SELECT_TEAM]: (_payload: { teamId: string }) => void
  [EVENTS.PLAYER.SELECT_CONFIDENCE]: (_payload: PlayerSelectConfidence, _ack: (_accepted: boolean) => void) => void
  [EVENTS.PLAYER.RECONNECT]: (_message: {
    gameId: string
    playerToken?: string
    automatic?: boolean
    previousSocketId?: string
    reconnectSocketIds?: string[]
    // Low-latency mode: last server sequence the client saw, so resume can
    // detect a stale view. OPTIONAL — omitted by old/normal-mode clients.
    lastServerSeq?: number
  }) => void
  [EVENTS.PLAYER.LEAVE]: (_message: { gameId: string }) => void
  [EVENTS.PLAYER.SELECTED_ANSWER]: (
    _message: MessageWithoutStatus<{
      answerKey: number
      // Multiple-select: the set of selected option indices (answerKey is a sentinel).
      answerKeys?: number[]
      // Type-answer: the submitted free-text (answerKey is a sentinel).
      answerText?: string
      // Per-tap id, echoed in the ack. OPTIONAL — without it the server sends an
      // ack in low-latency mode only.
      clientMessageId?: string
      // SEC-04 — Server-minted per-player secret (aus SUCCESS_JOIN, localStorage
      // `player_token:${gameId}`). Server verlangt exakten Match für JEDE Antwort,
      // sobald der Spieler ein Token besitzt (alle regulär gejointen Spieler);
      // OPTIONAL nur für Legacy-Spieler ohne Token (Snapshot-Restores von vor SEC-04).
      playerToken?: string
      // Zero-based question the player saw. The server drops an answer that
      // arrives after the next question opened; without it nothing is checked.
      questionIndex?: number
    }>,
  ) => void

  // FlowerBattle power-up vote (WP #931 handler, UI: WP #941). FLAT payload,
  // no `data` envelope — mirrors rust/protocol PowerupVotePayload; playerToken
  // is required on the wire (SEC-01).
  [EVENTS.FLOWER_BATTLE.SUBMIT_POWERUP_VOTE]: (
    _payload: FlowerBattlePowerupVote,
  ) => void

  // FlowerBattle target-team vote after an acid_rain POWERUP_SELECTED (WP #931
  // handler, UI: WP #942) — mirrors rust/protocol TargetVotePayload.
  [EVENTS.FLOWER_BATTLE.SUBMIT_POWERUP_TARGET_VOTE]: (
    _payload: FlowerBattleTargetVote,
  ) => void

  // PyramidClimb item use (WP p0-add-items-skeleton). Skeleton: 1× skip +
  // 1× push-down per player per game. Server handler is a NO-OP stub for
  // now (rust/server/src/socket/items.rs); future wires to the engine.
  [EVENTS.PLAYER.ITEM_APPLY]: (_payload: PlayerItemApply) => void

  // Low-latency mode: UI-only clock sync ping (client monotonic clock).
  [EVENTS.CLOCK.PING]: (_data: { clientSendMonoMs: number }) => void

  // Low-latency observability: client reports a measured sample (RTT / offset /
  // ack latency). Folded into the reporter's own game room. OPTIONAL/additive.
  [EVENTS.METRICS.REPORT]: (_report: MetricsReport) => void
  // Low-latency observability: a manager opts in to health snapshots for its
  // own game. The server replies with periodic, throttled HEALTH snapshots.
  [EVENTS.METRICS.SUBSCRIBE]: (_message: MessageGameId) => void

  // Results actions
  [EVENTS.RESULTS.GET]: (_id: string) => void
  [EVENTS.RESULTS.DELETE]: (_id: string) => void
  [EVENTS.RESULTS.GET_SHARED]: (_id: string) => void
  [EVENTS.RESULTS.BULK_DELETE]: (_payload: { ids: string[] }) => void

  // Pause/resume (manager-owned, between-questions only — enforced server-side)
  [EVENTS.MANAGER.PAUSE_GAME]: (_message: { gameId?: string }) => void
  [EVENTS.MANAGER.RESUME_GAME]: (_message: { gameId?: string }) => void
  // Partial game-config patch (manager-auth-gated server-side)
  [EVENTS.MANAGER.SET_GAME_CONFIG]: (_payload: { teamMode?: boolean; lowLatencyEnabled?: boolean; joinLocked?: boolean; randomizeAnswers?: boolean; scoringMode?: "speed" | "accuracy"; klassenEnabled?: boolean; endScreenModes?: string; experienceModesEnabled?: string; flowerBattleTargetLevel?: number; flowerBattlePowerupsEnabled?: boolean; flowerBattleAcidRainEnabled?: boolean; flowerBattlePowerupThreshold?: number }) => void
  // Achievements config patch (manager-auth-gated server-side)
  [EVENTS.MANAGER.SET_ACHIEVEMENTS_CONFIG]: (_payload: {
    config: Record<
      string,
      {
        enabled?: boolean
        name?: string
        description?: string
        threshold?: number
      }
    >
  }) => void
  // Media-manager actions (client -> server, all auth-gated server-side)
  // `scope` — see EVENTS.CATALOG.LIST above (same own | global | all filter).
  [EVENTS.MEDIA.LIST]: (
    ...args:
      | [_payload?: { scope?: "own" | "global" | "all" }]
      | [_payload: { scope: "own" | "global" | "all" }, _ack: (reply: MediaMeta[] | string) => void]
  ) => void
  [EVENTS.MEDIA.UPLOAD]: (
    ...args: [_payload: unknown] | [_payload: unknown, _ack: (reply: true | string) => void]
  ) => void
  // The scope applies to the refreshed list for clients without an ack.
  [EVENTS.MEDIA.DELETE]: (
    ...args:
      | [_payload: { id: string; scope?: "own" | "global" | "all" }]
      | [_payload: { id: string }, _ack: (reply: true | string) => void]
  ) => void

  // Per-user external AI credentials (client -> server, require_user — every
  // user manages only their own keys, never admin-only).
  [EVENTS.USER.SET_AI_KEY]: (_payload: {
    providerId: string
    key: string
  }) => void
  [EVENTS.USER.GET_AI_KEY_STATUS]: () => void
  [EVENTS.USER.DELETE_AI_KEY]: (_payload: { providerId: string }) => void
  [EVENTS.USER.LIST_EXTERNAL_PROVIDERS]: () => void

  // Class-roster manager (client -> server). delete/removeStudent send a bare id
  // (Rust Data::<i64>); the rest send objects.
  [EVENTS.CLASS.LIST]: () => void
  [EVENTS.CLASS.CREATE]: (_payload: { name: string }) => void
  [EVENTS.CLASS.UPDATE]: (_payload: { id: number; name: string }) => void
  [EVENTS.CLASS.DELETE]: (_classId: number) => void
  [EVENTS.CLASS.ADD_STUDENT]: (_payload: { classId: number; displayName: string }) => void
  [EVENTS.CLASS.REMOVE_STUDENT]: (_studentId: number) => void
  [EVENTS.CLASS.UPDATE_STUDENT]: (_payload: UpdateStudentPayload) => void
  [EVENTS.CLASS.GET_STUDENTS]: (_classId: number) => void
  [EVENTS.CLASS.MOVE_STUDENT]: (_payload: { studentId: number; classId: number }) => void
  [EVENTS.CLASS.REMOVE_FROM_CLASS]: (_payload: { studentId: number; classId: number }) => void
  [EVENTS.CLASS.STUDENT_CLASSES]: (_payload: { studentId: number }) => void
  [EVENTS.CLASS.LIST_ALL_STUDENTS]: () => void
  [EVENTS.CLASS.CREATE_STUDENT]: (_payload: CreateStudentPayload) => void
  [EVENTS.CLASS.STUDENT_PIN]: (_payload: { studentId: number }) => void
  [EVENTS.CLASS.GET_PINS]: (_payload: { classId: number }) => void
  [EVENTS.CLASS.REGEN_PIN]: (_payload: { studentId: number }) => void
  [EVENTS.CLASS.SET_ACTIVE]: (_payload: { id: number; active: boolean }) => void
  [EVENTS.CLASS.BULK_SET_ACTIVE]: (_payload: { ids: number[]; active: boolean }) => void
  [EVENTS.CLASS.BULK_DELETE]: (_payload: { ids: number[] }) => void
  [EVENTS.CLASS.SET_STUDENT_ACTIVE]: (_payload: { studentId: number; active: boolean }) => void
  [EVENTS.CLASS.BULK_SET_STUDENT_ACTIVE]: (_payload: {
    studentIds: number[]
    active: boolean
  }) => void
  [EVENTS.CLASS.BULK_DELETE_STUDENT]: (_payload: { studentIds: number[] }) => void
  [EVENTS.CLASS.BULK_ASSIGN_STUDENT]: (_payload: {
    studentIds: number[]
    classId: number
  }) => void
  [EVENTS.CLASS.BULK_REMOVE_STUDENT]: (_payload: {
    studentIds: number[]
    classId: number
  }) => void

  // Global labels (client -> server)
  [EVENTS.LABEL.LIST]: () => void
  [EVENTS.LABEL.CREATE]: (_payload: { name: string; color?: string }) => void
  [EVENTS.LABEL.UPDATE]: (_payload: { id: number; name?: string; color?: string }) => void
  [EVENTS.LABEL.DELETE]: (_payload: { id: number }) => void
  [EVENTS.LABEL.ASSIGN]: (_payload: { entityType: "quizz" | "media" | "catalog" | "class"; entityId: string; labelIds: number[] }) => void

  // Common
  disconnect: () => void
}
