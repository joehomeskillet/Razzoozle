import type { Question } from "@razzoozle/common/types/game"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Button from "@razzoozle/web/components/Button"
import Select from "@razzoozle/web/components/Select"
import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import type { VokabelDraft } from "@razzoozle/web/features/quizz/questionTypeTransition"
import { useId, useState } from "react"
import { useTranslation } from "react-i18next"
import { AddButton, EditorCard, EntryInput, FieldIssue, insertAt, RemoveButton, UndoNotice, useRemoved } from "./editorParts"

const EMPTY_DRAFT: VokabelDraft = {
  rows: [{ word: "", translation: "" }],
  direction: "word-to-translation",
}

/**
 * Build the type-answer questions that replace one vocabulary list.
 * Neighbours stay untouched because the caller swaps this id in one update.
 * The list has one medium at most; it goes to the first question.
 */
export function planVokabelReplacement(
  id: string,
  rows: VokabelDraft["rows"],
  direction: VokabelDraft["direction"],
  settings: Pick<Question, "cooldown" | "time" | "bonus" | "practice" | "media">,
): { id: string; questions: Question[] } | { incompleteRow: number } | null {
  const questions: Question[] = []

  for (const [index, row] of rows.entries()) {
    const word = row.word.trim()
    const translation = row.translation.trim()
    if (!word && !translation) continue
    if (!word || !translation) return { incompleteRow: index + 1 }
    const prompt = direction === "word-to-translation" ? word : translation
    const answer = direction === "word-to-translation" ? translation : word
    questions.push({
      type: "type-answer",
      question: prompt,
      acceptedAnswers: [answer],
      matchMode: "normalized",
      cooldown: settings.cooldown,
      time: settings.time,
      bonus: settings.bonus,
      practice: settings.practice,
      media: questions.length === 0 ? settings.media : undefined,
    })
  }

  if (questions.length === 0) return null
  return { id, questions }
}

interface Props {
  /** The list became questions; `_firstId` is the one that took over its medium. */
  onReplaced: (_listId: string, _firstId: string) => void
}

