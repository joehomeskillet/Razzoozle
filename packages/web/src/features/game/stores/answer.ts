import type { EVENTS } from "@razzoozle/common/constants"
import type { ClientToServerEvents } from "@razzoozle/common/types/game/socket"
import { create } from "zustand"

interface SubmissionScope {
  gameId: string | null
  username?: string
  playerToken?: string
  questionNumber?: number
  questionStartAtServerMs?: number
}

export interface PendingAnswer {
  message: Parameters<ClientToServerEvents[typeof EVENTS.PLAYER.SELECTED_ANSWER]>[0]
  // The connection it was sent on. The server's verdict comes on the same one.
  socketId?: string
  // Send time for the ack latency, in low-latency mode only.
  sentAt?: number
}

interface AnswerState {
  // GameId the flag belongs to (guards against cross-game leakage).
  gameId: string | null
  // True if the server told us this player already answered the live question.
  alreadyAnswered: boolean
  // True once the server has confirmed this player's answer. A skipped or closed
  // question is locked as well, but nothing was saved.
  answerSaved: boolean
  // Answers without a verdict yet. They outlive the answer screen: the next
  // question can open before the server rejects a late answer.
  pendingAnswers: PendingAnswer[]
  // Sentence-builder: player's submitted chip order, revealed on SHOW_RESULT.
  submittedChunks?: string[]
  // Type-answer: player's submitted free text, kept for the client reveal
  // comparison ("your answer") on SHOW_RESULT.
  submittedText?: string
  // Slider / mathematik: player's submitted numeric value.
  submittedNumber?: number
  // Drop-pin: player's submitted pin position (image-relative coordinates).
  // `null` = explicitly cleared; `undefined` = never set this question.
  submittedPin?: { x: number; y: number } | null
  // Fill-blank / matching: player's submitted slot option indices.
  submittedSlotIndices?: number[]

  setAlreadyAnswered: (_gameId: string | null, _value: boolean) => void
  setAnswerSaved: (_gameId: string) => void
  setPendingAnswer: (_pending: PendingAnswer) => void
  // Removes the answer the verdict is about; undefined for a repeated verdict.
  takePendingAnswer: (_clientMessageId: string | undefined) => PendingAnswer | undefined
  clearPendingAnswers: () => void
  submissionScope?: SubmissionScope
  setSubmissionScope: (_scope: SubmissionScope, _keepSubmission: boolean) => void
  setSubmittedChunks: (_chunks: string[] | undefined) => void
  setSubmittedText: (_text: string | undefined) => void
  setSubmittedNumber: (_value: number | undefined) => void
  setSubmittedPin: (_pin: { x: number; y: number } | null | undefined) => void
  setSubmittedSlotIndices: (_indices: number[] | undefined) => void
  reset: () => void
}

const emptySubmission = {
  submissionScope: undefined,
  submittedChunks: undefined,
  submittedText: undefined,
  submittedNumber: undefined,
  submittedPin: undefined,
  submittedSlotIndices: undefined,
}

export const useAnswerStore = create<AnswerState>((set, get) => ({
  gameId: null,
  alreadyAnswered: false,
  answerSaved: false,
  pendingAnswers: [],
  ...emptySubmission,

  setAlreadyAnswered: (gameId, value) =>
    set((state) => ({
      gameId: gameId ?? null,
      alreadyAnswered: Boolean(value),
      answerSaved: Boolean(value) && state.answerSaved && state.gameId === gameId,
    })),

  setAnswerSaved: (gameId) =>
    set({ gameId, alreadyAnswered: true, answerSaved: true }),

  setPendingAnswer: (pending) =>
    set((state) => ({
      pendingAnswers: [
        ...state.pendingAnswers.filter(
          ({ message }) =>
            message.data.clientMessageId !== pending.message.data.clientMessageId,
        ),
        pending,
      ],
    })),

  takePendingAnswer: (clientMessageId) => {
    const pending = get().pendingAnswers.find(
      ({ message }) => message.data.clientMessageId === clientMessageId,
    )
    if (pending) {
      set((state) => ({
        pendingAnswers: state.pendingAnswers.filter((other) => other !== pending),
      }))
    }
    return pending
  },

  clearPendingAnswers: () => set({ pendingAnswers: [] }),

  setSubmissionScope: (scope, keepSubmission) =>
    set((state) => {
      const previous = state.submissionScope
      // WAIT and SHOW_RESULT replays carry the question number but no start time.
      if (
        keepSubmission &&
        previous &&
        previous.gameId === scope.gameId &&
        previous.username === scope.username &&
        previous.playerToken === scope.playerToken &&
        previous.questionNumber === scope.questionNumber &&
        (scope.questionStartAtServerMs === undefined ||
          previous.questionStartAtServerMs === scope.questionStartAtServerMs)
      ) {
        return state
      }
      return { ...emptySubmission, submissionScope: scope }
    }),

  setSubmittedChunks: (chunks) => set({ submittedChunks: chunks }),

  setSubmittedText: (text) => set({ submittedText: text }),

  setSubmittedNumber: (value) => set({ submittedNumber: value }),

  setSubmittedPin: (pin) => set({ submittedPin: pin }),

  setSubmittedSlotIndices: (indices) => set({ submittedSlotIndices: indices }),

  reset: () =>
    set({
      gameId: null,
      alreadyAnswered: false,
      answerSaved: false,
      pendingAnswers: [],
      ...emptySubmission,
    }),
}))
