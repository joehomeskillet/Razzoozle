import type { Question } from "@razzoozle/common/types/game"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Button, { buttonClass } from "@razzoozle/web/components/Button"
import Input from "@razzoozle/web/components/Input"
import { RichText } from "@razzoozle/web/components/RichText"
import BulkNamePreview from "@razzoozle/web/components/manager/BulkNamePreview"
import DialogPanel from "@razzoozle/web/components/manager/DialogPanel"
import { Check } from "lucide-react"
import { Fragment, useEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import ImportRowFix, {
  initialSelection,
  mergeImportQuestions,
  type CheckedBoxes,
  type RowVerdict,
} from "./ImportRowFix"
import {
  checkImportRow,
  importTitleValidator,
  type ImportField,
  type ImportRow,
} from "./importQuizzFile"
import type { useQuizzManager } from "./useQuizzManager"

interface RowFixState {
  row: ImportRow
  verdict: RowVerdict
  checked: CheckedBoxes
  ticked: boolean
  initialField: ImportField
}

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
  importReading?: boolean
  importSaving?: boolean
  selectionCount: number
  hiddenCount?: number
  /** Subjects of the selected quizzes, in list order. */
  selectedSubjects: readonly string[]
  handleBulkDelete: () => void
  onBulkCloseAutoFocus?: (event: Event) => void
  onCloseAutoFocus?: (event: Event) => void
}

/** A file can hold thousands of rows to correct; each one is ten form fields. */
export const IMPORT_FIX_LIMIT = 50

const HEADER_ERRORS = new Set([
  "manager:quizz.csv.emptyFile",
  "manager:quizz.csv.missingHeaders",
])