const QuestionEditorVokabel = ({ onReplaced }: Props) => {
  const { currentQuestion, currentIndex, updateQuestion, replaceQuestionWithMany } =
    useQuizzEditor()
  const { t } = useTranslation("quizz")
  const [incompleteRow, setIncompleteRow] = useState<number | null>(null)
  const [confirmReplace, setConfirmReplace] = useState(false)
  const createButtonId = useId()
  const directionId = useId()
  const draft = currentQuestion.vokabel ?? EMPTY_DRAFT
  const { rows, direction } = draft
  const [removed, setRemoved] = useRemoved<{ index: number; row: VokabelDraft["rows"][number] }>(rows.length)

  const updateDraft = (changes: Partial<VokabelDraft>) => {
    updateQuestion(currentIndex, { vokabel: { ...draft, ...changes } })
  }

  const setRows = (next: VokabelDraft["rows"]) => {
    setIncompleteRow(null)
    updateDraft({ rows: next })
  }

  const addRow = () => {
    setRows([...rows, { word: "", translation: "" }])
  }

  const removeRow = (index: number) => {
    const row = rows[index]
    setRemoved(row.word.trim() || row.translation.trim() ? { index, row } : null)
    setRows(rows.filter((_, i) => i !== index))
  }

  const updateRow = (
    index: number,
    field: "word" | "translation",
    value: string,
  ) => {
    const newRows = [...rows]
    newRows[index] = { ...newRows[index], [field]: value }
    setRows(newRows)
  }

  const applyReplacement = (plan: { id: string; questions: Question[] }) => {
    const firstId = replaceQuestionWithMany(plan.id, plan.questions)
    if (firstId) onReplaced(plan.id, firstId)
  }

  const createQuestions = () => {
    const plan = planVokabelReplacement(
      currentQuestion.id,
      rows,
      direction,
      currentQuestion,
    )
    if (!plan) return
    if ("incompleteRow" in plan) {
      setIncompleteRow(plan.incompleteRow)
      return
    }
    if (currentQuestion.question.trim() !== "") {
      setConfirmReplace(true)
      return
    }
    applyReplacement(plan)
  }

  const confirmCreateQuestions = () => {
    setConfirmReplace(false)
    const plan = planVokabelReplacement(
      currentQuestion.id,
      rows,
      direction,
      currentQuestion,
    )
    if (!plan || "incompleteRow" in plan) return
    applyReplacement(plan)
  }

  const hasInput = rows.some(
    (row) => row.word.trim() || row.translation.trim(),
  )

  return (
    <EditorCard title={t("quizz:vokabel.wordList")}>
      <div className="flex flex-col items-start gap-1">
        <label htmlFor={directionId} className="block text-sm font-medium text-ink-muted">
          {t("quizz:vokabel.direction")}
        </label>
        <Select
          id={directionId}
          value={direction}
          onChange={(e) => updateDraft({ direction: e.target.value as VokabelDraft["direction"] })}
        >
          <option value="word-to-translation">{t("quizz:vokabel.wordToTranslation")}</option>
          <option value="translation-to-word">{t("quizz:vokabel.translationToWord")}</option>
        </Select>
      </div>

      <div className="flex flex-col gap-2">
        {rows.map((row, index) => (
          <div key={index} className="flex items-center gap-2">
            <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row">
              <EntryInput
                path={["vokabel", "rows", index, "word"]}
                value={row.word}
                onChange={(e) => updateRow(index, "word", e.target.value)}
                placeholder={t("quizz:vokabel.wordPlaceholder")}
                aria-label={t("quizz:vokabel.wordPlaceholder")}
              />
              <EntryInput
                path={["vokabel", "rows", index, "translation"]}
                value={row.translation}
                onChange={(e) => updateRow(index, "translation", e.target.value)}
                placeholder={t("quizz:vokabel.translationPlaceholder")}
                aria-label={t("quizz:vokabel.translationPlaceholder")}
              />
            </div>
            {rows.length > 1 && (
              <RemoveButton label={t("quizz:vokabel.removeRow")} onClick={() => removeRow(index)} />
            )}
          </div>
        ))}
      </div>
      {removed && (
        <UndoNotice
          onUndo={() => {
            setRows(insertAt(rows, removed.index, removed.row))
            setRemoved(null)
          }}
        />
      )}
      <AddButton label={t("quizz:vokabel.addRow")} onClick={addRow} />

      {incompleteRow !== null && (
        <p role="alert" className="text-sm font-medium text-status-offline-text">
          {t("quizz:vokabel.incompleteRow", { row: incompleteRow })}
        </p>
      )}
      <div className="flex flex-col items-start gap-2">
        <Button
          id={createButtonId}
          data-testid="vokabel-create"
          data-issue-path="vokabel"
          data-field-message={`${createButtonId}-issue`}
          variant="secondary"
          size="sm"
          onClick={createQuestions}
          disabled={!hasInput}
          className="aria-invalid:border-status-offline-text"
        >
          {t("quizz:vokabel.createQuestions")}
        </Button>
        {/* Without words the button is locked and the first field takes the focus. */}
        {hasInput && <FieldIssue id={`${createButtonId}-issue`} path={["vokabel"]} />}
      </div>

      <AlertDialog
        open={confirmReplace}
        onOpenChange={setConfirmReplace}
        title={t("quizz:vokabel.replaceConfirmTitle", "Discard question text?")}
        description={t(
          "quizz:vokabel.replaceConfirmDescription",
          "Creating individual questions will replace this slide and discard your typed question text.",
        )}
        confirmLabel={t("quizz:vokabel.replaceConfirmButton", "Create anyway")}
        onConfirm={confirmCreateQuestions}
        onCloseAutoFocus={(event) => {
          // No trigger to return to: after cancel or Escape, focus the button that opened it.
          event.preventDefault()
          document.getElementById(createButtonId)?.focus()
        }}
      />
    </EditorCard>
  )
}

export default QuestionEditorVokabel
