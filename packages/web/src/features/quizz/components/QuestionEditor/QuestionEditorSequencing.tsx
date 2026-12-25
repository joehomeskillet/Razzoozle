import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { MAX_SEQUENCING_ITEMS } from "@razzoozle/web/features/quizz/pendingEntry"
import { ArrowDown, ArrowUp, Minus, Plus } from "lucide-react"
import { useTranslation } from "react-i18next"
import { v7 as uuid } from "uuid"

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
    if (items.length <= 2) {
      return
    }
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
    <div className="z-10 flex flex-col gap-4 rounded-[var(--radius-theme)] border border-[var(--border-hairline)] bg-[var(--surface)] p-4 shadow-[var(--shadow-flat)]">
      <div className="flex flex-col gap-3">
        <label className="text-sm font-semibold text-ink-muted">
          {t("quizz:sequencing.itemsLabel", {
            defaultValue: "Items to order",
          })}
        </label>

        <div className="flex gap-2">
          <input
            type="text"
            data-testid="sequencing-new-item"
            value={newItemLabel}
            onChange={(e) => updateQuestion(currentIndex, { sequencingDraft: e.target.value || undefined })}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.nativeEvent.isComposing || e.keyCode === 229) return
              e.preventDefault()
              addItem()
            }}
            className="min-h-11 min-w-0 flex-1 rounded-lg border border-[var(--border-hairline)] bg-surface px-3 py-2 text-ink placeholder:text-ink-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
            placeholder={t("quizz:sequencing.newItemPlaceholder", {
              defaultValue: "Type new item...",
            })}
          />
          <button
            type="button"
            onClick={addItem}
            disabled={items.length >= MAX_SEQUENCING_ITEMS || !newItemLabel.trim()}
            aria-label={t("quizz:sequencing.addItem", {
              defaultValue: "Add item",
            })}
            className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-surface-4 text-ink-medium transition-colors enabled:hover:bg-surface-5 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
          >
            <Plus className="size-5" />
          </button>
        </div>

        <div className="flex flex-col gap-3">
          {orderedItems.map((item) => (
            <div key={item.id} className="flex flex-wrap items-stretch gap-2">
              <input
                data-testid={`sequencing-item-${items.indexOf(item)}`}
                className="min-h-11 min-w-0 flex-1 basis-full sm:basis-0 rounded-lg border border-[var(--border-hairline)] bg-surface px-3 py-2 text-ink placeholder:text-ink-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
                placeholder={t("quizz:sequencing.itemPlaceholder", {
                  defaultValue: "Item text",
                })}
                value={item.label}
                onChange={(e) => updateItemLabel(item.id, e.target.value)}
              />
              <button
                type="button"
                onClick={() => moveItemUp(item.id)}
                disabled={correctOrder.indexOf(item.id) === 0}
                aria-label={t("quizz:sequencing.moveUp", {
                  defaultValue: "Move up",
                })}
                className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg bg-surface-4 text-ink-medium transition-colors enabled:hover:bg-surface-5 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
              >
                <ArrowUp className="size-4" />
              </button>
              <button
                type="button"
                onClick={() => moveItemDown(item.id)}
                disabled={
                  correctOrder.indexOf(item.id) === correctOrder.length - 1
                }
                aria-label={t("quizz:sequencing.moveDown", {
                  defaultValue: "Move down",
                })}
                className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg bg-surface-4 text-ink-medium transition-colors enabled:hover:bg-surface-5 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
              >
                <ArrowDown className="size-4" />
              </button>
              <button
                type="button"
                onClick={() => removeItem(item.id)}
                disabled={items.length <= 2}
                aria-label={t("quizz:sequencing.removeItem", {
                  defaultValue: "Remove item",
                })}
                className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg bg-status-offline-bg text-status-offline-text transition-colors enabled:hover:bg-danger-hover disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
              >
                <Minus className="size-5" />
              </button>
            </div>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <p className="text-xs font-semibold text-ink-medium">
          {t("quizz:sequencing.preview", {
            defaultValue: "Players will order these items",
          })}
        </p>
        <div className="flex flex-wrap gap-2">
          {orderedItems.map((item) => (
            <span
              key={item.id}
              className="inline-flex max-w-full items-center rounded-full wrap-anywhere bg-surface-3 px-3 py-1 text-sm text-ink-muted"
            >
              {item.label || "—"}
            </span>
          ))}
        </div>
      </div>

      {items.length < 2 && (
        <p className="text-sm text-status-pending-text">
          {t("quizz:sequencing.minItemsRequired", {
            defaultValue: "At least 2 items required",
          })}
        </p>
      )}
    </div>
  )
}

export default QuestionEditorSequencing
