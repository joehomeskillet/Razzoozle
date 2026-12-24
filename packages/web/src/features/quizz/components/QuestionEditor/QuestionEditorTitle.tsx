import Markdown from "@razzoozle/web/components/Markdown"
import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { type ChangeEvent, type KeyboardEvent, useId } from "react"
import { useTranslation } from "react-i18next"

export function syncMarkdownPreview(preview: HTMLDivElement | null, source: string) {
  if (!preview) return
  const text = preview.textContent?.trim()
  // The Markdown renderer wraps its inline output in a single span.
  preview.hidden =
    !text || (text === source.trim() && !preview.firstElementChild?.childElementCount)
}

const QuestionEditorTitle = () => {
  const { updateQuestion, currentIndex, currentQuestion } = useQuizzEditor()
  const { t } = useTranslation("quizz")
  const inputId = useId()
  const inputLabel = t("quizz:question.inputLabel")

  const handleChangeQuestion = (e: ChangeEvent<HTMLTextAreaElement>) => {
    updateQuestion(currentIndex, {
      question: e.target.value.replace(/[\r\n]+/g, " "),
    })
  }

  const handleTitleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault()
    }
  }

  return (
    <div className="z-10 min-w-0 max-w-full rounded-[var(--radius-theme)] border border-[var(--border-hairline)] bg-[var(--surface)] shadow-[var(--shadow-flat)]">
      <label htmlFor={inputId} className="sr-only">
        {inputLabel}
      </label>
      <textarea
        id={inputId}
        aria-label={inputLabel}
        rows={1}
        className="field-sizing-content min-h-12 w-full min-w-0 resize-none break-words rounded-[var(--radius-theme)] border-0 bg-transparent p-4 text-center text-xl font-semibold text-[var(--ink)] placeholder:text-[var(--ink-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
        placeholder={t("quizz:question.placeholder")}
        value={currentQuestion.question}
        onChange={handleChangeQuestion}
        onKeyDown={handleTitleKeyDown}
      />
      {currentQuestion.question.trim() !== "" && (
        <div
          hidden
          ref={(preview) => syncMarkdownPreview(preview, currentQuestion.question)}
          className="px-4 pb-3 text-center text-sm text-[var(--ink-subtle)]"
        >
          <Markdown>{currentQuestion.question}</Markdown>
        </div>
      )}
    </div>
  )
}

export default QuestionEditorTitle
