import clsx from "clsx"
import { useTranslation } from "react-i18next"
import { ANSWERS_COLORS, ANSWER_TILE_SURFACE } from "@razzoozle/web/features/game/utils/answers"

export interface BrainstormIdea {
  id: string
  text: string
  authorName?: string
  upvotes: number
  hasVoted?: boolean
}

export interface BrainstormBoardProps {
  ideas: BrainstormIdea[]
  examples?: boolean
  testIdPrefix?: string
  className?: string
  stage?: boolean
}

export function BrainstormBoard({
  ideas,
  testIdPrefix = "",
  className,
  examples = false,
  stage,
}: BrainstormBoardProps) {
  const { t } = useTranslation()
  // Sort ideas by upvotes descending
  const sortedIdeas = [...ideas].sort((a, b) => b.upvotes - a.upvotes)

  // Without examples and without the input, an empty card would remain.
  if (examples && sortedIdeas.length === 0) return null

  return (
    <div
      className={clsx(
        "flex w-full min-w-0 flex-col gap-6",
        !stage && [ANSWER_TILE_SURFACE, "mx-auto max-w-4xl p-4 sm:p-6"],
        className,
      )}
      data-testid={`${testIdPrefix}brainstorm-board`}
    >
      {examples && sortedIdeas.length > 0 && (
        <p className={clsx("font-semibold text-field-ink", stage ? "text-stage-label" : "text-sm lg:text-stage-label")}>{t("game:examples")}</p>
      )}

      {/* Ideas Grid */}
      {sortedIdeas.length === 0 ? !examples && (
        <p
          className="py-8 text-center text-sm font-medium text-scene-fg-muted lg:text-stage-label"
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
              ? "border-2 border-hairline bg-field-cream text-field-ink"
              : ANSWERS_COLORS[idx % ANSWERS_COLORS.length]

            return (
              <div
                key={idea.id}
                className={clsx(
                  "flex min-w-0 flex-col justify-between",
                  stage ? "border-t border-ink py-2 text-field-ink" : ["rounded-theme p-4", cardColor],
                )}
                data-testid={`${testIdPrefix}brainstorm-card-${idea.id}`}
              >
                <p
                  className={clsx(
                    "leading-snug font-semibold wrap-anywhere",
                    stage ? "text-stage-label" : "text-base lg:text-stage-label",
                    idea.authorName && "mb-4",
                  )}
                >
                  {idea.text}
                </p>

                {idea.authorName && (
                  <div className="flex items-center justify-between border-t-2 border-hairline pt-1.75 text-xs font-medium">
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
