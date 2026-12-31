/**
 * Zustand store for the offline solo-play state machine.
 *
 * States:
 *   idle       → loading → name → question → answering → result → (loop) → finished
 *
 * No socket. All interaction is via REST (/api/quizz/:id/solo, /check-answer,
 * /solo-score). An assignment runs through the same states on its own routes
 * (/api/assignment/:id/*) and never touches the browser storage: the next child
 * may use the same tab.
 */
import type {
  AssignmentAttemptState,
  AssignmentErrorBody,
  AssignmentStudentSession,
} from "@razzoozle/common/validators/assignment"
import type { assignmentApi, AssignmentApiError } from "@razzoozle/web/features/game/api/assignment"
import type { SequencingItem, SoloCheckAnswerResponse, SoloQuestion, SoloScoreEntry } from "@razzoozle/common/types/game"
import { mergeAchievementsConfig } from "@razzoozle/common/achievements"
import { storedNameIssues, trimWhiteSpace } from "@razzoozle/common/validators/storedName"
import { persistAchievements } from "@razzoozle/web/features/game/utils/achievementsStore"
import { fetchWithAuth } from "@razzoozle/web/lib/api"
import { v4 as uuid } from "uuid"
import { create } from "zustand"

// BOUNDED solo badges only. Solo is offline/stateless with NO manager config,
// so the streak thresholds come from the registry defaults
// (mergeAchievementsConfig({})), mirroring the server's solo check-answer path.
// Per-badge manager enable/threshold overrides are deliberately ignored solo.
// streak_3/5/10 fire when the running consecutive-correct streak EQUALS the
// configured threshold (same `=== threshold` semantics as round-manager).
// sharpshooter is server-computed
// and merged in from `response.achievements`.
const REGISTRY_DEFAULTS = mergeAchievementsConfig({})

function registryThreshold(id: string, fallback: number): number {
  return REGISTRY_DEFAULTS.find((a) => a.id === id)?.threshold ?? fallback
}

const STREAK_3 = registryThreshold("streak_3", 3)
const STREAK_5 = registryThreshold("streak_5", 5)
const STREAK_10 = registryThreshold("streak_10", 10)

/**
 * Streak badges unlocked at exactly this consecutive-correct count.
 * Mirrors round-manager's `streak === threshold` checks.
 */
function streakBadges(streak: number): string[] {
  const ids: string[] = []
  if (streak === STREAK_3) ids.push("streak_3")
  if (streak === STREAK_5) ids.push("streak_5")
  if (streak === STREAK_10) ids.push("streak_10")
  return ids
}

export type SoloPhase =
  | "idle"
  | "loading"
  | "name"
  | "question"
  | "answering"
  | "result"
  | "finished"

// #471: finishGame's outcome once the score POST comes back. "rejected" is a
// definitive server answer (403, deadline_passed/attempt_limit_reached in
// rust/server/src/http/solo.rs) — the run is over, nothing to retry.
// "network" means the request never got a server answer at all — unlike a
// rejection, trying again may succeed.
export type SubmitErrorReason = "deadline" | "attemptLimit" | "assignmentOpen" | "other"
export type SubmitError =
  | { kind: "rejected"; reason: SubmitErrorReason; status?: number }
  | { kind: "network" }

type StoredMode = "ranked" | "practice"
type SoloMode = StoredMode | "assignment"
type RejectedSubmission = Extract<SubmitError, { kind: "rejected" }>

// Cap the score POST so a hung request can be retried instead of leaving
// "sending" up.
export const SOLO_SCORE_TIMEOUT_MS = 15_000

// A quiz that does not load by then can be asked for again.
export const SOLO_LOAD_TIMEOUT_MS = 15_000

// check-answer is not a score. Past this the player keeps the entry and retries.
export const SOLO_CHECK_ANSWER_TIMEOUT_MS = 5_000

// The quiz is handed out as an assignment, so free play is closed until that ends.
const ASSIGNMENT_OPEN = "errors:assignments.assignment_open"
// The question of a continued run was deleted meanwhile. Only a new start helps.
const QUIZ_CHANGED = "errors:game.quizChanged"

/** Reads the body, but only of this status. Every other response stays untouched. */
async function hasReason(res: Response, status: number, reason: string) {
  return res.status === status && (await res.text().catch(() => "")) === reason
}

const isAssignmentOpen = (res: Response) => hasReason(res, 403, "assignment_open")

// "retryable": no usable reply. "refused": the server cannot read this answer.
// "failed" only exists in an assignment: the server had an error.
export type CheckAnswerOutcome = "scored" | "retryable" | "failed" | "refused" | "ignored"

export interface SoloAnswerPayload {
  answerId?: number
  answerIds?: number[]
  answerText?: string
  // The time ran out without an entry. An empty entry looks different for every
  // question type, so the view says it. Stays on the device.
  missed?: true
}

// The run and question an answer was given for.
export interface SoloAnswerTarget {
  submissionId: string | undefined
  questionIndex: number
}

export interface SoloQuestionResult {
  questionIndex: number
  correct: boolean
  points: number
  correctAnswer?: string
  dropPin?: SoloCheckAnswerResponse["dropPin"]
  // BOUNDED badges unlocked for THIS answer: the server `sharpshooter` (slider
  // accuracy) merged with client-derived streak badges (streak_3/5/10).
  // Deduped. Read by SoloAnswers to feed <RewardStack>.
  achievements: string[]
  // SEC-05: raw answer input, kept so finishGame can send it to /solo-score
  // for server-side re-evaluation. The server never trusts `correct`/`points`
  // above — only these.
  answerId?: number
  answerIds?: number[]
  answerText?: string
  missed?: true
  // Unscored poll question: marks answers that do not contribute to score stats.
  // Used by SoloRecapCard to filter out poll answers from accuracy/streak calculations.
  poll?: boolean
  // A question without points. It has a verdict, but counts as little as a poll.
  practice?: boolean
  // Kept for the verdict after a reload: without points nothing else tells it.
  partial?: boolean
}

