import Input from "@razzoozle/web/components/Input"
import clsx from "clsx"
import { useId, useState } from "react"
import { useTranslation } from "react-i18next"
import { useGameAudience } from "@razzoozle/web/features/game/audience"
import { ANSWERS_COLORS, ANSWER_TILE_SURFACE } from "@razzoozle/web/features/game/utils/answers"
import { StageAction } from "@razzoozle/web/features/game/components/stage/QuestionStage"
import SubmitButton from "./SubmitButton"
import type { SubmitLockProps, TextAnswerFieldProps } from "./TypeAnswerInput"

export interface WordCloudItem {
  text: string
  count: number
}

export interface WordCloudDisplayProps extends SubmitLockProps {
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
  submitLocked = false,
  textField,
  maxWords = 50,
  testIdPrefix = "",
  className,
}: WordCloudDisplayProps) {
  const { t } = useTranslation()
  const player = useGameAudience() === "player"
  // The last row has to read a rare or long word too, so sizes on the stage start there.
  const smallest = player ? "0.875rem" : "var(--text-stage-label)"
  const formId = useId()
  const [draft, setDraft] = useState("")
  const newWord = textField?.value ?? draft
  const cannotSubmit = disabled || submitLocked || !newWord.trim()

  const handleWordSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (cannotSubmit) return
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
        ANSWER_TILE_SURFACE,
        "mx-auto flex w-full min-w-0 max-w-4xl flex-wrap items-center justify-center gap-3 p-4 sm:p-6",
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
          <StageAction>
            <SubmitButton
              form={formId}
              disabled={cannotSubmit}
              testId={`${testIdPrefix}word-cloud-submit`}
            >
              {t("game:wordCloud.addWord", { defaultValue: "Wort hinzufügen" })}
            </SubmitButton>
          </StageAction>
        </form>
      )}

      {examples && displayedWords.length > 0 && (
        <p className="w-full text-center text-sm font-semibold text-field-ink lg:text-stage-label">
          {t("game:examples")}
        </p>
      )}

      {displayedWords.length === 0 ? !examples && (
        <p
          className="text-center text-sm font-medium text-scene-fg-muted lg:text-stage-label"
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
          const largest = player
            ? `${Math.max(0.875, baseRem * lengthScale).toFixed(2)}rem`
            : `calc(var(--text-stage-label) * ${(1 + weightRatio * 0.75 * lengthScale).toFixed(2)})`
          const longest = Math.max(1, ...item.text.split(/\s+/).map((word) => word.length))
          const colorClass = examples
            ? "border border-hairline bg-field-cream text-field-ink"
            : ANSWERS_COLORS[idx % ANSWERS_COLORS.length]

          return (
            <span
              key={item.text}
              style={player || !examples ? { fontSize: `clamp(${smallest}, calc((100vw - 10rem) / ${0.63 * longest}), ${largest})` } : undefined}
              className={clsx(
                "inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-theme px-4 py-2 text-center leading-snug font-bold",
                colorClass,
                !player && examples && "text-stage-label",
              )}
              data-testid={`${testIdPrefix}word-cloud-item-${item.text}`}
              role={hasCount ? "img" : undefined}
              aria-label={hasCount ? t("game:wordCloud.wordAria", {
                text: item.text,
                count: item.count,
              }) : undefined}
            >
              <span className="min-w-0 wrap-anywhere">{item.text}</span>
              {hasCount && <span className={player ? "shrink-0 text-xs" : "shrink-0 text-stage-label"}>({item.count})</span>}
            </span>
          )
        })
      )}
    </div>
  )
}
