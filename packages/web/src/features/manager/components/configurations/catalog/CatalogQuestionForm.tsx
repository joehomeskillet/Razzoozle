import { fieldLabel } from "../../console/formStyles"
import Button from "@razzoozle/web/components/Button"
import Input, { fieldClasses } from "@razzoozle/web/components/Input"
import LabelChip from "@razzoozle/web/components/labels/LabelChip"
import QuestionEditor from "@razzoozle/web/features/quizz/components/QuestionEditor"
import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { adoptPendingEntry } from "@razzoozle/web/features/quizz/pendingEntry"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { useLabelManager } from "@razzoozle/web/features/manager/components/configurations/labels/useLabelManager"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"
import type { CatalogQuestionFormProps } from "./types"
import { parseTags, prepareCatalogQuestion } from "./utils"

export const CatalogQuestionForm = ({
  mode,
  editingEntry,
  tagsValue,
  onTagsChange,
  onClose,
  onSaveStart,
  saving,
  selectedLabelIds,
  labelsChanged,
  onLabelIdsChange,
}: CatalogQuestionFormProps) => {
  const { currentQuestion, updateQuestionById } = useQuizzEditor()
  const { t } = useTranslation()
  const { labels } = useLabelManager()
  const klassenEnabled = useManagerStore((s) => s.config?.klassenEnabled ?? false)
  const readOnly = mode === "view"
  // Chrome 100 ignores `inert`. Disabled controls are what actually lock the form.
  const locked = readOnly || saving

  // Labels stay a draft until the entry is saved, so "cancel" discards them too.
  const handleLabelToggle = (labelId: number) => {
    if (locked) {
      return
    }

    onLabelIdsChange(
      selectedLabelIds.includes(labelId)
        ? selectedLabelIds.filter((id) => id !== labelId)
        : [...selectedLabelIds, labelId],
    )
  }

  const handleSave = () => {
    if (readOnly) {
      return
    }

    const entry = adoptPendingEntry(currentQuestion)
    const { question, error } = entry.issue
      ? { error: entry.issue.message }
      : prepareCatalogQuestion(entry.question)

    if (error !== undefined) {
      toast.error(t(error))

      return
    }

    if (entry.question !== currentQuestion) updateQuestionById(currentQuestion.id, entry.question)

    const entryId = mode === "edit" ? editingEntry?.id : undefined
    const tags = parseTags(tagsValue)
    onSaveStart({
      entryId,
      question,
      labelIds: selectedLabelIds,
      labelsChanged,
      tags: tags.length > 0 ? tags : undefined,
    })
  }

  return (
    <>
      {/* `inert` plus disabled controls. Drop-pin zones are divs, so capture stops them too. */}
      <div
        inert={saving}
        className="flex min-h-0 flex-1 flex-col overflow-hidden bg-surface-2"
      >
        <fieldset
          disabled={locked}
          aria-disabled={locked || undefined}
          // Only disables. As a flex box Chrome gives its child the full content
          // height once the window has no fixed height, and the end is cut off.
          className="contents"
          onPointerDownCapture={
            locked ? (event) => event.stopPropagation() : undefined
          }
          onKeyDownCapture={
            locked ? (event) => event.stopPropagation() : undefined
          }
        >
          <QuestionEditor excludeTypes={["vokabelliste"]}>
            <section className="flex flex-col gap-1">
              <label
                id="catalog-tags-label"
                htmlFor="catalog-tags"
                className={fieldLabel}
              >
                {t("manager:catalog.tags")}
              </label>
              {readOnly ? (
                // Not a form control: the disabled fieldset would take away its
                // focus. Focusing selects the text, ready to be copied.
                <div
                  id="catalog-tags"
                  role="textbox"
                  aria-readonly
                  aria-multiline
                  aria-labelledby="catalog-tags-label"
                  tabIndex={0}
                  onFocus={(e) =>
                    window.getSelection()?.selectAllChildren(e.currentTarget)
                  }
                  className={`${fieldClasses} w-full px-3 wrap-anywhere`}
                >
                  {tagsValue}
                </div>
              ) : (
                <Input
                  id="catalog-tags"
                  value={tagsValue}
                  onChange={(e) => {
                    if (locked) {
                      return
                    }

                    onTagsChange(e.target.value)
                  }}
                  readOnly={locked}
                  disabled={saving}
                  placeholder={t("manager:catalog.tagsPlaceholder")}
                  className="w-full"
                />
              )}
            </section>

            {klassenEnabled && labels.length > 0 && (
              <section className="flex flex-col gap-1">
                <label className={fieldLabel}>
                  {t("manager:labels.assignLabel")}
                </label>
                <div className="flex flex-wrap gap-2">
                  {labels.length === 0 ? (
                    <p className="text-sm text-ink-subtle">
                      {t("manager:labels.noLabels")}
                    </p>
                  ) : (
                    labels.map((label) => {
                      const isSelected = selectedLabelIds.includes(label.id)
                      return (
                        <Button
                          key={label.id}
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={locked}
                          aria-label={label.name}
                          aria-pressed={isSelected}
                          onClick={() => handleLabelToggle(label.id)}
                          className={isSelected ? "ring-2 ring-brand-primary ring-offset-2" : undefined}
                        >
                          <LabelChip label={label} />
                        </Button>
                      )
                    })
                  )}
                </div>
              </section>
            )}
          </QuestionEditor>
        </fieldset>
      </div>

      {/* Reading has one way out: the X in the header. */}
      {!readOnly && (
        <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-line bg-surface px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] max-sm:items-stretch max-sm:*:grow max-sm:*:basis-32 sm:px-6 sm:pb-3">
          <Button
            type="button"
            variant="secondary"
            onClick={onClose}
            disabled={saving}
          >
            {t("common:cancel")}
          </Button>
          <Button
            type="button"
            variant="primary"
            onClick={handleSave}
            disabled={saving}
            aria-busy={saving}
          >
            {t("common:save")}
          </Button>
        </footer>
      )}
    </>
  )
}
