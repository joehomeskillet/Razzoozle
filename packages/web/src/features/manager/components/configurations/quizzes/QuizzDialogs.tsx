import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Button from "@razzoozle/web/components/Button"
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
  selectionCount: number
  /** Subjects of the selected quizzes, in list order. */
  selectedSubjects: readonly string[]
  handleBulkDelete: () => void
}

const QuizzDialogs = ({
  pendingDelete,
  setPendingDelete,
  handleDelete,
  bulkDeleteOpen,
  setBulkDeleteOpen,
  selectionCount,
  selectedSubjects,
  handleBulkDelete,
  pendingDuplicate,
  setPendingDuplicate,
  handleDuplicate,
  importPreview,
  confirmImport,
  dismissImportPreview,
}: QuizzDialogsProps) => {
  const { t } = useTranslation()
  // Same preview as ConfigUsers: the first five names, then bulk.andNMore.
  const listedSubjects = selectedSubjects.slice(0, 5)
  const remainingSubjects = selectedSubjects.length - listedSubjects.length
  const subjectPreview =
    remainingSubjects > 0
      ? `${listedSubjects.join(", ")} ${t("manager:bulk.andNMore", { count: remainingSubjects })}`
      : listedSubjects.join(", ")
  const confirmText = t("manager:quizz.bulkDeleteConfirm", {
    count: selectionCount,
  })
  // Five allowed titles (255 characters) wrap onto many lines. Cap the preview
  // so the dialog actions stay on screen; AlertDialog itself has no max height.
  const bulkDeleteDescription = subjectPreview ? (
    <>
      <span className="block max-h-40 overflow-y-auto break-words">
        {subjectPreview}
      </span>
      <span className="mt-4 block">{confirmText}</span>
    </>
  ) : (
    confirmText
  )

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
      />

      <AlertDialog
        open={bulkDeleteOpen}
        onOpenChange={setBulkDeleteOpen}
        title={t("manager:quizz.bulkDeleteTitle")}
        description={bulkDeleteDescription}
        confirmLabel={t("common:delete")}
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
        onConfirm={handleDuplicate}
      />

      <DialogPanel
        open={importPreview !== null}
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
