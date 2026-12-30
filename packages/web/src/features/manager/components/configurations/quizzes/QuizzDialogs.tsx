import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Button, { buttonClass } from "@razzoozle/web/components/Button"
import Input from "@razzoozle/web/components/Input"
import BulkNamePreview from "@razzoozle/web/components/manager/BulkNamePreview"
import DialogPanel from "@razzoozle/web/components/manager/DialogPanel"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { importTitleValidator } from "./importQuizzFile"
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
  | "importOpen"
  | "importError"
  | "importPreview"
  | "setImportTitle"
  | "confirmImport"
  | "dismissImportPreview"
> & {
  importPreviewId: string
  chooseFile: () => void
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
  importOpen,
  importError,
  chooseFile,
  importPreview,
  setImportTitle,
  importPreviewId,
  confirmImport,
  dismissImportPreview,
}: QuizzDialogsProps) => {
  const { t, i18n } = useTranslation()
  const [expandedPreview, setExpandedPreview] = useState(false)
  const showPreview = !!importPreview?.quizz
  const title = importTitleValidator.safeParse(importPreview?.subject.trim())
  const titleError = title.success ? undefined : title.error.issues[0].message
  const questions = importPreview?.questions ?? []
  const errors = importPreview?.errors ?? []
  const sampleHeader = i18n.resolvedLanguage?.startsWith("de")
    ? "Frage;Antwort 1;Antwort 2;Antwort 3;Antwort 4;Richtig;Zeit"
    : "question;answer1;answer2;answer3;answer4;correctIndex;timeLimit"
  const sampleSolution = sampleHeader.startsWith("Frage") ? 2 : 1
  const sampleHref = `data:text/csv;charset=utf-8,${encodeURIComponent(
    `\uFEFF${sampleHeader}\r\n2 + 2 = ?;3;4;;;${sampleSolution};20\r\n`,
  )}`
  const sampleFile = (
    <a
      className={showPreview
        ? "inline-flex min-h-11 items-center text-sm font-semibold text-brand-primary hover:underline"
        : buttonClass("secondary", "md", "w-full sm:w-auto")}
      href={sampleHref}
      download="quiz.csv"
    >
      {t("manager:quizz.csv.sampleFile")}
    </a>
  )
  const closeImport = () => {
    setExpandedPreview(false)
    dismissImportPreview()
  }

  const renderQuestion = (question: string, index: number) => {
    const source = importPreview?.quizz?.questions[index]
    const answers = source && "answers" in source && source.answers
    const solutions = source && answers && "solutions" in source
      ? source.solutions?.map((answer) => answers[answer]).filter(Boolean) ?? []
      : []

    return (
      <li key={index} className="wrap-anywhere">
        {question}
        {solutions.length > 0 && (
          <p className="text-sm text-ink-muted">{solutions.join(" · ")}</p>
        )}
      </li>
    )
  }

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
        open={importOpen}
        contentId={importPreviewId}
        onOpenChange={(open) => {
          if (!open) {
            closeImport()
          }
        }}
        titleId="quizz-csv-preview-title"
        title={t(showPreview ? "manager:quizz.importPreviewTitle" : "manager:quizz.import")}
        contentTestId="quizz-csv-preview"
        footer={
          showPreview ? (
            <>
              <Button variant="secondary" onClick={closeImport}>
                {t("common:cancel")}
              </Button>
              <Button
                onClick={() => {
                  setExpandedPreview(false)
                  confirmImport()
                }}
                disabled={!title.success}
                data-testid="quizz-csv-confirm"
              >
                {t("manager:quizz.csv.confirm")}
              </Button>
            </>
          ) : (
            <>
              {sampleFile}
              <Button
                autoFocus={importOpen}
                aria-describedby="quiz-import-formats quiz-import-instructions"
                className="w-full sm:w-auto"
                onClick={chooseFile}
              >
                {t("manager:quizz.chooseFile")}
              </Button>
            </>
          )
        }
      >
        <div className="mt-4 flex flex-col gap-4">
          {showPreview ? (
            <div>
              <label htmlFor="quiz-import-title" className="block text-sm font-medium text-ink-muted">
                {t("manager:templates.quizTitle")}
              </label>
              <Input
                id="quiz-import-title"
                autoFocus
                className="mt-1 w-full"
                value={importPreview.subject}
                onChange={(event) => setImportTitle(event.target.value)}
                aria-invalid={Boolean(titleError)}
                aria-describedby={titleError ? "quiz-import-title-error" : undefined}
              />
              {titleError && (
                <p id="quiz-import-title-error" className="mt-1 text-sm text-status-offline-text">
                  {t(titleError)}
                </p>
              )}
            </div>
          ) : (
            <p id="quiz-import-formats" className="text-ink">{t("manager:quizz.importFormats")}</p>
          )}

          {importError && (
            <p role="alert" className="text-sm font-semibold text-status-offline-text">{importError}</p>
          )}

          {errors.length > 0 && (
            <div>
              <p role="alert" id="quiz-import-errors" className="text-sm font-semibold text-status-offline-text">
                {importPreview?.format === "csv" && showPreview
                  ? t("manager:quizz.csv.skipped", { count: new Set(errors.map(({ line }) => line)).size })
                  : t("manager:quizz.importErrors")}
              </p>
              <ul
                tabIndex={0}
                aria-labelledby="quiz-import-errors"
                className="mt-1 max-h-40 space-y-1 overflow-y-auto text-sm text-ink-muted"
              >
                {errors.map(({ line, message, field }, index) => (
                  <li key={index}>
                    {t("manager:quizz.csv.line", { line })}:{" "}
                    {t([message, "manager:quizz.csv.invalidField"], { field })}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {questions.length > 0 && (
            <div>
              <p className="text-sm font-semibold text-ink">
                {t("manager:templates.questionCount", { count: questions.length })}
              </p>
              <ol className="mt-1 list-inside list-decimal space-y-2 text-ink">
                {questions.slice(0, 2).map(renderQuestion)}
              </ol>
              {questions.length > 2 && (
                <details onToggle={(event) => setExpandedPreview(event.currentTarget.open)}>
                  <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium text-ink">
                    {t("manager:quizz.importMore", { count: questions.length - 2 })}
                  </summary>
                  {expandedPreview && (
                    <ol start={3} className="max-h-60 list-inside list-decimal space-y-2 overflow-y-auto text-ink">
                      {questions.slice(2).map((question, index) => renderQuestion(question, index + 2))}
                    </ol>
                  )}
                </details>
              )}
            </div>
          )}

          {(!showPreview || importPreview.format === "csv") && (
            <div>
              <p id="quiz-import-instructions" className="text-sm text-ink-muted">{t("manager:quizz.csv.instructions")}</p>
              {showPreview && sampleFile}
            </div>
          )}
        </div>
      </DialogPanel>
    </>
  )
}

export default QuizzDialogs