interface SoloState {
  quizzId: string | null
  studyAllowed: boolean
  mode: SoloMode
  // The signed-in child with token, results and open attempt.
  assignment: (AssignmentStudentSession & { id: string }) | null
  // The child whose session ended. Signing in again leads back to the open question.
  interruptedStudentId: number | null
  submissionId?: string
  subject: string
  questions: SoloQuestion[]
  currentIndex: number
  answerEndsAt?: number
  phase: SoloPhase
  playerName: string
  totalPoints: number
  // Running consecutive-correct streak — incremented on a correct answer, reset
  // to 0 on a wrong one. Drives the client-derived streak badges (the ONLY
  // streak source solo has; server never computes streak on the stateless path).
  streak: number
  lastResult: SoloCheckAnswerResponse | null
  // Merged (server sharpshooter ∪ client streak badges), deduped, for the badge
  // currently shown on the result screen. Mirrors lastResult's lifecycle.
  lastAchievements: string[]
  answers: SoloQuestionResult[]
  leaderboard: SoloScoreEntry[]
  error: string | null
  // #471: set by finishGame when the score POST is rejected (definitive server
  // answer) or never reached the server (retryable). null while idle and after
  // a successful submit. No dedicated setter — finishGame owns this field.
  submitError: SubmitError | null
  // Guards against duplicate concurrent solo-score POSTs (e.g. double-clicking
  // Retry) and drives disabled state on the retry button.
  isSubmittingScore: boolean
  // The server has the score of this run. finishGame must not send it again.
  scoreSent: boolean
  // Session preference: when true (default), the result screen auto-advances to
  // the next question (or finished screen) after a short delay. Toggling off
  // lets the player linger on the result; the manual Next/Finish button is
  // always an immediate override.
  autoAdvance: boolean

  // Actions
  setQuizzId: (id: string) => void
  loadQuiz: (id: string, signal?: AbortSignal, mode?: StoredMode) => Promise<void>
  // Rejects with the error of the API client, for the form to show.
  loginAssignment: (id: string, quizzId: string, studentId: number, pin: string) => Promise<void>
  // Starts or continues an attempt.
  openAttempt: () => Promise<void>
  // Reads the current state for the overview. True if it is up to date now.
  refreshAssignment: (options?: { quiet?: boolean }) => Promise<boolean>
  submitAttempt: () => Promise<void>
  logoutAssignment: () => void
  // Reopens a finished, unconfirmed score or a retained rejection, or else
  // shows the last result that was sent.
  resumePendingScore: (id: string) => boolean
  setPlayerName: (name: string) => void
  startGame: () => void
  beginAnswering: () => void
  submitAnswer: (
    id: string,
    payload: SoloAnswerPayload,
    target?: SoloAnswerTarget,
  ) => Promise<CheckAnswerOutcome>
  nextQuestion: () => void
  toggleAutoAdvance: () => void
  finishGame: (id: string) => Promise<void>
  finishPractice: (id: string) => Promise<void>
  discardPendingScore: () => void
  // keepProgress: leaving the page is not the end of the run.
  reset: (options?: { keepProgress?: boolean }) => void
}

const initialState = {
  quizzId: null,
  studyAllowed: false,
  mode: "ranked" as SoloMode,
  assignment: null as SoloState["assignment"],
  interruptedStudentId: null as number | null,
  submissionId: undefined,
  subject: "",
  questions: [] as SoloQuestion[],
  currentIndex: 0,
  answerEndsAt: undefined,
  phase: "idle" as SoloPhase,
  playerName: "",
  totalPoints: 0,
  streak: 0,
  lastResult: null as SoloCheckAnswerResponse | null,
  lastAchievements: [] as string[],
  answers: [] as SoloQuestionResult[],
  leaderboard: [] as SoloScoreEntry[],
  error: null as string | null,
  submitError: null as SubmitError | null,
  isSubmittingScore: false,
  scoreSent: false,
  autoAdvance: false,
}

// Monotonic run/load generation counter so stale async responses from an
// earlier quiz or reset run can never overwrite newer state.
let runSeq = 0
let openingAssignmentRun: number | null = null
let refreshingAssignmentRun: number | null = null
let quietAssignmentSeq = 0
// Guards against duplicate concurrent check-answer POSTs for the same question
// within a run (e.g. rapid double-click or timer race).
let inFlightSubmitKey: string | null = null

// ---------------------------------------------------------------------------
// sessionStorage persistence — a run survives an accidental reload/crash of
// the tab, but not a closed browser (unlike localStorage), which matches how
// long a single solo run should live. Manual read/write, same pattern as the
// manager store's auth state (no persist middleware for one blob).
// ---------------------------------------------------------------------------

const STORAGE_KEY = "razzoozle_solo_progress"
// Up to 10.5.2 all runs of a mode shared one of these slots, whatever the quiz.
const LEGACY_KEYS = [`${STORAGE_KEY}:practice`, STORAGE_KEY]
// More than anybody plays side by side in one tab.
const MAX_STORED_RUNS = 10

// Resume only within the same mode. Legacy free-play snapshots cannot
// distinguish practice from ranked play.
interface StoredSoloProgress {
  quizzId: string
  // Tells which run is the oldest. Releases up to 10.5.2 did not store it.
  savedAt?: number
  mode?: SoloMode
  // Only in runs of 8.x, which kept assignments here. They must not become free play.
  assignmentId?: string
  submissionId?: string
  submitError?: RejectedSubmission
  subject: string
  questions: SoloQuestion[]
  currentIndex: number
  answerEndsAt?: number
  phase: SoloPhase
  playerName: string
  totalPoints: number
  streak: number
  answers: SoloQuestionResult[]
}

function progressKey(quizzId: string, mode: SoloMode) {
  return `${STORAGE_KEY}:${mode}:${quizzId}`
}

function readRun(key: string): StoredSoloProgress | null {
  try {
    const run = JSON.parse(window.sessionStorage.getItem(key) ?? "null") as StoredSoloProgress | null
    return run?.assignmentId ? null : run
  } catch {
    return null
  }
}

/** The keys that hold this run: its own one, or a slot of an older release. */
function keysOfRun(quizzId: string, mode: SoloMode) {
  return [progressKey(quizzId, mode), ...LEGACY_KEYS].filter((key) => {
    const run = readRun(key)
    return run?.quizzId === quizzId && run.mode === mode
  })
}

