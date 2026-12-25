import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Button from "@razzoozle/web/components/Button"
import BulkNamePreview from "@razzoozle/web/components/manager/BulkNamePreview"
import DialogPanel from "@razzoozle/web/components/manager/DialogPanel"
import { useTranslation } from "react-i18next"

import type { useQuizzManager } from "./useQuizzManager"

type QuizzDialogsProps = Pick<
  ReturnType<typeof useQuizzManager>,
  | "pendingDelete"
  | "setPendingDelete"
  | "handleDelete"
  | "bulkDeleteOpen"
  | "setBulkDeleteOpen"
  | "pendingDuplicate"
  | "setPendingDuplicate"
  | "handleDuplicate"
  | "importPreview"
  | "confirmImport"
  | "dismissImportPreview"
> & {
  importPreviewId: string
  busy: boolean
  selectionCount: number
  /** Subjects of the selected quizzes, in list order. */
  selectedSubjects: readonly string[]
  handleBulkDelete: () => void
  onCloseAutoFocus?: (event: Event) => void
}

const QuizzDialogs = ({
  pendingDelete,
  setPendingDelete,
  handleDelete,
  bulkDeleteOpen,
  setBulkDeleteOpen,
  busy,
  selectionCount,
  selectedSubjects,
  handleBulkDelete,
  onCloseAutoFocus,
  pendingDuplicate,
  setPendingDuplicate,
  handleDuplicate,
  importPreview,
  importPreviewId,
  confirmImport,
  dismissImportPreview,
}: QuizzDialogsProps) => {
  const { t } = useTranslation()

  return (
    <>
      <AlertDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPendingDelete(null)
          }
        }}
        title={t("manager:quizz.delete")}
        description={t("manager:quizz.deleteConfirm", {
          name: pendingDelete?.subject ?? "",
        })}
        confirmLabel={t("common:delete")}
        onConfirm={handleDelete}
        onCloseAutoFocus={onCloseAutoFocus}
      />

      <AlertDialog
        open={bulkDeleteOpen}
        onOpenChange={setBulkDeleteOpen}
        title={t("manager:quizz.bulkDeleteTitle")}
        description={
          <BulkNamePreview items={selectedSubjects} getName={(subject) => subject}>
            {t("manager:quizz.bulkDeleteConfirm", { count: selectionCount })}
          </BulkNamePreview>
        }
        confirmLabel={t("manager:bulk.deleteSelected")}
        confirmDisabled={busy}
        onConfirm={handleBulkDelete}
      />

      <AlertDialog
        open={pendingDuplicate !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPendingDuplicate(null)
          }
        }}
        title={t("manager:quizz.duplicateTitle")}
        description={t("manager:quizz.duplicateConfirm", {
          name: pendingDuplicate?.subject ?? "",
        })}
        confirmLabel={t("manager:quizz.duplicateAction")}
        confirmVariant="primary"
        onConfirm={handleDuplicate}
        onCloseAutoFocus={onCloseAutoFocus}
      />

      <DialogPanel
        open={importPreview !== null}
        contentId={importPreviewId}
        onOpenChange={(open) => {
          if (!open) {
            dismissImportPreview()
          }
        }}
        titleId="quizz-csv-preview-title"
        title={t("manager:quizz.csv.title")}
        subtitle={importPreview?.quizz?.subject}
        contentTestId="quizz-csv-preview"
        footer={
          <>
            <Button variant="secondary" onClick={dismissImportPreview}>
              {t("common:cancel")}
            </Button>
            <Button
              onClick={confirmImport}
              disabled={!importPreview?.quizz}
              data-testid="quizz-csv-confirm"
            >
              {t("manager:quizz.csv.confirm")}
            </Button>
          </>
        }
      >
        <p className="mt-4 text-sm text-[var(--ink)]">
          {t("manager:quizz.csv.ready", {
            count: importPreview?.quizz?.questions.length ?? 0,
          })}
        </p>
        {importPreview && importPreview.errors.length > 0 && (
          <>
            <p className="text-status-offline-text mt-4 text-sm font-semibold">
              {t("manager:quizz.csv.skipped", {
                count: importPreview.errors.length,
              })}
            </p>
            <ul
              tabIndex={0}
              aria-label={t("manager:quizz.csv.skipped", {
                count: importPreview.errors.length,
              })}
              className="mt-2 max-h-60 space-y-1 overflow-y-auto text-sm text-[var(--ink-muted)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
            >
              {importPreview.errors.map(({ line, message, field }) => (
                <li key={`${line}-${message}`}>
                  {t("manager:quizz.csv.line", { line })}:{" "}
                  {t([message, "manager:quizz.csv.invalidField"], { field })}
                </li>
              ))}
            </ul>
          </>
        )}
      </DialogPanel>
    </>
  )
}

export default QuizzDialogs
