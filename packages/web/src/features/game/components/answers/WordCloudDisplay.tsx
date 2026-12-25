import Button from "@razzoozle/web/components/Button"
import Input from "@razzoozle/web/components/Input"
import clsx from "clsx"
import { Plus } from "lucide-react"
import { useId, useState } from "react"
import { useTranslation } from "react-i18next"
import { ANSWERS_COLORS } from "@razzoozle/web/features/game/utils/answers"
import { StageAction } from "@razzoozle/web/features/game/components/stage/QuestionStage"
import type { TextAnswerFieldProps } from "./TypeAnswerInput"

export interface WordCloudItem {
  text: string
  count: number
}

export interface WordCloudDisplayProps {
  words: WordCloudItem[]
  onSubmitWord?: (text: string) => void
  disabled?: boolean
  textField?: TextAnswerFieldProps
  maxWords?: number
  testIdPrefix?: string
  className?: string
}

export function WordCloudDisplay({
  words,
  onSubmitWord,
  disabled = false,
  textField,
  maxWords = 50,
  testIdPrefix = "",
  className,
}: WordCloudDisplayProps) {
  const { t } = useTranslation()
  const formId = useId()
  const [draft, setDraft] = useState("")
  const newWord = textField?.value ?? draft

  const handleWordSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!newWord.trim() || disabled) return
    onSubmitWord?.(newWord.trim())
    if (!textField) setDraft("")
  }

  const displayedWords = words.slice(0, maxWords)
  const maxCount = Math.max(1, ...words.map((w) => w.count))

  return (
    <div
      className={clsx(
        "mx-auto flex w-full max-w-4xl flex-wrap items-center justify-center gap-3 rounded-[var(--radius-theme)] border border-[var(--border-hairline)] bg-[var(--surface-1)] p-6 shadow-[var(--shadow-flat)]",
        className,
      )}
      data-testid={`${testIdPrefix}word-cloud-container`}
    >
      {/* Word submission input form */}
      {!disabled && onSubmitWord && (
        <form
          id={formId}
          onSubmit={handleWordSubmit}
          className="flex w-full flex-col gap-3 sm:flex-row sm:items-center"
          data-testid={`${testIdPrefix}word-cloud-form`}
        >
          <div className="min-w-0 flex-1">
            <Input
              className="w-full"
              type="text"
              value={newWord}
              onChange={(e) => (textField?.onChange ?? setDraft)(e.target.value)}
              placeholder={t("game:wordCloud.inputPlaceholder", {
                defaultValue: "Deinen Begriff eingeben...",
              })}
              disabled={disabled}
              data-testid={`${testIdPrefix}word-cloud-input`}
              {...textField?.inputProps}
            />
            {textField?.error}
          </div>
          <StageAction className="max-w-4xl flex-col px-4">
            <Button
              className="w-full sm:w-auto sm:shrink-0"
              type="submit"
              form={formId}
              variant="primary"
              disabled={disabled || !newWord.trim()}
              data-testid={`${testIdPrefix}word-cloud-submit`}
            >
              <Plus className="mr-1 h-4 w-4" />
              {t("game:wordCloud.addWord", { defaultValue: "Wort hinzufügen" })}
            </Button>
          </StageAction>
        </form>
      )}

      {displayedWords.length === 0 ? (
        <p
          className="text-center text-sm font-medium text-[var(--ink-muted)]"
          data-testid={`${testIdPrefix}word-cloud-empty`}
        >
          {t("game:wordCloud.emptyHint", {
            defaultValue: "Warten auf Antworten der Spieler...",
          })}
        </p>
      ) : (
        displayedWords.map((item, idx) => {
          // Compute font-size multiplier based on count relative to maxCount (range 1rem to 2.5rem)
          const weightRatio = item.count / maxCount
          const fontSizeRem = (1 + weightRatio * 1.5).toFixed(2)
          const colorClass = ANSWERS_COLORS[idx % ANSWERS_COLORS.length]

          return (
            <span
              key={item.text}
              style={{ fontSize: `${fontSizeRem}rem` }}
              className={clsx(
                "inline-flex items-center rounded-full px-4 py-2 font-bold shadow-sm transition-transform duration-200 hover:scale-105",
                colorClass,
              )}
              data-testid={`${testIdPrefix}word-cloud-item-${item.text}`}
              aria-label={t("game:wordCloud.wordAria", {
                defaultValue: "{{text}} ({{count}} Nennungen)",
                text: item.text,
                count: item.count,
              })}
            >
              {item.text}
              <span className="ml-2 text-xs opacity-75">({item.count})</span>
            </span>
          )
        })
      )}
    </div>
  )
}
