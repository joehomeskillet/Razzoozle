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
  examples?: boolean
  disabled?: boolean
  textField?: TextAnswerFieldProps
  maxWords?: number
  testIdPrefix?: string
  className?: string
}

export function WordCloudDisplay({
  words,
  onSubmitWord,
  examples = Boolean(onSubmitWord),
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
  const maxCount = examples ? 1 : Math.max(1, ...words.map((w) => w.count))

  // Without examples and without the input, an empty card would remain.
  if (examples && (disabled || !onSubmitWord) && displayedWords.length === 0) return null

  return (
    <div
      className={clsx(
        "mx-auto flex w-full min-w-0 max-w-4xl flex-wrap items-center justify-center gap-3 rounded-[var(--radius-theme)] border border-[var(--border-hairline)] bg-[var(--surface-1)] p-4 shadow-[var(--shadow-flat)] sm:p-6",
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
              className="w-full text-lg"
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

      {examples && displayedWords.length > 0 && (
        <p className="w-full text-center text-sm font-semibold text-field-ink">
          {t("game:examples")}
        </p>
      )}

      {displayedWords.length === 0 ? !examples && (
        <p
          className="text-center text-sm font-medium text-[color:var(--game-fg)]/70"
          data-testid={`${testIdPrefix}word-cloud-empty`}
        >
          {t("game:wordCloud.emptyHint", {
            defaultValue: "Warten auf Antworten der Spieler...",
          })}
        </p>
      ) : (
        displayedWords.map((item, idx) => {
          // Scale font size by count, then shrink overly long words/ideas so they fit mobile viewports.
          const hasCount = !examples && item.count > 0
          const weightRatio = hasCount ? item.count / maxCount : 0
          const baseRem = 1 + weightRatio * 1.5
          const lengthScale = item.text.length > 18 ? 18 / item.text.length : 1
          const fontSizeRem = Math.max(0.875, baseRem * lengthScale).toFixed(2)
          const longest = Math.max(1, ...item.text.split(/\s+/).map((word) => word.length))
          const colorClass = examples
            ? "border border-hairline bg-field-cream text-field-ink"
            : ANSWERS_COLORS[idx % ANSWERS_COLORS.length]

          return (
            <span
              key={item.text}
              style={{ fontSize: `clamp(0.875rem, calc((100vw - 10rem) / ${0.63 * longest}), ${fontSizeRem}rem)` }}
              className={clsx(
                "inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-2xl px-4 py-2 text-center leading-snug font-bold shadow-sm",
                colorClass,
              )}
              data-testid={`${testIdPrefix}word-cloud-item-${item.text}`}
              role={hasCount ? "img" : undefined}
              aria-label={hasCount ? t("game:wordCloud.wordAria", {
                text: item.text,
                count: item.count,
              }) : undefined}
            >
              <span className="min-w-0 wrap-anywhere">{item.text}</span>
              {hasCount && <span className="shrink-0 text-xs opacity-75">({item.count})</span>}
            </span>
          )
        })
      )}
    </div>
  )
}