const QuizzDialogs = ({
  pendingDelete,
  setPendingDelete,
  handleDelete,
  bulkDeleteOpen,
  setBulkDeleteOpen,
  busy,
  importReading = false,
  importSaving = false,
  selectionCount,
  hiddenCount,
  selectedSubjects,
  handleBulkDelete,
  onBulkCloseAutoFocus,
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
  const { t, i18n } = useTranslation(["manager", "quizz", "errors", "common"])
  const sourceKey = importPreview?.rejected ?? null
  const initialFixRows = useMemo<RowFixState[]>(
    () =>
      (sourceKey ?? []).map((item) => {
        const row: ImportRow = {
          line: item.line,
          question: item.question,
          answers: item.answers,
          correct: item.correct,
          time: item.time,
          ...(item.type !== undefined && { type: item.type }),
          ...(item.positionsOnly !== undefined && { positionsOnly: item.positionsOnly }),
        }
        const selection = initialSelection(row)
        return {
          row,
          verdict: { field: item.field, message: item.message },
          checked: selection.checked,
          ticked: selection.bound,
          initialField: item.field,
        }
      }),
    [sourceKey],
  )
  const [edits, setEdits] = useState<{ key: typeof sourceKey; rows: RowFixState[] }>({
    key: sourceKey,
    rows: initialFixRows,
  })
  const fixRows = edits.key === sourceKey ? edits.rows : initialFixRows
  // Typing a title keeps the list of rejected rows, the next file brings its own.
  // oxlint-disable-next-line react-hooks/exhaustive-deps -- the title that came with the file
  const fileTitle = useMemo(() => importPreview?.subject, [sourceKey])
  const importEdited = importPreview !== null &&
    (fixRows !== initialFixRows || importPreview.subject !== fileTitle)
  const [discard, setDiscard] = useState<{ key: typeof sourceKey; next: "close" | "otherFile" } | null>(null)
  const discardOpener = useRef<Element | null>(null)
  const previewGridRef = useRef<HTMLDivElement>(null)

  const errors = importPreview?.errors ?? []
  const showPreview = Boolean(
    importPreview &&
      (importPreview.quizz ||
        fixRows.length > 0 ||
        (importPreview.format === "csv" &&
          errors.some((error) => error.line > 1 && !HEADER_ERRORS.has(error.message)))),
  )
  const title = importTitleValidator.safeParse(importPreview?.subject.trim())
  const titleError = title.success ? undefined : title.error.issues[0].message
  const rejectedLines = useMemo(
    () => new Set((sourceKey ?? []).map(({ line }) => line)),
    [sourceKey],
  )
  const unfixableErrors = useMemo(
    () => errors.filter((error) => !rejectedLines.has(error.line)),
    [errors, rejectedLines],
  )
  const fixedItems = useMemo(
    () =>
      fixRows.flatMap(({ row, verdict }) =>
        "question" in verdict ? [{ line: row.line, question: verdict.question }] : [],
      ),
    [fixRows],
  )
  const mergedQuestions = useMemo(
    () =>
      importPreview
        ? mergeImportQuestions(
            importPreview.quizz?.questions ?? [],
            importPreview.lines,
            fixedItems,
          )
        : [],
    [importPreview, fixedItems],
  )
  const remainingFixCount = fixRows.length - fixedItems.length
  // Corrected rows stay where they are; only open ones count, so the next move up.
  let openRows = 0
  const visibleFixRows = fixRows.flatMap((item, index) =>
    "question" in item.verdict || ++openRows <= IMPORT_FIX_LIMIT ? [{ item, index }] : [],
  )
  const unfixableLineCount = useMemo(
    () => new Set(unfixableErrors.map(({ line }) => line)).size,
    [unfixableErrors],
  )
  const leftOutCount = remainingFixCount + unfixableLineCount
  const fallbackQuestions =
    mergedQuestions.length === 0 && importPreview?.format === "json"
      ? (importPreview.questions ?? [])
      : []
  const previewQuestions: readonly (Question | string)[] =
    mergedQuestions.length > 0 ? mergedQuestions : fallbackQuestions
  const hasRightColumn = fixRows.length > 0 || previewQuestions.length > 0

  useEffect(() => {
    if (!importOpen || !showPreview) return
    const container = previewGridRef.current
    if (!container) return
    const target = sourceKey?.length
      ? container.querySelector<HTMLElement>("[data-fix-focus]")
      : container.querySelector<HTMLElement>("#quiz-import-title")
    target?.focus()
  }, [importOpen, showPreview, sourceKey])

  const leaveImport = (next: "close" | "otherFile") => {
    if (next === "otherFile") chooseFile()
    else dismissImportPreview()
  }
  const askToLeaveImport = (next: "close" | "otherFile", button?: Element) => {
    if (!importEdited) return leaveImport(next)
    // Safari does not focus a button on click, and a press beside the panel takes the focus away.
    const focused = document.activeElement
    discardOpener.current = button ?? (focused === document.body
      ? previewGridRef.current?.querySelector("#quiz-import-title") ?? null
      : focused)
    setDiscard({ key: sourceKey, next })
  }

  const updateFixRow = (
    index: number,
    nextRow: ImportRow,
    nextChecked: CheckedBoxes,
    ticked: boolean,
  ) => {
    const verdict = checkImportRow(nextRow)
    setEdits((current) => {
      const base = current.key === sourceKey ? current.rows : initialFixRows
      const next = base.slice()
      const existing = next[index]
      if (!existing) return current
      next[index] = {
        ...existing,
        row: nextRow,
        verdict,
        checked: nextChecked,
        ticked,
      }
      return { key: sourceKey, rows: next }
    })
  }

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
  const renderQuestion = (source: Question | string, index: number) => {
    const questionText = typeof source === "string" ? source : source.question
    const rawAnswers = typeof source !== "string" && "answers" in source && Array.isArray(source.answers)
      ? source.answers
      : []
    const solutionIndexes = new Set(
      typeof source !== "string" && "solutions" in source && Array.isArray(source.solutions)
        ? source.solutions
        : [],
    )
    const filledAnswers = rawAnswers.flatMap((answer, answerIndex) =>
      answer.trim()
        ? [{ text: answer, isCorrect: solutionIndexes.has(answerIndex) }]
        : [],
    )

    return (
      <li key={index} className="wrap-anywhere">
        <RichText text={questionText} />
        {filledAnswers.length > 0 && (
          <p className="text-sm text-ink-muted">
            {filledAnswers.map(({ text, isCorrect }, i) => (
              <Fragment key={i}>
                {i > 0 && " · "}
                <span className={isCorrect ? "font-semibold text-status-online-text" : undefined}>
                  {isCorrect && (
                    <Check className="mr-0.5 inline size-3.5 align-text-bottom" aria-hidden />
                  )}
                  <RichText text={text} />
                  {isCorrect && (
                    <span className="sr-only"> ({t("quizz:canvas.isCorrect")})</span>
                  )}
                </span>
              </Fragment>
            ))}
          </p>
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
        title={t("manager:quizz.deleteTitle")}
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
          <BulkNamePreview showAll items={selectedSubjects} getName={(subject) => subject}>
            {t("manager:quizz.bulkDeleteConfirm", { count: selectionCount })}
            {hiddenCount ? <> · {t("manager:bulk.hiddenSelected", { count: hiddenCount })}</> : null}
          </BulkNamePreview>
        }
        confirmLabel={t("manager:bulk.deleteSelected")}
        confirmDisabled={busy || !selectionCount}
        onConfirm={handleBulkDelete}
        onCloseAutoFocus={onBulkCloseAutoFocus}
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
        onCloseAutoFocus={onCloseAutoFocus}
        onOpenChange={(open) => {
          if (!open && !importSaving) {
            askToLeaveImport("close")
          }
        }}
        onOpenAutoFocus={
          showPreview && fixRows.length > 0
            ? (event) => {
                event.preventDefault()
                previewGridRef.current?.querySelector<HTMLElement>("[data-fix-focus]")?.focus()
              }
            : undefined
        }
        titleId="quizz-csv-preview-title"
        title={t("manager:quizList.importTitle")}
        size="l"
        contentTestId="quizz-csv-preview"
        footer={
          showPreview ? (
            <>
              {leftOutCount > 0 && (
                <div className="min-w-full sm:mr-auto sm:min-w-0">
                  <p role="status" className="text-center text-sm whitespace-normal text-ink-medium sm:text-left">
                    {t("manager:quizz.csv.leftOut", { count: leftOutCount })}
                  </p>
                </div>
              )}
              <Button variant="secondary" onClick={(event) => askToLeaveImport("otherFile", event.currentTarget)} disabled={importSaving || importReading} data-testid="quizz-csv-other-file">
                {t("manager:quizz.csv.otherFile")}
              </Button>
              <Button variant="secondary" onClick={(event) => askToLeaveImport("close", event.currentTarget)} disabled={importSaving}>
                {t("common:cancel")}
              </Button>
              <Button
                onClick={() => confirmImport(mergedQuestions)}
                disabled={!title.success || mergedQuestions.length === 0 || importSaving || importReading}
                aria-busy={importSaving || undefined}
                data-testid="quizz-csv-confirm"
              >
                {t("manager:quizz.csv.importCount", { count: mergedQuestions.length })}
              </Button>
            </>
          ) : (
            <>
              {sampleFile}
              <Button
                autoFocus={importOpen}
                aria-describedby="quiz-import-formats quiz-import-instructions"
                className="w-full sm:w-auto"
                disabled={importSaving || importReading}
                onClick={chooseFile}
              >
                {t("manager:quizz.chooseFile")}
              </Button>
            </>
          )
        }
      >
        <div ref={previewGridRef} className="mt-4 grid items-start gap-6 sm:grid-cols-5">
          {/* Keep the form in view while questions scroll in DialogPanel's body. */}
          <div className={`min-w-0 space-y-4 ${hasRightColumn ? "sm:sticky sm:top-6 sm:col-span-2" : "sm:col-span-5"}`}>
            {showPreview && importPreview ? (
              <div>
                <label htmlFor="quiz-import-title" className="block text-sm font-medium text-ink-muted">
                  {t("manager:templates.quizTitle")}
                </label>
                <Input
                  id="quiz-import-title"
                  autoFocus={fixRows.length === 0}
                  disabled={importSaving}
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

            {unfixableErrors.length > 0 && (
              <div>
                <p role="alert" id="quiz-import-errors" className="text-sm font-semibold text-status-offline-text">
                  {importPreview?.format === "csv" && showPreview
                    ? t("manager:quizz.csv.skipped", { count: unfixableLineCount })
                    : t("manager:quizz.importErrors")}
                </p>
                <ul aria-labelledby="quiz-import-errors" className="mt-1 space-y-1 text-sm text-ink-muted">
                  {unfixableErrors.map(({ line, message, field }, index) => (
                    <li key={index}>
                      {t("manager:quizz.csv.line", { line })}:{" "}
                      {t([message, "manager:quizz.csv.invalidField"], { field })}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {(!showPreview || importPreview?.format === "csv") && (
              <div>
                <p id="quiz-import-instructions" className="text-sm text-ink-muted">{t("manager:quizz.csv.instructions")}</p>
                {showPreview && sampleFile}
              </div>
            )}
          </div>

          {hasRightColumn && (
            <div className="min-w-0 space-y-6 sm:col-span-3">
              {fixRows.length > 0 && (
                <section aria-labelledby={remainingFixCount > 0 ? "quiz-import-fix-heading" : undefined} className="space-y-4">
                  {remainingFixCount > 0 && (
                    <p id="quiz-import-fix-heading" className="text-sm font-semibold text-status-offline-text">
                      {t("manager:quizz.csv.fix", { count: remainingFixCount })}
                    </p>
                  )}
                  <div className="divide-y divide-line border-t border-line">
                    {visibleFixRows.map(({ item, index }) => (
                      <ImportRowFix
                        key={item.row.line}
                        row={item.row}
                        verdict={item.verdict}
                        checked={item.checked}
                        ticked={item.ticked}
                        disabled={importSaving}
                        autoFocusField={index === 0 ? item.initialField : undefined}
                        onRowChange={(nextRow, nextChecked, ticked) =>
                          updateFixRow(index, nextRow, nextChecked, ticked)
                        }
                      />
                    ))}
                  </div>
                  {remainingFixCount > IMPORT_FIX_LIMIT && (
                    <p className="text-sm text-ink-medium">
                      {t("manager:bulk.andNMore", { count: remainingFixCount - IMPORT_FIX_LIMIT })}
                    </p>
                  )}
                </section>
              )}

              {previewQuestions.length > 0 && (
                <div className={fixRows.length > 0 ? "border-t border-line pt-4" : undefined}>
                  <p id="quiz-import-questions" className="text-sm font-semibold text-ink">
                    {t("manager:templates.questionCount", { count: previewQuestions.length })}
                  </p>
                  <div
                    role="region"
                    aria-labelledby="quiz-import-questions"
                    tabIndex={0}
                    className="console-scroll min-w-0 overflow-x-auto overflow-y-hidden rounded-lg px-1 py-1 focus-visible:-outline-offset-2"
                  >
                    <ol aria-labelledby="quiz-import-questions" className="relative mt-1 list-inside list-decimal space-y-2 text-ink">
                      {previewQuestions.map(renderQuestion)}
                    </ol>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Inside the panel: a press in the question is no press beside the panel. */}
        <AlertDialog
          open={discard !== null && discard.key === sourceKey}
          onOpenChange={(open) => {
            if (!open) setDiscard(null)
          }}
          title={t("manager:editor.leaveTitle")}
          description={t("manager:quizz.csv.discardDescription")}
          confirmLabel={t("manager:editor.discard")}
          onConfirm={() => {
            setDiscard(null)
            if (discard) leaveImport(discard.next)
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            if (discardOpener.current instanceof HTMLElement) discardOpener.current.focus()
          }}
        />
      </DialogPanel>
    </>
  )
}

export default QuizzDialogs
