import type { ItemTypeId } from "@razzoozle/common/types/game/socket"
import { create } from "zustand"
import type { DraftValue, PhoneQuestion } from "./answers/types"

export type AnswerState = "open" | "pending" | "saved" | "skipped"

export function answerState(s: { alreadyAnswered: boolean; answerSaved: boolean; pending: boolean }): AnswerState {
  if (s.answerSaved) return "saved"
  if (s.pending) return "pending"
  return s.alreadyAnswered ? "skipped" : "open"
}

interface PhoneGame {
  synced: boolean
  answered: { question: number; count: number } | null
  own: { question: number; data: PhoneQuestion; value: DraftValue } | null
  ranOut: number | null
  late: number | null
  previousRank: number | null
  playerCount: number | null
  seenTrophies: string[]
  grants: { question: number; counts: Partial<Record<ItemTypeId, number>> } | null
  /** `inItems`: the row of the items says it, in the place of its sentence. */
  feedback: { text: string; error?: boolean; inItems?: boolean } | null
  setAnswered: (question: number, count?: number) => void
  reset: () => void
}

export const usePhoneGame = create<PhoneGame>((set, _get, store) => ({
  synced: false,
  answered: null,
  own: null,
  ranOut: null,
  late: null,
  previousRank: null,
  playerCount: null,
  seenTrophies: [],
  grants: null,
  feedback: null,
  // PLAYER_ANSWER is an absolute count. A reconnect into WAIT may have none.
  setAnswered: (question, count) => set({ answered: count === undefined ? null : { question, count } }),
  reset: () => set(store.getInitialState()),
}))
