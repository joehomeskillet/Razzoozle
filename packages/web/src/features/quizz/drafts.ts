import type { Question, Quizz } from "@razzoozle/common/types/game"
import { readQuizCover } from "@razzoozle/common/validators/quizz"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import type { UnconfirmedCreate } from "@razzoozle/web/features/quizz/components/QuizzEditorHeader"
import { v7 as uuid } from "uuid"

export interface EditorDraft {
  savedAt: number
  updatedAt: string | null
  templateEtag?: string | null
  subject: string
  themeId: string
  cover?: string | null
  questions: Question[]
  /** The question that was open. Missing in older entries. */
  currentIndex?: number
  /** The open editor this entry belongs to. Missing once that editor is closed. */
  instance?: string
  unconfirmedCreate?: UnconfirmedCreate | null
}

export interface StoredDraft {
  key: string
  draft: EditorDraft
}

declare module "@tanstack/react-router" {
  interface HistoryState {
    aiQuizDraftKey?: string
  }
}

const DRAFT_KEY = "razzoozle:editor-draft"
const DRAFT_KEY_PREFIX = `${JSON.stringify([DRAFT_KEY]).slice(0, -1)},`

export const isDraftStorageKey = (key: string) => key.startsWith(DRAFT_KEY_PREFIX)

// `draftId` keeps the drafts of several tabs apart, also of the same quiz.
// Entries from before it existed end after the quiz id.
export const draftKey = (username: string | null, mode: "quiz" | "template", quizzId: string | null, draftId?: string) =>
  JSON.stringify([DRAFT_KEY, username, mode, quizzId, ...(draftId ? [draftId] : [])])

export const readDraft = (key: string): EditorDraft | null => {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    const draft: EditorDraft = JSON.parse(raw)
    if (typeof draft.savedAt === "number" && Number.isFinite(new Date(draft.savedAt).getTime()) &&
      typeof draft.subject === "string" &&
      typeof draft.themeId === "string" && Array.isArray(draft.questions) &&
      (draft.questions.length > 0 || draft.subject.trim() !== "") &&
      draft.questions.every((item) => typeof item?.question === "string")) {
      if (draft.cover != null) draft.cover = readQuizCover.safeParse(draft.cover).data
      return draft
    }
  } catch {
    // Storage may be blocked or the local entry may be damaged.
  }
  return null
}

export const storeDraft = (key: string, draft: EditorDraft) => {
  try {
    localStorage.setItem(key, JSON.stringify(draft))
    return true
  } catch {
    return false
  }
}

// Keep the handoff usable when the browser blocks local storage.
let unstoredDraft: StoredDraft | undefined

export const stageGeneratedQuizDraft = (quizz: Quizz) => {
  const { username } = useManagerStore.getState()
  const key = draftKey(username, "quiz", null, uuid())
  const draft: EditorDraft = {
    subject: quizz.subject,
    themeId: quizz.themeId ?? "",
    cover: quizz.cover,
    questions: quizz.questions,
    savedAt: Date.now(),
    updatedAt: null,
  }
  unstoredDraft = storeDraft(key, draft) ? undefined : { key, draft }
  return key
}

export const readGeneratedQuizDraft = (username: string | null, key: string): StoredDraft | undefined => {
  if (!key.startsWith(draftKey(username, "quiz", null).slice(0, -1))) return
  const draft = readDraft(key)
  if (draft) return { key, draft }
  if (unstoredDraft?.key === key) return unstoredDraft
}

export const clearUnstoredDraft = (key: string) => {
  if (unstoredDraft?.key === key) unstoredDraft = undefined
}

/** Gives up the entry of a closed editor, so that restoring may move it. */
export const releaseDraft = (key: string, instance: string) => {
  const draft = readDraft(key)
  if (draft?.instance === instance) storeDraft(key, { ...draft, instance: undefined })
}

export const DRAFT_ID_KEY = "razzoozle:editor-draft-id"

// Reload and crash keep the draft ID of a tab, but duplicating the tab copies it.
// Only Web Locks tell the two apart; without them every editor gets a new ID.
export const formerDraftId = () => {
  try {
    return navigator.locks ? sessionStorage.getItem(DRAFT_ID_KEY) : null
  } catch {
    return null
  }
}

/** Calls `onFree` unless an open editor holds this draft ID. The browser frees it even after a crash. */
export const lockDraftId = (id: string, onFree: () => Promise<void> | void, onHeld?: () => void) =>
  navigator.locks.request(`razzoozle:editor:${id}`, { ifAvailable: true }, (lock) => lock ? onFree() : onHeld?.())

export const removeDraft = (key: string) => {
  try {
    localStorage.removeItem(key)
  } catch {
    // The editor remains usable when storage is blocked.
  }
}

export const removeUnchangedDraft = ({ key, draft }: StoredDraft, expectedOwner?: Pick<EditorDraft, "instance">) => {
  const current = readDraft(key)
  if (current && current.savedAt !== draft.savedAt) return false
  if (expectedOwner && current?.instance && current.instance !== expectedOwner.instance) return false
  removeDraft(key)
  return true
}

/** Every draft of a quiz, or of new quizzes without an id. Newest first. */
export const findDrafts = (username: string | null, quizzId: string | null, mode: "quiz" | "template" = "quiz"): StoredDraft[] => {
  const key = draftKey(username, mode, quizzId)
  let keys: string[]
  try {
    keys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index) ?? "")
      .filter((item) => item.startsWith(key.slice(0, -1)))
  } catch {
    return []
  }
  return keys
    .flatMap((item) => {
      const draft = readDraft(item)
      return draft ? [{ key: item, draft }] : []
    })
    .sort((a, b) => b.draft.savedAt - a.draft.savedAt)
}

/** Latest draft of each saved quiz and every draft without a quiz id. */
export function listDrafts(username: string | null): (StoredDraft & { quizzId: string | null })[] {
  const prefix = JSON.stringify([DRAFT_KEY, username, "quiz"]).slice(0, -1) + ","
  let keys: (string | null)[]
  try {
    keys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index))
  } catch {
    return []
  }

  const drafts = keys.flatMap((key) => {
    if (!key?.startsWith(prefix)) return []
    let parts: unknown
    try {
      parts = JSON.parse(key)
    } catch {
      return []
    }
    if (!Array.isArray(parts) || (parts.length !== 4 && parts.length !== 5)) return []
    const quizzId: unknown = parts[3]
    if (quizzId !== null && typeof quizzId !== "string") return []
    if (parts.length === 5 && typeof parts[4] !== "string") return []
    const draft = readDraft(key)
    return draft ? [{ key, quizzId, draft }] : []
  }).sort((a, b) => b.draft.savedAt - a.draft.savedAt)

  const seen = new Set<string>()
  return drafts.filter(({ quizzId }) => {
    if (quizzId === null) return true
    if (seen.has(quizzId)) return false
    seen.add(quizzId)
    return true
  })
}
