import { create } from "zustand"

interface SubmissionScope {
  gameId: string | null
  username?: string
  playerToken?: string
  questionNumber?: number
  questionStartAtServerMs?: number
}

interface AnswerState {
  // GameId the flag belongs to (guards against cross-game leakage).
  gameId: string | null
  // True if the server told us this player already answered the live question.
  alreadyAnswered: boolean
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

export const useAnswerStore = create<AnswerState>((set) => ({
  gameId: null,
  alreadyAnswered: false,
  ...emptySubmission,

  setAlreadyAnswered: (gameId, value) =>
    set({ gameId: gameId ?? null, alreadyAnswered: Boolean(value) }),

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
      ...emptySubmission,
    }),
}))