function loadStoredRun(quizzId: string, mode: SoloMode = "ranked") {
  const [key] = keysOfRun(quizzId, mode)
  return key === undefined ? null : readRun(key)
}

function loadSoloProgress(quizzId: string, mode: StoredMode): StoredSoloProgress | null {
  try {
    if (typeof window === "undefined") return null
    const parsed = loadStoredRun(quizzId, mode) as (Omit<StoredSoloProgress, "questions"> & {
      questions: (Omit<SoloQuestion, "shuffledItems"> & {
        items?: SequencingItem[]
        shuffledItems?: (string | SequencingItem)[]
      })[]
    }) | null
    if (!parsed) return null
    // Recheck server access before starting either mode from an untouched screen.
    if (parsed.phase === "name" && parsed.answers.length === 0) return null
    // Nothing left to play: only resumePendingScore() brings back a finished run.
    if (parsed.phase === "finished") return null
    if (!Array.isArray(parsed.questions) || parsed.questions.length === 0) return null
    // Before R3, snapshots held the original items plus a shuffled list of ids.
    // Interim R3 snapshots held untagged positions in the shuffled item objects.
    const versions = new Map<number, "v0" | "v1">()
    const questions = parsed.questions.map(({ items, shuffledItems, ...question }, index) => {
      if (question.type !== "sequencing" || !shuffledItems) return question
      if (items) {
        versions.set(index, "v0")
      } else if (shuffledItems.every((item) => typeof item !== "string" && /^\d+$/.test(item.id))) {
        versions.set(index, "v1")
      }
      return {
        ...question,
        shuffledItems: shuffledItems.flatMap((item) => {
          if (typeof item !== "string") {
            return versions.has(index) ? [{ ...item, id: `${versions.get(index)}:${item.id}` }] : [item]
          }
          const original = items?.find(({ id }) => id === item)
          return original ? [{ ...original, id: `v0:${original.id}` }] : []
        }),
      }
    })
    const answers = parsed.answers.map((answer) => {
      const version = versions.get(answer.questionIndex)
      if (!version || answer.answerText === undefined) return answer
      try {
        const ids: unknown = JSON.parse(answer.answerText)
        if (Array.isArray(ids) && ids.every((id) => typeof id === "string")) {
          return { ...answer, answerText: JSON.stringify(ids.map((id) => `${version}:${id}`)) }
        }
      } catch {
        // Keep the original input for server-side validation.
      }
      return answer
    })
    return { ...parsed, questions, answers }
  } catch {
    return null
  }
}

function clearSoloProgress(quizzId: string, mode: SoloMode = "ranked") {
  for (const key of keysOfRun(quizzId, mode)) window.sessionStorage.removeItem(key)
}

const isUnsentScore = (run: StoredSoloProgress | null) => run?.phase === "finished" && run.mode === "ranked"

/** Writes a run. Without room for it the oldest ones go, but never a score that was not sent. */
function writeRun(ownKey: string, value: string) {
  const storage = window.sessionStorage
  const write = () => {
    try {
      storage.setItem(ownKey, value)
      return true
    } catch {
      return false
    }
  }
  const others = Array.from({ length: storage.length }, (_, index) => storage.key(index) ?? "")
    .filter((key) => key.startsWith(STORAGE_KEY) && key !== ownKey)
    .map((key) => ({ key, run: readRun(key) }))
    .filter(({ run }) => !isUnsentScore(run))
    .sort((a, b) => (a.run?.savedAt ?? 0) - (b.run?.savedAt ?? 0))
  const dropped: [key: string, value: string][] = []
  for (const { key } of others) {
    if (others.length - dropped.length < MAX_STORED_RUNS && write()) return true
    dropped.push([key, storage.getItem(key) ?? ""])
    storage.removeItem(key)
  }
  if (write()) return true
  // It does not fit in any case, so the others stay.
  for (const [key, old] of dropped) storage.setItem(key, old)
  return false
}

function storeSoloProgress(run: StoredSoloProgress) {
  try {
    const { quizzId, mode = "ranked" } = run
    const current = loadStoredRun(quizzId, mode)
    // A pending-list write may have hit quota. Keep the only saved submission.
    if (isUnsentScore(current) && (!run.submissionId || current?.submissionId !== run.submissionId)) return
    if (!writeRun(progressKey(quizzId, mode), JSON.stringify({ ...run, savedAt: Date.now() }))) return
    // The run has its own key now. A slot without a mode or of an assignment is of no use to anybody.
    for (const slot of LEGACY_KEYS) {
      const old = readRun(slot)
      if (!old?.mode || (old.quizzId === quizzId && old.mode === mode)) window.sessionStorage.removeItem(slot)
    }
  } catch {
    // Ignore storage errors (private mode / quota).
  }
}

// Finished runs whose score POST is not confirmed yet, oldest first and one
// entry per submissionId. The list has its own key per quiz: neither another
// run nor reset() may drop a score. The colon at the end is part of the keys
// that released versions wrote.
const PENDING_SCORE_KEY = "razzoozle_solo_pending_score"

function pendingScoreKey(quizzId: string) {
  return `${PENDING_SCORE_KEY}:${quizzId}:`
}

function loadPendingScores(key: string): StoredSoloProgress[] {
  try {
    const runs = JSON.parse(window.sessionStorage.getItem(key) ?? "[]") as StoredSoloProgress[]
    return runs.filter((run) => Array.isArray(run.questions) && Array.isArray(run.answers))
  } catch {
    return []
  }
}

// False if storage refused the write (private mode / quota).
function storePendingScores(key: string, runs: StoredSoloProgress[]) {
  try {
    if (runs.length > 0) window.sessionStorage.setItem(key, JSON.stringify(runs))
    else window.sessionStorage.removeItem(key)
    return true
  } catch {
    return false
  }
}

