import type {
  Hotspot,
  ManagerRecap,
  Player,
  PlayerRecap,
  QuestionMedia,
  QuestionType,
  RoundRecapAward,
  SequencingItem,
  TeamStanding,
} from "@razzoozle/common/types/game"
import type { LeaderboardMode, TeamCount } from "@razzoozle/common/types/game/socket"
import type { DisplayLobbyPlayer } from "../../../../../rust/protocol/bindings/DisplayLobbyPlayer"
import type { LobbyTeamMember } from "../../../../../rust/protocol/bindings/LobbyTeamMember"

export type { DisplayLobbyPlayer }

export const STATUS = {
  // NOTE: the literal type is widened to include "PAUSED" (runtime value is
  // unchanged) so existing web records keyed off STATUS.* (e.g. MANAGER_SKIP_BTN,
  // indexed by a raw Status) keep typechecking before WP-WEB-QR-PAUSE adds a
  // real PAUSED branch. Additive/back-compat only.
  SHOW_ROOM: "SHOW_ROOM" as "SHOW_ROOM" | "PAUSED",
  SHOW_START: "SHOW_START",
  SHOW_PREPARED: "SHOW_PREPARED",
  SHOW_QUESTION: "SHOW_QUESTION",
  SELECT_ANSWER: "SELECT_ANSWER",
  SHOW_RESULT: "SHOW_RESULT",
  SHOW_RESPONSES: "SHOW_RESPONSES",
  // Host and display interstitial between reveal and leaderboard or finale.
  SHOW_ROUND_RECAP: "SHOW_ROUND_RECAP",
  SHOW_LEADERBOARD: "SHOW_LEADERBOARD",
  FINISHED: "FINISHED",
  WAIT: "WAIT",
  PAUSED: "PAUSED",
} as const

export type Status = (typeof STATUS)[keyof typeof STATUS]

export interface DropPinRevealData {
  imageUrl: string
  hotspots: Hotspot[]
  hotspotSpace?: "image" | "frame"
  playerPin?: { x: number; y: number }
}

