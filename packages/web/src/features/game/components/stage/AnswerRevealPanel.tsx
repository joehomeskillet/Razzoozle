import type { TFunction } from "i18next"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { useGameAudience } from "@razzoozle/web/features/game/audience"
import { ANSWER_TILE_SURFACE } from "@razzoozle/web/features/game/utils/answers"

export interface AnswerRevealPanelProps {
  title?: string;
  variant: "text" | "number" | "chips" | "tokenPos";
  text?: string;
  chips?: string[];
  tokenPos?: { token: string; pos: string }[];
  className?: string;
}

/** The server sends the stored label; the author's own labels have no translation. */
export const posLabel = (pos: string, t: TFunction): string =>
  t(`quizz:wortarten.pos.${pos}`, pos)

function presenterTokenPosClasses(estimatedWidth: number): string {
  if (estimatedWidth >= 1000) {
    return "gap-x-4 gap-y-1 text-lg md:text-2xl"
  }
  if (estimatedWidth >= 210) {
    return "gap-x-5 gap-y-1.5 text-xl md:text-3xl"
  }
  if (estimatedWidth >= 120) {
    return "gap-x-6 gap-y-2 text-2xl md:text-4xl"
  }
  return "gap-x-8 gap-y-2 text-4xl md:text-5xl"
}

export function AnswerRevealPanel({
  title,
  variant,
  text,
  chips,
  tokenPos,
  className,
}: AnswerRevealPanelProps): ReactNode {
  const { t } = useTranslation()
  const audience = useGameAudience()

  const isPresenter = audience !== "player"
  const pairs = tokenPos?.map(({ token, pos }) => ({ token, pos: posLabel(pos, t) }))
  const presenterPairs = isPresenter && variant === "tokenPos" ? pairs : undefined
  // Use character widths (including the separator and gaps) to estimate row demand without measuring the DOM.
  const estimatedWidth = presenterPairs?.reduce((sum, { token, pos }) => sum + token.length + pos.length + 5, 0) ?? 0
  const compactPairs = presenterPairs && presenterPairs.length >= 5 && estimatedWidth >= presenterPairs.length * 33
  const gridFont = estimatedWidth >= 850 ? "text-lg md:text-xl" : "text-xl md:text-2xl"
  const baseClasses = `${ANSWER_TILE_SURFACE} p-[var(--game-space-4)] rounded-[var(--radius-theme)] ${compactPairs ? "w-full " : ""}${className || ""}`.trim()
  const titleClasses = isPresenter ? "text-base" : "text-sm"
  const contentClasses = isPresenter
    ? "text-4xl md:text-5xl"
    : "text-2xl md:text-3xl"

  const displayTitle = title ?? t("game:reveal.correctAnswer")

  return (
    <div className={baseClasses}>
      {displayTitle && (
        <div
          className={`${titleClasses} opacity-70 font-medium mb-[var(--game-space-2)]`}
        >
          {displayTitle}
        </div>
      )}

      {variant === "text" && text && (
        <div className={`${contentClasses} font-semibold`}>{text}</div>
      )}

      {variant === "number" && text && (
        <div className={`${contentClasses} font-semibold tabular-nums`}>
          {text}
        </div>
      )}

      {variant === "chips" && chips && (
        <div className="flex flex-wrap gap-[var(--game-space-2)]">
          {chips.map((chip, idx) => (
            <div
              key={idx}
              className="inline-flex min-h-11 max-w-full items-center wrap-anywhere px-3 py-2 bg-state-correct-soft text-answer-text border border-hairline rounded-[var(--radius-theme)] text-sm font-medium"
            >
              {chip}
            </div>
          ))}
        </div>
      )}

      {variant === "tokenPos" && pairs && (
        <div
          className={
            !isPresenter
              ? "space-y-2"
              : compactPairs
                ? `grid gap-x-4 gap-y-1 leading-tight sm:grid-cols-2 ${gridFont}`
                : `flex flex-wrap justify-center ${presenterTokenPosClasses(estimatedWidth)}`
          }
        >
          {pairs.map((pair, idx) => (
            <div key={idx} className={compactPairs ? "min-w-0 wrap-anywhere" : "flex flex-wrap items-center gap-2 wrap-anywhere"}>
              <span className="font-semibold">{pair.token}</span>
              <span className="opacity-50"> · </span>
              <span className={isPresenter ? "opacity-70" : "text-sm opacity-70"}>{pair.pos}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
