import Markdown from "@razzoozle/web/components/Markdown"
import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { type ChangeEvent, useId } from "react"
import { useTranslation } from "react-i18next"

const QuestionEditorTitle = () => {
  const { updateQuestion, currentIndex, currentQuestion } = useQuizzEditor()
  const { t } = useTranslation("quizz")
  const inputId = useId()

  const handleChangeQuestion = (e: ChangeEvent<HTMLInputElement>) => {
    updateQuestion(currentIndex, { question: e.target.value })
  }

  // Only show the rendered preview when the text actually contains inline
  // markdown that renders differently from the raw input (bold/italic/code/
  // link/strikethrough). Plain text — incl. "5 - 3?", "C#", "#1", or "a | b" —
  // shows just the single input, so the field no longer looks doubled.
  const hasMarkdown =
    /(\*\*|__|~~|`[^`]+`|\[[^\]]+\]\([^)]+\)|(?:^|[^\w*])\*[^\s*]|(?:^|[^\w_])_[^\s_])/.test(
      currentQuestion.question,
    )

  return (
    <div className="z-10 rounded-[var(--radius-theme)] border border-[var(--border-hairline)] bg-[var(--surface)] shadow-[var(--shadow-flat)] focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--color-primary)]">
      <label htmlFor={inputId} className="sr-only">
        {t("quizz:question.inputLabel")}
      </label>
      <input
        id={inputId}
        className="min-h-12 w-full resize-none rounded-[var(--radius-theme)] border-0 bg-transparent p-4 text-center text-xl font-semibold text-[var(--ink)] placeholder:text-[var(--ink-subtle)] outline-none focus:ring-0"
        placeholder={t("quizz:question.placeholder")}
        value={currentQuestion.question}
        onChange={handleChangeQuestion}
      />
      {currentQuestion.question.trim() !== "" && hasMarkdown && (
        <div className="px-4 pb-3 text-center text-sm text-[var(--ink-subtle)]">
          <Markdown>{currentQuestion.question}</Markdown>
        </div>
      )}
    </div>
  )
}

export default QuestionEditorTitle
