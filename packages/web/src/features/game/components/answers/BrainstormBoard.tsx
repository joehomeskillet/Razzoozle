import Button from "@razzoozle/web/components/Button"
import Input from "@razzoozle/web/components/Input"
import clsx from "clsx"
import { useId, useState } from "react"
import { useTranslation } from "react-i18next"
import { ANSWERS_COLORS } from "@razzoozle/web/features/game/utils/answers"
import { StageAction } from "@razzoozle/web/features/game/components/stage/QuestionStage"
import type { TextAnswerFieldProps } from "./TypeAnswerInput"

export interface BrainstormIdea {
  id: string
  text: string
  authorName?: string
  upvotes: number
  hasVoted?: boolean
}

export interface BrainstormBoardProps {
  ideas: BrainstormIdea[]
  onAddIdea?: (text: string) => void
  examples?: boolean
  disabled?: boolean
  textField?: TextAnswerFieldProps
  maxIdeasPerPlayer?: number
  testIdPrefix?: string
  className?: string
}

export function BrainstormBoard({
  ideas,
  onAddIdea,
  examples = Boolean(onAddIdea),
  disabled = false,
  textField,
  testIdPrefix = "",
  className,
}: BrainstormBoardProps) {
  const { t } = useTranslation()
  const formId = useId()
  const [draft, setDraft] = useState("")
  const newIdeaText = textField?.value ?? draft

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!newIdeaText.trim() || disabled) return
    onAddIdea?.(newIdeaText.trim())
    if (!textField) setDraft("")
  }

  // Sort ideas by upvotes descending
  const sortedIdeas = [...ideas].sort((a, b) => b.upvotes - a.upvotes)

  // Without examples and without the input, an empty card would remain.
  if (examples && (disabled || !onAddIdea) && sortedIdeas.length === 0) return null

  return (
    <div
      className={clsx(
        "mx-auto flex w-full min-w-0 max-w-4xl flex-col gap-6 rounded-[var(--radius-theme)] border border-[var(--border-hairline)] bg-[var(--surface-1)] p-4 shadow-[var(--shadow-flat)] sm:p-6",
        className,
      )}
      data-testid={`${testIdPrefix}brainstorm-board`}
    >
      {/* Idea submission input form */}
      {!disabled && onAddIdea && (
        <form
          id={formId}
          onSubmit={handleAddSubmit}
          className="flex flex-col gap-3 sm:flex-row sm:items-center"
          data-testid={`${testIdPrefix}brainstorm-form`}
        >
          <div className="min-w-0 flex-1">
            <Input
              className="w-full text-lg"
              type="text"
              value={newIdeaText}
              onChange={(e) => (textField?.onChange ?? setDraft)(e.target.value)}
              placeholder={t("game:brainstorm.inputPlaceholder", {
                defaultValue: "Deine Idee eingeben...",
              })}
              disabled={disabled}
              data-testid={`${testIdPrefix}brainstorm-input`}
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
              disabled={disabled || !newIdeaText.trim()}
              data-testid={`${testIdPrefix}brainstorm-submit`}
            >
              {t("game:brainstorm.addIdea", { defaultValue: "Idee abschicken" })}
            </Button>
          </StageAction>
        </form>
      )}

      {examples && sortedIdeas.length > 0 && (
        <p className="text-sm font-semibold text-field-ink">{t("game:examples")}</p>
      )}

      {/* Ideas Grid */}
      {sortedIdeas.length === 0 ? !examples && (
        <p
          className="py-8 text-center text-sm font-medium text-[color:var(--game-fg)]/70"
          data-testid={`${testIdPrefix}brainstorm-empty`}
        >
          {t("game:brainstorm.emptyState", {
            defaultValue: "Noch keine Ideen eingereicht. Sei der Erste!",
          })}
        </p>
      ) : (
        <div
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3"
          data-testid={`${testIdPrefix}brainstorm-grid`}
        >
          {sortedIdeas.map((idea, idx) => {
            const cardColor = examples
              ? "border border-hairline bg-field-cream text-field-ink"
              : ANSWERS_COLORS[idx % ANSWERS_COLORS.length]

            return (
              <div
                key={idea.id}
                className={clsx(
                  "flex min-w-0 flex-col justify-between rounded-xl p-4 shadow-sm",
                  cardColor,
                )}
                data-testid={`${testIdPrefix}brainstorm-card-${idea.id}`}
              >
                <p
                  className={clsx(
                    "text-base font-semibold leading-snug wrap-anywhere",
                    idea.authorName && "mb-4",
                  )}
                >
                  {idea.text}
                </p>

                {idea.authorName && (
                  <div className="flex items-center justify-between border-t border-black/10 pt-2 text-xs font-medium">
                    <span>{idea.authorName}</span>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