function savePendingScore(run: StoredSoloProgress) {
  const key = pendingScoreKey(run.quizzId)
  const runs = loadPendingScores(key)
  const index = runs.findIndex(({ submissionId }) => submissionId === run.submissionId)
  if (index < 0 || run.submitError || runs[index].playerName !== run.playerName) {
    runs[index < 0 ? runs.length : index] = run
    if (!storePendingScores(key, runs)) return false
  }
  // Free the progress slot only after its own run is held in the list.
  if (loadStoredRun(run.quizzId)?.submissionId === run.submissionId) clearSoloProgress(run.quizzId)
  return true
}

// Moves a finished run of this quiz from its progress slot to the list.
// Returns the run if that failed; it then stays in the slot.
function moveFinishedRunToPending(quizzId: string): StoredSoloProgress | null {
  const run = loadStoredRun(quizzId)
  return !run || !isUnsentScore(run) || savePendingScore(run) ? null : run
}

function clearPendingScore(quizzId: string, submissionId: string) {
  const key = pendingScoreKey(quizzId)
  storePendingScores(
    key,
    loadPendingScores(key).filter((run) => run.submissionId !== submissionId),
  )
  // The slot still holds the run if the list had no room for it.
  if (loadStoredRun(quizzId)?.submissionId === submissionId) clearSoloProgress(quizzId)
}

// The last result the server has, only to show it again after a reload or a
// visit to another page. Nothing in here is ever sent.
const SENT_RESULT_KEY = "razzoozle_solo_sent_result"

type SentResult = Pick<
  SoloState,
  "submissionId" | "subject" | "playerName" | "totalPoints" | "answers" | "leaderboard" | "studyAllowed"
>

function sentResultKey(quizzId: string) {
  return `${SENT_RESULT_KEY}:${quizzId}:`
}

function loadSentResult(key: string): SentResult | null {
  try {
    const result = JSON.parse(window.sessionStorage.getItem(key) ?? "null") as SentResult | null
    return Array.isArray(result?.answers) && Array.isArray(result.leaderboard) ? result : null
  } catch {
    return null
  }
}

function storeSentResult(key: string, result: SentResult | null) {
  try {
    if (result) window.sessionStorage.setItem(key, JSON.stringify(result))
    else window.sessionStorage.removeItem(key)
  } catch {
    // Ignore storage errors (private mode / quota).
  }
}

// A 4xx is the server's final word on this run, except for a timeout or rate limit.
export function isFinalRejection(status: number) {
  return status >= 400 && status < 500 && status !== 408 && status !== 429
}

function isRejectedSubmission(error: SubmitError | null): error is RejectedSubmission {
  return error?.kind === "rejected" && error.status !== undefined && isFinalRejection(error.status)
}

const rejectionError = (rejection?: RejectedSubmission) =>
  rejection?.reason === "assignmentOpen" ? ASSIGNMENT_OPEN : null

// A finished run resumed from older storage may hold a name the server refuses.
// The page asks for a new one before finishGame sends the score.
export function needsNameCorrection(
  { phase, playerName, submitError }: Pick<SoloState, "phase" | "playerName" | "submitError">,
) {
  return (
    phase === "finished" &&
    !isRejectedSubmission(submitError) &&
    (typeof playerName !== "string" || storedNameIssues(trimWhiteSpace(playerName)).length > 0)
  )
}

function toStoredProgress(state: SoloState, quizzId: string): StoredSoloProgress {
  return {
    quizzId,
    mode: state.mode,
    submissionId: state.submissionId,
    subject: state.subject,
    questions: state.questions,
    currentIndex: state.currentIndex,
    answerEndsAt: state.answerEndsAt,
    phase: state.phase,
    playerName: state.playerName,
    totalPoints: state.totalPoints,
    streak: state.streak,
    answers: state.answers,
  }
}

// Wired up via useSoloStore.subscribe() below, so it runs after every state
// change without threading a persist call into each action. Keep the last
// settled snapshot, including the start of answering, before any check goes out.
function persistSoloProgress(state: SoloState, previous: SoloState) {
  if (!state.quizzId || state.mode === "assignment") return
  // Save the mode with the finished run before the page starts submitting it.
  // A quiz that was only opened has nothing to continue.
  const settled =
    state.phase === "question" ||
    (state.phase === "answering" && state.answerEndsAt !== undefined &&
      state.answerEndsAt !== previous.answerEndsAt) ||
    state.phase === "result" ||
    (state.phase === "finished" && previous.phase === "result")
  if (settled) storeSoloProgress(toStoredProgress(state, state.quizzId))
}

function answerDeadline(question: SoloQuestion) {
  return Date.now() + question.time * 1000
}

