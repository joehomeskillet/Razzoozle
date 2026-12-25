import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { Minus, Plus } from "lucide-react"
import { useTranslation } from "react-i18next"
import QuestionEditorSlotOptions, {
  type SlotDraft,
} from "./QuestionEditorSlotOptions"

type MatchDraft = SlotDraft & { label: string }

const defaultItem = (): MatchDraft => ({
  label: "",
  options: ["", ""],
  correctIndex: 0,
})

const QuestionEditorMatching = () => {
  const { currentQuestion, currentIndex, updateQuestion } = useQuizzEditor()
  const { t } = useTranslation("quizz")

  const leftItems: MatchDraft[] =
    currentQuestion.leftItems?.length
      ? currentQuestion.leftItems.map((i) => ({
          label: i.label,
          options: i.options,
          correctIndex: i.correctIndex,
        }))
      : [defaultItem()]

  const persist = (next: MatchDraft[]) => {
    updateQuestion(currentIndex, {
      type: "matching",
      leftItems: next,
      answers: undefined,
      solutions: undefined,
    })
  }

  const setItem = (idx: number, item: MatchDraft) => {
    const next = leftItems.slice()
    next[idx] = item
    persist(next)
  }

  const addItem = () => {
    if (leftItems.length >= 12) return
    persist([...leftItems, defaultItem()])
  }

  const removeItem = (idx: number) => {
    if (leftItems.length <= 1) return
    persist(leftItems.filter((_, i) => i !== idx))
  }

  return (
    <div className="z-10 flex flex-col gap-4 rounded-[var(--radius-theme)] border border-[var(--border-hairline)] bg-[var(--surface)] p-4 shadow-[var(--shadow-flat)]">
      {leftItems.map((item, i) => (
        <div key={i} className="flex flex-col gap-2 rounded-lg border border-line p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-semibold text-ink-muted">
              #{i + 1}
            </span>
            <button
              type="button"
              onClick={() => removeItem(i)}
              disabled={leftItems.length <= 1}
              className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg border border-line bg-status-offline-bg text-status-offline-text transition-colors enabled:hover:bg-danger-hover px-2 text-sm disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
              aria-label={t("quizz:matching.removeItem", {
                defaultValue: "Remove pair",
              })}
            >
              <Minus className="h-4 w-4" />
            </button>
          </div>
          <input
            type="text"
            value={item.label}
            onChange={(e) => setItem(i, { ...item, label: e.target.value })}
            placeholder={t("quizz:matching.labelPlaceholder", {
              defaultValue: "Left label",
            })}
            className="min-h-11 min-w-0 rounded-lg border border-line bg-surface px-3 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
            data-testid={`matching-label-${i}`}
          />
          <QuestionEditorSlotOptions
            slot={{ options: item.options, correctIndex: item.correctIndex }}
            groupIndex={i}
            onChange={(s) => setItem(i, { ...item, ...s })}
            i18nPrefix="matching"
            testIdPrefix={`matching-item-${i}`}
          />
        </div>
      ))}

      <button
        type="button"
        onClick={addItem}
        className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-dashed border-line text-sm font-medium transition-colors enabled:hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
        data-testid="matching-add-item"
      >
        <Plus className="h-4 w-4" />
        {t("quizz:matching.addItem", { defaultValue: "Add pair" })}
      </button>
    </div>
  )
}

export default QuestionEditorMatching
