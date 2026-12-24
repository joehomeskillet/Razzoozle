import * as Dialog from "@radix-ui/react-dialog"
import type { QuizzWithId } from "@razzoozle/common/types/game"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Button from "@razzoozle/web/components/Button"
import {
  QuizzEditorProvider,
  useQuizzEditor,
} from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { X } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { CatalogQuestionForm } from "./CatalogQuestionForm"
import type { CatalogQuestionModalProps } from "./types"

const activeElement = () =>
  document.activeElement instanceof HTMLElement ? document.activeElement : null

const CatalogQuestionDialog = ({
  mode,
  editingEntry,
  onClose,
  onSaveStart,
  saving,
}: Omit<CatalogQuestionModalProps, "open">) => {
  const { t } = useTranslation()
  const { isDirty } = useQuizzEditor()
  const initialTags = (editingEntry?.tags ?? []).join(", ")
  const initialLabelIds = editingEntry?.labelIds ?? []
  const [tagsValue, setTagsValue] = useState(initialTags)
  const [selectedLabelIds, setSelectedLabelIds] = useState(initialLabelIds)
  const [discardOpen, setDiscardOpen] = useState(false)
  const contentRef = useRef<HTMLDivElement>(null)
  // Radix returns the focus to a Dialog.Trigger; this dialog is opened from the
  // list, so remember the opener and the control that asked to close.
  const [opener] = useState(activeElement)
  const closeRequestRef = useRef<HTMLElement | null>(null)

  const labelsChanged =
    selectedLabelIds.length !== initialLabelIds.length ||
    selectedLabelIds.some((id) => !initialLabelIds.includes(id))

  const requestClose = () => {
    if (saving) {
      return
    }

    if (isDirty || labelsChanged || tagsValue !== initialTags) {
      closeRequestRef.current = activeElement()
      setDiscardOpen(true)

      return
    }

    onClose()
  }

  useEffect(() => {
    if (!discardOpen) {
      closeRequestRef.current?.focus()
    }
  }, [discardOpen])

  return (
    // Not `modal`: the type selector's list is portalled to <body>, where a
    // modal Radix dialog would block pointer and focus. The dialog covers the
    // whole screen and Radix still keeps Tab inside it.
    <Dialog.Root
      open
      modal={false}
      onOpenChange={(next) => {
        if (!next) {
          requestClose()
        }
      }}
    >
      <Dialog.Content
        ref={contentRef}
        aria-modal="true"
        aria-describedby={undefined}
        onInteractOutside={(event) => event.preventDefault()}
        onEscapeKeyDown={(event) => {
          // An open list inside the dialog is the topmost layer.
          if (contentRef.current?.querySelector('[aria-expanded="true"]')) {
            event.preventDefault()
          }
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          opener?.focus()
        }}
        className="fixed inset-0 z-40 flex flex-col overflow-hidden bg-[var(--surface)]"
      >
        <header className="flex shrink-0 items-center gap-3 border-b border-[var(--line)] bg-gradient-to-r from-[var(--accent-tint)] to-[var(--surface)] px-4 py-3 sm:px-6">
          <div className="min-w-0 flex-1">
            <Dialog.Title className="truncate text-lg font-semibold text-[var(--ink)]">
              {mode === "edit"
                ? t("manager:catalog.edit")
                : t("manager:catalog.addManual")}
            </Dialog.Title>
          </div>
          <Button
            variant="ghost"
            size="icon"
            type="button"
            onClick={requestClose}
            aria-label={t("common:cancel")}
          >
            <X className="size-5" aria-hidden />
          </Button>
        </header>

        <CatalogQuestionForm
          mode={mode}
          editingEntry={editingEntry}
          tagsValue={tagsValue}
          onTagsChange={setTagsValue}
          onClose={requestClose}
          onSaveStart={onSaveStart}
          saving={saving}
          selectedLabelIds={selectedLabelIds}
          labelsChanged={labelsChanged}
          onLabelIdsChange={setSelectedLabelIds}
        />

        <AlertDialog
          open={discardOpen}
          onOpenChange={setDiscardOpen}
          title={t("manager:editor.leaveTitle")}
          description={t("manager:catalog.discardDescription")}
          confirmLabel={t("manager:editor.discard")}
          onConfirm={onClose}
        />
      </Dialog.Content>
    </Dialog.Root>
  )
}

export const CatalogQuestionModal = ({
  open,
  ...props
}: CatalogQuestionModalProps) => {
  const { mode, editingEntry } = props

  if (!open) {
    return null
  }

  const initialData: QuizzWithId | undefined = editingEntry
    ? {
        id: editingEntry.id,
        subject: "catalog",
        questions: [editingEntry.question],
      }
    : undefined
  const providerKey =
    mode === "edit" && editingEntry ? `edit-${editingEntry.id}` : "add"

  return (
    <QuizzEditorProvider key={providerKey} initialData={initialData}>
      <CatalogQuestionDialog {...props} />
    </QuizzEditorProvider>
  )
}