export const useSoloStore = create<SoloState>((set, get) => ({
  ...initialState,

  setQuizzId: (quizzId) => set({ quizzId }),

  loadQuiz: async (id: string, signal?: AbortSignal, mode = "ranked") => {
    if (signal?.aborted) return
    const myRunSeq = ++runSeq
    inFlightSubmitKey = null
    // The next run replaces the result on show.
    if (mode === "ranked") storeSentResult(sentResultKey(id), null)

    // Resume a reload-surviving run for THIS quiz before hitting the network
    // — skips re-fetching (and, more importantly, skips wiping progress back
    // to zero) when there's a matching in-progress snapshot.
    // An unsent run makes room first; the slot is about to be written again.
    if (mode === "ranked") moveFinishedRunToPending(id)
    const saved = loadSoloProgress(id, mode)
    if (saved) {
      // Reconstruct lastResult/lastAchievements from the persisted answer when
      // resuming on the result screen so callers (e.g. practice.tsx, SoloAnswers)
      // don't see phase="result" with lastResult=null and get stuck.
      const resumedAnswer =
        saved.phase === "result"
          ? saved.answers.find((a) => a.questionIndex === saved.currentIndex) ?? null
          : null
      const resumedAchievements = Array.isArray(resumedAnswer?.achievements)
        ? resumedAnswer.achievements
        : []
      const resumedPhase: SoloPhase =
        saved.phase === "result" && !resumedAnswer ? "question" : saved.phase
      const question = saved.questions[saved.currentIndex]
      let answerEndsAt = Number.isFinite(saved.answerEndsAt) ? saved.answerEndsAt : undefined
      if (answerEndsAt === undefined && mode === "practice" && resumedPhase === "question" && question) {
        answerEndsAt = answerDeadline(question)
      }
      set({
        quizzId: id,
        mode,
        submissionId: saved.submissionId ?? uuid(),
        studyAllowed: false,
        subject: saved.subject,
        questions: saved.questions,
        currentIndex: saved.currentIndex,
        answerEndsAt,
        phase: resumedPhase,
        playerName: saved.playerName,
        totalPoints: saved.totalPoints,
        streak: saved.streak,
        answers: saved.answers,
        lastResult: resumedAnswer
          ? {
              correct: resumedAnswer.correct,
              points: resumedAnswer.points,
              ...(resumedAchievements.length > 0
                ? { achievements: resumedAchievements }
                : {}),
              ...(typeof resumedAnswer.correctAnswer === "string"
                ? { correctAnswer: resumedAnswer.correctAnswer }
                : {}),
              ...(resumedAnswer.dropPin ? { dropPin: resumedAnswer.dropPin } : {}),
              ...(resumedAnswer.poll !== undefined ? { poll: resumedAnswer.poll } : {}),
              ...(resumedAnswer.partial && { partial: true }),
            }
          : null,
        lastAchievements: resumedAchievements,
        leaderboard: [],
        error: null,
        submitError: null,
        isSubmittingScore: false,
        scoreSent: false,
      })
      return
    }
    set({
      phase: "loading",
      studyAllowed: false,
      error: null,
      quizzId: id,
      mode,
      playerName: "",
      submissionId: undefined,
      answerEndsAt: undefined,
      leaderboard: [],
      submitError: null,
      isSubmittingScore: false,
      scoreSent: false,
    })

    const isStaleLoad = () =>
      Boolean(signal?.aborted) || runSeq !== myRunSeq || get().quizzId !== id

    // Ends with the page or with the time limit, also while the reply is being read.
    const request = new AbortController()
    signal?.addEventListener("abort", () => request.abort())
    const timeoutId = setTimeout(() => request.abort(), SOLO_LOAD_TIMEOUT_MS)
    try {
      const url = `/api/quizz/${encodeURIComponent(id)}/solo`
      const res = await fetchWithAuth(url, { signal: request.signal })
      if (isStaleLoad()) return
      if (!res.ok) {
        const body = (await isAssignmentOpen(res))
          ? { error: ASSIGNMENT_OPEN }
          : await res.json().catch(() => ({}))
        if (isStaleLoad()) return
        set({
          phase: "idle",
          error: (body as { error?: string }).error ?? "errors:game.statusError",
        })
        return
      }
      const data = (await res.json()) as { subject: string; questions: SoloQuestion[]; studyAllowed?: boolean }
      if (isStaleLoad()) return
      set({
        subject: data.subject,
        studyAllowed: data.studyAllowed === true,
        questions: data.questions,
        currentIndex: 0,
        totalPoints: 0,
        streak: 0,
        answers: [],
        lastResult: null,
        lastAchievements: [],
        leaderboard: [],
        submitError: null,
        isSubmittingScore: false,
        phase: "name",
        error: null,
      })
    } catch {
      if (isStaleLoad()) return
      set({ phase: "idle", error: "errors:game.networkError" })
    } finally {
      clearTimeout(timeoutId)
    }
  },

  resumePendingScore: (id: string) => {
    const pending = moveFinishedRunToPending(id) ??
      loadPendingScores(pendingScoreKey(id)).find((run) => run.mode === "ranked")
    // Answers of a newer run in progress come first; the unsent score waits.
    const inProgress = loadSoloProgress(id, "ranked")
    if (inProgress?.answers.length) return false
    const sent = pending || inProgress ? null : loadSentResult(sentResultKey(id))
    const finished = pending ?? sent
    if (!finished) return false
    runSeq += 1
    inFlightSubmitKey = null
    set({
      ...initialState,
      ...finished,
      quizzId: id,
      mode: "ranked",
      phase: "finished",
      error: rejectionError(pending?.submitError),
      scoreSent: sent !== null,
    })
    return true
  },

  setPlayerName: (playerName: string) => set({ playerName }),

  startGame: () => {
    const { questions, submissionId, mode } = get()
    if (questions.length === 0) return
    set({
      phase: "question", currentIndex: 0, submissionId: submissionId ?? uuid(),
      answerEndsAt: mode === "practice" ? answerDeadline(questions[0]) : undefined,
    })
  },

  beginAnswering: () => {
    const { phase, mode, questions, currentIndex, answerEndsAt } = get()
    const question = questions[currentIndex]
    if (phase !== "question" || !question) return
    set({
      phase: "answering",
      answerEndsAt: mode === "assignment" ? undefined : answerEndsAt ?? answerDeadline(question),
    })
  },

  submitAnswer: async (
    id: string,
    payload: SoloAnswerPayload,
    target?: SoloAnswerTarget,
  ) => {
    const { missed, ...entry } = payload
    const { currentIndex, quizzId: startQuizzId, submissionId, phase, answers, assignment } = get()
    if (startQuizzId !== null && startQuizzId !== id) return "ignored"
    if (
      target &&
      (target.submissionId !== submissionId || target.questionIndex !== currentIndex)
    ) return "ignored"
    if (phase !== "question" && phase !== "answering") return "ignored"
    if (answers.some((a) => a.questionIndex === currentIndex)) return "ignored"

    const myRunSeq = runSeq
    const submitKey = `${myRunSeq}:${currentIndex}`
    if (inFlightSubmitKey === submitKey) return "ignored"
    inFlightSubmitKey = submitKey

    const isStaleAnswer = () =>
      runSeq !== myRunSeq ||
      get().quizzId !== startQuizzId ||
      get().currentIndex !== currentIndex ||
      get().phase !== "answering"

    // Stay on "answering" when the check cannot be scored. Dropping back to
    // "question" would unmount SoloAnswers and throw away the entry.
    set({ phase: "answering" })
    const timeout = new AbortController()
    const timeoutId = setTimeout(() => timeout.abort(), SOLO_CHECK_ANSWER_TIMEOUT_MS)
    try {
      if (assignment?.open) {
        const { correct, points } = await api.answer(assignment.id, assignment.token, {
          attemptId: assignment.open.attemptId,
          questionIndex: currentIndex,
          // An empty entry looks different for every type. The review shows what was sent.
          ...(!missed && entry),
        })
        if (isStaleAnswer()) return "ignored"
        const verdict = toVerdict(correct, points)
        set((s) => ({
          lastResult: verdict,
          totalPoints: s.totalPoints + verdict.points,
          answers: [...s.answers, { questionIndex: currentIndex, achievements: [], ...verdict, ...payload }],
          phase: "result",
        }))
        return "scored"
      }
      const res = await fetchWithAuth(`/api/quizz/${encodeURIComponent(id)}/check-answer`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: timeout.signal,
        body: JSON.stringify({ questionIndex: currentIndex, ...entry }),
      })
      if (isStaleAnswer()) return "ignored"
      if (!res.ok) {
        // An error response is never a verdict. Only these two end the run here.
        const ended = (await isAssignmentOpen(res)) ? ASSIGNMENT_OPEN
          : (await hasReason(res, 400, "invalid_question_index")) ? QUIZ_CHANGED
          : null
        if (isStaleAnswer()) return "ignored"
        if (!ended) return res.status === 400 || res.status === 422 ? "refused" : "retryable"
        set({ error: ended })
        return "ignored"
      }
      const result = (await res.json()) as SoloCheckAnswerResponse | null
      if (isStaleAnswer()) return "ignored"
      // A page of a proxy or half a reply is no verdict either.
      if (typeof result?.correct !== "boolean" || !Number.isFinite(result.points)) return "retryable"
      set((s) => {
        // Poll responses: don't reset streak, don't add achievements, just show neutral feedback.
        if (result.poll) {
          return {
            lastResult: result,
            lastAchievements: [],
            streak: s.streak,
            totalPoints: s.totalPoints + result.points,
            answers: [
              ...s.answers,
              {
                questionIndex: currentIndex,
                correct: result.correct,
                points: result.points,
                correctAnswer: result.correctAnswer,
                achievements: [],
                ...payload,
                poll: true,
              },
            ],
            phase: "result",
          }
        }

        // Consecutive-correct streak: +1 on correct, reset to 0 on wrong.
        // A question without points leaves it alone, like the live game.
        const nextStreak = result.practice ? s.streak : result.correct ? s.streak + 1 : 0
        // Merge server badge(s) (sharpshooter) with client streak badges, dedupe.
        // Streak badges only meaningful while the answer is correct.
        const merged = Array.from(
          new Set([
            ...(result.achievements ?? []),
            ...(result.correct && !result.practice ? streakBadges(nextStreak) : []),
          ]),
        )
        return {
          lastResult: result,
          lastAchievements: merged,
          streak: nextStreak,
          totalPoints: s.totalPoints + result.points,
          answers: [
            ...s.answers,
            {
              questionIndex: currentIndex,
              correct: result.correct,
              points: result.points,
              correctAnswer: result.correctAnswer,
              dropPin: result.dropPin,
              achievements: merged,
              ...payload,
              ...(result.practice && { practice: true }),
              ...(result.partial && { partial: true }),
            },
          ],
          phase: "result",
        }
      })
      // Practice shows no badges, so it does not collect any either.
      if (get().mode === "ranked") persistAchievements(get().lastAchievements)
      return "scored"
    } catch (error) {
      if (isStaleAnswer()) return "ignored"
      return assignment ? await assignmentAnswerFailed(error) : "retryable"
    } finally {
      clearTimeout(timeoutId)
      if (inFlightSubmitKey === submitKey) {
        inFlightSubmitKey = null
      }
    }
  },

  nextQuestion: () => {
    const { currentIndex, questions, phase, mode, answers } = get()
    // Idempotency guard: only advance out of the result phase. Kills a
    // double-advance if the auto-advance timer fires in the same tick as a
    // manual Next click (a stale queued timer can't skip a question).
    if (phase !== "result") return
    // An attempt that was continued can have stored answers further on.
    const next = mode === "assignment" ? nextOpenQuestion(questions, answers) : currentIndex + 1
    if (next < questions.length) {
      set({
        currentIndex: next,
        phase: "question",
        answerEndsAt: mode === "practice" ? answerDeadline(questions[next]) : undefined,
        lastResult: null,
        lastAchievements: [],
      })
    } else {
      set({ phase: "finished", studyAllowed: false })
    }
  },

  toggleAutoAdvance: () => set((s) => ({ autoAdvance: !s.autoAdvance })),

  finishGame: async (id: string) => {
    const {
      playerName,
      totalPoints,
      answers,
      mode,
      submitError,
      quizzId: startQuizzId,
      isSubmittingScore,
      scoreSent,
    } = get()
    if (startQuizzId !== null && startQuizzId !== id) return
    if (mode !== "ranked" || scoreSent || isSubmittingScore || isRejectedSubmission(submitError)) return
    // Same rule as the server; see needsNameCorrection.
    if (typeof playerName !== "string") return
    const name = trimWhiteSpace(playerName)
    if (storedNameIssues(name).length > 0) return

    const myRunSeq = runSeq
    const isStaleFinish = () =>
      runSeq !== myRunSeq || get().quizzId !== startQuizzId
    const submissionId = get().submissionId ?? uuid()

    // A new attempt clears any previous submit error (e.g. the retry button on
    // the solo page after a network failure).
    set({ submissionId, submitError: null, isSubmittingScore: true })
    const run = { ...toStoredProgress(get(), id), phase: "finished" as const }
    if (!savePendingScore(run)) storeSoloProgress(run)
    const timeout = new AbortController()
    const timeoutId = setTimeout(() => timeout.abort(), SOLO_SCORE_TIMEOUT_MS)
    try {
      const url = `/api/quizz/${encodeURIComponent(id)}/solo-score`

      const res = await fetchWithAuth(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Solo-Score-State": "2" },
        signal: timeout.signal,
        body: JSON.stringify({
          playerName: name,
          score: totalPoints,
          submissionId,
          answers: answers.map((a) => ({
            questionIndex: a.questionIndex,
            correct: a.correct, // Anzeige-/Legacy-Kompat; Server ignoriert
            ...(a.answerId !== undefined ? { answerId: a.answerId } : {}),
            ...(a.answerIds ? { answerIds: a.answerIds } : {}),
            ...(a.answerText !== undefined ? { answerText: a.answerText } : {}),
          })),
        }),
      })
      if (res.ok) {
        clearPendingScore(id, submissionId)
        // The server commits the solo_results row before serializing the
        // leaderboard. A malformed/truncated 200 body must still count as
        // submitted so a retry never inserts a duplicate row.
        const data = (await res.json().catch(() => ({}))) as {
          leaderboard?: SoloScoreEntry[]
          studyAllowed?: boolean
        } | null
        const leaderboard = Array.isArray(data?.leaderboard) ? data.leaderboard : []
        const studyAllowed = data?.studyAllowed === true
        // Also for a player who left in the meantime and comes back later.
        storeSentResult(sentResultKey(id), {
          submissionId, subject: run.subject, playerName, totalPoints, answers, leaderboard, studyAllowed,
        })
        if (isStaleFinish()) return
        set({ leaderboard, studyAllowed, submitError: null, isSubmittingScore: false, scoreSent: true })
      } else {
        // #471: a definitive server answer (403 deadline/attempt-limit from
        // rust/server/src/http/solo.rs). Axum renders the handler's
        // (StatusCode, String) as a plain-text body, so classify the text —
        // the page turns it into a localized reason instead of silently
        // showing the local result as if the submit had landed.
        const bodyText =
          typeof res.text === "function" ? await res.text().catch(() => "") : ""
        const lower = bodyText.toLowerCase()
        const reason: SubmitErrorReason = res.status === 403 && bodyText === "assignment_open"
          ? "assignmentOpen"
          : lower.includes("deadline")
            ? "deadline"
            : lower.includes("attempt")
              ? "attemptLimit"
              : "other"
        const rejection: RejectedSubmission = { kind: "rejected", reason, status: res.status }
        if (isFinalRejection(res.status)) {
          // A rejected run only needs its recap and raw answers. This also
          // leaves room for the error when the full quiz filled the slot.
          const rejected = { ...run, questions: [], submitError: rejection }
          if (!savePendingScore(rejected)) storeSoloProgress(rejected)
        }
        if (isStaleFinish()) return
        set({ submitError: rejection, error: rejectionError(rejection), isSubmittingScore: false })
      }
    } catch {
      if (isStaleFinish()) return
      // #471: the request never got a server answer (offline, DNS, abort, or
      // the score-POST deadline). A retry reuses the same answers and submissionId.
      set({ submitError: { kind: "network" }, isSubmittingScore: false })
    } finally {
      clearTimeout(timeoutId)
      if (!isStaleFinish() && get().isSubmittingScore) {
        set({ isSubmittingScore: false })
      }
    }
  },

  // Practice: same payload shape, never ranks (practice-score sink).
  finishPractice: async (id: string) => {
    const { playerName, totalPoints, answers, quizzId: startQuizzId, mode, submissionId } = get()
    if (mode !== "practice") return
    if (startQuizzId !== null && startQuizzId !== id) return
    if (submissionId && loadStoredRun(id, "practice")?.submissionId === submissionId) clearSoloProgress(id, "practice")
    const myRunSeq = runSeq
    try {
      const url = `/api/quizz/${encodeURIComponent(id)}/practice-score`
      // The owner may practise a handed-out quiz, so the server has to know them.
      const res = await fetchWithAuth(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          playerName: trimWhiteSpace(playerName) || "Anonym",
          score: totalPoints,
          answers: answers.map((a) => ({
            questionIndex: a.questionIndex,
            correct: a.correct,
            ...(a.answerId !== undefined ? { answerId: a.answerId } : {}),
            ...(a.answerIds ? { answerIds: a.answerIds } : {}),
            ...(a.answerText !== undefined ? { answerText: a.answerText } : {}),
          })),
        }),
      })
      const assignmentOpen = await isAssignmentOpen(res)
      if (runSeq !== myRunSeq || get().quizzId !== startQuizzId) return
      set({ leaderboard: [], error: assignmentOpen ? ASSIGNMENT_OPEN : null })
    } catch {
      // non-fatal
    }
  },

  discardPendingScore: () => {
    const { quizzId, submissionId, phase, isSubmittingScore } = get()
    if (phase === "finished" && !isSubmittingScore && quizzId && submissionId) {
      clearPendingScore(quizzId, submissionId)
    }
  },

  reset: ({ keepProgress = false } = {}) => {
    runSeq += 1
    inFlightSubmitKey = null
    const { mode, quizzId } = get()
    // A score that was not sent can still wait in the slot of its run.
    if (!keepProgress && quizzId && mode !== "assignment" && !isUnsentScore(loadStoredRun(quizzId, mode))) {
      clearSoloProgress(quizzId, mode)
    }
    set(initialState)
  },

  loginAssignment: async (id, quizzId, studentId, pin) => {
    const myRunSeq = ++runSeq
    // The assignment page has loaded this module already. A static import would
    // bring the contract check (zod) into the start page.
    ;({ assignmentApi: api } = await import("@razzoozle/web/features/game/api/assignment"))
    const session = await api.login(id, { studentId, pin })
    if (runSeq !== myRunSeq) return
    const { open, student } = session
    const resume = open && get().interruptedStudentId === student.studentId
    set({
      ...initialState,
      mode: "assignment",
      quizzId,
      assignment: { ...session, id },
      ...(resume && attemptOnScreen(open)),
    })
  },

  openAttempt: async () => {
    const { assignment, refreshAssignment } = get()
    if (!assignment) return
    const myRunSeq = ++runSeq
    openingAssignmentRun = myRunSeq
    try {
      const open = await api.attempt(assignment.id, assignment.token)
      if (runSeq !== myRunSeq) return
      set({ ...attemptOnScreen(open), assignment: { ...assignment, state: "open", open, canStart: false, blockedReason: null } })
    } catch (error) {
      if (runSeq !== myRunSeq) return
      const failure = assignmentFailure(error)
      // The overview was out of date.
      if (failure === "closed" || failure === "attempt_limit") await refreshAssignment()
      else if (!endSession(failure)) set({ error: failureKey(failure) })
    } finally {
      if (openingAssignmentRun === myRunSeq) openingAssignmentRun = null
    }
  },

  refreshAssignment: async ({ quiet = false } = {}) => {
    const { assignment } = get()
    if (!assignment) return false
    if (quiet && (assignment.open || openingAssignmentRun === runSeq || refreshingAssignmentRun === runSeq)) return false
    // A foreground check must not supersede a request the child made.
    const myRunSeq = quiet ? runSeq : ++runSeq
    const myQuietSeq = quiet ? ++quietAssignmentSeq : null
    if (!quiet) refreshingAssignmentRun = myRunSeq
    const stale = () => runSeq !== myRunSeq ||
      (quiet && (quietAssignmentSeq !== myQuietSeq || get().assignment !== assignment))
    try {
      const state = await api.session(assignment.id, assignment.token)
      if (stale()) return false
      const updated = { ...assignment, ...state }
      if (quiet && !state.open) set({ assignment: updated, error: null })
      else set({ phase: "idle", error: null, submitError: null, isSubmittingScore: false, assignment: updated })
      return true
    } catch (error) {
      if (stale()) return false
      const failure = assignmentFailure(error)
      if (!endSession(failure) && !quiet) set({ error: failureKey(failure), isSubmittingScore: false })
      return false
    } finally {
      if (!quiet && refreshingAssignmentRun === myRunSeq) refreshingAssignmentRun = null
    }
  },

  submitAttempt: async () => {
    const { assignment, isSubmittingScore, refreshAssignment } = get()
    if (!assignment?.open || isSubmittingScore) return
    const { attemptId } = assignment.open
    const myRunSeq = runSeq
    set({ error: null, submitError: null, isSubmittingScore: true })
    try {
      const { outcome, ...availability } = await api.submit(assignment.id, assignment.token, { attemptId })
      if (runSeq !== myRunSeq) return
      set({
        isSubmittingScore: false,
        scoreSent: true,
        assignment: {
          ...assignment,
          ...availability,
          state: availability.blockedReason === "closed" ? "closed" : "open",
          open: null,
          outcomes: [...assignment.outcomes.filter((other) => other.attemptId !== attemptId), outcome],
        },
      })
    } catch (error) {
      if (runSeq !== myRunSeq) return
      const failure = assignmentFailure(error)
      if (endSession(failure === "not_found" ? "attempt_not_found" : failure)) return
      // There is nothing to hand in, so only the overview can tell how it goes on.
      if ((failure === "assignment_closed" || failure === "attempt_empty") && (await refreshAssignment())) return
      if (get().assignment) set({ submitError: { kind: "network" }, isSubmittingScore: false })
    }
  },

  logoutAssignment: () => {
    const { assignment, reset } = get()
    // This device forgets the child at once, also without a connection.
    if (assignment) void api.logout(assignment.id, assignment.token).catch(() => {})
    reset({ keepProgress: true })
  },
}))