export interface CommonStatusDataMap {
  SHOW_START: { time: number; subject: string; questionCount?: number }
  SHOW_PREPARED: { totalAnswers: number; questionNumber: number; type?: QuestionType }
  SHOW_QUESTION: {
    question: string
    bonus?: boolean
    practice?: boolean
    // Answer TEXTS only (no solutions/correct — anti-cheat). Display-only for the
    // presenter big-screen tiles; absent for slider questions (no discrete answers).
    answers?: string[]
    // Optional permutation of answer indices when randomizeAnswers is enabled.
    // Absent for slider questions or when randomize is off. Lets the client render
    // tiles in displayOrder while keeping canonical indices for scoring.
    displayOrder?: number[]
    media?: QuestionMedia
    cooldown: number
    submittedBy?: string
  }
  SELECT_ANSWER: {
    question: string
    bonus?: boolean
    practice?: boolean
    answers?: string[]
    // Same permutation as in SHOW_QUESTION, so a player who reconnects into the
    // open question sees the same tile order.
    displayOrder?: number[]
    media?: QuestionMedia
    time: number
    timeLimit?: false
    totalPlayer: number
    // Answers given so far. Only in the state a reconnecting player gets.
    answeredCount?: number
    // Slider questions (no `correct` here — must not leak to players)
    type?: QuestionType
    min?: number
    max?: number
    step?: number
    unit?: string
    // Sentence-builder questions: shuffled word chips (no solution info).
    shuffledChunks?: string[]
    // Sequencing questions: shuffled items (no solution info).
    shuffledItems?: SequencingItem[]
    // Wortarten questions: sentence text and tokens with POS set for tagging
    sentence?: string
    tokens?: string[]
    posSet?: string[]
    // Wortarten: indices of tokens that are disabled (not scored/clickable).
    disabledTokens?: number[]
    // Fill-blank: text segments around slots (len === slotOptions.length + 1).
    segments?: string[]
    // Fill-blank: option lists only (correctIndex stripped — anti-cheat).
    slotOptions?: string[][]
    // Matching: label + options only (correctIndex stripped).
    matchItems?: Array<{ label: string; options: string[] }>
    // Drop-pin coordinate space. Absent means a legacy zone on the letterbox.
    hotspotSpace?: "image" | "frame"
    // Low-latency mode: server-authoritative timing anchors. All OPTIONAL —
    // absent in normal mode and ignored by old clients. Client uses these only
    // to drive the countdown/UI (never for scoring — scoring is server-side).
    serverSeq?: number
    serverNowMs?: number
    questionStartAtServerMs?: number
    answerDeadlineAtServerMs?: number
    submittedBy?: string
  }
  SHOW_RESULT: {
    correct: boolean
    correctIndices?: number[]
    responses?: number[]
    message: string
    points: number
    myPoints: number
    rank: number
    aheadOfMe: string | null
    // Bonus / streak display
    streak?: number
    streakBonus?: boolean
    bonus?: boolean
    practice?: boolean
    firstCorrect?: boolean
    firstCorrectBonus?: number
    poll?: boolean
    // A part of the answer was right, also in practice questions (0 points).
    // `message` stays "game:wrong" for tabs that do not know the flag.
    partial?: boolean
    achievements?: string[]
    // Sum of per-achievement bonus points unlocked this round (already folded
    // into `myPoints`). Present only when > 0; absent/0 in the shipped default.
    bonusPoints?: number
    // Total players in this game, so the client can suppress a hollow "1st
    // place" label in a solo (single-player) game (W1-D FIX 2).
    playerCount?: number
    // The revealed correct answer for the round, shown on the wrong-answer
    // screen. Present only when applicable (never for poll/correct).
    correctAnswer?: string
    // Sentence-builder: authored correct order, revealed after the round.
    correctChunks?: string[]
    // Fill-blank: correct option label per slot (additive; old clients ignore).
    correctOptions?: string[]
    // Matching: correct option label per left item (additive).
    correctMatches?: string[]
    correctMatchPairs?: [left: string, right: string][]
    // Drop-pin: primary correct hotspot index (additive).
    correctHotspotIndex?: number
    dropPin?: DropPinRevealData
    // Sequencing: correct order and items, revealed after the round.
    correctOrder?: string[]
    items?: SequencingItem[]
    // Wortarten: per-token reveal pairs (word + assigned POS), disabled tokens
    // excluded. OPTIONAL + additive; old clients ignore it.
    correctTokenPos?: { token: string; pos: string }[]
    // Auto-mode: ms until the screen auto-advances, so the client can render a
    // local countdown. OPTIONAL — present only while auto-mode is on and an
    // advance is armed; absent (manual mode / old clients ignore it) otherwise.
    autoAdvanceMs?: number
    // Per-round recap awards (fastest finger, first correct, streak, …). OPTIONAL
    // + additive: up to 3 awards computed server-side per round; old clients
    // ignore it. Same value on every player's SHOW_RESULT (game-wide highlights).
    roundRecap?: RoundRecapAward[]
    // Scoring mode used in this game ('speed' for time-decay, 'accuracy' for
    // full base points on correct). OPTIONAL/additive; old clients ignore it.
    scoringMode?: "speed" | "accuracy"
    // Word-cloud and brainstorm: normalized text -> count aggregation (additive).
    textResponses?: Record<string, number>
  }
  WAIT: {
    text: string
    teamMode?: boolean
    teamCount?: TeamCount
    // Present only when the server assigns the team. Omitted for self-select
    // and for snapshots from before the field existed, so old phones keep the picker.
    teamAssignment?: "self" | "auto"
    // This player's team while assignment is automatic. Omitted otherwise.
    teamId?: string
    // The other players who have a team, only the own team while assignment is
    // automatic. Omitted while nobody has one.
    teamRoster?: LobbyTeamMember[]
  }
  PAUSED: { reason?: string }
  FINISHED: {
    subject: string
    playerCount?: number
    quizId?: string
    studyAllowed?: boolean
    top: Player[]
    rank?: number
    teamStandings?: TeamStanding[]
    // Post-game recap / awards (WP-A). OPTIONAL + filled DIFFERENTLY per
    // recipient: the manager emit carries a `ManagerRecap` (the full awards list
    // for the big screen), the per-player emit carries a `PlayerRecap` (this
    // player's own card + the single award they won). Old clients ignore it.
    recap?: ManagerRecap | PlayerRecap
    // Auto-mode flag echoed on the end-game screen so the client knows whether
    // the host auto-advanced through the game. OPTIONAL (old clients ignore it).
    autoMode?: boolean
    // Host-selected end-screen render mode (W1-M2 SelectedModes snapshot),
    // echoed to both manager (Podium) and player (PlayerFinished) so they can
    // branch their render: "full" (unchanged), "top3" (podium/leaderboard
    // limited to 3), "private" (player sees only their own result; manager
    // still sees the full leaderboard). OPTIONAL — absent for old
    // clients/games created before the snapshot existed (treat as "full").
    endScreen?: "full" | "top3" | "private"
  }
}

