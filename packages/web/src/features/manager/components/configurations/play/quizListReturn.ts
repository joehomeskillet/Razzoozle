import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import type { SortKey } from "../quizzes/types"

interface QuizListReturn {
  search: string
  sortKey: SortKey
  section: "active" | "archive"
  activeFilterId: number | null
  selectedId: string | null
  /** The edited row can differ from the quiz selected for play. */
  scrollAnchor: string | null
}

let pending: QuizListReturn | undefined

// The list is unmounted while the editor is open, including during logout.
useManagerStore.subscribe((state, previous) => {
  if (state.username !== previous.username) pending = undefined
})

export function rememberQuizList(list: QuizListReturn) {
  if (!useManagerStore.getState().username) return
  const { search, sortKey, section, activeFilterId, selectedId, scrollAnchor } = list
  pending = { search, sortKey, section, activeFilterId, selectedId, scrollAnchor }
}

export function rememberCreatedQuiz(id: string) {
  if (pending) pending.scrollAnchor = id
}

/** Consume once on return from the editor, outside React render. */
export function takeQuizListReturn() {
  const list = pending
  pending = undefined
  return list
}
