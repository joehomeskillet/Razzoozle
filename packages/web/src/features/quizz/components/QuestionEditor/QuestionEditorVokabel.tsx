import type { Question } from "@razzoozle/common/types/game"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import type { VokabelDraft } from "@razzoozle/web/features/quizz/questionTypeTransition"
import { useId, useState } from "react"
import { useTranslation } from "react-i18next"
import { X, Plus } from "lucide-react"
import clsx from "clsx"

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
  const draft = currentQuestion.vokabel ?? EMPTY_DRAFT
  const { rows, direction } = draft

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
    if (rows.length > 1) {
      setRows(rows.filter((_, i) => i !== index))
    }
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
    <div className="flex flex-col gap-4 rounded-[var(--radius-theme)] border border-[var(--border-hairline)] bg-[var(--surface)] p-4 shadow-[var(--shadow-flat)]">
      <div className="flex flex-col gap-2">
        <label className="text-sm font-semibold text-ink-muted">
          {t("quizz:vokabel.direction", "Direction")}
        </label>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => updateDraft({ direction: "word-to-translation" })}
            className={clsx(
              "min-h-11 flex-1 rounded-lg px-3 py-2 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]",
              direction === "word-to-translation"
                ? "bg-accent-tint text-accent-contrast"
                : "bg-surface-2 text-ink-muted hover:bg-surface-3",
            )}
          >
            {t("quizz:vokabel.wordToTranslation", "Word → Translation")}
          </button>
          <button
            type="button"
            onClick={() => updateDraft({ direction: "translation-to-word" })}
            className={clsx(
              "min-h-11 flex-1 rounded-lg px-3 py-2 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]",
              direction === "translation-to-word"
                ? "bg-accent-tint text-accent-contrast"
                : "bg-surface-2 text-ink-muted hover:bg-surface-3",
            )}
          >
            {t("quizz:vokabel.translationToWord", "Translation → Word")}
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <label className="text-sm font-semibold text-ink-muted">
          {t("quizz:vokabel.wordList", "Word List")}
        </label>
        <div className="flex flex-col gap-2">
          {rows.map((row, index) => (
            <div key={index} className="flex gap-2">
              <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  value={row.word}
                  onChange={(e) => updateRow(index, "word", e.target.value)}
                  placeholder={t("quizz:vokabel.wordPlaceholder", "Word")}
                  aria-label={t("quizz:vokabel.wordPlaceholder", "Word")}
                  className="min-h-11 w-full min-w-0 rounded-lg border border-[var(--border-hairline)] bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
                />
                <input
                  type="text"
                  value={row.translation}
                  onChange={(e) =>
                    updateRow(index, "translation", e.target.value)
                  }
                  placeholder={t(
                    "quizz:vokabel.translationPlaceholder",
                    "Translation",
                  )}
                  aria-label={t(
                    "quizz:vokabel.translationPlaceholder",
                    "Translation",
                  )}
                  className="min-h-11 w-full min-w-0 rounded-lg border border-[var(--border-hairline)] bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
                />
              </div>
              <button
                type="button"
                onClick={() => removeRow(index)}
                disabled={rows.length <= 1}
                className="flex size-11 shrink-0 items-center justify-center self-center rounded-lg bg-status-offline-bg text-status-offline-text transition-colors enabled:hover:bg-danger-hover disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
                aria-label={t("quizz:vokabel.removeRow", "Remove row")}
              >
                <X className="size-4" />
              </button>
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={addRow}
          className="flex min-h-11 items-center justify-center gap-2 rounded-lg bg-surface-2 px-3 py-2 text-sm font-semibold text-ink-muted transition-colors hover:bg-surface-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
        >
          <Plus className="size-4" />
          {t("quizz:vokabel.addRow", "Add row")}
        </button>
      </div>

      {incompleteRow !== null && (
        <p role="alert" className="text-sm font-medium text-status-offline-text">
          {t("quizz:vokabel.incompleteRow", { row: incompleteRow })}
        </p>
      )}
      <button
        id={createButtonId}
        data-testid="vokabel-create"
        type="button"
        onClick={createQuestions}
        disabled={!hasInput}
        className="min-h-11 rounded-lg bg-surface-3 px-4 py-2 text-sm font-semibold text-ink transition-colors enabled:hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] aria-invalid:outline-2 aria-invalid:outline-offset-2 aria-invalid:outline-status-offline-text"
      >
        {t("quizz:vokabel.createQuestions", "Create Questions")}
      </button>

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
    </div>
  )
}

export default QuestionEditorVokabel