interface ManagerExtraStatus {
  SHOW_ROOM: { text: string; inviteCode?: string; totalPlayers?: number; lobbyPlayers?: DisplayLobbyPlayer[]; teamCount?: TeamCount }
  SHOW_RESPONSES: {
    question: string
    responses: Record<number, number>
    solutions: number[]
    answers: string[]
    media?: QuestionMedia
    // Slider result
    type?: QuestionType
    correct?: number
    correctAnswer?: string
    unit?: string
    averageGuess?: number
    // Type-answer result (manager-only — never sent to players). Normalized
    // text -> count, the authored accepted answers, and the comparison mode.
    textResponses?: Record<string, number>
    acceptedAnswers?: string[]
    matchMode?: "exact" | "normalized" | "fuzzy"
    // Sentence-builder result reveal (manager-only; same authored order as
    // player SHOW_RESULT.correctChunks after answers are closed).
    correctChunks?: string[]
    // Sequencing: correct order and items (manager-only).
    correctOrder?: string[]
    items?: SequencingItem[]
    // Wortarten: per-token reveal pairs (word + assigned POS), disabled tokens
    // excluded. OPTIONAL + additive; old clients ignore it.
    correctTokenPos?: { token: string; pos: string }[]
    // Fill-blank: correct option label per slot (additive; old clients ignore).
    correctOptions?: string[]
    // Matching: correct option label per left item (additive).
    correctMatches?: string[]
    correctMatchPairs?: [left: string, right: string][]
    // Drop-pin: primary correct hotspot index (additive).
    correctHotspotIndex?: number
    dropPin?: Omit<DropPinRevealData, "playerPin">
    // Optional authored text before, between and after the fill-blank solutions.
    segments?: string[]
    // Per-round recap awards (same as players see on SHOW_RESULT) so the
    // manager can display the round highlights during answer statistics.
    // OPTIONAL + additive.
    roundRecap?: RoundRecapAward[]
  }
  // Full-screen interstitial on the host and display. Phones see inline awards.
  SHOW_ROUND_RECAP: { roundRecap: RoundRecapAward[]; round?: number }
  SHOW_LEADERBOARD: {
    oldLeaderboard: Player[]
    leaderboard: Player[]
    view?: LeaderboardMode
    teamStandings?: TeamStanding[]
    // Auto-mode: ms until the leaderboard auto-advances to the next question, so
    // the client can render a local countdown. OPTIONAL — present only while
    // auto-mode is on and an advance is armed; absent otherwise.
    autoAdvanceMs?: number
    // Per-round recap awards (same array the players get on SHOW_RESULT) so the
    // manager big-screen can show the round highlights. OPTIONAL + additive.
    roundRecap?: RoundRecapAward[]
  }
}

export type PlayerStatusDataMap = CommonStatusDataMap

export type ManagerStatusDataMap = CommonStatusDataMap & ManagerExtraStatus

export type StatusDataMap = PlayerStatusDataMap & ManagerStatusDataMap