// ---------------------------------------------------------------------------
// Assignment runs
// ---------------------------------------------------------------------------

// Set by the login, before anything else can need it.
let api: typeof assignmentApi

type AssignmentFailure = AssignmentErrorBody["error"] | "network"

// A reply outside the contract, such as an error page of the proxy, says as
// little about the attempt as no reply at all.
function assignmentFailure(error: unknown): AssignmentFailure {
  return error instanceof Error && error.name === "AssignmentApiError"
    ? (error as AssignmentApiError).body.error
    : "network"
}

function failureKey(failure: AssignmentFailure) {
  if (failure === "network") return "errors:assignments.answerNotSent"
  return `errors:assignments.${failure}`
}

/** Text for an error of the assignment API. */
export const assignmentErrorKey = (error: unknown) => failureKey(assignmentFailure(error))

function toVerdict(correct: boolean | null, points: number | null) {
  return { correct: correct === true, points: points ?? 0, ...(correct === null && { poll: true }) }
}

/** Index of the first question without a stored answer, or the length if there is none. */
function nextOpenQuestion(questions: readonly unknown[], answers: { questionIndex: number }[]) {
  const next = questions.findIndex((_, index) => !answers.some((answer) => answer.questionIndex === index))
  return next < 0 ? questions.length : next
}

