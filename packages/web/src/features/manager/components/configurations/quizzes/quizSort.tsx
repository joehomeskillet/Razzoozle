import type { QuizzMeta } from "@razzoozle/common/types/game"
import Select from "@razzoozle/web/components/Select"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { ArrowDownWideNarrow } from "lucide-react"
import { useMemo, useState } from "react"
import { useTranslation } from "react-i18next"

import { SORT_KEYS, type SortKey } from "./types"

/** The order of the quiz lists, remembered per account. */
export const useQuizSort = () => {
  const username = useManagerStore((state) => state.username)
  const storageKey = username ? `razzoozle_quiz_sort_v1:${username}` : null
  const [choice, setChoice] = useState<{ storageKey: string | null; value: SortKey }>()
  const sortKey = useMemo((): SortKey => {
    if (choice?.storageKey === storageKey) return choice.value
    if (storageKey) {
      try {
        const saved = localStorage.getItem(storageKey)
        return SORT_KEYS.find((key) => key === saved) ?? "updated-desc"
      } catch {
        // Storage may be disabled.
      }
    }
    return "updated-desc"
  }, [choice, storageKey])
  const setSortKey = (value: SortKey) => {
    setChoice({ storageKey, value })
    if (!storageKey) return
    try {
      localStorage.setItem(storageKey, value)
    } catch {
      // Keep the choice for this visit even when storage is full.
    }
  }

  return { sortKey, setSortKey }
}

const updatedAt = (quiz: QuizzMeta) => {
  const date = Date.parse(quiz.updatedAt ?? "")
  return Number.isNaN(date) ? Number.NEGATIVE_INFINITY : date
}

export const compareQuizzes = (sortKey: SortKey) => (a: QuizzMeta, b: QuizzMeta): number => {
  if (sortKey === "name-asc") {
    return a.subject.localeCompare(b.subject)
  }
  if (sortKey === "updated-desc") {
    return updatedAt(b) - updatedAt(a) || a.subject.localeCompare(b.subject)
  }

  const countA = a.questionCount ?? 0
  const countB = b.questionCount ?? 0

  return sortKey === "count-asc" ? countA - countB : countB - countA
}

export const QuizSortSelect = ({ value, onChange }: { value: SortKey; onChange: (value: SortKey) => void }) => {
  const { t } = useTranslation()

  return (
    <div className="relative shrink-0 max-sm:size-11 max-sm:rounded-sm max-sm:ring-2 max-sm:ring-inset max-sm:ring-ink-subtle max-sm:focus-within:outline-2 sm:max-w-1/2">
      <ArrowDownWideNarrow aria-hidden className="pointer-events-none absolute inset-3 size-5 sm:hidden" />
      <label htmlFor="quizz-sort" className="sr-only">
        {t("manager:quizz.sort")}
      </label>
      <Select
        id="quizz-sort"
        className="max-w-full border-2 text-sm max-sm:absolute max-sm:inset-0 max-sm:h-full max-sm:px-0 max-sm:opacity-0"
        value={value}
        onChange={(event) => onChange(event.target.value as SortKey)}
        aria-label={t("manager:quizz.sort")}
      >
        <option value="name-asc">{t("manager:quizz.sortNameAsc")}</option>
        <option value="updated-desc">{t("manager:quizz.sortLastEdited")}</option>
        <option value="count-desc">{t("manager:quizz.sortCountDesc")}</option>
        <option value="count-asc">{t("manager:quizz.sortCountAsc")}</option>
      </Select>
    </div>
  )
}
