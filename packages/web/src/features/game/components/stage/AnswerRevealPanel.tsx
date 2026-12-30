import { RichText } from "@razzoozle/web/components/RichText"
import type { TFunction } from "i18next"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { useGameAudience } from "@razzoozle/web/features/game/audience"
import { ANSWER_TILE_SURFACE, RIGHT_MARK } from "@razzoozle/web/features/game/utils/answers"
import { Check } from "lucide-react"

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
    return "gap-x-4 gap-y-1 text-lg md:text-2xl lg:text-stage-label"
  }
  if (estimatedWidth >= 260) {
    return "gap-x-5 gap-y-1.5 text-xl md:text-3xl lg:text-stage-value"
  }
  if (estimatedWidth >= 120) {
    return "gap-x-6 gap-y-2 text-2xl md:text-4xl lg:text-stage-answer"
  }
  return "gap-x-8 gap-y-2 text-4xl md:text-5xl lg:text-stage-title"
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
  // Compound words take two lines each. Smaller than the label, or the question leaves the screen.
  const gridFont = estimatedWidth >= 850
    ? "text-lg md:text-xl lg:text-[clamp(1.25rem,2.6vh,2.25rem)]"
    : "text-xl md:text-2xl lg:text-[clamp(1.5rem,3.1vh,2.5rem)]"
  const baseClasses = `${ANSWER_TILE_SURFACE} p-4 ${compactPairs ? "w-full " : ""}${className || ""}`.trim()
  const titleClasses = isPresenter ? "text-xl md:text-2xl lg:text-stage-label" : "text-sm"
  const contentClasses = isPresenter
    ? "text-4xl md:text-5xl lg:text-stage-title"
    : "text-2xl md:text-3xl"

  const displayTitle = title ?? t("game:reveal.correctAnswer")
  const revealText = text?.includes("\\(") ? <RichText text={text} /> : text

  return (
    <div className={baseClasses}>
      {displayTitle && (
        <div
          className={`${titleClasses} mb-(--game-space-2) flex items-center justify-center gap-2 text-center font-semibold text-field-ink`}
        >
          <Check aria-hidden className={RIGHT_MARK} />
          <span className="min-w-0">{displayTitle}</span>
        </div>
      )}

      {variant === "text" && text && (
        <div className={`${contentClasses} text-center font-semibold wrap-anywhere`}>{revealText}</div>
      )}

      {variant === "number" && text && (
        <div className={`${contentClasses} text-center font-semibold wrap-anywhere tabular-nums`}>
          {revealText}
        </div>
      )}

      {variant === "chips" && chips && (
        <div className="flex flex-wrap justify-center gap-2">
          {chips.map((chip, idx) => (
            <div
              key={idx}
              className={`inline-flex min-h-11 max-w-full items-center wrap-anywhere rounded-theme border border-hairline bg-state-correct px-4 py-2 font-bold text-state-correct-text ${isPresenter ? "text-2xl md:text-3xl lg:text-stage-value" : "text-base"}`}
            >
              {chip.includes("\\(") ? <span><RichText text={chip} /></span> : chip}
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
                ? `grid gap-x-4 gap-y-1 leading-tight sm:grid-cols-2 lg:gap-y-0.5 ${gridFont}`
                : `flex flex-wrap justify-center ${presenterTokenPosClasses(estimatedWidth)}`
          }
        >
          {pairs.map((pair, idx) => (
            <div key={idx} className={compactPairs ? "min-w-0 wrap-anywhere" : "flex flex-wrap items-center justify-center gap-2 wrap-anywhere"}>
              <span className="font-semibold"><RichText text={pair.token} /></span>
              <span className="text-ink-subtle"> · </span>
              <span className={isPresenter ? "text-ink-subtle" : "text-sm text-ink-subtle"}><RichText text={pair.pos} /></span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