/** The first open question, or the submission if there is none. */
function attemptOnScreen(open: AssignmentAttemptState) {
  const answers = open.answers.map(({ questionIndex, correct, points }) => ({
    questionIndex, achievements: [], ...toVerdict(correct, points),
  }))
  const next = nextOpenQuestion(open.questions, answers)
  return {
    questions: open.questions as SoloQuestion[],
    answers,
    totalPoints: answers.reduce((sum, { points }) => sum + points, 0),
    currentIndex: next,
    phase: next < open.questions.length ? "question" as const : "finished" as const,
    submissionId: String(open.attemptId),
    lastResult: null,
    error: null,
    submitError: null,
    isSubmittingScore: false,
    scoreSent: false,
  }
}

/** True if the server no longer knows the session or its attempt. The child then signs in again. */
function endSession(failure: AssignmentFailure) {
  if (failure !== "login_required" && failure !== "attempt_not_found") return false
  const { assignment } = useSoloStore.getState()
  runSeq += 1
  useSoloStore.setState({
    ...initialState,
    error: failureKey(failure),
    interruptedStudentId: assignment?.student.studentId ?? null,
  })
  return true
}

async function assignmentAnswerFailed(error: unknown): Promise<CheckAnswerOutcome> {
  const failure = assignmentFailure(error)
  if (endSession(failure)) return "ignored"
  if (failure === "attempt_submitted") {
    // Handed in on another device: the overview shows that result.
    await useSoloStore.getState().refreshAssignment()
    return "ignored"
  }
  if (failure === "assignment_closed") {
    useSoloStore.setState({ error: failureKey(failure) })
    return "ignored"
  }
  return failure === "invalid_request" ? "refused" : failure === "network" ? "retryable" : "failed"
}

// Persist after every state change (see persistSoloProgress for which phases
// actually write). Runs once at module load, alongside the store itself.
useSoloStore.subscribe(persistSoloProgress)
