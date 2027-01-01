import { RichText } from "@razzoozle/web/components/RichText"
import { mathToPlain } from "@razzoozle/common/utils/mathText"
import type { TFunction } from "i18next"
import type { ReactNode } from "react"
import clsx from "clsx"
import { useTranslation } from "react-i18next"
import { useGameAudience } from "@razzoozle/web/features/game/audience"
import { useWholeRankingRows } from "@razzoozle/web/features/game/hooks/useWholeRankingRows"
import { ANSWER_TILE_SURFACE, RIGHT_MARK, STAGE_RIGHT_MARK } from "@razzoozle/web/features/game/utils/answers"
import { Check } from "lucide-react"

export interface AnswerRevealPanelProps {
  title?: string;
  variant: "text" | "number" | "chips" | "tokenPos";
  text?: string;
  chips?: string[];
  tokenPos?: { token: string; pos: string }[];
  className?: string;
  stage?: boolean;
  numbered?: boolean;
  sentence?: boolean;
  unit?: string;
  detail?: string;
}

/** The server sends the stored label; the author's own labels have no translation. */
export const posLabel = (pos: string, t: TFunction): string =>
  t(`quizz:wortarten.pos.${pos}`, pos)

const NO_PAIRS: NonNullable<AnswerRevealPanelProps["tokenPos"]> = []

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
  stage,
  numbered,
  sentence,
  unit,
  detail,
}: AnswerRevealPanelProps): ReactNode {
  const { t } = useTranslation()
  const audience = useGameAudience()

  const { viewport, list, hint, onScroll, visibleRows, overflows, remaining } =
    useWholeRankingRows(tokenPos ?? NO_PAIRS, Boolean(stage && variant === "tokenPos"))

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
  const shownText = stage && sentence ? text?.trim().replace(/\s+/g, " ") : text
  const revealText = shownText?.includes("\\(") ? <RichText text={shownText} /> : shownText
  const sentenceLength = stage && sentence && shownText ? mathToPlain(shownText).length : 0
  const sentenceSize = sentenceLength <= 32 ? "text-stage-hero" : sentenceLength <= 100 ? "text-stage-question"
    : sentenceLength <= 220 ? "text-stage-answer" : "text-stage-value"

  // One very long pair may be taller than its room. Its beginning is better than nothing.
  const shownPairs = Math.max(1, visibleRows)
  const missing = stage && pairs && remaining > 0 ? pairs.length - shownPairs : 0
  const pairList = variant === "tokenPos" && pairs && (
    <div
      ref={stage ? list : undefined}
      data-stage-pairs={stage || undefined}
      className={clsx(
        // Letters reach over their line, and the measurement keeps a pixel in reserve. The padding gives them the room.
        stage && "relative pt-2 pb-1 pl-1",
        !isPresenter
          ? "space-y-2"
          : compactPairs
            ? `grid gap-x-4 gap-y-1 leading-tight sm:grid-cols-2 lg:gap-y-0.5 ${gridFont}`
            : `flex flex-wrap ${stage ? "" : "justify-center"} ${presenterTokenPosClasses(estimatedWidth)}`,
      )}
    >
      {pairs.map((pair, idx) => (
        <div key={idx} data-ranking-row={stage || undefined} className={clsx(
          compactPairs ? "min-w-0 wrap-anywhere" : "flex flex-wrap items-center justify-center gap-2 wrap-anywhere",
          stage && idx >= shownPairs && "invisible",
        )}>
          <span className="font-semibold"><RichText text={pair.token} /></span>
          <span className={stage ? undefined : "text-ink-subtle"}> · </span>
          <span className={stage ? undefined : isPresenter ? "text-ink-subtle" : "text-sm text-ink-subtle"}><RichText text={pair.pos} /></span>
        </div>
      ))}
    </div>
  )

  return (
    <div className={stage ? clsx(
      "w-full",
      (variant === "number" || (variant === "text" && sentence)) && "flex flex-col gap-2",
      variant === "number" && "min-h-0 flex-1",
      variant === "tokenPos" && "flex min-h-0 flex-1 flex-col",
      className,
    ) : baseClasses}>
      {displayTitle && (
        <div
          className={stage
            ? "mb-2 flex items-center gap-2 text-stage-label font-bold"
            : `${titleClasses} mb-(--game-space-2) flex items-center justify-center gap-2 text-center font-semibold text-field-ink`}
        >
          <Check aria-hidden className={stage ? STAGE_RIGHT_MARK : RIGHT_MARK} />
          <span className="min-w-0">{displayTitle}</span>
        </div>
      )}

      {variant === "text" && text && (
        <div data-stage-sentence={stage && sentence && sentenceLength <= 100 ? "large" : undefined}
          className={clsx("font-semibold wrap-anywhere", stage && sentence ? [sentenceSize, "my-auto leading-tight"] : [contentClasses, "text-center"])}>{revealText}</div>
      )}

      {variant === "number" && text && (stage ? (
        <div className={clsx("mt-auto flex flex-wrap items-end justify-between gap-x-3 gap-y-1",
          detail && "[@media(height<40rem)]:[--solution-limit:29vh]")}>
          <div
            data-stage-number
            className="min-w-0 leading-[1.2] font-extrabold wrap-anywhere tabular-nums"
            style={{ fontSize: `clamp(var(--text-stage-title), ${125 / text.length}vw, var(--solution-limit, var(--text-stage-solution)))` }}
          >
            {revealText}{unit && <> <span className="text-stage-value">{unit}</span></>}
          </div>
          {detail && <p className="text-stage-value font-semibold">{detail}</p>}
        </div>
      ) : (
        <div className={`${contentClasses} text-center font-semibold wrap-anywhere tabular-nums`}>
          {revealText}
        </div>
      ))}

      {variant === "chips" && chips && (stage ? (
        <ol role="list" data-stage-bank={1} className={clsx("grid gap-x-4 leading-tight font-bold wrap-anywhere",
          chips.length > 5 ? "text-stage-value" : "text-[length:max(var(--text-stage-label),min(5.6vh,4.2vw))]",
        )}>
          {chips.map((chip, idx) => (
            <li key={idx} className={clsx(
              "border-t border-board-right-fg", chips.length > 5 ? "py-0.5" : "py-[1.3vh] [@media(height<40rem)]:py-[0.6vh]",
              numbered && "grid grid-cols-[2ch_minmax(0,1fr)] gap-3",
            )}>
              {numbered && <span aria-hidden className="tabular-nums">{idx + 1}</span>}
              <span><RichText text={chip} /></span>
            </li>
          ))}
        </ol>
      ) : (
        <div className="flex flex-wrap justify-center gap-2">
          {chips.map((chip, idx) => (
            <div
              key={idx}
              className={`inline-flex min-h-11 max-w-full items-center wrap-anywhere rounded-theme border-2 border-hairline bg-state-correct px-3.75 py-1.75 font-bold text-state-correct-text ${isPresenter ? "text-2xl md:text-3xl lg:text-stage-value" : "text-base"}`}
            >
              {chip.includes("\\(") ? <span><RichText text={chip} /></span> : chip}
            </div>
          ))}
        </div>
      ))}

      {pairList && (stage ? (
        <>
          <div ref={viewport} onScroll={onScroll} className={`-mt-2 -ml-1 min-h-0 flex-1 ${audience === "display" ? "overflow-hidden" : "overflow-y-auto"}`}>
            {pairList}
          </div>
          <p ref={hint} className={clsx("h-12 shrink-0 pt-2 text-stage-label leading-none font-medium", !overflows && "-mt-12", missing === 0 && "invisible")}>
            {missing > 0 && t("game:reveal.andMoreWords", { count: missing })}
          </p>
        </>
      ) : pairList)}
    </div>
  )
}
