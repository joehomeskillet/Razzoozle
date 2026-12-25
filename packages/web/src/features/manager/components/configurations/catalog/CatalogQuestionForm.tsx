import Button from "@razzoozle/web/components/Button"
import Input from "@razzoozle/web/components/Input"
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
        className="flex min-h-0 flex-1 flex-col bg-[var(--surface-2)]"
      >
        <fieldset
          disabled={locked}
          aria-disabled={locked || undefined}
          className="m-0 flex min-h-0 min-w-0 flex-1 flex-col border-0 p-0"
          onPointerDownCapture={
            locked ? (event) => event.stopPropagation() : undefined
          }
          onKeyDownCapture={
            locked ? (event) => event.stopPropagation() : undefined
          }
        >
          <QuestionEditor excludeTypes={["vokabelliste"]}>
            <section className="flex flex-col gap-2">
              <label
                id="catalog-tags-label"
                htmlFor="catalog-tags"
                className="w-fit text-sm font-semibold text-[var(--ink)]"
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
                  className="min-h-11 w-full rounded-[var(--radius-theme)] border-2 border-[var(--border-hairline)] bg-[var(--surface)] p-2 text-lg font-semibold break-words text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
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
                  className="min-h-11 w-full rounded-[var(--radius-theme)] bg-[var(--surface)]"
                />
              )}
            </section>

            {klassenEnabled && labels.length > 0 && (
              <section className="flex flex-col gap-2">
                <label className="w-fit text-sm font-semibold text-[var(--ink)]">
                  {t("manager:labels.assignLabel")}
                </label>
                <div className="rounded-[var(--radius-theme)] bg-[var(--surface)] p-4 shadow-sm">
                  <div className="flex flex-wrap gap-2">
                    {labels.length === 0 ? (
                      <p className="text-sm text-[var(--ink-subtle)]">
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
                            size="md"
                            disabled={locked}
                            onClick={() => handleLabelToggle(label.id)}
                            className={`rounded-full px-3 py-1.5 text-xs ${
                              isSelected
                                ? "ring-2 ring-offset-2 ring-[var(--color-primary)]"
                                : "border border-[var(--line)] hover:border-[var(--ink-medium)]"
                            }`}
                            classNameContent="gap-1.5"
                          >
                            <LabelChip label={label} />
                          </Button>
                        )
                      })
                    )}
                  </div>
                </div>
              </section>
            )}
          </QuestionEditor>
        </fieldset>
      </div>

      <footer className="flex shrink-0 justify-end gap-2 border-t border-[var(--line)] bg-[var(--surface)] px-4 py-3 sm:px-6">
        <Button
          type="button"
          variant="secondary"
          onClick={onClose}
          disabled={saving}
        >
          {t(readOnly ? "common:close" : "common:cancel")}
        </Button>
        {!readOnly && (
          <Button
            type="button"
            variant="primary"
            onClick={handleSave}
            disabled={saving}
            aria-busy={saving}
          >
            {t("common:save")}
          </Button>
        )}
      </footer>
    </>
  )
}
