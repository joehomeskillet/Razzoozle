import Button from "@razzoozle/web/components/Button"
import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { MAX_SEQUENCING_ITEMS } from "@razzoozle/web/features/quizz/pendingEntry"
import { ArrowDown, ArrowUp } from "lucide-react"
import { useTranslation } from "react-i18next"
import { v7 as uuid } from "uuid"
import { AddButton, EditorCard, insertAt, MathEntry, RemoveButton, UndoNotice, useRemoved } from "./editorParts"

const QuestionEditorSequencing = () => {
  const { currentQuestion, currentIndex, updateQuestion } = useQuizzEditor()
  const { t } = useTranslation("quizz")

  const items = currentQuestion.items ?? []
  const correctOrder = currentQuestion.correctOrder ?? []
  const newItemLabel = currentQuestion.sequencingDraft ?? ""

  // Get items in the order defined by correctOrder
  const orderedItems = correctOrder
    .map((id) => items.find((item) => item.id === id))
    .filter(Boolean) as typeof items
  const [removed, setRemoved] = useRemoved<{ index: number; item: (typeof items)[number] }>(items.length)

  const updateItemLabel = (id: string, label: string) => {
    const next = items.map((item) => (item.id === id ? { ...item, label } : item))
    updateQuestion(currentIndex, { items: next })
  }

  const addItem = () => {
    if (items.length >= MAX_SEQUENCING_ITEMS) {
      return
    }
    const trimmedLabel = newItemLabel.trim()
    if (!trimmedLabel) {
      return
    }
    const newId = uuid()
    const newItems = [...items, { id: newId, label: trimmedLabel }]
    const newOrder = [...correctOrder, newId]
    updateQuestion(currentIndex, { items: newItems, correctOrder: newOrder, sequencingDraft: undefined })
  }

  const removeItem = (id: string) => {
    const index = correctOrder.indexOf(id)
    const item = orderedItems[index]
    setRemoved(item?.label.trim() ? { index, item } : null)
    const nextItems = items.filter((item) => item.id !== id)
    const nextOrder = correctOrder.filter((orderId) => orderId !== id)
    updateQuestion(currentIndex, { items: nextItems, correctOrder: nextOrder })
  }

  const moveItemUp = (id: string) => {
    const idx = correctOrder.indexOf(id)
    if (idx <= 0) {
      return
    }
    const next = [...correctOrder]
    const temp = next[idx]!
    next[idx] = next[idx - 1]!
    next[idx - 1] = temp
    updateQuestion(currentIndex, { correctOrder: next })
  }

  const moveItemDown = (id: string) => {
    const idx = correctOrder.indexOf(id)
    if (idx >= correctOrder.length - 1) {
      return
    }
    const next = [...correctOrder]
    const temp = next[idx]!
    next[idx] = next[idx + 1]!
    next[idx + 1] = temp
    updateQuestion(currentIndex, { correctOrder: next })
  }

  return (
    <EditorCard title={t("quizz:sequencing.itemsLabel")} hint={t(items.length < 2 ? "quizz:sequencing.minItemsRequired" : "quizz:sequencing.preview")}>
      {orderedItems.length > 0 && (
        <div className="flex flex-col gap-2">
          {orderedItems.map((item) => (
            <div key={item.id} className="flex flex-wrap items-start gap-2">
              <MathEntry
                path={["items", items.indexOf(item)]}
                data-issue-path={`items.${items.indexOf(item)}.label`}
                data-testid={`sequencing-item-${items.indexOf(item)}`}
                className="basis-full sm:basis-0"
                placeholder={t("quizz:sequencing.itemPlaceholder")}
                text={item.label}
                onText={(label) => updateItemLabel(item.id, label)}
              />
              <Button
                variant="ghost"
                size="icon"
                onClick={() => moveItemUp(item.id)}
                disabled={correctOrder.indexOf(item.id) === 0}
                aria-label={t("quizz:sequencing.moveUp")}
                data-issue-path={`correctOrder.${correctOrder.indexOf(item.id)}`}
              >
                <ArrowUp aria-hidden />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => moveItemDown(item.id)}
                disabled={correctOrder.indexOf(item.id) === correctOrder.length - 1}
                aria-label={t("quizz:sequencing.moveDown")}
                data-issue-path={`correctOrder.${correctOrder.indexOf(item.id)}`}
              >
                <ArrowDown aria-hidden />
              </Button>
              {items.length > 2 && (
                <RemoveButton label={t("quizz:sequencing.removeItem")} onClick={() => removeItem(item.id)} />
              )}
            </div>
          ))}
        </div>
      )}

      {removed && (
        <UndoNotice
          onUndo={() => {
            updateQuestion(currentIndex, {
              items: [...items, removed.item],
              correctOrder: insertAt(correctOrder, removed.index, removed.item.id),
            })
            setRemoved(null)
          }}
        />
      )}
      <div className="flex flex-col gap-2">
        <MathEntry
          // Without any item, "too few" is about this field.
          path={items.length > 0 ? ["sequencingDraft"] : ["items"]}
          data-testid="sequencing-new-item"
          data-add-entry
          text={newItemLabel}
          onText={(text) => updateQuestion(currentIndex, { sequencingDraft: text || undefined })}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return
            e.preventDefault()
            addItem()
          }}
          placeholder={t("quizz:sequencing.newItemPlaceholder")}
        />
        <AddButton
          label={t("quizz:sequencing.addItem")}
          onClick={addItem}
          disabled={items.length >= MAX_SEQUENCING_ITEMS || !newItemLabel.trim()}
        />
      </div>
    </EditorCard>
  )
}

export default QuestionEditorSequencing
