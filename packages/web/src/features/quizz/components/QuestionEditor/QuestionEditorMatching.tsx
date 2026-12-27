import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { useTranslation } from "react-i18next"
import { AddButton, EditorCard, EntryInput, insertAt, RemoveButton, UndoNotice, useRemoved } from "./editorParts"
import QuestionEditorSlotOptions, {
  type SlotDraft,
} from "./QuestionEditorSlotOptions"

type MatchDraft = SlotDraft & { label: string }

const MAX_ITEMS = 12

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
  const [removed, setRemoved] = useRemoved<{ index: number; item: MatchDraft }>(leftItems.length)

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

  // Most pairs share their options. Which one is right must be chosen again.
  const addItem = () => {
    const { options } = leftItems[leftItems.length - 1]
    persist([
      ...leftItems,
      options.some((option) => option.trim()) ? { label: "", options, correctIndex: -1 } : defaultItem(),
    ])
  }

  const removeItem = (idx: number) => {
    const item = leftItems[idx]
    setRemoved([item.label, ...item.options].some((text) => text.trim()) ? { index: idx, item } : null)
    persist(leftItems.filter((_, i) => i !== idx))
  }

  return (
    <EditorCard title={t("quizz:type.matching")}>
      {leftItems.map((item, i) => (
        <div key={i} className="flex flex-col gap-3 rounded-lg border border-line p-3">
          <div className="flex flex-col gap-1">
            <p className="text-sm font-medium text-ink-muted">
              {t("quizz:matching.groupLegend", { index: i + 1 })}
            </p>
            <div className="flex items-start gap-2">
              <EntryInput
                path={["leftItems", i, "label"]}
                value={item.label}
                onChange={(e) => setItem(i, { ...item, label: e.target.value })}
                placeholder={t("quizz:matching.labelPlaceholder")}
                data-testid={`matching-label-${i}`}
              />
              {leftItems.length > 1 && (
                <RemoveButton label={t("quizz:matching.removeItem")} onClick={() => removeItem(i)} />
              )}
            </div>
          </div>
          <QuestionEditorSlotOptions
            // An option removed here must not come back in the pair that moves up.
            key={leftItems.length}
            slot={{ options: item.options, correctIndex: item.correctIndex }}
            groupIndex={i}
            onChange={(s) => setItem(i, { ...item, ...s })}
            i18nPrefix="matching"
            testIdPrefix={`matching-item-${i}`}
          />
        </div>
      ))}

      {removed && (
        <UndoNotice
          onUndo={() => {
            persist(insertAt(leftItems, removed.index, removed.item))
            setRemoved(null)
          }}
        />
      )}
      {leftItems.length < MAX_ITEMS && (
        <AddButton label={t("quizz:matching.addItem")} onClick={addItem} data-testid="matching-add-item" />
      )}
    </EditorCard>
  )
}

export default QuestionEditorMatching
